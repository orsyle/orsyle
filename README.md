# Orsyle System v3.1 (POS + Stok + Keuangan + Report Daily + Cashflow)

Web untuk toko fashion Orsyle: kasir (POS), stok, stock opname, barang datang, absensi, checklist shift, dan laporan keuangan yang terisi otomatis. Hanya butuh GitHub Pages + Supabase (gratis), tanpa build.

## A. Pasang (memakai Supabase & repo GitHub yang sudah ada)

1. **Supabase → SQL Editor → New query**
   - Jalankan isi `supabase/reset.sql` (PERINGATAN: menghapus semua data & akun lama).
   - Lalu jalankan isi `supabase/schema.sql`. Harus muncul "Success".
2. **Supabase → Authentication → Providers → Email**: Allow signups = ON, **Confirm email = OFF**.
3. **Supabase → Project Settings → API**: salin Project URL dan anon public key ke `js/config.js` (jangan pernah service_role).
4. **GitHub → repo situs** (lihat bagian F untuk alamat `orsyle.github.io`): hapus file lama, upload semua isi folder ini (index.html, css, img, js, supabase, test, README). Commit.
5. Buka alamat situs Anda (tunggu 1-2 menit; refresh keras Cmd+Shift+R).
6. Klik **"Buat akun Owner"** → akun pertama otomatis menjadi Owner (email asli + password).

## B. Langkah awal Owner

1. **Pengaturan**: tanggal mulai pembukuan, saldo awal, rekening (Kas & Bank), tab **Kasir & Pembayaran** (nama toko, footer struk, akun COA penjualan, metode bayar: Tunai/QRIS/Debit/Transfer dan rekening tujuannya), tab **COA** (tambah/ubah/hapus akun).
2. **Karyawan** → tambah akun (username + PIN 6 angka). Karyawan login: ketik username → Lanjut → PIN. Tombol Hapus tersedia (berguna untuk akun uji coba).
3. **Barang & Stok**: tambah barang (beberapa ukuran dipisah koma, harga modal, stok awal) atau **Impor CSV** (kolom: nama; brand; warna; ukuran; harga jual; harga modal; stok). Tanpa scan barcode: semua dicari lewat nama/brand/warna/ukuran.
4. **Checklist Shift**: atur tugas Pagi/Siang (tambah, ubah, urutkan).

## C. Pemakaian harian

- **Kasir (POS)**: cari barang → ketuk masuk keranjang → Bayar (bisa campur tunai + QRIS, diskon Rp/%, kembalian otomatis) → cetak struk. Setiap penjualan otomatis masuk stok dan, per hari, ke Kas/Bank dan Laporan.
- **Riwayat Penjualan**: lihat/cetak ulang; Owner dapat membatalkan (stok kembali, dicatat sebagai Retur).
- **Barang Datang**: jenis **New** (hijau), **Restock** (biru), **Replacement** (kuning). Isi rincian, lalu **Masukkan ke stok**.
- **Stock Opname**: Mulai opname → cari dan isi jumlah fisik → selisih fisik vs sistem tampil per barang → Owner **Finalisasi** (stok disesuaikan).
- **Report Daily** (menu Toko): closing kasir per Shift 1 / Shift 2 sesuai file Excel Anda: PIC, Penjualan, Qris, Debit, Pengeluaran → Total Cash; Uang Lebih/Kurang → Cash Seharusnya; Cash Saat Ini → Selisih. Tombol **Isi dari POS** mengisi penjualan/Qris/Debit otomatis (sebelum jam mulai Shift 2 = Shift 1). Ada **Cetak / PDF**, tab **Rekap Bulan**, dan tab **Dashboard** (Owner): perbandingan per bulan dan penjualan per PIC. Laporan ini hanya untuk closing, tidak menambah pendapatan lagi ke laporan keuangan.
- **Cashflow** (Owner): tab Ringkasan (saldo akhir tiap rekening per bulan, total masuk/keluar, arus bersih, chart perbandingan per bulan), tab Per Kategori (net per kategori per bulan), dan tab Buku Rekening (per rekening & bulan, saldo berjalan, catat cepat). Transfer antar rekening tidak dihitung masuk/keluar. Buat rekening Cash, Bank Kecil, Bank Besar di Pengaturan → Rekening agar sama dengan file Excel Anda.
- **Barang & Stok**: tombol **Hapus** (Owner) menghapus barang beserta kartu stoknya; riwayat penjualan tetap ada. Untuk sekadar menyembunyikan dari kasir, matikan "Barang aktif" lewat Ubah.
- **Kas & Bank**: pemasukan/pengeluaran **Operasional** atau **Non-Operasional**, bukti boleh diunggah. Baris POS otomatis dan tidak bisa diubah manual.
- **Laporan**: Laba Rugi (operasional dipisah non-operasional), Neraca, Arus Kas, Penyusutan. Persediaan akhir: tombol **"Isi dari stok sistem"**.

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
