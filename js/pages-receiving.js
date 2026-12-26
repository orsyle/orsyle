/* =====================================================================
   FORM RECEIVING (kedatangan barang) - mengikuti file FORM_RECEIVING.xlsx
   Kolom: No, Tanggal, Brand, Nama/Kode Produk, Kategori, Size, Jenis Kedatangan,
          Qty Surat Jalan, Qty Diterima, Selisih, Keterangan, Defect, PIC, Invoice, Status Input Sistem
   Invoice brand & bukti transaksi diunggah di form yang sama (tidak ada menu bukti terpisah).
   Barang masuk stok = Qty Diterima - Defect.
   ===================================================================== */
const BASE_CATS = ["Tees", "Footwear", "Watches", "Hoodie&Jacket", "Bag", "Shirt", "Pants", "Accesories", "Headwear", "Vinyl"];
// Merchandise Band bisa diperinci: "Merchandise Band - Tees", dst. Kategori lain boleh diketik sendiri
const CATEGORIES = [...BASE_CATS, "MerchandiseBand", ...BASE_CATS.filter((c) => c !== "Vinyl").map((c) => "Merchandise Band - " + c)];
const catDatalist = () => `<datalist id="cat-list">${CATEGORIES.map((c) => `<option value="${c}">`).join("")}</datalist>`;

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

/* ---------- Daftar: satu baris = satu PO / kedatangan ---------- */
async function recList() {
  const owner = isOwner();
  const [receipts, items, pays = []] = await Promise.all([
    fetchAll(() => sb.from("goods_receipts").select("*").order("receipt_date", { ascending: false })),
    fetchAll(() => sb.from("goods_receipt_items").select("receipt_id, item_name, qty_received, defect_qty")),
    ...(owner ? [sb.from("receipt_payments").select("receipt_id, amount").then(unwrap)] : []),
  ]);
  const paid = {};
  pays.forEach((p) => (paid[p.receipt_id] = (paid[p.receipt_id] || 0) + Number(p.amount)));
  const linesBy = {};
  items.forEach((x) => ((linesBy[x.receipt_id] = linesBy[x.receipt_id] || []).push(x)));

  const month = state.recMonth || "";
  const f = ["all", "po", "pending", "done", "belum_lunas"].includes(state.recFilter) ? state.recFilter : "all";
  const q = (state.recQ || "").trim().toLowerCase();

  const list = receipts.filter((r) => {
    if (month && !String(r.receipt_date).startsWith(month)) return false;
    if (f === "po" && r.stage !== "po") return false;
    if (f === "pending" && (r.stock_posted || r.stage === "po")) return false;
    if (f === "done" && !r.stock_posted) return false;
    if (f === "belum_lunas" && !(owner && (paid[r.id] || 0) + 0.5 < Calc.actualAmount(r))) return false;
    if (q) {
      const names = (linesBy[r.id] || []).map((x) => x.item_name).join(" ");
      if (!`${r.brand} ${r.po_no || ""} ${r.invoice_no || ""} ${names}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const cols = [{ h: "Tanggal" }, { h: "Brand / merch band" }, { h: "No. PO / invoice" }, { h: "Barang", cls: "hide-md" }, { h: "Status" },
    ...(owner ? [{ h: "Total tagihan", cls: "right" }, { h: "Pembayaran" }] : []), { h: "" }];
  const stBadge = (r) => (r.stage === "po" ? '<span class="badge line">PO (belum datang)</span>' : r.stock_posted ? '<span class="badge dark">Sudah masuk stok</span>' : '<span class="badge dash">Belum masuk stok</span>');
  const shown = list.slice(0, 300);
  const info = (r) => { const ls = linesBy[r.id] || []; const pcs = ls.reduce((a, x) => a + Math.max(0, (x.qty_received || 0) - (x.defect_qty || 0)), 0); return ls.length ? `${ls.length} baris · ${pcs} pcs` : "-"; };
  const tableRows = shown.map((r) => {
    const due = Calc.actualAmount(r), ps = payStatus(due, paid[r.id] || 0);
    return [fmtDate(r.receipt_date), `<b>${esc(r.brand)}</b>`, esc(r.po_no || r.invoice_no) || "-", info(r), stBadge(r),
      ...(owner ? [{ h: rp(due), c: "right" }, `<span class="badge ${ps.cls}">${ps.label}</span>`] : []),
      `<button class="btn small" data-open="${r.id}">Buka</button>`];
  });

  const filters = [["all", "Semua"], ["po", "PO"], ["pending", "Belum masuk stok"], ["done", "Sudah masuk stok"], ...(owner ? [["belum_lunas", "Belum lunas"]] : [])];
  $("#main").innerHTML = `
    <div class="row between mb">
      <div class="row">${seg(filters, f, "data-filter")}</div>
      <div class="row">${pdfBtn()}<button class="btn dark" id="btn-new">+ Catat PO / barang datang</button></div>
    </div>
    <div class="row mb no-print">
      <label style="margin:0">Bulan <input type="month" id="rec-month" value="${month}"></label>
      <label style="margin:0;flex:1;min-width:200px">Cari <input id="rec-q" value="${esc(state.recQ || "")}" placeholder="Ketik brand, nama barang, atau nomor"></label>
    </div>
    ${card(`PO & Barang Datang (${shown.length}${list.length > shown.length ? " dari " + list.length : ""})`, "Barang yang sudah datang otomatis menambah stok. Tekan Buka untuk melihat atau mengubah.", tbl(cols, tableRows, { empty: "Belum ada data." }))}`;

  bindSeg("recFilter", () => go("barang"), "data-filter");
  $("#rec-month").addEventListener("change", (e) => { state.recMonth = e.target.value; go("barang"); });
  let t; $("#rec-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.recQ = e.target.value; go("barang"); setTimeout(() => { const el = $("#rec-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 60); }, 450); });
  $("#btn-new").addEventListener("click", () => { state.recView = "new"; go("barang"); });
  $("#btn-pdf").addEventListener("click", () => printDoc("PO & Barang Datang", month ? monthLabel(month) : "Semua tanggal", cols.filter((c) => c.h).map((c) => ({ h: c.h, cls: c.cls })),
    shown.map((r) => { const due = Calc.actualAmount(r), ps = payStatus(due, paid[r.id] || 0);
      return [fmtDate(r.receipt_date), r.brand, r.po_no || r.invoice_no || "-", info(r), r.stage === "po" ? "PO" : r.stock_posted ? "Sudah masuk stok" : "Belum masuk stok", ...(owner ? [rp(due), ps.label] : [])]; })));
  $$("[data-open]").forEach((b) => b.addEventListener("click", () => { state.recView = b.dataset.open; go("barang"); }));
}

/* ---------- Form: tambah / ubah satu PO / kedatangan ---------- */
/* kolom utama: Nama, Warna, Size, Qty (+ harga). Kolom .x-col disembunyikan sampai "Detail lain" dicentang */
const itemCols = (owner) => [
  { h: "Nama barang", cls: "wrap" }, { h: "Foto" }, { h: "Warna" }, { h: "Size" }, { h: "Jumlah" },
  ...(owner ? [{ h: "Harga jual", cls: "right" }, { h: "Diskon (%)", cls: "right" }, { h: "Harga modal", cls: "right" }] : []),
  { h: "Kategori", cls: "x-col" }, { h: "Qty surat jalan", cls: "x-col right" }, { h: "Selisih", cls: "x-col right" }, { h: "Defect", cls: "x-col right" }, { h: "Keterangan", cls: "x-col wrap" },
  { h: "" },
];
const itemCells = (it = {}, owner = false, lock = false) => {
  const d = lock ? "disabled" : "";
  return [
    `<input class="it-name" value="${esc(it.item_name)}" placeholder="Nama barang" ${d}>
     <input type="hidden" class="it-item" value="${esc(it.item_id || "")}">${owner ? "" : `<input type="hidden" class="it-cost" value="${it.unit_cost ?? ""}"><input type="hidden" class="it-price" value="${it.sell_price ?? ""}">`}`,
    `<input type="hidden" class="it-pp" value="${esc(it.photo_path || "")}">${lock
      ? `<div class="ph-box ${it.photo_path ? "has" : ""}"><img class="ph-thumb" ${it.photo_path ? `src="${esc(photoUrl(it.photo_path))}"` : "hidden"} alt=""></div>`
      : `<label class="ph-box ${it.photo_path ? "has" : ""}" title="Tekan untuk memilih foto barang"><img class="ph-thumb" ${it.photo_path ? `src="${esc(photoUrl(it.photo_path))}"` : "hidden"} alt=""><span class="ph-plus"><b>+</b><small>Foto</small></span><input type="file" accept="image/*" class="it-photo vh" data-noenh></label>`}`,
    `<input class="it-color" value="${esc(it.color)}" placeholder="Warna" style="min-width:90px" ${d}>`,
    `<input class="it-size" value="${esc(it.size)}" placeholder="Size" style="min-width:64px" ${d}>`,
    `<input class="it-qr" type="number" inputmode="numeric" min="0" step="1" value="${it.qty_received ?? ""}" placeholder="0" style="min-width:70px" ${d}>`,
    ...(owner ? [
      `<input class="it-price" type="number" inputmode="numeric" min="0" step="any" value="${it.sell_price ?? ""}" placeholder="0" style="min-width:120px" ${d}>`,
      `<input class="it-disc" type="number" inputmode="decimal" min="0" max="100" step="any" value="${it.sell_price && it.unit_cost != null && it.unit_cost !== "" ? discOf(it.sell_price, it.unit_cost) : ""}" placeholder="%" style="min-width:76px" title="Diskon dari harga jual. Harga modal otomatis terisi" ${d}>`,
      `<input class="it-cost" type="number" inputmode="numeric" min="0" step="any" value="${it.unit_cost ?? ""}" placeholder="0" style="min-width:120px" ${d}>`,
    ] : []),
    `<input class="it-cat" list="cat-list" value="${esc(it.category)}" placeholder="Pilih / isi" style="min-width:150px" ${d}>`,
    `<input class="it-qi" type="number" inputmode="numeric" min="0" step="1" value="${it.qty_invoice ?? ""}" placeholder="sama" style="min-width:70px" ${d}>`,
    `<b class="it-diff">0</b>`,
    `<input class="it-df" type="number" inputmode="numeric" min="0" step="1" value="${it.defect_qty || ""}" placeholder="0" style="min-width:64px" ${d}>`,
    `<input class="it-note" value="${esc(it.note)}" placeholder="Keterangan" ${d}>`,
    lock ? "" : `<div class="row"><button type="button" class="btn small" data-act="dup" title="Duplikat baris (untuk size lain)">Duplikat</button><button type="button" class="btn small danger" data-act="del">Hapus</button></div>`,
  ];
};

/* bukti ongkir: nota/resi (note "ongkir") dan bukti transfer ongkir (note "ongkir_tf") */
function uploadFreightProofs(rid, trxId, date, ref, nota, tf, fails) {
  const jobs = [];
  for (const [list, type, note, nm] of [[nota, "surat_jalan", "ongkir", "Bukti ongkir"], [tf, "bukti_bayar", "ongkir_tf", "Bukti transfer ongkir"]]) {
    list.forEach((file, k) => jobs.push(uploadDocument({ type, date, receiptId: rid, trxId, note, file, label: `${nm} ${ref} ${date}`, n: k + 1, total: list.length }).catch((e) => fails.push(`${file.name}: ${e.message}`))));
  }
  return Promise.all(jobs);
}

async function recForm(id) {
  const owner = isOwner(), isNew = id === "new";
  let r = { receipt_date: today(), stage: "datang", po_no: "", po_date: "", eta_date: "", kind: "restock", brand: "", invoice_no: "", delivery_note_no: "", invoice_amount: 0, actual_amount: null, stock_posted: false, notes: "", pic: me.full_name || me.username || "" };
  let items = [], docs = [], pays = [], accounts = [], freights = [];
  if (!isNew) {
    const reqs = [
      sb.from("goods_receipts").select("*").eq("id", id).single(),
      sb.from("goods_receipt_items").select("*").eq("receipt_id", id).order("sort"),
      sb.from("documents").select("*").eq("receipt_id", id).order("created_at"),
    ];
    if (owner) reqs.push(sb.from("receipt_payments").select("*").eq("receipt_id", id).order("pay_date"), sb.from("cash_accounts").select("*").eq("active", true).order("sort"), sb.from("transactions").select("*").eq("receipt_id", id).order("trx_date"));
    const res = (await Promise.all(reqs)).map(unwrap);
    [r, items, docs] = res;
    if (owner) { pays = res[3]; accounts = res[4]; freights = res[5]; }
  } else if (owner) {
    accounts = unwrap(await sb.from("cash_accounts").select("*").eq("active", true).order("sort"));
  }
  if (!r.stage) r.stage = "datang";
  const lock = !!r.stock_posted;           // setelah masuk stok, rincian dikunci
  const ITEM_COLS = itemCols(owner);

  const header = `<form id="rec-form">
    <div class="kind-pick two" id="stage-pick">${[["po", "PO", "Sudah dipesan, barang belum datang"], ["datang", "Sudah datang", "Barang sudah diterima, stok otomatis bertambah"]].map(([k, t, d]) => `<label class="kp ${r.stage === k ? "on" : ""}"><input type="radio" name="stage" value="${k}" ${r.stage === k ? "checked" : ""}><span><b>${t}</b><small>${d}</small></span></label>`).join("")}</div>
    <div class="fgrid">
      <label>Brand / merch band <input name="brand" value="${esc(r.brand)}" required placeholder="Isi nama brand atau merch band"></label>
      <label><span id="lbl-date">Tanggal datang</span> <input type="date" name="receipt_date" value="${r.receipt_date}" required></label>
      <label>No. PO / invoice <input name="invoice_no" value="${esc(r.invoice_no || r.po_no || "")}" placeholder="Isi nomor PO atau invoice"></label>
      <label>Total tagihan (Rp) <input type="number" inputmode="decimal" name="invoice_amount" min="0" step="any" value="${r.invoice_amount ?? 0}" required></label>
    </div>
    <details class="more" ${r.pic && r.pic !== (me.full_name || me.username) || r.po_date || r.eta_date || r.delivery_note_no || r.notes || r.due_date || r.actual_amount != null || (r.kind && r.kind !== "restock") ? "open" : ""}>
      <summary>Detail lain (opsional)</summary>
      <div class="fgrid mt">
        <label>Jenis <select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${r.kind === k ? "selected" : ""}>${v.label}</option>`).join("")}</select></label>
        <label>PIC (penerima) <input name="pic" value="${esc(r.pic)}" placeholder="Isi nama penerima"></label>
        <label class="po-only">Tanggal PO <input type="date" name="po_date" value="${r.po_date || ""}"></label>
        <label class="po-only">Estimasi barang datang <input type="date" name="eta_date" value="${r.eta_date || ""}"></label>
        <label>No. surat jalan <input name="delivery_note_no" value="${esc(r.delivery_note_no)}" placeholder="Opsional"></label>
        ${owner ? `<label>Jatuh tempo pembayaran <input type="date" name="due_date" value="${r.due_date || ""}"></label>` : ""}
        <label>Nilai sebenarnya (Rp) <input type="number" inputmode="decimal" name="actual_amount" min="0" step="any" value="${r.actual_amount ?? ""}" placeholder="Kosongkan bila sama"></label>
        <label class="full">Keterangan <textarea name="notes" rows="2" placeholder="Isi catatan bila ada">${esc(r.notes)}</textarea></label>
      </div>
    </details>
    <input type="hidden" name="po_no" value="${esc(r.po_no)}">
  </form>`;

  const itemsHtml = `${lock ? `<div class="note">Rincian dikunci karena <b>sudah masuk stok sistem</b>${r.stock_posted_at ? " pada " + fmtDate(r.stock_posted_at.slice(0, 10)) : ""}. ${owner ? "Untuk mengubah, tekan <b>Batalkan posting stok</b> di bawah." : "Minta Owner membatalkan posting bila ada yang salah."}</div>` : ""}
    <datalist id="cat-list">${CATEGORIES.map((c) => `<option value="${c}">`).join("")}</datalist>
    <label class="chk"><input type="checkbox" id="x-toggle"> Tampilkan kolom detail (kategori, qty surat jalan, defect, keterangan)</label>
    <div id="items-wrap" class="hide-x">${tbl(ITEM_COLS, (items.length ? items : [{}]).map((x) => itemCells(x, owner, lock)), { bodyId: "items-body" })}</div>
    <div class="row between mt">
      ${lock ? "<span></span>" : '<div class="row"><button type="button" class="btn small dark" id="btn-addgroup">+ Barang baru (foto + banyak size)</button><button type="button" class="btn small" id="btn-addrow">+ Tambah baris</button></div>'}
      <div class="small"><b>Total <span id="tot-r">0</span> pcs</b><span> · Surat jalan <span id="tot-i">0</span> · Defect <span id="tot-f">0</span> · <span id="tot-d"></span></span></div>
    </div>
    <p class="muted small">Satu baris = satu barang + satu warna + satu size. Untuk size lain tekan <b>Duplikat</b>. Barang yang sudah ada otomatis bertambah stoknya, barang baru otomatis dibuat.${owner ? " Harga modal dan harga jual kosong = tidak diubah." : ""}</p>`;

  /* invoice brand + bukti transaksi: satu kartu, satu tombol simpan */
  const typesAllowed = ["surat_jalan"];
  const docLabel = { surat_jalan: "Invoice brand", bukti_bayar: "Bukti transaksi" };
  const docsCard = card("Invoice brand & surat jalan", "Foto atau PDF, maks 10 MB per file. Boleh lebih dari satu file. Tersimpan saat menekan tombol Simpan. Bukti transfer diunggah di kartu Pembayaran",
    `${docs.length ? tbl([{ h: "Jenis" }, { h: "Tanggal" }, { h: "File", cls: "wrap" }, { h: "" }],
      docs.map((d) => [`<span class="badge ${d.doc_type === "surat_jalan" ? "dark" : "line"}">${d.note === "ongkir" ? "Bukti ongkir" : d.note === "ongkir_tf" ? "Transfer ongkir" : d.note === "surat_jalan_datang" ? "Surat jalan" : docLabel[d.doc_type] || "Dokumen"}</span>`, fmtDate(d.doc_date), esc(d.file_name),
        `<div class="row"><button type="button" class="btn small" data-view="${d.id}">Lihat</button>${owner ? `<button type="button" class="btn small danger" data-deldoc="${d.id}">Hapus</button>` : ""}</div>`])) : ""}
    <div class="fgrid mt">
      <label>Foto / PDF invoice dari brand <input type="file" id="f-inv" accept="image/*,application/pdf" multiple></label>
      <label>Foto / PDF surat jalan kedatangan barang <input type="file" id="f-sj" accept="image/*,application/pdf" multiple></label>
    </div><p class="muted small">Boleh dikosongkan dan diunggah nanti.</p>`);

  /* ongkir: satu kolom jumlah, satu pilihan rekening, satu bukti. Masuk otomatis ke kas & laporan */
  let freightCard = "";
  if (owner) {
    const accN = (aid) => (accounts.find((a) => a.id === aid) || {}).name || "-";
    const proofF = (t) => docs.filter((d) => d.trx_id === t.id);
    freightCard = card("Ongkir (opsional)", "Isi bila ada ongkos kirim dari brand. Otomatis tercatat sebagai pengeluaran di Mutasi Kas & Bank dan laporan",
      `${freights.length ? tbl([{ h: "Tanggal" }, { h: "Ongkir", cls: "right" }, { h: "Rekening" }, { h: "Bukti" }, { h: "" }],
        freights.map((t) => [fmtDate(t.trx_date), rp(t.amount), esc(accN(t.account_id)),
          proofF(t).length ? proofF(t).map((d) => `<button type="button" class="btn small" data-view="${d.id}">Lihat</button>`).join(" ") : '<span class="muted small">Belum ada</span>',
          `<div class="row"><button type="button" class="btn small" data-addfproof="${t.id}">+ Bukti</button><button type="button" class="btn small danger" data-delfreight="${t.id}">Hapus</button></div>`])) : ""}
      <div class="fgrid mt" id="fr-box">
        <label>Jumlah ongkir (Rp) <input type="number" inputmode="decimal" id="fr-amt" min="0" step="any" placeholder="Isi jumlah ongkir"></label>
        <label>Dibayar dari rekening <select id="fr-acc">${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${a.kind === "cash" ? "Kas" : "Bank"})</option>`).join("")}</select></label>
        <label>Bukti ongkir (nota / resi) <input type="file" id="fr-file" accept="image/*,application/pdf" multiple></label>
        <label>Bukti transfer ongkir <input type="file" id="fr-tf" accept="image/*,application/pdf" multiple></label>
      </div><p class="muted small">Tersimpan saat menekan tombol Simpan. Kosongkan jumlah bila tidak ada ongkir.</p>`);
  }

  let stockCard = "";
  if (!isNew && r.stage === "po") {
    stockCard = card("Status stok", "", `<div class="note"><span class="badge dash">PO</span> Barang belum datang. Saat barang tiba, ubah tahap di atas menjadi <b>Sudah datang</b>, isi jumlah diterima, lalu simpan. Stok otomatis bertambah.</div>`);
  } else if (!isNew) {
    const pcs = items.reduce((a, x) => a + Math.max(0, (x.qty_received || 0) - (x.defect_qty || 0)), 0);
    stockCard = card("Status stok", "Barang yang diterima (dikurangi defect) masuk ke stok, lalu bisa dijual di Kasir", r.stock_posted
      ? `<div class="row between"><div><span class="badge dark">Done</span> <span class="muted small">${r.stock_posted_at ? fmtDate(r.stock_posted_at.slice(0, 10)) : ""} · ${pcs} pcs masuk stok</span></div>
          ${isMgr() ? '<button class="btn danger" type="button" id="btn-unpost">Batalkan posting stok</button>' : ""}</div>`
      : `<div class="row between"><div class="small"><span class="badge dash">Pending</span> ${items.length ? `<b>${items.length}</b> baris, <b>${pcs}</b> pcs akan masuk stok. Barang yang belum ada di daftar dibuat otomatis.` : "Simpan rincian barang dulu."}<br><span class="muted">Pastikan rincian sudah benar dan sudah disimpan.</span></div>
          <button class="btn dark" type="button" id="btn-post" ${items.length && pcs ? "" : "disabled"}>Masukkan ke stok</button></div>`);
  }

  let payCard = "";
  if (owner && isNew) {
    payCard = card("Pembayaran ke brand", "Pilih Lunas bila sudah transfer penuh. Tidak perlu membuka halaman lain. Otomatis masuk Mutasi Kas & Bank dan status berubah menjadi Lunas",
      `<div class="fgrid">
        <label>Status pembayaran <select id="qp-kind"><option value="">Belum dibayar</option><option value="pelunasan">Lunas (bayar penuh)</option><option value="dp">DP (bayar sebagian)</option></select></label>
        <label class="qp-on hidden">Jumlah dibayar (Rp) <input type="number" inputmode="decimal" id="qp-amt" min="1" step="any" placeholder="Isi jumlah yang dibayar"></label>
        <label class="qp-on hidden">Tanggal bayar <input type="date" id="qp-date" value="${today()}"></label>
        <label class="qp-on hidden">Dibayar dari rekening <select id="qp-acc">${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${a.kind === "cash" ? "Kas" : "Bank"})</option>`).join("")}</select></label>
        <label class="qp-on hidden full">Foto / PDF bukti transfer <input type="file" id="qp-file" accept="image/*,application/pdf" multiple></label>
      </div><p class="muted small qp-on hidden" id="qp-hint"></p>`);
  }
  if (owner && !isNew) {
    const due = Calc.actualAmount(r), paidSum = pays.reduce((s, p) => s + Number(p.amount), 0), rest = due - paidSum;
    const accName = (aid) => (accounts.find((a) => a.id === aid) || {}).name || "-";
    const st = payStatus(due, paidSum);
    const KIND_PAY = { dp: "DP", cicilan: "Cicilan", pelunasan: "Pelunasan" };
    const proofOf = (p) => docs.filter((d) => d.payment_id === p.id);
    const orphans = docs.filter((d) => d.doc_type === "bukti_bayar" && !d.payment_id && !d.trx_id);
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
          <label>Jenis pembayaran <select name="pay_kind"><option value="pelunasan" selected>Lunas (bayar sisa)</option><option value="dp">DP</option><option value="cicilan">Cicilan</option></select></label>
          <label>Tanggal bayar <input type="date" name="pay_date" value="${today()}" required></label>
          <label>Jumlah (Rp) <input type="number" inputmode="decimal" name="amount" min="1" step="any" value="${rest > 0 ? Math.round(rest) : ""}" required placeholder="Isi jumlah yang dibayar"></label>
          <label>Dibayar dari rekening
            <select name="account_id" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${a.kind === "cash" ? "Kas" : "Bank"})</option>`).join("")}</select></label>
          <label>Catatan <input name="note" placeholder="Isi catatan (opsional)"></label>
          <label class="full">Bukti transfer / bayar ${orphans.length ? "(baru)" : ""} <input type="file" name="file" accept="image/*,application/pdf" multiple></label>
          ${orphans.length ? `<div class="full"><b class="small">Bukti yang sudah pernah diunggah untuk PO ini. Centang untuk dipakai sebagai bukti pembayaran ini</b>
            ${orphans.map((d) => `<label class="chk"><input type="checkbox" name="useproof" value="${d.id}" checked> ${esc(d.file_name)} <button type="button" class="btn small" data-view="${d.id}">Lihat</button></label>`).join("")}</div>` : ""}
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
    ${freightCard}
    ${stockCard}${payCard}`;

  const body = $("#items-body");
  const num = (v) => Math.max(0, parseInt(v, 10) || 0);
  const readRows = () =>
    $$("tr", body).map((tr) => ({
      item_name: $(".it-name", tr).value.trim(), category: $(".it-cat", tr).value.trim() || null, size: $(".it-size", tr).value.trim() || null,
      color: $(".it-color", tr).value.trim() || null,
      qty_invoice: $(".it-qi", tr).value === "" ? num($(".it-qr", tr).value) : num($(".it-qi", tr).value), qty_received: num($(".it-qr", tr).value), defect_qty: num($(".it-df", tr).value), note: $(".it-note", tr).value.trim() || null,
      unit_cost: $(".it-cost", tr).value === "" ? null : Number($(".it-cost", tr).value),
      sell_price: $(".it-price", tr).value === "" ? null : Number($(".it-price", tr).value),
      item_id: $(".it-item", tr).value || null, photo_path: $(".it-pp", tr).value || null,
    }));
  const recalc = () => {
    const rows = readRows();
    $$("tr", body).forEach((tr, i) => { const d = rows[i].qty_received - rows[i].qty_invoice; $(".it-diff", tr).textContent = (d > 0 ? "+" : "") + d; });
    const ti = rows.reduce((s, x) => s + x.qty_invoice, 0), tr = rows.reduce((s, x) => s + x.qty_received, 0), tf = rows.reduce((s, x) => s + x.defect_qty, 0);
    $("#tot-i").textContent = ti; $("#tot-r").textContent = tr; $("#tot-f").textContent = tf;
    $("#tot-d").textContent = ti === tr ? "Qty sesuai" : `Selisih ${tr - ti > 0 ? "+" : ""}${tr - ti} pcs`;
  };
  body.addEventListener("input", recalc);
  const photoBlobs = new Map();   // foto yang baru dipilih: dikirim ke Drive saat disimpan, setelah nama barangnya terisi
  const setPhoto = (tr, path) => {
    const nm = $(".it-name", tr).value.trim().toLowerCase(), cl = $(".it-color", tr).value.trim().toLowerCase();
    $$("tr", body).filter((x) => x === tr || (nm && $(".it-name", x).value.trim().toLowerCase() === nm && $(".it-color", x).value.trim().toLowerCase() === cl)).forEach((x) => {
      $(".it-pp", x).value = path; const im = $(".ph-thumb", x); im.src = photoUrl(path); im.hidden = false; $(".ph-box", x).classList.add("has");
    });
  };
  body.addEventListener("change", (e) => {
    const inp = e.target.closest(".it-photo");
    if (!inp || !inp.files[0]) return;
    const tr = inp.closest("tr"), file = inp.files[0];
    safe(async () => { const r = await uploadItemPhoto(file, "", { defer: true }); photoBlobs.set(r.path, r.blob); setPhoto(tr, r.path); toast(`Foto terpasang (${r.kb} KB). Barang dengan nama dan warna sama ikut terisi`); });
  });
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
  $("#btn-addgroup")?.addEventListener("click", () => {
    openModal("Barang baru: isi sekali, banyak size", `<p class="muted small">Foto dan data barang cukup diisi sekali. Tiap size jadi satu baris dengan jumlah sendiri-sendiri. Saat disimpan, barang dibuat di data barang dan stoknya bertambah.</p>
      <div class="fgrid">
        <label class="full">Nama barang <input name="gname" required placeholder="Isi nama barang"></label>
        <label>Warna <input name="gcolor" placeholder="Isi warna"></label>
        <label>Kategori <input name="gcat" list="cat-list" placeholder="Pilih atau isi kategori"></label>
        <label class="full">Foto barang <input type="file" name="gphoto" accept="image/*"></label>
        <label>Harga jual (Rp) <input name="gprice" type="number" inputmode="decimal" min="0" step="any" placeholder="Isi harga jual"></label>
        ${owner ? `<label>Diskon dari harga jual (%) <input name="gdisc" type="number" inputmode="decimal" min="0" max="100" step="any" placeholder="Mis. 40"></label>
        <label>Harga modal (Rp) <span class="muted small">otomatis, boleh diubah</span> <input name="gcost" type="number" inputmode="decimal" min="0" step="any" placeholder="Terisi dari diskon"></label>` : ""}
        ${sizeBlockHtml("Ukuran dan jumlah barang datang tiap ukuran", "Jumlah")}
      </div>`, async (f) => {
      const list = readSizeList(f);
      let path = "";
      const file = f.get("gphoto");
      if (file && file.size) { const up = await uploadItemPhoto(file, [f.get("gname"), $("#rec-form [name=brand]").value, f.get("gcolor")].map((x) => String(x || "").trim()).filter(Boolean).join(" - ")); path = up.path; }
      const base = { item_name: String(f.get("gname")).trim(), color: String(f.get("gcolor")).trim(), category: String(f.get("gcat")).trim(), photo_path: path || null,
        unit_cost: owner ? f.get("gcost") : "", sell_price: f.get("gprice") };
      const blank = $$("tr", body).filter((tr) => !$(".it-name", tr).value.trim() && !$(".it-qr", tr).value);
      if (blank.length && blank.length === $$("tr", body).length) body.innerHTML = "";
      list.forEach((x) => body.insertAdjacentHTML("beforeend", trHtml(ITEM_COLS, itemCells({ ...base, size: x.size, qty_received: x.stock, qty_invoice: "" }, owner, false))));
      recalc();
      toast(`${list.length} baris ditambahkan. Tekan Simpan untuk memasukkan ke data barang dan stok`);
    }, "Tambahkan ke daftar");
    bindSizeBlock();
    if (owner) bindCostCalc($("#modal-form"), { price: "[name=gprice]", cost: "[name=gcost]", disc: "[name=gdisc]" });
  });
  if (owner) bindCostCalc(body, { price: ".it-price", cost: ".it-cost", disc: ".it-disc" });
  recalc();

  const stageSync = () => {
    const po = $('#rec-form [name="stage"]:checked').value === "po";
    $$("#stage-pick .kp").forEach((l) => l.classList.toggle("on", l.querySelector("input").checked));
    $$("#rec-form .po-only").forEach((l) => l.classList.toggle("hidden", !po));
    $("#lbl-date").textContent = po ? "Tanggal PO" : "Tanggal datang";
  };
  $$('#rec-form [name="stage"]').forEach((i) => i.addEventListener("change", stageSync));
  stageSync();
  $("#x-toggle").addEventListener("change", (e) => $("#items-wrap").classList.toggle("hide-x", !e.target.checked));

  $("#btn-post")?.addEventListener("click", () => {
    if (!confirm("Masukkan barang diterima (dikurangi defect) ke stok sistem? Pastikan rincian sudah benar.")) return;
    safe(async () => { const n = unwrap(await sb.rpc("post_receipt_to_stock", { p_receipt: id })); toast(`${n} baris masuk ke stok`); go("barang"); });
  });
  $("#btn-unpost")?.addEventListener("click", () => {
    if (!confirm("Batalkan posting? Stok yang masuk dari kedatangan ini dikurangi kembali.")) return;
    safe(async () => { unwrap(await sb.rpc("unpost_receipt_stock", { p_receipt: id })); toast("Posting stok dibatalkan"); go("barang"); });
  });
  $("#btn-back").addEventListener("click", () => { state.recView = null; go("barang"); });

  if ($("#qp-kind")) {
    const dueNow = () => { const a = $('#rec-form [name="actual_amount"]').value; return Number(a !== "" ? a : $('#rec-form [name="invoice_amount"]').value || 0); };
    const qpSync = () => {
      const k = $("#qp-kind").value;
      $$(".qp-on").forEach((e) => e.classList.toggle("hidden", !k));
      if (k === "pelunasan") $("#qp-amt").value = Math.round(dueNow()) || "";
      if (k === "dp") $("#qp-amt").value = "";
      $("#qp-hint").textContent = k === "pelunasan" ? "Jumlah mengikuti Total tagihan. Ubah total tagihan lalu pilih ulang bila berubah." : k === "dp" ? "Sisa pembayaran bisa dicatat nanti saat PO dibuka lagi." : "";
    };
    $("#qp-kind").addEventListener("change", qpSync);
    $('#rec-form [name="invoice_amount"]').addEventListener("input", () => { if ($("#qp-kind").value === "pelunasan") $("#qp-amt").value = Math.round(dueNow()) || ""; });
  }
  // id dibuat di awal: kalau tombol tertekan dua kali, data yang sama tidak akan tersimpan dua kali
  const newId = isNew ? crypto.randomUUID() : null;
  let saving = false;
  const saveBtn = $("#btn-save"), saveLabel = saveBtn.textContent;
  saveBtn.addEventListener("click", () => {
    if (saving) return;
    saving = true; saveBtn.disabled = true; saveBtn.textContent = "Menyimpan... jangan ditutup";
    safe(doSave).finally(() => { saving = false; saveBtn.disabled = false; saveBtn.textContent = saveLabel; });
  });
  async function doSave() {
      const form = $("#rec-form");
      if (!form.reportValidity()) return;
      const f = new FormData(form);
      const actualRaw = f.get("actual_amount");
      const head = {
        receipt_date: f.get("receipt_date"), kind: f.get("kind"), stage: f.get("stage"),
        po_no: f.get("po_no").trim() || (f.get("stage") === "po" ? f.get("invoice_no").trim() : "") || null, po_date: f.get("po_date") || (f.get("stage") === "po" ? f.get("receipt_date") : null), eta_date: f.get("eta_date") || null, brand: f.get("brand").trim(), pic: f.get("pic").trim() || null,
        invoice_no: f.get("invoice_no").trim() || null, delivery_note_no: f.get("delivery_note_no").trim() || null,
        invoice_amount: Number(f.get("invoice_amount") || 0), actual_amount: actualRaw === "" ? null : Number(actualRaw),
        notes: f.get("notes").trim() || null,
        ...(owner ? { due_date: f.get("due_date") || null } : {}),
      };
      const frAmt = owner ? Number(($("#fr-amt") || {}).value || 0) : 0;
      if (frAmt < 0) throw new Error("Jumlah ongkir tidak boleh minus");
      if (frAmt > 0 && !$("#fr-acc").value) throw new Error("Pilih rekening untuk membayar ongkir");
      const qpKind = owner && isNew ? $("#qp-kind").value : "";
      let qpAmt = 0;
      if (qpKind) {
        qpAmt = Number($("#qp-amt").value || 0);
        if (!(qpAmt > 0)) throw new Error("Isi jumlah yang dibayar, atau pilih Belum dibayar");
        if (!$("#qp-acc").value) throw new Error("Pilih rekening pembayaran");
      }
      const rows = readRows().filter((x) => x.item_name);
      const bad = rows.find((x) => x.defect_qty > x.qty_received);
      if (bad) throw new Error(`"${bad.item_name}": jumlah defect tidak boleh melebihi qty diterima`);
      let rid = id;
      if (isNew) { rid = newId; unwrap(await sb.from("goods_receipts").insert({ ...head, id: newId })); }
      else unwrap(await sb.from("goods_receipts").update(head).eq("id", id));
      // setelah kepala tersimpan, kegagalan berikutnya tidak boleh membuat data ganda: buka data yang sudah tersimpan
      try {
      if (!lock) {
        if (items.length) unwrap(await sb.from("goods_receipt_items").delete().in("id", items.map((x) => x.id)));
        if (rows.length) unwrap(await sb.from("goods_receipt_items").insert(rows.map((x, i) => ({ ...x, receipt_id: rid, sort: i }))));
      }
      // file: invoice brand & bukti transaksi (opsional)
      const files = [["surat_jalan", $("#f-inv"), null, "Invoice"], ["surat_jalan", $("#f-sj"), "surat_jalan_datang", "Surat jalan"]];
      const fails = [], jobs = [];   // semua unggahan berjalan bersamaan agar cepat
      for (const [type, inp, fnote, fname] of files) {
        if (!inp) continue;
        const fl = Array.from(inp.files || []);
        fl.forEach((file, k) => {
          const label = `${fname} ${head.brand} ${head.invoice_no || head.po_no || ""} ${head.receipt_date}`;
          jobs.push(uploadDocument({ type, date: head.receipt_date, receiptId: rid, note: fnote, file, label, n: k + 1, total: fl.length }).catch((e) => fails.push(`${file.name}: ${e.message}`)));
        });
      }
      // pembayaran langsung (PO baru): lunas / DP + bukti transfer
      if (qpKind) {
        const pay = unwrap(await sb.from("receipt_payments").insert({ receipt_id: rid, pay_date: $("#qp-date").value || head.receipt_date, pay_kind: qpKind, amount: qpAmt, account_id: $("#qp-acc").value }).select().single());
        const pf2 = Array.from($("#qp-file").files || []);
        pf2.forEach((file, k) => jobs.push(uploadDocument({ type: "bukti_bayar", date: $("#qp-date").value || head.receipt_date, receiptId: rid, paymentId: pay.id, note: null, file, label: `Bukti bayar ${head.brand} ${head.invoice_no || head.po_no || ""} ${qpKind} ${$("#qp-date").value}`, n: k + 1, total: pf2.length }).catch((e) => fails.push(`${file.name}: ${e.message}`))));
      }
      // ongkir: catat sebagai pengeluaran kas + simpan bukti
      if (frAmt > 0) {
        const ref = head.invoice_no || head.po_no || "";
        const trx = unwrap(await sb.from("transactions").insert({
          trx_date: head.receipt_date, account_id: $("#fr-acc").value, coa_code: "5-1200", direction: "out", amount: frAmt,
          description: `Ongkir ${head.brand} ${ref}`.trim(), receipt_id: rid,
        }).select().single());
        jobs.push(uploadFreightProofs(rid, trx.id, head.receipt_date, `${head.brand} ${ref}`, Array.from($("#fr-file").files || []), Array.from($("#fr-tf").files || []), fails));
      }
      await Promise.all(jobs);
      // salinan foto ke Drive memakai nama barang yang diisi di form
      const sentPhoto = new Set();
      rows.forEach((x) => {
        if (!x.photo_path || sentPhoto.has(x.photo_path) || !photoBlobs.has(x.photo_path)) return;
        sentPhoto.add(x.photo_path);
        drivePhotoCopy(photoBlobs.get(x.photo_path), [x.item_name, head.brand, x.color].filter(Boolean).join(" - "));
        photoBlobs.delete(x.photo_path);
      });
      // barang sudah datang: stok otomatis bertambah (barang lama ditambah, barang baru dibuat)
      let auto = "";
      if (head.stage === "datang" && !lock && rows.some((x) => x.qty_received - x.defect_qty > 0)) {
        try { const n = unwrap(await sb.rpc("post_receipt_to_stock", { p_receipt: rid })); auto = ` ${n} baris otomatis masuk stok.`; }
        catch (e) { toast("Data tersimpan, tetapi stok belum bertambah: " + e.message + ". Buka lagi dan tekan Masukkan ke stok.", true); state.recView = rid; go("barang"); return; }
      }
      if (fails.length) toast("Data tersimpan, tetapi file gagal diunggah: " + fails.join("; "), true);
      else toast("Tersimpan." + auto);
      state.recView = rid;
      go("barang");
      } catch (e) {
        if (!isNew) throw e;
        toast("Kedatangan tersimpan, tetapi ada langkah yang gagal: " + e.message + ". Buka data ini dan lengkapi yang kurang (jangan simpan sebagai baru).", true);
        state.recView = rid; go("barang");
      }
  }

  $("#btn-delrec")?.addEventListener("click", () => {
    if (!confirm("Hapus kedatangan ini? Rincian, pembayaran, ongkir, dan stok yang sudah masuk dari kedatangan ini ikut dihapus/dikembalikan.")) return;
    safe(async () => { unwrap(await sb.from("goods_receipts").delete().eq("id", id)); state.recView = null; toast("Kedatangan dihapus"); go("barang"); });
  });

  const pf = $("#pay-form");
  if (pf) {
    const restNow = Math.max(0, Math.round(Calc.actualAmount(r) - pays.reduce((s, p) => s + Number(p.amount), 0)));
    pf.pay_kind.addEventListener("change", () => { pf.amount.value = pf.pay_kind.value === "pelunasan" && restNow > 0 ? restNow : ""; });
  }
  if (pf) pf.addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(pf);
      const pay = unwrap(await sb.from("receipt_payments").insert({ receipt_id: id, pay_date: f.get("pay_date"), pay_kind: f.get("pay_kind"), amount: Number(f.get("amount")), account_id: f.get("account_id"), note: f.get("note").trim() || null }).select().single());
      const used = f.getAll("useproof");
      if (used.length) unwrap(await sb.from("documents").update({ payment_id: pay.id }).in("id", used));
      const fl = Array.from($("#pay-form [name=file]").files || []).filter((x) => x.size);
      for (const [k, file] of fl.entries()) {
        try { await uploadDocument({ type: "bukti_bayar", date: f.get("pay_date"), receiptId: id, paymentId: pay.id, note: null, file, label: `Bukti bayar ${r.brand} ${r.invoice_no || r.po_no || ""} ${f.get("pay_kind")} ${f.get("pay_date")}`, n: k + 1, total: fl.length }); }
        catch (err) { toast("Pembayaran tersimpan, tetapi bukti gagal diunggah: " + err.message, true); go("barang"); return; }
      }
      toast("Pembayaran dicatat");
      go("barang");
    });
  });
  $$("[data-addfproof]").forEach((b) => b.addEventListener("click", () => {
    const t = freights.find((x) => x.id === b.dataset.addfproof);
    openModal("Tambah bukti ongkir", `<div class="fgrid"><label class="full">Bukti ongkir (nota / resi) <input type="file" name="nota" accept="image/*,application/pdf" multiple></label>
      <label class="full">Bukti transfer ongkir <input type="file" name="tf" accept="image/*,application/pdf" multiple></label></div>`, async (fd) => {
      const fails = [];
      await uploadFreightProofs(id, t.id, t.trx_date, `${r.brand} ${r.invoice_no || r.po_no || ""}`, fd.getAll("nota").filter((x) => x.size), fd.getAll("tf").filter((x) => x.size), fails);
      if (fails.length) throw new Error(fails.join("; "));
      toast("Bukti ditambahkan"); go("barang");
    }, "Unggah");
  }));
  $$("[data-delfreight]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus ongkir ini beserta buktinya? Pengeluaran kasnya ikut terhapus.")) return;
    safe(async () => {
      for (const d of docs.filter((x) => x.trx_id === b.dataset.delfreight)) await deleteDocument(d);
      unwrap(await sb.from("transactions").delete().eq("id", b.dataset.delfreight));
      toast("Ongkir dihapus"); go("barang");
    });
  }));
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
