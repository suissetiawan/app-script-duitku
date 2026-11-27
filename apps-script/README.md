# Suis Finance Tracker — Google Apps Script Backend

Backend business logic dan persistence layer Google Sheets untuk Suis Finance Tracker.

## Prasyarat

1. **Google Apps Script API Aktif**
   Buka [Google Apps Script Settings](https://script.google.com/home/usersettings) dan pastikan **Google Apps Script API** diubah ke **ON**.
2. **Login ke clasp**
   Jalankan:
   ```bash
   clasp login
   ```
   Browser akan otomatis terbuka untuk meminta izin akun Google.

## Menghubungkan ke Google Spreadsheet

Ada 2 cara:

### Opsi A: Hubungkan ke Spreadsheet yang sudah ada (Rekomendasi)
1. Buat Google Spreadsheet baru di browser (misal: "Suis Finance Tracker Dev").
2. Buka menu **Extensions** > **Apps Script** di Spreadsheet tersebut.
3. Buka **Project Settings** (ikon gerigi di Apps Script) dan salin **Script ID**.
4. Di folder `apps-script/`, buat file `.clasp.json`:
   ```json
   {
     "scriptId": "PASTE_SCRIPT_ID_DISINI",
     "rootDir": "./src"
   }
   ```
5. Push kode lokal ke Apps Script:
   ```bash
   clasp -P .clasp.json push -f
   ```
   Setelah setup awal, deploy rutin memakai `npm run deploy:prod`. Project staging memakai `.clasp.staging.json` dan `npm run deploy:staging`. Lihat [docs/HOW_TO.md](../docs/HOW_TO.md).

### Opsi B: Buat project baru lewat clasp
Di terminal pada folder `apps-script/`:
```bash
clasp create --title "Suis Finance Tracker" --type sheets --rootDir ./src
```
Ini akan otomatis membuat Google Sheet baru beserta project Apps Script-nya dan menulis file `.clasp.json`.

## Inisialisasi Database Spreadsheet
Setelah kode ter-push ke Apps Script:
1. Buka Apps Script via browser (`npm run open:prod` atau `npm run open:staging`).
2. Di **Project Settings > Script Properties**, isi `SPREADSHEET_ID` serta properti lain yang tercantum di README utama.
3. Pilih fungsi `setupDatabaseSchema` di dropdown atas.
4. Klik **Run**.
5. Berikan izin saat pertama kali diminta.
6. Spreadsheet Anda otomatis memiliki seluruh sheet (`Transactions`, `Accounts`, `Categories`, `Budgets`, `Goals`, `Settings`, `ProcessedEvents`, `PendingClarifications`, `AuditLogs`, `ReceiptFiles`) beserta header dan seed data kategori/pengaturan awal!
