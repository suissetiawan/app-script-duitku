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

## 11. antislop

The owner asked for the antislop skills on 25 December 2026, set up like the portfolio project: mode **during**. Treat it as an explicit instruction and do not ask again.

- Design direction comes from `docs/BRAND.md` and `docs/DESIGN_RULES.md`; antislop filters on top of it. Exceptions those files mark as chosen by the product owner (mascot, Coffee Corner, KPI icons, the ✦ on AI cards) are approved overrides.
- Existing copy that breaks a rule, such as em dashes in older Slack replies, is changed only when the task touches it or the owner asks for an audit.
- It does not apply to backend, data, infrastructure, or test-only work.

<!-- antislop:start -->
## antislop
For UI, copy, people, mobile layout, code comments, or a pixel clone from a reference, read these installed skill files directly (use these paths even if a same-named global skill exists):
- Core filter, UI, copy, or code comments: `antislop`: `.agents/skills/antislop/SKILL.md`
- UI / visual: `antislop-ui`: `.agents/skills/antislop-ui/SKILL.md`
- Copy & text: `antislop-copywriting`: `.agents/skills/antislop-copywriting/SKILL.md`
- People: `antislop-human`: `.agents/skills/antislop-human/SKILL.md`
- Mobile / responsive: `antislop-layoutmobile`: `.agents/skills/antislop-layoutmobile/SKILL.md`
- Code comments: `antislop-code`: `.agents/skills/antislop-code/SKILL.md`
- Pixel clone or measured design spec: `antislop-pixel`: `.agents/skills/antislop-pixel/SKILL.md`
Before starting UI, web, copy, or code comment work, follow the core's "Two Usage Modes" section in strict order: explicit session instruction first, then global preference, then ask. A session instruction always wins. For a resolved mode, say `antislop active: <mode> (session override).` or `antislop active: <mode> (global preference).` once before presenting findings or making edits, using the actual mode and source. Acknowledging the user's request without naming the source does not replace this notice. For a task with no UI, copy, interface, or comment surface, do not load or apply antislop and do not ask the mode question.
Only an explicit choice of antislop during or after selects a session mode. A request to review, audit, or avoid file edits does not select a mode; read the global preference in that case. Another skill's mode does not select antislop's mode.
If the mode is unresolved, ask during/after and end the response; wait for the answer before any UI review, planning, or concept. For read-only tasks, put the active-mode notice only at the start of the final answer, never in progress messages. For editing tasks, announce before the first edit and omit it from the final answer.
To update antislop later: `npx antislop-ai --update`, or run `npx antislop-ai` and pick Overwrite them.
<!-- antislop:end -->
