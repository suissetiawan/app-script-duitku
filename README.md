# numi.

<img src="docs/brand/numi-mascot.svg" alt="Maskot Numi" width="120" align="right" />

**Your friendly money companion.** Make money feel simple.

Numi adalah teman keuangan pribadi lewat chat. Kirim pesan seperti `Makan siang 45rb pakai BCA debit` ke bot Slack atau Telegram. Gemini mengekstrak datanya, Apps Script memvalidasi dan menyimpannya ke Google Sheets, lalu bot membalas konfirmasi.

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

Cek ringkasan tanpa membuka dashboard dengan `/numi` di Slack, misalnya `/numi hari`, `/numi budget`, atau `/numi review`. Brand, tone, dan warna ada di [docs/BRAND.md](docs/BRAND.md).

## Panduan

Setup, konfigurasi, deploy, dan troubleshooting ada di **[docs/HOW_TO.md](docs/HOW_TO.md)**.

Ringkasnya:

Ada dua environment terpisah: **staging** untuk uji coba (Sheet, Apps Script, Worker, dan Slack app sendiri) dan **production** untuk data asli.

```bash
cd apps-script && npm run deploy:staging   # coba dulu di staging (tanpa tag)
cd gateway && npm run deploy:staging

git tag -a v1.1.0 -m "v1.1.0: ..."         # production wajib dari commit ber-tag
cd apps-script && npm run deploy:prod
cd gateway && npm run deploy:prod

cd apps-script && npm run rollback:prod    # daftar versi / kembali ke versi lama
cd gateway && npm run rollback:prod
cd gateway && npm run logs:prod            # log live (atau logs:staging)
```

Riwayat perubahan: [CHANGELOG.md](CHANGELOG.md).

## Struktur project

```text
.
├── AGENTS.md              # Aturan wajib untuk coding agent
├── CHANGELOG.md           # Riwayat versi
├── .env.example           # Template konfigurasi lokal (salin ke .env)
├── scripts/
│   ├── release-version.sh # Cek commit bersih + tag sebelum deploy production
│   └── env-common.sh      # Helper bersama skrip deploy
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
│   ├── scripts/           # deploy.sh, rollback.sh, clasp-env.sh (per environment)
│   └── README.md          # Setup clasp & inisialisasi Sheets
├── dashboard/             # UI dashboard (React + shadcn/ui) → build ke apps-script/src/Dashboard.html
└── gateway/               # Cloudflare Worker (webhook Slack/Telegram)
    ├── src/
    ├── test/
    ├── scripts/deploy.sh  # npm run deploy:staging / deploy:prod
    └── wrangler.toml      # environment staging & daftar secret      # Daftar secret yang dibutuhkan ada di komentar
```
