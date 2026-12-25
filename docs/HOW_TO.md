# Panduan Operasional Numi

Panduan ini menjelaskan cara menyiapkan, mengonfigurasi, men-deploy, dan memperbaiki Numi. Semua perintah dijalankan dari terminal di folder project.

Daftar isi:

1. [Di mana konfigurasi disimpan](#1-di-mana-konfigurasi-disimpan)
2. [Staging dan production](#2-staging-dan-production)
3. [Persiapan sekali saja](#3-persiapan-sekali-saja)
4. [Konfigurasi](#4-konfigurasi)
5. [Deploy](#5-deploy)
6. [Versioning dan rollback](#6-versioning-dan-rollback)
7. [Menjalankan tes](#7-menjalankan-tes)
8. [Setup Slack](#8-setup-slack)
9. [Setup Telegram (opsional)](#9-setup-telegram-opsional)
10. [Dashboard](#10-dashboard)
11. [Mengatur rekening dan kategori untuk AI](#11-mengatur-rekening-dan-kategori-untuk-ai)
12. [Laporan dan perintah Slack](#12-laporan-dan-perintah-slack)
13. [Troubleshooting](#13-troubleshooting)
14. [Mengganti secret](#14-mengganti-secret)
15. [Biaya](#15-biaya)

---

## 1. Di mana konfigurasi disimpan

Konfigurasi tersebar di tiga tempat. Masing-masing dibaca oleh komponen yang berbeda:

| Tempat | Dibaca oleh | Cara mengubah |
| --- | --- | --- |
| **Script Properties** | Apps Script (tiap project punya sendiri) | Apps Script → ⚙️ Project Settings → Script Properties |
| **Wrangler secrets** | Cloudflare Worker (tiap Worker punya sendiri) | `npx wrangler secret put <NAMA> [--env staging]` |
| **`.env` di root project** | Komputer Anda saja (tes live dan skrip deploy) | Edit file `.env` |

> Mengubah `.env` **tidak** mengubah perilaku bot yang sedang berjalan. Bot hanya membaca Script Properties dan wrangler secrets.

Hanya `GATEWAY_SHARED_SECRET` yang harus diisi di dua tempat. Nilainya harus **sama persis** di Script Properties dan di wrangler secrets **dalam environment yang sama**. Staging dan production memakai secret yang berbeda.

```text
Slack ──▶ Worker  [SLACK_SIGNING_SECRET, OWNER_SLACK_USER_ID, SLACK_BOT_TOKEN]
            │
            │  ditandatangani dengan GATEWAY_SHARED_SECRET
            ▼
          Apps Script  [GATEWAY_SHARED_SECRET, GEMINI_API_KEY, SPREADSHEET_ID, APP_ENV]
            │
            ▼
          Google Sheets
```

---

## 2. Staging dan production

Ada dua salinan lengkap aplikasi. Keduanya tidak berbagi data maupun secret:

| | Staging (uji coba) | Production (data asli) |
| --- | --- | --- |
| Google Sheet | "Numi (Staging)", isi data uji | Sheet asli |
| Apps Script | Project staging (`apps-script/.clasp.staging.json`) | Project production (`apps-script/.clasp.json`) |
| Web App | ID di `APPS_SCRIPT_STAGING_DEPLOYMENT_ID` | ID di `APPS_SCRIPT_DEPLOYMENT_ID` |
| Worker | `numi-staging` | `numi` |
| Slack app | App staging (misalnya channel `#finance-test`) | App production |
| Tanda di bot | Setiap balasan diawali `🧪 [STAGING]` | Tanpa label |
| Tanda di dashboard | Badge **STAGING** dan judul tab `[STAGING]` | Tanpa badge |
| Syarat deploy | Boleh dari commit mana pun, termasuk yang belum di-commit | Wajib commit bersih + tag `vX.Y.Z` |

### Alur kerja

```text
ubah kode → npm test → deploy:staging → coba lewat Slack staging
         → commit + tag vX.Y.Z → deploy:prod
```

```bash
# 1. Coba di staging
(cd apps-script && npm run deploy:staging)
(cd gateway && npm run deploy:staging)
#    → kirim pesan ke bot staging, cek dashboard staging

# 2. Kalau sudah benar, rilis ke production
git add -A && git commit -m "feat: ..."
git tag -a v1.1.0 -m "v1.1.0: ..."
(cd apps-script && npm run deploy:prod)
(cd gateway && npm run deploy:prod)
```

Kalau yang berubah hanya satu bagian (misalnya hanya `gateway/`), cukup deploy bagian itu saja.

### Pengaman supaya staging tidak menyentuh production

- `deploy:staging` Apps Script **dibatalkan** kalau `.clasp.staging.json` menunjuk ke project production, atau kalau ID deployment staging sama dengan ID production.
- `APP_ENV` hanya bernilai staging kalau isinya persis `staging`. Salah ketik dianggap production, sehingga badge STAGING tidak pernah muncul di data asli.
- Secret staging dan production berbeda. Worker staging yang tidak sengaja diarahkan ke Apps Script production akan ditolak dengan `INVALID_SIGNATURE`.

### Menyiapkan staging (sekali saja)

Sudah dibuat:

- Google Sheet "Numi (Staging)" beserta project Apps Script-nya.
- Web App staging, dengan ID tersimpan di `.env`.
- Worker `numi-staging`, dengan secret `APPS_SCRIPT_WEBAPP_URL` dan `GATEWAY_SHARED_SECRET` sudah terisi.

Yang perlu Anda selesaikan:

1. **Script Properties staging.** Buka project staging dengan `cd apps-script && npm run open:staging` → ⚙️ Project Settings → Script Properties. Isi:
   - `APP_ENV` = `staging`
   - `SPREADSHEET_ID` = ID Sheet staging
   - `GATEWAY_SHARED_SECRET` = nilai yang sama dengan secret Worker staging
   - `GEMINI_API_KEY`
   - `DASHBOARD_PIN` = PIN 6 digit untuk dashboard staging (bedakan dengan production)
2. **Inisialisasi Sheet staging.** Di editor Apps Script staging, jalankan `setupDatabaseSchema`, lalu `checkConfig`. Saat Google meminta izin, klik **Select all** sebelum **Allow**. Kalau izin *"Connect to an external service"* tidak tercentang, bot tidak bisa memanggil Gemini.
3. **Slack app staging.** Di <https://api.slack.com/apps>, pilih **Create New App → From scratch** dan beri nama "Numi (Staging)". **Sebelum** mengisi Request URL, isi dulu Signing Secret ke Worker staging. Tanpa secret ini, Worker menolak verifikasi Slack dengan HTTP 500:

   ```bash
   cd gateway
   npx wrangler secret put SLACK_SIGNING_SECRET --env staging   # Basic Information → Signing Secret
   ```

4. **Lanjutkan setup Slack** seperti di [bagian 8](#8-setup-slack), dengan Request URL `https://numi-staging.<subdomain>.workers.dev/webhooks/slack/events`. Setelah app di-install ke workspace, isi dua secret lainnya:

   ```bash
   npx wrangler secret put SLACK_BOT_TOKEN --env staging        # xoxb- dari app staging
   npx wrangler secret put OWNER_SLACK_USER_ID --env staging    # sama dengan production
   ```

5. **Uji.** Undang bot staging ke `#finance-test`, kirim `kopi 18rb pakai BCA debit`, dan pastikan balasannya diawali `🧪 [STAGING]`.

---

## 3. Persiapan sekali saja

```bash
# Tools
npm install -g @google/clasp
cd gateway && npm install && cd ..

# Login
clasp login             # akun Google pemilik Apps Script
cd gateway && npx wrangler login && cd ..

# Konfigurasi lokal
cp .env.example .env    # lalu isi nilainya
```

Aktifkan juga **Google Apps Script API** di <https://script.google.com/home/usersettings>.

File `apps-script/.clasp.json` (production) dan `apps-script/.clasp.staging.json` (staging) berisi ID project, jadi tidak ikut masuk git. Untuk membuatnya ulang di komputer lain:

- Salin `apps-script/.clasp.json.example`.
- Isi `scriptId` dan `parentId` dari Apps Script → Project Settings.

Kalau project Apps Script belum ada sama sekali, ikuti [apps-script/README.md](../apps-script/README.md).

---

## 4. Konfigurasi

Semua tabel di bawah berlaku untuk **masing-masing** environment.

### 4.1 Script Properties (Apps Script)

Daftar ini adalah semua yang dibaca kode Apps Script. Sumber kebenarannya ada di [apps-script/src/Config.js](../apps-script/src/Config.js).

| Nama | Wajib | Isi |
| --- | --- | --- |
| `GEMINI_API_KEY` | ya | API key dari Google AI Studio |
| `GATEWAY_SHARED_SECRET` | ya | String acak panjang. Harus sama dengan secret Worker di environment yang sama |
| `SPREADSHEET_ID` | ya | Bagian URL Google Sheet di antara `/d/` dan `/edit` |
| `DASHBOARD_PIN` | ya (dashboard) | PIN login dashboard, 6 digit. Tidak boleh angka sama semua atau berurutan. Setelah login, bisa diganti dari dashboard |
| `DASHBOARD_SESSION_SECRET` | tidak | **Jangan diisi manual.** Dibuat otomatis saat login pertama. Hapus untuk mengeluarkan semua sesi |
| `APP_ENV` | tidak | `staging` di project staging. Kosongkan di production |
| `GATEWAY_URL` | ya (laporan) | URL Worker environment yang sama, misalnya `https://numi.<subdomain>.workers.dev`. Dipakai untuk mengirim laporan harian |
| `GEMINI_MODEL` | tidak | Model utama. Kalau kosong, dipakai `gemini-3.1-flash-lite` |
| `ARCHIVE_KEEP_DAYS` | tidak | Log yang lebih tua dari ini (hari) dipindah oleh `archiveOldLogs` ([bagian 14a](#14a-ukuran-sheets-dan-arsip-log)). Kosong = 90, minimal 30 |
| `CLARIFICATION_TTL_MINUTES` | tidak | Berapa menit Numi menunggu jawaban atas pertanyaannya (1–1440). Kalau kosong, 30 menit |

**Cara mengecek:** di editor Apps Script, pilih fungsi **`checkConfig`** dan klik **Run**. Log akan menampilkan status tiap property tanpa memperlihatkan nilainya:

```text
OK      GEMINI_API_KEY — API key Gemini (Google AI Studio).
OK      GATEWAY_SHARED_SECRET — Secret HMAC; ...
MISSING SPREADSHEET_ID — ID Google Sheet database ...
DEFAULT APP_ENV (opsional) — Isi "staging" di project Apps Script staging ...
DEFAULT GEMINI_MODEL (opsional) — Model Gemini utama ...

Tidak dipakai kode (boleh dihapus): NAMA_LAMA
```

- `MISSING`: property wajib yang belum diisi. Bot akan membalas error sampai property ini diisi.
- `DEFAULT`: property opsional yang kosong, jadi nilai bawaan yang dipakai.
- Baris "Tidak dipakai kode" berisi property sisa yang aman untuk dihapus.

Untuk membuat secret acak:

```bash
openssl rand -hex 32
```

### 4.2 Wrangler secrets (Cloudflare Worker)

| Nama | Wajib untuk | Isi |
| --- | --- | --- |
| `APPS_SCRIPT_WEBAPP_URL` | semua | `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec` |
| `GATEWAY_SHARED_SECRET` | semua | Sama persis dengan Script Property di environment yang sama |
| `SLACK_SIGNING_SECRET` | Slack | Slack app → Basic Information → Signing Secret |
| `SLACK_BOT_TOKEN` | Slack | Slack app → OAuth & Permissions → `xoxb-…` |
| `OWNER_SLACK_USER_ID` | Slack | User ID Slack Anda (`U…`). Slack → profil → ⋮ → Copy member ID |
| `TELEGRAM_BOT_TOKEN` | Telegram | Dari @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Telegram | String acak buatan sendiri |
| `OWNER_TELEGRAM_USER_ID` | Telegram | User ID Telegram Anda (angka) |

Gateway **menolak** request kalau secret wajibnya kosong. Pesan dari user selain owner diabaikan. Kalau Telegram tidak dipakai, kosongkan saja ketiga secret Telegram, dan endpoint Telegram otomatis menolak semua request.

```bash
cd gateway
npx wrangler secret put OWNER_SLACK_USER_ID                 # production
npx wrangler secret put OWNER_SLACK_USER_ID --env staging   # staging
npx wrangler secret list [--env staging]                    # melihat nama secret
npx wrangler secret delete NAMA_LAMA [--env staging]        # menghapus secret
```

Perubahan secret langsung aktif tanpa perlu deploy ulang.

Variabel `ENVIRONMENT` (production/staging) tidak perlu diisi manual, karena sudah diatur di [gateway/wrangler.toml](../gateway/wrangler.toml).

### 4.3 `.env` lokal

| Nama | Dipakai oleh |
| --- | --- |
| `GEMINI_API_KEY` | `npm run test:live` (tes ekstraksi dengan data sintetis) |
| `GEMINI_MODEL` | `npm run test:live` |
| `APPS_SCRIPT_DEPLOYMENT_ID` | `npm run deploy:prod` / `rollback:prod` di `apps-script/` |
| `APPS_SCRIPT_STAGING_DEPLOYMENT_ID` | `npm run deploy:staging` / `rollback:staging` di `apps-script/` |

Kedua ID deployment adalah ID dari URL `/exec`, sama dengan yang dipakai `APPS_SCRIPT_WEBAPP_URL`. Untuk melihatnya:

```bash
cd apps-script && npm run deployments:prod     # atau deployments:staging
```

Pakai deployment yang memiliki nomor versi (`@14`, misalnya), bukan yang bertanda `@HEAD`.

---

## 5. Deploy

| | Apps Script | Gateway |
| --- | --- | --- |
| Staging | `cd apps-script && npm run deploy:staging` | `cd gateway && npm run deploy:staging` |
| Production | `cd apps-script && npm run deploy:prod` | `cd gateway && npm run deploy:prod` |

Setiap perintah deploy menjalankan tes lebih dulu. Kalau ada tes yang gagal, deploy dibatalkan.

**Production** hanya bisa di-deploy dari commit yang **sudah di-commit dan diberi tag versi** ([bagian 6](#6-versioning-dan-rollback)). Labelnya `vX.Y.Z (sha)`.

**Staging** boleh di-deploy dari kode yang belum di-commit. Labelnya `staging <branch>@<sha>`, ditambah `-dirty` kalau ada perubahan yang belum di-commit.

### Apps Script

Deploy menjalankan `clasp push` ke project environment tersebut, lalu memperbarui deployment Web App yang sama. URL Web App tidak berubah, jadi Worker tidak perlu diubah.

> Hanya menjalankan `clasp push` **tidak cukup**: URL Web App tetap menjalankan versi lama. Jangan pula membuat deployment baru lewat `clasp deploy` tanpa `-i`, karena itu menghasilkan URL baru yang belum dikenal Worker.

Kalau Anda mengubah pengaturan Web App lewat browser (Deploy → Manage deployments), pastikan tetap **Execute as: Me** dan **Who has access: Anyone**.

### Gateway

Label versi ikut disimpan, sehingga `GET /health` menampilkan environment dan versi yang sedang live:

```bash
curl https://numi.<subdomain>.workers.dev/health
# {"status":"healthy","environment":"production","version":"v1.0.0 (a355dc1)", ...}
curl https://numi-staging.<subdomain>.workers.dev/health
# {"status":"healthy","environment":"staging","version":"staging main@a355dc1-dirty", ...}
```

---

## 6. Versioning dan rollback

### Penomoran versi

| Naikkan | Kapan | Contoh |
| --- | --- | --- |
| PATCH | Perbaikan bug | `v1.0.0` → `v1.0.1` |
| MINOR | Fitur baru | `v1.0.1` → `v1.1.0` |
| MAYOR | Butuh langkah manual (struktur Sheets atau nama secret berubah) | `v1.1.0` → `v2.0.0` |

Satu tag berlaku untuk seluruh project (Apps Script dan gateway sekaligus). Tag hanya dipakai untuk production; staging tidak memakai tag.

### Merilis versi baru

```bash
# 1. Pastikan tes lolos dan sudah dicoba di staging
(cd apps-script && npm test) && (cd gateway && npm test)

# 2. Catat perubahan di CHANGELOG.md: pindahkan isi [Unreleased] ke versi baru

# 3. Commit dan beri tag
git add -A
git commit -m "fix: ..."
git tag -a v1.0.1 -m "v1.0.1: ..."
git push origin main --follow-tags

# 4. Deploy bagian yang berubah (atau keduanya)
(cd apps-script && npm run deploy:prod)
(cd gateway && npm run deploy:prod)
```

### Langkah manual setelah upgrade

Beberapa versi butuh langkah sekali jalan di setiap environment. Lakukan setelah deploy, mulai dari staging.

| Versi | Langkah |
| --- | --- |
| v1.1.0 | Isi Script Properties `DASHBOARD_PIN` dan `GATEWAY_URL`. Jalankan `checkConfig` lalu **Select all → Allow**. Jalankan `setupDatabaseSchema` |
| v1.2.0 | Jalankan `setupDatabaseSchema` untuk membuat tab `AiReviews`. Pasang slash command di Slack app ([tutorial](#tutorial-memasang-numi-sekali-per-environment)) |
| v1.3.0 | Rebrand ke **Numi**. Di Slack app: ganti nama slash command `/duit` atau `/duitku` → `/numi` (staging: `/numi-staging`), ganti **Display Name** jadi `Numi` dan ikon app ([bagian 8](#8-setup-slack)), lalu instal ulang app. **Pindah ke Worker baru `numi`** ([panduan](#pindah-ke-worker-numi-v130)) |
| v1.7.0 | Di Slack app: **Interactivity & Shortcuts** → nyalakan, Request URL `.../webhooks/slack/interactions`, lalu instal ulang app. Deploy Worker (`gateway`) **dan** Apps Script. Tab `PendingClarifications` dibuat otomatis, tidak perlu `setupDatabaseSchema` |

### Pindah ke Worker `numi` (v1.3.0)

Mulai v1.3.0, Worker bernama `numi` (staging: `numi-staging`), menggantikan `suis-finance-gateway`. Cloudflare membuat Worker **baru**, jadi secret tidak ikut pindah dan URL di Slack serta Apps Script harus diarahkan ulang. Worker lama tetap jalan sampai dihapus, jadi pindahnya bisa tanpa downtime.

Lakukan per environment, mulai dari staging:

1. **Deploy Worker baru:** `cd gateway && npm run deploy:staging` (production: `deploy:prod`). Ini membuat Worker `numi-staging` / `numi`.
2. **Isi secret:** `npm run secrets:staging` (production: `secrets:prod`).
   - Skrip menanyakan setiap secret satu per satu. Nilainya diketik langsung ke wrangler, tidak disimpan di file.
   - Ambil nilainya dari tempat yang sama seperti saat setup awal ([bagian 4.2](#42-wrangler-secrets-cloudflare-worker)): Slack app untuk `SLACK_SIGNING_SECRET` dan `SLACK_BOT_TOKEN`, serta Script Properties Apps Script untuk `GATEWAY_SHARED_SECRET` (nilainya harus sama persis).
   - Cek hasilnya: `curl https://numi-staging.<subdomain>.workers.dev/health`.
3. **Arahkan Slack ke URL baru** (di Slack app yang sesuai):
   - Event Subscriptions → Request URL: `https://numi-staging.<subdomain>.workers.dev/webhooks/slack/events` (harus *Verified*).
   - Slash Commands → ✎ → Request URL: `https://numi-staging.<subdomain>.workers.dev/webhooks/slack/commands`.
   - Interactivity & Shortcuts → Request URL: `https://numi-staging.<subdomain>.workers.dev/webhooks/slack/interactions` (v1.7.0, untuk tombol pilihan rekening).
   - Instal ulang app kalau diminta.
4. **Arahkan Apps Script:** Script Property `GATEWAY_URL` = `https://numi-staging.<subdomain>.workers.dev`.
5. **Telegram (kalau dipakai):** daftarkan ulang webhook ke URL baru ([bagian 9](#9-setup-telegram-opsional)).
6. **Tes:** kirim satu transaksi, `/numi-staging hari`, dan **Kirim laporan harian** dari dashboard.
7. **Hapus Worker lama** setelah semuanya jalan: Cloudflare → Workers & Pages → `suis-finance-gateway-staging` (atau `suis-finance-gateway`) → Settings → Delete. Kalau dihapus lebih awal, Slack berhenti terkirim sampai langkah 3 selesai.

### Melihat versi yang sedang live

| Komponen | Perintah |
| --- | --- |
| Apps Script | `cd apps-script && npm run deployments:prod` (atau `:staging`) |
| Riwayat Apps Script | `cd apps-script && npm run versions:prod` (atau `:staging`) |
| Gateway | `curl <worker-url>/health`, atau riwayatnya dengan `cd gateway && npm run versions:prod` (atau `:staging`) |
| Git | `git tag --sort=-v:refname` dan `git log --oneline --decorate` |

### Rollback

Lakukan rollback kalau versi baru bermasalah. Rollback tidak butuh tag dan tidak menjalankan tes, karena tujuannya kembali ke versi lama secepat mungkin.

**Apps Script**

```bash
cd apps-script
npm run rollback:prod              # tampilkan daftar versi dan versi yang sedang live
npm run rollback:prod -- 16        # arahkan production ke versi Apps Script nomor 16
```

**Gateway**

```bash
cd gateway
npm run versions:prod              # daftar deployment beserta Version ID
npm run rollback:prod              # kembali ke versi sebelumnya (ada konfirmasi)
npx wrangler rollback <version-id> -m "alasan"   # kembali ke versi tertentu
```

Ganti `:prod` dengan `:staging` untuk rollback staging. Untuk gateway staging, tambahkan `--env staging` pada perintah `wrangler`.

Yang perlu diingat:

- Rollback hanya mengembalikan **kode**. Script Properties, wrangler secrets, dan isi Google Sheets tidak ikut kembali.
- Kalau versi baru mengubah struktur Sheets atau nama secret (rilis MAYOR), kembalikan juga perubahan itu secara manual.
- Setelah rollback, perbaiki masalahnya di kode, lalu rilis versi PATCH baru. Jangan memindahkan tag lama ke commit lain.

---

## 7. Menjalankan tes

```bash
cd gateway && npm test          # signature, allowlist, pengiriman balasan
cd apps-script && npm test      # aturan keuangan, validator, repository, config
cd apps-script && npm run test:live   # memanggil Gemini sungguhan, butuh .env
```

`test:live` hanya memakai data sintetis dan memakan sedikit kuota Gemini.

---

## 8. Setup Slack

Di <https://api.slack.com/apps> → pilih app:

1. **Socket Mode → OFF.** Ini paling penting. Kalau Socket Mode menyala, Slack tidak mengirim event ke Request URL, padahal URL-nya tetap tampil *Verified*, sehingga bot diam saja.
2. **Event Subscriptions**
   - Enable Events: **On**
   - Request URL: `https://numi.<subdomain>.workers.dev/webhooks/slack/events` (harus *Verified*)
   - Subscribe to bot events:
     - `message.im` untuk DM ke bot
     - `message.channels` untuk channel publik
     - `message.groups` untuk channel privat
   - Klik **Save Changes** di kanan bawah.
3. **OAuth & Permissions → Bot Token Scopes:** `chat:write`, `im:history`, `channels:history` (plus `groups:history` untuk channel privat).
4. **App Home:** centang *Allow users to send Slash commands and messages from the messages tab*.
5. **Slash Commands → Create New Command** (untuk `/numi`, lihat [bagian 12](#12-laporan-dan-perintah-slack)):
   - Command: `/numi` di production. Di staging pakai nama lain, misalnya `/numi-staging`, karena dua app di workspace yang sama tidak boleh memakai command yang sama.
   - Request URL: `https://numi.<subdomain>.workers.dev/webhooks/slack/commands` (staging: Worker staging)
   - Short Description: `Cek pengeluaran, anggaran, dan review`
   - Usage Hint: `hari | minggu | bulan | anggaran | terakhir | review`
6. **Basic Information → Display Information:**
   - App name: `Numi`. Di staging: `Numi Staging`.
   - Short description: `Your friendly money companion.`
   - App icon: unggah [docs/brand/numi-app-icon.png](brand/numi-app-icon.png).
   - Background color: `#F1F4F5`.
   - Klik **Save Changes**.
   - Di **App Home**, ubah juga Display Name bot menjadi `Numi` (staging: `Numi Staging`) dan default username menjadi `numi`.
   - **Interactivity & Shortcuts:** nyalakan **Interactivity**, isi Request URL `https://numi.<subdomain>.workers.dev/webhooks/slack/interactions` (staging: Worker staging), lalu **Save Changes**. Tanpa ini tombol pilihan rekening muncul tapi klik-nya tidak membuat apa-apa.
7. Kalau muncul banner *reinstall your app*, klik dan instal ulang. Setelah menambah slash command atau mengganti nama bot, Slack selalu meminta instal ulang.

### Memakai channel

1. Di channel tujuan, ketik `/invite @Numi`.
2. Kirim transaksi seperti biasa. Bot membalas di **thread** pesan tersebut.
3. Yang diproses hanya pesan dari `OWNER_SLACK_USER_ID`, jadi channel aman dipakai bersama orang lain.

Bot hanya membuat transaksi dari pesan baru. Pesan yang diedit atau dihapus diabaikan.

### Contoh pesan

| Pesan | Hasil |
| --- | --- |
| `Makan siang 45rb pakai BCA debit` | 1 pengeluaran |
| `rujak buah 17rb, makan warteg 18rb dan es teh 5rb pakai blu bca semua` | 3 pengeluaran sekaligus, semuanya dari blu BCA |
| `Gaji masuk 9,3jt ke BRI` | 1 pemasukan |
| `Transfer 1jt dari BRI ke BCA` | 1 transfer (tidak dihitung sebagai pengeluaran) |
| Foto struk | Total yang dibayar dari struk |

Beberapa transaksi dalam satu pesan disimpan **sekaligus**: semuanya tersimpan, atau tidak ada yang tersimpan kalau satu item kurang jelas. Bot lalu menanyakan bagian yang kurang, dan Anda bisa mengirim ulang pesan yang sudah diperbaiki sebagai pesan baru.

Untuk **melihat** data tanpa mencatat apa pun, pakai `/numi` ([bagian 12](#perintah-numi-di-slack)).

---

## 9. Setup Telegram (opsional)

1. Buat bot di @BotFather dan simpan token-nya.
2. Isi secret di Worker: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (buat dengan `openssl rand -hex 32`), dan `OWNER_TELEGRAM_USER_ID`.
3. Daftarkan webhook. `secret_token` harus sama dengan `TELEGRAM_WEBHOOK_SECRET`:

```bash
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  --data-urlencode "url=https://numi.<subdomain>.workers.dev/webhooks/telegram" \
  --data-urlencode "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
```

---

## 10. Dashboard

### Membuka dashboard

| Environment | Link pendek |
| --- | --- |
| Production | `https://numi.<subdomain>.workers.dev/dashboard` |
| Staging | `https://numi-staging.<subdomain>.workers.dev/dashboard` |

Link pendek ini hanya meneruskan (redirect) ke URL Web App Apps Script yang panjang. Simpan sebagai bookmark atau tambahkan ke layar utama HP.

### Login

Web App harus bisa diakses *Anyone* supaya Worker bisa mengirim transaksi, jadi dashboard dilindungi PIN 6 digit:

- **PIN awal** diisi di Script Property `DASHBOARD_PIN`. PIN yang angkanya sama semua atau berurutan (`000000`, `123456`) ditolak. Kalau PIN kosong atau tidak valid, login dinonaktifkan.
- **Mengganti PIN** bisa dari dashboard: **Pengaturan → Keamanan**. Anda harus memasukkan PIN lama. Setelah diganti, semua perangkat lain otomatis keluar. Pakai cara ini kalau HP hilang.
- **Sesi** berlaku 30 hari di browser yang sama. Untuk keluar, buka menu profil (ikon orang) → **Keluar**.
- **Pengaman tebakan PIN:**
  - Setelah 5 kali salah, login dikunci 15 menit.
  - Setelah 15 kali salah dalam 6 jam, login dikunci 6 jam.
- **PIN tidak dipakai untuk menandatangani sesi.** Sesi ditandatangani dengan secret acak (`DASHBOARD_SESSION_SECRET`), jadi token yang bocor tidak bisa dipakai untuk menebak PIN.
- **Pengecekan di server:** setiap permintaan data, edit, atau pembatalan dicek di server. Halaman tanpa login tidak berisi data apa pun.

Bot chat tidak terpengaruh oleh login dashboard.

### Isi dashboard

Menu dashboard: **Ringkasan**, **Transaksi**, **Utang**, **Laporan**, dan **Pengaturan**. Di HP, Pengaturan dibuka dari ikon akun di kanan atas.

**Ringkasan**, dari atas ke bawah:

- **Hari ini:** pengeluaran hari ini per kategori, dengan bar batas harian. Kartu ini selalu menampilkan hari ini, apa pun bulan yang dipilih.
- Total bulan yang dipilih, lalu Coffee Corner, Tagihan kartu, dan **Per rekening** (di HP bisa digeser), serta **Kategori** beserta anggarannya. Rincian tiap kartu dibuka lewat panah di judulnya. Per rekening menghitung rekening yang dipakai membayar: belanja kartu kredit masuk ke kartu itu, sedangkan transfer (termasuk bayar tagihan kartu) tidak dihitung.
- Lima transaksi terbaru. Pencarian, filter, dan daftar lengkapnya ada di menu **Transaksi**.

**Laporan** berisi laporan yang sama dengan perintah `/numi` di Slack, dengan angka yang sama:

| Pilihan | Isi | Sama dengan |
| --- | --- | --- |
| Hari ini | Total dan per kategori, dengan batas harian | `/numi hari` |
| Kemarin | Sama, untuk kemarin | `/numi kemarin` |
| Minggu ini | Sejak Senin sampai hari ini | `/numi minggu` |
| Bulanan | Pilih bulan mana pun dengan ‹ ›. Berisi total dibanding bulan lalu, pemasukan, selisih, tabungan, rata-rata per hari, per kategori (▲▼ dibanding bulan lalu), per rekening, anggaran, pengeluaran terbesar, dan **Review AI** | `/numi bulan`, `/numi bulan lalu`, `/numi review` |

**Review AI** (di Laporan → Bulanan):

- Klik **Buat review** untuk ringkasan dan saran AI bulan yang dipilih.
- Hasilnya disimpan di tab `AiReviews` dan dipakai ulang di dashboard, `/numi review`, dan laporan bulanan, jadi kuota Gemini tidak terpakai lagi.
- Bulan yang sudah punya review langsung menampilkannya, dengan tanggal pembuatan.
- Ikon ↻ membuat ulang review dengan data terbaru.

Pilih bulan lewat tombol ‹ › atau klik nama bulan untuk membuka pemilih bulan. Ikon ↻ memuat ulang data langsung dari Sheet.

Dashboard memakai cache supaya cepat:

- Bulan atau tab yang sudah pernah dibuka langsung tampil, lalu diperbarui diam-diam di latar belakang.
- Filter jenis transaksi (Semua/Keluar/Masuk/Transfer) bekerja tanpa memuat ulang.
- Transaksi baru dari chat, pembatalan, dan perubahan di Pengaturan langsung terlihat pada pemuatan berikutnya.
- Kalau Anda mengubah Google Sheet secara manual, perubahan muncul paling lambat 5 menit kemudian. Klik ↻ untuk melihatnya langsung.

Di HP, tabel transaksi tampil sebagai daftar. Untuk membatalkan transaksi, ketuk ⋯ lalu pilih **Batalkan transaksi**.

Tema awalnya **Terang**. Ganti lewat menu profil atau **Pengaturan → Tampilan** (Terang, Gelap, Ikuti sistem). Pilihan tema disimpan di browser.

Dashboard memakai data dan aturan perhitungan yang sama dengan bot:

- Transfer tidak dihitung sebagai pemasukan atau pengeluaran.
- Transaksi yang dibatalkan (reversed) tidak dihitung.

### Pengaturan

Buka tab **Pengaturan**. Di HP, tab ini ada di baris kedua header.

| Bagian | Isi |
| --- | --- |
| Rekening | Tambah atau ubah rekening, jenis, institusi, **alias**, catatan untuk AI, aktif/nonaktif |
| Kategori | Tambah atau ubah kategori, **keyword**, catatan untuk AI, **batas harian**, aktif/nonaktif. Jenis (pengeluaran/pemasukan) tidak bisa diubah setelah dibuat |
| Anggaran | Rencana pengeluaran per kategori per bulan, dalam rupiah bulat |
| Notifikasi | Laporan harian (jam dan periode), laporan bulanan (tanggal, jam, review AI), alert batas harian, channel Slack tujuan, tombol kirim tes ([bagian 12](#12-laporan-dan-perintah-slack)) |
| Keamanan | Ganti PIN |
| Tampilan | Terang, Gelap, atau Ikuti sistem |
| Sistem | Environment dan status Script Properties (terisi, bawaan, atau kosong). Nilai rahasia tidak pernah ditampilkan |

Perubahan di sini sama dengan mengedit Sheet langsung ([bagian 11](#11-mengatur-rekening-dan-kategori-untuk-ai)), ditambah pengecekan otomatis:

- Nama dan alias rekening tidak boleh dipakai dua kali.
- Deretan angka panjang ditolak, supaya nomor rekening atau kartu tidak tersimpan.
- Anggaran harus berupa rupiah bulat dan hanya untuk kategori pengeluaran.

Setiap perubahan dicatat di sheet `AuditLogs`. Rekening dan kategori tidak bisa dihapus, hanya dinonaktifkan, supaya transaksi lama tetap utuh.

Secret seperti API key, `GATEWAY_SHARED_SECRET`, dan `SPREADSHEET_ID` sengaja **tidak** bisa diubah dari dashboard. Ubah di Apps Script → Project Settings.

---

### Mengubah tampilan dashboard

Kode tampilan ada di folder `dashboard/`: React, Tailwind, dan komponen [shadcn/ui](https://ui.shadcn.com) versi Base UI. File `apps-script/src/Dashboard.html` adalah **hasil build**, jadi jangan diedit langsung dan file ini tidak disimpan di git.

```bash
cd dashboard
npm install                 # sekali saja
npm run dev                 # buka http://localhost:5173/?demo (data contoh; PIN demo 480913)
npm test                    # tes format uang/tanggal
npm run build               # menghasilkan apps-script/src/Dashboard.html
npx shadcn@latest add <nama-komponen>   # menambah komponen shadcn
```

`?demo` hanya berfungsi di pratinjau lokal. Di Apps Script, login tetap wajib.

`npm run deploy:staging` / `deploy:prod` di `apps-script/` otomatis menjalankan tes dan build dashboard sebelum push, sehingga yang ter-deploy selalu versi terbaru.

**Aturan desain:** setiap perubahan tampilan wajib mengikuti [docs/DESIGN_RULES.md](DESIGN_RULES.md):

- minimal teks, tanpa subjudul penjelasan atau teks di bawah field;
- penjelasan diletakkan di balik ikon ⓘ;
- dicek di HP (390 px) dan desktop, dalam mode terang dan gelap.

---

## 11. Mengatur rekening dan kategori untuk AI

AI hanya boleh memilih rekening dan kategori yang ada di Sheet dengan `is_active` = TRUE. Cara AI mencocokkannya diatur lewat kolom-kolom di bawah. Hasilnya langsung berlaku untuk pesan berikutnya, tanpa deploy.

### Sheet `Accounts`

| Kolom | Isi | Contoh |
| --- | --- | --- |
| `account_name` | Nama tampilan | `Bank Jago` |
| `institution` | Bank/penyedia | `Jago` |
| `aliases` | Sebutan Anda di chat, dipisah koma | `jago, kantong belanja, qris jago` |
| `ai_notes` | Petunjuk tambahan untuk AI | `Kantong khusus belanja bulanan` |
| `is_active` | `TRUE` supaya bisa dipilih AI | `TRUE` |

AI hanya memilih rekening yang **disebut** di pesan, lewat nama, institusi, atau alias. Kalau pesan tidak menyebut rekening, atau ada dua rekening yang sama-sama cocok, bot akan bertanya. Hindari alias yang sama di dua rekening, misalnya `debit` di BCA dan BRI sekaligus.

### Sheet `Categories`

| Kolom | Isi | Contoh |
| --- | --- | --- |
| `category_name` | Nama tampilan | `Hewan Peliharaan` |
| `category_type` | `expense` atau `income` | `expense` |
| `keywords` | Kata yang menandakan kategori ini, dipisah koma | `kucing, whiskas, pasir kucing` |
| `ai_notes` | Penjelasan bebas | `Netflix, Spotify, iCloud dan langganan digital lain` |
| `is_active` | `TRUE` supaya bisa dipilih AI | `TRUE` |

Kategori harus sesuai jenis transaksinya: pengeluaran memakai kategori `expense`, pemasukan memakai kategori `income`. Aturan ini juga dicek ulang oleh validator, jadi tetap aman meskipun AI salah pilih. Transfer tidak memakai kategori.

### Menambah rekening atau kategori baru

1. Tambahkan satu baris dengan ID unik yang tidak pernah diganti, misalnya `acc_jago` atau `cat_pet`.
2. Isi kolom-kolom di atas, lalu set `is_active` = `TRUE`.
3. Untuk menyembunyikan rekening atau kategori, set `is_active` = `FALSE`. **Jangan hapus barisnya**, karena transaksi lama masih merujuk ke ID tersebut.

### Sheet lama belum punya kolom atau tab baru

Jalankan ulang `setupDatabaseSchema` di editor Apps Script. Fungsi ini:

- **menambah kolom yang belum ada** di ujung kanan sheet, misalnya `aliases`, `ai_notes`, dan `daily_limit`;
- **membuat tab yang belum ada**, misalnya `AiReviews` untuk menyimpan review AI.

Data dan kolom lama tidak diubah. Pengaturan baru di tab `Settings` (misalnya `monthly_*`) tidak perlu ditambah manual: nilai bawaannya dipakai sampai Anda menyimpan dari dashboard.

### Tips

- Kalau bot sering salah memilih, tambahkan kata yang Anda pakai di chat ke `aliases` atau `keywords`.
- Gunakan `ai_notes` untuk aturan yang tidak cukup dijelaskan dengan satu kata, misalnya "Parkir dan tol masuk Transportation, bukan Other".
- Isi Sheet ikut dikirim ke Gemini. Jangan tulis nomor rekening, nomor kartu, atau data rahasia di kolom-kolom ini.

---

## 12. Laporan dan perintah Slack

Bot bisa mengirim tiga jenis pesan otomatis ke channel Slack yang Anda pilih:

| | Kapan | Isi |
| --- | --- | --- |
| **Laporan harian** | Setiap hari pada jam pilihan (±15 menit) | Total pengeluaran dan pemasukan, rincian per kategori (ditandai ⚠️ kalau lewat batas), dan posisi pengeluaran bulan ini terhadap anggaran |
| **Laporan bulanan** | Tanggal dan jam pilihan setiap bulan (dalam jam itu) | Ringkasan **bulan sebelumnya**: total, per kategori dibanding bulan lalu, anggaran, hari lewat batas, 3 pengeluaran terbesar, plus **review dan maksimal 3 saran dari AI** (bisa dimatikan) |
| **Alert batas harian** | Langsung setelah transaksi tersimpan | Muncul saat total pengeluaran satu kategori pada hari itu **melewati** batasnya. Untuk kategori dan hari yang sama, alert hanya muncul sekali |

Semua angka dihitung oleh sistem. AI hanya menulis ulasan dan saran dari angka itu. Yang dikirim ke Gemini hanya total bulanan, total per kategori (bulan ini dan bulan lalu), anggaran, dan jumlah hari lewat batas. Deskripsi transaksi, nama rekening, dan isi struk tidak pernah dikirim. Kalau Gemini gagal atau kuotanya habis, laporan tetap terkirim tanpa bagian review.

Transfer dan transaksi yang dibatalkan tidak dihitung, sama seperti di dashboard.

### Menyiapkan (sekali per environment)

1. **Isi Script Property `GATEWAY_URL`** dengan URL Worker environment yang sama:
   - production: `https://numi.<subdomain>.workers.dev`
   - staging: `https://numi-staging.<subdomain>.workers.dev`
2. **Beri izin baru ke Apps Script.** Fitur ini memakai trigger terjadwal. Setelah deploy, buka editor Apps Script, Run `checkConfig`, lalu klik **Select all → Allow**.
3. **Undang bot ke channel tujuan:** `/invite @Numi`. Untuk kirim ke DM Anda sendiri, pakai user ID (`U…`).
4. **Ambil ID channel:** di Slack, klik nama channel. ID-nya ada di bagian paling bawah, berawalan `C`.
5. **Atur di dashboard:** buka **Pengaturan → Notifikasi**, lalu:
   - aktifkan **Laporan harian**;
   - pilih **Jam kirim** dan **Isi laporan** (*Hari ini*, atau *Kemarin* untuk laporan pagi);
   - aktifkan **Alert batas harian**;
   - isi **ID channel Slack**;
   - aktifkan **Laporan bulanan** kalau mau, pilih **Tanggal kirim** (1–28) dan **Jam kirim**, serta **Review & saran AI**;
   - klik **Simpan**, lalu **Kirim laporan harian** atau **Kirim laporan bulanan** untuk mengetes.
6. **Atur batas harian per kategori:** buka **Pengaturan → Kategori**, pilih ✎ pada kategori, lalu isi **Batas harian**. Kosongkan kalau tidak ingin ada batas.

Kalau alert aktif tetapi ID channel belum diisi, alert ditambahkan ke balasan chat.

Kalau pengaturan disimpan tapi laporan tidak pernah datang, cek **Pengaturan → Sistem** (`GATEWAY_URL` harus *Terisi*) dan Apps Script → **Triggers** (harus ada `runDailyReport`, dan `runMonthlyReport` kalau laporan bulanan aktif).

### Perintah `/numi` di Slack

Cek keuangan tanpa membuka dashboard atau spreadsheet. Jawaban hanya terlihat oleh Anda (*ephemeral*), meskipun diketik di channel bersama. Perintah ini hanya membaca data, tidak pernah mengubahnya, dan hanya menjawab `OWNER_SLACK_USER_ID`.

| Perintah | Isi |
| --- | --- |
| `/numi versi` | Versi Numi yang sedang jalan (label rilis Worker, mis. `v1.7.1`; di staging `staging main@sha`). Versi juga tampil di kaki menu `/numi` |
| `/numi` atau `/numi bantuan` | Menu tombol: klik **Hari ini**, **Bulan ini**, **Anggaran**, **Kopi**, **Tagihan kartu**, dan lainnya, perintahnya langsung jalan. Hasilnya punya tombol **← Menu**. Butuh Interactivity ([bagian 8](#8-setup-slack)); perintah yang diketik tetap berfungsi |
| `/numi hari` | Pengeluaran hari ini per kategori, dengan sisa batas harian |
| `/numi kemarin` | Laporan harian untuk kemarin |
| `/numi minggu` | Minggu ini, sejak Senin |
| `/numi bulan` | Bulan ini sampai hari ini, dibanding periode yang sama bulan lalu |
| `/numi bulan lalu` | Ringkasan lengkap bulan lalu |
| `/numi anggaran` | Sisa anggaran per kategori, plus perkiraan jatah per hari sampai akhir bulan |
| `/numi terakhir 5` | Transaksi terakhir (maksimal 10) |
| `/numi review` | Review dan saran AI bulan ini (`/numi review lalu` untuk bulan lalu). Memakai review tersimpan kalau ada |
| `/numi review baru` | Membuat ulang review dengan data terbaru (memakai kuota Gemini) |

Kalau Slack menjawab *"/numi is not a valid command"*, command-nya belum dipasang. Ikuti tutorial di bawah.

### Tutorial: memasang `/numi` (sekali per environment)

Slash command didaftarkan di **pengaturan app Slack**, bukan di kode. Lakukan sekali untuk app production dan sekali untuk app staging.

| | Production | Staging |
| --- | --- | --- |
| Nama command | `/numi` | `/numi-staging` |
| Request URL | `https://numi.<subdomain>.workers.dev/webhooks/slack/commands` | `https://numi-staging.<subdomain>.workers.dev/webhooks/slack/commands` |

Nama staging harus berbeda, karena dua app di workspace yang sama tidak boleh memakai command yang sama.

**Sudah terlanjur membuat command dengan nama lama** (`/duit`, `/duitku`, atau versi `-staging`-nya)? Tidak perlu membuat baru. Di **Slash Commands**, klik ikon ✎ pada command lama, ganti **Command** menjadi nama di tabel, klik **Save**, lalu instal ulang app (langkah 5). Request URL tetap sama.

1. **Buka pengaturan app.** Masuk ke <https://api.slack.com/apps> lalu klik app yang sesuai (production atau staging).
2. **Buat command.** Di menu kiri, pilih **Features → Slash Commands**, lalu klik **Create New Command**.
3. **Isi formulir:**
   - **Command:** nama dari tabel di atas
   - **Request URL:** URL dari tabel di atas, persis sama, termasuk `/webhooks/slack/commands`
   - **Short Description:** `Cek pengeluaran, anggaran, dan review`
   - **Usage Hint:** `hari | minggu | bulan | anggaran | terakhir | review`
   - Biarkan *Escape channels, users, and links* tidak dicentang.
4. **Simpan:** klik **Save** di kanan bawah.
5. **Instal ulang app.** Slack menampilkan banner kuning *"You've changed the permission scopes… please reinstall your app"*. Klik **reinstall your app**, lalu **Allow**. Kalau banner tidak muncul, buka **Settings → Install App → Reinstall to Workspace**.
6. **Tes di Slack.** Ketik `/` lalu nama command. Command-nya muncul di daftar saran beserta *Usage Hint*. Coba:
   - `/numi` untuk melihat daftar perintah;
   - `/numi hari` untuk pengeluaran hari ini.

   Jawaban diawali "⏳ Sebentar…", lalu diganti hasilnya dalam beberapa detik. Di staging, jawaban diawali `🧪 [STAGING]`.

**Kalau gagal:**

| Gejala | Penyebab | Solusi |
| --- | --- | --- |
| *"/numi is not a valid command"* dan command tidak muncul di saran | Command belum dibuat atau app belum diinstal ulang | Ulangi langkah 2–5 di app yang benar |
| *"dispatch_failed"* | Request URL salah atau Worker belum di-deploy | Cek URL di langkah 3, lalu cek `curl <worker-url>/health` |
| *"Perintah ini hanya untuk pemilik akun"* | `OWNER_SLACK_USER_ID` di Worker kosong atau bukan ID Anda | `npx wrangler secret put OWNER_SLACK_USER_ID` (tambah `--env staging` untuk staging) dengan member ID Anda (`U…`, dari profil Slack → ⋯ → *Copy member ID*) |
| "⏳ Sebentar…" tidak pernah berganti | Apps Script lambat atau error | Lihat log Worker di Observability, cari `[slash]` |

Bot menjawab "⏳ Sebentar…" dulu, lalu menggantinya dengan hasil dalam beberapa detik. Kalau Apps Script lebih dari 25 detik, muncul pesan *Server terlalu lama merespons*.

---

## 13. Troubleshooting

Pastikan dulu Anda sedang menguji environment yang benar: balasan staging diawali `🧪 [STAGING]`.

**Lewat dashboard (riwayat tersimpan):** Cloudflare → Workers & Pages → pilih `numi` atau `numi-staging` → **Observability**.
- Setiap request tampil beserta lognya, misalnya `[Slack] Reply posted` atau `Apps Script HTTP 200 in …ms`.
- Klik **Live** untuk melihat event secara real-time.
- Ketik di kotak pencarian untuk memfilter, misalnya `Reply failed` atau `Ignored`.

Workers Logs aktif lewat blok `[observability]` di `wrangler.toml` dan berlaku setelah deploy berikutnya. Kuota paket gratisnya 200 ribu event per hari.

**Lewat terminal (live saja):** pantau log Worker sambil mengirim pesan ke bot:

```bash
cd gateway && npm run logs:prod      # atau logs:staging
```

Error dari sisi Apps Script tercatat di Apps Script → **Executions**.

| Gejala / isi log | Penyebab | Perbaikan |
| --- | --- | --- |
| Tidak ada request sama sekali di log | Slack tidak mengirim event ke Worker | Matikan **Socket Mode**, cek Request URL, lalu Save Changes (lihat bagian 8) |
| `Slack signature check failed` | `SLACK_SIGNING_SECRET` salah | Set ulang dari Basic Information |
| `OWNER_SLACK_USER_ID is not configured` | Secret owner kosong | Isi `OWNER_SLACK_USER_ID` |
| `Ignored message from unauthorized Slack user: U… (expected U…)` | User ID owner salah | Isi dengan ID pertama yang tampil di log |
| `[Slack] Reply failed: missing_scope` | Scope kurang | Tambah `chat:write`, lalu instal ulang app |
| `[Slack] Reply failed: not_in_channel` | Bot belum ada di channel | `/invite @Numi` |
| Bot membalas *Script Property … belum diisi* | Script Property kosong | Isi property itu lalu jalankan `checkConfig` |
| Bot membalas *INVALID_SIGNATURE* | `GATEWAY_SHARED_SECRET` berbeda di kedua sisi | Samakan nilainya (bagian 14) |
| Slack gagal memverifikasi Request URL (Worker membalas 500) | `SLACK_SIGNING_SECRET` belum diisi di Worker tersebut | Isi secret-nya (`--env staging` untuk staging), lalu klik **Retry** di Slack |
| Bot membalas *You do not have permission to call UrlFetchApp.fetch* | Izin "Connect to an external service" tidak dicentang saat memberi izin | Di editor Apps Script, Run `checkConfig` lalu pilih **Select all**. Kalau layar izin tidak muncul, cabut akses di myaccount.google.com/permissions lalu Run lagi |
| Bot membalas *Gagal menghubungi server Apps Script (HTTP 403)* di project baru | Pemilik belum memberi izin ke script | Di editor Apps Script, jalankan satu fungsi (misalnya `checkConfig`) lalu klik **Allow** |
| Bot membalas *Apps Script membalas bukan JSON* | URL deployment salah atau akses bukan *Anyone* | Cek `APPS_SCRIPT_WEBAPP_URL` dan pengaturan Web App |
| Bot membalas *Server terlalu lama merespons* | Gemini lambat atau kena kuota | Kirim ulang beberapa saat lagi |
| Bot membalas *kuota gratis Gemini habis* | Batas free tier Gemini tercapai | Tunggu reset kuota, atau ganti `GEMINI_MODEL` |
| Dashboard menampilkan *DASHBOARD_PIN belum diisi / tidak valid* | Script Property kosong, bukan 6 digit, atau terlalu mudah | Isi `DASHBOARD_PIN` di project environment itu |
| Dashboard menampilkan *Terlalu banyak PIN salah* | 5 kali salah (kunci 15 menit) atau 15 kali dalam 6 jam (kunci 6 jam) | Tunggu. Kalau lupa PIN, ganti `DASHBOARD_PIN` di Script Properties |
| Dashboard terus meminta PIN | Sesi berakhir (30 hari), PIN diganti, atau browser memblokir penyimpanan situs | Masukkan PIN lagi. Di mode private/incognito, sesi tidak tersimpan setelah tab ditutup |
| *Kirim laporan harian/bulanan* gagal: `GATEWAY_URL belum diisi` | Script Property kosong | Isi `GATEWAY_URL` ([bagian 12](#12-laporan-dan-perintah-slack)) |
| *Kirim laporan harian/bulanan* gagal: `Slack: not_in_channel` | Bot belum ada di channel tujuan | `/invite @Numi` di channel itu |
| *Kirim laporan harian/bulanan* gagal: `INVALID_SIGNATURE` | `GATEWAY_SHARED_SECRET` beda antara Apps Script dan Worker, atau `GATEWAY_URL` menunjuk Worker environment lain | Samakan secret dan cek URL |
| Bot menjawab *"⏳ Numi masih memproses pesanmu…"* | Apps Script lebih dari 25 detik (cold start atau Gemini lambat) | Tunggu, balasannya menyusul di thread yang sama. **Jangan kirim ulang** dulu, karena transaksinya bisa tetap tersimpan. Kalau lebih dari 6 menit belum ada balasan, cek `/numi terakhir`; kalau belum ada di sana, kirim ulang. Kalau sering terjadi, lihat **Executions** di Apps Script, lalu cek `GATEWAY_URL` di Script Properties dan log Worker (`timings ai=…`) |
| `/numi` menjawab *dispatch_failed* atau tidak ada respons | Request URL slash command salah, atau app belum diinstal ulang | Cek URL `.../webhooks/slack/commands` di Slash Commands, lalu instal ulang app |
| `/numi` menjawab *hanya untuk pemilik* | `OWNER_SLACK_USER_ID` di Worker kosong atau beda | Isi dengan member ID Anda (`U…`) |
| Laporan bulanan berisi *Review AI tidak tersedia* | Gemini gagal atau kuota habis | Angka tetap benar. Coba `/numi review lalu` nanti |
| Simpan Notifikasi gagal: *You do not have permission to call ScriptApp* | Izin trigger belum diberikan | Run `checkConfig` di editor Apps Script → **Select all → Allow** |
| Laporan tidak datang di jam yang diatur | Trigger belum terpasang, atau masih dalam rentang ±15 menit | Simpan ulang pengaturan Notifikasi. Cek Apps Script → Triggers dan Executions |
| Bot salah memilih rekening atau kategori | Alias atau keyword kurang | Tambahkan sebutan Anda ke `aliases` (Accounts) atau `keywords` / `ai_notes` (Categories). Lihat [bagian 11](#11-mengatur-rekening-dan-kategori-untuk-ai) |
| Perubahan kode tidak berpengaruh | Deployment Web App belum diperbarui | `cd apps-script && npm run deploy:prod` (atau `deploy:staging`) |
| Dashboard kosong padahal sheet berisi data | Kode lama sebelum perbaikan tanggal | Deploy ulang Apps Script |

---

## 14a. Ukuran Sheets dan arsip log

Tab log (`ProcessedEvents`, `AuditLogs`, pertanyaan klarifikasi yang sudah selesai) terus bertambah, dan `ProcessedEvents` dibaca utuh beberapa kali untuk setiap pesan. Supaya bot tidak melambat, log lama dipindah ke tab tahunan (`ProcessedEvents_2026`, dst.) di spreadsheet yang sama. **Transaksi, utang, rekening, kategori, dan anggaran tidak pernah dipindah**, jadi laporan dan saldo tidak berubah.

Semua fungsi ini dijalankan dari editor Apps Script (pilih fungsi, klik **Run**, lihat **Execution log**):

| Fungsi | Fungsinya |
| --- | --- |
| `measureSheets` | Laporan ukuran: baris, sel, persen dari batas 10 juta sel, waktu baca per tab, dan berapa baris yang bisa diarsipkan. Aman, hanya membaca |
| `previewArchive` | Simulasi: berapa baris per tab dan per tahun yang akan dipindah. Tidak mengubah apa pun |
| `archiveOldLogs` | Memindahkan log yang lebih lama dari `ARCHIVE_KEEP_DAYS` (default 90 hari, minimal 30). Baris disalin, diverifikasi di tab arsip, baru dihapus dari tab asal. Aman dijalankan ulang |
| `installArchiveTrigger` | Opsional: menjalankan `archiveOldLogs` otomatis tiap tanggal 1 jam 03:00 |

Urutan yang disarankan: `measureSheets` dulu untuk melihat angkanya, lalu `previewArchive`, lalu `archiveOldLogs`. Pasang trigger hanya kalau hasilnya memuaskan. Tab arsip boleh dibiarkan, disembunyikan, atau dipindah ke spreadsheet lain secara manual; bot tidak pernah membacanya.

---

## 14. Mengganti secret

`GATEWAY_SHARED_SECRET` disimpan di dua sisi. Selama keduanya belum sama, bot membalas `INVALID_SIGNATURE`.

```bash
NEW=$(openssl rand -hex 32); echo "$NEW"
cd gateway && echo "$NEW" | npx wrangler secret put GATEWAY_SHARED_SECRET
```

Segera tempel nilai yang sama ke Script Property `GATEWAY_SHARED_SECRET`, lalu hapus nilainya dari riwayat terminal.

Untuk secret lain (token Slack, API key Gemini), cukup perbarui di satu tempat yang sesuai.

Kalau token atau key bocor, cabut dulu di penyedianya (Slack, Google AI Studio, BotFather), baru isi nilai yang baru.

---

## 15. Biaya

| Komponen | Paket | Catatan |
| --- | --- | --- |
| Cloudflare Workers | Free | 100.000 request/hari |
| Apps Script + Sheets | Gratis | Mengikuti kuota harian akun Google |
| Gemini API | Free tier | Ada batas per menit/hari. Data free tier dapat dipakai Google, jadi tinjau ketentuannya sebelum mengirim data keuangan sungguhan |
| Cloudflare Queues | Tidak dipakai | Butuh Workers Paid ($5/bulan). Tanpa Queue, pesan yang gagal karena timeout tidak di-retry otomatis dan perlu dikirim ulang |
