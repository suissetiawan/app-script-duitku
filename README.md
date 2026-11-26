# Suis Finance Tracker

Pencatat keuangan pribadi lewat chat. Kirim pesan seperti `Makan siang 45rb pakai BCA debit` ke bot Slack atau Telegram. Gemini mengekstrak datanya, Apps Script memvalidasi dan menyimpannya ke Google Sheets, lalu bot membalas konfirmasi.

```text
Slack / Telegram
      │  webhook
      ▼
Cloudflare Worker (gateway/)       verifikasi signature, allowlist owner, ACK < 3 detik
      │  envelope ber-HMAC
      ▼
Google Apps Script (apps-script/)  ekstraksi Gemini → validasi → simpan ke Sheets → teks balasan
      │
      ▼
Worker mengirim balasan ke chat
```

## Panduan

Setup, konfigurasi, deploy, dan troubleshooting ada di **[docs/HOW_TO.md](docs/HOW_TO.md)**.

Ringkasnya:

```bash
git tag -a v1.0.1 -m "v1.0.1: ..."      # deploy production wajib dari commit ber-tag
cd apps-script && npm run deploy        # tes + push + update Web App (URL tetap)
cd gateway && npm run deploy            # tes + deploy Worker
cd apps-script && npm run rollback      # daftar versi / kembali ke versi lama
cd gateway && npm run rollback
cd gateway && npm run logs              # log live
```

Riwayat perubahan: [CHANGELOG.md](CHANGELOG.md).

## Struktur project

```text
.
├── AGENTS.md              # Aturan wajib untuk coding agent
├── CHANGELOG.md           # Riwayat versi
├── .env.example           # Template konfigurasi lokal (salin ke .env)
├── scripts/
│   └── release-version.sh # Cek commit bersih + tag sebelum deploy production
├── docs/
│   ├── HOW_TO.md          # Panduan operasional (mulai dari sini)
│   ├── PRD.md             # Spesifikasi produk & teknis
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── API_SPEC.md
│   ├── AI_PROMPT_SPEC.md
│   ├── IMPLEMENTATION_PLAN.md
│   └── TEST_PLAN.md
├── apps-script/           # Backend & logika keuangan (Google Apps Script)
│   ├── src/               # File yang di-push ke Apps Script
│   │   └── Config.js      # Daftar semua Script Properties + checkConfig()
│   ├── tests/             # Tes unit (npm test); tests/live = Gemini sungguhan
│   ├── scripts/           # deploy.sh & rollback.sh (npm run deploy / rollback)
│   └── README.md          # Setup clasp & inisialisasi Sheets
└── gateway/               # Cloudflare Worker (webhook Slack/Telegram)
    ├── src/
    ├── test/
    ├── scripts/deploy.sh  # npm run deploy
    └── wrangler.toml      # Daftar secret yang dibutuhkan ada di komentar
```
