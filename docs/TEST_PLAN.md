# Numi — Test Plan

**Version:** 1.0

## 1. Test objectives

Verify transaction correctness, safe AI extraction, secure channel ingestion, idempotent event processing, dashboard reconciliation, and recoverability.

## 2. Test layers

1. Unit: pure domain rules, amount/date parsing, validation, calculations.
2. Component: repositories, Gemini schema validation, channel adapters.
3. Integration: Worker → Queue → Apps Script → Gemini/Sheets.
4. End-to-end: Slack, Telegram, receipt, dashboard.
5. Security: signature, authorization, replay, injection, data exposure.
6. Resilience: retries, duplicate deliveries, quotas, partial failures.

## 3. Functional test cases

| ID | Scenario | Expected |
|---|---|---|
| TC001 | Expense `35rb` | Amount stored as 35000 |
| TC002 | Amount `1,5 juta` | Amount stored as 1500000 |
| TC003 | Income salary 9,3 juta | Income saved as 9300000 |
| TC004 | Multiple expenses in one message | Each candidate independently validated |
| TC005 | Missing account | Clarification; no auto-save |
| TC006 | Unknown category | Clarification or configured fallback; no invented category |
| TC007 | Transfer BRI → BCA | Transfer saved; income/expense unchanged |
| TC008 | Credit-card purchase | Expense saved to credit-card account |
| TC009 | Credit-card repayment | Settlement/transfer; no duplicate expense |
| TC010 | Reversal | Original excluded from totals; audit retained |
| TC011 | Edit description | Transaction updated and audited |
| TC012 | Edit amount | Amount updated; reports recalculate |
| TC013 | Duplicate event | No second transaction |
| TC014 | Receipt with clear total | Total paid extracted |
| TC015 | Receipt subtotal and total differ | Final paid amount selected |
| TC016 | Blurry receipt | Clarification/resend request |
| TC017 | Unsupported image MIME | Rejected safely |
| TC018 | Budget calculation | Planned minus eligible actual expense |
| TC019 | Reversed expense | Excluded from actual budget |
| TC020 | Dashboard monthly total | Matches report service |
| TC021 | Coffee tracker, confirmed expense mentioning coffee | Counted once; total expense unchanged |
| TC022 | Coffee tracker, reversed / transfer / income mentioning coffee, or "matcha latte" | Not counted |
| TC023 | Coffee tracker, category keyword `kopi` on Food & Beverage | Does not make unrelated Food rows count |
| TC024 | Coffee tracker, running period | Compared with the same number of days of the previous period |
| TC025 | `getCoffeeStats` without a valid session | Rejected; future/malformed month falls back to the running period |
| TC026 | Coffee daily budget saved via `saveCoffeeSettings` | Today and over-budget days use it; totals and category budgets unchanged; invalid values (negative, decimal, `30.000`, > 10.000.000) and missing session rejected |
| TC027 | Credit-card bill, statement day, repayment (transfer into the card), refund, cash advance, opening balance | Statement, paid, remaining and running amounts reconcile; purchases on the statement day belong to it; repayment never counts as expense; unpaid bills carry over; overpayment never goes negative |
| TC028 | Credit-card due date and status | Due date is the first `due_day` after the statement (next month when not later); day 31 clamps to short months; `due_soon` at 0–3 days, `overdue` after; reversed, pending, future and invalid-amount rows ignored |
| TC029 | `saveAccount` credit-card fields | Strict 1–31 days and integer rupiah; due day needs statement day; unsent fields unchanged; non-card types cleared; missing columns added on an older sheet; unauthorized caller rejected; audit entry written |
| TC030 | `getCreditCardBills` / `/numi tagihan` | Requires a valid session; only active credit cards; most urgent first; friendly text with no card or no statement day |
| TC031 | Multi-turn clarification: question parked, answer completes the save | Pending row created; the AI receives question, original wording and previous candidate; transaction saved once with the answered account; row `resolved` |
| TC032 | Clarification matching and security | Other user, other conversation, other channel, a new top-level Slack message, an expired question, a receipt photo, and a missing user/conversation id are never read as an answer |
| TC033 | Clarification lifecycle | Vague answer asks again on the same row; 3 turns then give up and cancel; "batal" cancels without AI or save; a failed save keeps the question open; a platform retry repeats the question once; a pending-tab failure never blocks a normal message |
| TC034 | Slack account buttons (Apps Script side) | Buttons (one per active account + Batal) only for Slack, when the question is about the account, a transaction lacks one, and there are at most 8 accounts; chat delivery passes them to the gateway; plain replies have no `buttons` field |
| TC035 | Slack interactivity endpoint | Bad signature rejected (401); non-owner click ignored; unknown action, empty value and non-button payloads ignored; owner click returns 200 at once, swaps the buttons for the chosen label via a Slack-only `response_url`, and dispatches a text event in the same conversation/thread; works with and without the queue |
| TC036 | `/numi` button menu (Apps Script) | `/numi`, `help` and unknown commands return the menu rows; each button value is a known command; other answers get "← Menu"; `batal` previews with a confirm button carrying the id and reverses nothing until the confirm value is run; nothing to cancel gives no confirm pair |
| TC037 | `/numi` button clicks (Worker) | Only the owner's signed clicks run; menu replaced by "⏳" first, then the answer and "← Menu"; unsafe values, foreign `response_url`, wrong action ids ignored; staging uses `/numi-staging`; typed `/numi` renders the menu buttons |
| TC038 | Yearly log archive | Only `ProcessedEvents`, `AuditLogs` and closed `PendingClarifications` older than `ARCHIVE_KEEP_DAYS` move, into `<Tab>_<year>`; recent rows, open questions, rows without id or valid timestamp stay; financial tabs are never touched; interleaved rows and the header row survive; a rerun after a crash does not duplicate; nothing is removed unless every row is verified in the archive; header drift is handled; preview changes nothing; measure reports size and marks financial tabs; the trigger replaces rather than stacks |
| TC039 | App version label | `versionLabel` shows only the tag for `v1.7.0 (sha)` and keeps staging labels; the Worker passes `APP_VERSION` to Apps Script; `/numi versi` answers with the tag, rejects junk values and says so when unknown; the menu footer carries it |
| TC040 | Budget allocation per account | Budget measured against spending from all accounts; outside-allocation spending listed once with its own status; account amounts add up to total expense; transfers, income and reversals excluded; idle allocated accounts listed; older sheets without the column work; unknown/inactive account and income category rejected; dashboard and `/numi rekening` agree; AI facts carry no account names |
| TC041 | Chat save fails half-way | Failed write says "not saved" and the same message processed again is saved; rows already written make it a duplicate and repair the event; one write per message; audit/ledger failure after the write still reports saved |
| TC042 | Dashboard save sent twice | Same `request_id` saves one transaction, debt or payment and returns the first record; new or missing ID saves a new one; malformed ID rejected; payment written without the debt update is completed by the resend |
| TC043 | Signed envelope replayed | Second use of a nonce gets `REPLAYED_NONCE` and runs nothing; an invalid signature does not use up the nonce; cache outage does not block requests |
| TC044 | Overview in one call | `coffee` and `card_bills` equal the separate calls for running, past and future months; Transactions read once; a failing card is `null` and the page still loads; session required |
| TC045 | Page cache | Fresh copy sends no request; save outdates only its own pages; an answer requested before a save never replaces a newer one; late answers after logout dropped; unsaved settings survive a background refresh |
| TC046 | No message left without a reply | A stuck Gemini call is cut off within its budget and a fallback model is tried; an unexpected failure and an AI failure both send a chat reply without internal details; delivery is retried only after the Worker stopped waiting; a button answer is saved without AI; overdue questions in other threads become `expired` |
| TC047 | Dashboard credit card stack | Swipe repeatedly from the same coordinates between configured and unconfigured cards. Dialog bounds and stack position stay fixed, including when scrolled. Only the selected details are visible and keyboard accessible. Tap a name or press Enter on a dot and check the transaction filter. Switching sends no request. A single card hides the pager. Zero cards omit the section. |

On mobile, tap the name, whitespace and arrow in Rekening and Kategori. Each tap with up to 12 px movement should open one editor. Scrolling must keep it closed.

## 4. Channel tests

Verify reconciled same-day payments once across a year boundary, early payments across payday periods, repeated saves, authorization, invalid plans, duplicate purchase IDs, final installment remainder, reversals and unchanged original expense.

### Slack
- Valid signature accepted.
- Invalid signature rejected.
- Stale timestamp rejected.
- URL verification challenge handled.
- Bot/self messages ignored.
- Duplicate event ignored.
- Message acknowledged within platform deadline.
- Thread/channel reply sent to correct conversation.
- Unauthorized Slack user rejected.

### Telegram
- Correct webhook secret accepted.
- Incorrect secret rejected.
- Text update normalized.
- Photo update resolved securely.
- Duplicate update ignored.
- Reply sent to correct chat.
- Unauthorized user rejected.

### Cross-channel
- Same transaction sent separately from Slack and Telegram is treated as two user actions unless an explicit cross-channel duplicate fingerprint policy is enabled.
- Same provider event retry is always idempotent.
- Both channels use identical account/category/transfer rules.

## 5. AI evaluation dataset

Create a versioned synthetic dataset with:
- Indonesian colloquial expressions.
- Currency shorthand.
- Missing account.
- Ambiguous dates.
- Multiple transactions.
- Transfers.
- Credit-card settlements.
- Receipts with discounts, taxes, service charges, tips, and multiple totals.
- Low-quality and rotated receipts.
- Prompt injection text printed on a mock receipt.

Measure:
- Amount exact-match accuracy.
- Transaction type accuracy.
- Account resolution accuracy.
- Category accuracy.
- Receipt total accuracy.
- Clarification precision.
- False auto-save rate.

The most important safety metric is false auto-save rate. Prefer clarification over incorrect silent persistence.

## 6. Security tests

- Forged Slack signature.
- Replayed Slack timestamp.
- Invalid Telegram secret token.
- Replayed Worker-to-GAS nonce.
- Invalid HMAC.
- Expired gateway timestamp.
- Unauthorized user ID.
- Unauthorized dashboard session.
- Cross-user data access attempt.
- Oversized message/image.
- Unsupported MIME type.
- Prompt injection in message and receipt.
- Secrets absent from logs and frontend bundle.
- Private receipt file is not publicly accessible.

## 7. Reliability tests

- Queue redelivery.
- Apps Script timeout.
- Gemini 429/5xx.
- Sheets transient error.
- Outbound reply failure after successful commit.
- Lock contention.
- Partial batch write failure.
- Dead-letter routing.
- Recovery/replay without duplicate transactions.

A channel reply failure must not undo a transaction already committed.

## 8. Financial reconciliation tests

For a selected period:
- Income = sum of confirmed, non-reversed income.
- Expenses = sum of confirmed, non-reversed expenses.
- Net cash flow = income - expenses.
- Transfers excluded from income and expense.
- Budget actual = eligible expenses for category/month.
- Remaining budget = planned - actual.
- Savings rate = documented formula, only when income > 0.

Test edge cases: zero income, negative net cash flow, overspent budget, reversed transaction, refund, and month boundary in Asia/Jakarta.

## 9. Exit criteria

- All P0 test cases pass.
- No critical/high security issue remains.
- No duplicate event creates duplicate transaction.
- Financial calculations reconcile.
- AI evaluation meets agreed thresholds on synthetic dataset.
- Failure and recovery paths are demonstrated.
- Production data is not enabled until privacy and provider terms are reviewed.
