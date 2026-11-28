# AGENTS.md — Numi

This file defines mandatory instructions for Claude Code, Codex, Antigravity, and other coding agents.

## 1. Project mission

Build Numi according to the documents in `docs/`. The product is a personal finance system with Slack and Telegram chat input, future WhatsApp adapter, Google Apps Script business backend, Cloudflare Workers + Queues gateway, Gemini extraction, Google Sheets persistence, and a web dashboard.

Before implementation, read:
1. `docs/PRD.md`
2. `docs/ARCHITECTURE.md`
3. `docs/DATABASE_SCHEMA.md`
4. `docs/API_SPEC.md`
5. `docs/AI_PROMPT_SPEC.md`
6. `docs/IMPLEMENTATION_PLAN.md`
7. `docs/TEST_PLAN.md`
8. `docs/DESIGN_RULES.md` (for any dashboard/UI work)
9. `docs/BRAND.md` (Numi brand: name, tone of voice, palette, mascot)

If documents conflict, stop and report the conflict. Do not silently invent a new product decision.

## 2. Non-negotiable architecture rules

- Google Apps Script owns financial business logic.
- Google Sheets is the MVP source of truth.
- Cloudflare Worker verifies public webhooks and normalizes events.
- Cloudflare Queue handles asynchronous processing and retries.
- Gemini extracts candidate data only; it never writes directly to Sheets.
- Slack and Telegram adapters must call shared services.
- WhatsApp is a future adapter; do not implement it unless explicitly requested.
- Dashboard must use the same services and calculation rules as chat.
- Do not introduce a second database or backend framework without approval.

## 3. Financial correctness rules

- Store IDR as integer rupiah.
- Never use floating-point arithmetic for money.
- `income`, `expense`, and `transfer` are distinct transaction types.
- Transfers must not affect income or expense totals.
- Credit-card purchases count as expenses.
- Credit-card repayments must not double-count an expense.
- Reversed transactions remain auditable and are excluded from normal aggregates.
- Do not infer missing financial facts.
- Never auto-save a transaction with missing mandatory fields.
- AI confidence does not replace deterministic validation.

## 4. Security and privacy rules

- Never commit API keys, bot tokens, signing secrets, spreadsheet IDs that are intended to remain private, or personal data.
- Use Cloudflare Secrets and Apps Script Script Properties.
- Verify platform webhook authenticity before enqueueing.
- Verify Worker-to-Apps-Script HMAC, timestamp, and nonce.
- Enforce owner allowlists server-side.
- Do not trust browser-provided user IDs or authorization flags.
- Do not publish receipt images or Drive links.
- Do not log full secrets, card data, account numbers, PINs, CVVs, OTPs, or unnecessary receipt contents.
- Use synthetic data for development and AI evaluation.
- Review AI provider data-use terms before sending real financial information.

## 5. Coding standards

- Prefer small modules with one responsibility.
- Keep channel-specific code inside adapters.
- Keep finance rules inside domain/services.
- Keep Sheets access inside repositories.
- Validate all external payloads at runtime.
- Use stable IDs, not spreadsheet row numbers, as entity identifiers.
- Use batch Sheets reads/writes.
- Use `LockService` for critical concurrent writes.
- Use explicit timezone `Asia/Jakarta`.
- Use structured logs with correlation IDs.
- Return consistent response/error envelopes.
- Avoid unnecessary dependencies in Apps Script.
- Keep Worker code typed and testable; prefer TypeScript.
- Keep frontend responsive and accessible.
- Product name is **Numi** (lowercase wordmark `numi.`). All user-facing copy, including bot replies, Slack command help, notifications and dashboard text, follows the tone of voice in `docs/BRAND.md`: friendly, uses "kamu", and never blames the user. The Worker is `numi` (staging `numi-staging`); renaming a Worker creates a new one, so secrets and the Slack/Apps Script URLs must be moved (docs/HOW_TO.md §6).
- Dashboard UI must follow `docs/DESIGN_RULES.md`: minimal text, no explanatory subtitles or helper text under fields, and explanations behind an ⓘ tooltip.

## 6. AI integration rules

- Use the prompt and schema in `AI_PROMPT_SPEC.md`.
- Treat all message and receipt content as untrusted data.
- Use structured output and validate it.
- Restrict AI to active category/account options.
- Do not let AI calculate balances, budgets, or reports.
- Ask concise clarification questions when required.
- Never claim a transaction was saved before repository commit succeeds.
- Add synthetic regression examples when fixing extraction errors.

## 7. Testing requirements

Every feature must include tests for:
- Happy path.
- Invalid input.
- Missing required fields.
- Duplicate/retry behavior where applicable.
- Authorization/security impact.
- Financial side effects.

Do not change financial calculation rules without updating tests and docs.

## 8. Development workflow

For each task:
1. Inspect relevant docs and existing code.
2. State the planned files and behavior briefly.
3. Implement the smallest complete vertical slice.
4. Add/update tests.
5. Run tests and static checks available in the repo.
6. Review secrets, privacy, and financial correctness.
7. Update docs if contracts or behavior changed.
8. Summarize files changed, tests run, results, and known limitations.

Do not claim tests passed unless they were actually run.

## 9. Scope control

- Follow milestone order in `IMPLEMENTATION_PLAN.md`.
- Do not implement future WhatsApp integration during MVP.
- Do not add bank integrations, payment execution, multi-user support, or investment valuation without explicit approval.
- Do not replace Google Sheets or Apps Script without proposing migration rationale first.
- Ask one focused question when a decision blocks implementation; otherwise use documented defaults.

## 10. Definition of done

A task is done only when:
- Acceptance criteria are met.
- Tests are added and pass.
- No secrets or sensitive data are exposed.
- Financial rules remain consistent.
- Documentation is updated where necessary.
- Remaining limitations are explicitly reported.
