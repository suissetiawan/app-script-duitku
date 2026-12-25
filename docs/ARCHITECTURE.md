# Numi — Architecture

**Version:** 1.0  
**Architecture style:** modular monolith (Apps Script) + serverless gateway + asynchronous event processing

## 1. Architecture decisions

1. Google Apps Script (GAS) owns financial business logic.
2. Google Sheets is the MVP persistence layer and single source of truth.
3. Cloudflare Workers is the public webhook gateway.
4. Cloudflare Queues decouples webhook acknowledgement from slow AI and spreadsheet work.
5. Gemini extracts candidate data; deterministic services validate and calculate.
6. Slack is implemented first; Telegram follows; WhatsApp remains a future adapter.
7. The web dashboard is a React PWA hosted on Cloudflare Pages; a same-origin Pages Function (`POST /api/rpc`) signs HMAC envelopes to Apps Script `doPost` (`dashboardCall`). Apps Script no longer serves HTML (`doGet`).
8. No channel adapter may contain finance rules.

## 2. Context diagram

```mermaid
flowchart TD
  U[Owner] --> S[Slack]
  U --> T[Telegram]
  U -. future .-> W[WhatsApp Cloud API]
  U --> D[Web Dashboard]
  S --> G[Cloudflare Worker]
  T --> G
  W -. future .-> G
  G --> Q[Cloudflare Queue]
  Q --> C[Queue Consumer]
  C --> A[Apps Script API]
  A <--> AI[Gemini API]
  A <--> DB[(Google Sheets)]
  D --> P[Cloudflare Pages + /api/rpc]
  P <--> A
```

## 3. Inbound event sequence

```mermaid
sequenceDiagram
  participant P as Chat Platform
  participant W as Cloudflare Worker
  participant Q as Cloudflare Queue
  participant C as Queue Consumer
  participant G as Apps Script
  participant AI as Gemini
  participant S as Google Sheets

  P->>W: Webhook event
  W->>W: Verify signature/token, timestamp, allowlist
  W->>Q: Enqueue normalized event
  W-->>P: Acknowledge quickly
  Q->>C: Deliver event
  C->>G: Signed normalized payload
  G->>S: Check idempotency / event status
  G->>AI: Extract transaction candidates
  AI-->>G: Structured candidate JSON
  G->>G: Validate fields and master references
  alt Complete and valid
    G->>S: Save transaction(s) + audit + event status
    G-->>C: Success response
  else Clarification needed
    G->>S: Save pending clarification state
    G-->>C: Clarification response
  end
  C->>P: Send reply through channel API
```

## 4. Components

### 4.1 Cloudflare Worker
Responsibilities:
- Expose platform-specific webhook routes.
- Verify Slack signature using raw request body, timestamp tolerance, and signing secret.
- Verify Telegram `X-Telegram-Bot-Api-Secret-Token`.
- Apply platform user allowlist checks where possible.
- Normalize inbound payloads.
- Enqueue event to Cloudflare Queue.
- Return platform acknowledgement quickly.
- Never parse financial meaning or call Gemini synchronously.

Suggested routes:
- `POST /webhooks/slack/events`
- `POST /webhooks/telegram`
- `GET|POST /webhooks/whatsapp` (future only)

### 4.2 Cloudflare Queue
Responsibilities:
- Buffer events.
- Retry transient failures with bounded attempts.
- Send poison messages to a dead-letter queue.
- Preserve correlation/event identifiers.
- Avoid logging raw receipt images or full sensitive message bodies.

Free-plan fallback (no `INBOUND_QUEUE` binding): the Worker ACKs the webhook and processes the event with `ctx.waitUntil`. That background work is cut off about 30 seconds after the response, without retries. The Worker therefore aborts the Apps Script call after 25 seconds and sends an error reply to the chat. Apps Script keeps running and posts the reply itself. Every Gemini call has a deadline (20 s for text within a 45 s budget; 45 s for receipts and reviews within 75 s), because `UrlFetchApp` waits 6 minutes by default, which is also the execution limit: one stuck call would end the run with no reply. Any other failure in `processEvent` is also turned into a chat reply, and once the Worker has stopped waiting a failed delivery is retried twice.

### 4.3 Apps Script application
Logical modules:
- `Adapters`: channel-specific outbound reply formatting and message dispatch.
- `Services`: business use cases.
- `Repositories`: Sheets read/write operations.
- `Validators`: deterministic input and business validation.
- `Web`: HTML Service and dashboard server functions.
- `Utils`: dates, IDs, money, logging, error handling.

Apps Script is not a conventional long-running server. Keep each invocation short, avoid synchronous long-running work, batch Sheets operations, and respect execution/runtime quotas.

### 4.4 Gemini service
- Use a supported Gemini model configured by environment/property.
- Use structured output/schema where available.
- Provide active categories and accounts as constrained choices.
- Return candidate data only.
- Never allow the model to write Sheets directly.
- Treat receipt content and user text as untrusted input, not instructions.
- Do not include secrets or unrelated transaction history in prompts.

### 4.5 Google Sheets
- Separate tabs by entity.
- Use stable IDs rather than row numbers as references.
- Use header-based column mapping.
- Batch reads/writes.
- Do not expose spreadsheet directly to chat users.
- Protect sheets/ranges where appropriate.

### 4.6 Web dashboard
- Hosted on Cloudflare Pages as an installable PWA (`manifest.webmanifest`, app-shell `sw.js`).
- Calls the backend through same-origin `POST /api/rpc` (Cloudflare Pages Function), which signs HMAC envelopes to Apps Script `doPost` (`action: "dashboardCall"`).
- Requires owner PIN login (`DashboardAuth.verify`); never store `GATEWAY_SHARED_SECRET` or `APPS_SCRIPT_WEBAPP_URL` in browser code.
- Dashboard reads/writes through the same Apps Script services and repositories as chat.

## 5. Normalized event contract

```json
{
  "schema_version": "1.0",
  "event_id": "platform-event-id",
  "channel": "slack",
  "user_id": "platform-user-id",
  "conversation_id": "channel-or-chat-id",
  "message_id": "platform-message-id",
  "message_type": "text",
  "text": "Makan siang 35rb pakai BCA Debit",
  "attachments": [],
  "received_at": "2026-11-26T12:00:00+07:00",
  "reply_context": {}
}
```

Attachment contract:
```json
{
  "type": "image",
  "provider_file_id": "platform-file-id",
  "mime_type": "image/jpeg",
  "file_name": "receipt.jpg",
  "private_download_reference": "opaque-reference"
}
```

The gateway must not put long-lived public attachment URLs into the queue. Resolve/download files using platform credentials in a controlled service and pass image bytes or a short-lived private reference through a secure path.

## 6. Worker-to-Apps-Script authentication

Apps Script Web Apps do not provide a general-purpose way to inspect arbitrary incoming HTTP headers. Therefore do not assume that standard Slack signature verification can be completed inside `doPost`.

Worker should:
1. Verify original platform request.
2. Construct canonical payload bytes.
3. Include `timestamp`, `nonce`, and `signature`.
4. Sign using HMAC-SHA256 with a shared secret.
5. Send signed envelope to Apps Script.

Apps Script should:
1. Validate timestamp age and allowed clock skew.
2. Accept each nonce once: after the signature is verified, `ApiHandler` remembers it in the script cache for 11 minutes (longer than the ±300 s window) and answers a reuse with `REPLAYED_NONCE`. Best effort: the cache has no atomic add, and during a cache outage the request passes on its signature. Saves have their own protection (§7).
3. Recompute HMAC over canonical payload.
4. Compare signatures using a constant-time comparison where practical.
5. Reject invalid or replayed envelopes.

Protect the Apps Script web app URL and gateway secret. If GAS limitations make robust verification impractical, put a second authenticated relay/queue consumer in a service that supports headers and use Apps Script only for internal execution; document this as an architectural risk.

### Dashboard page cache

`dashboard/src/lib/pageCache.ts` keeps each page's last answer in memory only (never `localStorage`; cleared on logout). A copy younger than 60 seconds is shown without a request; an older one is shown while a new one loads. A save marks the pages it affects as outdated, even when it fails, because a timed-out save may have landed. Outdated numbers are dimmed until the new ones arrive. Changes made in Slack or Sheets therefore appear within 60 seconds of the next visit, or at once with pull to refresh or a browser reload.

## 7. Event processing states

`received -> processing -> completed`

`completed` always means saved. An event found as `processing` or `failed` while holding the script lock belongs to an attempt that died, so the `Transactions` rows decide (matched on `source_channel` + `source_event_id`, or `source_message_id`): rows found means duplicate and the event is repaired to `completed`; none means the message is saved now. All rows of one message are written in one call. Once they are written, an audit or event-ledger failure is only logged.

Dashboard saves have no event row. The browser sends a `request_id`, checked under the same lock against the saved rows, so a resend after a timeout returns the first result.

Alternative terminal/paused states:
- `needs_clarification`
- `failed`
- `dead_lettered`

Retries must not create duplicate transactions. Use a stable unique event key and transaction IDs generated once per successful commit.

## 8. Clarification lifecycle

1. Store a pending event and extracted candidates.
2. Reply with one concise question and an opaque pending reference.
3. Receive user's reply.
4. Resolve the pending event by conversation/user and pending reference.
5. Revalidate the completed candidate.
6. Save only after all mandatory fields are valid.
7. Expire old pending requests after a configurable period.

Do not treat arbitrary follow-up messages as clarification unless they match an active pending request for the same user/conversation.

Implementation (`ClarificationService.js`, wired in `ApiHandler.processEvent`):
- The match key is channel + `user_id` + conversation. In a Slack channel the conversation includes the thread (`conversation_id` is stored as `<channel>:<thread_ts>`); DMs and Telegram chats are one conversation.
- The reply is sent to the AI as `message_text` together with `clarification_context` (`question_asked`, `original_message`, `previous_candidate`). The AI merges them; the result still goes through deterministic validation.
- Shortcut without AI: when the reply is exactly one active account's name (what a button sends) and the account is the only thing missing from an income or expense, `completeWithAccount` fills it in. Validation and saving are unchanged.
- A reply that still lacks something updates the same pending row (`turn` +1, max 3, then it is cancelled). A saved reply marks the row `resolved`; a failed save leaves it `pending` until it expires.
- Expiry is checked lazily when the next message arrives (`CLARIFICATION_TTL_MINUTES`, default 30). A new question in a conversation cancels any older open one, and marks up to 5 overdue rows from other threads `expired`. Until then an overdue row still reads `pending`, but it is never used as a match.
- Retries: the row keeps the latest `event_key`; the same event again repeats the stored question. A resolved reply is protected by the transaction idempotency key.
- A pending-tab failure is logged and the message is processed as a normal new one.
- Slack buttons: an account question includes `reply.buttons`; the Worker renders Block Kit, and `/webhooks/slack/interactions` (signature + owner check) turns a click into a normalized text event that re-enters this same lifecycle. The Worker holds no business logic for it.

## 9. Outbound messaging

Define a channel-neutral response object:
```json
{
  "type": "transaction_saved",
  "correlation_id": "corr-123",
  "transactions": [],
  "summary": {
    "total_expense": 53000,
    "currency": "IDR"
  }
}
```

Adapters translate it to Slack blocks, Telegram messages, or future WhatsApp templates. Platform reply failures must not roll back a committed transaction; record reply delivery status and retry separately.

### 9.1 Daily report and daily-limit alerts

```text
Apps Script time-driven trigger (runDailyReport, everyDays(1) atHour/nearMinute, Asia/Jakarta)
  → NotificationService builds the report with FinancialCalculator (same rules as dashboard)
  → POST <GATEWAY_URL>/internal/notify  (HMAC envelope, GATEWAY_SHARED_SECRET)
  → Worker deliverNotification() → Slack chat.postMessage (SLACK_BOT_TOKEN stays in the Worker)

Chat message saved → ApiHandler → NotificationService.checkDailyLimits()
  → response data.notifications[] → Worker delivers them after the chat reply
```

- The schedule and target are stored in the `Settings` sheet. Saving them from the dashboard replaces the trigger. Apps Script triggers fire within about ±15 minutes of the configured time.
- Delivery stays in the Worker so all channel adapters and tokens live in one place. Adding Telegram later only changes `gateway/src/notify.js` and the allowed channel list.
- Limit checks run after the transaction is committed and never fail the save.

## 10. Deployment environments

Use separate development and production resources:
- Separate Apps Script deployments and spreadsheet IDs.
- Separate Cloudflare Worker environments, queues, and secrets.
- Separate Slack app/bot configuration where practical.
- Separate Gemini API keys/projects where practical.
- Synthetic data in development.

## 11. Known constraints and risks

- Apps Script quotas and execution limits make it unsuitable for high-volume concurrent workloads.
- Per-message cost grows with `ProcessedEvents` and `PendingClarifications` (full reads under the script lock). `archiveOldLogs` keeps them small by moving old rows to yearly tabs; financial tabs are never archived ([DATABASE_SCHEMA §12a](DATABASE_SCHEMA.md#12a-yearly-log-archive)).
- Sheets is not a transactional relational database. Use locks, stable IDs, idempotency, and reconciliation.
- Cloudflare Queue delivery is at-least-once; consumers must be idempotent.
- Without Queues (Workers free plan), slow Gemini responses can exceed the ~30 s `waitUntil` budget; the user then receives a timeout reply instead of a confirmation, and nothing is retried automatically.
- Free AI tiers may have data-use terms unsuitable for real financial receipts. Review provider terms and use synthetic data until acceptable.
- WhatsApp Cloud API onboarding, templates, and pricing are separate future work.
- Apps Script HTML Service authentication and deployment settings must be tested before production use.
