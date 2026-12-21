/* =====================================================================
   SHOPIFY: stok toko & website satu sumber (Owner mengatur, semua karyawan ikut mengirim)
   Semua panggilan ke Shopify dilakukan Edge Function "shopify" (rahasia API tidak ada di browser).
   ===================================================================== */
async function shopifyCall(payload) {
  const { data } = await sb.auth.getSession();
  const token = data.session && data.session.access_token;
  const res = await fetch(CONFIG.SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/shopify", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: CONFIG.SUPABASE_ANON_KEY }, body: JSON.stringify(payload),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error || "Fungsi Shopify belum aktif (HTTP " + res.status + ")");
  return j;
}
// Kirim stok terbaru ke Shopify. Dipanggil diam-diam setelah penjualan dan berkala; gagal tidak mengganggu kasir.
let _shopBusy = false;
async function shopifyPush() {
  if (!CONFIG.SHOPIFY_ENABLED || _shopBusy || !me) return;
  _shopBusy = true;
  try { await shopifyCall({ action: "push" }); } catch (e) { console.warn("Shopify push:", e.message); } finally { _shopBusy = false; }
}

PAGES.shopify = async function () {
  const st = unwrap(await sb.from("shopify_settings").select("*").eq("id", 1).single());
  let info = null;
  if (CONFIG.SHOPIFY_ENABLED) { try { info = await shopifyCall({ action: "status" }); } catch (e) { info = { error: e.message }; } }
  const [total, mapped] = await Promise.all([
    sb.from("items").select("id", { count: "exact", head: true }).eq("active", true),
    sb.from("items").select("id", { count: "exact", head: true }).eq("active", true).not("shopify_inventory_item_id", "is", null),
  ]);
  const accs = unwrap(await sb.from("cash_accounts").select("id, name").eq("active", true).order("sort"));
  const when = (t) => (t ? new Date(t).toLocaleString("id-ID") : "-");
  const pill = st.enabled ? '<span class="badge dark">Aktif</span>' : '<span class="badge line">Nonaktif</span>';
  const warn = !CONFIG.SHOPIFY_ENABLED ? `<div class="note">Fitur ini belum dinyalakan di aplikasi. Setelah Edge Function terpasang (lihat README bagian Shopify), ubah <b>SHOPIFY_ENABLED: true</b> di <code>js/config.js</code>.</div>` : "";
  $("#main").innerHTML = `${warn}
    <div class="grid g4 mb">
      ${stat("Status", pill, st.shop_domain ? esc(st.shop_domain) : "Belum terhubung", "store")}
      ${stat("Barang terhubung", `${nf(mapped.count || 0)} / ${nf(total.count || 0)}`, "Barang aktif yang sudah cocok dengan produk Shopify", "box")}
      ${stat("Antrean kirim", info && info.pending != null ? nf(info.pending) : "-", "Menunggu dikirim ke Shopify", "swap")}
      ${stat("Terakhir kirim stok", `<span style="font-size:1rem">${when(st.last_push_at)}</span>`, "Pesanan terakhir diterima: " + when(st.last_event_at), "clock")}
    </div>
    ${st.last_error ? `<div class="note" style="border-color:#111"><b>Kendala terakhir (${when(st.last_error_at)}):</b> ${esc(st.last_error)}</div>` : ""}
    ${info && info.orders_with_unmapped && info.orders_with_unmapped.length ? `<div class="note"><b>Pesanan dengan produk yang belum terhubung</b> (stok produk itu tidak berkurang di sini): ${info.orders_with_unmapped.map(esc).join(", ")}. Jalankan "Cocokkan produk" setelah menyamakan SKU.</div>` : ""}
    ${card("Langkah penyambungan", "Lakukan berurutan. Detailnya ada di README", `
      <ol class="steps">
        <li><b>Tes koneksi</b> dan pilih lokasi stok toko.</li>
        <li><b>Cocokkan produk</b>: barang di sini dicocokkan ke varian Shopify lewat SKU (kode barang) atau nama + warna + ukuran.</li>
        <li><b>Daftarkan webhook</b> agar pesanan website otomatis mengurangi stok di sini.</li>
        <li><b>Aktifkan</b> sinkronisasi, lalu <b>Kirim semua stok</b> sekali.</li>
      </ol>
      <div class="row">
        <button class="btn" id="sh-test">1. Tes koneksi</button>
        <button class="btn" id="sh-map">2. Cocokkan produk</button>
        <button class="btn" id="sh-hook">3. Daftarkan webhook</button>
        <button class="btn dark" id="sh-on">4. ${st.enabled ? "Perbarui / matikan" : "Aktifkan"}</button>
        <button class="btn" id="sh-all">Kirim semua stok</button>
        <button class="btn" id="sh-now">Kirim antrean sekarang</button>
      </div>
      <div id="sh-out" class="muted small" style="margin-top:12px;white-space:pre-wrap"></div>`)}
    <div class="mt"></div>
    ${card("Penjualan online otomatis", "Setiap pesanan website langsung masuk Riwayat Penjualan (berlabel Online), mengurangi stok, dan tercatat di Kas & Bank. Tidak perlu input lagi", `
      <div class="row"><label style="margin:0;min-width:240px">Uang penjualan website masuk ke rekening <select id="sh-acc"><option value="">Pilih rekening</option>${accs.map((a) => `<option value="${a.id}" ${a.id === st.account_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
      <button class="btn dark" id="sh-accsave">Simpan</button></div>
      <p class="muted small" style="margin-top:10px">Pesanan dibatalkan atau di-refund otomatis dikoreksi (stok kembali, uang dicatat sebagai retur). Pesanan yang masuk sebelum rekening dipilih ikut dibukukan saat Anda menyimpan.</p>`)}
    <div class="mt"></div>
    ${card("Aturan penting", "", `<ul class="plain">
      <li>Stok <b>sistem ini adalah patokan</b>. Jangan mengubah stok langsung di Shopify: angkanya akan ditimpa lagi oleh angka dari sini.</li>
      <li>Penjualan di website dan di kasir sama-sama mengurangi stok di sini hanya satu kali (pesanan yang sama yang terkirim dua kali diabaikan).</li>
      <li>Pesanan dibatalkan atau di-refund dengan opsi kembalikan stok akan menambah stok kembali, tanpa melebihi jumlah yang pernah dipesan.</li>
      <li>Stok dan penjualan website sudah otomatis; yang tidak terkirim otomatis hanyalah pesanan untuk produk yang belum dicocokkan (muncul di peringatan di atas).</li>
      <li>Memakai satu lokasi stok. Bila pesanan diedit setelah dibuat (tambah / ubah barang), sesuaikan stok lewat Stock Opname.</li>
    </ul>`)}`;

  $("#sh-accsave").addEventListener("click", () => safe(async () => {
    const v = $("#sh-acc").value;
    if (!v) throw new Error("Pilih rekening dulu");
    const n = unwrap(await sb.rpc("shopify_set_account", { p_account: v }));
    toast(n ? `Disimpan, ${n} penjualan online lama ikut dibukukan` : "Rekening disimpan"); go("shopify");
  }));
  const out = (t) => ($("#sh-out").textContent = t);
  const run = (id, fn) => $(id).addEventListener("click", () => safe(async () => { out("Memproses..."); try { await fn(); } catch (e) { out("Gagal: " + e.message); throw e; } }));
  let loc = st.location_id;
  run("#sh-test", async () => {
    const r = await shopifyCall({ action: "test" });
    out(`Terhubung ke toko: ${r.shop} (${r.domain})\nLokasi stok:\n` + r.locations.map((l) => `- ${l.name} (kode ${l.id})`).join("\n"));
    if (r.locations.length === 1) { loc = r.locations[0].id; out($("#sh-out").textContent + `\n\nLokasi otomatis dipilih: ${r.locations[0].name}`); }
    else if (r.locations.length > 1) { const v = prompt("Ketik kode lokasi stok toko:\n" + r.locations.map((l) => `${l.id} = ${l.name}`).join("\n"), r.locations[0].id); if (v) loc = v.trim(); }
    state._shLoc = loc;
  });
  run("#sh-map", async () => {
    const r = await shopifyCall({ action: "map" });
    out(`Varian di Shopify: ${r.variants}\nBerhasil dicocokkan: ${r.matched}\nBarang di sini tanpa pasangan: ${r.items_without_variant}\nVarian Shopify tanpa pasangan: ${r.unmatched_variants_total}` + (r.unmatched_variants.length ? "\n- " + r.unmatched_variants.join("\n- ") : ""));
  });
  run("#sh-hook", async () => {
    const r = await shopifyCall({ action: "register_webhooks" });
    out(`Webhook dibuat: ${r.created.join(", ") || "-"}\nSudah ada: ${r.already.join(", ") || "-"}`);
  });
  run("#sh-on", async () => {
    const use = state._shLoc || loc;
    if (st.enabled) { if (!confirm("Matikan sinkronisasi Shopify?")) { out(""); return; } await shopifyCall({ action: "enable", enabled: false }); }
    else { if (!use) throw new Error("Klik 'Tes koneksi' dulu untuk memilih lokasi stok"); await shopifyCall({ action: "enable", enabled: true, location_id: use }); }
    toast("Tersimpan"); go("shopify");
  });
  run("#sh-all", async () => { const r = await shopifyCall({ action: "pushall" }); out(r.skipped ? "Sinkronisasi belum aktif." : `Terkirim: ${r.sent}, gagal: ${r.failed}` + (r.error ? "\n" + r.error : "")); });
  run("#sh-now", async () => { const r = await shopifyCall({ action: "push" }); out(r.skipped ? "Sinkronisasi belum aktif." : `Terkirim: ${r.sent}, gagal: ${r.failed}` + (r.error ? "\n" + r.error : "")); });
};
