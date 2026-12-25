/* =====================================================================
   HALAMAN UTAMA: Dashboard (+ helper dokumen / Google Drive)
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

async function uploadDocument({ type, date, receiptId, trxId, paymentId, note, file, label, n = 1, total = 1 }) {
  if (!file || !file.size) throw new Error("Pilih file terlebih dahulu");
  if (file.size > MAX_FILE) throw new Error("Ukuran file maksimal 10 MB");
  file = await compressImage(file);
  if (label) file = namedFile(file, label, n, total);   // nama file = isi dari web, mis. "Invoice Brand X INV-123 2026-12-24"
  const hash = await sha256Hex(file);
  const base = { doc_type: type, doc_date: date, receipt_id: receiptId || null, trx_id: trxId || null, payment_id: paymentId || null, note: note || null, file_name: file.name, file_hash: hash, size_bytes: file.size };

  // File yang sama persis sudah pernah diunggah -> pakai ulang, tidak unggah lagi
  const dup = unwrap(await sb.from("documents").select("file_path, drive_id, storage").eq("file_hash", hash).limit(1));
  if (dup.length) {
    unwrap(await sb.from("documents").insert({ ...base, file_path: dup[0].file_path, drive_id: dup[0].drive_id, storage: dup[0].storage }));
    return { reused: true };
  }
  if (useDrive()) {
    // folder Drive menurut jenis berkas: invoice, bukti bayar brand, surat jalan datang, ongkir, bayar ongkir, kas
    const driveCat = type === "surat_jalan"
      ? (note === "ongkir" ? "ongkir" : note === "surat_jalan_datang" ? "surat_jalan_datang" : "invoice_brand")
      : type === "bukti_bayar" && note === "ongkir_tf" ? "bayar_ongkir" : type;
    const up = await driveCall({ action: "upload", category: driveCat, month: date.slice(0, 7), name: file.name, mime: file.type, data: await toBase64(file) });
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

  const prog = shifts.filter((s) => s.active && s.auto_pick !== false).map((s) => {
    const ts = tpls.filter((x) => x.shift_id === s.id);
    return { name: s.name, total: ts.length, done: ts.filter((x) => logs.some((l) => l.template_id === x.id)).length };
  });
  const totTasks = prog.reduce((s, p) => s + p.total, 0), totDone = prog.reduce((s, p) => s + p.done, 0);
  const notInPos = receipts.filter((r) => !r.stock_posted && r.stage !== "po");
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

  charts = (await dashExtras()) + charts;

  const posTable = tbl(
    [{ h: "Tanggal" }, { h: "Jenis" }, { h: "Brand" }, { h: "Invoice" }, { h: "Qty diterima", cls: "right" }],
    notInPos.slice(0, 8).map((r) => [fmtDate(r.receipt_date), kindBadge(r.kind), esc(r.brand), esc(r.invoice_no) || "-", String(r.received_qty)]),
    { empty: "Semua barang datang sudah masuk ke stok." }
  );
  const tl = receipts.slice(0, 5).map((r) =>
    `<li><b>${esc(r.brand)}${r.invoice_no ? " · " + esc(r.invoice_no) : ""}</b><span>${fmtDate(r.receipt_date)} · ${(KINDS[r.kind] || KINDS.restock).label} · ${r.received_qty} pcs · ${r.stage === "po" ? "PO, belum datang" : (r.stock_posted ? "sudah" : "belum") + " masuk stok"}</span></li>`
  ).join("");

  const hour = new Date().getHours();
  const hello = hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : hour < 18 ? "Selamat sore" : "Selamat malam";
  const hero = `<div class="hero"><div><div class="hero-s">${hello}, ${esc((me.full_name || me.username || "").split(" ")[0])}</div>
      <div class="hero-t">${esc(CONFIG.BUSINESS_NAME)} hari ini</div><div class="hero-d">${new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div></div>
      <div class="hero-n"><span>Penjualan hari ini</span><b>${rp(salesTotal)}</b><small>${okSales.length} transaksi · ${salesPcs} pcs</small></div></div>`;
  const qa = [
    ["kasir", "cart", "Buka Kasir"],
    ...(isMgr() ? [["po", "truck", "Catat barang datang"], ["item", "tag", "Tambah barang"]] : [["absen", "clock", "Absensi"], ["check", "check", "Checklist shift"], ["stok", "tag", "Cek stok"]]),
    ...(isOwner() ? [["kas", "wallet", "Catat kas / bank"]] : []),
  ].map(([k, ic, t]) => `<button class="qa-btn" type="button" data-qa="${k}"><span class="qa-ic">${icon(ic, 20)}</span><span>${t}</span></button>`).join("");
  $("#main").innerHTML = `${hero}<div class="qa-row">${qa}</div>${top}${charts}
    <div class="grid gmain">
      ${card("Perlu dimasukkan ke stok", `${notInPos.length} kedatangan belum masuk stok`, posTable, { footer: `${icon("truck", 14)} <a href="#" data-go="barang" data-filter="belum_stok" style="color:inherit">Lihat semua di Form Receiving</a>` })}
      ${card("Barang datang terbaru", "5 kedatangan terakhir", tl ? `<ul class="tl">${tl}</ul>` : '<p class="muted small">Belum ada kedatangan.</p>')}
    </div>`;

  const afterGo = (fn) => setTimeout(fn, 300);
  $$("[data-qa]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.qa;
    if (k === "po") { state.recView = "new"; go("barang"); }
    else if (k === "item") { go("produk"); afterGo(() => $("#btn-add")?.click()); }
    else if (k === "kas") { go("kas"); afterGo(() => $("details.fold")?.setAttribute("open", "")); }
    else go({ kasir: "kasir", absen: "absensi", check: "checklist", stok: "produk" }[k]);
  }));
  if (isMgr()) bindApprovals();
  if (isOwner()) bindPoCard();
  $$("[data-go]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (a.dataset.filter) state.recFilter = a.dataset.filter;
      go(a.dataset.go);
    })
  );
};

