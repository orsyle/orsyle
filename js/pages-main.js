/* =====================================================================
   HALAMAN UTAMA: Dashboard, Barang Datang, Bukti Transaksi
   ===================================================================== */

const MAX_FILE = 10 * 1024 * 1024;
const DOC_TYPES = {
  surat_jalan: { label: "Surat Jalan (dari brand)" },
  bukti_bayar: { label: "Bukti Pembayaran (dari Orsyle)" },
  bukti_transaksi: { label: "Bukti Kas Masuk / Keluar" },
};

// Jenis kedatangan barang (warna dipakai di badge, pilihan, dan daftar)
const KINDS = {
  new: { label: "New", cls: "k-new", hint: "Artikel baru, belum pernah ada di toko" },
  restock: { label: "Restock", cls: "k-restock", hint: "Tambah stok artikel yang sudah ada" },
  replacement: { label: "Replacement", cls: "k-repl", hint: "Barang pengganti dari brand (retur / cacat)" },
};
const kindBadge = (k) => `<span class="kind ${(KINDS[k] || KINDS.restock).cls}">${(KINDS[k] || KINDS.restock).label}</span>`;

/* ---------- File bukti (dipakai Barang Datang & Bukti) ---------- */
const DRIVE_PREFIX = "drive:";
const useDrive = () => !!(CONFIG.DRIVE_SCRIPT_URL && CONFIG.DRIVE_SCRIPT_URL.trim());

// Kompres foto di HP/komputer sebelum diunggah (maks 1600 px, JPEG kualitas 0.72). PDF tidak diubah.
async function compressImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", 0.72));
    if (!blob || blob.size >= file.size) return file; // jangan membesarkan file
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (e) { return file; }
}
async function sha256Hex(file) {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const toBase64 = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = () => no(new Error("Gagal membaca file")); r.readAsDataURL(file); });
async function driveCall(payload) {
  const { data } = await sb.auth.getSession();
  const token = data.session && data.session.access_token;
  // text/plain agar tidak memicu preflight CORS di Apps Script
  const res = await fetch(CONFIG.DRIVE_SCRIPT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...payload, token }) });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || "Google Drive menolak permintaan");
  return j;
}

async function uploadDocument({ type, date, receiptId, trxId, note, file }) {
  if (!file || !file.size) throw new Error("Pilih file terlebih dahulu");
  if (file.size > MAX_FILE) throw new Error("Ukuran file maksimal 10 MB");
  file = await compressImage(file);
  const hash = await sha256Hex(file);
  const base = { doc_type: type, doc_date: date, receipt_id: receiptId || null, trx_id: trxId || null, note: note || null, file_name: file.name, file_hash: hash, size_bytes: file.size };

  // File yang sama persis sudah pernah diunggah -> pakai ulang, tidak unggah lagi
  const dup = unwrap(await sb.from("documents").select("file_path, drive_id, storage").eq("file_hash", hash).limit(1));
  if (dup.length) {
    unwrap(await sb.from("documents").insert({ ...base, file_path: dup[0].file_path, drive_id: dup[0].drive_id, storage: dup[0].storage }));
    return { reused: true };
  }
  if (useDrive()) {
    const up = await driveCall({ action: "upload", category: type, month: date.slice(0, 7), name: file.name, mime: file.type, data: await toBase64(file) });
    const ins = await sb.from("documents").insert({ ...base, file_path: DRIVE_PREFIX + up.id, drive_id: up.id, storage: "drive" });
    if (ins.error) { try { await driveCall({ action: "delete", id: up.id }); } catch (e) {} throw new Error(ins.error.message); }
    return {};
  }
  const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "_");
  const path = `${type}/${date.slice(0, 7)}/${crypto.randomUUID()}-${safeName}`;
  const up = await sb.storage.from("evidence").upload(path, file, { contentType: file.type || undefined });
  if (up.error) throw new Error(up.error.message);
  const ins = await sb.from("documents").insert({ ...base, file_path: path, storage: "supabase" });
  if (ins.error) {
    await sb.storage.from("evidence").remove([path]);
    throw new Error(ins.error.message);
  }
  return {};
}
async function viewDocument(path) {
  const w = window.open("about:blank", "_blank"); // dibuka dulu agar tidak diblokir browser HP
  try {
    let url;
    if (String(path).startsWith(DRIVE_PREFIX)) {
      const j = await driveCall({ action: "view", id: path.slice(DRIVE_PREFIX.length) });
      const bytes = Uint8Array.from(atob(j.data), (c) => c.charCodeAt(0));
      url = URL.createObjectURL(new Blob([bytes], { type: j.mime }));
    } else {
      const { data, error } = await sb.storage.from("evidence").createSignedUrl(path, 300);
      if (error) throw new Error(error.message);
      url = data.signedUrl;
    }
    if (w) w.location.href = url; else window.open(url, "_blank");
  } catch (e) {
    if (w) w.close();
    throw e;
  }
}
async function deleteDocument(d) {
  unwrap(await sb.from("documents").delete().eq("id", d.id));
  // Hapus file aslinya hanya jika tidak ada dokumen lain yang memakai file yang sama
  const still = unwrap(await sb.from("documents").select("id").eq("file_path", d.file_path).limit(1));
  if (still.length) return;
  if (d.storage === "drive" || String(d.file_path).startsWith(DRIVE_PREFIX)) {
    try { await driveCall({ action: "delete", id: d.drive_id || d.file_path.slice(DRIVE_PREFIX.length) }); } catch (e) { toast("Data dihapus, file di Drive gagal dihapus: " + e.message, true); }
  } else {
    await sb.storage.from("evidence").remove([d.file_path]);
  }
}

/* ---------- Status kedatangan ---------- */
const hasQtyDiff = (r) => r.invoice_qty !== r.received_qty;
const hasAmtDiff = (r) => Math.abs(Calc.actualAmount(r) - Number(r.invoice_amount)) >= 1;
const hasDiff = (r) => hasQtyDiff(r) || hasAmtDiff(r);

/* =====================================================================
   DASHBOARD
   ===================================================================== */
const progressBlock = (rows) =>
  rows.length
    ? rows
        .map((p) => {
          const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
          return `<div class="pg-row"><b>${esc(p.name)}</b><span>${p.done}/${p.total} · ${pct}%</span></div><div class="progress"><i style="width:${pct}%"></i></div>`;
        })
        .join("")
    : '<p class="muted small">Belum ada checklist.</p>';

PAGES.dashboard = async function () {
  const t = today();
  const [receipts, tpls, logs, shifts] = await Promise.all([
    sb.from("goods_receipts").select("*").order("receipt_date", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("checklist_templates").select("*").eq("active", true),
    sb.from("checklist_logs").select("*").eq("work_date", t),
    sb.from("shifts").select("*").order("start_time"),
  ]).then((r) => r.map(unwrap));

  const prog = shifts.filter((s) => s.active).map((s) => {
    const ts = tpls.filter((x) => x.shift_id === s.id);
    return { name: s.name, total: ts.length, done: ts.filter((x) => logs.some((l) => l.template_id === x.id)).length };
  });
  const totTasks = prog.reduce((s, p) => s + p.total, 0), totDone = prog.reduce((s, p) => s + p.done, 0);
  const notInPos = receipts.filter((r) => !r.stock_posted);
  const mismatch = receipts.filter(hasDiff);

  const checklistCard = card("Checklist hari ini", fmtDate(t), progressBlock(prog), {
    footer: `${icon("check", 14)} <a href="#" data-go="checklist" style="color:inherit">Buka checklist</a>`,
  });

  // Ringkasan penjualan & stok hari ini (POS)
  const sales = unwrap(await sb.from("sales").select("total, status, sale_items(name, detail, qty, line_total)").eq("sale_date", t).limit(1000));
  const okSales = sales.filter((x) => x.status === "done");
  const salesTotal = okSales.reduce((a, x) => a + Number(x.total), 0);
  const salesPcs = okSales.reduce((a, x) => a + x.sale_items.reduce((q, i) => q + i.qty, 0), 0);
  const lowR = await sb.from("items").select("id", { count: "exact", head: true }).eq("active", true).eq("is_low", true);
  const best = {};
  okSales.forEach((x) => x.sale_items.forEach((i) => {
    const k = i.name + (i.detail ? " (" + i.detail + ")" : "");
    best[k] = best[k] || { q: 0, v: 0 };
    best[k].q += i.qty; best[k].v += Number(i.line_total);
  }));
  const bestRows = Object.entries(best).sort((a, b) => b[1].q - a[1].q).slice(0, 5);
  const todayStats = `<div class="grid g4 mb">
      ${stat("Penjualan hari ini", rp(salesTotal), `<b>${okSales.length}</b> transaksi`, "cart", "blue")}
      ${stat("Barang terjual hari ini", salesPcs + " pcs", okSales.length ? `Rata-rata <b>${rp(salesTotal / okSales.length)}</b>` : "Belum ada penjualan", "box", "violet")}
      ${stat("Stok menipis", String(lowR.count ?? 0), '<a href="#" data-go="produk" style="color:inherit">Lihat barang</a>', "alert", "amber")}
      ${stat("Belum masuk stok", String(notInPos.length), "Kedatangan barang", "truck", "green")}
    </div>`;
  const bestCard = card("Terlaris hari ini", "5 barang teratas", bestRows.length
    ? tbl([{ h: "Barang", cls: "wrap" }, { h: "Qty", cls: "right" }, { h: "Nilai", cls: "right" }], bestRows.map(([k, v]) => [esc(k), { h: v.q, c: "right" }, { h: rp(v.v), c: "right" }]))
    : '<p class="muted small">Belum ada penjualan hari ini.</p>');

  let top = "", charts = "";
  if (isOwner()) {
    const data = await loadBooks();
    const [pf, pt] = Calc.prevPeriod(monthStart(t), monthEnd(t));
    const pl = Calc.profitLoss(data, monthStart(t), monthEnd(t));
    const prev = Calc.profitLoss(data, pf, pt);
    const bs = Calc.balanceSheet(data, t);
    const series = Calc.monthlySeries(data, t, 6);
    const labels = series.map((s) => fmtMonth(s.month));
    const delta = (cur, p) =>
      p ? `${cur >= p ? "▲" : "▼"} <b>${Math.abs(((cur - p) / Math.abs(p)) * 100).toFixed(1).replace(".", ",")}%</b> dibanding bulan lalu` : "Belum ada pembanding bulan lalu";
    const kasN = bs.cashLines.filter((l) => l.kind === "cash").length, bankN = bs.cashLines.filter((l) => l.kind === "bank").length;

    top = `${todayStats}<div class="grid g4 mb">
      ${stat("Pendapatan bulan ini", rp(pl.revenue), delta(pl.revenue, prev.revenue), "trend", "green")}
      ${stat("Laba (rugi) bersih bulan ini", rp(pl.net), `Margin bersih <b>${pctText(pl.net, pl.revenue) || "-"}</b>`, "chart", "blue")}
      ${stat("Saldo kas", rp(bs.kasTotal), `${kasN} rekening kas`, "cash", "amber")}
      ${stat("Saldo bank", rp(bs.bankTotal), `Utang ke brand <b>${rp(bs.ap)}</b>`, "bank", "violet")}
    </div>
    ${!pl.invEndFilled ? `<div class="note">Persediaan akhir bulan ini belum diisi, jadi laba bulan ini masih perkiraan. Isi di Laporan → Persediaan Akhir saat tutup bulan.</div>` : ""}`;
    const cyr = Calc.cashflowYear(data, Number(t.slice(0, 4)));
    const s12 = Calc.monthlySeries(data, t, 12);
    charts = `<div class="grid g2 mb">
      ${card("Pendapatan vs laba bersih", "12 bulan terakhir", groupChart(s12.map((x) => fmtMonth(x.month)), [
        { name: "Pendapatan", values: s12.map((x) => x.revenue), color: "#161616" },
        { name: "Laba bersih", values: s12.map((x) => x.net), color: "#8a8a8a" },
      ]), { footer: `${icon("clock", 14)} Laba bergantung pada persediaan akhir yang diisi` })}
      ${card("Uang masuk vs keluar " + t.slice(0, 4), "Perbandingan per bulan, tanpa transfer antar rekening", groupChart(["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"], [
        { name: "Masuk", values: cyr.months.map((x) => x.in), color: "#161616" },
        { name: "Keluar", values: cyr.months.map((x) => x.out), color: "#9a9a9a" },
      ]), { footer: `${icon("swap", 14)} <a href="#" data-go="cashflow" style="color:inherit">Buka Cashflow</a>` })}
    </div>
    <div class="grid g2 mb">${checklistCard}${bestCard}</div>`;
  } else {
    const att = unwrap(await sb.from("attendance").select("*").eq("user_id", me.id).eq("work_date", t).maybeSingle());
    top = `<div class="grid g4 mb">
      ${stat("Absensi hari ini", att ? (att.check_out ? "Sudah pulang" : "Sudah masuk") : "Belum absen", att ? `${esc(att.shift_name || "")} · masuk ${fmtTime(att.check_in)}` : "Tekan Absen Masuk di menu Absensi", "clock")}
      ${stat("Checklist hari ini", `${totDone}/${totTasks}`, "Tugas selesai semua shift", "check")}
      ${stat("Penjualan hari ini", rp(salesTotal), `<b>${okSales.length}</b> transaksi`, "cart")}
      ${stat("Belum masuk stok", String(notInPos.length), "Barang datang", "truck")}
    </div>`;
    charts = `${await myPayHtml()}<div class="grid g2 mb">${checklistCard}${bestCard}</div>`;
  }

  const posTable = tbl(
    [{ h: "Tanggal" }, { h: "Jenis" }, { h: "Brand" }, { h: "Invoice" }, { h: "Qty diterima", cls: "right" }],
    notInPos.slice(0, 8).map((r) => [fmtDate(r.receipt_date), kindBadge(r.kind), esc(r.brand), esc(r.invoice_no) || "-", String(r.received_qty)]),
    { empty: "Semua barang datang sudah masuk ke stok." }
  );
  const tl = receipts.slice(0, 5).map((r) =>
    `<li><b>${esc(r.brand)}${r.invoice_no ? " · " + esc(r.invoice_no) : ""}</b><span>${fmtDate(r.receipt_date)} · ${(KINDS[r.kind] || KINDS.restock).label} · ${r.received_qty} pcs · ${r.stock_posted ? "sudah" : "belum"} masuk stok</span></li>`
  ).join("");

  const hour = new Date().getHours();
  const hello = hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : hour < 18 ? "Selamat sore" : "Selamat malam";
  const hero = `<div class="hero"><div><div class="hero-s">${hello}, ${esc((me.full_name || me.username || "").split(" ")[0])}</div>
      <div class="hero-t">${esc(CONFIG.BUSINESS_NAME)} hari ini</div><div class="hero-d">${new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div></div>
      <div class="hero-n"><span>Penjualan hari ini</span><b>${rp(salesTotal)}</b><small>${okSales.length} transaksi · ${salesPcs} pcs</small></div></div>`;
  $("#main").innerHTML = `${hero}${top}${charts}
    <div class="grid gmain">
      ${card("Perlu dimasukkan ke stok", `${notInPos.length} kedatangan belum masuk stok`, posTable, { footer: `${icon("truck", 14)} <a href="#" data-go="barang" data-filter="belum_stok" style="color:inherit">Lihat semua di Barang Datang</a>` })}
      ${card("Barang datang terbaru", "5 kedatangan terakhir", tl ? `<ul class="tl">${tl}</ul>` : '<p class="muted small">Belum ada kedatangan.</p>')}
    </div>`;

  $$("[data-go]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (a.dataset.filter) state.recFilter = a.dataset.filter;
      go(a.dataset.go);
    })
  );
};

/* =====================================================================
   BARANG DATANG
   ===================================================================== */
PAGES.barang = async function () {
  return state.recView ? recDetail(state.recView) : recList();
};

async function recList() {
  const owner = isOwner();
  const reqs = [
    sb.from("goods_receipts").select("*").order("receipt_date", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("documents").select("id, receipt_id, doc_type"),
  ];
  if (owner) reqs.push(sb.from("receipt_payments").select("receipt_id, amount"));
  const [receipts, docs, pays = []] = (await Promise.all(reqs)).map(unwrap);

  const filter = state.recFilter || "all";
  const docCount = {}, paid = {};
  docs.forEach((d) => {
    if (!d.receipt_id) return;
    docCount[d.receipt_id] = docCount[d.receipt_id] || { surat_jalan: 0, bukti_bayar: 0 };
    docCount[d.receipt_id][d.doc_type]++;
  });
  pays.forEach((p) => (paid[p.receipt_id] = (paid[p.receipt_id] || 0) + Number(p.amount)));

  let list = receipts;
  const kindF = state.recKind || "all";
  if (kindF !== "all") list = list.filter((r) => r.kind === kindF);
  if (filter === "belum_stok") list = list.filter((r) => !r.stock_posted);
  if (filter === "selisih") list = list.filter(hasDiff);
  if (filter === "belum_lunas" && owner) list = list.filter((r) => (paid[r.id] || 0) + 0.5 < Calc.actualAmount(r));

  const payBadge = (r) => {
    const due = Calc.actualAmount(r), p = paid[r.id] || 0;
    if (p <= 0) return '<span class="badge dash">Belum dibayar</span>';
    if (p + 0.5 < due) return `<span class="badge line">Sebagian</span><div class="muted small">sisa ${rp(due - p)}</div>`;
    return '<span class="badge dark">Lunas</span>';
  };

  const cols = [
    { h: "Tgl datang" }, { h: "Jenis" }, { h: "Brand / Supplier" }, { h: "Invoice / Surat jalan" },
    { h: "Total qty (invoice → diterima)" }, { h: "Nilai (invoice → aktual)", cls: "right" }, { h: "Stok" }, { h: "Bukti" },
    ...(owner ? [{ h: "Pembayaran" }] : []), { h: "" },
  ];
  const rows = list.map((r) => {
    const dq = r.received_qty - r.invoice_qty, da = Calc.actualAmount(r) - Number(r.invoice_amount);
    const dc = docCount[r.id] || { surat_jalan: 0, bukti_bayar: 0 };
    return [
      fmtDate(r.receipt_date),
      kindBadge(r.kind),
      `<b>${esc(r.brand)}</b>`,
      `${esc(r.invoice_no) || "-"}<div class="muted small">SJ: ${esc(r.delivery_note_no) || "-"}</div>`,
      `${r.invoice_qty} → ${r.received_qty} ${dq !== 0 ? `<span class="badge dark">${dq > 0 ? "+" : ""}${dq}</span>` : ""}`,
      `${rp(r.invoice_amount)} → ${rp(Calc.actualAmount(r))} ${Math.abs(da) >= 1 ? `<span class="badge dark">${da > 0 ? "+" : "−"}${rp(Math.abs(da))}</span>` : ""}`,
      r.stock_posted ? `<span class="badge dark">Masuk stok</span>${r.stock_posted_at ? `<div class="muted small">${fmtDate(r.stock_posted_at.slice(0, 10))}</div>` : ""}` : `<span class="badge dash">Belum</span>`,
      `<span class="badge ${dc.surat_jalan ? "dark" : "dash"}">SJ ${dc.surat_jalan}</span>${owner ? ` <span class="badge ${dc.bukti_bayar ? "dark" : "dash"}">Bayar ${dc.bukti_bayar}</span>` : ""}`,
      ...(owner ? [payBadge(r)] : []),
      `<button class="btn small" data-open="${r.id}">Detail</button>`,
    ];
  });

  const filters = [["all", "Semua"], ["belum_stok", "Belum masuk stok"], ["selisih", "Ada selisih"], ...(owner ? [["belum_lunas", "Belum lunas"]] : [])];
  $("#main").innerHTML = `
    <div class="row between mb">
      <div class="row">${seg(filters, filter, "data-filter")}${seg([["all", "Semua jenis"], ...Object.entries(KINDS).map(([k, v]) => [k, v.label])], kindF, "data-kind")}</div>
      <button class="btn dark" id="btn-new">+ Catat kedatangan</button>
    </div>
    ${card(`Daftar kedatangan (${list.length})`, "Total qty dihitung otomatis dari rincian barang", tbl(cols, rows, { empty: "Tidak ada data." }))}`;

  bindSeg("recFilter", () => go("barang"), "data-filter");
  bindSeg("recKind", () => go("barang"), "data-kind");
  $("#btn-new").addEventListener("click", () => { state.recView = "new"; go("barang"); });
  $$("[data-open]").forEach((b) => b.addEventListener("click", () => { state.recView = b.dataset.open; go("barang"); }));
}

/* ----- Detail / form kedatangan ----- */
const itemCols = (owner) => [
  { h: "Barang / artikel", cls: "wrap" }, { h: "Warna" }, { h: "Ukuran" },
  { h: "Qty invoice", cls: "right" }, { h: "Qty diterima", cls: "right" },
  ...(owner ? [{ h: "Harga modal", cls: "right" }, { h: "Harga jual", cls: "right" }] : []),
  { h: "Catatan", cls: "wrap" }, { h: "" },
];
const itemCells = (it = {}, owner = false, lock = false) => [
  `<input class="it-name" value="${esc(it.item_name)}" placeholder="Nama barang" ${lock ? "disabled" : ""}>
   <input type="hidden" class="it-item" value="${esc(it.item_id || "")}">${owner ? "" : `<input type="hidden" class="it-cost" value="${it.unit_cost ?? ""}"><input type="hidden" class="it-price" value="${it.sell_price ?? ""}">`}`,
  `<input class="it-color" value="${esc(it.color)}" placeholder="Hitam" ${lock ? "disabled" : ""}>`,
  `<input class="it-size" value="${esc(it.size)}" placeholder="S / M / L / All" style="min-width:72px" ${lock ? "disabled" : ""}>`,
  `<input class="it-qi" type="number" inputmode="numeric" min="0" step="1" value="${it.qty_invoice ?? ""}" placeholder="0" style="min-width:70px" ${lock ? "disabled" : ""}>`,
  `<input class="it-qr" type="number" inputmode="numeric" min="0" step="1" value="${it.qty_received ?? ""}" placeholder="0" style="min-width:70px" ${lock ? "disabled" : ""}>`,
  ...(owner ? [
    `<input class="it-cost" type="number" inputmode="numeric" min="0" step="any" value="${it.unit_cost ?? ""}" placeholder="0" style="min-width:96px" ${lock ? "disabled" : ""}>`,
    `<input class="it-price" type="number" inputmode="numeric" min="0" step="any" value="${it.sell_price ?? ""}" placeholder="0" style="min-width:96px" ${lock ? "disabled" : ""}>`,
  ] : []),
  `<input class="it-note" value="${esc(it.note)}" placeholder="mis. 1 pcs rusak" ${lock ? "disabled" : ""}>`,
  lock ? "" : `<div class="row"><button type="button" class="btn small" data-act="dup" title="Duplikat baris">Duplikat</button><button type="button" class="btn small danger" data-act="del">Hapus</button></div>`,
];

async function recDetail(id) {
  const owner = isOwner(), isNew = id === "new";
  let r = { receipt_date: today(), kind: "restock", brand: "", invoice_no: "", delivery_note_no: "", invoice_amount: 0, actual_amount: null, stock_posted: false, notes: "", invoice_qty: 0, received_qty: 0 };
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
  const back = `<button class="btn" id="btn-back">← Kembali ke daftar</button>`;
  const lock = !!r.stock_posted;          // setelah masuk stok, rincian barang dikunci
  const ITEM_COLS = itemCols(owner);

  /* --- kartu 1: data kedatangan --- */
  const header = `<form id="rec-form">
    <div class="kind-pick">${Object.entries(KINDS).map(([k, v]) => `<label class="kp ${v.cls} ${r.kind === k ? "on" : ""}"><input type="radio" name="kind" value="${k}" ${r.kind === k ? "checked" : ""}><span><b>${v.label}</b><small>${v.hint}</small></span></label>`).join("")}</div>
    <div class="fgrid">
      <label>Tanggal datang <input type="date" name="receipt_date" value="${r.receipt_date}" required></label>
      <label>Nama brand / supplier <input name="brand" value="${esc(r.brand)}" required></label>
      <label>No. invoice <input name="invoice_no" value="${esc(r.invoice_no)}"></label>
      <label>No. surat jalan <input name="delivery_note_no" value="${esc(r.delivery_note_no)}"></label>
      <label>Nilai menurut invoice (Rp) <input type="number" inputmode="decimal" name="invoice_amount" min="0" step="any" value="${r.invoice_amount ?? 0}" required></label>
      <label>Nilai sebenarnya (Rp) <input type="number" inputmode="decimal" name="actual_amount" min="0" step="any" value="${r.actual_amount ?? ""}" placeholder="Kosong = sama dgn invoice"></label>
      <label class="full">Keterangan / temuan <textarea name="notes" rows="2" placeholder="Mis. 2 pcs rusak, menunggu retur">${esc(r.notes)}</textarea></label>
      <p class="small muted full" id="kind-note"></p>
    </div>
  </form>`;

  /* --- kartu 2: rincian barang --- */
  const itemsHtml = `${lock ? `<div class="note">Rincian barang dikunci karena <b>sudah masuk stok sistem</b>${r.stock_posted_at ? " pada " + fmtDate(r.stock_posted_at.slice(0, 10)) : ""}. ${owner ? "Untuk mengubah, tekan <b>Batalkan posting stok</b> di bawah." : "Hubungi Owner jika ada yang salah."}</div>` : ""}
    ${tbl(ITEM_COLS, (items.length ? items : [{}]).map((x) => itemCells(x, owner, lock)), { bodyId: "items-body" })}
    <div class="row between mt">
      ${lock ? "<span></span>" : '<button type="button" class="btn small" id="btn-addrow">+ Tambah baris</button>'}
      <div class="small"><b>Total invoice: <span id="tot-i">0</span> pcs</b> · <b>Total diterima: <span id="tot-r">0</span> pcs</b> · <span id="tot-d"></span></div>
    </div>
    <p class="muted small">Satu baris = satu barang + satu ukuran. Untuk barang yang sama dengan ukuran lain, tekan <b>Duplikat</b> lalu ubah ukuran dan qty-nya.${owner ? " Harga modal dan harga jual dipakai saat barang masuk stok (kosong = tidak diubah)." : ""}</p>`;

  /* --- kartu stok sistem --- */
  let stockCard = "";
  if (!isNew) {
    const pcs = items.reduce((a, x) => a + (x.qty_received || 0), 0);
    stockCard = card("Stok sistem", "Barang diterima masuk ke stok, lalu bisa dijual di Kasir", r.stock_posted
      ? `<div class="row between"><div><span class="badge dark">Sudah masuk stok</span> <span class="muted small">${r.stock_posted_at ? fmtDate(r.stock_posted_at.slice(0, 10)) : ""} · ${pcs} pcs</span></div>
          ${owner ? '<button class="btn danger" type="button" id="btn-unpost">Batalkan posting stok</button>' : ""}</div>`
      : `<div class="row between"><div class="small">${items.length ? `<b>${items.length}</b> baris, <b>${pcs}</b> pcs diterima akan masuk stok. Barang yang belum ada di daftar dibuat otomatis.` : "Simpan rincian barang dulu."}<br><span class="muted">Pastikan rincian sudah benar dan tersimpan sebelum memasukkan ke stok.</span></div>
          <button class="btn dark" type="button" id="btn-post" ${items.length && pcs ? "" : "disabled"}>Masukkan ke stok</button></div>`);
  }

  /* --- kartu 3: pembayaran (owner, setelah disimpan) --- */
  let payCard = "";
  if (owner && !isNew) {
    const due = Calc.actualAmount(r), paidSum = pays.reduce((s, p) => s + Number(p.amount), 0), rest = due - paidSum;
    const accName = (aid) => (accounts.find((a) => a.id === aid) || {}).name || "-";
    payCard = card("Pembayaran ke brand", "Boleh dicicil. Otomatis masuk Mutasi Kas & Bank dan mengurangi utang usaha",
      `<div class="grid g3 mb">
        ${stat("Tagihan (nilai aktual)", rp(due), "", "file")}${stat("Sudah dibayar", rp(paidSum), "", "cash")}${stat("Sisa utang", rp(rest), rest <= 0.5 ? "<b>Lunas</b>" : "Belum lunas", "wallet")}
      </div>
      ${tbl([{ h: "Tanggal" }, { h: "Rekening" }, { h: "Jumlah", cls: "right" }, { h: "Catatan", cls: "wrap" }, { h: "" }],
        pays.map((p) => [fmtDate(p.pay_date), esc(accName(p.account_id)), rp(p.amount), esc(p.note), `<button class="btn small danger" data-delpay="${p.id}">Hapus</button>`]),
        { empty: "Belum ada pembayaran." })}
      <form id="pay-form" class="mt">
        <div class="fgrid">
          <label>Tanggal bayar <input type="date" name="pay_date" value="${today()}" required></label>
          <label>Jumlah (Rp) <input type="number" inputmode="decimal" name="amount" min="1" step="any" value="${rest > 0 ? Math.round(rest) : ""}" required></label>
          <label>Dibayar dari rekening
            <select name="account_id" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${a.kind === "cash" ? "Kas" : "Bank"})</option>`).join("")}</select></label>
          <label>Catatan <input name="note" placeholder="Opsional"></label>
        </div>
        <button class="btn dark" type="submit">Catat pembayaran</button>
      </form>`);
  }

  /* --- kartu 4: bukti --- */
  let docCard = "";
  if (!isNew) {
    const types = owner ? ["surat_jalan", "bukti_bayar"] : ["surat_jalan"];
    docCard = card("Bukti transaksi", "Surat jalan dari brand" + (owner ? " & bukti pembayaran dari Orsyle" : ""),
      `${tbl([{ h: "Jenis" }, { h: "Tanggal" }, { h: "File", cls: "wrap" }, { h: "Catatan", cls: "wrap" }, { h: "" }],
        docs.map((d) => [`<span class="badge ${d.doc_type === "surat_jalan" ? "dark" : "line"}">${d.doc_type === "surat_jalan" ? "Surat jalan" : "Bukti bayar"}</span>`, fmtDate(d.doc_date), esc(d.file_name), esc(d.note),
          `<div class="row"><button class="btn small" data-view="${d.id}">Lihat</button>${owner ? `<button class="btn small danger" data-deldoc="${d.id}">Hapus</button>` : ""}</div>`]),
        { empty: "Belum ada dokumen." })}
      <form id="doc-form" class="mt">
        <div class="fgrid">
          <label>Jenis dokumen <select name="doc_type">${types.map((t) => `<option value="${t}">${DOC_TYPES[t].label}</option>`).join("")}</select></label>
          <label>Tanggal dokumen <input type="date" name="doc_date" value="${today()}" required></label>
          <label>File (foto / PDF, maks 10 MB) <input type="file" name="file" accept="image/*,application/pdf" required></label>
          <label>Catatan <input name="note" placeholder="Opsional"></label>
        </div>
        <button class="btn dark" type="submit" id="btn-upload">Unggah</button>
      </form>`);
  }

  $("#main").innerHTML = `
    <div class="row between mb">${back}<div class="row">
      ${!isNew && owner ? '<button class="btn danger" id="btn-delrec">Hapus kedatangan</button>' : ""}
      <button class="btn dark" id="btn-save">${isNew ? "Simpan kedatangan" : "Simpan perubahan"}</button></div></div>
    ${card(isNew ? "Kedatangan baru" : "Data kedatangan", "", header)}
    ${card("Rincian barang", "Barang × ukuran × qty. Total qty otomatis dari sini", itemsHtml)}
    ${stockCard}
    ${isNew ? '<div class="note">Setelah disimpan, Anda bisa menambahkan pembayaran dan mengunggah bukti di halaman ini.</div>' : ""}
    ${payCard}${docCard}`;

  /* --- perilaku --- */
  const body = $("#items-body");
  const num = (v) => Math.max(0, parseInt(v, 10) || 0);
  const readRows = () =>
    $$("tr", body).map((tr) => ({
      item_name: $(".it-name", tr).value.trim(), color: $(".it-color", tr).value.trim() || null, size: $(".it-size", tr).value.trim() || null,
      qty_invoice: num($(".it-qi", tr).value), qty_received: num($(".it-qr", tr).value), note: $(".it-note", tr).value.trim() || null,
      unit_cost: $(".it-cost", tr).value === "" ? null : Number($(".it-cost", tr).value),
      sell_price: $(".it-price", tr).value === "" ? null : Number($(".it-price", tr).value),
      item_id: $(".it-item", tr).value || null,
    }));
  const recalc = () => {
    const rows = readRows();
    const ti = rows.reduce((s, x) => s + x.qty_invoice, 0), tr = rows.reduce((s, x) => s + x.qty_received, 0);
    $("#tot-i").textContent = ti; $("#tot-r").textContent = tr;
    $("#tot-d").textContent = ti === tr ? "Qty sesuai" : `Selisih ${tr - ti > 0 ? "+" : ""}${tr - ti} pcs`;
  };
  body.addEventListener("input", recalc);
  body.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const tr = b.closest("tr");
    if (b.dataset.act === "del") {
      if ($$("tr", body).length > 1) tr.remove();
      else $$("input", tr).forEach((i) => (i.value = ""));
    } else {
      const v = readRows()[$$("tr", body).indexOf(tr)];
      tr.insertAdjacentHTML("afterend", trHtml(ITEM_COLS, itemCells({ ...v, item_id: null }, owner, false)));
    }
    recalc();
  });
  $("#btn-addrow")?.addEventListener("click", () => { body.insertAdjacentHTML("beforeend", trHtml(ITEM_COLS, itemCells({}, owner, false))); recalc(); });
  recalc();

  // pilihan jenis kedatangan (warna per jenis)
  const kindNote = () => {
    const k = $('#rec-form [name="kind"]:checked').value;
    $$("#rec-form .kp").forEach((l) => l.classList.toggle("on", l.querySelector("input").checked));
    $("#kind-note").textContent = k === "replacement" ? "Barang pengganti biasanya tidak ditagih: isi nilai invoice dan nilai sebenarnya Rp 0 agar tidak menambah utang." : k === "new" ? "Isi harga modal dan harga jual agar barang baru siap dijual di Kasir." : "";
  };
  $$('#rec-form [name="kind"]').forEach((i) => i.addEventListener("change", kindNote));
  kindNote();

  $("#btn-post")?.addEventListener("click", () => {
    if (!confirm("Masukkan barang diterima ke stok sistem? Pastikan rincian sudah benar.")) return;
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
      const header = {
        receipt_date: f.get("receipt_date"), kind: f.get("kind"), brand: f.get("brand").trim(),
        invoice_no: f.get("invoice_no").trim() || null, delivery_note_no: f.get("delivery_note_no").trim() || null,
        invoice_amount: Number(f.get("invoice_amount") || 0), actual_amount: actualRaw === "" ? null : Number(actualRaw),
        notes: f.get("notes").trim() || null,
      };
      const rows = readRows().filter((x) => x.item_name);
      let rid = id;
      if (isNew) rid = unwrap(await sb.from("goods_receipts").insert(header).select().single()).id;
      else unwrap(await sb.from("goods_receipts").update(header).eq("id", id));

      // tambah baris baru dulu, baru hapus yang lama (aman jika terputus di tengah). Dilewati jika sudah masuk stok.
      if (!lock) {
        if (rows.length) unwrap(await sb.from("goods_receipt_items").insert(rows.map((x, i) => ({ ...x, receipt_id: rid, sort: i }))));
        if (items.length) unwrap(await sb.from("goods_receipt_items").delete().in("id", items.map((x) => x.id)));
      }
      toast("Kedatangan disimpan");
      state.recView = rid;
      go("barang");
    })
  );

  const del = $("#btn-delrec");
  if (del) del.addEventListener("click", () => {
    if (!confirm("Hapus kedatangan ini beserta rincian dan pembayarannya?")) return;
    safe(async () => { unwrap(await sb.from("goods_receipts").delete().eq("id", id)); state.recView = null; toast("Kedatangan dihapus"); go("barang"); });
  });

  const pf = $("#pay-form");
  if (pf) pf.addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(pf);
      unwrap(await sb.from("receipt_payments").insert({ receipt_id: id, pay_date: f.get("pay_date"), amount: Number(f.get("amount")), account_id: f.get("account_id"), note: f.get("note").trim() || null }));
      toast("Pembayaran dicatat");
      go("barang");
    });
  });
  $$("[data-delpay]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus pembayaran ini?")) return;
    safe(async () => { unwrap(await sb.from("receipt_payments").delete().eq("id", b.dataset.delpay)); go("barang"); });
  }));

  const df = $("#doc-form");
  if (df) df.addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = $("#btn-upload");
    safe(async () => {
      const f = new FormData(df);
      btn.disabled = true; btn.textContent = "Mengunggah...";
      try {
        await uploadDocument({ type: f.get("doc_type"), date: f.get("doc_date"), receiptId: id, note: f.get("note").trim(), file: f.get("file") });
        toast("Dokumen diunggah");
        go("barang");
      } finally { btn.disabled = false; btn.textContent = "Unggah"; }
    });
  });
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => safe(() => viewDocument(docs.find((x) => x.id === b.dataset.view).file_path))));
  $$("[data-deldoc]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus dokumen ini beserta filenya?")) return;
    safe(async () => { await deleteDocument(docs.find((x) => x.id === b.dataset.deldoc)); toast("Dokumen dihapus"); go("barang"); });
  }));
}

/* =====================================================================
   BUKTI TRANSAKSI (dua arah)
   ===================================================================== */
PAGES.bukti = async function () {
  const owner = isOwner();
  let tab = owner ? state.docTab || "surat_jalan" : "surat_jalan";

  const [docs, receipts] = await Promise.all([
    sb.from("documents").select(tab === "bukti_transaksi" ? "*, transactions(trx_date, coa_code, direction, amount, description)" : "*").eq("doc_type", tab).order("doc_date", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("goods_receipts").select("id, receipt_date, brand, invoice_no").order("receipt_date", { ascending: false }).limit(300),
  ]).then((r) => r.map(unwrap));

  const label = {};
  receipts.forEach((x) => (label[x.id] = `${fmtDate(x.receipt_date)} · ${x.brand}${x.invoice_no ? " · " + x.invoice_no : ""}`));

  const upload = `<form id="doc-form">
    <div class="fgrid">
      <label>Tanggal dokumen <input type="date" name="doc_date" value="${today()}" required></label>
      <label>Terkait kedatangan barang
        <select name="receipt_id"><option value="">— tidak terkait —</option>${receipts.map((x) => `<option value="${x.id}">${esc(label[x.id])}</option>`).join("")}</select></label>
      <label>File (foto / PDF, maks 10 MB) <input type="file" name="file" accept="image/*,application/pdf" required></label>
      <label>Catatan <input name="note" placeholder="Opsional"></label>
    </div>
    <button class="btn dark" type="submit" id="btn-upload">Unggah</button>
  </form>`;

  const trxLabel = (d) => d.transactions ? `${d.transactions.direction === "in" ? "Masuk" : "Keluar"} ${rp(d.transactions.amount)} · ${esc(d.transactions.coa_code)}${d.transactions.description ? " · " + esc(d.transactions.description) : ""}` : '<span class="muted">-</span>';
  const list = tbl(
    [{ h: "Tanggal" }, { h: tab === "bukti_transaksi" ? "Transaksi terkait" : "Kedatangan terkait", cls: "wrap" }, { h: "File", cls: "wrap" }, { h: "Catatan", cls: "wrap" }, { h: "" }],
    docs.map((d) => [fmtDate(d.doc_date), tab === "bukti_transaksi" ? trxLabel(d) : d.receipt_id && label[d.receipt_id] ? esc(label[d.receipt_id]) : '<span class="muted">-</span>', esc(d.file_name), esc(d.note),
      `<div class="row"><button class="btn small" data-view="${d.id}">Lihat</button>${owner ? `<button class="btn small danger" data-deldoc="${d.id}">Hapus</button>` : ""}</div>`]),
    { empty: "Belum ada dokumen." }
  );

  $("#main").innerHTML = `
    ${owner ? tabsHtml([["surat_jalan", "Surat Jalan (dari brand)"], ["bukti_bayar", "Bukti Bayar (dari Orsyle)"], ["bukti_transaksi", "Bukti Kas Masuk / Keluar"]], tab) : ""}
    ${tab === "bukti_transaksi" ? '<div class="note">Bukti kas masuk / keluar diunggah dari menu <b>Kas & Bank</b> (ikon klip pada tiap transaksi atau saat mencatat transaksi). Di sini Anda bisa melihat semuanya.</div>' : card("Unggah " + DOC_TYPES[tab].label, "Foto langsung dari kamera HP juga bisa", upload)}
    ${card(DOC_TYPES[tab].label + ` (${docs.length})`, "", list)}`;

  bindTabs("docTab", () => go("bukti"));
  $("#doc-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = $("#btn-upload");
    safe(async () => {
      const f = new FormData(e.target);
      btn.disabled = true; btn.textContent = "Mengunggah...";
      try {
        await uploadDocument({ type: tab, date: f.get("doc_date"), receiptId: f.get("receipt_id"), note: f.get("note").trim(), file: f.get("file") });
        toast("Dokumen diunggah");
        go("bukti");
      } finally { btn.disabled = false; btn.textContent = "Unggah"; }
    });
  });
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => safe(() => viewDocument(docs.find((x) => x.id === b.dataset.view).file_path))));
  $$("[data-deldoc]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus dokumen ini beserta filenya?")) return;
    safe(async () => { await deleteDocument(docs.find((x) => x.id === b.dataset.deldoc)); toast("Dokumen dihapus"); go("bukti"); });
  }));
};
