# Numi — Product Requirements Document

**Version:** 1.0  
**Status:** Development baseline  
**Timezone:** Asia/Jakarta  
**Currency:** IDR (integer rupiah)

## 1. Product summary

Numi is a personal finance system where the owner records transactions through chat. Slack is the first channel, Telegram is the second, and WhatsApp is a future adapter. A shared backend interprets text and receipt images with Gemini, validates extracted data, saves valid transactions automatically to Google Sheets, and presents financial activity in a private web dashboard.

## 2. Goals

- Make transaction capture fast enough to happen immediately after spending.
- Accept natural Indonesian language and common shorthand (e.g. `35rb`, `1,5 juta`).
- Extract transaction details from receipt photos.
- Apply consistent categories and account mappings across all channels.
- Automatically save only complete, validated, sufficiently confident transactions.
- Provide trustworthy budget, cash-flow, account, and spending reports.
- Keep channel-specific code separate from financial business logic.

## 3. Non-goals for MVP

- Multi-user household or commercial accounting.
- Bank account aggregation or automatic bank feeds.
- Payment execution, bill payment, or transfers between banks.
- Investment portfolio valuation or tax advice.
- WhatsApp implementation in the first release.
- A relational database migration in the MVP.
- Treating AI output as authoritative without deterministic validation.

## 4. Target user and primary use cases

**Primary user:** one owner using personal Slack and Telegram accounts.

1. Record an expense using a short text message.
2. Record multiple transactions in one message.
3. Upload a receipt image and extract merchant, date, items, and total.
4. Ask for a clarification when the account, amount, date, or transaction meaning is unclear.
5. Correct or reverse a transaction.
6. Ask for daily/monthly summaries and remaining budget.
7. Review and manage transactions in a web dashboard.

## 5. User experience rules

- A valid, complete transaction is saved automatically.
- The bot confirms what it saved, including amount, category, account, and transaction reference.
- Missing or ambiguous required information triggers one concise clarification question.
- Low-confidence extraction is never silently saved.
- Receipt extraction must prefer the final amount paid, not subtotal, unless the user explicitly requests otherwise.
- Multiple transactions are saved atomically where practical; if partial persistence occurs, the response must identify which items succeeded.
- Every response is sent to the originating channel/conversation.
- User-facing dates and times use Asia/Jakarta.
- No sensitive account numbers, card numbers, PINs, passwords, or authentication codes are requested or stored.

## 6. Functional requirements

### FR-01 Channel ingestion
The system shall receive Slack and Telegram events through Cloudflare Workers, validate platform authenticity, normalize events, and enqueue them for asynchronous processing.

### FR-02 Future channel compatibility
The normalized event contract shall support a future WhatsApp adapter without changes to transaction services or database schema.

### FR-03 Text parsing
The system shall extract one or more transactions from Indonesian natural-language messages, including shorthand currency expressions.

### FR-04 Receipt parsing
The system shall accept supported image attachments, send them to Gemini for structured extraction, and retain receipt images privately only when configured.

### FR-05 Categorization
The system shall map AI suggestions to active category IDs from the configured category master. AI must not create master categories.

### FR-06 Account resolution
The system shall map payment/account mentions to active account IDs. Ambiguous or unknown accounts require clarification.

### FR-07 Validation and auto-save
The system shall save a transaction automatically only when mandatory fields are valid, account/category references resolve, amount is a positive integer, event is not a duplicate, and confidence meets the configured threshold.

### FR-08 Transaction lifecycle
The system shall support create, read, update, and reverse operations. Reversal must preserve audit history; hard deletion is not the default behavior.

### FR-09 Transfers
The system shall record transfers with source and destination accounts. Transfers shall not be included in income or expense totals.

### FR-10 Budgeting
The system shall store monthly category budgets and calculate actual spending and remaining budget from confirmed expense transactions.

### FR-11 Dashboard
The web dashboard shall show income, expenses, net cash flow, category breakdown, budget progress, transaction history, and filters.

### FR-12 Reporting
The system shall provide daily, weekly, and monthly summaries with consistent calculation rules.

### FR-13 Auditability
The system shall record transaction creation, edits, reversals, event processing status, and relevant errors.

### FR-14 Duplicate prevention
The same source event shall not create transactions more than once, including during queue retries.

### FR-15 Access control
Only the owner's allowlisted platform identities and authenticated dashboard session may access financial data.

### FR-16 Coffee tracker
The system shall report coffee spending for a period (total, transaction count, average, today's coffee, previous-period comparison, favorite menu or place seen at least twice) in a **Coffee Corner** card on the dashboard home page (no separate menu) and as `/numi kopi`. It is a read-only view over confirmed expense transactions that mention coffee in the description, merchant, or category name. It stores no new data and never changes income, expense, budget, or account totals; transfers and reversed transactions are excluded. It also tracks today's coffee (amount and number of purchases) against an optional owner-set **daily coffee budget** (`Settings.coffee_daily_budget`, integer rupiah, 0 = off) and counts the days above it. The coffee budget is a tracker only: it is not a category budget and never changes any total. Cup counts are out of scope until the transaction schema carries them.

### FR-17 Credit-card bills
The system shall show, per active `credit_card` account, what is still due on the last printed statement, when it is due, and what has been charged since (the running amount that goes into the next bill), in a **Tagihan kartu** card on the dashboard home and as `/numi tagihan`. The owner sets a **statement day** (1–31), an optional **due day**, and an optional **opening balance** (debt from before Numi) on the account.

- Read-only over confirmed transactions: a card purchase is an expense (counted once, when spent); a repayment is a **transfer** into the card account and only lowers the bill; a refund (income on the card) and a cash advance (transfer out of the card) also move it. Nothing adds to or double-counts income/expense totals.
- Purchases up to and including the statement day belong to that statement. The due date is the first `due_day` after the statement date (next month when `due_day` ≤ `statement_day`); days clamp to the month length.
- Unpaid older bills carry forward; overpayment first covers the statement, then the running purchases, and is never shown as a negative amount.
- A card without a statement day only reports its total debt and asks the owner to set the day.
- The latest reconciled statement replaces the ledger balance through that date. Include same-day credits only when the owner confirms they posted after printing. Later cycles carry the net balance forward. Clearing reconciliation restores the ledger calculation.
- An installment schedule replaces a confirmed credit-card purchase only in bill calculations. The original expense remains in its purchase period. The next bill includes the scheduled principal, the final installment uses the remaining principal, and later principal remains outstanding. Reversed purchases drop out. Interest and fees require separate confirmed transactions.

## 7. Data and business rules

- `income`: increases income totals.
- `expense`: increases expense totals.
- `transfer`: moves value between accounts and is excluded from income/expense totals.
- Amounts are stored as integer IDR.
- Credit-card purchases are expenses.
- Credit-card repayments are transfers/settlements, not a second expense.
- Savings contributions between owned accounts are transfers, not expenses.
- Refund treatment must be explicit: record as an income/refund category or link as a reversal according to the selected policy.
- Reversed transactions are excluded from normal financial aggregates.
- All calculations use confirmed, non-reversed records only.
- Dates are stored in ISO format and interpreted in `Asia/Jakarta`.

## 8. Non-functional requirements

### FR-18 Multi-turn clarification
When Numi asks a question, the owner's next message in the same conversation is read as the answer.

- The question and the half-extracted candidate are parked in `PendingClarifications`. Only the same channel, user and conversation (a Slack thread in a channel; the whole DM or Telegram chat) can answer it; a message anywhere else is a new message.
- The answer and the parked candidate go back through the AI (or straight on, when the answer is just an account name and only the account was missing), then the normal validation and save path. Numi never saves before every mandatory field is valid, and never says it saved before the commit succeeds.
- A question expires after `CLARIFICATION_TTL_MINUTES` (default 30). After 3 questions on one message Numi stops and asks the owner to resend it in one message. "batal" / "gak jadi" cancels. A receipt photo is never an answer.
- A platform retry of the same event repeats the question instead of asking twice.
- The Slack `/numi` command opens a **button menu**: every command that needs no keyword (today, week, month, budget, pace, categories, accounts, coffee, card bills, recent, debts, review, undo-last, dashboard) is one click, and the answer replaces the menu with a "← Menu" button. Undo-last shows the transaction and asks for "Ya, batalkan" before reversing anything. Typed commands keep working, and keyword commands (`cari`, `kategori <nama>`, `rekening <nama>`) are still typed.
- On Slack, when the question is about the account, Numi shows one **button per active account plus "Batal"**. A click is the same as typing that account name in the thread (same matching, validation and save path); the buttons are then replaced by "✅ Kamu pilih …". Only the owner's clicks are accepted, and buttons never carry amounts or transactions.

### FR-19 Budget allocation per account
The owner shall be able to allocate a category's budget to one account (e.g. "Makan" and "Hiburan" to one card) and see, per account, which budgets it carries, which categories it actually paid for, and whether they are on track.

- One account per category, for every period, set in **Pengaturan > Anggaran**. Optional: a category without an account keeps working as before.
- A category's budget is measured against its spending from **all** accounts, so the numbers equal the Anggaran card. The part paid from another account is shown as "dari rekening lain".
- Categories paid from an account but not allocated to it are listed as "Di luar alokasi" with their own budget status.
- Status: **Lewat** when spending exceeds the budget; **Perlu dijaga** when the used percentage is more than 10 points ahead of the elapsed period (same rule as `/numi jatah`); otherwise **On track**. A finished period counts as 100% elapsed. An account is "Perlu dijaga" when any of its categories needs attention.
- The dashboard card **Per rekening** and `/numi rekening [nama]` use the same calculation. Transfers (including card repayments), income and reversals never count. Allocations and account names are never sent to the AI.

### Security
- Verify Slack request signatures and timestamps.
- Verify Telegram webhook secret token.
- Authenticate Worker-to-Apps-Script requests using a timestamped HMAC envelope.
- Store secrets in Cloudflare Secrets and Apps Script Script Properties, never in source control or spreadsheet cells.
- Restrict dashboard access to the owner.
- Do not make receipt files public.
- Minimize data sent to the AI provider.

### Reliability
- Queue incoming events and process asynchronously.
- Implement idempotency, bounded retries, and dead-letter handling.
- Use Apps Script `LockService` around critical writes.
- Batch spreadsheet reads and writes.
- Record failures with correlation IDs.

### Performance
- Acknowledge Slack events within the platform deadline; do not wait for Gemini or Sheets writes.
- Process AI work asynchronously.
- Cache category/account master data with safe invalidation.
- Paginate transaction history.

### Maintainability
- Keep adapters, services, repositories, and presentation separate.
- Validate all external and AI-generated data at runtime.
- Use consistent error codes and structured logs.
- Include unit and integration tests for financial calculations.

## 9. MVP acceptance criteria

- Slack text expense and income input works.
- Slack receipt image input works.
- Telegram text and receipt input use the same transaction engine.
- Multi-transaction messages are parsed correctly.
- Valid transactions auto-save.
- Ambiguous transactions ask for clarification.
- Duplicate webhook deliveries do not duplicate records.
- Transfers do not affect income/expense totals.
- Corrections and reversals preserve audit history.
- Dashboard totals match repository calculations.
- Unauthorized users cannot read or write financial data.
- Tests cover amount parsing, validation, transfers, budgets, duplicate events, and reversals.

## 10. Success metrics

- Median time from message to confirmation.
- Percentage of transactions saved without clarification.
- Receipt extraction correction rate.
- Duplicate transaction rate (target: zero).
- Dashboard/report reconciliation errors (target: zero).
- Percentage of transactions captured on the day they occur.
