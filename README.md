# Orsyle System v3.30 (POS + Stok + Keuangan + Jadwal + Gaji/KPI + Drive + Shopify)

Web untuk toko fashion Orsyle: kasir (POS), stok, stock opname, barang datang, absensi, checklist shift, dan laporan keuangan yang terisi otomatis. Hanya butuh GitHub Pages + Supabase (gratis), tanpa build.

## A. Pasang (memakai Supabase & repo GitHub yang sudah ada)

1. **Supabase → SQL Editor → New query**
   - Proyek Supabase BARU: cukup jalankan isi `supabase/schema.sql`. Harus muncul "Success".
   - Meng-upgrade proyek lama: jalankan `schema.sql` lagi (aman diulang, data tidak hilang). `reset.sql` hanya bila ingin menghapus SEMUA data.
2. **Supabase → Authentication → Providers → Email**: Allow signups = ON, **Confirm email = OFF**.
3. **Supabase → Project Settings → API**: salin Project URL dan anon public key ke `js/config.js` (jangan pernah service_role).
4. **GitHub → repo situs** (lihat bagian F untuk alamat `orsyle.github.io`): hapus file lama, upload semua isi folder ini (index.html, css, img, js, supabase, test, README). Commit.
5. Buka alamat situs Anda (tunggu 1-2 menit; refresh keras Cmd+Shift+R).
6. Klik **"Belum ada akun? Buat akun Owner pertama"** → isi nama, username (huruf kecil/angka), lalu buat PIN 6 angka dua kali lewat keypad. Tanpa email. Akun pertama otomatis menjadi Owner.
   - Jika Supabase menolak (misalnya "email address is invalid"), sistem otomatis memakai fungsi cadangan `bootstrap_owner`. Bila tetap gagal: Supabase → Authentication → Users → Add user, email `username@orsyle.local`, password = PIN 6 angka, centang Auto Confirm. Akun pertama tetap menjadi Owner.
7. Login seterusnya: ketik username → Lanjut → PIN lewat keypad angka (seperti kunci layar HP).

## B. Langkah awal Owner

1. **Pengaturan**: tanggal mulai pembukuan, saldo awal, rekening (Kas & Bank), tab **Kasir & Pembayaran** (nama toko, footer struk, akun COA penjualan, metode bayar: Tunai/QRIS/Debit/Transfer dan rekening tujuannya), tab **COA** (tambah/ubah/hapus akun).
2. **Karyawan** → tambah akun (username + PIN 6 angka). Karyawan login: ketik username → Lanjut → PIN. Tombol Hapus tersedia (berguna untuk akun uji coba).
3. **Barang & Stok**: tambah barang (beberapa ukuran dipisah koma, harga modal, stok awal) atau **Impor CSV** (kolom: nama; brand; warna; ukuran; harga jual; harga modal; stok). Tanpa scan barcode: semua dicari lewat nama/brand/warna/ukuran.
4. **Checklist Shift**: atur tugas Pagi/Siang (tambah, ubah, urutkan).

## C. Pemakaian harian

- **Kasir (POS)**: cari barang → ketuk masuk keranjang → Bayar (bisa campur tunai + QRIS, diskon Rp/%, kembalian otomatis) → cetak struk. Setiap penjualan otomatis masuk stok dan, per hari, ke Kas/Bank dan Laporan.
- **Riwayat Penjualan**: lihat/cetak ulang; Owner dapat membatalkan (stok kembali, dicatat sebagai Retur).
- **Form Receiving** (dulu Barang Datang): tabel seperti file FORM_RECEIVING.xlsx. Kolom: No, Tanggal, Brand, Nama/Kode Produk, Kategori, Size, Jenis (New / Restock / Replacement), Qty Surat Jalan, Qty Diterima, Selisih (otomatis), Keterangan, Defect, PIC, Invoice, Status Input Sistem (Pending / Done). Klik **+ Catat kedatangan**: isi data, baris produk per size (tombol Duplikat untuk size lain), dan unggah **foto invoice brand + bukti transaksi di halaman yang sama** (opsional). Barang yang masuk stok = Qty Diterima dikurangi Defect. Tekan **Masukkan ke stok** setelah rincian benar (status menjadi Done). Menu Bukti Transaksi terpisah sudah dihapus; bukti kas masuk/keluar tetap diunggah dari Kas & Bank.
- **Stock Opname**: Mulai opname → cari dan isi jumlah fisik → selisih fisik vs sistem tampil per barang → Owner **Finalisasi** (stok disesuaikan).
- **Report Daily** (menu Toko): closing kasir per Shift 1 / Shift 2 sesuai file Excel Anda: PIC, Penjualan, Qris, Debit, Pengeluaran → Total Cash; Uang Lebih/Kurang → Cash Seharusnya; Cash Saat Ini → Selisih. Tombol **Isi dari POS** mengisi penjualan/Qris/Debit otomatis (sebelum jam mulai Shift 2 = Shift 1). Ada **Cetak / PDF**, tab **Rekap Bulan**, dan tab **Dashboard** (Owner): perbandingan per bulan dan penjualan per PIC. Laporan ini hanya untuk closing, tidak menambah pendapatan lagi ke laporan keuangan.
- **Cashflow** (Owner): tab Ringkasan (saldo akhir tiap rekening per bulan, total masuk/keluar, arus bersih, chart perbandingan per bulan), tab Per Kategori (net per kategori per bulan), dan tab Buku Rekening (per rekening & bulan, saldo berjalan, catat cepat). Transfer antar rekening tidak dihitung masuk/keluar. Buat rekening Cash, Bank Kecil, Bank Besar di Pengaturan → Rekening agar sama dengan file Excel Anda.
- **Barang & Stok**: tombol **Hapus** (Owner) menghapus barang beserta kartu stoknya; riwayat penjualan tetap ada. Untuk sekadar menyembunyikan dari kasir, matikan "Barang aktif" lewat Ubah.
- **Kas & Bank**: pemasukan/pengeluaran **Operasional** atau **Non-Operasional**, bukti boleh diunggah. Baris POS otomatis dan tidak bisa diubah manual.
- **Laporan**: Laba Rugi (operasional dipisah non-operasional), Neraca, Arus Kas, Penyusutan. Persediaan akhir: tombol **"Isi dari stok sistem"**.

## C2. Fitur baru v3.3 dan v3.2

- **Jadwal** (Owner, menu Jadwal): pola mingguan per karyawan, yaitu 1 hari libur dan 1 hari **full shift (Pagi–Malam, 09:00–21:00)**, plus pengaturan per tanggal (Libur / Pagi / Siang / Full) dengan mengetuk kotak. Jadwal menimpa pola. Absensi otomatis memakai shift sesuai jadwal; hari libur tidak dihitung "tidak masuk" dan tidak ada potongan; jika karyawan tetap absen di hari libur, sistem menanyakan dulu. Karyawan melihat jadwalnya di menu Absensi (14 hari ke depan). Shift Full dibuat otomatis oleh `schema.sql` dan tidak dipilih otomatis saat absen biasa.
- **Font dan placeholder**: font Inter (dimuat dari Google Fonts) dengan angka rata; kolom isian kini berisi petunjuk "Isi nama...", bukan contoh nama.

- **Absensi bulanan berwarna**: kotak per tanggal. Hijau = tepat waktu, kuning = telat, merah = tidak masuk, abu-abu = libur. Ada di menu Absensi (Owner semua karyawan, karyawan dirinya sendiri) dan menu Gaji.
- **Potongan telat**: setiap menit telat dipotong Rp 1.000, maksimal 50 menit (Rp 50.000 per hari). Angkanya bisa diubah Owner di menu **Gaji → Aturan potongan telat** (per menit, maksimal menit, toleransi). Dihitung otomatis dari jam absen.
- **Gaji harian** (Owner → Gaji → Per Karyawan): isi nominal tiap tanggal, atau tombol "Isi otomatis hari hadir" memakai Gaji per hari karyawan itu. Bonus dan potongan lain (kasbon dll) bisa ditambah. Karyawan langsung melihatnya di **Dashboard** (kartu Gaji bersih, rincian harian, potongan telat, KPI).
- **Hari libur mingguan** per karyawan (Gaji → Per Karyawan → Pengaturan gaji) agar hari libur tidak dihitung tidak masuk. Hari sebelum akun dibuat juga tidak dihitung.
- **KPI** (Owner → KPI): ukuran otomatis (hari masuk tepat waktu, total penjualan kasir, tugas checklist selesai) atau manual (Owner mengisi hasil). Untuk semua karyawan atau satu orang. Saat target tercapai, bonus otomatis masuk gaji bulan itu.
- **Laporan keuangan** tampilan lebih bersih (garis sedikit, total bergaris halus, laba bersih sebagai baris gelap), tetap bisa Cetak / PDF.
- **Bukti transaksi opsional** di Kas & Bank dan Cashflow (boleh dikosongkan).
- **Foto ke Google Drive (opsional)**, **Shopify (opsional)**: lihat bagian G dan H.

## C3. Fitur baru v3.4 (semua sederhana; yang tidak terpakai boleh dibuang)
Setelah update, jalankan lagi `supabase/schema.sql` di SQL Editor (aman diulang), lalu upload ulang semua file ke GitHub.

- **Saran Restock** (Toko): daftar barang yang perlu dipesan lagi, bisa difilter per brand.
- **Retur Brand** (Toko): catat barang yang dikembalikan ke brand beserta statusnya.
- **Pelanggan** (Toko): daftar pelanggan dan total belanjanya; nama muncul sebagai saran di Kasir.
- **Analisa Produk** (Owner): terlaris, per kategori/brand, dan barang tidak laku.
- **Hutang Brand** (Owner): sisa tagihan per brand + jatuh tempo (isi di Form Receiving atau langsung di halaman ini). Pengingat muncul di Dashboard.
- **Target penjualan**: diisi di halaman KPI, progresnya tampil di Dashboard.
- **Pembukuan penjualan online** (halaman Shopify): satu klik memasukkan penjualan Shopify ke Kas per tanggal. Jika pesanan dibatalkan setelah dibukukan, koreksi manual.
- **Log Aktivitas** (Owner): siapa mengubah apa dan kapan.
- **Data dikirim sebagai PDF, bukan Excel**: tombol "PDF" di tiap halaman membuka jendela cetak; pilih tujuan **Simpan sebagai PDF** (kertas A4, landscape).

## C4. Perubahan v3.5
Setelah update: jalankan lagi `supabase/schema.sql` (aman diulang), upload ulang semua file ke GitHub.

- **Daftar Akun (COA)**: semua akun bisa diubah namanya (termasuk bawaan). Kode akun tidak ditampilkan lagi; kode dibuat otomatis di belakang layar. Akun bawaan tidak bisa dihapus (laporan bergantung padanya), tapi bisa dinonaktifkan.
- **Kasir dan Shopify satu sistem, tanpa input dua kali**:
  - Penjualan kasir mengurangi stok, lalu stok baru dikirim ke Shopify otomatis (dicek tiap 1 menit selama ada yang membuka aplikasi, dan langsung setelah checkout).
  - Pesanan website otomatis menjadi penjualan (berlabel **Online**) di Riwayat Penjualan, mengurangi stok, dan masuk ke Kas & Bank sebagai Penjualan Online. Tombol "Bukukan" sudah tidak ada.
  - Pesanan dibatalkan atau di-refund otomatis dikoreksi (stok kembali, uang dicatat sebagai retur).
  - Pilih sekali di halaman Shopify: **rekening tempat uang website masuk**. Pesanan yang masuk sebelum rekening dipilih ikut dibukukan saat disimpan.
  - Penjualan online tidak ikut Report Daily toko (hanya shift toko). Penjualan online tidak bisa dibatalkan dari Kasir; batalkan di Shopify.
  - Catatan: pengiriman stok ke Shopify berjalan dari browser yang sedang terbuka. Jika tidak ada yang membuka aplikasi, stok baru terkirim saat aplikasi dibuka lagi.
- **Permintaan** (semua orang): karyawan mengajukan *koreksi stok*, *ubah harga jual*, *batalkan penjualan*, atau *lainnya*. Owner melihat daftar menunggu (juga muncul di Dashboard) lalu **Setujui** (perubahan langsung dijalankan dan tercatat di Log Aktivitas) atau **Tolak** (dengan alasan). Karyawan bisa membatalkan permintaannya selama belum diputuskan.
- Fitur **Tutup Buku** dibuang.

## C5. Perubahan v3.6
Setelah update: jalankan lagi `supabase/schema.sql` (wajib, ada view baru `pay_settings`), lalu upload ulang semua file ke GitHub.

- **Perbaikan error Dashboard dan Absensi akun karyawan**: penyebabnya karyawan tidak boleh membaca tabel `settings` (berisi data keuangan), padahal dua halaman itu butuh aturan potongan telat. Sekarang dibaca lewat view `pay_settings` yang hanya berisi aturan telat.
- **Menu Permintaan dihapus.** Karyawan mengisi langsung di halaman biasa, tetapi perubahannya menunggu persetujuan Owner:
  - Barang & Stok: tombol **Ajukan stok**, **Ajukan harga**, **+ Ajukan barang baru**.
  - Riwayat Penjualan → buka struk → **Ajukan pembatalan**.
  - Owner melihat kartu **Menunggu persetujuan Anda** di Dashboard, lalu Setujui (langsung dijalankan, tercatat di Log Aktivitas) atau Tolak.
- **Gaji karyawan** tampil langsung di Dashboard mereka (gaji bersih bulan ini, rincian harian, potongan telat, KPI, kotak absensi).
- Menu **Cadangan** dihapus. Unduhan PDF tetap ada di tiap halaman.

## C6. PO ke brand / merch band (v3.7)
Setelah update: jalankan lagi `supabase/schema.sql`, lalu upload ulang semua file ke GitHub.

- Menu **PO & Receiving** (dulu Form Receiving): pilih tahap **PO** (sudah dipesan, barang belum datang) atau **Sudah datang**. PO punya No. PO, tanggal PO, dan estimasi datang. Saat barang tiba, buka lagi PO-nya, ubah tahap ke Sudah datang, isi qty diterima, lalu masukkan ke stok. Tidak perlu input dua kali.
- **Pembayaran** (Owner, di dalam PO yang sama): pilih jenis **DP / Cicilan / Pelunasan**, rekening, jumlah, dan unggah **bukti per pembayaran**. Status otomatis: Belum bayar, DP / sebagian, atau Lunas.
- **Dashboard Owner**: kartu **Sisa pembayaran ke brand / merch band** berisi total sisa, ringkasan per brand, dan tabel PO / tagihan yang belum lunas (total, sudah dibayar, sisa, status, tombol Lihat bukti, jatuh tempo, tombol Buka).
- Daftar PO & Receiving punya filter **PO (belum datang)** dan **Masih DP**. Halaman Hutang Brand ikut menampilkan tahap dan status pembayaran.
- Pembukuan: PO yang belum datang tidak dihitung sebagai pembelian/persediaan; DP tetap tercatat sebagai uang keluar dan mengurangi utang usaha (bisa terlihat negatif = uang muka) sampai barang datang.

## C7. Peran Supervisor (v3.8)
Setelah update: jalankan lagi `supabase/schema.sql`, upload ulang semua file ke GitHub. Atur peran di menu **Karyawan** (pilihan Karyawan / Supervisor / Owner), atau saat membuat akun baru.

**Supervisor** adalah pengelola operasional toko, tanpa akses keuangan dan gaji:

| | Karyawan | Supervisor | Owner |
|---|---|---|---|
| Kasir, absen, checklist, input PO & Receiving | ya | ya | ya |
| Ubah stok, harga, dan data barang | mengajukan, menunggu persetujuan | langsung | langsung |
| Setujui atau tolak pengajuan karyawan (kartu di Dashboard) | tidak | ya | ya |
| Batalkan penjualan, finalisasi opname, batalkan posting stok | mengajukan | langsung | langsung |
| Jadwal tim, rekap absensi tim, Report Daily (tab Dashboard), Analisa Produk | tidak | ya | ya |
| Harga modal, nilai persediaan, impor CSV, hapus barang | tidak | tidak | ya |
| Kas, laporan keuangan, hutang dan pembayaran PO, aset, gaji, KPI, Shopify, log, pengaturan, kelola akun | tidak | tidak | ya |

Supervisor tetap melihat gajinya sendiri di Dashboard, dan tidak bisa membaca data gaji orang lain. Batas ini dijaga di database (bukan hanya disembunyikan di tampilan).

## C8. Mode Kasir dan foto barang (v3.9)
Setelah update: jalankan lagi `supabase/schema.sql` (membuat kolom foto dan tempat penyimpanan foto `product-photos`), upload ulang semua file ke GitHub.

- **Mode Kasir**: saat membuka menu Kasir, layar hanya berisi kasir (menu samping, header, dan menu bawah disembunyikan). Untuk membuka halaman lain tekan **Keluar mode kasir**. Masuk lagi lewat menu Kasir: keranjang tetap ada, tidak ada langkah shift atau absen yang diulang.
- **Foto barang**: di Barang & Stok, tombol **Ubah** (atau **Tambah barang**) punya isian **Foto barang**. Foto otomatis dikecilkan (maks 720 px, JPEG, sekitar 40-110 KB; foto 12 MB dari kamera menjadi sekitar 100 KB) sebelum diunggah. Satu foto berlaku untuk semua size barang yang sama (nama + brand + warna). Yang bisa mengunggah: Owner dan Supervisor.
- **Tampilan Kasir**: satu barang = satu kartu berfoto (nama, brand, warna, harga, stok total). Ketuk kartu untuk melihat size: yang tersedia ditulis **Stock : n**, yang habis berwarna abu-abu, garis putus-putus, dan tidak bisa dipilih.
- Foto disimpan di Supabase Storage (bucket publik `product-photos`, tautan foto bisa dibuka siapa pun yang tahu alamatnya). Jangan unggah foto yang bersifat rahasia.

## C9. Lebih sederhana (v3.10)

- **Stok awal beda tiap ukuran.** Di Tambah barang (dan Ajukan barang baru untuk karyawan) ada baris Ukuran + Stok awal. Tekan "+ Tambah ukuran" untuk ukuran lain.
- **PO & Receiving lebih ringkas.** Daftar: satu baris per PO/kedatangan (Tanggal, Brand, No., Barang, Status, Total, Pembayaran) lalu PDF. Form: Tahap (PO / Sudah datang), Brand, Tanggal, No. PO/invoice, Total tagihan, lalu baris Nama, Warna, Size, Jumlah (+ harga untuk Owner). Kategori, qty surat jalan, defect, PIC, jatuh tempo, dll ada di "Detail lain" atau centang "Tampilkan kolom detail".
- **Barang datang otomatis masuk stok.** Simpan dengan tahap "Sudah datang": barang yang sudah ada bertambah stoknya, barang baru dibuat otomatis (foto ikut dari ukuran lain yang sama). Tombol "Masukkan ke stok" hanya cadangan bila otomatis gagal.
- **Pelanggan opsional di Kasir.** Saat bayar ada kolom nama dan No. HP (boleh kosong). Nama baru otomatis tersimpan di menu Pelanggan.
- **Foto di PO / kedatangan.** Tiap baris punya tombol Foto, dan tombol "+ Barang baru (foto + banyak size)" mengisi nama, warna, foto, harga, lalu ukuran dengan jumlah masing-masing sekaligus. Saat simpan (tahap "Sudah datang"), barang dibuat di data barang, stok bertambah, dan foto terpasang ke semua ukuran barang itu (nama + warna sama). Pada tahap PO foto ikut tersimpan dan terpasang saat barang datang.
- **Retur banyak barang.** Satu brand, satu tanggal, satu alasan, lalu tambah barang sebanyak perlu dengan "+ Tambah barang".
- **Wajib jalankan ulang `supabase/schema.sql`** (ada fungsi dan kolom baru).

## C10. Foto: salinan Drive dan pembersih (v3.12)

- **Pengaturan → tab "Foto & Penyimpanan"** (Owner): jumlah foto, ukuran terpakai, dan tombol **Hapus foto tidak terpakai** (foto yang tidak dipakai barang atau baris PO mana pun; foto yang baru diunggah kurang dari 1 jam tidak disentuh).
- **Salinan foto barang ke Google Drive.** Bila `DRIVE_SCRIPT_URL` sudah diisi, setiap foto barang baru otomatis disalin ke `Orsyle System / Foto Barang / BULAN`. Foto tetap tampil dari Supabase agar kasir cepat. **Wajib:** tempel ulang isi `apps-script/Code.gs` yang baru ke Apps Script (ada kategori Foto Barang), lalu **Deploy → Kelola deployment → Edit → Versi baru → Deploy**. Foto lama tidak ikut disalin, hanya yang diunggah setelah ini.

## C11. Struktur folder Google Drive

Folder utama `Orsyle System` berisi: `1. Foto Produk`, `2. Invoice Brand & Merch`, `3. Bukti Transaksi` (isinya `Pembayaran ke Brand` dan `Kas Masuk Keluar`), `4. Surat Jalan Kedatangan Barang`, `5. Ongkir`, dan `6. Bayar Ongkir`. Di dalam tiap folder ada folder per bulan (2026-12, dst). Jalankan fungsi `siapkanFolder` sekali di Apps Script agar semua folder langsung dibuat. Setiap file otomatis masuk ke folder sesuai jenisnya.

## C12. Kompres foto barang (v3.13)

Foto barang otomatis dikecilkan di browser sebelum diunggah: sisi terpanjang 640 px, format WebP (JPEG bila browser tidak mendukung), target maksimal 45 KB. Foto biasa biasanya 15 sampai 40 KB. Dengan ukuran ini 1 GB Supabase muat sekitar 25.000 foto.

## C13. Kolom unggah file yang rapi (v3.15)

Semua kolom unggah file (foto barang, invoice, bukti transaksi, dll) kini berbentuk kotak putus-putus dengan ikon, nama file, dan pratinjau gambar. Di baris barang pada form PO, foto berupa kotak kecil bertanda + yang berubah jadi gambar setelah dipilih.

## C14. Harga modal dari diskon (v3.16)

Di form Tambah/Ubah barang, form PO (tiap baris), dan "Barang baru (foto + banyak size)": isi **Harga jual** lalu **Diskon (%)**, maka **Harga modal** otomatis = harga jual dikurangi diskon (contoh 200.000 dengan diskon 37,5% menjadi 125.000). Harga modal tetap bisa diubah langsung, dan diskonnya ikut dihitung ulang. Hanya tampil untuk Owner.

## C15. Tampilan lebih rapi (v3.17)

- **Menu samping dikelompokkan**: Harian, Penjualan, Barang, Keuangan, Tim & Sistem. Klik judul kelompok untuk melipat atau membuka (diingat di browser).
- **Dashboard punya tombol aksi cepat** (Buka Kasir, Catat barang datang, Tambah barang, Catat kas; untuk karyawan: Absensi, Checklist, Cek stok).
- **Form tambah data terlipat** (Retur Brand, Pelanggan, Kas & Bank, Aset, KPI): daftar langsung terlihat, form dibuka lewat tombol "+ ...".
- **Daftar Barang & Stok** hanya punya tombol Kartu stok dan Ubah. Hapus barang ada di dalam form Ubah.
- **Tabel**: kolom tombol di kanan menempel sehingga tidak terpotong. Di HP, tiap data tampil sebagai kartu dengan judul di atas dan tombol selebar kartu; kartu ringkasan lebih pendek.

## C16. Teks tidak terpotong (v3.18)

Kolom isian dan dropdown dilebarkan (dropdown berteks panjang otomatis memakai dua kolom), teks petunjuk dan pilihan dipendekkan, dan di HP dua kartu shift Report Daily kini tersusun ke bawah, angka pada kartu ringkasan tidak lagi bertabrakan dengan ikon. Diperiksa otomatis di desktop, tablet, dan HP, termasuk semua jendela form.

## C17. PO masuk laporan keuangan dan cashflow (v3.19)

- **Laba Rugi:** setiap PO langsung dihitung sebagai **Pembelian barang dagang** sejak tanggal PO (tidak menunggu barang datang). Barang yang sudah dipesan tapi belum datang masuk ke **persediaan akhir** sebagai "barang PO dalam perjalanan", jadi HPP dan laba tidak berubah sampai barangnya terjual.
- **Neraca:** nilai PO muncul sebagai **Hutang** (dikurangi DP atau cicilan yang sudah dibayar) dan sebagai aset **Barang PO dalam perjalanan**. Neraca tetap seimbang.
- **Cashflow dan Buku Rekening:** uang keluar tercatat saat **dibayar** (DP, cicilan, pelunasan) dengan kategori **Pembelian Barang Dagang**. Di tab Ringkasan Cashflow dan Arus Kas ada catatan **sisa PO dan tagihan brand yang belum dibayar** agar pengeluaran yang akan datang terlihat.
- Tanggal pembelian = tanggal PO. Saat barang datang, ubah tahap menjadi "Sudah datang" dan isi tanggal datang: pembelian tetap di bulan PO, dan barang dalam perjalanan otomatis hilang pada tanggal datang.
- Tidak ada perubahan database.

## D. Masalah umum

- **Tambah karyawan gagal**: buat manual di Supabase → Authentication → Users → Add user (email `username@orsyle.local`, password = PIN 6 angka, centang Auto Confirm). Profil terbentuk otomatis sebagai staff.
- **"Invalid path"**: Project URL di config.js hanya `https://xxxx.supabase.co`.
- **"email rate limit"**: tunggu sebentar, jangan berulang membuat akun.

## E. Batasan yang perlu diketahui

- Belum diuji langsung pada Supabase asli (diuji pada Postgres lokal + simulasi); fungsi tambah karyawan lewat SQL adalah yang paling perlu dicoba (lihat fallback di atas).
- PIN 6 angka relatif mudah ditebak; gunakan seperlunya dan ganti berkala.
- Absensi memakai jam perangkat. Belum ada cetak label barcode. Stok dinilai pada harga modal terakhir.
- Harga modal pada rincian barang datang secara teknis masih bisa terbaca karyawan lewat API.

## F. Mengganti alamat menjadi https://orsyle.github.io

Alamat GitHub Pages ditentukan oleh nama akun/organisasi GitHub, jadi harus ada akun atau organisasi bernama **orsyle** dengan repo bernama **orsyle.github.io**. Hasilnya `https://orsyle.github.io/` (tanpa tambahan nama repo di belakangnya).

Cara termudah, ada dua pilihan:
1. **Buat organisasi baru (gratis, disarankan)**: GitHub → ikon + → New organization → Free → nama `orsyle`. Lalu di organisasi itu buat repo **Public** bernama persis `orsyle.github.io`, upload semua isi folder ini, lalu Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save.
2. **Ganti username akun**: Settings → Account → Change username → `orsyle`, lalu buat repo `orsyle.github.io` seperti di atas. Akun lama `damskrrtt` otomatis tidak aktif sebagai alamat (alamat lama berhenti bekerja).

Jika nama `orsyle` sudah dipakai orang lain, GitHub akan menolaknya. Coba `orsyle-id`, `orsylestore`, dst. (alamat menjadi `orsyle-id.github.io`) atau pakai domain sendiri (mis. `system.orsyle.com`): beli domain, lalu Settings → Pages → Custom domain, dan atur CNAME di penyedia domain ke `NAMAANDA.github.io`.

Supabase tidak perlu diubah. Akun dan data tetap sama. Jika nanti diminta, isi Authentication → URL Configuration → Site URL dengan alamat baru. Bagikan alamat baru ke karyawan dan perbarui bookmark / ikon di layar HP.


## G. Simpan foto ke Google Drive (opsional)

Tanpa langkah ini foto tersimpan di Supabase Storage (tetap berfungsi). Dengan langkah ini foto masuk ke Google Drive Anda dalam folder `Orsyle System / Invoice Brand | Bukti Pembayaran | Bukti Transaksi / BULAN`.

1. Buka https://script.google.com dengan akun Google pemilik Drive → **Proyek baru**. Hapus isi, tempel isi file `apps-script/Code.gs`.
2. Ganti `SUPABASE_URL` dan `SUPABASE_ANON_KEY` di baris atas (anon key saja, bukan service_role).
3. **Deploy → Deployment baru → Jenis: Aplikasi web** → Jalankan sebagai: **Saya** → Yang memiliki akses: **Siapa saja** → Deploy → izinkan akses Drive → salin **URL aplikasi web**.
4. Tempel URL itu ke `DRIVE_SCRIPT_URL` di `js/config.js`, upload ulang ke GitHub.

Cara kerja: foto dikecilkan otomatis di HP (maks 1600 px, JPEG) sebelum diunggah; file yang sama persis (cek sidik jari SHA-256) tidak diunggah dua kali, hanya ditautkan ulang; file di Drive baru dihapus bila tidak ada lagi data yang memakainya. Script memeriksa login Supabase di setiap permintaan, jadi alamat script saja tidak cukup untuk membuka file. Catatan: bila Anda mengubah kode script, buat Deployment baru (versi baru) agar berlaku.

## H. Sambungkan Shopify (opsional)

Prinsip: **stok di sistem ini adalah patokan tunggal**. Pesanan website mengurangi stok di sini lewat webhook; setiap perubahan stok di sini (kasir, barang datang, opname) dikirim ke Shopify sebagai angka mutlak, bukan selisih, sehingga tidak ada hitung ganda. Pesanan yang terkirim dua kali diabaikan; pembatalan/refund hanya mengembalikan sisa yang belum dikembalikan.

1. **Aplikasi Shopify**: buka Shopify Dev Dashboard (dev.shopify.com) dengan organisasi yang sama dengan toko Anda → Create app → beri izin (scopes) `read_products, read_orders, read_inventory, write_inventory, read_locations` → rilis → Install ke toko. Catat **Client ID** dan **Client secret**.
2. **Edge Function**: Supabase → Edge Functions → Deploy a new function → nama **shopify** → tempel isi `supabase/functions/shopify/index.ts` → Deploy. Di pengaturan function matikan **Verify JWT**.
3. **Secrets** (Edge Functions → Secrets): `SHOPIFY_SHOP` (mis. `namatoko.myshopify.com`), `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`. Opsional `SHOPIFY_API_VERSION` (bawaan 2025-10; jangan ubah ke 2026-04 atau lebih baru tanpa memperbarui kode).
4. Di `js/config.js` ubah `SHOPIFY_ENABLED: true`, upload ulang.
5. Menu **Shopify** (Owner): 1 Tes koneksi → 2 Cocokkan produk (lewat SKU = kode barang `OR…`, atau nama+warna+ukuran) → 3 Daftarkan webhook → 4 Aktifkan → Kirim semua stok.
   Tips: isi **SKU** tiap varian di Shopify sama dengan kode barang di sini agar pencocokan pasti.

Aturan: jangan ubah stok langsung di Shopify (akan ditimpa). Hanya stok yang tersambung; pendapatan penjualan website belum dibukukan otomatis. Satu lokasi stok. Pesanan yang diedit setelah dibuat tidak terbaca: sesuaikan lewat Stock Opname. Rahasia API hanya ada di Secrets Supabase, tidak di GitHub.

## I. Yang sudah diuji dan yang belum

Diuji otomatis: seluruh perhitungan (`node test/calc.test.js`), skema + fungsi SQL pada Postgres lokal (akun owner, gaji, pesanan/refund/pembatalan Shopify, antrean), semua halaman Owner & Karyawan di layar desktop/tablet/HP dengan Supabase tiruan, login keypad, dan Edge Function dengan Supabase & Shopify tiruan (`node test/shopify_fn.test.js`).
**Belum bisa diuji di sini (perlu dicoba Anda)**: pembuatan akun Owner/Karyawan pada Supabase asli (ada fallback di atas), Google Apps Script, dan koneksi Shopify asli. Coba dengan satu pesanan uji sebelum dipakai sungguhan.
Fitur v3.4 (log aktivitas, pembukuan Shopify, stok dengan defect) diuji pada Postgres lokal, dan semua halaman baru serta tombol PDF diuji di browser dengan Supabase tiruan. **Belum diuji**: penyimpanan PDF sungguhan dari jendela cetak browser (di tes, perintah cetak hanya dipantau).
Fitur v3.5 (pesanan Shopify menjadi penjualan dan kas, pembatalan/refund otomatis, permintaan dan persetujuan) diuji pada Postgres lokal dan di browser dengan Supabase tiruan. **Belum diuji**: pesanan Shopify asli yang masuk lewat webhook.

### C18. Nama file di Drive otomatis (v3.20)

Nama file di Google Drive sekarang dibuat otomatis dari data yang diisi di web Orsyle. Tidak perlu mengganti nama manual.

| Jenis | Format nama |
|---|---|
| Foto barang | `Nama barang - Brand - Warna.webp` |
| Invoice / surat jalan | `Invoice Brand NoInvoice Tanggal.pdf` |
| Bukti transaksi | `Bukti transaksi Brand No Tanggal` |
| Bukti bayar ke brand | `Bukti bayar Brand No Jenis Tanggal` |
| Bukti uang masuk/keluar | `Bukti uang masuk/keluar Keterangan Tanggal` |

- Jika satu isian punya beberapa file, nama ditambah ` (2)`, ` (3)`, dst.
- Foto yang dipilih di baris PO/Barang Datang dikirim ke Drive saat PO disimpan, memakai nama barang, brand, dan warna yang diisi di form.
- Apps Script (`Code.gs`) tidak berubah: tidak perlu deploy ulang. Tidak ada perubahan `schema.sql`.
- File yang sudah ada di Drive tidak diganti namanya.

### C19. Absen hanya di dalam radius lokasi toko (v3.21)

- **Jalankan ulang `supabase/schema.sql`** (menambah kolom lokasi, fungsi jarak, dan pengaman di database).
- Owner: buka **Pengaturan → Lokasi Absen**, berdiri di titik absen (mis. dekat kasir) memakai HP, tekan **Pakai lokasi saya sekarang**, lalu **Simpan**. Radius default **5 meter** dan bisa diubah.
- Karyawan: saat menekan Absen Masuk / Absen Pulang, HP membaca GPS (maksimal 12 detik). Bila jarak ke titik toko lebih dari radius, absen ditolak dengan pesan jarak dan akurasi GPS.
- Pengecekan dilakukan dua kali: di aplikasi (pesan ramah) dan di database (trigger), sehingga tidak bisa dilewati lewat tampilan. Koordinat, akurasi, dan jarak tersimpan di data absensi.
- Selama titik toko belum diatur, absen belum dibatasi jarak. Tombol "Matikan batas lokasi" mengembalikan ke kondisi itu.
- Owner/Supervisor yang mengubah data absensi orang lain tidak terkena batas ini; absen milik sendiri tetap dicek.
- Catatan: GPS HP umumnya akurat ±3–15 m, terutama di dalam gedung. Radius 5 m cukup ketat; bila karyawan yang sudah di toko sering ditolak, besarkan radius (mis. 10–15 m).

### C20. Ongkir di form PO / Barang Datang (v3.22)

- **Jalankan ulang `supabase/schema.sql`** (menambah kolom `transactions.receipt_id`).
- Di form PO / Barang Datang (khusus Owner) ada kartu **Ongkir (opsional)**: isi jumlah, pilih rekening pembayar, lalu unggah foto/PDF bukti. Tersimpan bersama tombol **Simpan**.
- Ongkir otomatis menjadi pengeluaran di Mutasi Kas & Bank dan laporan dengan akun **5-1200 Biaya Angkut Pembelian** (masuk Harga Pokok Penjualan), pada tanggal kedatangan/PO.
- Bukti ongkir tersimpan di folder Drive "5. Ongkir" dengan nama `Bukti ongkir Brand No Tanggal`. Apps Script tidak berubah.
- Saat PO dibuka lagi, ongkir yang sudah dicatat tampil dengan tombol Lihat bukti dan Hapus. Boleh menambah ongkir lain (mis. ongkir tambahan) kapan saja.
- Jika akun 5-1200 dinonaktifkan/dihapus di Daftar Akun, aktifkan lagi agar ongkir bisa tersimpan.

### C21. Daftar kategori baru (v3.23)

Pilihan kategori di PO/Barang Datang, Tambah Barang, dan pengajuan barang: Tees, Footwear, Watches, Hoodie&Jacket, Bag, Shirt, Pants, Accesories, Headwear, Vinyl, MerchandiseBand, serta turunan "Merchandise Band - Tees", "Merchandise Band - Footwear", dst. Kolom tetap bisa diketik bebas, jadi kategori baru (mis. "Merchandise Band - Vinyl") bisa ditambah kapan saja. Barang lama tidak berubah. Tidak ada perubahan database.

### C22. Pembayaran PO lebih singkat + bukti ongkir (v3.24)

- **PO / barang datang baru:** kartu **Pembayaran ke brand** (Owner). Pilih *Lunas* (jumlah otomatis = total tagihan) atau *DP*, pilih rekening, unggah bukti transfer, lalu **Simpan**. Pembayaran, bukti, dan status Lunas tercatat sekaligus.
- **PO yang sudah ada:** form pembayaran default *Lunas (bayar sisa)* dengan jumlah terisi otomatis. Bukti yang sebelumnya diunggah tanpa pembayaran muncul sebagai daftar centang (default tercentang), sehingga tidak perlu unggah ulang. Boleh unggah banyak file sekaligus.
- Kolom "bukti transaksi" lepas di kartu Invoice dihapus; bukti transfer sekarang selalu menempel pada pembayaran.
- **Ongkir:** dua bukti, *Bukti ongkir (nota/resi)* dan *Bukti transfer ongkir*. Tombol **+ Bukti** di tiap baris ongkir untuk menambah bukti belakangan.
- Tidak ada perubahan database.

### C23. Ukuran cukup dengan Enter (v3.25)

Di kolom ukuran dan jumlah (Barang baru di PO, Tambah barang, pengajuan barang): ketik ukuran → Enter → ketik jumlah → Enter, dan baris ukuran berikutnya otomatis muncul. Enter tidak lagi menyimpan form secara tidak sengaja. Tidak ada perubahan database.

### C24. Folder Drive per jenis berkas (v3.26)

| Jenis berkas | Folder Drive |
|---|---|
| Foto barang | 1. Foto Produk |
| Invoice brand / merch | 2. Invoice Brand & Merch |
| Bukti transfer ke brand | 3. Bukti Transaksi / Pembayaran ke Brand |
| Bukti uang masuk/keluar (kas) | 3. Bukti Transaksi / Kas Masuk Keluar |
| Surat jalan kedatangan barang (kolom baru di form PO/Barang Datang) | 4. Surat Jalan Kedatangan Barang |
| Bukti ongkir (nota/resi) | 5. Ongkir |
| Bukti transfer ongkir | 6. Bayar Ongkir |

**Wajib:** tempel ulang `apps-script/Code.gs` ke Apps Script, lalu Deploy > Manage deployments > Edit > Version: New version > Deploy (URL tetap sama), dan jalankan `siapkanFolder` sekali. Tanpa ini, unggahan ke Drive ditolak ("Kategori tidak dikenal"). Folder lama "2. Invoice Brand & Ongkir" tidak dihapus; file lama tetap di sana. Tidak ada perubahan database.

### C25. Simpan kedatangan tanpa data ganda, hapus mengembalikan stok (v3.27)

- **Jalankan ulang `supabase/schema.sql`.**
- Tombol Simpan terkunci selama proses ("Menyimpan... jangan ditutup") dan setiap kedatangan baru memakai nomor unik sejak form dibuka, sehingga tekan dua kali tidak membuat data ganda.
- Unggahan file (invoice, surat jalan, bukti bayar, bukti ongkir) kini berjalan bersamaan, jadi lebih cepat.
- Bila ada langkah yang gagal setelah data tersimpan, aplikasi membuka data yang sudah tersimpan (bukan membuat baru).
- **Hapus kedatangan** kini otomatis mengembalikan stok yang tadinya masuk, serta menghapus ongkir dan pembayarannya. Saat `schema.sql` dijalankan, stok sisa dari kedatangan yang dulu sudah terhapus ikut dibersihkan.

### C26. Pembelian barang dagang di Riwayat transaksi + log ringkas (v3.28)

- **Jalankan ulang `supabase/schema.sql`.**
- **Kas & Bank → Transaksi → Riwayat transaksi** kini juga menampilkan pembayaran ke brand (DP / cicilan / pelunasan) dengan akun *Pembelian Barang Dagang*, kelompok Operasional, ikut dihitung di kartu Keluar operasional. Barisnya hanya-baca; tombol **Buka PO** membuka PO untuk mengubah atau menghapusnya (agar tidak ada dua sumber data).
- **Log aktivitas ringkas:** satu input barang datang = satu catatan (lengkap dengan nama pengguna/PIC, brand, no. invoice, total). Tidak ada lagi catatan per barang, per ukuran, atau "stok masuk" otomatis. Barang baru dengan nama + brand sama (beda ukuran) yang dibuat bersamaan dicatat sekali. Pembayaran brand dan ongkir tetap tercatat karena menyangkut uang. Saat schema dijalankan, log lama yang berulang dirapikan.
- Catatan: perubahan baris barang saja pada kedatangan yang sudah ada tidak membuat catatan baru; perubahan nilai, brand, tanggal, atau pembayaran tetap tercatat.

### C27. Saldo berjalan + Modal Awal ikut saldo (v3.29)

- **Penyebab saldo tidak bertambah:** transaksi bertanggal *sebelum* "Tanggal mulai pembukuan" (Pengaturan) tidak dihitung di saldo. Kini, saat Owner membuka halaman keuangan, tanggal mulai pembukuan otomatis dimajukan ke tanggal transaksi/transfer manual paling awal (muncul pemberitahuan), sehingga Modal Awal langsung masuk saldo. Saldo awal rekening dan persediaan awal tidak berubah.
- **Kas & Bank:** kartu besar **Saldo berjalan** (total semua kas & bank saat ini) dengan rincian saldo tiap rekening di bawahnya. Di bawahnya kartu **Pemasukan & pengeluaran** dengan pilihan bulan, berisi pemasukan, pengeluaran, selisih, serta rincian operasional / non-operasional.
- Tidak ada perubahan database.

### C28. Ubah aset + penjaga residu (v3.30)

Penyusutan per bulan = (harga − residu) ÷ umur. Bila residu diisi sama dengan harga, hasilnya 0. Kini aset punya tombol **Ubah** (nama, residu, umur, catatan), aset dengan residu ≥ harga diberi peringatan di daftar, dan form baru menolak residu ≥ harga. Tidak ada perubahan database.
