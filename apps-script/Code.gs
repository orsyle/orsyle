/**
 * ORSYLE SYSTEM - Penyimpanan foto ke Google Drive
 * Dipasang sebagai "Web app" di Google Apps Script milik akun Google Owner.
 *
 * Isi 2 baris ini dengan data Supabase Anda (anon key AMAN, bukan service_role):
 */
var SUPABASE_URL = "https://XXXXXXXXXXXX.supabase.co";
var SUPABASE_ANON_KEY = "ISI_DENGAN_ANON_PUBLIC_KEY";
var ROOT_FOLDER_NAME = "Orsyle System";

var CATEGORIES = {
  foto_barang: "1. Foto Produk",
  invoice_brand: "2. Invoice Brand & Merch",
  bukti_bayar: "3. Bukti Transaksi/Pembayaran ke Brand",
  bukti_transaksi: "3. Bukti Transaksi/Kas Masuk Keluar",
  surat_jalan_datang: "4. Surat Jalan Kedatangan Barang",
  ongkir: "5. Ongkir",
  bayar_ongkir: "6. Bayar Ongkir",
  surat_jalan: "2. Invoice Brand & Merch"   // nama lama, tetap diterima
};

// JALANKAN SEKALI dari editor (pilih fungsi "siapkanFolder" lalu Run) agar semua folder langsung dibuat di Drive Anda
function siapkanFolder() {
  var bulan = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM");
  var dibuat = {};
  Object.keys(CATEGORIES).forEach(function (k) { if (!dibuat[CATEGORIES[k]]) { dibuat[CATEGORIES[k]] = 1; catFolder_(CATEGORIES[k], bulan); } });
  Logger.log("Folder siap di Drive: " + ROOT_FOLDER_NAME);
}
// "3. Bukti Transaksi/Kas Masuk Keluar" -> folder bersarang, lalu folder bulan
function catFolder_(path, month) {
  var f = root_();
  path.split("/").forEach(function (n) { f = folder_(f, n); });
  return folder_(f, month);
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var user = verify_(req.token);               // login Supabase wajib valid
    if (req.action === "upload") return out_(upload_(req, user));
    if (req.action === "view") return out_(view_(req, user));
    if (req.action === "delete") return out_(del_(req, user));
    throw new Error("Aksi tidak dikenal");
  } catch (err) {
    return out_({ ok: false, error: String(err.message || err) });
  }
}
function doGet() { return ContentService.createTextOutput("Orsyle Drive OK"); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Cek token ke Supabase: harus user aktif. Mengembalikan {id, role}
function verify_(token) {
  if (!token) throw new Error("Belum login");
  var h = { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token };
  var r = UrlFetchApp.fetch(SUPABASE_URL + "/auth/v1/user", { headers: h, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error("Sesi tidak valid, login ulang");
  var id = JSON.parse(r.getContentText()).id;
  var p = UrlFetchApp.fetch(SUPABASE_URL + "/rest/v1/profiles?select=role,active&id=eq." + id, { headers: h, muteHttpExceptions: true });
  var rows = JSON.parse(p.getContentText());
  if (!rows.length || !rows[0].active) throw new Error("Akun tidak aktif");
  return { id: id, role: rows[0].role, headers: h };
}

function folder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function root_() { return folder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME); }

function upload_(req, user) {
  var cat = CATEGORIES[req.category];
  if (!cat) throw new Error("Kategori tidak dikenal");
  if (!/^\d{4}-\d{2}$/.test(req.month || "")) throw new Error("Bulan tidak valid");
  if (!req.data || req.data.length > 14000000) throw new Error("File terlalu besar");
  var f = catFolder_(cat, req.month);
  var blob = Utilities.newBlob(Utilities.base64Decode(req.data), req.mime || "application/octet-stream", req.name || "file");
  var file = f.createFile(blob);
  return { ok: true, id: file.getId() };
}

// Boleh melihat hanya jika baris dokumennya terbaca oleh user itu (RLS Supabase)
function view_(req, user) {
  var r = UrlFetchApp.fetch(SUPABASE_URL + "/rest/v1/documents?select=id&drive_id=eq." + encodeURIComponent(req.id), { headers: user.headers, muteHttpExceptions: true });
  var rows = JSON.parse(r.getContentText());
  if (!rows.length) throw new Error("Tidak berhak melihat file ini");
  var file = DriveApp.getFileById(req.id);
  var blob = file.getBlob();
  return { ok: true, mime: blob.getContentType(), name: file.getName(), data: Utilities.base64Encode(blob.getBytes()) };
}

// Hanya Owner; dipanggil setelah baris dokumen dihapus dan tidak ada dokumen lain yang memakai file yang sama
function del_(req, user) {
  if (user.role !== "owner") throw new Error("Hanya Owner");
  var r = UrlFetchApp.fetch(SUPABASE_URL + "/rest/v1/documents?select=id&drive_id=eq." + encodeURIComponent(req.id), { headers: user.headers, muteHttpExceptions: true });
  if (JSON.parse(r.getContentText()).length) throw new Error("File masih dipakai dokumen lain");
  DriveApp.getFileById(req.id).setTrashed(true);
  return { ok: true };
}
