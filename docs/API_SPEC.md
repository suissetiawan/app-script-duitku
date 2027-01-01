# Numi — API and Integration Specification

**Version:** 1.0

## 1. API principles

- External chat webhooks terminate at Cloudflare Workers.
- Worker verifies platform authenticity before enqueueing.
- Queue consumer calls the authenticated Apps Script processing endpoint.
- Apps Script owns use cases and data access.
- Dashboard is hosted on Cloudflare Pages (PWA) and calls Apps Script `doPost` (`action: "dashboardCall"`) through a same-origin Cloudflare Pages Function (`POST /api/rpc`).
- All responses use a consistent envelope.
- Never expose internal Apps Script processing endpoints as unauthenticated public APIs.

## 2. Standard response envelope

```json
{
  "success": true,
  "data": {},
  "error": null,
  "correlation_id": "corr_xxx"
}
```

Error:
```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "The account could not be resolved."
  },
  "correlation_id": "corr_xxx"
}
```

## 3. Cloudflare Worker routes

| Method | Route | Purpose |
|---|---|---|
| POST | `/webhooks/slack/events` | Slack Events API |
| POST | `/webhooks/telegram` | Telegram webhook |
| GET/POST | `/webhooks/whatsapp` | Future WhatsApp verification/events |
| GET | `/health` | Non-sensitive health check |
| GET | `/` and `/dashboard` | 302 redirect to the Apps Script dashboard |
| POST | `/webhooks/slack/interactions` | Slack Interactivity: a click on a Numi quick-reply button. Verified with the Slack signature and the owner allowlist, then handled as if the owner typed the button's value |
| POST | `/internal/notify` | Apps Script → Worker outbound notification (daily/monthly report, alerts, tests) |
| POST | `/webhooks/slack/commands` | Slack slash command `/numi` (summaries, search, pace, `/numi batal`, `/numi kopi` coffee spending, `/numi tagihan` credit-card bills, and `/numi utang` / `/numi piutang` list & cancel; chat handles recording) |

### Slack slash command
- Verifies `X-Slack-Signature` over the raw form body (same as events). A missing signing secret fails closed (500).
- Only `OWNER_SLACK_USER_ID` gets data; anyone else gets an ephemeral refusal and nothing is sent to Apps Script.
- `response_url` must be `https://hooks.slack.com/commands/...`, otherwise 400.
- Answers at once with `{ response_type: "ephemeral", text: "⏳ ..." }`, then (in `waitUntil`) sends a signed envelope `{ action: "slashCommand", command: { text } }` to Apps Script, and posts the reply to `response_url` with `replace_original: true`. Text is capped at 200 characters in and ~3900 characters out. The Apps Script timeout is 25 s.

### Internal notify
- Body: the same signed envelope format as Worker → Apps Script (version, timestamp, nonce, payload, signature). It is signed by Apps Script with `GATEWAY_SHARED_SECRET` over UTF-8.
- Payload: `{ "action": "notify", "notification": { "channel": "slack", "target": "C0123ABCD", "thread_ts"?: "1795708840.000100", "text": "...", "kind": "daily_report" } }`.
- `kind: "chat_reply"` is the confirmation for a chat message, posted by Apps Script into the message's thread (`thread_ts`, validated as a Slack timestamp; an invalid value posts without a thread).
- Validation:
  - Rejects with 401 if the signature or timestamp is invalid (±300 s window).
  - Returns 409 if the nonce was already seen. This is best-effort, using the Cache API.
  - Returns 500 if the secret is not configured.
- Response: `{ "ok": true }`, or `{ "ok": false, "error": "Slack: not_in_channel" }` with HTTP 502, so Apps Script can show the delivery error.
- Slack `target` must match `^[CGDU][A-Z0-9]{6,20}$`. Staging prefixes the text with `🧪 [STAGING]`.

### Slack
- Verify `X-Slack-Signature` using Slack signing secret and raw request body.
- Validate `X-Slack-Request-Timestamp` against replay window.
- Handle URL verification challenge.
- Ignore bot messages and unsupported event subtypes.
- Enqueue event and return acknowledgement promptly.
- Do not wait for Gemini, Apps Script, or Sheets.

### Telegram
- Configure webhook secret token.
- Validate `X-Telegram-Bot-Api-Secret-Token`.
- Ignore unsupported update types safely.
- Resolve file metadata securely for photo messages.
- Enqueue normalized event.

### WhatsApp (future)
- Implement Meta webhook verification and signature validation.
- Normalize supported text/image messages to the common event schema.
- Follow WhatsApp messaging-window and template rules.

## 4. Queue message contract

```json
{
  "schema_version": "1.0",
  "event": {
    "event_id": "evt_x",
    "channel": "telegram",
    "user_id": "platform_user_id",
    "conversation_id": "chat_id",
    "message_id": "message_id",
    "message_type": "text",
    "text": "kopi 18rb",
    "attachments": [],
    "received_at": "2026-11-26T12:00:00+07:00",
    "reply_context": {}
  },
  "correlation_id": "corr_x"
}
```

Queue consumer must:
- Retry only transient errors.
- Use bounded retries.
- Send exhausted messages to a dead-letter queue.
- Keep event IDs stable.
- Never log secrets or raw image bytes.

## 5. Worker-to-Apps-Script request

POST to the deployed Apps Script Web App URL with JSON envelope:

```json
{
  "version": "1",
  "timestamp": 1795669200,
  "nonce": "random-one-time-value",
  "correlation_id": "corr_x",
  "payload": {
    "action": "processEvent",
    "event": {}
  },
  "signature": "hex_hmac_sha256"
}
```

Signature input must be specified identically in Worker and Apps Script, for example:
`version + "\n" + timestamp + "\n" + nonce + "\n" + canonical_payload_json`.

Both sides must use the exact same canonical serialization. Reject expired timestamps, reused nonces (`REPLAYED_NONCE`; format `[A-Za-z0-9_-]{8,128}`), invalid signatures, and unknown actions. Keep payload size bounded.

Important implementation note: Apps Script `doPost(e)` does not expose arbitrary HTTP headers in the same way as a standard server. Put authentication metadata in the signed body and verify it before processing. Evaluate Apps Script execution and payload limitations with integration tests.

## 6. Apps Script action routing

Internal `doPost` actions:
- `processEvent`: for Slack events with a `reply_context`, Apps Script posts the reply and the daily-limit alerts itself through `/internal/notify`, then returns `reply_delivered: true` and `data.notifications: []`, so the Worker posts nothing. This is how a slow message still gets its confirmation after the Worker's 25 s timeout. If delivery fails (for example `GATEWAY_URL` is empty), `reply_delivered` is absent and the Worker posts as before. `data.timings` = `{ ai_ms, save_ms, deliver_ms, total_ms }` is logged by the Worker. Telegram uses the Worker path.
- Quick-reply buttons: a `reply` may carry `buttons: [{ label, value }]` (Slack only, at most 8 accounts plus one "Batal"; label ≤ 40, value ≤ 80 characters). Today they are offered when Numi asks which account to use and a transaction has none: one button per active account (`value` = the account name) and "Batal" (`value` = `batal`). `/internal/notify` passes `notification.buttons` through, and the Worker renders them as Block Kit (`action_id` `numi_choice_<n>`, `text` stays as the fallback). A click is posted to `/webhooks/slack/interactions`, the buttons are replaced with "✅ Kamu pilih *…*" through Slack's `response_url` (only `https://hooks.slack.com/actions/…` is accepted), and a normalized event with `text = value` (`event_id` `int_<trigger_id>`, same conversation and thread as the question) goes through the normal `processEvent` path, so clarification matching, validation and saving are unchanged. A button never carries a transaction or an amount.
- `slashCommand`: `{ command: { text, name?, user_id?, channel_id?, trigger_id?, dashboard_url?, app_version? } }` (`app_version` is the Worker's release label, shown by `/numi versi` and in the menu footer; anything outside letters, digits, space and `. @ ( ) / + -` is dropped) → `data.reply.text`. Supports read-only summaries (`hari`, `kemarin`, `minggu`, `bulan`, `bulan lalu`, `budget`, `jatah`/`pace`, `kategori`, `rekening`, `cari`, `terakhir`, `review`, `link`) plus quick add (`tambah <teks>`) and confirmed reversal (`batal <id|terakhir>`). Text must be a string of at most 200 characters (`INVALID_COMMAND`). Internal errors return `COMMAND_FAILED` with a generic message.
  - The reply may carry `commands: [[{ label, value }, …], …]` (rows of buttons, at most 6 rows × 5). `/numi` and `/numi help` return the button menu (every command that needs no keyword); every other answer returns a single "← Menu" button; `batal` returns "✅ Ya, batalkan" (`value` = `batal <id>`) and "Tidak jadi". The Worker renders them as Block Kit (`action_id` `numi_cmd_<row>_<n>`).
  - A click arrives at `/webhooks/slack/interactions` (Slack signature, owner allowlist and a `https://hooks.slack.com/actions/…` `response_url` required). The Worker replaces the menu with "⏳ …" (so it cannot be clicked twice), runs the button's `value` through the same `slashCommand` action as if it had been typed, and replaces the message with the answer. `value` must match `^[\p{L}\p{N} _?-]{1,60}$`; anything else is ignored. The command name is `/numi`, or `/numi-staging` on staging (override with Worker var `SLASH_COMMAND_NAME`). Keyword commands (`cari`, `kategori <nama>`, `rekening <nama>`, `utang batal <id>`) are still typed.
- `dashboardCall`: `{ fn, args }` → dispatches allowlisted dashboard functions (`getAppInfo`, `dashboardLogin`, `dashboardChangePin`, `getOverview`, `getReport`, `getMonthlyReview`, `getSettings`, `saveAccount`, `saveCategory`, `savePeriodSettings`, `listBudgetSettings`, `saveBudgetSetting`, `saveNotificationSettings`, `sendTestReport`, `sendTestMonthlyReport`, `reverseTransaction`, `getCoffeeStats`, `saveCoffeeSettings`, `getCreditCardBills`, etc.) for the Cloudflare Pages PWA same-origin proxy (`POST /api/rpc`). Sensitive functions still verify the session token server-side via `DashboardAuth.verify`.

Dashboard RPC functions exposed through `POST /api/rpc` → `dashboardCall`:
- `getAppInfo()` → `{ env: 'production' | 'staging' }` (no token; non-sensitive label for the login screen)
- `dashboardLogin(pin)` → `{ token, expires_at }`
- `dashboardChangePin(token, currentPin, newPin)` → `{ token, expires_at }` (revokes all other sessions)
- `getOverview(token, { month?, fresh? })` → `{ month, period, period_progress, daily_trend, accounts, categories, summary, transactions: { items, total, truncated }, today, coffee, card_bills, generated_at, cached }` (the overview page's only data call; see below). `coffee` and `card_bills` have the same shape and numbers as `getCoffeeStats` for that month and `getCreditCardBills`, built from the rows already read; either is `null` when it failed, and the dashboard then calls that function itself. When `month` is omitted, uses the active period for today (`period_mode` / `payday_day`). `summary.expense_by_account` = `[{ account_id, account_name, amount, share_pct }]` (confirmed expenses by paying account; transfers and reversals excluded; sums to `total_expense`). `summary.account_budgets` = `{ elapsed_pct, accounts, unallocated: [{ category_id, category_name, planned }] }`; each account has `account_id, account_name, amount, share_pct, planned, used, remaining, used_pct, status` (`over` / `watch` / `on_track` / `no_budget`) plus `allocated` and `outside`, lists of `{ category_id, category_name, planned, spent_here, spent_elsewhere, spent_total, remaining, used_pct, status, budget_account_id, budget_account_name }` (rules in PRD FR-19). `today` = `{ date, total_expense, total_income, transaction_count, categories: [{ category_id, category_name, amount, daily_limit, is_over_limit }], accounts }` and is always today (Asia/Jakarta), whatever month is selected.
- `getMonthlyReview(token, { month, fresh?, saved_only? })` → `{ month, is_month_to_date, days_counted, review: { summary, highlights[], suggestions[], generated_at, reused } | null }`.
  - Returns the saved review from `AiReviews` when there is one; otherwise generates and saves one.
  - `fresh: true` regenerates.
  - `saved_only: true` never calls Gemini and returns `review: null` when nothing is saved.
  - Throws `AI_UNAVAILABLE` when Gemini fails.
- `getReport(token, { period, month? })` → the **Laporan** page. Same numbers as `/numi`. `period` is `today` or `yesterday` (→ `{ kind: 'day', ...daySnapshot }`), `week` (→ `{ kind: 'period', from, to, total_expense, total_income, transaction_count, categories }`, Monday to today), or `month` (→ `{ kind: 'month', ...monthlyFacts }`). A future or malformed month falls back to this month. An unknown period throws `INVALID_PERIOD`.
- `getCoffeeStats(token, { month? })` → the **Coffee Corner** card on the dashboard home and `/numi kopi`. Same period window and previous-period comparison as `monthlyFacts` (month-to-date for the running period, the same number of days of the previous one). Returns `{ month, month_label, period_*, counted_to, is_month_to_date, days_counted, days_in_month, total, count, average, coffee_days, daily_average, share_pct, previous: { month, total, count, change_pct }, biggest, favorite, places[], daily[], recent[] }`. `favorite` is `{ kind: 'menu'|'place', name, count }` (the most frequent coffee menu, else place, with at least 2 purchases) or `null`. `daily_budget` is the owner's daily coffee budget (0 = none), `today` is `{ date, total, count }` for the running period (else `null`), `over_budget_days` counts days in the window above the budget, and each `daily[]` item is `{ date, amount, count }`. `change_pct` is `null` when the previous total is 0. A future or malformed month falls back to the running period. A coffee transaction is a `confirmed` `expense` whose description, merchant, or category *name* matches a coffee word (whole word, case-insensitive; category keywords are ignored; "matcha/taro/chai/tea/teh latte" is excluded). Only `description`, `merchant_name`, amount, date, and category name are returned.
- `saveCoffeeSettings(token, { daily_budget })` → saves the Coffee Corner daily budget. `daily_budget` is an integer `0..10000000` (a plain-digit string is accepted; `0` turns it off). Stored as `Settings.coffee_daily_budget`, written under `LockService`, audited as `settings/coffee`. Does not change any financial total or category budget.
- `getCreditCardBills(token)` → the **Tagihan kartu** card and `/numi tagihan`: `{ today, has_cards, cards[], totals }`, most urgent card first (overdue, due soon, upcoming, paid, unconfigured). Each card: `account_id`, `account_name`, `configured`, `statement_day`, `due_day`, `opening_balance`, `last_statement_date`, `next_statement_date`, `due_date`, `days_to_due`, `status` (`unconfigured|paid|upcoming|due_soon|overdue`; due soon = 0–3 days), `statement_amount` (the printed bill), `paid_since_statement`, `remaining_statement`, `running_amount` (net purchases since the statement minus early payments/prior credit; what prints on `next_statement_date` if no more transactions happen), `total_outstanding` (= remaining + running). Also includes the factual running-cycle breakdown: `cycle_start_date` (day after `last_statement_date`, or `null` on statement day / unconfigured), `cycle_charges` (gross purchases in the current cycle), `paid_early` (repayments/refunds after `last_statement_date` above `statement_amount`), `prior_credit` (credit balance carried from before `last_statement_date`), and `overpaid_amount` (`max(0, paid_early + prior_credit - cycle_charges)`). Integer rupiah, never negative. Read-only; repayments are transfers into the card account (see PRD FR-17).
- `sendTestMonthlyReport(token)` → `{ sent, month, ai_error }` (last month, regardless of schedule)
- `getDashboardSummary(token, filters)`
- `listTransactions(token, filters, pagination)`
- `createTransaction(token, input)` → `{ transaction, alerts }`. Optional `input.request_id` (see below).
- **`request_id`** (`createTransaction`, `createDebt`, `recordDebtPayment`): `[A-Za-z0-9_-]{8,100}`, made by the client for one save. The same ID never saves twice: a resend returns the record already saved, without repeating alerts. The dashboard reuses the ID when identical content is sent again after a failure, for 10 minutes. Without it there is no resend protection.
- `SAVE_FAILED`: the sheet write failed. The message says either that nothing was saved or that Numi cannot tell, in which case the owner checks the latest transactions first.
- `getTransaction(token, transactionId)`
- `updateTransaction(token, input)` (validates merged fields against `Validators.validateTransaction`; rejects reversed rows)
- `reverseTransaction(token, transactionId, reason)`
- `listAccounts(token)`
- `saveAccount(token, input)`
- `listCategories(token)`
- `saveCategory(token, input)`
- `listBudgets(token, month)`
- `saveBudget(token, input)`
- `getReport(token, period, filters)`
- `listDebts(token)` returns active + settled/cancelled debts (`items`), attached `payments`, and `summary` (`total_receivable_open`, `total_payable_open`, `net_position`, open counts, overdue count).
- `createDebt(token, { debt_type, counterparty, description?, principal_amount, due_date?, notes?, request_id? })` creates a debt/receivable row in `Debts` without modifying `Transactions`.
- `recordDebtPayment(token, { debt_id, amount, date?, notes?, request_id? })` records a confirmed installment/settlement in `DebtPayments`, updates `Debts.paid_amount`, `remaining_amount`, and `status` (`partial` or `settled`), and rejects overpayments.
- `cancelDebt(token, debtId, reason?)` marks an active (`open`/`partial`) debt as `cancelled` (never hard deletes).

Notification functions (`NotificationService.js`):
- `saveNotificationSettings(token, { report_enabled, report_time, report_day, alerts_enabled, notify_channel, notify_target })`
  - `report_time` must be `HH:00` or `HH:30` (WIB).
  - `report_day` is `today` or `yesterday`.
  - `notify_channel` is `slack` for now.
  - A target is required when the report or alerts are enabled.
  - Saving (re)installs the single time-driven trigger `runDailyReport`.
- `sendTestReport(token)` sends the report now to the saved target.
- `runDailyReport()` is the trigger handler. It sends at most once per date and report period, and a failed send is not marked as done.
- `processEvent` responses include `data.notifications: [{ channel, target, text, kind: 'daily_limit_alert' }]`, which the Worker delivers after the chat reply.
  - An alert is produced when the confirmed expense total for a category on a date crosses `Categories.daily_limit` (before ≤ limit < after).
  - If alerts are enabled but no target is set, the alert text is appended to the chat reply instead.

Settings functions (`SettingsService.js`):
- `getSettings(token)` → `{ env, accounts, categories, config: [{ name, required, status: OK|MISSING|DEFAULT, description }] }`. Secret values are never returned.
- `saveAccount(token, input)` creates a stable ID when `account_id` is absent, otherwise updates that ID.
  - Required: name and `account_type` ∈ bank, cash, credit_card, ewallet, investment, other.
  - `credit_card` accounts also take `statement_day` (1–31), `due_day` (1–31, needs a statement day) and `opening_balance` (integer rupiah, `0..10000000000`), all optional and strict (`"4.5"`, `"1.000"` and out-of-range values are rejected). A field that is not sent is left unchanged; other account types have them cleared. The columns are added to an older `Accounts` sheet automatically on the first save.
  - Name must be unique. Aliases must be unique among active accounts.
  - Digit runs of 8 or more are rejected, so account and card numbers are never stored.
- `saveCategory(token, input)`: `category_type` is immutable after creation, and the name is unique within its type. `daily_limit` must be an integer number of rupiah ≥ 0 and applies to expense categories only (0 = no limit). `budget_account_id` (optional, expense only) must be an existing active account; omitted = unchanged, `''` = not allocated.
- `getSettings(token)` also returns `notifications` (settings above), `notification_status` (`trigger_installed`, `gateway_configured`, `last_report_date`), and `period` (`{ mode: 'monthly' | 'payday', payday_day: 1..31 }`).
- `savePeriodSettings(token, { mode, payday_day })`: `mode` ∈ `monthly`, `payday`; `payday_day` integer `1..31`.
- `listBudgetSettings(token, month)`
- `saveBudgetSetting(token, { month, category_id, planned_amount })`: integer rupiah ≥ 0, expense categories only.

There is no delete; rows are deactivated (`is_active = false`). Writes take `LockService` and are recorded in `AuditLogs`.

All functions must authenticate and authorize the owner on the server. Never trust a user ID supplied by the browser.

Owner authentication (MVP, single owner): the Web App is deployed with access "Anyone" because the gateway must reach `doPost`, so the dashboard URL alone is not a credential.
- `dashboardLogin` checks a 6-digit PIN against Script Property `DASHBOARD_PIN`. A missing PIN, or one that is all the same digit or sequential, disables login.
- On success it returns a session token `v2.<expiry>.<HMAC-SHA256(expiry ‖ HMAC(pin, S), S)>` valid for 30 days.
  - `S` is `DASHBOARD_SESSION_SECRET`, random and auto-created.
  - The PIN is never the signing key, so a leaked token cannot be brute-forced offline.
- Every other function takes the token as its first argument. An invalid, expired, or missing token fails with `UNAUTHORIZED`.
- After 5 wrong PINs, login is locked for 15 minutes. After 15 wrong PINs within 6 hours, it is locked for 6 hours.
- Changing `DASHBOARD_PIN` or deleting `DASHBOARD_SESSION_SECRET` revokes all sessions.

## 7. Use case contracts

For credit cards, saveAccount accepts statement_check {date, amount, includePayments} or an empty string to clear, and installments [{transaction_id, first (YYYY-MM), months (2–120), monthly (integer rupiah)}] or [] to clear. getSettings returns parsed values. Omitted fields preserve saved settings. getCreditCardBills and overview add installment_due (included in running_amount) and deferred_principal (later installments). Total outstanding includes deferred principal net of excess credit.

Optional `Accounts.card_style` is returned by getSettings and included when set in getOverview.accounts. saveAccount accepts an empty string to reset or four colon-separated options: auto/slate/sage/peach/cloud, none/bca/jago/blu/mandiri/bni/bri/cimb/gopay/ovo/dana/shopeepay, none/visa/mastercard/gpn, on/off. Omission preserves the previous value on eligible accounts. Saving creates the column on legacy sheets. These choices only control presentation.

### processEvent
Input: authenticated normalized event.  
Output:
```json
{
  "status": "saved",
  "transactions": [
    {
      "transaction_id": "txn_x",
      "type": "expense",
      "amount": 35000,
      "category_name": "Food & Beverage",
      "account_name": "BCA Debit"
    }
  ],
  "reply": {
    "type": "transaction_saved"
  }
}
```

Possible statuses:
- `saved`
- `needs_clarification` (the question is parked; the next message from the same user in the same conversation is read as the answer, see ARCHITECTURE §8)
- `cancelled` (the owner said "batal" / "gak jadi" to an open question)
- `clarification_abandoned` (3 questions without a complete answer)
- `ignored`
- `rejected`
- `duplicate`

### listTransactions
Input filters:
- `from_date`
- `to_date`
- `type`
- `category_id`
- `account_id`
- `source_channel`
- `page`
- `page_size`

Output: items, total count (if efficiently available), page metadata.

### getOverview
One round trip for the overview page, so Apps Script starts once and each sheet is read once.

Input: `month` (`YYYY-MM`, invalid values fall back to the current month) and optional `fresh: true` to skip the cache (the ↻ button).
Output: `summary` (same shape and rules as `getDashboardSummary`) plus that month's transactions of all types, newest first, at most 1000 (`truncated: true` when more exist). The browser filters by type locally.

Caching:
- The result is cached server-side in the Apps Script script cache (`CacheService`), never in the browser's storage, for 5 minutes.
- The cache key includes a data version that every repository write (`appendRow` / `updateRow`) bumps, so chat messages, reversals, and settings changes show up on the next load.
- Edits made by hand in Google Sheets do not bump the version; they appear after at most 5 minutes, or immediately with ↻.
- Payloads are stored in ≤30K-character chunks to stay under the 100 KB per-value limit. A missing chunk is a cache miss.

### getDashboardSummary
Input: selected month or date range.  
Output:
- total income
- total expenses
- net cash flow
- expense by category
- budget progress
- recent transactions
- savings rate (define denominator consistently; default: net savings / income, only when income > 0)

## 8. Outbound channel adapter contract

Channel-neutral message:
```json
{
  "type": "transaction_saved",
  "text": "Tersimpan: Makan siang — Rp35.000 — BCA Debit.",
  "transactions": [],
  "actions": []
}
```

Adapters translate to:
- Slack Block Kit message.
- Telegram text/inline keyboard.
- Future WhatsApp supported message/template format.

Reply delivery is separate from transaction commit. A messaging outage must not undo a saved transaction.

## 9. Error codes

| Code | Meaning | Retry |
|---|---|---|
| `INVALID_SIGNATURE` | Webhook/gateway auth failed | No |
| `UNAUTHORIZED_USER` | User not allowlisted | No |
| `DUPLICATE_EVENT` | Event already processed | No |
| `INVALID_PAYLOAD` | Invalid schema | No |
| `AI_UNAVAILABLE` | Gemini transient failure | Yes, bounded |
| `AI_INVALID_OUTPUT` | Output failed schema | Maybe once |
| `VALIDATION_FAILED` | Business validation failed | No |
| `SHEETS_UNAVAILABLE` | Temporary Sheets failure | Yes |
| `QUOTA_EXCEEDED` | GAS quota/runtime issue | Delayed retry |
| `REPLY_DELIVERY_FAILED` | Channel reply failed | Separate retry |

## 10. File/receipt flow

1. Gateway validates that the message is from an authorized user.
2. Adapter resolves the platform attachment using platform credentials.
3. Validate MIME type, byte size, and image dimensions where feasible.
4. Pass image bytes or a private temporary storage reference to the receipt processing service.
5. Gemini extracts candidate fields.
6. Backend validates and saves transaction.
7. If configured, store original receipt in a private Drive folder and persist its file ID.
8. Never put public Drive links in chat or database.

## 11. Rate limiting and payload limits

- Apply per-user and per-platform rate limits in Worker.
- Set maximum text length, attachment count, and image size.
- Reject unsupported MIME types.
- Protect Apps Script endpoint against accidental public abuse with HMAC, timestamp, nonce, and allowlisted action.
