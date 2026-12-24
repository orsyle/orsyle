// Isi dengan data dari Supabase: Project Settings > API
// - Project URL  (bentuk: https://xxxxxxxx.supabase.co , tanpa tambahan apa pun)
// - anon public key  (AMAN dipakai di sini, keamanan dijaga oleh aturan RLS di database)
// JANGAN PERNAH menaruh "service_role" key di file ini.
const CONFIG = {
  SUPABASE_URL: "https://kbuqltwsvqbddxuiiddz.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtidXFsdHdzdnFiZGR4dWlpZGR6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1ODIwOTIsImV4cCI6MjExMzE1ODA5Mn0.bmzt_W8M6RHcuHsIZ4D2Vr2RiSETZhYF4QSZRZOm-SA",
  BUSINESS_NAME: "Orsyle",
  // Karyawan login memakai username saja. Di belakang layar, username diubah
  // menjadi email internal: username@EMAIL_DOMAIN. Tidak ada email yang dikirim.
  // Jangan diubah setelah akun karyawan dibuat.
  EMAIL_DOMAIN: "orsyle.local",
  // Opsional: alamat Web App Google Apps Script (lihat README bagian Google Drive).
  // Jika diisi, foto bukti disimpan di Google Drive Anda. Jika kosong, disimpan di Supabase Storage.
  DRIVE_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbxlyzFIzzOUsv4Rc9ULkrCbSvolAk8SJ_VBH7OsLYk7aUduLuNT3aGCSckce2rmjarosw/exec",
  // Ubah menjadi true setelah Edge Function "shopify" terpasang (lihat README bagian Shopify).
  SHOPIFY_ENABLED: false
};
