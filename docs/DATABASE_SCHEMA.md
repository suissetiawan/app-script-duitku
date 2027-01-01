# Numi — Database Schema

**Storage:** Google Sheets  
**Version:** 1.0  
**Primary key strategy:** generated stable string IDs; never use row numbers as identifiers.

## 1. Conventions

- Tab names are exact and case-sensitive.
- First row contains the exact headers below.
- Dates use `YYYY-MM-DD`.
- Datetimes use ISO 8601 with timezone offset or UTC consistently; display in `Asia/Jakarta`.
- Monetary values are integer IDR.
- Boolean values are `TRUE` / `FALSE`.
- IDs are immutable.
- References point to IDs, not display names.
- Use `status` fields instead of hard deletion where auditability matters.

## 2. `Transactions`

| Column | Type | Required | Notes |
|---|---|---:|---|
| transaction_id | string | yes | PK, e.g. `txn_<uuid>` |
| date | date | yes | Transaction local date |
| type | enum | yes | `income`, `expense`, `transfer` |
| category_id | string | conditional | Required for income/expense; optional/system category for transfer |
| amount | integer | yes | Positive IDR amount |
| account_id | string | conditional | Account for income/expense; source account for transfer |
| to_account_id | string | conditional | Required for transfer |
| description | string | yes | Short human-readable description |
| merchant_name | string | no | Receipt merchant |
| source_channel | enum | yes | `slack`, `telegram`, `whatsapp`, `web`, `manual` |
| source_event_id | string | no | Original platform event ID; for `web`, the client's `request_id` |
| source_message_id | string | no | Original platform message ID |
| receipt_file_id | string | no | Private Drive file ID or opaque reference |
| status | enum | yes | `confirmed`, `reversed`, `needs_review` |
| confidence | number | no | AI confidence 0–1; not sole validation criterion |
| created_at | datetime | yes | Creation timestamp |
| updated_at | datetime | yes | Last update |
| reversed_by_transaction_id | string | no | Reversal relationship |
| notes | string | no | Optional user/system note |

Constraints:
- `amount > 0`.
- `transfer`: `account_id != to_account_id`, both accounts active.
- `income` / `expense`: active category with matching category type.
- `reversed` rows excluded from normal totals.
- For transfer, `category_id` may be blank or a configured transfer category, but transfer is always identified by `type`.

## 3. `Accounts`

| Column | Type | Required | Notes |
|---|---|---:|---|
| account_id | string | yes | PK |
| account_name | string | yes | Unique display name |
| account_type | enum | yes | `bank`, `cash`, `credit_card`, `investment`, `ewallet`, `other` |
| account_group | string | no | Optional grouping |
| institution | string | no | Bank/provider |
| is_active | boolean | yes | Active flag |
| display_order | integer | no | UI order |
| created_at | datetime | yes | Timestamp |
| updated_at | datetime | yes | Timestamp |
| aliases | string | no | Comma-separated names the owner uses in chat (e.g. `bca, m-bca, qris bca`). Sent to AI for matching |
| ai_notes | string | no | Free-text hint for AI (max 300 chars sent), e.g. "Kantong khusus belanja bulanan" |
| statement_day | integer | no | `credit_card` only: day of month (1–31) the statement is printed. Purchases up to and including it belong to that statement. Blank = bills not tracked |
| due_day | integer | no | `credit_card` only: day of month (1–31) the bill is due; not after `statement_day` means next month. Needs `statement_day` |
| opening_balance | integer | no | `credit_card` only: debt in integer rupiah from before Numi started recording. Repayments recorded in Numi reduce it |
| card_style | string | no | Display preference for bank, ewallet and credit_card accounts. Format: color:issuer:network:contactless. Blank uses defaults. |
| statement_check | JSON | no | Latest bank statement anchor: date, amount in rupiah, includePayments flag for credits posted after printing on that date. |
| installments | JSON | no | Card purchase schedules keyed by transaction_id, with first statement month, months and monthly principal in rupiah. |

Do not store full account numbers, card numbers, PINs, CVVs, passwords, or OTPs.

## 4. `Categories`

| Column | Type | Required | Notes |
|---|---|---:|---|
| category_id | string | yes | PK |
| category_name | string | yes | Display name |
| category_type | enum | yes | `income` or `expense` |
| parent_category_id | string | no | Optional hierarchy |
| monthly_budget_default | integer | no | Optional default budget |
| keywords | string | no | Comma-separated words that indicate this category. Sent to AI for matching |
| is_active | boolean | yes | Active flag |
| created_at | datetime | yes | Timestamp |
| updated_at | datetime | yes | Timestamp |
| ai_notes | string | no | Free-text hint for AI (max 300 chars sent), e.g. "Netflix, Spotify, langganan digital" |
| daily_limit | integer | no | Daily spending limit in rupiah for expense categories; 0/empty = no alert |
| budget_account_id | string | no | Expense only: FK to `Accounts.account_id` that carries this category's budget, in every period; empty = not allocated. Added automatically on the first allocation |

New columns are appended at the end of existing sheets by re-running `setupDatabaseSchema` (non-destructive). Repositories address columns by header name, so column order is irrelevant.

Initial expense categories:
- Food & Beverage
- Transportation
- Shopping
- Entertainment
- Housing
- Utilities
- Education
- Health
- Family
- Installments
- Other

Initial income categories:
- Salary
- Freelance
- Business
- Investment Return
- Other Income

AI may suggest category names, but backend resolves only existing active `category_id` values.

## 5. `Budgets`

| Column | Type | Required | Notes |
|---|---|---:|---|
| budget_id | string | yes | PK |
| month | string | yes | `YYYY-MM` |
| category_id | string | yes | Expense category |
| planned_amount | integer | yes | Non-negative IDR |
| created_at | datetime | yes | Timestamp |
| updated_at | datetime | yes | Timestamp |

Unique constraint: `(month, category_id)`.

Actual spending:
`SUM(confirmed expense amount)` for the budget month and category, excluding reversed transactions.

Remaining:
`planned_amount - actual_spending`.

## 6. `Goals`

| Column | Type | Required | Notes |
|---|---|---:|---|
| goal_id | string | yes | PK |
| goal_name | string | yes | Goal title |
| target_amount | integer | yes | Positive IDR |
| current_amount | integer | yes | Non-negative IDR |
| target_date | date | no | Optional |
| linked_account_id | string | no | Optional account |
| status | enum | yes | `active`, `completed`, `paused`, `cancelled` |
| created_at | datetime | yes | Timestamp |
| updated_at | datetime | yes | Timestamp |

Goal contributions should be tracked as transfers or a dedicated goal-contribution ledger in a later phase. Do not double-count contributions as expenses.

## 7. `Settings`

| Column | Type | Required | Notes |
|---|---|---:|---|
| setting_key | string | yes | Unique key |
| setting_value | string | yes | Value |
| description | string | no | Meaning |
| updated_at | datetime | yes | Timestamp |

Suggested settings:
- `timezone = Asia/Jakarta`
- `currency = IDR`
- `auto_save_enabled = TRUE`
- `ai_auto_save_threshold = 0.90`
- `pending_clarification_ttl_hours = 24`
- `receipt_storage_enabled = TRUE`
- `default_account_id = ...` (only if user explicitly chooses one)
- `report_enabled = FALSE`: send the daily report
- `report_time = 21:00`: WIB, `HH:00` or `HH:30`
- `report_day = today`: `today` or `yesterday`
- `alerts_enabled = TRUE`: send daily-limit alerts
- `notify_channel = slack`
- `notify_target = C0123ABCD`: Slack channel or user ID (not secret)
- `monthly_enabled = FALSE`: send the monthly report (previous month)
- `monthly_day = 1`: day of month, 1–28
- `monthly_time = 08:00`: WIB, whole hours
- `monthly_ai = TRUE`: include the AI review and suggestions
- `period_mode = monthly`: `monthly` (calendar month) or `payday` (cycle starting on `payday_day` of the previous month through the day before `payday_day` of the ending month, named after the ending month)
- `payday_day = 25`: day of month, 1–31 (clamped to month length), used when `period_mode = payday`
- `coffee_daily_budget = 0`: Coffee Corner daily coffee budget in integer rupiah; `0` or invalid = no budget. Tracker only, never a category budget

Values are written with a leading apostrophe, so Sheets keeps them as text instead of turning `21:30` into a time or `TRUE` into a boolean.

Missing keys fall back to these defaults. The notification keys are edited from the dashboard (Pengaturan → Notifikasi).

Secrets must not be stored in this tab.

## 8. `ProcessedEvents`

| Column | Type | Required | Notes |
|---|---|---:|---|
| event_key | string | yes | PK: `channel:event_id` |
| event_id | string | yes | Provider event ID |
| channel | string | yes | Source channel |
| user_id | string | yes | Platform user |
| status | enum | yes | `received`, `processing`, `completed`, `needs_clarification`, `failed` |
| transaction_ids | string | no | JSON array or delimiter-separated IDs |
| correlation_id | string | yes | Trace identifier |
| retry_count | integer | yes | Default 0 |
| last_error_code | string | no | Sanitized error code |
| received_at | datetime | yes | Timestamp |
| processed_at | datetime | no | Timestamp |

## 9. `PendingClarifications`

Tab for multi-turn clarification. It is created automatically (with these headers) the first time Numi has to ask a question, so no `setupDatabaseSchema` run is needed.

`conversation_id` holds the conversation key: the platform conversation id, plus `:<thread_ts>` for a Slack channel thread. `candidate_json` is `{ intent, transactions[], debts[], original_text, turn }` (`original_text` is at most 300 characters; receipt images are never stored). Rows are kept after they close, with status `resolved`, `expired` or `cancelled`.

| Column | Type | Required | Notes |
|---|---|---:|---|
| pending_id | string | yes | PK |
| event_key | string | yes | Original event |
| channel | string | yes | Channel |
| user_id | string | yes | Owner identity |
| conversation_id | string | yes | Origin conversation |
| candidate_json | string | yes | Validated candidate state |
| question | string | yes | Asked question |
| status | enum | yes | `pending`, `resolved`, `expired`, `cancelled` |
| expires_at | datetime | yes | Expiry |
| created_at | datetime | yes | Timestamp |
| updated_at | datetime | yes | Timestamp |

## 10. `AuditLogs`

| Column | Type | Required | Notes |
|---|---|---:|---|
| audit_id | string | yes | PK |
| entity_type | string | yes | `transaction`, `budget`, `account`, etc. |
| entity_id | string | yes | Target ID |
| action | string | yes | `created`, `updated`, `reversed`, etc. |
| actor_type | string | yes | `owner`, `system`, `ai` |
| actor_id | string | no | Platform ID |
| before_json | string | no | Prior values; redact sensitive fields |
| after_json | string | no | New values |
| correlation_id | string | no | Trace |
| created_at | datetime | yes | Timestamp |

## 11. Optional `ReceiptFiles`

Use only if receipts are stored in Drive.

| Column | Type | Required | Notes |
|---|---|---:|---|
| receipt_file_id | string | yes | PK |
| drive_file_id | string | yes | Private Drive file ID |
| mime_type | string | yes | Image MIME |
| original_name | string | no | Sanitized filename |
| transaction_id | string | no | Linked transaction |
| uploaded_at | datetime | yes | Timestamp |

## 11a. `AiReviews`

Saved AI reviews, reused until the owner regenerates them (dashboard ↻ or `/numi review baru`). This saves Gemini quota. One row per month and scope; regenerating overwrites the row.

| Column | Type | Required | Notes |
|---|---|---:|---|
| review_id | string | yes | PK, `YYYY-MM:mtd` / `YYYY-MM:full` (monthly), or `YYYY-MM:p<day>:mtd` / `YYYY-MM:p<day>:full` (payday) |
| month | string | yes | `YYYY-MM`, stored as text |
| scope | enum | yes | `mtd` or `full` |
| days_counted | integer | no | For `mtd`: the day of the month the review covers |
| summary | string | yes | AI text, sanitized, max 600 characters |
| highlights_json | JSON string | no | Up to 3 items |
| suggestions_json | JSON string | no | Up to 3 items |
| source | string | no | `dashboard`, `slack`, or `monthly_report` |
| generated_at | datetime | yes | When Gemini produced it |

Contains only the AI commentary (derived from aggregates), with no transactions or account data. Run `setupDatabaseSchema` to create the tab. Without it, reviews still work but are not saved.

## 11b. `Debts`

Separate ledger for money owed (`payable`: owner owes counterparty) and money lent (`receivable`: counterparty owes owner). Kept outside `Transactions` so borrowing, lending, and repayments do not inflate monthly income, expense, or budget totals.

| Column | Type | Required | Notes |
|---|---|---:|---|
| debt_id | string | yes | PK, e.g. `dbt_<id>` |
| debt_type | enum | yes | `payable` or `receivable` |
| counterparty | string | yes | Person or party name (max 80 chars) |
| description | string | yes | Short reason/context (max 160 chars) |
| principal_amount | integer | yes | Positive integer IDR |
| paid_amount | integer | yes | Non-negative integer IDR (`0 <= paid_amount <= principal_amount`) |
| remaining_amount | integer | yes | `principal_amount - paid_amount` |
| due_date | date | no | Optional `YYYY-MM-DD` |
| status | enum | yes | `open`, `partial`, `settled`, `cancelled` |
| notes | string | no | Optional note |
| created_at | datetime | yes | Creation timestamp |
| updated_at | datetime | yes | Last update |
| request_id | string | no | ID of the save that created the row; a resend with the same ID is not recorded again. Column added automatically on older sheets |

## 11c. `DebtPayments`

Installment and settlement log linked to `Debts`.

| Column | Type | Required | Notes |
|---|---|---:|---|
| payment_id | string | yes | PK, e.g. `dpm_<id>` |
| debt_id | string | yes | FK → `Debts.debt_id` |
| date | date | yes | `YYYY-MM-DD` (`Asia/Jakarta`) |
| amount | integer | yes | Positive integer IDR (`<= remaining_amount` before payment) |
| notes | string | no | Optional note |
| status | enum | yes | `confirmed` or `reversed` |
| created_at | datetime | yes | Creation timestamp |
| request_id | string | no | ID of the save that created the row; a resend with the same ID is not recorded again. Column added automatically on older sheets |

## 12. Indexing and performance

Sheets has no database indexes. For MVP:
- Load small master tabs into cache.
- Build in-memory maps keyed by IDs during each invocation.
- Keep event lookup data compact; archive old processed events periodically (see §12a).
- Read ranges in batches.
- Write rows in batches.
- Avoid scanning all transactions for every dashboard request; use bounded date ranges and optional cached aggregates.
- If data volume or concurrency becomes material, migrate persistence to a database without changing service contracts.

## 12a. Yearly log archive

`ProcessedEvents` is read in full several times for every chat message while the script lock is held, and `PendingClarifications` in full for every text message, so both slow down as they grow; `AuditLogs` only grows. Old rows of these three tabs are **moved** (copied, verified, then removed) into yearly tabs of the same spreadsheet by `archiveOldLogs`:

| Hot tab | Archive tab | Row id | Moves when |
|---|---|---|---|
| `ProcessedEvents` | `ProcessedEvents_<year>` | `event_key` | `received_at` older than `ARCHIVE_KEEP_DAYS` |
| `AuditLogs` | `AuditLogs_<year>` | `audit_id` | `created_at` older than `ARCHIVE_KEEP_DAYS` |
| `PendingClarifications` | `PendingClarifications_<year>` | `pending_id` | not `pending` and `created_at` older than `ARCHIVE_KEEP_DAYS` |

`<year>` is the Asia/Jakarta calendar year of the row's timestamp. Archive tabs are created on demand with the hot tab's headers (columns added to the hot tab later are added to the archive tab; rows are matched by header name). `ARCHIVE_KEEP_DAYS` defaults to 90 and is never below 30, far longer than any platform retry window.

**Never archived:** `Transactions`, `Debts`, `DebtPayments`, `Accounts`, `Categories`, `Budgets`, `Settings`, `AiReviews`. Reports, account and credit-card balances and the dashboard read the full history, so moving them would change financial results. `measureSheets` reports their size so the decision can be revisited with numbers.
