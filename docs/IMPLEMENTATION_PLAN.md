# Suis Finance Tracker — Implementation Plan

**Version:** 1.0  
**Delivery approach:** vertical slices; Slack first, Telegram second, dashboard after core engine.

## 1. Repository strategy

Recommended monorepo:

```text
suis-finance-tracker/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── API_SPEC.md
│   ├── AI_PROMPT_SPEC.md
│   ├── IMPLEMENTATION_PLAN.md
│   ├── TEST_PLAN.md
│   └── AGENTS.md
├── apps-script/
│   ├── src/
│   ├── tests/
│   ├── appsscript.json
│   └── README.md
├── gateway/
│   ├── src/
│   ├── test/
│   ├── wrangler.toml
│   └── package.json
├── scripts/
│   ├── setup-sheets/
│   └── deployment/
└── README.md
```

Use `clasp` for Apps Script local development and deployment. Keep generated deployment files and secrets out of Git.

## 2. Milestones

### M0 — Project foundation
Tasks:
- Create repository and docs.
- Configure lint/format/test tooling for Worker.
- Configure Apps Script project and `clasp`.
- Create development spreadsheet and initialize tabs/headers.
- Configure Cloudflare Worker, Queue, and dead-letter queue.
- Configure Gemini API key in development.
- Create environment/config validation.

Exit criteria:
- Development environment deploys.
- Sheets initializer creates expected schema.
- Worker health endpoint works.
- No secrets committed.

### M1 — Domain and persistence
Tasks:
- Define transaction/account/category/budget domain models.
- Implement ID generation and money/date utilities.
- Implement Sheets repositories with header mapping.
- Implement transaction validation.
- Implement transaction create/update/reverse.
- Implement transfer rules.
- Implement audit log.
- Implement event idempotency and locking.

Exit criteria:
- Unit tests pass for all transaction types.
- Duplicate event cannot create duplicate transaction.
- Transfer excluded from income/expense aggregates.

### M2 — AI extraction
Tasks:
- Implement Gemini client with configurable model.
- Implement structured output schema validation.
- Implement Indonesian amount parsing fallback/validator.
- Implement account/category resolution.
- Implement clarification state persistence.
- Implement text multi-transaction extraction.
- Implement receipt image extraction and size/MIME checks.
- Implement confidence and deterministic auto-save policy.

Exit criteria:
- Golden test dataset passes target accuracy.
- Invalid/ambiguous data is not silently saved.
- AI failure does not corrupt event state.

### M3 — Gateway and Slack
Tasks:
- Implement Slack signature verification.
- Handle URL verification challenge.
- Filter bot/self messages and unsupported subtypes.
- Normalize events and attachments.
- Enqueue events and acknowledge promptly.
- Implement queue consumer and signed GAS request.
- Implement Slack outbound reply adapter.
- Implement receipt download path securely.
- Implement retry and dead-letter handling.

Exit criteria:
- End-to-end Slack text and image flows pass.
- Platform event retries are idempotent.
- Acknowledgement is within Slack deadline.
- Unauthorized users are rejected.

### M4 — Telegram
Tasks:
- Configure Telegram bot and webhook secret.
- Verify webhook token.
- Normalize messages and photos.
- Implement Telegram file resolution.
- Implement Telegram outbound replies.
- Reuse all shared services.

Exit criteria:
- Telegram text/image flows pass.
- Same data and rules as Slack.
- No Telegram-specific finance logic exists.

### M5 — Dashboard
Tasks:
- Implement Apps Script HTML Service shell.
- Implement server-side owner authentication/authorization.
- Implement overview cards and charts.
- Implement transaction list, filters, edit, reverse.
- Implement account/category management.
- Implement monthly budgets and reports.
- Add responsive layout and loading/error states.

Exit criteria:
- Dashboard totals reconcile with repository calculations.
- Unauthorized dashboard access is denied.
- Changes appear consistently in chat and dashboard.

### M6 — Hardening and release
Tasks:
- Run complete test suite.
- Test quota and retry behavior.
- Test backup/restore.
- Review data retention and AI provider terms.
- Configure production secrets/resources.
- Add operational runbook and recovery instructions.

Exit criteria:
- Release checklist completed.
- Synthetic and production data are separated.
- Backup and incident recovery are documented.

### M7 — WhatsApp future adapter
Not part of MVP release. Implement only after Slack and Telegram are stable and Meta API setup is approved.

## 3. Suggested implementation order (first 10 work items)

1. Initialize repository and docs.
2. Build Sheets schema initializer.
3. Build domain models and validators.
4. Build transaction repository/service.
5. Add tests for income, expense, transfer, reversal.
6. Build event idempotency and audit log.
7. Integrate Gemini text extraction with synthetic examples.
8. Add receipt extraction and private file handling.
9. Build Worker + Queue + authenticated GAS bridge.
10. Connect Slack end-to-end.

## 4. Technical choices

- Apps Script: V8 runtime, `clasp`, modular `.gs` files.
- Gateway: Cloudflare Workers, TypeScript preferred, Wrangler.
- Queue: Cloudflare Queues with dead-letter queue.
- AI: Gemini API, model ID configurable.
- Frontend: Apps Script HTML Service, vanilla TypeScript/JavaScript or modular JS, Chart.js if appropriate.
- Persistence: Google Sheets.
- Tests: pure service unit tests where possible; Apps Script integration tests for Sheets and runtime behavior; Worker tests using Miniflare/Vitest or current Cloudflare-supported tooling.

## 5. Release gates

Do not move to real financial data until:
- Signature validation is tested.
- Dashboard authorization is tested.
- Secrets are not exposed.
- Duplicate and retry scenarios are tested.
- Transfer and credit-card settlement rules are verified.
- AI free-tier data-use terms are reviewed.
- Receipt storage is private and retention is defined.

## 6. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Sheets concurrency | LockService, idempotency, batch writes |
| Apps Script quotas | Queue, short executions, bounded retries |
| AI hallucination | Structured output + deterministic validation |
| Receipt ambiguity | Clarification; never guess final total |
| Duplicate delivery | Stable event key and processed-event ledger |
| Webhook spoofing | Platform signature/token + HMAC bridge |
| Dashboard exposure | Server-side owner authorization |
| Free-tier data terms | Synthetic data until terms are acceptable |
| Growth beyond Sheets | Repository abstraction and migration path |

## 7. Definition of ready for each task

Every implementation task must include:
- Purpose and scope.
- Input/output contract.
- Validation and error behavior.
- Unit tests.
- Security/privacy impact.
- Documentation update where needed.
- Acceptance criteria.
