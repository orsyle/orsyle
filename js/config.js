// Isi dengan data dari Supabase: Project Settings > API
// - Project URL  (bentuk: https://xxxxxxxx.supabase.co , tanpa tambahan apa pun)
// - anon public key  (AMAN dipakai di sini, keamanan dijaga oleh aturan RLS di database)
// JANGAN PERNAH menaruh "service_role" key di file ini.
const CONFIG = {
  SUPABASE_URL: "https://XXXXXXXXXXXX.supabase.co",
  SUPABASE_ANON_KEY: "ISI_DENGAN_ANON_PUBLIC_KEY",
  BUSINESS_NAME: "Orsyle",
  // Karyawan login memakai username saja. Di belakang layar, username diubah
  // menjadi email internal: username@EMAIL_DOMAIN. Tidak ada email yang dikirim.
  // Jangan diubah setelah akun karyawan dibuat.
  EMAIL_DOMAIN: "orsyle.local",
  // Opsional: alamat Web App Google Apps Script (lihat README bagian Google Drive).
  // Jika diisi, foto bukti disimpan di Google Drive Anda. Jika kosong, disimpan di Supabase Storage.
  DRIVE_SCRIPT_URL: "",
  // Ubah menjadi true setelah Edge Function "shopify" terpasang (lihat README bagian Shopify).
  SHOPIFY_ENABLED: false
};
