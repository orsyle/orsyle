/* =====================================================================
   FITUR TAMBAHAN v3.4 (semua sederhana, semua data bisa diunduh sebagai PDF)
   Hutang Brand · Analisa Produk · Saran Restock · Retur Brand · Pelanggan
   Target Penjualan · Log Aktivitas · Cadangan
   ===================================================================== */

/* ---------- PDF: membuka dialog cetak, pilih "Simpan sebagai PDF" ---------- */
function printDoc(title, sub, cols, rows, o = {}) {
  const cell = (c) => (c && typeof c === "object" && "h" in c ? c.h : esc(c == null ? "" : String(c)));
  const th = cols.map((c) => `<th class="${c.cls || ""}">${esc(c.h)}</th>`).join("");
  const body = rows.map((r) => `<tr class="${r.total ? "tot" : ""}">${(r.total ? r.cells : r).map((c, i) => `<td class="${cols[i] ? cols[i].cls || "" : ""}">${cell(c)}</td>`).join("")}</tr>`).join("");
  $("#doc-print").innerHTML = `
    <div class="dp-head"><div><b>${esc(CONFIG.BUSINESS_NAME || "Orsyle")}</b><br>${esc(title)}</div><div class="r">${esc(sub || "")}</div></div>
    <table class="dp list"><thead><tr>${th}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}">Tidak ada data.</td></tr>`}</tbody></table>
    ${o.note ? `<div class="dp-foot">${esc(o.note)}</div>` : ""}
    <div class="dp-foot">Dicetak ${fmtDate(today())} oleh ${esc(me.full_name || me.username)} · Orsyle System</div>`;
  let st = document.getElementById("pg-style");
  if (!st) { st = document.createElement("style"); st.id = "pg-style"; document.head.appendChild(st); }
  st.textContent = `@page { size: A4 ${o.landscape === false ? "portrait" : "landscape"}; margin: 10mm; }`;
  document.body.classList.add("print-doc");
  const done = () => { document.body.classList.remove("print-doc"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(done, 1500);
}
const pdfBtn = (id = "btn-pdf") => `<button class="btn" id="${id}" type="button">${icon("print", 16)} Unduh PDF</button>`;
const plain = (h) => String(h).replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

/* ---------- data bersama ---------- */
const rangeFrom = (k) => (k === "90" ? Calc.addDays(today(), -89) : k === "30" ? Calc.addDays(today(), -29) : today().slice(0, 7) + "-01");
// jumlah terjual per barang (tidak termasuk penjualan batal) pada rentang tanggal
async function soldByItem(from, to) {
  const sales = await fetchAll(() => sb.from("sales").select("id, sale_date, status, cashier_id, total").eq("status", "done").gte("sale_date", from).lte("sale_date", to));
  const ids = sales.map((s) => s.id), lines = [];
  for (let i = 0; i < ids.length; i += 150) lines.push(...unwrap(await sb.from("sale_items").select("sale_id, item_id, name, detail, qty, line_total").in("sale_id", ids.slice(i, i + 150))));
  return { sales, lines };
}
const itemLabel = (it) => [it.name, it.color, it.size].filter(Boolean).join(" · ");

/* =====================================================================
   HUTANG BRAND (Owner)
   ===================================================================== */
PAGES.hutang = async function () {
  const [receipts, pays] = await Promise.all([fetchAll(() => sb.from("goods_receipts").select("*").order("receipt_date")), fetchAll(() => sb.from("receipt_payments").select("receipt_id, amount"))]);
  const paid = {};
  pays.forEach((p) => (paid[p.receipt_id] = (paid[p.receipt_id] || 0) + Number(p.amount)));
  const t = today(), soon = Calc.addDays(t, 7);
  const list = receipts.map((r) => ({ r, due: Calc.actualAmount(r), paid: paid[r.id] || 0 })).map((x) => ({ ...x, rest: x.due - x.paid })).filter((x) => x.rest > 0.5);
  const st = (x) => (!x.r.due_date ? ["Tanpa jatuh tempo", 3] : x.r.due_date < t ? [`Lewat ${Calc.daysBetween(x.r.due_date, t)} hari`, 0] : x.r.due_date <= soon ? ["Segera (≤ 7 hari)", 1] : ["Belum jatuh tempo", 2]);
  list.sort((a, b) => st(a)[1] - st(b)[1] || String(a.r.due_date || "9").localeCompare(String(b.r.due_date || "9")));
  const sum = (f) => list.filter(f).reduce((a, x) => a + x.rest, 0);
  const byBrand = {};
  list.forEach((x) => (byBrand[x.r.brand] = (byBrand[x.r.brand] || 0) + x.rest));

  $("#main").innerHTML = `
    <div class="grid g3 mb">
      ${stat("Total hutang ke brand", rp(sum(() => true)), `${list.length} tagihan belum lunas`, "wallet")}
      ${stat("Sudah lewat jatuh tempo", rp(sum((x) => st(x)[1] === 0)), "Segera dibayar", "alert")}
      ${stat("Jatuh tempo ≤ 7 hari", rp(sum((x) => st(x)[1] === 1)), "Siapkan dananya", "clock")}
    </div>
    <div class="row between mb"><span class="muted small">Isi tanggal jatuh tempo di kolom paling kanan. Bayar lewat Form Receiving → buka kedatangannya.</span>${pdfBtn()}</div>
    ${card("Tagihan belum lunas", "Yang paling mendesak di atas", tbl(
      [{ h: "Brand" }, { h: "Invoice" }, { h: "Tagihan", cls: "right" }, { h: "Dibayar", cls: "right" }, { h: "Sisa", cls: "right" }, { h: "Status" }, { h: "Jatuh tempo" }, { h: "" }],
      list.map((x) => [`<b>${esc(x.r.brand)}</b>`, esc(x.r.invoice_no) || "-", { h: rp(x.due), c: "right" }, { h: rp(x.paid), c: "right" }, { h: `<b>${rp(x.rest)}</b>`, c: "right" },
        st(x)[1] <= 1 ? `<span class="badge dark">${st(x)[0]}</span>` : `<span class="badge line">${st(x)[0]}</span>`,
        `<input type="date" data-due="${x.r.id}" value="${x.r.due_date || ""}" style="margin:0;min-width:140px">`,
        `<button class="btn small" data-open="${x.r.id}">Buka</button>`]), { empty: "Tidak ada hutang. Semua sudah lunas." }))}
    <div class="mt"></div>
    ${card("Total per brand", "", tbl([{ h: "Brand" }, { h: "Sisa hutang", cls: "right" }], Object.entries(byBrand).sort((a, b) => b[1] - a[1]).map(([b, v]) => [esc(b), { h: rp(v), c: "right" }]), { empty: "-" }))}`;
  $$("[data-due]").forEach((i) => i.addEventListener("change", () => safe(async () => { unwrap(await sb.from("goods_receipts").update({ due_date: i.value || null }).eq("id", i.dataset.due)); toast("Jatuh tempo disimpan"); go("hutang"); })));
  $$("[data-open]").forEach((b) => b.addEventListener("click", () => { state.recView = b.dataset.open; go("barang"); }));
  $("#btn-pdf").addEventListener("click", () => printDoc("Hutang ke Brand", "Per " + fmtDate(t),
    [{ h: "Brand" }, { h: "Invoice" }, { h: "Tgl datang" }, { h: "Jatuh tempo" }, { h: "Tagihan", cls: "right" }, { h: "Dibayar", cls: "right" }, { h: "Sisa", cls: "right" }, { h: "Status" }],
    [...list.map((x) => [x.r.brand, x.r.invoice_no || "-", fmtDate(x.r.receipt_date), x.r.due_date ? fmtDate(x.r.due_date) : "-", rp(x.due), rp(x.paid), rp(x.rest), st(x)[0]]),
      { total: true, cells: ["TOTAL", "", "", "", "", "", rp(sum(() => true)), ""] }]));
};

/* =====================================================================
   ANALISA PRODUK (Owner): terlaris, kategori & brand, tidak laku
   ===================================================================== */
PAGES.analisa = async function () {
  const range = state.anRange || "30", tab = state.anTab || "top";
  const from = rangeFrom(range), to = today();
  const [{ sales, lines }, items] = await Promise.all([soldByItem(from, to), fetchAll(() => sb.from("items").select("id, name, brand, category, color, size, qty_on_hand, active"))]);
  const im = Object.fromEntries(items.map((i) => [i.id, i]));
  const agg = {};   // per produk (nama + brand + warna, semua size digabung)
  lines.forEach((l) => {
    const it = im[l.item_id], key = it ? `${it.name}|${it.brand || ""}|${it.color || ""}` : "x|" + l.name;
    const a = (agg[key] = agg[key] || { name: it ? [it.name, it.color].filter(Boolean).join(" · ") : l.name, brand: it ? it.brand || "-" : "-", cat: it ? it.category || "-" : "-", qty: 0, omzet: 0 });
    a.qty += l.qty; a.omzet += Number(l.line_total);
  });
  const prods = Object.values(agg).sort((a, b) => b.qty - a.qty || b.omzet - a.omzet);
  const group = (k) => { const g = {}; prods.forEach((p) => { const a = (g[p[k]] = g[p[k]] || { qty: 0, omzet: 0 }); a.qty += p.qty; a.omzet += p.omzet; }); return Object.entries(g).sort((a, b) => b[1].omzet - a[1].omzet); };
  const soldIds = new Set(lines.map((l) => l.item_id));
  const dead = items.filter((i) => i.active && i.qty_on_hand > 0 && !soldIds.has(i.id)).sort((a, b) => b.qty_on_hand - a.qty_on_hand);
  const omzet = lines.reduce((a, l) => a + Number(l.line_total), 0), pcs = lines.reduce((a, l) => a + l.qty, 0);
  const label = { "30": "30 hari terakhir", "90": "90 hari terakhir", m: "Bulan ini" }[range] || "Bulan ini";

  let body, pdf;
  if (tab === "top") {
    const top = prods.slice(0, 20);
    const cols = [{ h: "#" }, { h: "Produk", cls: "wrap" }, { h: "Brand" }, { h: "Kategori" }, { h: "Terjual (pcs)", cls: "right" }, { h: "Omzet", cls: "right" }];
    body = card("20 produk terlaris", label, tbl(cols, top.map((p, i) => [String(i + 1), esc(p.name), esc(p.brand), esc(p.cat), { h: `<b>${p.qty}</b>`, c: "right" }, { h: rp(p.omzet), c: "right" }]), { empty: "Belum ada penjualan pada periode ini." }));
    pdf = () => printDoc("Produk Terlaris", label, cols, top.map((p, i) => [i + 1, p.name, p.brand, p.cat, p.qty, rp(p.omzet)]));
  } else if (tab === "grp") {
    const gc = group("cat"), gb = group("brand");
    const c2 = [{ h: "Nama" }, { h: "Terjual (pcs)", cls: "right" }, { h: "Omzet", cls: "right" }];
    const toRows = (g) => g.map(([k, v]) => [esc(k), { h: String(v.qty), c: "right" }, { h: rp(v.omzet), c: "right" }]);
    body = `<div class="grid g2">${card("Per kategori", label, tbl(c2, toRows(gc), { empty: "-" }))}${card("Per brand", label, tbl(c2, toRows(gb), { empty: "-" }))}</div>`;
    pdf = () => printDoc("Penjualan per Kategori dan Brand", label, [{ h: "Jenis" }, ...c2], [...gc.map(([k, v]) => ["Kategori", k, v.qty, rp(v.omzet)]), ...gb.map(([k, v]) => ["Brand", k, v.qty, rp(v.omzet)])]);
  } else {
    const cols = [{ h: "Barang", cls: "wrap" }, { h: "Brand" }, { h: "Kategori" }, { h: "Stok", cls: "right" }];
    body = card("Stok ada, tapi tidak laku", `Tidak ada penjualan dalam ${label.toLowerCase()}. Pertimbangkan diskon atau retur ke brand`, tbl(cols, dead.slice(0, 200).map((i) => [esc(itemLabel(i)), esc(i.brand) || "-", esc(i.category) || "-", { h: `<b>${i.qty_on_hand}</b>`, c: "right" }]), { empty: "Semua barang berstok pernah terjual. Bagus!" }));
    pdf = () => printDoc("Barang Tidak Laku", label, cols, dead.map((i) => [itemLabel(i), i.brand || "-", i.category || "-", i.qty_on_hand]));
  }
  $("#main").innerHTML = `
    <div class="row between mb">${seg([["m", "Bulan ini"], ["30", "30 hari"], ["90", "90 hari"]], range, "data-range")}${pdfBtn()}</div>
    <div class="grid g3 mb">
      ${stat("Omzet periode ini", rp(omzet), label, "cash")}${stat("Barang terjual", nf(pcs) + " pcs", `${sales.length} transaksi`, "box")}
      ${stat("Barang tidak laku", nf(dead.length), "Ada stok, tidak terjual", "alert")}
    </div>
    ${tabsHtml([["top", "Terlaris"], ["grp", "Kategori & Brand"], ["dead", "Tidak laku"]], tab)}${body}`;
  bindSeg("anRange", () => go("analisa"), "data-range");
  bindTabs("anTab", () => go("analisa"));
  $("#btn-pdf").addEventListener("click", pdf);
};

/* =====================================================================
   SARAN RESTOCK: barang menipis, dikelompokkan per brand
   ===================================================================== */
PAGES.restock = async function () {
  const [items, { lines }] = await Promise.all([fetchAll(() => sb.from("items").select("id, name, brand, color, size, qty_on_hand, min_stock, active").eq("active", true)), soldByItem(Calc.addDays(today(), -29), today())]);
  const sold = {};
  lines.forEach((l) => (sold[l.item_id] = (sold[l.item_id] || 0) + l.qty));
  const need = items.map((i) => {
    const s30 = sold[i.id] || 0, target = Math.max(Number(i.min_stock) || 0, s30);
    return { ...i, s30, suggest: Math.max(0, target - i.qty_on_hand) };
  }).filter((i) => i.suggest > 0 && (i.qty_on_hand <= (Number(i.min_stock) || 0) || i.s30 > 0));
  const brands = [...new Set(need.map((i) => i.brand || "(tanpa brand)"))].sort();
  const bf = state.rsBrand && brands.includes(state.rsBrand) ? state.rsBrand : "";
  const shown = need.filter((i) => !bf || (i.brand || "(tanpa brand)") === bf).sort((a, b) => (a.brand || "").localeCompare(b.brand || "") || a.name.localeCompare(b.name));
  const cols = [{ h: "Brand" }, { h: "Barang", cls: "wrap" }, { h: "Size" }, { h: "Stok", cls: "right" }, { h: "Min", cls: "right" }, { h: "Terjual 30 hari", cls: "right" }, { h: "Saran order", cls: "right" }];
  $("#main").innerHTML = `
    <div class="note">Saran order = angka terbesar antara <b>stok minimum</b> dan <b>penjualan 30 hari</b>, dikurangi stok sekarang. Atur stok minimum di Barang & Stok → Ubah.</div>
    <div class="row between mb"><label style="margin:0;min-width:220px">Brand <select id="rs-brand"><option value="">Semua brand</option>${brands.map((b) => `<option ${b === bf ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>${pdfBtn()}</div>
    ${card(`Perlu restock (${shown.length} barang)`, `Total saran ${shown.reduce((a, i) => a + i.suggest, 0)} pcs`, tbl(cols,
      shown.map((i) => [esc(i.brand) || "-", esc([i.name, i.color].filter(Boolean).join(" · ")), esc(i.size) || "-", { h: `<b>${i.qty_on_hand}</b>`, c: "right" }, { h: String(i.min_stock || 0), c: "right" }, { h: String(i.s30), c: "right" }, { h: `<span class="badge dark">${i.suggest}</span>`, c: "right" }]),
      { empty: "Stok aman. Belum ada barang yang perlu direstock." }))}`;
  $("#rs-brand").addEventListener("change", (e) => { state.rsBrand = e.target.value; go("restock"); });
  $("#btn-pdf").addEventListener("click", () => printDoc("Daftar Order Restock", bf || "Semua brand", cols, shown.map((i) => [i.brand || "-", [i.name, i.color].filter(Boolean).join(" · "), i.size || "-", i.qty_on_hand, i.min_stock || 0, i.s30, i.suggest])));
};

/* =====================================================================
   RETUR BRAND
   ===================================================================== */
const RET_ST = { diajukan: "Diajukan", dikirim: "Dikirim ke brand", diganti: "Sudah diganti", selesai: "Selesai" };
PAGES.retur = async function () {
  const f = state.retF || "open";
  const all = unwrap(await sb.from("brand_returns").select("*").order("return_date", { ascending: false }));
  const list = all.filter((r) => (f === "open" ? r.status !== "selesai" : f === "all" ? true : r.status === f));
  const cols = [{ h: "Tanggal" }, { h: "Brand" }, { h: "Barang", cls: "wrap" }, { h: "Size" }, { h: "Qty", cls: "right" }, { h: "Alasan", cls: "wrap" }, { h: "Status" }];
  $("#main").innerHTML = `
    ${card("Catat retur ke brand", "Untuk barang defect / salah kirim yang dikembalikan ke brand", `<form id="ret-form"><div class="fgrid">
      <label>Tanggal <input type="date" name="return_date" value="${today()}" required></label>
      <label>Brand <input name="brand" required placeholder="Isi nama brand"></label>
      <label>Nama / kode produk <input name="item_name" required placeholder="Isi nama atau kode produk"></label>
      <label>Size <input name="size" placeholder="Isi size"></label>
      <label>Qty <input type="number" name="qty" min="1" step="1" required placeholder="Isi jumlah"></label>
      <label>Alasan <input name="reason" placeholder="Isi alasan retur"></label></div>
      <button class="btn dark" type="submit">+ Catat retur</button></form>`)}
    <div class="row between mt mb">${seg([["open", "Belum selesai"], ["all", "Semua"], ["selesai", "Selesai"]], f, "data-rf")}${pdfBtn()}</div>
    ${card(`Daftar retur (${list.length})`, "Ubah status saat barang dikirim, diganti, dan selesai", tbl([...cols, ...(isOwner() ? [{ h: "" }] : [])],
      list.map((r) => [fmtDate(r.return_date), `<b>${esc(r.brand)}</b>`, esc(r.item_name), esc(r.size) || "-", { h: String(r.qty), c: "right" }, esc(r.reason) || "-",
        `<select data-st="${r.id}" style="margin:0;min-width:150px">${Object.entries(RET_ST).map(([k, v]) => `<option value="${k}" ${r.status === k ? "selected" : ""}>${v}</option>`).join("")}</select>`,
        ...(isOwner() ? [`<button class="btn small danger" data-del="${r.id}">Hapus</button>`] : [])]), { empty: "Belum ada retur." }))}`;
  bindSeg("retF", () => go("retur"), "data-rf");
  $("#ret-form").addEventListener("submit", (e) => { e.preventDefault(); safe(async () => {
    const d = new FormData(e.target);
    unwrap(await sb.from("brand_returns").insert({ return_date: d.get("return_date"), brand: d.get("brand").trim(), item_name: d.get("item_name").trim(), size: d.get("size").trim() || null, qty: Number(d.get("qty")), reason: d.get("reason").trim() || null }));
    toast("Retur dicatat"); go("retur");
  }); });
  $$("[data-st]").forEach((s) => s.addEventListener("change", () => safe(async () => { unwrap(await sb.from("brand_returns").update({ status: s.value }).eq("id", s.dataset.st)); toast("Status diperbarui"); go("retur"); })));
  $$("[data-del]").forEach((b) => b.addEventListener("click", () => safe(async () => { if (!confirm("Hapus retur ini?")) return; unwrap(await sb.from("brand_returns").delete().eq("id", b.dataset.del)); go("retur"); })));
  $("#btn-pdf").addEventListener("click", () => printDoc("Retur ke Brand", RET_ST[f] || (f === "open" ? "Belum selesai" : "Semua"), cols, list.map((r) => [fmtDate(r.return_date), r.brand, r.item_name, r.size || "-", r.qty, r.reason || "-", RET_ST[r.status]])));
};

/* =====================================================================
   PELANGGAN
   ===================================================================== */
async function loadCustomers() { try { state._customers = unwrap(await sb.from("customers").select("name, phone").order("name")); } catch (e) { state._customers = []; } }
PAGES.pelanggan = async function () {
  const q = (state.cuQ || "").toLowerCase();
  const [cus, sales] = await Promise.all([sb.from("customers").select("*").order("name").then(unwrap), fetchAll(() => sb.from("sales").select("customer, total, sale_date, status").eq("status", "done").not("customer", "is", null))]);
  state._customers = cus;
  const by = {};
  sales.forEach((s) => { const k = String(s.customer).trim().toLowerCase(); const a = (by[k] = by[k] || { n: 0, sum: 0, last: "" }); a.n++; a.sum += Number(s.total); if (s.sale_date > a.last) a.last = s.sale_date; });
  const rows = cus.map((c) => ({ c, a: by[c.name.trim().toLowerCase()] || { n: 0, sum: 0, last: "" } })).filter((x) => !q || `${x.c.name} ${x.c.phone || ""}`.toLowerCase().includes(q)).sort((a, b) => b.a.sum - a.a.sum);
  const cols = [{ h: "Nama" }, { h: "No. HP" }, { h: "Transaksi", cls: "right" }, { h: "Total belanja", cls: "right" }, { h: "Terakhir belanja" }];
  $("#main").innerHTML = `
    ${card("Tambah pelanggan", "Nama yang sama dengan isian kolom pelanggan di Kasir otomatis terhitung belanjanya", `<form id="cu-form"><div class="fgrid">
      <label>Nama <input name="name" required placeholder="Isi nama pelanggan"></label>
      <label>No. HP <input name="phone" inputmode="tel" placeholder="Isi nomor HP"></label>
      <label>Catatan <input name="note" placeholder="Isi catatan (opsional)"></label></div><button class="btn dark" type="submit">+ Tambah</button></form>`)}
    <div class="row between mt mb"><label style="margin:0;flex:1;max-width:340px">Cari <input id="cu-q" value="${esc(state.cuQ || "")}" placeholder="Isi nama atau nomor HP"></label>${pdfBtn()}</div>
    ${card(`Daftar pelanggan (${rows.length})`, "Urut dari yang paling banyak belanja", tbl([...cols, { h: "" }],
      rows.map(({ c, a }) => [`<b>${esc(c.name)}</b>${c.note ? `<div class="muted small">${esc(c.note)}</div>` : ""}`, esc(c.phone) || "-", { h: String(a.n), c: "right" }, { h: rp(a.sum), c: "right" }, a.last ? fmtDate(a.last) : "-",
        `<div class="row"><button class="btn small" data-edit="${c.id}">Ubah</button>${isOwner() ? `<button class="btn small danger" data-del="${c.id}">Hapus</button>` : ""}</div>`]), { empty: "Belum ada pelanggan." }))}`;
  $("#cu-form").addEventListener("submit", (e) => { e.preventDefault(); safe(async () => {
    const d = new FormData(e.target);
    unwrap(await sb.from("customers").insert({ name: d.get("name").trim(), phone: d.get("phone").trim() || null, note: d.get("note").trim() || null }));
    toast("Pelanggan ditambahkan"); go("pelanggan");
  }); });
  let t; $("#cu-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.cuQ = e.target.value; go("pelanggan"); setTimeout(() => { const el = $("#cu-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 60); }, 400); });
  $$("[data-edit]").forEach((b) => b.addEventListener("click", () => {
    const c = cus.find((x) => x.id === b.dataset.edit);
    openModal("Ubah pelanggan", `<label>Nama <input name="name" required value="${esc(c.name)}"></label><label>No. HP <input name="phone" value="${esc(c.phone)}"></label><label>Catatan <input name="note" value="${esc(c.note)}"></label>`, async (f) => {
      unwrap(await sb.from("customers").update({ name: f.get("name").trim(), phone: f.get("phone").trim() || null, note: f.get("note").trim() || null }).eq("id", c.id)); go("pelanggan");
    });
  }));
  $$("[data-del]").forEach((b) => b.addEventListener("click", () => safe(async () => { if (!confirm("Hapus pelanggan ini? Riwayat penjualan tetap ada.")) return; unwrap(await sb.from("customers").delete().eq("id", b.dataset.del)); go("pelanggan"); })));
  $("#btn-pdf").addEventListener("click", () => printDoc("Daftar Pelanggan", fmtDate(today()), cols, rows.map(({ c, a }) => [c.name, c.phone || "-", a.n, rp(a.sum), a.last ? fmtDate(a.last) : "-"])));
};

/* =====================================================================
   TARGET PENJUALAN: kartu di KPI (Owner mengatur) dan progres di Dashboard
   ===================================================================== */
async function targetHtml(month) {
  const t = unwrap(await sb.from("sales_targets").select("*").eq("month", month));
  const sales = await fetchAll(() => sb.from("sales").select("total, cashier_id, status").eq("status", "done").gte("sale_date", month + "-01").lte("sale_date", monthEnd(month + "-01")));
  const store = t.find((x) => !x.user_id), mine = t.find((x) => x.user_id === me.id);
  const tot = sales.reduce((a, s) => a + Number(s.total), 0), my = sales.filter((s) => s.cashier_id === me.id).reduce((a, s) => a + Number(s.total), 0);
  const bar = (name, v, target) => target ? `<div class="kpi-row"><div class="pg-row"><b>${name}</b><span>${rp(v)} / ${rp(target.amount)}</span></div><div class="progress ${v >= target.amount ? "done" : ""}"><i style="width:${Math.min(100, Math.round((v / target.amount) * 100))}%"></i></div><small class="muted">${v >= target.amount ? "✓ Target tercapai" : `Kurang ${rp(target.amount - v)} (${Math.round((v / target.amount) * 100)}%)`}</small></div>` : "";
  const html = bar("Target toko", tot, store) + (isOwner() ? "" : bar("Penjualan saya", my, mine));
  return html ? card("Target penjualan " + monthLabel(month), "", html) : "";
}
async function targetEditor(month, people) {
  const t = unwrap(await sb.from("sales_targets").select("*").eq("month", month));
  const val = (uid) => { const x = t.find((r) => (r.user_id || null) === uid); return x ? Number(x.amount) : ""; };
  return `<form id="tg-form"><div class="fgrid">
    <label>Target toko (Rp) <input type="number" name="t_store" min="0" step="any" value="${val(null)}" placeholder="Isi target penjualan toko"></label>
    ${people.map((p) => `<label>${esc(p.full_name || p.username)} (Rp) <input type="number" name="t_${p.id}" min="0" step="any" value="${val(p.id)}" placeholder="Isi target"></label>`).join("")}
    </div><p class="muted small">Kosongkan bila tidak ada target. Progres tampil di Dashboard.</p><button class="btn dark" type="submit">Simpan target</button></form>`;
}
async function saveTargets(form, month, people) {
  const d = new FormData(form);
  for (const [uid, key] of [[null, "t_store"], ...people.map((p) => [p.id, "t_" + p.id])]) {
    const raw = d.get(key), ex = unwrap(await sb.from("sales_targets").select("id, user_id").eq("month", month)).find((r) => (r.user_id || null) === uid);
    if (raw === "" || raw == null) { if (ex) unwrap(await sb.from("sales_targets").delete().eq("id", ex.id)); continue; }
    if (ex) unwrap(await sb.from("sales_targets").update({ amount: Number(raw) }).eq("id", ex.id));
    else unwrap(await sb.from("sales_targets").insert({ month, user_id: uid, amount: Number(raw) }));
  }
}

/* =====================================================================
   LOG AKTIVITAS (Owner)
   ===================================================================== */
const LOG_TABLE = { transactions: "Kas & Bank", transfers: "Transfer", goods_receipts: "Form Receiving", receipt_payments: "Pembayaran brand", items: "Barang", stock_opnames: "Stock Opname", profiles: "Karyawan", payroll_entries: "Gaji", kpis: "KPI", settings: "Pengaturan", coa: "Akun (COA)", assets: "Aset", brand_returns: "Retur brand", sales_targets: "Target", sales: "Penjualan" };
const LOG_ACT = { insert: "Tambah", update: "Ubah", delete: "Hapus" };
const LOG_GRP = { all: null, uang: ["transactions", "transfers", "receipt_payments", "assets", "coa"], barang: ["items", "goods_receipts", "stock_opnames", "brand_returns", "sales"], orang: ["profiles", "payroll_entries", "kpis", "sales_targets"], sistem: ["settings"] };
const logSummary = (r) => {
  const d = r.detail || {};
  if (r.action === "update") return Object.entries(d).slice(0, 4).map(([k, v]) => `${k}: ${v && v.dari != null ? v.dari : "-"} → ${v && v.jadi != null ? v.jadi : "-"}`).join("; ");
  return ["name", "full_name", "item_name", "brand", "description", "amount", "trx_date", "kind", "qty"].filter((k) => d[k] != null && d[k] !== "").slice(0, 4).map((k) => `${k}: ${d[k]}`).join("; ");
};
PAGES.log = async function () {
  const g = state.logGrp || "all";
  let rows = unwrap(await sb.from("audit_log").select("*").order("at", { ascending: false }).limit(400));
  if (LOG_GRP[g]) rows = rows.filter((r) => LOG_GRP[g].includes(r.table_name));
  const cols = [{ h: "Waktu" }, { h: "Pengguna" }, { h: "Aksi" }, { h: "Data" }, { h: "Rincian", cls: "wrap" }];
  const line = (r) => [new Date(r.at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }), r.user_name || "Sistem", LOG_ACT[r.action] || r.action, LOG_TABLE[r.table_name] || r.table_name, logSummary(r)];
  $("#main").innerHTML = `
    <div class="row between mb">${seg([["all", "Semua"], ["uang", "Uang"], ["barang", "Barang"], ["orang", "Orang"], ["sistem", "Pengaturan"]], g, "data-lg")}${pdfBtn()}</div>
    ${card("Log aktivitas", "400 catatan terakhir: siapa mengubah apa dan kapan. Rekap POS otomatis tidak dicatat", tbl(cols,
      rows.map((r) => [line(r)[0], esc(line(r)[1]), `<span class="badge ${r.action === "delete" ? "dark" : "line"}">${LOG_ACT[r.action] || r.action}</span>`, esc(line(r)[3]), `<span class="small">${esc(line(r)[4])}</span>`]), { empty: "Belum ada catatan." }))}`;
  bindSeg("logGrp", () => go("log"), "data-lg");
  $("#btn-pdf").addEventListener("click", () => printDoc("Log Aktivitas", fmtDate(today()), cols, rows.map(line)));
};

/* =====================================================================
   CADANGAN (Owner)
   ===================================================================== */
const BACKUP_TABLES = ["settings", "coa", "cash_accounts", "transactions", "transfers", "assets", "inventory_snapshots", "items", "item_costs", "stock_movements", "sales", "sale_items", "sale_payments", "goods_receipts", "goods_receipt_items", "receipt_payments", "documents", "shifts", "attendance", "work_schedule", "payroll_entries", "kpis", "kpi_results", "customers", "brand_returns", "shift_reports", "stock_opnames", "stock_opname_lines", "sales_targets"];
PAGES.cadangan = async function () {
  const month = state.bkMonth || today().slice(0, 7);
  const a = month + "-01", b = monthEnd(a);
  $("#main").innerHTML = `
    ${card("Unduh data sebagai PDF", "Simpan sebagai arsip atau kirim ke akuntan. Pilih bulan untuk data yang berjenis bulanan", `
      <div class="row mb"><label style="margin:0">Bulan <input type="month" id="bk-month" value="${month}"></label></div>
      <div class="row"><button class="btn" data-bk="stok">Stok barang</button><button class="btn" data-bk="jual">Penjualan bulan ini</button><button class="btn" data-bk="kas">Kas & Bank bulan ini</button><button class="btn" data-bk="rec">Form Receiving bulan ini</button><button class="btn" data-bk="absen">Absensi bulan ini</button></div>`)}
    <div class="mt"></div>
    ${card("Cadangan lengkap", "Satu file berisi semua data (format teknis .json, bukan untuk dibaca). Simpan sebagai cadangan; untuk memulihkan, minta bantuan teknis", `<button class="btn dark" id="bk-json">Unduh cadangan lengkap</button> <span class="muted small" id="bk-out"></span>`)}`;
  $("#bk-month").addEventListener("change", (e) => { state.bkMonth = e.target.value || month; go("cadangan"); });
  const run = {
    async stok() {
      const it = await fetchAll(() => sb.from("items").select("*").order("brand").order("name"));
      printDoc("Stok Barang", "Per " + fmtDate(today()), [{ h: "Brand" }, { h: "Barang" }, { h: "Warna" }, { h: "Size" }, { h: "Stok", cls: "right" }, { h: "Harga jual", cls: "right" }], it.filter((i) => i.active).map((i) => [i.brand || "-", i.name, i.color || "-", i.size || "-", i.qty_on_hand, rp(i.sell_price)]));
    },
    async jual() {
      const s = await fetchAll(() => sb.from("sales").select("*").gte("sale_date", a).lte("sale_date", b).order("sold_at"));
      const ok = s.filter((x) => x.status === "done");
      printDoc("Penjualan " + monthLabel(month), `${ok.length} transaksi`, [{ h: "No" }, { h: "Tanggal" }, { h: "Kasir" }, { h: "Pelanggan" }, { h: "Status" }, { h: "Total", cls: "right" }],
        [...s.map((x) => [x.sale_no, fmtDate(x.sale_date), x.cashier_name || "-", x.customer || "-", x.status === "void" ? "Batal" : "Selesai", rp(x.total)]), { total: true, cells: ["TOTAL (tanpa yang batal)", "", "", "", "", rp(ok.reduce((q, x) => q + Number(x.total), 0))] }]);
    },
    async kas() {
      const [t, coa, acc] = await Promise.all([fetchAll(() => sb.from("transactions").select("*").gte("trx_date", a).lte("trx_date", b).order("trx_date")), sb.from("coa").select("code, name").then(unwrap), sb.from("cash_accounts").select("id, name").then(unwrap)]);
      const cn = Object.fromEntries(coa.map((c) => [c.code, c.name])), an = Object.fromEntries(acc.map((c) => [c.id, c.name]));
      const inn = t.filter((x) => x.direction === "in").reduce((q, x) => q + Number(x.amount), 0), out = t.filter((x) => x.direction === "out").reduce((q, x) => q + Number(x.amount), 0);
      printDoc("Kas & Bank " + monthLabel(month), "", [{ h: "Tanggal" }, { h: "Akun" }, { h: "Rekening" }, { h: "Keterangan" }, { h: "Masuk", cls: "right" }, { h: "Keluar", cls: "right" }],
        [...t.map((x) => [fmtDate(x.trx_date), cn[x.coa_code] || x.coa_code, an[x.account_id] || "-", x.description || "", x.direction === "in" ? rp(x.amount) : "", x.direction === "out" ? rp(x.amount) : ""]), { total: true, cells: ["TOTAL", "", "", "", rp(inn), rp(out)] }]);
    },
    async rec() {
      const [r, it] = await Promise.all([fetchAll(() => sb.from("goods_receipts").select("*").gte("receipt_date", a).lte("receipt_date", b).order("receipt_date")), fetchAll(() => sb.from("goods_receipt_items").select("*"))]);
      const rows = [];
      r.forEach((x) => it.filter((i) => i.receipt_id === x.id).forEach((i) => rows.push([fmtDate(x.receipt_date), x.brand, i.item_name, i.category || "-", i.size || "-", (KINDS[x.kind] || {}).label, i.qty_invoice, i.qty_received, i.qty_received - i.qty_invoice, i.defect_qty || 0, x.pic || "-", x.invoice_no || "-", x.stock_posted ? "Done" : "Pending"])));
      printDoc("Form Receiving " + monthLabel(month), "", ["Tanggal", "Brand", "Nama/Kode Produk", "Kategori", "Size", "Jenis", "Qty SJ", "Qty Diterima", "Selisih", "Defect", "PIC", "Invoice", "Status"].map((h) => ({ h })), rows);
    },
    async absen() {
      const [pp, at, sc, settings] = await Promise.all([sb.from("profiles").select("*").eq("active", true).then(unwrap), fetchAll(() => sb.from("attendance").select("*").gte("work_date", a).lte("work_date", b)), sb.from("work_schedule").select("*").gte("work_date", a).lte("work_date", b).then(unwrap), sb.from("settings").select("*").eq("id", 1).single().then(unwrap)]);
      printDoc("Absensi " + monthLabel(month), "", [{ h: "Karyawan" }, { h: "Tepat waktu", cls: "right" }, { h: "Telat", cls: "right" }, { h: "Tidak masuk", cls: "right" }, { h: "Menit telat", cls: "right" }, { h: "Potongan telat", cls: "right" }],
        pp.map((p) => { const d = Calc.attendanceDays(p, month, at, today(), settings, sc); const c = (s) => d.filter((x) => x.status === s).length; return [p.full_name || p.username, c("ontime"), c("late"), c("absent"), d.reduce((q, x) => q + x.late, 0), rp(d.reduce((q, x) => q + x.fee, 0))]; }), { landscape: false });
    },
  };
  $$("[data-bk]").forEach((bt) => bt.addEventListener("click", () => safe(() => run[bt.dataset.bk]())));
  $("#bk-json").addEventListener("click", () => safe(async () => {
    const out = {}, o = $("#bk-out");
    for (const t of BACKUP_TABLES) { o.textContent = "Mengambil " + t + "..."; try { out[t] = await fetchAll(() => sb.from(t).select("*")); } catch (e) { out[t] = { error: e.message }; } }
    const blob = new Blob([JSON.stringify({ app: "Orsyle System", at: new Date().toISOString(), data: out })], { type: "application/json" });
    const el = document.createElement("a"); el.href = URL.createObjectURL(blob); el.download = `cadangan-orsyle-${today()}.json`; el.click();
    o.textContent = "Selesai."; toast("Cadangan diunduh");
  }));
};

/* ---------- pengingat & target di Dashboard ---------- */
/* =====================================================================
   PERMINTAAN KARYAWAN (karyawan mengajukan, Owner menyetujui / menolak)
   ===================================================================== */
const REQ_KIND = { stok: "Koreksi stok", harga: "Ubah harga jual", batal: "Batalkan penjualan", lainnya: "Lainnya" };
const REQ_ST = { pending: ["Menunggu", "line"], approved: ["Disetujui", "dark"], rejected: ["Ditolak", "dash"] };
PAGES.permintaan = async function () {
  const tab = state.reqTab || "pending";
  const [items, sales, reqs] = await Promise.all([
    fetchAll(() => sb.from("items").select("id, name, color, size, brand, qty_on_hand, sell_price").eq("active", true).order("name")),
    sb.from("sales").select("id, sale_no, total, sale_date").eq("status", "done").eq("channel", "toko").order("sold_at", { ascending: false }).limit(100).then(unwrap),
    sb.from("requests").select("*").order("created_at", { ascending: false }).limit(200).then(unwrap),
  ]);
  const itemTxt = (i) => `${itemLabel(i)}${i.brand ? " · " + i.brand : ""} (stok ${i.qty_on_hand})`;
  const saleTxt = (x) => `${x.sale_no} · ${fmtDate(x.sale_date)} · ${rp(x.total)}`;
  const list = reqs.filter((r) => (tab === "pending" ? r.status === "pending" : r.status !== "pending"));
  const nPending = reqs.filter((r) => r.status === "pending").length;
  $("#main").innerHTML = `
    ${card("Buat permintaan", isOwner() ? "Owner bisa langsung mengubah di menu terkait. Form ini untuk karyawan" : "Isi permintaan, lalu tunggu Owner menyetujui. Perubahan baru berlaku setelah disetujui", `
      <form id="rq-form"><div class="fgrid">
        <label>Jenis permintaan <select name="kind" id="rq-kind">${Object.entries(REQ_KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
        <label class="rq rq-stok rq-harga">Barang <input name="item" list="rq-items" placeholder="Isi lalu pilih nama barang" autocomplete="off"></label>
        <label class="rq rq-stok">Stok yang seharusnya <input type="number" inputmode="numeric" name="new_qty" min="0" step="1" placeholder="Isi jumlah stok yang benar"></label>
        <label class="rq rq-harga">Harga jual baru (Rp) <input type="number" inputmode="decimal" name="new_price" min="0" step="any" placeholder="Isi harga baru"></label>
        <label class="rq rq-batal">Penjualan <input name="sale" list="rq-sales" placeholder="Isi lalu pilih nomor penjualan" autocomplete="off"></label>
        <label class="full">Alasan / keterangan <input name="note" placeholder="Isi alasan atau penjelasan"></label>
      </div>
      <datalist id="rq-items">${items.map((i) => `<option value="${esc(itemTxt(i))}">`).join("")}</datalist>
      <datalist id="rq-sales">${sales.map((x) => `<option value="${esc(saleTxt(x))}">`).join("")}</datalist>
      <button class="btn dark" type="submit">Kirim permintaan</button></form>`)}
    <div class="row between mt mb">${seg([["pending", `Menunggu (${nPending})`], ["done", "Riwayat"]], tab, "data-rt")}</div>
    ${card(tab === "pending" ? "Menunggu keputusan" : "Riwayat permintaan", "", tbl(
      [{ h: "Waktu" }, { h: "Dari" }, { h: "Permintaan", cls: "wrap" }, { h: "Alasan", cls: "wrap" }, { h: "Status" }, { h: "" }],
      list.map((r) => {
        const [lb, cl] = REQ_ST[r.status];
        const act = r.status === "pending"
          ? (isOwner() ? `<div class="row"><button class="btn small dark" data-ok="${r.id}">Setujui</button><button class="btn small" data-no="${r.id}">Tolak</button></div>` : `<button class="btn small" data-cancel="${r.id}">Batalkan</button>`)
          : (r.decided_name ? `<span class="muted small">${esc(r.decided_name)}${r.decision_note ? ": " + esc(r.decision_note) : ""}</span>` : "");
        return [`${fmtDate(r.created_at.slice(0, 10))} ${fmtTime(r.created_at)}`, esc(r.created_name || "-"), `<b>${esc(REQ_KIND[r.kind])}</b><div class="muted small">${esc(r.summary || "")}</div>`, esc(r.note) || "-", `<span class="badge ${cl}">${lb}</span>`, act];
      }), { empty: tab === "pending" ? "Tidak ada permintaan yang menunggu." : "Belum ada riwayat." }))}`;
  const kindSel = $("#rq-kind"), syncKind = () => $$("#rq-form .rq").forEach((l) => l.classList.toggle("hidden", !l.classList.contains("rq-" + kindSel.value)));
  kindSel.addEventListener("change", syncKind); syncKind();
  bindSeg("reqTab", () => go("permintaan"), "data-rt");
  $("#rq-form").addEventListener("submit", (e) => { e.preventDefault(); safe(async () => {
    const f = new FormData(e.target), kind = f.get("kind");
    const it = items.find((i) => itemTxt(i) === f.get("item")), sl = sales.find((x) => saleTxt(x) === f.get("sale"));
    if ((kind === "stok" || kind === "harga") && !it) throw new Error("Pilih barang dari daftar yang muncul saat mengetik");
    if (kind === "batal" && !sl) throw new Error("Pilih nomor penjualan dari daftar yang muncul saat mengetik");
    unwrap(await sb.rpc("request_create", { p_kind: kind, p_item: it ? it.id : null, p_sale: sl ? sl.id : null,
      p_new_qty: kind === "stok" && f.get("new_qty") !== "" ? Number(f.get("new_qty")) : null, p_new_price: kind === "harga" && f.get("new_price") !== "" ? Number(f.get("new_price")) : null, p_note: f.get("note") }));
    toast("Permintaan terkirim"); go("permintaan");
  }); });
  $$("[data-ok]").forEach((b) => b.addEventListener("click", () => safe(async () => {
    if (!confirm("Setujui? Perubahan langsung dijalankan.")) return;
    unwrap(await sb.rpc("request_decide", { p_id: b.dataset.ok, p_approve: true, p_note: null })); toast("Disetujui dan dijalankan"); go("permintaan");
  })));
  $$("[data-no]").forEach((b) => b.addEventListener("click", () => safe(async () => {
    const n = prompt("Alasan menolak (boleh dikosongkan):", "");
    if (n === null) return;
    unwrap(await sb.rpc("request_decide", { p_id: b.dataset.no, p_approve: false, p_note: n })); toast("Ditolak"); go("permintaan");
  })));
  $$("[data-cancel]").forEach((b) => b.addEventListener("click", () => safe(async () => {
    if (!confirm("Batalkan permintaan ini?")) return;
    unwrap(await sb.from("requests").delete().eq("id", b.dataset.cancel)); go("permintaan");
  })));
};

async function dashExtras() {
  let out = "";
  try {
    out += await targetHtml(today().slice(0, 7));
    if (isOwner()) {
      const rq = await sb.from("requests").select("id", { count: "exact", head: true }).eq("status", "pending");
      if (rq.count) out += `<div class="note" style="border-color:#111"><b>${rq.count} permintaan karyawan</b> menunggu persetujuan. Buka menu <b>Permintaan</b>.</div>`;
      const t = today(), soon = Calc.addDays(t, 7);
      const rec = unwrap(await sb.from("goods_receipts").select("*").not("due_date", "is", null).lte("due_date", soon));
      if (rec.length) {
        const pays = await fetchAll(() => sb.from("receipt_payments").select("receipt_id, amount"));
        const paid = {}; pays.forEach((p) => (paid[p.receipt_id] = (paid[p.receipt_id] || 0) + Number(p.amount)));
        const due = rec.map((r) => ({ r, rest: Calc.actualAmount(r) - (paid[r.id] || 0) })).filter((x) => x.rest > 0.5);
        if (due.length) {
          const late = due.filter((x) => x.r.due_date < t);
          out += `<div class="note" style="border-color:#111"><b>Hutang brand:</b> ${due.length} tagihan jatuh tempo ≤ 7 hari (total ${rp(due.reduce((a, x) => a + x.rest, 0))})${late.length ? `, <b>${late.length} sudah lewat</b>` : ""}. <a href="#" data-go="hutang" style="color:inherit"><b>Lihat Hutang Brand</b></a></div>`;
        }
      }
    }
  } catch (e) { console.warn("dashExtras:", e.message); }
  return out;
}
