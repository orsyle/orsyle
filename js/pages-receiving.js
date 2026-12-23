/* =====================================================================
   FORM RECEIVING (kedatangan barang) - mengikuti file FORM_RECEIVING.xlsx
   Kolom: No, Tanggal, Brand, Nama/Kode Produk, Kategori, Size, Jenis Kedatangan,
          Qty Surat Jalan, Qty Diterima, Selisih, Keterangan, Defect, PIC, Invoice, Status Input Sistem
   Invoice brand & bukti transaksi diunggah di form yang sama (tidak ada menu bukti terpisah).
   Barang masuk stok = Qty Diterima - Defect.
   ===================================================================== */
const CATEGORIES = ["Tees", "Hoodie", "Pants", "Shirt", "Bag", "Ring", "Necklace", "Shoes", "Wallet", "Belt", "Tumbler", "Sandal", "Sunglasses"];

/* status pembayaran: Belum bayar / DP / Lunas */
function payStatus(due, paid) {
  if (due <= 0.5) return { key: "none", label: "Tanpa tagihan", cls: "line" };
  if (paid <= 0.5) return { key: "belum", label: "Belum bayar", cls: "dash" };
  if (paid + 0.5 < due) return { key: "dp", label: "DP / sebagian", cls: "line" };
  return { key: "lunas", label: "Lunas", cls: "dark" };
}

PAGES.barang = async function () {
  return state.recView ? recForm(state.recView) : recList();
};

/* ---------- Daftar: satu baris = satu produk x size, seperti Excel ---------- */
async function recList() {
  const owner = isOwner();
  const [receipts, items, docs, pays = []] = await Promise.all([
    fetchAll(() => sb.from("goods_receipts").select("*").order("receipt_date", { ascending: false })),
    fetchAll(() => sb.from("goods_receipt_items").select("*").order("sort")),
    sb.from("documents").select("id, receipt_id, doc_type, file_path, file_name").not("receipt_id", "is", null).then(unwrap),
    ...(owner ? [sb.from("receipt_payments").select("receipt_id, amount").then(unwrap)] : []),
  ]);
  const paid = {};
  pays.forEach((p) => (paid[p.receipt_id] = (paid[p.receipt_id] || 0) + Number(p.amount)));
  const docBy = {};
  docs.forEach((d) => ((docBy[d.receipt_id] = docBy[d.receipt_id] || []).push(d)));
  const linesBy = {};
  items.forEach((x) => ((linesBy[x.receipt_id] = linesBy[x.receipt_id] || []).push(x)));

  const month = state.recMonth || "";
  const kindF = state.recKind || "all";
  const stF = state.recFilter === "belum_stok" ? "pending" : state.recFilter === "selisih" ? "selisih" : state.recFilter || "all";
  const q = (state.recQ || "").trim().toLowerCase();

  const rows = [];
  receipts.forEach((r) => {
    if (month && !String(r.receipt_date).startsWith(month)) return;
    if (kindF !== "all" && r.kind !== kindF) return;
    if (stF === "po" && r.stage !== "po") return;
    if (stF === "pending" && (r.stock_posted || r.stage === "po")) return;
    if (stF === "done" && !r.stock_posted) return;
    if (stF === "dp" && !(owner && payStatus(Calc.actualAmount(r), paid[r.id] || 0).key === "dp")) return;
    if (stF === "belum_lunas" && !(owner && (paid[r.id] || 0) + 0.5 < Calc.actualAmount(r))) return;
    const lines = linesBy[r.id] && linesBy[r.id].length ? linesBy[r.id] : [null];
    lines.forEach((x) => {
      if (stF === "selisih" && !(x && x.qty_received !== x.qty_invoice)) return;
      if (q && !`${r.brand} ${x ? x.item_name : ""} ${r.invoice_no || ""} ${r.pic || ""}`.toLowerCase().includes(q)) return;
      rows.push({ r, x });
    });
  });

  const cols = [{ h: "No" }, { h: "Tanggal" }, { h: "Brand / Merch" }, { h: "Nama / Kode Produk", cls: "wrap" }, { h: "Kategori" }, { h: "Size" }, { h: "Jenis" },
    { h: "Qty Surat Jalan", cls: "right" }, { h: "Qty Diterima", cls: "right" }, { h: "Selisih", cls: "right" }, { h: "Keterangan", cls: "wrap" },
    { h: "Defect", cls: "right" }, { h: "PIC" }, { h: "Invoice" }, { h: "Status Input Sistem" }, { h: "" }];
  const shown = rows.slice(0, 500);
  const tableRows = shown.map(({ r, x }, i) => {
    const diff = x ? x.qty_received - x.qty_invoice : 0;
    const inv = (docBy[r.id] || []).filter((d) => d.doc_type === "surat_jalan");
    return [String(i + 1), fmtDate(r.receipt_date), `<b>${esc(r.brand)}</b>`, x ? esc(x.item_name) : '<span class="muted">(belum ada rincian)</span>', x ? esc(x.category) || "-" : "-", x ? esc(x.size) || "-" : "-",
      kindBadge(r.kind), { h: x ? String(x.qty_invoice) : "-", c: "right" }, { h: x ? String(x.qty_received) : "-", c: "right" },
      { h: x ? (diff ? `<span class="badge dark">${diff > 0 ? "+" : ""}${diff}</span>` : "0") : "-", c: "right" }, x ? esc(x.note) || "-" : "-",
      { h: x && x.defect_qty ? `<span class="badge line">${x.defect_qty}</span>` : "0", c: "right" }, esc(r.pic) || "-",
      `${esc(r.invoice_no) || "-"}${inv.length ? ` <button class="btn small" data-inv="${inv[0].id}" title="Lihat foto invoice">Lihat</button>` : ""}`,
      (r.stage === "po" ? '<span class="badge line">PO</span>' : r.stock_posted ? '<span class="badge dark">Done</span>' : '<span class="badge dash">Pending</span>') + (owner ? ` <span class="badge ${payStatus(Calc.actualAmount(r), paid[r.id] || 0).cls}">${payStatus(Calc.actualAmount(r), paid[r.id] || 0).label}</span>` : ""),
      `<button class="btn small" data-open="${r.id}">Buka</button>`];
  });

  const filters = [["all", "Semua"], ["po", "PO (belum datang)"], ["pending", "Pending"], ["done", "Done"], ["selisih", "Ada selisih"], ...(owner ? [["dp", "Masih DP"], ["belum_lunas", "Belum lunas"]] : [])];
  const totals = { sj: 0, rc: 0, df: 0 };
  shown.forEach(({ x }) => { if (x) { totals.sj += x.qty_invoice; totals.rc += x.qty_received; totals.df += x.defect_qty || 0; } });
  $("#main").innerHTML = `
    <div class="row between mb">
      <div class="row">${seg(filters, stF, "data-filter")}${seg([["all", "Semua jenis"], ...Object.entries(KINDS).map(([k, v]) => [k, v.label])], kindF, "data-kind")}</div>
      <div class="row">${pdfBtn()}<button class="btn dark" id="btn-new">+ Catat PO / kedatangan</button></div>
    </div>
    <div class="row mb no-print">
      <label style="margin:0">Bulan <input type="month" id="rec-month" value="${month}"></label>
      <label style="margin:0;flex:1;min-width:200px">Cari <input id="rec-q" value="${esc(state.recQ || "")}" placeholder="Ketik brand, nama produk, invoice, atau PIC"></label>
    </div>
    ${card(`Kedatangan Barang (${shown.length}${rows.length > shown.length ? " dari " + rows.length : ""} baris)`, `Total Qty Surat Jalan ${totals.sj} · Diterima ${totals.rc} · Defect ${totals.df}. Pending = belum diinput ke stok sistem; buka barisnya lalu tekan "Masukkan ke stok".`,
      tbl(cols, tableRows, { empty: "Tidak ada data." }))}`;

  bindSeg("recFilter", () => go("barang"), "data-filter");
  bindSeg("recKind", () => go("barang"), "data-kind");
  $("#rec-month").addEventListener("change", (e) => { state.recMonth = e.target.value; go("barang"); });
  let t; $("#rec-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.recQ = e.target.value; go("barang"); setTimeout(() => { const el = $("#rec-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 60); }, 450); });
  $("#btn-new").addEventListener("click", () => { state.recView = "new"; go("barang"); });
  $("#btn-pdf").addEventListener("click", () => printDoc("Form Receiving", month ? monthLabel(month) : "Semua tanggal", cols.filter((c) => c.h).map((c) => ({ h: c.h, cls: c.cls })),
    shown.map(({ r, x }, i) => [i + 1, fmtDate(r.receipt_date), r.brand, x ? x.item_name : "-", x ? x.category || "-" : "-", x ? x.size || "-" : "-", (KINDS[r.kind] || {}).label, x ? x.qty_invoice : "-", x ? x.qty_received : "-", x ? x.qty_received - x.qty_invoice : "-", x ? x.note || "-" : "-", x ? x.defect_qty || 0 : "-", r.pic || "-", r.invoice_no || "-", r.stock_posted ? "Done" : "Pending"])));
  $$("[data-open]").forEach((b) => b.addEventListener("click", () => { state.recView = b.dataset.open; go("barang"); }));
  $$("[data-inv]").forEach((b) => b.addEventListener("click", () => safe(() => viewDocument(docs.find((d) => d.id === b.dataset.inv).file_path))));
}

/* ---------- Form: tambah / ubah satu kedatangan ---------- */
const itemCols = (owner) => [
  { h: "Nama / Kode Produk", cls: "wrap" }, { h: "Kategori" }, { h: "Size" },
  { h: "Qty Surat Jalan", cls: "right" }, { h: "Qty Diterima", cls: "right" }, { h: "Selisih", cls: "right" }, { h: "Defect", cls: "right" },
  ...(owner ? [{ h: "Harga modal", cls: "right" }, { h: "Harga jual", cls: "right" }] : []),
  { h: "Keterangan", cls: "wrap" }, { h: "" },
];
const itemCells = (it = {}, owner = false, lock = false) => {
  const d = lock ? "disabled" : "";
  return [
    `<input class="it-name" value="${esc(it.item_name)}" placeholder="Isi nama atau kode produk" ${d}>
     <input type="hidden" class="it-item" value="${esc(it.item_id || "")}"><input type="hidden" class="it-color" value="${esc(it.color || "")}">${owner ? "" : `<input type="hidden" class="it-cost" value="${it.unit_cost ?? ""}"><input type="hidden" class="it-price" value="${it.sell_price ?? ""}">`}`,
    `<input class="it-cat" list="cat-list" value="${esc(it.category)}" placeholder="Pilih / ketik kategori" style="min-width:120px" ${d}>`,
    `<input class="it-size" value="${esc(it.size)}" placeholder="Isi size" style="min-width:76px" ${d}>`,
    `<input class="it-qi" type="number" inputmode="numeric" min="0" step="1" value="${it.qty_invoice ?? ""}" placeholder="0" style="min-width:70px" ${d}>`,
    `<input class="it-qr" type="number" inputmode="numeric" min="0" step="1" value="${it.qty_received ?? ""}" placeholder="0" style="min-width:70px" ${d}>`,
    `<b class="it-diff">0</b>`,
    `<input class="it-df" type="number" inputmode="numeric" min="0" step="1" value="${it.defect_qty || ""}" placeholder="0" style="min-width:64px" ${d}>`,
    ...(owner ? [
      `<input class="it-cost" type="number" inputmode="numeric" min="0" step="any" value="${it.unit_cost ?? ""}" placeholder="0" style="min-width:96px" ${d}>`,
      `<input class="it-price" type="number" inputmode="numeric" min="0" step="any" value="${it.sell_price ?? ""}" placeholder="0" style="min-width:96px" ${d}>`,
    ] : []),
    `<input class="it-note" value="${esc(it.note)}" placeholder="Isi keterangan (opsional)" ${d}>`,
    lock ? "" : `<div class="row"><button type="button" class="btn small" data-act="dup" title="Duplikat baris (untuk size lain)">Duplikat</button><button type="button" class="btn small danger" data-act="del">Hapus</button></div>`,
  ];
};

async function recForm(id) {
  const owner = isOwner(), isNew = id === "new";
  let r = { receipt_date: today(), stage: "datang", po_no: "", po_date: "", eta_date: "", kind: "restock", brand: "", invoice_no: "", delivery_note_no: "", invoice_amount: 0, actual_amount: null, stock_posted: false, notes: "", pic: me.full_name || me.username || "" };
  let items = [], docs = [], pays = [], accounts = [];
  if (!isNew) {
    const reqs = [
      sb.from("goods_receipts").select("*").eq("id", id).single(),
      sb.from("goods_receipt_items").select("*").eq("receipt_id", id).order("sort"),
      sb.from("documents").select("*").eq("receipt_id", id).order("created_at"),
    ];
    if (owner) reqs.push(sb.from("receipt_payments").select("*").eq("receipt_id", id).order("pay_date"), sb.from("cash_accounts").select("*").eq("active", true).order("sort"));
    const res = (await Promise.all(reqs)).map(unwrap);
    [r, items, docs] = res;
    if (owner) { pays = res[3]; accounts = res[4]; }
  }
  if (!r.stage) r.stage = "datang";
  const lock = !!r.stock_posted;           // setelah masuk stok, rincian dikunci
  const ITEM_COLS = itemCols(owner);

  const header = `<form id="rec-form">
    <div class="kind-pick">${Object.entries(KINDS).map(([k, v]) => `<label class="kp ${v.cls} ${r.kind === k ? "on" : ""}"><input type="radio" name="kind" value="${k}" ${r.kind === k ? "checked" : ""}><span><b>${v.label}</b><small>${v.hint}</small></span></label>`).join("")}</div>
    <div class="kind-pick" id="stage-pick">${[["po", "PO", "Sudah dipesan, barang belum datang"], ["datang", "Sudah datang", "Barang sudah diterima"]].map(([k, t, d]) => `<label class="kp ${r.stage === k ? "on" : ""}"><input type="radio" name="stage" value="${k}" ${r.stage === k ? "checked" : ""}><span><b>${t}</b><small>${d}</small></span></label>`).join("")}</div>
    <div class="fgrid">
      <label class="po-only">No. PO <input name="po_no" value="${esc(r.po_no)}" placeholder="Isi nomor PO"></label>
      <label class="po-only">Tanggal PO <input type="date" name="po_date" value="${r.po_date || ""}"></label>
      <label class="po-only">Estimasi barang datang <input type="date" name="eta_date" value="${r.eta_date || ""}"></label>
      <label><span id="lbl-date">Tanggal datang</span> <input type="date" name="receipt_date" value="${r.receipt_date}" required></label>
      <label>Brand / merch band <input name="brand" value="${esc(r.brand)}" required placeholder="Isi nama brand atau merch band"></label>
      <label>PIC (penerima) <input name="pic" value="${esc(r.pic)}" placeholder="Isi nama penerima"></label>
      <label>No. invoice <input name="invoice_no" value="${esc(r.invoice_no)}" placeholder="Isi nomor invoice dari brand"></label>
      <label>No. surat jalan <input name="delivery_note_no" value="${esc(r.delivery_note_no)}" placeholder="Isi nomor surat jalan (opsional)"></label>
      <label>Nilai PO / invoice (Rp) <input type="number" inputmode="decimal" name="invoice_amount" min="0" step="any" value="${r.invoice_amount ?? 0}" required></label>
      ${owner ? `<label>Jatuh tempo pembayaran <input type="date" name="due_date" value="${r.due_date || ""}"></label>` : ""}
      <label>Nilai sebenarnya (Rp) <input type="number" inputmode="decimal" name="actual_amount" min="0" step="any" value="${r.actual_amount ?? ""}" placeholder="Kosong = sama dengan invoice"></label>
      <label class="full">Keterangan umum <textarea name="notes" rows="2" placeholder="Isi catatan bila ada">${esc(r.notes)}</textarea></label>
      <p class="small muted full" id="kind-note"></p>
    </div>
  </form>`;

  const itemsHtml = `${lock ? `<div class="note">Rincian dikunci karena <b>sudah masuk stok sistem</b>${r.stock_posted_at ? " pada " + fmtDate(r.stock_posted_at.slice(0, 10)) : ""}. ${owner ? "Untuk mengubah, tekan <b>Batalkan posting stok</b> di bawah." : "Minta Owner membatalkan posting bila ada yang salah."}</div>` : ""}
    <datalist id="cat-list">${CATEGORIES.map((c) => `<option value="${c}">`).join("")}</datalist>
    ${tbl(ITEM_COLS, (items.length ? items : [{}]).map((x) => itemCells(x, owner, lock)), { bodyId: "items-body" })}
    <div class="row between mt">
      ${lock ? "<span></span>" : '<button type="button" class="btn small" id="btn-addrow">+ Tambah baris</button>'}
      <div class="small"><b>Surat jalan <span id="tot-i">0</span></b> · <b>Diterima <span id="tot-r">0</span></b> · <b>Defect <span id="tot-f">0</span></b> · <span id="tot-d"></span></div>
    </div>
    <p class="muted small">Satu baris = satu produk + satu size. Untuk size lain tekan <b>Duplikat</b>. Selisih dihitung otomatis (diterima − surat jalan). Yang masuk stok = diterima − defect.${owner ? " Harga modal dan harga jual dipakai saat masuk stok (kosong = tidak diubah)." : ""}</p>`;

  /* invoice brand + bukti transaksi: satu kartu, satu tombol simpan */
  const typesAllowed = owner ? ["surat_jalan", "bukti_bayar"] : ["surat_jalan"];
  const docLabel = { surat_jalan: "Invoice brand", bukti_bayar: "Bukti transaksi" };
  const docsCard = card("Invoice brand & bukti transaksi", "Foto atau PDF, maks 10 MB per file. Boleh lebih dari satu file. Tersimpan saat menekan tombol Simpan",
    `${docs.length ? tbl([{ h: "Jenis" }, { h: "Tanggal" }, { h: "File", cls: "wrap" }, { h: "" }],
      docs.map((d) => [`<span class="badge ${d.doc_type === "surat_jalan" ? "dark" : "line"}">${docLabel[d.doc_type] || "Dokumen"}</span>`, fmtDate(d.doc_date), esc(d.file_name),
        `<div class="row"><button type="button" class="btn small" data-view="${d.id}">Lihat</button>${owner ? `<button type="button" class="btn small danger" data-deldoc="${d.id}">Hapus</button>` : ""}</div>`])) : ""}
    <div class="fgrid mt">
      <label>Foto / PDF invoice dari brand <input type="file" id="f-inv" accept="image/*,application/pdf" multiple></label>
      ${owner ? `<label>Foto / PDF bukti transaksi (transfer / bayar) <input type="file" id="f-pay" accept="image/*,application/pdf" multiple></label>` : ""}
    </div><p class="muted small">Boleh dikosongkan dan diunggah nanti.</p>`);

  let stockCard = "";
  if (!isNew && r.stage === "po") {
    stockCard = card("Status input sistem", "", `<div class="note"><span class="badge dash">PO</span> Barang belum datang. Saat barang tiba, ubah tahap di atas menjadi <b>Sudah datang</b>, isi qty diterima, simpan, lalu masukkan ke stok.</div>`);
  } else if (!isNew) {
    const pcs = items.reduce((a, x) => a + Math.max(0, (x.qty_received || 0) - (x.defect_qty || 0)), 0);
    stockCard = card("Status input sistem", "Barang yang diterima (dikurangi defect) masuk ke stok, lalu bisa dijual di Kasir", r.stock_posted
      ? `<div class="row between"><div><span class="badge dark">Done</span> <span class="muted small">${r.stock_posted_at ? fmtDate(r.stock_posted_at.slice(0, 10)) : ""} · ${pcs} pcs masuk stok</span></div>
          ${isMgr() ? '<button class="btn danger" type="button" id="btn-unpost">Batalkan posting stok</button>' : ""}</div>`
      : `<div class="row between"><div class="small"><span class="badge dash">Pending</span> ${items.length ? `<b>${items.length}</b> baris, <b>${pcs}</b> pcs akan masuk stok. Barang yang belum ada di daftar dibuat otomatis.` : "Simpan rincian barang dulu."}<br><span class="muted">Pastikan rincian sudah benar dan sudah disimpan.</span></div>
          <button class="btn dark" type="button" id="btn-post" ${items.length && pcs ? "" : "disabled"}>Masukkan ke stok</button></div>`);
  }

  let payCard = "";
  if (owner && !isNew) {
    const due = Calc.actualAmount(r), paidSum = pays.reduce((s, p) => s + Number(p.amount), 0), rest = due - paidSum;
    const accName = (aid) => (accounts.find((a) => a.id === aid) || {}).name || "-";
    const st = payStatus(due, paidSum);
    const KIND_PAY = { dp: "DP", cicilan: "Cicilan", pelunasan: "Pelunasan" };
    const proofOf = (p) => docs.filter((d) => d.payment_id === p.id);
    payCard = card("Pembayaran ke brand / merch band", "DP atau cicilan boleh berkali-kali. Otomatis masuk Mutasi Kas & Bank dan tampil di Dashboard sebagai sisa pembayaran",
      `<div class="grid g3 mb">
        ${stat("Total PO / tagihan", rp(due), `<span class="badge ${st.cls}">${st.label}</span>`, "file")}${stat("Sudah dibayar", rp(paidSum), due ? Math.round((paidSum / due) * 100) + "% dari total" : "", "cash")}${stat("Sisa pembayaran", rp(Math.max(rest, 0)), rest <= 0.5 ? "<b>Lunas</b>" : "Belum lunas", "wallet")}
      </div>
      ${tbl([{ h: "Tanggal" }, { h: "Jenis" }, { h: "Rekening" }, { h: "Jumlah", cls: "right" }, { h: "Bukti" }, { h: "Catatan", cls: "wrap" }, { h: "" }],
        pays.map((p) => [fmtDate(p.pay_date), `<span class="badge ${p.pay_kind === "dp" ? "line" : "dark"}">${KIND_PAY[p.pay_kind] || "Cicilan"}</span>`, esc(accName(p.account_id)), rp(p.amount),
          proofOf(p).length ? proofOf(p).map((d) => `<button class="btn small" data-view="${d.id}" type="button">Lihat</button>`).join(" ") : '<span class="muted small">Belum ada</span>',
          esc(p.note), `<button class="btn small danger" data-delpay="${p.id}">Hapus</button>`]),
        { empty: "Belum ada pembayaran." })}
      <form id="pay-form" class="mt">
        <div class="fgrid">
          <label>Jenis pembayaran <select name="pay_kind"><option value="dp" ${paidSum <= 0 && rest > 0 ? "selected" : ""}>DP</option><option value="cicilan" ${paidSum > 0 && rest > 0 ? "selected" : ""}>Cicilan</option><option value="pelunasan">Pelunasan</option></select></label>
          <label>Tanggal bayar <input type="date" name="pay_date" value="${today()}" required></label>
          <label>Jumlah (Rp) <input type="number" inputmode="decimal" name="amount" min="1" step="any" value="${paidSum > 0 && rest > 0 ? Math.round(rest) : ""}" required placeholder="Isi jumlah yang dibayar"></label>
          <label>Dibayar dari rekening
            <select name="account_id" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${a.kind === "cash" ? "Kas" : "Bank"})</option>`).join("")}</select></label>
          <label>Catatan <input name="note" placeholder="Isi catatan (opsional)"></label>
          <label>Bukti transfer / bayar <input type="file" name="file" accept="image/*,application/pdf"></label>
        </div>
        <button class="btn dark" type="submit">Catat pembayaran</button>
      </form>`);
  }

  $("#main").innerHTML = `
    <div class="row between mb"><button class="btn" id="btn-back">← Kembali ke daftar</button><div class="row">
      ${!isNew && owner ? '<button class="btn danger" id="btn-delrec">Hapus kedatangan</button>' : ""}
      <button class="btn dark" id="btn-save">${isNew ? "Simpan" : "Simpan perubahan"}</button></div></div>
    ${card(isNew ? "PO / kedatangan baru" : "Data PO / kedatangan", "", header)}
    ${card("Rincian barang", "Nama/kode produk × size × qty", itemsHtml)}
    ${docsCard}
    ${stockCard}${payCard}`;

  const body = $("#items-body");
  const num = (v) => Math.max(0, parseInt(v, 10) || 0);
  const readRows = () =>
    $$("tr", body).map((tr) => ({
      item_name: $(".it-name", tr).value.trim(), category: $(".it-cat", tr).value.trim() || null, size: $(".it-size", tr).value.trim() || null,
      color: $(".it-color", tr).value.trim() || null,
      qty_invoice: num($(".it-qi", tr).value), qty_received: num($(".it-qr", tr).value), defect_qty: num($(".it-df", tr).value), note: $(".it-note", tr).value.trim() || null,
      unit_cost: $(".it-cost", tr).value === "" ? null : Number($(".it-cost", tr).value),
      sell_price: $(".it-price", tr).value === "" ? null : Number($(".it-price", tr).value),
      item_id: $(".it-item", tr).value || null,
    }));
  const recalc = () => {
    const rows = readRows();
    $$("tr", body).forEach((tr, i) => { const d = rows[i].qty_received - rows[i].qty_invoice; $(".it-diff", tr).textContent = (d > 0 ? "+" : "") + d; });
    const ti = rows.reduce((s, x) => s + x.qty_invoice, 0), tr = rows.reduce((s, x) => s + x.qty_received, 0), tf = rows.reduce((s, x) => s + x.defect_qty, 0);
    $("#tot-i").textContent = ti; $("#tot-r").textContent = tr; $("#tot-f").textContent = tf;
    $("#tot-d").textContent = ti === tr ? "Qty sesuai" : `Selisih ${tr - ti > 0 ? "+" : ""}${tr - ti} pcs`;
  };
  body.addEventListener("input", recalc);
  body.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const tr = b.closest("tr");
    if (b.dataset.act === "del") {
      if ($$("tr", body).length > 1) tr.remove();
      else $$("input:not([type=hidden])", tr).forEach((i) => (i.value = ""));
    } else {
      const v = readRows()[$$("tr", body).indexOf(tr)];
      tr.insertAdjacentHTML("afterend", trHtml(ITEM_COLS, itemCells({ ...v, item_id: null, size: "", qty_invoice: "", qty_received: "", defect_qty: "" }, owner, false)));
    }
    recalc();
  });
  $("#btn-addrow")?.addEventListener("click", () => { body.insertAdjacentHTML("beforeend", trHtml(ITEM_COLS, itemCells({}, owner, false))); recalc(); });
  recalc();

  const kindNote = () => {
    const k = $('#rec-form [name="kind"]:checked').value;
    $$("#rec-form .kp").forEach((l) => l.classList.toggle("on", l.querySelector("input").checked));
    $("#kind-note").textContent = k === "replacement" ? "Barang pengganti biasanya tidak ditagih: isi nilai invoice dan nilai sebenarnya Rp 0 agar tidak menambah utang." : k === "new" ? "Isi harga modal dan harga jual agar barang baru siap dijual di Kasir." : "Restock menambah stok artikel yang sudah ada.";
  };
  $$('#rec-form [name="kind"]').forEach((i) => i.addEventListener("change", kindNote));
  kindNote();
  const stageSync = () => {
    const po = $('#rec-form [name="stage"]:checked').value === "po";
    $$("#stage-pick .kp").forEach((l) => l.classList.toggle("on", l.querySelector("input").checked));
    $$("#rec-form .po-only").forEach((l) => l.classList.toggle("hidden", !po));
    $("#lbl-date").textContent = po ? "Tanggal (isi tanggal PO atau perkiraan)" : "Tanggal datang";
  };
  $$('#rec-form [name="stage"]').forEach((i) => i.addEventListener("change", stageSync));
  stageSync();

  $("#btn-post")?.addEventListener("click", () => {
    if (!confirm("Masukkan barang diterima (dikurangi defect) ke stok sistem? Pastikan rincian sudah benar.")) return;
    safe(async () => { const n = unwrap(await sb.rpc("post_receipt_to_stock", { p_receipt: id })); toast(`${n} baris masuk ke stok`); go("barang"); });
  });
  $("#btn-unpost")?.addEventListener("click", () => {
    if (!confirm("Batalkan posting? Stok yang masuk dari kedatangan ini dikurangi kembali.")) return;
    safe(async () => { unwrap(await sb.rpc("unpost_receipt_stock", { p_receipt: id })); toast("Posting stok dibatalkan"); go("barang"); });
  });
  $("#btn-back").addEventListener("click", () => { state.recView = null; go("barang"); });

  $("#btn-save").addEventListener("click", () =>
    safe(async () => {
      const form = $("#rec-form");
      if (!form.reportValidity()) return;
      const f = new FormData(form);
      const actualRaw = f.get("actual_amount");
      const head = {
        receipt_date: f.get("receipt_date"), kind: f.get("kind"), stage: f.get("stage"),
        po_no: f.get("po_no").trim() || null, po_date: f.get("po_date") || null, eta_date: f.get("eta_date") || null, brand: f.get("brand").trim(), pic: f.get("pic").trim() || null,
        invoice_no: f.get("invoice_no").trim() || null, delivery_note_no: f.get("delivery_note_no").trim() || null,
        invoice_amount: Number(f.get("invoice_amount") || 0), actual_amount: actualRaw === "" ? null : Number(actualRaw),
        notes: f.get("notes").trim() || null,
        ...(owner ? { due_date: f.get("due_date") || null } : {}),
      };
      const rows = readRows().filter((x) => x.item_name);
      const bad = rows.find((x) => x.defect_qty > x.qty_received);
      if (bad) throw new Error(`"${bad.item_name}": jumlah defect tidak boleh melebihi qty diterima`);
      let rid = id;
      if (isNew) rid = unwrap(await sb.from("goods_receipts").insert(head).select().single()).id;
      else unwrap(await sb.from("goods_receipts").update(head).eq("id", id));
      if (!lock) {
        if (rows.length) unwrap(await sb.from("goods_receipt_items").insert(rows.map((x, i) => ({ ...x, receipt_id: rid, sort: i }))));
        if (items.length) unwrap(await sb.from("goods_receipt_items").delete().in("id", items.map((x) => x.id)));
      }
      // file: invoice brand & bukti transaksi (opsional)
      const files = [["surat_jalan", $("#f-inv")], ["bukti_bayar", $("#f-pay")]];
      const fails = [];
      for (const [type, inp] of files) {
        if (!inp) continue;
        for (const file of Array.from(inp.files || [])) {
          try { await uploadDocument({ type, date: head.receipt_date, receiptId: rid, note: null, file }); }
          catch (e) { fails.push(`${file.name}: ${e.message}`); }
        }
      }
      if (fails.length) toast("Data tersimpan, tetapi file gagal diunggah: " + fails.join("; "), true);
      else toast("Kedatangan disimpan");
      state.recView = rid;
      go("barang");
    })
  );

  $("#btn-delrec")?.addEventListener("click", () => {
    if (!confirm("Hapus kedatangan ini beserta rincian dan pembayarannya?")) return;
    safe(async () => { unwrap(await sb.from("goods_receipts").delete().eq("id", id)); state.recView = null; toast("Kedatangan dihapus"); go("barang"); });
  });

  const pf = $("#pay-form");
  if (pf) pf.addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(pf);
      const pay = unwrap(await sb.from("receipt_payments").insert({ receipt_id: id, pay_date: f.get("pay_date"), pay_kind: f.get("pay_kind"), amount: Number(f.get("amount")), account_id: f.get("account_id"), note: f.get("note").trim() || null }).select().single());
      const file = f.get("file");
      if (file && file.size) {
        try { await uploadDocument({ type: "bukti_bayar", date: f.get("pay_date"), receiptId: id, paymentId: pay.id, note: null, file }); }
        catch (err) { toast("Pembayaran tersimpan, tetapi bukti gagal diunggah: " + err.message, true); go("barang"); return; }
      }
      toast("Pembayaran dicatat");
      go("barang");
    });
  });
  $$("[data-delpay]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus pembayaran ini?")) return;
    safe(async () => { unwrap(await sb.from("receipt_payments").delete().eq("id", b.dataset.delpay)); go("barang"); });
  }));
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => safe(() => viewDocument(docs.find((x) => x.id === b.dataset.view).file_path))));
  $$("[data-deldoc]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus dokumen ini beserta filenya?")) return;
    safe(async () => { await deleteDocument(docs.find((x) => x.id === b.dataset.deldoc)); toast("Dokumen dihapus"); go("barang"); });
  }));
}
