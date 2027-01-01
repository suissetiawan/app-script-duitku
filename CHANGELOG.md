# Changelog

Format versi: `vMAYOR.MINOR.PATCH`

- **MAYOR**: perubahan yang butuh langkah manual, misalnya struktur Sheets atau nama secret berubah.
- **MINOR**: fitur baru.
- **PATCH**: perbaikan bug.

Cara merilis versi baru dijelaskan di [docs/HOW_TO.md](docs/HOW_TO.md#6-versioning-dan-rollback).

## [Unreleased]

## [v1.10.0] - 2027-01-01

### Ditambahkan
- **Kartu kamu** menampilkan tumpukan kartu yang bisa digeser atau diketuk. Warna, logo, jaringan, dan ikon nirsentuh bisa diatur per rekening.
- **Cocokkan tagihan** memakai nominal cetakan bank sebagai acuan dan bisa memperhitungkan pelunasan pada hari cetak.
- **Cicilan** membagi pokok pembelian ke beberapa tagihan. Pengeluaran tetap tercatat satu kali saat pembelian.

### Diperbaiki
- Baris rekening dan kategori di HP lebih mudah diketuk saat jari sedikit bergeser.

## [v1.9.0] - 2026-12-26

### Ditambahkan
- **Splash screen** saat dashboard dibuka: maskot dan logo Numi menggantikan layar kosong, dengan animasi uang muncul dari dompet, mengikuti tema terang atau gelap. Di iPhone, aplikasi yang dipasang di layar utama perlu dihapus lalu ditambahkan lagi supaya gambar pembukanya ikut muncul.

## [v1.8.1] - 2026-12-25

### Diperbaiki
- **Pesan tidak lagi menggantung tanpa balasan**: panggilan ke Gemini sekarang punya batas waktu. Sebelumnya satu panggilan yang macet bisa menghabiskan jatah 6 menit Apps Script, lalu berhenti tanpa kabar. Kegagalan lain saat memproses pesan juga selalu dibalas di chat.
- **Tombol rekening langsung menyimpan** tanpa memanggil AI lagi, kalau yang kurang memang hanya rekeningnya.
- Pesan "masih memproses" sekarang memberi tahu apa yang dilakukan kalau balasan tidak datang.
- Pertanyaan lama yang tidak dijawab ditandai `expired` di `PendingClarifications` saat ada pertanyaan baru.
- Pesan error AI di chat tidak lagi memuat detail teknis, dan API key Gemini dikirim lewat header, bukan URL.

## [v1.8.0] - 2026-12-25

### Ditambahkan
- **Alokasi anggaran per rekening**: pilih rekening untuk tiap kategori di Pengaturan > Anggaran. Kartu **Per rekening** dan `/numi rekening [nama]` lalu menampilkan anggaran yang dialokasikan ke rekening itu, kategori yang benar-benar dibayar dari sana, dan statusnya (on track, perlu dijaga, lewat). Kolom `budget_account_id` di sheet Categories dibuat otomatis saat pertama kali dipakai.
- Skill **antislop** untuk agent (`.agents/skills`), mode *during*, diatur di `AGENTS.md`.

### Diubah
- **Tampilan dashboard lebih lega**: tiap kartu menampilkan satu angka utama, dan rinciannya dibuka lewat panah di judul. Kartu Per kategori dan Anggaran digabung jadi **Kategori**. Di HP, Coffee Corner, Tagihan kartu, dan Per rekening bisa digeser.
- **Halaman Transaksi sendiri**: Ringkasan hanya menampilkan 5 transaksi terbaru, sedangkan pencarian dan filter pindah ke menu **Transaksi**. Ketuk kategori untuk melihat transaksinya.
- Di HP, **Pengaturan** dibuka dari ikon akun. Persentase tabungan sekarang hanya ada di **Laporan**.
- Kartu **Tagihan kartu** menampilkan bagian yang sudah dibayar dan belanja siklus berjalan.
- **Utang, Laporan, dan Pengaturan lebih ringkas**: ketuk satu catatan utang untuk melihat riwayat dan mencatat pembayarannya. Di Laporan, kategori dan anggaran jadi satu kartu, dan saran **Review AI** dibuka lewat panah. Di Pengaturan, ketuk barisnya untuk mengubah; di HP bagiannya dipilih dari satu menu.
- **Formulir lebih sederhana**: nominal jadi isian paling besar, dan layar login sekarang berbahasa Indonesia.
- Ketuk rekening di kartu **Per rekening** sekarang membuka rinciannya; filter transaksi ada di tombol **Lihat transaksi**.
- **Dashboard lebih jarang memuat ulang**: membuka aplikasi sekarang cukup 2 panggilan ke server (sebelumnya 6), karena ringkasan, Coffee Corner, dan tagihan kartu datang sekaligus. Halaman yang baru dibuka (kurang dari 1 menit) langsung tampil tanpa memuat lagi.
- **Dialog langsung tertutup setelah tersimpan**: angka lama diredupkan sebentar sampai angka terbaru datang.

### Diperbaiki
- **Gagal memuat tidak lagi terlihat seperti Rp0**: kalau data belum bisa dimuat, dashboard bilang begitu dan menampilkan tombol **Coba lagi**.
- Dialog panjang di HP bisa digulir dan tombol simpannya selalu terlihat.
- Laporan harian tidak lagi menampilkan 0% untuk kategori tanpa batas harian.
- **Pesan yang gagal tersimpan tidak lagi dibilang sudah dicatat**: kalau penyimpanan terputus di tengah jalan lalu pesannya diproses ulang, Numi mengecek isi sheet dulu dan menyimpannya bila memang belum ada. Beberapa transaksi dalam satu pesan sekarang ditulis sekaligus.
- **Simpan ulang dari dashboard tidak lagi tercatat dua kali**: kalau koneksi timeout lalu kamu tekan simpan lagi dengan isi yang sama, Numi mengenalinya. Berlaku untuk transaksi, utang/piutang, dan pembayarannya. Kolom `request_id` di sheet Debts dan DebtPayments dibuat otomatis.
- **Keamanan**: permintaan bertanda tangan dari Worker dan dashboard hanya diterima sekali (nonce dicek di Apps Script).

## [v1.7.2] - 2026-12-21

### Diubah
- **Rincian siklus berjalan Tagihan kartu**: kartu **Tagihan kartu** dan `/numi tagihan` kini menampilkan rincian faktual untuk tagihan berikutnya (dari sehari setelah tanggal cetak terakhir s.d. hari ini) beserta uang yang dibayar duluan, saldo lebih sebelumnya, dan lebih bayar bila ada — tanpa estimasi rata-rata harian dan tanpa mengubah total pengeluaran/utang apa pun.

## [v1.7.1] - 2026-12-21

### Ditambahkan
- **Versi aplikasi tampil**: dashboard menampilkan versi (mis. `v1.7.1`) di bawah menu akun dan di layar login, dan Slack menampilkannya lewat `/numi versi` serta di kaki menu `/numi`. Di staging yang tampil `staging <branch>@<sha>`. Versi diambil dari label rilis yang sama dengan `/health` di Worker, jadi tidak ada langkah manual.

## [v1.7.0] - 2026-12-21

### Ditambahkan
- **Arsip log tahunan**: log lama dipindah ke tab tahunan (`ProcessedEvents_2026`, `AuditLogs_2026`, `PendingClarifications_2026`) supaya bot tidak melambat seiring waktu. `ProcessedEvents` dibaca utuh beberapa kali untuk setiap pesan, jadi inilah yang paling terasa.
  - Fungsi editor Apps Script: `measureSheets` (ukuran dan waktu baca per tab), `previewArchive` (simulasi), `archiveOldLogs` (memindahkan), `installArchiveTrigger` (opsional, bulanan). Log yang lebih tua dari `ARCHIVE_KEEP_DAYS` (default 90, minimal 30) dipindah; barisnya disalin, diverifikasi, baru dihapus dari tab asal, dan aman dijalankan ulang.
  - **Transaksi, utang, rekening, kategori, dan anggaran tidak pernah dipindah**: laporan, saldo, dan tagihan kartu membaca seluruh riwayat. Tidak ada langkah wajib; arsip hanya jalan kalau kamu menjalankannya.
- **Menu tombol untuk `/numi`**: `/numi` (atau `/numi bantuan`) sekarang menampilkan tombol (Hari ini, Kemarin, Minggu ini, Bulan ini, Bulan lalu, Anggaran, Jatah, Per kategori, Per rekening, Kopi, Tagihan kartu, Terakhir, Utang, Piutang, Review AI, Batalkan terakhir, Dashboard). Satu klik langsung menjalankan perintahnya dan hasilnya menggantikan menu, dengan tombol **← Menu** untuk kembali.
  - **Batalkan terakhir** menampilkan transaksinya dulu dan baru membatalkan setelah kamu klik **✅ Ya, batalkan**; tidak pernah satu klik langsung.
  - Perintah yang butuh kata kunci tetap diketik (`/numi cari <kata>`, `kategori <nama>`, `rekening <nama>`, `utang batal <id>`). Semua perintah ketik yang lama tetap jalan.
  - Memakai Interactivity yang sama dengan tombol rekening, jadi tidak ada langkah manual tambahan.
- **Tombol pilihan rekening di Slack**: saat Numi bertanya "Bayarnya pakai rekening apa? 👀", muncul satu tombol per rekening aktif plus **Batal**. Klik tombol sama dengan mengetik nama rekening itu di thread yang sama; tombol lalu diganti jadi "✅ Kamu pilih …" supaya tidak terklik dua kali.
  - Tombol hanya muncul untuk pertanyaan soal rekening (maksimal 8 rekening); pertanyaan lain tetap dijawab dengan mengetik. Tombol tidak pernah membawa nominal atau transaksi, dan hanya klik pemilik yang diterima (tanda tangan Slack + allowlist).
  - **Langkah manual (sekali per Slack app)**: di Slack app, nyalakan **Interactivity & Shortcuts** dengan Request URL `https://<worker>.workers.dev/webhooks/slack/interactions` (staging: Worker staging), lalu instal ulang app. Deploy Worker dan Apps Script. Tanpa langkah ini tombol muncul tapi kliknya tidak berefek; mengetik jawaban tetap bisa.
- **Klarifikasi multi-turn**: kalau Numi bertanya ("Bayarnya pakai rekening apa? 👀"), jawabanmu di pesan berikutnya sekarang dibaca sebagai jawaban, bukan pesan baru. Cukup balas "BCA" dan transaksinya tercatat.
  - Pertanyaan dan kandidat transaksi disimpan di tab `PendingClarifications` (dibuat otomatis, tidak perlu `setupDatabaseSchema`). Hanya pengirim yang sama di percakapan yang sama yang bisa menjawab; di channel Slack jawab di thread yang sama. Foto struk tidak pernah dianggap jawaban.
  - Jawaban dan kandidat lama diproses AI bersama, lalu tetap lewat validasi dan penyimpanan biasa. Transaksi baru dianggap tersimpan hanya setelah berhasil ditulis ke Sheets.
  - Kedaluwarsa setelah 30 menit (atur lewat Script Property opsional `CLARIFICATION_TTL_MINUTES`). Maksimal 3 pertanyaan per pesan. Balas "batal" atau "gak jadi" untuk membatalkan. Kalau pesan yang sama terkirim ulang oleh platform, pertanyaan tidak ditanyakan dua kali.
- **Tagihan kartu kredit**: kartu **Tagihan kartu** di carousel beranda dan perintah Slack `/numi tagihan` (alias `kartu`, `cc`) menjawab "berapa yang harus kubayar dan kapan".
  - Di Pengaturan › Rekening, akun berjenis **Kartu kredit** punya tiga isian baru: **Tanggal cetak** (1–31), **Jatuh tempo** (1–31, opsional), dan **Utang awal** (utang sebelum mulai dicatat di Numi, opsional). Kolom `statement_day`, `due_day`, `opening_balance` di tab `Accounts` ditambahkan otomatis saat pertama kali disimpan, jadi tidak perlu menjalankan `setupDatabaseSchema`.
  - `CreditCardService.js` (read-only, tanpa tab baru): pembelian dengan kartu tetap pengeluaran biasa (dihitung sekali saat belanja), **pelunasan = transfer ke akun kartu** sehingga hanya menurunkan tagihan dan tidak pernah jadi pengeluaran kedua. Refund (pemasukan di kartu) dan tarik tunai (transfer keluar dari kartu) ikut dihitung.
  - Pembelian sampai dan termasuk tanggal cetak masuk tagihan itu. Hasilnya: **tagihan tercetak**, **sudah dibayar**, **sisa tagihan**, **berjalan** (masuk tagihan berikutnya), dan **total utang kartu**. Tagihan lama yang belum lunas terbawa, kelebihan bayar tidak pernah tampil negatif, dan jatuh tempo bergeser ke bulan berikutnya bila tanggalnya tidak lebih besar dari tanggal cetak.
  - Status kartu: *Lunas*, *N hari lagi*, *Besok*, *Hari ini*, *Lewat N hari* (kuning di 0–3 hari, merah bila lewat). Kartu yang belum diatur hanya menampilkan total utangnya dan tombol **Atur tanggal tagihan**. Kartu hanya muncul bila ada akun kartu kredit aktif.
  - RPC baru `getCreditCardBills` (butuh sesi dashboard), ditambahkan ke allowlist Apps Script dan Pages.
- Carousel beranda dengan 5 kartu atau lebih di layar besar dibungkus 3 + sisanya, dan baris terakhir mengisi lebar penuh.

## [v1.6.0] - 2026-12-21

### Ditambahkan
- **Coffee Corner**: kartu di beranda dashboard untuk memantau pengeluaran kopi, tanpa menu baru, tanpa mengubah schema Sheets, dan tanpa menambah total apa pun.
  - `CoffeeService.js` membaca `Transactions`: transaksi kopi adalah *expense* berstatus `confirmed` yang menyebut kopi di keterangan, merchant, atau nama kategori (kopi, ngopi, coffee, latte, americano, dan sejenisnya; *matcha latte* tidak dihitung). Transfer (termasuk bayar kartu kredit), pemasukan, dan transaksi `reversed` tidak pernah dihitung. Kata kunci kategori sengaja diabaikan karena "Food & Beverage" memuat "kopi".
  - Kartu bernuansa latte (token warna khusus `coffee-*`, light dan dark) dengan kalimat "Sedikit kopi, mood lebih baik ☕" dan chip **Hari ini**. Hero-nya kopi hari ini terhadap budget harian (bar dan persentase), lalu dua info: total **Bulan ini** dan **Favorit** (atau **Lewat budget**). Mug maskot Numi diganti warna krim dengan kopi cokelat. Untuk periode yang sudah lewat, kartu menampilkan total periode. Pop-up menampilkan total, jumlah transaksi, perbandingan dengan jumlah hari yang sama di periode lalu, pelacak **kopi hari ini** (nominal dan berapa kali, dengan bar terhadap budget harian), lalu info singkat **Rata-rata**, **Favorit**, dan **Lewat budget** (jumlah hari di atas budget). Maskotnya Numi yang lagi ngopi (mood `coffee`). Favorit = menu atau tempat yang muncul minimal 2 kali. RPC baru `getCoffeeStats` (butuh sesi dashboard).
  - **Budget kopi harian** bisa diatur di pop-up Coffee Corner (kosong atau 0 = tanpa budget). Disimpan di sheet `Settings` sebagai `coffee_daily_budget` lewat RPC baru `saveCoffeeSettings` (butuh sesi dashboard, tercatat di audit log). Budget ini hanya untuk pelacak kopi: bukan anggaran kategori dan tidak mengubah total apa pun. Di pop-up, grafik kopi harian menandai hari yang lewat budget dan menampilkan garis budget.
  - Slack `/numi kopi` (alias `coffee`, `ngopi`; `kopi lalu` untuk periode lalu) memberi ringkasan yang sama.

### Diubah
- **Beranda dashboard ditata ulang mengikuti mockup**: urutannya sekarang *Hari ini | Pace periode (satu kartu, berdampingan juga di HP) → 4 KPI berikon → carousel sorotan → Tren harian & Per kategori → Transaksi*.
  - **Carousel sorotan** berisi Coffee Corner, Per rekening, Per kategori, dan Anggaran (Tren harian kini tampil selebar penuh di bawahnya). Di HP bisa digeser satu kartu penuh per layar (tablet dua kartu), dengan titik penunjuk; di layar besar semua kartu tampil berdampingan. Tiap kartu menampilkan 3 baris teratas dan tombol **Lihat semua** (dialog detail) bila ada lebih banyak. Di kartu dan dialog Per rekening / Per kategori, mengetuk baris memfilter daftar transaksi.
  - Ukuran font beranda diseragamkan: angka utama 24px di semua kartu, judul 16px (HP) / 14px, isi baris 15px / 14px, keterangan 13px / 12px (lihat `docs/DESIGN_RULES.md`).
  - **Angka lebih ringkas**: nominal mulai Rp100.000 kini disingkat jadi `rb` tanpa desimal (mis. `Rp216 rb`, `Rp472 rb`), di atas sejuta tetap `jt`/`M`/`T`. Di bawah Rp100.000 tetap utuh. Hover (desktop) atau tap (HP) tetap menampilkan angka lengkapnya.
  - **Filter Kategori dan Rekening langsung di kartu Transaksi** (dropdown di samping pencarian), jadi tidak perlu klik kartu Per kategori / Per rekening dulu. Klik di kartu tetap bekerja dan dropdown ikut berubah. Pilihan diambil dari transaksi periode ini; bila hasilnya kosong ada tombol **Hapus filter**. Chip filter lama diganti dropdown ini. Kedua dropdown selalu tampil (meski baru ada satu kategori/rekening) dan tombolnya cukup bertuliskan **Kategori** / **Rekening** supaya tidak terpotong di HP.
  - Sudut kartu dibuat lebih kecil (radius 14px, sebelumnya 20px) di semua kartu.
  - KPI tampil sebagai 4 kotak berikon dengan label sehari-hari: Pemasukan, Pengeluaran, Selisih, Tabungan.
  - **Anggaran dibuat minimalis**: kartu hanya menampilkan nama, sisa/lebih, dan bar tipis; persentase dan rincian ada di dialog **Lihat semua**. Persentase di atas 999% ditampilkan "999%+".
  - Pedoman bahasa: judul kartu 2–4 kata, bahasa sehari-hari, keterangan tambahan hanya bila membantu (lihat `docs/BRAND.md`).
  - Kartu **Hari ini** hanya menampilkan kategori yang ada pengeluarannya; baris batas harian dengan Rp0 tidak lagi tampil.
  - Kalimat tambahan di bawah sapaan disembunyikan di HP.

## [v1.5.0] - 2026-12-06

### Ditambahkan
- **Sistem Utang & Piutang terpisah (`Debts` & `DebtPayments`)**:
  - Buku tersendiri di Google Sheets (`SetupSheets.js` + auto-create tab di `Repositories.js`) dan `DebtService.js` agar pinjaman dan pelunasan tidak menggelembungkan total Pemasukan, Pengeluaran, atau Anggaran bulanan.
  - **Chat biasa (AI Gemini) + Slack `/numi utang` & `/numi piutang` (cek & batal)**: cukup chat biasa ke Numi (mis. *"Budi pinjam 150rb"*, *"pinjam ke Andi 500rb"*, *"Budi lunasin utangnya"*) dan Gemini otomatis mengekstrak lalu mencatat ke buku `Debts` / `DebtPayments` tanpa perlu rekening. Slash command `/numi utang` & `/numi piutang` difokuskan untuk cek ringkasan/pencarian daftar aktif dan membatalkan catatan (`utang batal <id>`), sedangkan `/numi tambah`, `/numi utang tambah`, dan `/numi utang bayar` diarahkan ke chat biasa agar konsisten.
  - **Dashboard PWA (`Utang`)**: tab baru di header & navigasi bawah mobile berisi KPI (`Piutang aktif`, `Utang aktif`, `Posisi bersih`), filter (`Aktif`, `Piutang`, `Utang`, `Riwayat`), pencarian, pagination, dialog catat utang/piutang, dialog bayar/cicil/lunasi penuh, riwayat cicilan per catatan, serta pembatalan auditable.

### Dihapus
- Menghapus komponen UI `input-otp.tsx` beserta dependensi `input-otp` dan `vite-plugin-singlefile` di `dashboard/` (sudah digantikan `PinInput` dot custom dan build Cloudflare Pages), wrapper client RPC yang tidak terpakai (`api.summary`, `api.transactions`, `TransactionPage`), serta dependensi `vitest`/`typescript` yang tidak dipakai di `gateway/`.

## [v1.4.0] - 2026-12-05

### Ditambahkan
- **Fase 2 — Peningkatan Dashboard PWA**:
  - **Catat & Edit transaksi langsung dari PWA**: dialog transaksi (`Keluar`, `Masuk`, `Transfer`), tombol `+ Catat` (dan FAB di mobile), serta menu **Edit transaksi** dengan validasi server penuh (`createTransaction` + `updateTransaction`).
  - **Pencarian, filter & pagination transaksi**: kotak pencarian teks, klik kategori/rekening di kartu breakdown untuk memfilter transaksi, dan pagination (10 transaksi per halaman) di daftar transaksi mobile maupun desktop.
  - **Kartu Pace periode & Tren harian**: memantau ritme hari berjalan vs pemakaian anggaran + jatah aman/hari (`PaceCard`), serta grafik batang pengeluaran harian per periode (`DailyTrendCard`).
  - **Salin anggaran periode lalu**: tombol satu klik di Pengaturan → Anggaran.
  - **Tanggal & jam pill di header + sapaan ramah & pemilih periode di beranda**: chip tanggal & jam `Asia/Jakarta` tampil di samping ikon akun di `AppHeader`, sapaan ramah (*Selamat pagi/siang/sore/malam*) sejajar dengan `MonthPicker` (mendukung swipe kiri/kanan di mobile) di bagian atas Ringkasan sehingga header tetap 1 baris ringkas, dan ikon refresh header dihapus karena sudah digantikan *pull-to-refresh* mobile.
- **Fase 1 — Peningkatan Slack slash command `/numi`**:
  - Pencarian & rincian: `/numi cari <kata>`, `/numi kategori [nama]`, `/numi rekening [nama]`.
  - Monitoring pace periode gajian: `/numi jatah` (alias `pace`) untuk cek % periode berjalan vs % anggaran terpakai dan jatah aman per hari.
  - Aksi cepat: `/numi tambah <teks>` untuk langsung mencatat transaksi (dengan konfirmasi/klarifikasi), `/numi batal` (pratinjau lalu konfirmasi `/numi batal <id|terakhir>` untuk membatalkan transaksi), dan `/numi link` untuk membuka Dashboard PWA.

### Diubah
- **Revamp layar Login PIN & animasi maskot `NumiMascot`**:
  - Layar masuk menggunakan 6 indikator dot + keypad numerik langsung (tetap mendukung keyboard fisik dan tempel/paste 6 digit), layout 2 kolom di desktop (brand + maskot di kiri, kartu PIN mengambang di kanan) dan full-screen di mobile dengan ornamen pastel palet Numi.
  - Maskot `NumiMascot` kini memiliki animasi halus (melayang, berkedip, uang bergoyang, dan kilau; menghormati `prefers-reduced-motion`) dan `PinInput` (Pengaturan → Ubah PIN) diganti menjadi indikator 6 dot.
- **Dashboard dipindahkan ke Cloudflare Pages + PWA** (UI `Dashboard.html` dan `doGet` dihapus dari Apps Script):
  - `dashboard/` kini mem-build SPA PWA langsung ke `dist-pages/` dengan proxy same-origin `POST /api/rpc` (`dashboard/functions/api/rpc.js`) ke `action: "dashboardCall"` di `ApiHandler.js`.
  - Aset PWA (`manifest.webmanifest`, app-shell `sw.js`, dan ikon `180/192/512 px` dari `docs/brand/numi-app-icon.png`) serta script `npm run deploy:pages:staging|prod`.
  - `GET /` dan `GET /dashboard` di Worker `gateway` mengarahkan ke `DASHBOARD_URL`.
- **Tampilan mobile ditingkatkan**:
  - Bottom navigation bar (`Ringkasan`, `Laporan`, `Pengaturan`) khusus layar mobile dengan area sentuh minimal 56–60 px dan safe-area inset.
  - Ukuran teks, ikon, input (`16px` untuk mencegah auto-zoom iOS), select, tab, dan tombol diperbesar pada layar mobile agar lebih mudah dibaca dan disentuh.
- **Mode periode gajian (`period_mode` & `payday_day`)** yang bisa diatur di **Pengaturan → Periode**:
  - Pilihan mode **Bulanan** (tgl 1–akhir bulan) atau **Tanggal gajian** (tgl 1–31, otomatis menyesuaikan panjang bulan termasuk Februari).
  - Penamaan periode mengikuti bulan berakhirnya (misalnya tanggal gajian 25: `25 Nov – 24 Des` dihitung sebagai periode **Desember**).
  - Berlaku seragam di Dashboard (Ringkasan & Pemilih Periode), Anggaran, Laporan & Review AI, notifikasi harian/bulanan, dan command `/numi` di Slack (`bulan`, `bulan lalu`, `budget`, `review`).

### Diperbaiki
- **Nama PWA & iOS Home Screen untuk environment staging (`Numi Staging`)**: saat build/deploy staging (`deploy:pages:staging`), `vite.config.ts` otomatis menyesuaikan `name`/`short_name` di `manifest.webmanifest`, `apple-mobile-web-app-title`, dan `<title>` menjadi **`Numi Staging`** agar tidak tertukar dengan aplikasi production (`Numi`).
- **App-shell mobile anti-bounce, anti-zoom, pull-to-refresh & tab Pengaturan horizontal-only**:
  - Mengunci viewport mobile (`html, body` `overscroll-behavior: none`, `touch-action: pan-x pan-y`, `maximum-scale=1.0, user-scalable=no`, plus `fixed inset-0` app shell dengan area konten `overscroll-y-contain`) agar tidak ikut tertarik atau ter-zoom secara tidak sengaja saat disentuh di HP.
  - Menambahkan gestur *pull-to-refresh* khusus mobile (`PullToRefresh`) di bagian atas Ringkasan, Laporan, dan Pengaturan.
  - Bar tab di Pengaturan dikunci ke gulir horizontal saja (`touch-pan-x`, `overflow-y-hidden`, `overscroll-y-none`, scrollbar disembunyikan).
- **Tampilan angka ringkas (`RupiahText` & `formatCompactRupiah`) + layout `PaceCard`**:
  - Nominal display `>= Rp1.000.000` diringkas ke satuan Indonesia (`jt`, `M`, `T`, dan `rb` bila diperlukan) di semua komponen Dashboard tanpa garis bawah tambahan; hover (desktop) atau tap (mobile) membuka popover angka penuh (dicatat juga di [docs/DESIGN_RULES.md](docs/DESIGN_RULES.md)).
  - Tata letak `PaceCard` dirapikan menjadi hierarki metrik utama → progress bar → baris info kiri–kanan.
- **Overflow horizontal di Pengaturan mobile**: menambahkan `flex-wrap` di `SectionHeader`, `min-w-0` pada `SettingsPage`, `w-36 sm:w-40` pada input nominal anggaran, serta `overflow-x-clip` di wrapper utama agar pemilih periode anggaran dan tab pengaturan tidak terpotong di layar sempit.
- **`Input` padding override**: memastikan `pl-*` / `pr-*` kustom pada komponen `Input` tidak tertimpa kelas `pl-3` / `pr-3` bawaan sehingga ikon pencarian di daftar transaksi tidak bertumpuk dengan teks placeholder.

## [v1.3.0] - 2026-11-28

### Diubah
- **Rebrand menjadi Numi**, *Your friendly money companion* ([docs/BRAND.md](docs/BRAND.md)).
  - Slash command berganti dari `/duitku` menjadi **`/numi`** (staging: `/numi-staging`). Ada kosakata baru `insight` (sama dengan `review`) dan `tambah`.
  - Bot, laporan, alert, dan bantuan memakai tone Numi: *"Sip! Transaksinya sudah tercatat ✨"*, menyapa dengan "kamu", dan memakai 👀 untuk hal yang perlu diperhatikan. Prompt Gemini (pertanyaan klarifikasi dan review) ikut tone yang sama.
  - Dashboard memakai palet brand board (Blue Gray, Sage, Peach, Cream, Slate, plus warna semantik), font Plus Jakarta Sans dan Inter, logo `numi.`, dan maskot dompet di login, layar error, dan daftar kosong.
  - Aset baru di `docs/brand/`: brand board, maskot SVG, dan ikon app 1024 px untuk Slack.
  - **Worker berganti nama menjadi `numi`** (staging: `numi-staging`), jadi URL-nya `https://numi.<subdomain>.workers.dev`, dan link dashboard `…/dashboard`. Ini Worker baru: secret perlu diisi ulang (`npm run secrets:staging` / `secrets:prod`), serta URL di Slack dan `GATEWAY_URL` perlu diganti. Lihat HOW_TO §6 *Pindah ke Worker numi*.
  - `GET /health` sekarang melaporkan `service: "numi-gateway"`.
- Teks bantuan dan footer review memakai nama command yang diketik pemilik (`/numi`, `/numi-staging`).

### Ditambahkan
- **Pengeluaran per rekening** di Ringkasan dan di semua periode Laporan.
  - Belanja kartu kredit dihitung di kartu itu.
  - Transfer (termasuk bayar tagihan kartu) dan transaksi yang dibatalkan tidak dihitung, jadi totalnya sama dengan total pengeluaran.
  - Nama rekening tidak pernah dikirim ke AI.

### Diperbaiki
- **Pesan yang lambat tidak lagi berakhir dengan "kirim ulang" lalu tercatat dua kali.**
  - Sebelumnya, kalau Apps Script lebih dari 25 detik, bot menyarankan kirim ulang. Padahal Apps Script tetap selesai menyimpan, sehingga pesan yang dikirim ulang tercatat dua kali.
  - Sekarang Apps Script sendiri yang mengirim konfirmasi (dan alert) ke thread Slack lewat `/internal/notify` setelah selesai. Kalau Worker sudah berhenti menunggu, bot hanya bilang balasannya menyusul.
  - Worker juga mencatat waktu per tahap (`timings ai=… save=… deliver=…`) untuk mencari penyebab lambat.
- **Menyimpan transaksi jauh lebih cepat, dan tidak melambat seiring waktu.** Sebelumnya, setiap baris baru membaca seluruh isi sheet hanya untuk mengambil judul kolom. Ini terjadi juga di `AuditLogs` dan `ProcessedEvents` yang terus bertambah, sehingga di staging penyimpanan butuh sekitar 3,9 detik. Sekarang hanya baris judul yang dibaca, sekali per eksekusi.
- **Pesan dengan beberapa transaksi** (misalnya *"rujak buah 17rb, makan warteg 18rb dan es teh 5rb pakai blu bca semua"*) hanya menyimpan item pertama, lalu gagal dengan *"Invalid amount type: undefined"*.
  - Penyebabnya, cek duplikat berjalan per item dengan kunci pesan yang sama, sehingga item kedua dan seterusnya dianggap duplikat.
  - Sekarang semua item dari satu pesan disimpan sekaligus: semua divalidasi dulu, lalu semua disimpan, dengan satu cek duplikat per pesan.
  - Kalau satu item tidak valid, tidak ada yang tersimpan dan pesan bisa dikirim ulang setelah diperbaiki.

## [v1.2.0] - 2026-11-28

### Ditambahkan
- **Kartu "Hari ini" di dashboard:** pengeluaran hari ini per kategori, dengan bar batas harian. Kartu ini tetap menampilkan hari ini, apa pun bulan yang dipilih.
- **Laporan bulanan** ke Slack untuk bulan sebelumnya.
  - Tanggal (1–28) dan jam kirim diatur di Pengaturan → Notifikasi.
  - Isinya: total, per kategori dibanding bulan lalu, anggaran, hari lewat batas harian, dan 3 pengeluaran terbesar.
  - Ada tombol *Kirim laporan bulanan* untuk mengetes.
- **Review dan saran AI** di laporan bulanan, di dashboard (kartu *Review AI*, dibuat saat diminta), dan lewat `/duit review`.
  - Angka dihitung sistem; AI hanya menulis ulasan dan maksimal 3 saran.
  - Ke Gemini hanya dikirim angka agregat, tanpa deskripsi transaksi atau rekening.
  - Kalau AI gagal, laporan tetap terkirim tanpa review.
- **Slash command `/duit` di Slack:** `hari`, `kemarin`, `minggu`, `bulan`, `bulan lalu`, `anggaran`, `terakhir`, `review`.
  - Jawabannya hanya terlihat oleh pemilik (ephemeral), hanya membaca data, dan hanya untuk `OWNER_SLACK_USER_ID`.
  - Endpoint baru di Worker: `POST /webhooks/slack/commands`.
- **Tab Laporan di dashboard:** Hari ini, Kemarin, Minggu ini, dan Bulanan (bulan mana pun), dengan angka yang sama seperti `/duit`.
  - Bulanan berisi perbandingan dengan bulan lalu, anggaran, pengeluaran terbesar, dan Review AI.
  - Kartu Review AI pindah dari Ringkasan ke Laporan → Bulanan.
- Tutorial langkah demi langkah memasang `/duit` di docs/HOW_TO.md.
- Settings baru: `monthly_enabled`, `monthly_day`, `monthly_time`, `monthly_ai`. Trigger baru: `runMonthlyReport`.
- **Review AI disimpan di tab baru `AiReviews`** dan dipakai ulang oleh dashboard, `/duit review`, dan laporan bulanan, untuk menghemat kuota Gemini.
  - Gemini dipanggil lagi hanya saat Anda membuat ulang: ↻ di dashboard atau `/duit review baru`.
  - Jalankan ulang `setupDatabaseSchema` untuk membuat tab ini.

### Diubah
- Tombol tes laporan harian sekarang berlabel *Kirim laporan harian*.
- **Dashboard lebih minimalis.** Subjudul penjelasan dan teks bantuan di bawah field dihapus; penjelasan yang masih perlu pindah ke ikon ⓘ. Aturannya dicatat di [docs/DESIGN_RULES.md](docs/DESIGN_RULES.md) dan dirujuk dari AGENTS.md.

### Diperbaiki
- Tes gateway *Apps Script timeout* kadang menggantung sehingga `npm run deploy:*` gateway tidak pernah selesai.

## [v1.1.0] - 2026-11-28

### Ditambahkan
- Environment **staging** yang terpisah penuh dari production: Google Sheet, project Apps Script, Web App, Worker (`suis-finance-gateway-staging`), dan Slack app sendiri.
- Balasan bot di staging diawali `🧪 [STAGING]`. Dashboard staging menampilkan badge STAGING, diatur lewat Script Property `APP_ENV`.
- `GET /health` sekarang juga menampilkan `environment`.
- Perintah `deploy:staging` / `deploy:prod`, `rollback:*`, `versions:*`, `deployments:*`, dan `logs:*`. Staging tidak butuh tag; production tetap wajib tag.
- Pengaman: deploy staging dibatalkan kalau konfigurasinya menunjuk ke project atau deployment production.

- **Login dashboard dengan PIN 6 digit** (Script Property `DASHBOARD_PIN`). PIN bisa diganti dari dashboard.
  - Sesi berlaku 30 hari dan ditandatangani dengan secret acak terpisah, bukan dengan PIN.
  - Login dikunci 15 menit setelah 5 kali salah, dan 6 jam setelah 15 kali salah.
  - PIN yang mudah ditebak (`000000`, `123456`) ditolak.
- **Halaman Pengaturan di dashboard:** rekening (alias dan catatan AI), kategori (keyword dan catatan AI), anggaran bulanan, ganti PIN, tema, dan status konfigurasi. Semua dengan validasi di server dan catatan audit.
- **Pilihan tema** Terang, Gelap, atau Ikuti sistem. Default Terang.
- **Laporan harian otomatis** ke Slack. Jam kirim (tiap 30 menit, WIB) dan periodenya (hari ini atau kemarin) diatur di Pengaturan → Notifikasi. Ada tombol *Kirim laporan sekarang* untuk mengetes.
- **Alert batas harian per kategori** (kolom baru `Categories.daily_limit`). Alert dikirim ke channel pilihan saat total pengeluaran kategori pada hari itu melewati batas, sekali per kategori per hari.
- Endpoint Worker `POST /internal/notify` (ditandatangani HMAC) untuk pesan keluar dari Apps Script. Token Slack tetap hanya di Worker.
- Script Property baru `GATEWAY_URL`.
- Link pendek `https://<worker>/dashboard` (juga `/`) yang mengarah ke dashboard.
- Workers Logs (observability) aktif untuk production dan staging.
- **Cara AI memilih rekening dan kategori bisa diatur dari Sheet.** Ada kolom baru `aliases` dan `ai_notes` di Accounts serta `ai_notes` di Categories. Kolom `keywords` yang sudah ada kini ikut dikirim ke AI. Menjalankan ulang `setupDatabaseSchema` menambah kolom baru tanpa mengubah data.

- **Dashboard baru** dibangun dengan React dan shadcn/ui di folder `dashboard/`, dibundel menjadi satu file `Dashboard.html`.
  - Tampilan minimalis dengan mode terang dan gelap otomatis.
  - Di HP, tabel transaksi berubah menjadi daftar kartu.
  - Pemilih bulan, menu aksi, dialog konfirmasi pembatalan, dan notifikasi memakai komponen shadcn, bukan bawaan browser.
- Skrip deploy Apps Script otomatis menjalankan tes dan build dashboard sebelum push.
- **Dashboard lebih cepat.**
  - Halaman Ringkasan kini cukup satu panggilan ke server (`getOverview`), bukan dua.
  - Hasilnya di-cache di server selama 5 menit dan otomatis kedaluwarsa setiap ada data yang ditulis.
  - Di browser, bulan dan tab yang sudah dibuka langsung tampil dari memori, dan filter jenis transaksi tidak memuat ulang data.
  - Spreadsheet hanya dibuka sekali per panggilan.
- Keterangan field di Pengaturan → Notifikasi dan Sistem dipindah ke ikon info (ⓘ). Muncul saat kursor diarahkan di desktop, atau saat diketuk di HP.

### Diperbaiki
- Jam kirim laporan tampil sebagai `1899-12-30T14:22:48.000Z` setelah halaman dimuat ulang, karena Sheets mengubah teks `21:30` menjadi nilai jam. Pengaturan sekarang disimpan sebagai teks, dan nilai jam yang sudah terlanjur tersimpan dibaca kembali sebagai `HH:mm`.
- Apps Script gagal dimuat (`Identifier '_bool' has already been declared`) karena dua file mendeklarasikan fungsi global yang sama. Sekarang ada tes yang mengompilasi semua file dalam satu scope global seperti Apps Script.
- Teks deskripsi notifikasi (toast) tidak terbaca saat Mac memakai mode gelap tetapi dashboard bertema terang.
- Saat pindah bulan, angka bulan sebelumnya sempat tampil sampai data baru selesai dimuat. Sekarang yang tampil skeleton.
- Mengklik ikon profil membuat seluruh dashboard kosong. Penyebabnya label menu yang tidak berada di dalam grup, sehingga komponen Base UI melempar error. Sekarang juga ada *error boundary*, jadi satu komponen yang error tidak lagi mengosongkan seluruh halaman.
- Anggaran dengan nominal pecahan atau negatif sekarang ditolak.
- HMAC di Apps Script sekarang eksplisit memakai UTF-8, sama dengan Worker, sehingga pesan berisi emoji atau karakter non-ASCII terverifikasi dengan benar.

### Keamanan
- Dashboard tidak lagi bisa disematkan di situs lain (`XFrameOptionsMode.DEFAULT`, sebelumnya `ALLOWALL`).
- Dashboard sebelumnya bisa dibuka dan diubah oleh siapa pun yang tahu URL Web App, karena pengecekan owner selalu mengizinkan. Sekarang semua fungsi data, edit, dan pembatalan wajib memakai token sesi yang dicek di server.
- Data di tabel dashboard sekarang di-*escape*, sehingga teks dari chat tidak bisa menyisipkan HTML atau script (XSS).

### Diubah
- Fungsi dashboard yang dipanggil lewat `google.script.run` sekarang menerima token sesi sebagai argumen pertama.
- `npm run deploy` dan `npm run rollback` diganti menjadi versi per environment (`:staging` / `:prod`).
- Konfigurasi clasp sekarang memakai `apps-script/.clasp.json` (production) dan `apps-script/.clasp.staging.json` (staging). File `apps-script/src/.clasp.json` tidak dipakai lagi.

## [v1.0.0] - 2026-11-27

Versi pertama yang diberi tag. Bot Slack sudah berjalan end-to-end: pesan masuk, Gemini mengekstrak data, transaksi tersimpan di Sheets, dan bot membalas.

### Ditambahkan
- `Config.js` mendaftar semua Script Properties, ditambah fungsi `checkConfig` untuk mengecek konfigurasi dari editor Apps Script.
- Satu perintah untuk deploy (`npm run deploy`) dan rollback (`npm run rollback`) di `apps-script/` dan `gateway/`. Deploy production wajib dari commit yang bersih dan sudah diberi tag.
- `GET /health` di Worker menampilkan versi yang sedang live.
- Panduan operasional di `docs/HOW_TO.md`.

### Diperbaiki
- Dashboard kosong karena Sheets mengubah tanggal menjadi tipe Date, sehingga filter bulan tidak cocok.
- Bot diam tanpa balasan saat Gemini lambat. Worker sekarang membatalkan panggilan ke Apps Script setelah 25 detik dan mengirim pesan error. Fallback model Gemini berhenti setelah 18 detik.
- Gagal kirim balasan Slack sekarang tercatat di log dan tidak lagi menghentikan proses.
- Slack retry, pesan yang diedit, dan pesan yang dihapus tidak lagi diproses sebagai transaksi baru.
- Script Property `GEMINI_MODEL` sebelumnya selalu diabaikan.
- Worker crash pada update Telegram tanpa field `date`.

### Keamanan
- Endpoint Telegram menolak semua request kalau `TELEGRAM_WEBHOOK_SECRET` belum diisi. Sebelumnya endpoint menerima request apa pun.
- Pesan Slack dan Telegram hanya diproses kalau ID owner sudah dikonfigurasi.
- Tidak ada lagi secret bawaan (`dev-…`). Kalau secret kosong, request ditolak.
- Spreadsheet ID tidak lagi ditulis di kode; nilainya dibaca dari Script Property `SPREADSHEET_ID`.
- Stack trace dan isi pesan keuangan tidak lagi dikirim ke chat atau ditulis ke log.
