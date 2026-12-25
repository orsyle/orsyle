/* =====================================================================
   BARANG & STOK, dan STOCK OPNAME
   ===================================================================== */

// Ambil semua baris (Supabase membatasi 1000 baris per permintaan)
async function fetchAll(make) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = unwrap(await make().range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

const MOVE_LABEL = {
  opening: "Stok awal", receipt: "Barang datang", sale: "Penjualan", void: "Batal jual", adjust: "Koreksi", opname: "Stock opname",
};
const numIn = (s) => {
  const t = String(s ?? "").trim();
  if (t === "") return null;
  const v = parseFloat(t.replace(/[^0-9,.-]/g, "").replace(/\./g, "").replace(",", "."));
  return isNaN(v) ? null : v;
};

/* ---------- CSV ---------- */
function parseCsv(text) {
  const first = text.split(/\r?\n/)[0] || "";
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : (first.includes("\t") ? "\t" : ",");
  const rows = []; let row = [], cur = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQ = false;
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}
const csvCell = (v) => { const s = String(v ?? ""); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function downloadText(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
const IMPORT_MAP = {
  name: ["nama", "name", "produk", "nama barang", "nama produk", "item"],
  brand: ["brand", "merek", "merk"],
  category: ["kategori", "category", "jenis"],
  color: ["warna", "color", "colour"],
  size: ["ukuran", "size"],
  barcode: ["barcode", "sku", "kode", "kode barang"],
  sell_price: ["harga jual", "harga_jual", "harga", "price", "sell_price", "sell price"],
  cost: ["harga modal", "harga_modal", "modal", "hpp", "cost"],
  stock: ["stok", "stock", "qty", "jumlah"],
  min_stock: ["min stok", "min_stok", "min_stock", "stok minimum", "minimum"],
};

/* =====================================================================
   BARANG & STOK
   ===================================================================== */
PAGES.produk = async function () {
  const F = (state.prodF = state.prodF || { q: "", filter: "all", limit: 50 });
  const owner = isOwner();

  const head = (c) => sb.from("items").select("id", { count: "exact", head: true }).match(c);
  const [totalR, lowR, outR, zeroR] = await Promise.all([
    head({ active: true }), head({ active: true, is_low: true }),
    sb.from("items").select("id", { count: "exact", head: true }).eq("active", true).lte("qty_on_hand", 0),
    sb.from("items").select("id", { count: "exact", head: true }).eq("active", true).eq("sell_price", 0),
  ]);
  let stockVal = null;
  if (owner) { const r = await sb.rpc("stock_value_at", { p_date: today() }); stockVal = r.error ? null : r.data; }

  $("#main").innerHTML = `
    <div class="grid g4 mb">
      ${stat("Jumlah varian aktif", (totalR.count ?? 0).toLocaleString("id-ID"), "Nama + warna + ukuran", "box")}
      ${stat("Stok menipis", (lowR.count ?? 0).toLocaleString("id-ID"), "Di bawah batas minimum", "alert")}
      ${stat("Stok habis / minus", (outR.count ?? 0).toLocaleString("id-ID"), "Qty sistem 0 atau kurang", "alert")}
      ${owner ? stat("Nilai persediaan", stockVal == null ? "-" : rp(stockVal), "Qty sistem x harga modal", "wallet") : stat("Harga belum diisi", (zeroR.count ?? 0).toLocaleString("id-ID"), "Hubungi Owner untuk mengisi", "alert")}
    </div>
    <div class="card">
      <div class="card-h"><div><h3>Daftar barang</h3><span class="sub">Stok berubah otomatis dari barang datang, penjualan, dan opname</span></div>
        ${owner ? '<div class="row"><button class="btn small" id="btn-import" type="button">Impor CSV</button><button class="btn dark small" id="btn-add" type="button">+ Tambah barang</button></div>' : isSup() ? '<div class="row"><button class="btn dark small" id="btn-add" type="button">+ Tambah barang</button></div>' : '<div class="row"><button class="btn dark small" id="btn-ask-new" type="button">+ Ajukan barang baru</button></div>'}</div>
      <div class="card-b">
        <div class="row mb">
          <input id="p-q" type="search" placeholder="Cari nama, brand, warna, ukuran" value="${esc(F.q)}" style="flex:1;min-width:200px;margin:0">
          <select id="p-f" style="width:auto;margin:0">
            ${[["all", "Semua aktif"], ["low", "Stok menipis"], ["out", "Stok habis / minus"], ["noprice", "Harga kosong"], ["inactive", "Nonaktif"]].map(([k, l]) => `<option value="${k}" ${F.filter === k ? "selected" : ""}>${l}</option>`).join("")}
          </select>
        </div>
        <div id="p-list"><p class="muted">Memuat...</p></div>
      </div>
    </div>`;

  async function loadList() {
    let qb = sb.from("items").select("*");
    F.q.trim().toLowerCase().split(/\s+/).filter(Boolean).forEach((w) => (qb = qb.ilike("search", `%${w.replace(/[%_]/g, "")}%`)));
    if (F.filter === "inactive") qb = qb.eq("active", false);
    else qb = qb.eq("active", true);
    if (F.filter === "low") qb = qb.eq("is_low", true);
    if (F.filter === "out") qb = qb.lte("qty_on_hand", 0);
    if (F.filter === "noprice") qb = qb.eq("sell_price", 0);
    const rows = unwrap(await qb.order("name").order("color").order("size").limit(F.limit + 1));
    const more = rows.length > F.limit;
    const shown = rows.slice(0, F.limit);
    let costs = {};
    if (owner && shown.length) {
      const ids = shown.map((r) => r.id);
      const c = unwrap(await sb.from("item_costs").select("item_id, cost").in("item_id", ids));
      c.forEach((x) => (costs[x.item_id] = x.cost));
    }
    const cols = [{ h: "Barang", cls: "wrap" }, { h: "Harga jual", cls: "right" }, ...(owner ? [{ h: "Modal", cls: "right" }] : []), { h: "Stok", cls: "right" }, { h: "" }];
    $("#p-list").innerHTML =
      tbl(cols, shown.map((it) => [
        `<b>${esc(it.name)}</b><div class="small muted">${esc(itemMeta(it))}${it.category ? " · " + esc(it.category) : ""}</div>`,
        { h: Number(it.sell_price) > 0 ? rp(it.sell_price) : '<span class="badge dash">Kosong</span>', c: "right" },
        ...(owner ? [{ h: costs[it.id] != null ? rp(costs[it.id]) : "-", c: "right" }] : []),
        { h: `<span class="${it.qty_on_hand <= 0 ? "neg" : ""}">${it.qty_on_hand}</span>${it.is_low ? ' <span class="badge line">menipis</span>' : ""}`, c: "right" },
        `<div class="row"><button class="btn small" data-card="${it.id}" type="button">Kartu stok</button>${owner ? `<button class="btn small" data-edit="${it.id}" type="button">Ubah</button>` : isSup() ? `<button class="btn small" data-edit="${it.id}" type="button">Ubah</button>` : `<button class="btn small" data-askstock="${it.id}" type="button">Ajukan stok</button><button class="btn small" data-askprice="${it.id}" type="button">Ajukan harga</button>`}</div>`,
      ]), { empty: "Tidak ada barang yang cocok." }) +
      (more ? '<div class="row mt"><button class="btn" id="p-more" type="button">Tampilkan lebih banyak</button></div>' : "");
    $("#p-more")?.addEventListener("click", () => { F.limit += 50; safe(loadList); });
    $$("[data-card]", $("#p-list")).forEach((b) => b.addEventListener("click", () => safe(() => stockCard(shown.find((r) => r.id === b.dataset.card)))));
    $$("[data-edit]", $("#p-list")).forEach((b) => b.addEventListener("click", () => safe(() => itemForm(shown.find((r) => r.id === b.dataset.edit), costs[b.dataset.edit]))));
    $$("[data-askstock]", $("#p-list")).forEach((b) => b.addEventListener("click", () => askStock(shown.find((r) => r.id === b.dataset.askstock))));
    $$("[data-askprice]", $("#p-list")).forEach((b) => b.addEventListener("click", () => askPrice(shown.find((r) => r.id === b.dataset.askprice))));
    $$("[data-delitem]", $("#p-list")).forEach((b) => b.addEventListener("click", () => safe(() => deleteItem(shown.find((r) => r.id === b.dataset.delitem)))));
  }

  let timer;
  $("#p-q").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => { F.q = e.target.value; F.limit = 50; safe(loadList); }, 250); });
  $("#p-f").addEventListener("change", (e) => { F.filter = e.target.value; F.limit = 50; safe(loadList); });
  $("#btn-add")?.addEventListener("click", () => itemForm(null));
  $("#btn-ask-new")?.addEventListener("click", askNewItem);
  $("#btn-import")?.addEventListener("click", importDialog);
  await loadList();
};

/* ---------- Kartu stok ---------- */
async function stockCard(it) {
  const mv = unwrap(await sb.from("stock_movements").select("*").eq("item_id", it.id).order("created_at", { ascending: false }).limit(100));
  const cur = unwrap(await sb.from("items").select("qty_on_hand").eq("id", it.id).single()).qty_on_hand;
  openModal(`Kartu stok: ${it.name}`, `
    <p class="muted small">${esc(itemMeta(it))}</p>
    <div class="pay-sum mb"><span>Stok sistem saat ini</span><b>${cur}</b></div>
    <div style="max-height:46vh;overflow:auto">${tbl(
      [{ h: "Tanggal" }, { h: "Jenis" }, { h: "Qty", cls: "right" }, { h: "Catatan", cls: "wrap" }],
      mv.map((m) => [fmtDate(m.move_date), esc(MOVE_LABEL[m.kind] || m.kind), { h: `<b>${m.qty > 0 ? "+" : ""}${m.qty}</b>`, c: "right" }, esc(m.note || "")]),
      { empty: "Belum ada pergerakan stok." })}</div>
    ${isMgr() ? `<hr class="sep"><h4>Koreksi manual</h4>
      <div class="fgrid"><label>Tambah / kurang (mis. -2 atau 5) <input name="adj" type="text" inputmode="numeric" placeholder="0"></label>
      <label>Alasan <input name="note" placeholder="Isi alasan penyesuaian"></label></div>` : ""}`,
    async (f) => {
      if (!isMgr()) return;
      const n = parseInt(String(f.get("adj") || "").replace(/[^0-9-]/g, ""), 10);
      if (!n) return;
      unwrap(await sb.from("stock_movements").insert({ item_id: it.id, qty: n, kind: "adjust", note: f.get("note") || "Koreksi manual" }));
      toast("Stok dikoreksi");
      go("produk");
    }, isMgr() ? "Simpan koreksi" : "Tutup");
}

/* ---------- Tambah / ubah barang ---------- */
async function deleteItem(it) {
  const sold = await sb.from("sale_items").select("id", { count: "exact", head: true }).eq("item_id", it.id);
  const lines = [`Hapus barang "${it.name}${it.size ? " " + it.size : ""}"?`];
  if (Number(it.qty_on_hand) !== 0) lines.push(`Stok sistem saat ini ${it.qty_on_hand} pcs akan ikut hilang.`);
  lines.push("Kartu stok barang ini ikut terhapus." + (sold.count ? ` Riwayat penjualan (${sold.count} baris) tetap ada.` : ""));
  lines.push("Tidak bisa dibatalkan. Jika hanya ingin menyembunyikan dari kasir, pakai Ubah lalu matikan \"Barang aktif\".");
  if (!confirm(lines.join("\n\n"))) return;
  unwrap(await sb.from("items").delete().eq("id", it.id));
  toast("Barang dihapus");
  go("produk");
}

/* ---------- Foto barang: dikompres otomatis (maks 720 px, JPEG, sekitar 40-100 KB) ---------- */
/* Foto dikecilkan otomatis: sisi terpanjang 640 px, format WebP (JPEG bila browser tidak mendukung), target <= 45 KB.
   Kualitas diturunkan pelan-pelan, bila masih besar ukuran gambar dikecilkan sedikit (minimal 440 px) agar tetap jelas. */
async function compressPhoto(file) {
  const bmp = await createImageBitmap(file);
  const LIMIT = 45 * 1024;
  let k = Math.min(1, 640 / Math.max(bmp.width, bmp.height)), q = 0.82, blob = null, type = "image/webp";
  for (let i = 0; i < 8; i++) {
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    blob = await new Promise((ok) => cv.toBlob(ok, type, q));
    if (blob && blob.type !== type && type === "image/webp") { type = "image/jpeg"; blob = await new Promise((ok) => cv.toBlob(ok, type, q)); } // Safari lama
    if (!blob || blob.size <= LIMIT) break;
    if (q > 0.62) q -= 0.08;
    else if (Math.max(cv.width, cv.height) > 440) k *= 0.88;
    else q = Math.max(0.5, q - 0.05);
  }
  if (!blob) throw new Error("Foto tidak bisa diproses. Coba foto lain");
  return blob;
}
/* salinan foto ke Google Drive dengan nama dari web (mis. "Kemeja Linen - Brand X - Hitam.webp"); gagal tidak menghambat */
function drivePhotoCopy(blob, label) {
  if (typeof useDrive !== "function" || !useDrive()) return;
  const f = namedFile(new File([blob], "foto", { type: blob.type }), label || "Foto barang " + today(), 1, 1);
  toBase64(f).then((data) => driveCall({ action: "upload", category: "foto_barang", month: today().slice(0, 7), name: f.name, mime: f.type, data })).catch((e) => console.warn("Salinan Drive gagal:", e.message));
}
async function uploadItemPhoto(file, label, opts = {}) {
  if (!/^image\//.test(file.type)) throw new Error("File foto harus berupa gambar");
  const blob = await compressPhoto(file);
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  const path = `p/${crypto.randomUUID()}.${ext}`;
  const up = await sb.storage.from("product-photos").upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
  if (up.error) throw new Error("Foto gagal diunggah: " + up.error.message);
  // salinan ke Google Drive bila diaktifkan (tidak menghambat; gagal = foto tetap aman di Supabase)
  if (!opts.defer) drivePhotoCopy(blob, label);
  return { path, kb: Math.round(blob.size / 1024), blob };
}
const photoUrl = (p) => (p ? sb.storage.from("product-photos").getPublicUrl(p).data.publicUrl : null);

/* ---------- Ukuran + stok awal per ukuran (dipakai tambah barang & ajukan barang baru) ---------- */
function sizeRowHtml(size = "", stock = "", ph = "Stok awal") {
  return `<div class="sz-row"><input name="sz_name" placeholder="Ukuran" value="${esc(size)}"><input name="sz_stock" type="text" inputmode="numeric" placeholder="${esc(ph)}" value="${esc(stock)}"><button type="button" class="btn small danger" data-szdel title="Hapus ukuran">Hapus</button></div>`;
}
function sizeBlockHtml(title = "Ukuran dan stok awal tiap ukuran", ph = "Stok awal") {
  return `<div class="full"><div class="small" style="font-weight:600;margin-bottom:6px">${title}</div><div id="sz-list" data-ph="${esc(ph)}">${sizeRowHtml("", "", ph)}</div><button type="button" class="btn small" id="sz-add">+ Tambah ukuran</button><p class="muted small">Stok boleh berbeda tiap ukuran. Kosongkan ukuran bila barang tanpa ukuran. Tips: ketik ukuran, tekan Enter, isi jumlah, tekan Enter untuk ukuran berikutnya.</p></div>`;
}
function bindSizeBlock() {
  const list = $("#sz-list");
  if (!list) return;
  $("#sz-add").addEventListener("click", () => { list.insertAdjacentHTML("beforeend", sizeRowHtml("", "", list.dataset.ph || "Stok awal")); const i = $$("input[name=sz_name]", list); i[i.length - 1].focus(); });
  // Enter: ukuran → jumlah → baris ukuran baru (tidak perlu klik tombol)
  list.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    const inp = e.target.closest("input");
    if (!inp) return;
    e.preventDefault();
    const row = inp.closest(".sz-row");
    if (inp.name === "sz_name") { row.querySelector("[name=sz_stock]").focus(); return; }
    if (!row.querySelector("[name=sz_name]").value.trim() && !inp.value.trim()) return;
    let nxt = row.nextElementSibling;
    if (!nxt) {
      list.insertAdjacentHTML("beforeend", sizeRowHtml("", "", list.dataset.ph || "Stok awal"));
      nxt = list.lastElementChild;
    }
    nxt.querySelector("[name=sz_name]").focus();
  });
  list.addEventListener("click", (e) => {
    const b = e.target.closest("[data-szdel]");
    if (!b) return;
    if ($$(".sz-row", list).length > 1) b.closest(".sz-row").remove(); else $$("input", list).forEach((i) => (i.value = ""));
  });
}
function readSizeList(f) {
  const names = f.getAll("sz_name"), stocks = f.getAll("sz_stock");
  const list = names.map((n, i) => ({ size: String(n).trim(), stock: Math.max(0, Math.round(numIn(stocks[i]) || 0)) })).filter((x) => x.size || x.stock);
  const seen = new Set();
  for (const x of list) { const k = x.size.toLowerCase(); if (seen.has(k)) throw new Error(`Ukuran "${x.size}" diisi dua kali`); seen.add(k); }
  return list.length ? list : [{ size: "", stock: 0 }];
}

async function itemForm(it, cost) {
  const isNew = !it;
  it = it || { name: "", brand: "", category: "", color: "", size: "", sell_price: "", min_stock: 0, active: true };
  const brands = [...new Set((await fetchAll(() => sb.from("items").select("brand").not("brand", "is", null).order("brand"))).map((r) => r.brand))];
  openModal(isNew ? "Tambah barang" : "Ubah barang", `
    <datalist id="dl-brand">${brands.map((b) => `<option value="${esc(b)}">`).join("")}</datalist>
    <div class="fgrid">
      <label class="full">Nama barang <input name="name" required value="${esc(it.name)}" placeholder="Isi nama barang"></label>
      <label class="full">Foto barang (otomatis dikompres, berlaku untuk semua size) ${it.photo_path ? `<img class="ph-prev" src="${photoUrl(it.photo_path)}" alt="">` : ""}<input type="file" name="photo" accept="image/*"></label>
      <label>Brand <input name="brand" list="dl-brand" value="${esc(it.brand || "")}"></label>
      <label>Kategori <input name="category" list="cat-list" value="${esc(it.category || "")}" placeholder="Pilih atau isi kategori">${catDatalist()}</label>
      <label>Warna <input name="color" value="${esc(it.color || "")}"></label>
      ${isNew
        ? ""
        : `<label>Ukuran <input name="size" value="${esc(it.size || "")}"></label>`}
      <label>Harga jual (Rp) <input name="sell_price" type="text" inputmode="numeric" value="${it.sell_price ? Math.round(it.sell_price) : ""}"></label>
      ${isOwner() ? `<label>Diskon dari harga jual (%) <input name="disc" type="text" inputmode="decimal" placeholder="Mis. 40" value="${cost != null && it.sell_price ? discOf(it.sell_price, cost) : ""}"></label>
      <label>Harga modal (Rp) <span class="muted small">otomatis dari diskon, boleh diubah</span> <input name="cost" type="text" inputmode="numeric" value="${cost != null ? Math.round(cost) : ""}"></label>` : ""}
      <label>Batas stok menipis <input name="min_stock" type="text" inputmode="numeric" value="${it.min_stock || 0}"></label>
      ${isNew ? sizeBlockHtml() : ""}
      ${isNew ? "" : `<label class="check full"><input type="checkbox" name="active" ${it.active ? "checked" : ""}> Barang aktif (tampil di kasir)</label>`}
    </div>
    ${isNew || !isOwner() ? "" : '<hr class="sep"><button type="button" class="btn danger" id="it-del">Hapus barang ini</button>'}
    `,
    async (f) => {
      const base = {
        name: f.get("name").trim(), brand: f.get("brand").trim() || null, category: f.get("category").trim() || null,
        color: f.get("color").trim() || null, sell_price: numIn(f.get("sell_price")) || 0, min_stock: numIn(f.get("min_stock")) || 0,
      };
      if (!base.name) throw new Error("Nama barang wajib diisi");
      const c = numIn(f.get("cost"));
      const dupMsg = (e) => (/duplicate|unique|uq_items|23505/i.test(e.message) ? "Varian yang sama (nama, brand, warna, ukuran) atau barcode tersebut sudah ada" : e.message);
      if (isNew) {
        const szList = readSizeList(f);
        const rowsIn = szList.map((x) => ({ ...base, size: x.size || null }));
        const r = await sb.from("items").insert(rowsIn).select("id");
        if (r.error) throw new Error(dupMsg(r.error));
        const ids = r.data.map((x) => x.id);
        const ph = f.get("photo");
        if (ph && ph.size) { const up = await uploadItemPhoto(ph, [base.name, base.brand, base.color].filter(Boolean).join(" - ")); unwrap(await sb.from("items").update({ photo_path: up.path }).in("id", ids)); }
        if (c != null) unwrap(await sb.from("item_costs").insert(ids.map((id) => ({ item_id: id, cost: c }))));
        const mv = ids.map((id, i) => ({ item_id: id, qty: szList[i].stock, kind: "opening", note: "Stok awal" })).filter((m) => m.qty > 0);
        if (mv.length) unwrap(await sb.from("stock_movements").insert(mv));
        toast(`${ids.length} varian ditambahkan`);
      } else {
        const r = await sb.from("items").update({ ...base, size: f.get("size").trim() || null, active: f.get("active") === "on" }).eq("id", it.id);
        if (r.error) throw new Error(dupMsg(r.error));
        if (c != null) unwrap(await sb.from("item_costs").upsert({ item_id: it.id, cost: c, updated_at: new Date().toISOString() }));
        const ph = f.get("photo");
        if (ph && ph.size) {
          const up = await uploadItemPhoto(ph, [base.name, base.brand, base.color].filter(Boolean).join(" - "));
          // semua size dari barang yang sama (nama + brand + warna) memakai foto yang sama
          let gq = sb.from("items").update({ photo_path: up.path }).eq("name", it.name);
          gq = it.brand ? gq.eq("brand", it.brand) : gq.is("brand", null);
          gq = it.color ? gq.eq("color", it.color) : gq.is("color", null);
          unwrap(await gq);
          unwrap(await sb.from("items").update({ photo_path: up.path }).eq("id", it.id));
        }
        toast("Barang disimpan");
      }
      go("produk");
    });
  bindSizeBlock();
  if (isOwner()) bindCostCalc($("#modal-form"), { price: "[name=sell_price]", cost: "[name=cost]", disc: "[name=disc]" });
  if (!isNew && isOwner()) $("#it-del").addEventListener("click", () => { closeModal(); safe(() => deleteItem(it)); });
}

/* ---------- Impor CSV ---------- */
function importDialog() {
  openModal("Impor barang dari CSV", `
    <p class="small muted">Satu baris = satu varian. Kolom yang dikenali: <b>nama, brand, kategori, warna, ukuran, barcode, harga jual, harga modal, stok, min stok</b>. Baris dengan barcode / varian yang sudah ada akan diperbarui. Kolom <b>stok</b> mengatur stok sistem menjadi angka tersebut.</p>
    <div class="row mb"><button type="button" class="btn small" id="imp-tpl">Unduh template</button></div>
    <label>File CSV <input type="file" id="imp-file" accept=".csv,text/csv,text/plain"></label>
    <div id="imp-prev" class="small muted">Belum ada file dipilih.</div>`, async () => {
    if (!state.imp || !state.imp.length) throw new Error("Pilih file CSV terlebih dahulu");
    let c = 0, u = 0;
    for (let i = 0; i < state.imp.length; i += 200) {
      const r = unwrap(await sb.rpc("import_items", { p_rows: state.imp.slice(i, i + 200) }));
      c += r.created; u += r.updated;
    }
    toast(`Impor selesai: ${c} baru, ${u} diperbarui`);
    state.imp = null;
    go("produk");
  }, "Impor sekarang");
  state.imp = null;
  $("#imp-tpl").addEventListener("click", () => downloadText("template-barang.csv",
    "nama,brand,kategori,warna,ukuran,barcode,harga jual,harga modal,stok,min stok\nKemeja Linen,Brand Alpha,Atasan,Putih,M,,150000,60000,10,2\nKemeja Linen,Brand Alpha,Atasan,Putih,L,,150000,60000,8,2\n"));
  $("#imp-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const rows = parseCsv(await file.text());
    if (rows.length < 2) { $("#imp-prev").textContent = "File kosong atau tidak ada baris data."; return; }
    const hdr = rows[0].map((h) => h.trim().toLowerCase());
    const idx = {};
    Object.entries(IMPORT_MAP).forEach(([k, names]) => { idx[k] = hdr.findIndex((h) => names.includes(h)); });
    if (idx.name < 0) { $("#imp-prev").innerHTML = '<span class="neg">Kolom "nama" tidak ditemukan di baris pertama.</span>'; return; }
    const get = (r, k) => (idx[k] >= 0 ? (r[idx[k]] ?? "").trim() : "");
    state.imp = rows.slice(1).map((r) => ({
      name: get(r, "name"), brand: get(r, "brand"), category: get(r, "category"), color: get(r, "color"), size: get(r, "size"),
      barcode: get(r, "barcode"), sell_price: numIn(get(r, "sell_price")), cost: numIn(get(r, "cost")),
      stock: numIn(get(r, "stock")) == null ? null : Math.round(numIn(get(r, "stock"))), min_stock: numIn(get(r, "min_stock")) == null ? null : Math.round(numIn(get(r, "min_stock"))),
    })).filter((r) => r.name);
    const missing = Object.keys(idx).filter((k) => idx[k] < 0).join(", ");
    $("#imp-prev").innerHTML = `<b>${state.imp.length}</b> baris siap diimpor. Contoh: ${esc(state.imp.slice(0, 3).map((r) => [r.name, r.color, r.size].filter(Boolean).join(" ")).join("; "))}.${missing ? `<br>Kolom tidak ada (dilewati): ${esc(missing)}` : ""}`;
  });
}

/* =====================================================================
   STOCK OPNAME
   ===================================================================== */
PAGES.opname = async function () {
  if (state.opnameId) return opnameDetail(state.opnameId);
  const rows = unwrap(await sb.from("stock_opnames").select("*").order("created_at", { ascending: false }).limit(100));
  const brands = [...new Set((await fetchAll(() => sb.from("items").select("brand").eq("active", true).not("brand", "is", null))).map((r) => r.brand))].sort();
  $("#main").innerHTML = `
    <div class="note">Stock opname = menghitung stok fisik lalu membandingkannya dengan stok sistem per barang. Hasil final menyesuaikan stok sistem otomatis, dan selisihnya terlihat di laporan. <b>Sebaiknya hitung saat toko tutup</b> atau tidak ada transaksi.</div>
    ${card("Mulai opname baru", "Boleh per brand atau kategori agar lebih cepat", `
      <form id="op-new" class="fgrid">
        <label>Nama sesi <input name="name" placeholder="Isi nama opname"></label>
        <label>Brand (opsional) <select name="brand"><option value="">Semua brand</option>${brands.map((b) => `<option>${esc(b)}</option>`).join("")}</select></label>
        <label>Kategori (opsional) <input name="category" list="cat-list" placeholder="Pilih atau isi kategori">${catDatalist()}</label>
        <div class="row end"><button class="btn dark" type="submit">Mulai opname</button></div>
      </form>`)}
    ${card("Riwayat opname", "", tbl(
      [{ h: "Nama", cls: "wrap" }, { h: "Tanggal" }, { h: "Dibuat oleh" }, { h: "Status" }, { h: "Selisih", cls: "right" }, { h: "" }],
      rows.map((o) => [
        `<b>${esc(o.name)}</b><div class="small muted">${esc([o.scope_brand, o.scope_category].filter(Boolean).join(" · ") || "Semua barang")}</div>`,
        fmtDate(o.opname_date), esc(o.created_by_name || "-"),
        o.status === "final" ? '<span class="badge dark">Final</span>' : '<span class="badge dash">Sedang dihitung</span>',
        { h: o.status === "final" ? `${o.total_variance_qty > 0 ? "+" : ""}${o.total_variance_qty} pcs${isOwner() ? `<div class="small muted">${rp(o.total_variance_value)}</div>` : ""}` : "-", c: "right" },
        `<button class="btn small" data-op="${o.id}" type="button">${o.status === "final" ? "Lihat" : "Lanjutkan"}</button>`,
      ]), { empty: "Belum ada sesi opname." }))}`;
  $$("[data-op]").forEach((b) => b.addEventListener("click", () => { state.opnameId = b.dataset.op; go("opname"); }));
  $("#op-new").addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(e.target);
      const id = unwrap(await sb.rpc("opname_start", { p_name: f.get("name"), p_brand: f.get("brand") || null, p_category: f.get("category") || null }));
      state.opnameId = id;
      go("opname");
    });
  });
};

async function opnameDetail(id) {
  const o = unwrap(await sb.from("stock_opnames").select("*").eq("id", id).single());
  const lines = await fetchAll(() => sb.from("stock_opname_lines").select("*, items(name, brand, color, size, barcode)").eq("opname_id", id).order("id"));
  const owner = isOwner(), final = o.status === "final";
  let costs = {};
  if (owner) (await fetchAll(() => sb.from("item_costs").select("item_id, cost"))).forEach((c) => (costs[c.item_id] = Number(c.cost)));
  const byBarcode = new Map(lines.map((l) => [l.items.barcode, l]));
  const F = (state.opF = state.opF || { q: "", seg: "all", scan: true });
  const diff = (l) => (l.counted_qty == null ? null : l.counted_qty - l.system_qty);

  const stats = () => {
    const counted = lines.filter((l) => l.counted_qty != null);
    const vq = counted.reduce((a, l) => a + diff(l), 0);
    const vv = counted.reduce((a, l) => a + diff(l) * (costs[l.item_id] || 0), 0);
    const bad = counted.filter((l) => diff(l) !== 0).length;
    return { counted: counted.length, vq, vv, bad };
  };

  $("#main").innerHTML = `
    <div class="row mb between">
      <div><button class="btn small" id="op-back" type="button">&larr; Semua sesi</button></div>
      <div class="row">
        <button class="btn small" id="op-csv" type="button">Unduh CSV</button>
        ${owner && !final ? '<button class="btn danger small" id="op-del" type="button">Hapus sesi</button>' : ""}${isMgr() && !final ? '<button class="btn dark small" id="op-fin" type="button">Finalisasi</button>' : ""}
      </div>
    </div>
    <h2 style="margin:0 0 2px">${esc(o.name)} ${final ? '<span class="badge dark">Final</span>' : '<span class="badge dash">Sedang dihitung</span>'}</h2>
    <p class="muted small mb">${fmtDate(o.opname_date)} · ${esc(o.created_by_name || "-")} · ${esc([o.scope_brand, o.scope_category].filter(Boolean).join(" · ") || "Semua barang")}</p>
    <div class="grid g4 mb" id="op-stats"></div>
    <div class="card"><div class="card-b">
      ${final ? "" : `<div class="row mb">
        <input id="op-q" type="search" placeholder="Cari nama, brand, warna" style="flex:1;min-width:200px;margin:0" value="${esc(F.q)}" autocomplete="off">
      </div>`}
      <div class="row mb">${seg([["all", "Semua"], ["todo", "Belum dihitung"], ["diff", "Ada selisih"]], F.seg)}</div>
      <div id="op-table"></div>
    </div></div>`;

  function renderStats() {
    const s = stats();
    $("#op-stats").innerHTML =
      stat("Sudah dihitung", `${s.counted} / ${lines.length}`, `${lines.length ? Math.round((s.counted / lines.length) * 100) : 0}% selesai`, "check") +
      stat("Barang selisih", s.bad, "Jumlah varian tidak cocok", "alert") +
      stat("Selisih qty", `${s.vq > 0 ? "+" : ""}${s.vq} pcs`, "Fisik dikurangi sistem", "box") +
      (owner ? stat("Nilai selisih", rp(final && o.total_variance_value != null ? o.total_variance_value : s.vv), "Qty selisih x harga modal", "wallet") : stat("Belum dihitung", lines.length - s.counted, "varian", "clock"));
  }
  function renderTable() {
    const words = F.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let rows = lines.filter((l) => {
      if (F.seg === "todo" && l.counted_qty != null) return false;
      if (F.seg === "diff" && !(l.counted_qty != null && diff(l) !== 0)) return false;
      const hay = `${l.items.name} ${l.items.brand || ""} ${l.items.color || ""} ${l.items.size || ""} ${l.items.barcode}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    const total = rows.length;
    rows = rows.slice(0, 200);
    const cols = [{ h: "Barang", cls: "wrap" }, { h: "Sistem", cls: "right" }, { h: "Hitung fisik", cls: "right" }, { h: "Selisih", cls: "right" }];
    $("#op-table").innerHTML = tbl(cols, rows.map((l) => {
      const d = diff(l);
      return [
        `<b>${esc(l.items.name)}</b><div class="small muted">${esc(itemMeta(l.items))}</div>`,
        { h: l.system_qty, c: "right" },
        { h: final ? (l.counted_qty ?? "-") : `<input class="op-in" data-l="${l.id}" type="text" inputmode="numeric" value="${l.counted_qty ?? ""}" placeholder="-">`, c: "right" },
        { h: d == null ? "-" : `<b class="${d === 0 ? "" : "neg"}">${d > 0 ? "+" : ""}${d}</b>`, c: "right" },
      ];
    }), { empty: "Tidak ada baris yang cocok." }) + (total > 200 ? `<p class="small muted mt">Menampilkan 200 dari ${total}. Gunakan pencarian untuk mempersempit.</p>` : "");
    $$(".op-in").forEach((inp) => inp.addEventListener("change", () => safe(() => setCount(lines.find((l) => l.id === inp.dataset.l), inp.value === "" ? null : Math.max(0, parseInt(inp.value.replace(/\D/g, ""), 10) || 0)))));
  }
  async function setCount(l, n) {
    unwrap(await sb.from("stock_opname_lines").update({ counted_qty: n }).eq("id", l.id));
    l.counted_qty = n;
    renderStats();
    renderTable();
  }

  renderStats();
  renderTable();
  $("#op-back").addEventListener("click", () => { state.opnameId = null; go("opname"); });
  $$("[data-seg]").forEach((b) => b.addEventListener("click", () => { F.seg = b.dataset.seg; $$("[data-seg]").forEach((x) => x.classList.toggle("on", x === b)); renderTable(); }));

  $("#op-csv").addEventListener("click", () => downloadText(`opname-${o.opname_date}.csv`,
    ["Barang,Brand,Warna,Ukuran,Barcode,Sistem,Fisik,Selisih"].concat(lines.map((l) => [l.items.name, l.items.brand, l.items.color, l.items.size, l.items.barcode, l.system_qty, l.counted_qty ?? "", diff(l) ?? ""].map(csvCell).join(","))).join("\n")));

  if (!final) {
    const q = $("#op-q");
    q.addEventListener("input", () => { F.q = q.value; renderTable(); });
    $("#op-del")?.addEventListener("click", () => {
      if (!confirm("Hapus sesi opname ini? Hasil hitung akan hilang.")) return;
      safe(async () => { unwrap(await sb.from("stock_opnames").delete().eq("id", id)); state.opnameId = null; go("opname"); });
    });
    $("#op-fin")?.addEventListener("click", () => {
      const s = stats(), left = lines.length - s.counted;
      openModal("Finalisasi opname", `
        <p>Stok sistem akan disesuaikan menjadi hasil hitung fisik untuk <b>${s.counted}</b> varian (<b>${s.bad}</b> ada selisih, total <b>${s.vq > 0 ? "+" : ""}${s.vq} pcs</b>, ${rp(s.vv)}). Ini tidak bisa dibatalkan otomatis.</p>
        ${left ? `<label class="check"><input type="checkbox" name="zero"> Anggap ${left} varian yang belum dihitung sebagai stok 0</label>` : ""}`,
        async (f) => {
          const r = unwrap(await sb.rpc("opname_finalize", { p_id: id, p_zero_uncounted: f.get("zero") === "on" }));
          toast(`Opname final. Selisih ${r.variance_qty} pcs (${rp(r.variance_value)})`);
          go("opname");
        }, "Finalisasi");
    });
    if (window.matchMedia("(min-width: 700px)").matches) q.focus();
  }
}
