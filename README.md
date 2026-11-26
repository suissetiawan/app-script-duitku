# Suis Finance Tracker

Personal finance system dengan input Slack dan Telegram, Google Apps Script backend, Google Sheets persistence, Cloudflare Workers + Queues gateway, ekstraksi Gemini AI, dan web dashboard.

## Struktur Project

```text
.
├── docs/                      # Spesifikasi & dokumen arsitektur
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── API_SPEC.md
│   ├── AI_PROMPT_SPEC.md
│   ├── IMPLEMENTATION_PLAN.md
│   ├── TEST_PLAN.md
│   └── AGENTS.md
├── apps-script/               # Google Apps Script business logic & database
│   ├── src/
│   │   ├── SetupSheets.js     # Script inisialisasi schema database
│   │   └── appsscript.json    # Manifest Apps Script
│   ├── tests/
│   └── README.md
├── gateway/                   # Cloudflare Worker & Queues gateway
│   ├── src/
│   └── wrangler.toml
└── scripts/
```

## Memulai Pengembangan Local Apps Script (clasp)

Lihat panduan lengkap di [`apps-script/README.md`](apps-script/README.md).
