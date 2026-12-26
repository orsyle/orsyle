/* =====================================================================
   HALAMAN KEUANGAN (khusus Owner): Kas & Bank, Laporan, Aset, Pengaturan
   ===================================================================== */

const COA_TYPE_LABEL = {
  asset: "Aset", contra_asset: "Aset (pengurang)", liability: "Liabilitas", equity: "Ekuitas",
  revenue: "Pendapatan", cogs: "Harga pokok", expense: "Beban operasional",
  other_income: "Pendapatan lain", other_expense: "Beban lain",
};
const coaLabel = (c) => (c.code === "2-1100" ? "Bayar utang usaha lama (saldo awal)" : c.name);
const accLabel = (a) => `${a.name} (${a.kind === "cash" ? "Kas" : "Bank"})`;

// Operasional = pendapatan usaha, HPP, beban operasional (+ bayar utang usaha lama). Selain itu = non-operasional
const isOpsCode = (coa, code) => {
  const c = coa.find((x) => x.code === code);
  return !c || ["revenue", "cogs", "expense"].includes(c.type) || c.code === "2-1100";
};

// Bukti (foto / PDF) untuk satu transaksi kas
async function trxProof(t, label) {
  const docs = unwrap(await sb.from("documents").select("*").eq("trx_id", t.id).order("created_at"));
  openModal("Bukti transaksi", `<p class="muted small">${esc(label)} · ${t.direction === "in" ? "Masuk" : "Keluar"} ${rp(t.amount)}</p>
    ${tbl([{ h: "File", cls: "wrap" }, { h: "Tanggal" }, { h: "" }], docs.map((d) => [esc(d.file_name), fmtDate(d.doc_date),
      `<div class="row"><button type="button" class="btn small" data-pv="${d.id}">Lihat</button><button type="button" class="btn small danger" data-pd="${d.id}">Hapus</button></div>`]), { empty: "Belum ada bukti." })}
    <hr class="sep">
    <label>Tambah bukti (foto / PDF, maks 10 MB) <input type="file" name="file" accept="image/*,application/pdf"></label>`,
    async (f) => {
      const file = f.get("file");
      if (!file || !file.size) return;
      await uploadDocument({ type: "bukti_transaksi", date: t.trx_date, trxId: t.id, note: null, file, label: `Bukti ${t.direction === "in" ? "uang masuk" : "uang keluar"} ${t.description || ""} ${t.trx_date}` });
      toast("Bukti diunggah");
      go("kas");
    }, "Unggah");
  $$("[data-pv]", $("#modal-body")).forEach((b) => b.addEventListener("click", () => safe(() => viewDocument(docs.find((d) => d.id === b.dataset.pv).file_path))));
  $$("[data-pd]", $("#modal-body")).forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus bukti ini?")) return;
    safe(async () => { await deleteDocument(docs.find((d) => d.id === b.dataset.pd)); closeModal(); toast("Bukti dihapus"); go("kas"); });
  }));
}

/* =====================================================================
   KAS & BANK
   ===================================================================== */
PAGES.kas = async function () {
  const data = await loadBooks();
  const tab = state.kasTab || "trx";
  const month = state.kasMonth || today().slice(0, 7);
  const from = monthStart(month + "-01"), to = monthEnd(month + "-01");
  const activeAccs = data.accounts.filter((a) => a.active);
  const accName = (id) => (data.accounts.find((a) => a.id === id) || {}).name || "-";
  const coaName = (code) => (data.coa.find((c) => c.code === code) || {}).name || code;

  const bal = Calc.balancesAt(data, today());
  const total = bal.reduce((s, b) => s + b.balance, 0);
  const cards = `<div class="card bal-hero mb"><div class="bal-l">Saldo berjalan</div>
    <div class="bal-v">${rp(total)}</div>
    <div class="bal-s">Total semua kas & bank saat ini (${fmtDate(today())})</div>
    <div class="bal-accs">${bal.filter((b) => data.accounts.find((a) => a.id === b.id).active || b.balance !== 0)
      .map((b) => `<div class="bal-acc"><span>${esc(b.name)} <em>${b.kind === "cash" ? "Kas" : "Bank"}</em></span><b>${rp(b.balance)}</b></div>`).join("")}</div></div>`;

  const monthPicker = `<label style="margin:0">Bulan <input type="month" id="k-month" value="${month}"></label>`;
  let body = "";

  if (tab === "trx") {
    const grpF = state.kasGrp || "all";
    // pembayaran ke brand (DP / cicilan / pelunasan) ikut tampil sebagai "Pembelian Barang Dagang"; dikelola dari PO
    const poRows = (data.payments || []).filter((pp) => inMonth(pp.pay_date, from, to)).map((pp) => {
      const rc = (data.receipts || []).find((x) => x.id === pp.receipt_id) || {};
      const kindTxt = { dp: "DP", cicilan: "Cicilan", pelunasan: "Pelunasan" }[pp.pay_kind] || "Bayar";
      return { id: "po-" + pp.id, source: "po", receipt_id: pp.receipt_id, pay_id: pp.id, trx_date: pp.pay_date, direction: "out", amount: pp.amount, account_id: pp.account_id,
        coa_code: "__po", description: `${kindTxt} ${rc.brand || ""}${rc.invoice_no || rc.po_no ? " · " + (rc.invoice_no || rc.po_no) : ""}`.trim() };
    });
    const isOpsT = (t) => t.source === "po" || isOpsCode(data.coa, t.coa_code);
    const rowsAll = [...data.transactions.filter((t) => inMonth(t.trx_date, from, to)), ...poRows].sort((x, y) => (x.trx_date < y.trx_date ? 1 : x.trx_date > y.trx_date ? -1 : 0));
    const rowsOps = rowsAll.filter(isOpsT), rowsNon = rowsAll.filter((t) => !isOpsT(t));
    const rows = grpF === "ops" ? rowsOps : grpF === "non" ? rowsNon : rowsAll;
    const sumDir = (rs, d) => rs.filter((t) => t.direction === d).reduce((x, t) => x + Number(t.amount), 0);
    const proofs = await fetchAll(() => sb.from("documents").select("id, trx_id").eq("doc_type", "bukti_transaksi").not("trx_id", "is", null));
    const proofN = {};
    proofs.forEach((d) => (proofN[d.trx_id] = (proofN[d.trx_id] || 0) + 1));
    state._kasRows = rows;

    body = `
      <div class="note">Penjualan dari <b>Kasir (POS)</b> masuk otomatis (baris berlabel POS, 1 baris per hari per rekening). Catat di sini penjualan di luar kasir (online / marketplace), biaya, dan transaksi lain. Pembayaran ke brand dicatat di <b>Barang Datang</b>, pembelian aset di <b>Aset</b>, pemindahan uang antar rekening di tab <b>Transfer</b>.</div>
      ${card("Catat transaksi kas / bank", "Pilih jenis, arah, dan akun. Bukti transaksi boleh langsung dilampirkan",
        `<form id="trx-form">
          <div class="kind-pick two">
            <label class="kp k-restock on"><input type="radio" name="grp" value="ops" checked><span><b>Operasional</b><small>Penjualan di luar kasir, gaji, sewa, listrik, iklan, packing, dll</small></span></label>
            <label class="kp k-repl"><input type="radio" name="grp" value="non"><span><b>Non-Operasional</b><small>Bunga, denda, jual aset, modal pemilik, prive, pinjaman</small></span></label>
          </div>
          <div class="fgrid">
            <label>Tanggal <input type="date" name="trx_date" value="${today()}" required></label>
            <label>Arah <select name="direction" id="trx-dir"><option value="in">Uang masuk</option><option value="out" selected>Uang keluar</option></select></label>
            <label>Akun (COA) <select name="coa_code" id="trx-coa" required></select></label>
            <label>Rekening <select name="account_id" required>${activeAccs.map((a) => `<option value="${a.id}">${esc(accLabel(a))}</option>`).join("")}</select></label>
            <label>Jumlah (Rp) <input type="number" inputmode="decimal" name="amount" min="1" step="any" required></label>
            <label>Keterangan <input name="description" placeholder="Isi keterangan (opsional)"></label>
            <label class="full">Bukti transaksi (foto / PDF, maks 10 MB, opsional) <input type="file" name="file" accept="image/*,application/pdf"></label>
          </div><button class="btn dark" type="submit" id="trx-save">Simpan</button></form>`, { fold: true })}
      <div class="card mon-sum mb"><div class="mon-h"><div><h3>Pemasukan & pengeluaran</h3><span class="sub">Ganti bulan untuk melihat bulan lain. Transfer antar rekening tidak dihitung</span></div>${monthPicker}</div>
        <div class="mon-grid">
          <div class="mon-box"><span>Pemasukan</span><b>${rp(sumDir(rowsAll, "in"))}</b><small>Operasional ${rp(sumDir(rowsOps, "in"))} · Non-operasional ${rp(sumDir(rowsNon, "in"))}</small></div>
          <div class="mon-box"><span>Pengeluaran</span><b>${rp(sumDir(rowsAll, "out"))}</b><small>Operasional ${rp(sumDir(rowsOps, "out"))} · Non-operasional ${rp(sumDir(rowsNon, "out"))}</small></div>
          <div class="mon-box"><span>Selisih bulan ini</span><b>${rp(sumDir(rowsAll, "in") - sumDir(rowsAll, "out"))}</b><small>Pemasukan dikurangi pengeluaran</small></div>
        </div></div>
      ${card("Riwayat transaksi", new Date(month + "-01T00:00:00").toLocaleDateString("id-ID", { month: "long", year: "numeric" }), `<div class="row mb">${seg([["all", "Semua"], ["ops", "Operasional"], ["non", "Non-operasional"]], grpF, "data-grp")}</div>` + tbl(
        [{ h: "Tanggal" }, { h: "Kelompok" }, { h: "Akun", cls: "wrap" }, { h: "Rekening" }, { h: "Keterangan", cls: "wrap" }, { h: "Masuk", cls: "right" }, { h: "Keluar", cls: "right" }, { h: "Bukti" }, { h: "" }],
        rows.map((t) => {
          const isPo = t.source === "po", pos = t.source !== "manual", n = proofN[t.id] || 0;
          if (isPo) return [fmtDate(t.trx_date), '<span class="kind k-restock">Operasional</span>', "Pembelian Barang Dagang", esc(accName(t.account_id)), esc(t.description), "-", rp(t.amount),
            `<button class="btn small" data-openpo="${t.receipt_id}" type="button">Buka PO</button>`, ""];
          return [fmtDate(t.trx_date),
            pos ? `<span class="badge line">${t.source === "shopify" ? "Shopify" : "POS"}</span>` : isOpsT(t) ? '<span class="kind k-restock">Operasional</span>' : '<span class="kind k-repl">Non-op</span>',
            esc(coaName(t.coa_code)), esc(accName(t.account_id)), esc(t.description),
            t.direction === "in" ? rp(t.amount) : "-", t.direction === "out" ? rp(t.amount) : "-",
            pos ? '<span class="muted small">-</span>' : `<button class="btn small" data-proof="${t.id}" type="button">${n ? `Bukti (${n})` : "+ Bukti"}</button>`,
            pos ? "" : `<button class="btn small danger" data-deltrx="${t.id}">Hapus</button>`];
        }),
        { empty: "Belum ada transaksi di bulan ini." }))}`;
  } else if (tab === "trf") {
    const rows = data.transfers.filter((t) => inMonth(t.trx_date, from, to)).sort((a, b) => (a.trx_date < b.trx_date ? 1 : -1));
    body = `
      ${card("Transfer antar rekening", "Memindahkan uang tanpa mengubah laba rugi (mis. setor tunai ke bank)",
        `<form id="trf-form"><div class="fgrid">
          <label>Tanggal <input type="date" name="trx_date" value="${today()}" required></label>
          <label>Dari rekening <select name="from_account" required>${activeAccs.map((a) => `<option value="${a.id}">${esc(accLabel(a))}</option>`).join("")}</select></label>
          <label>Ke rekening <select name="to_account" required>${activeAccs.map((a, i) => `<option value="${a.id}" ${i === 1 ? "selected" : ""}>${esc(accLabel(a))}</option>`).join("")}</select></label>
          <label>Jumlah (Rp) <input type="number" inputmode="decimal" name="amount" min="1" step="any" required></label>
          <label class="full">Catatan <input name="note" placeholder="Isi catatan (opsional)"></label>
        </div><button class="btn dark" type="submit">Simpan transfer</button></form>`)}
      ${card("Riwayat transfer", "", tbl(
        [{ h: "Tanggal" }, { h: "Dari" }, { h: "Ke" }, { h: "Jumlah", cls: "right" }, { h: "Catatan", cls: "wrap" }, { h: "" }],
        rows.map((t) => [fmtDate(t.trx_date), esc(accName(t.from_account)), esc(accName(t.to_account)), rp(t.amount), esc(t.note), `<button class="btn small danger" data-deltrf="${t.id}">Hapus</button>`]),
        { empty: "Belum ada transfer di bulan ini." }), { action: monthPicker })}`;
  } else {
    const accId = state.kasAcc && data.accounts.some((a) => a.id === state.kasAcc) ? state.kasAcc : data.accounts[0]?.id;
    const lf = state.kasFrom || from, lt = state.kasTo || to;
    const lg = accId ? Calc.ledger(data, accId, lf, lt) : null;
    const rows = lg
      ? [[fmtDate(lf), "<b>Saldo awal</b>", "", "", `<b>${rp(lg.opening)}</b>`],
         ...lg.rows.map((e) => [fmtDate(e.date), esc(e.label), e.in ? rp(e.in) : "-", e.out ? rp(e.out) : "-", rp(e.balance)]),
         [fmtDate(lt), "<b>Saldo akhir</b>", `<b>${rp(lg.totalIn)}</b>`, `<b>${rp(lg.totalOut)}</b>`, `<b>${rp(lg.closing)}</b>`]]
      : [];
    body = `
      ${card("Mutasi rekening", "Buku kas / bank dengan saldo berjalan",
        `<div class="row end mb no-print">
          <label>Rekening <select id="l-acc">${data.accounts.map((a) => `<option value="${a.id}" ${a.id === accId ? "selected" : ""}>${esc(accLabel(a))}</option>`).join("")}</select></label>
          <label>Dari <input type="date" id="l-from" value="${lf}"></label>
          <label>Sampai <input type="date" id="l-to" value="${lt}"></label>
          <button class="btn" id="btn-print">Cetak</button></div>` +
        tbl([{ h: "Tanggal" }, { h: "Keterangan", cls: "wrap" }, { h: "Masuk", cls: "right" }, { h: "Keluar", cls: "right" }, { h: "Saldo", cls: "right" }], rows, { empty: "Belum ada rekening." }))}`;
  }

  $("#main").innerHTML = `${cards}
    ${tabsHtml([["trx", "Transaksi"], ["trf", "Transfer"], ["mut", "Mutasi Rekening"]], tab)}${body}`;

  bindTabs("kasTab", () => go("kas"));
  const km = $("#k-month");
  if (km) km.addEventListener("change", () => { state.kasMonth = km.value || today().slice(0, 7); go("kas"); });

  const tf = $("#trx-form");
  if (tf) {
    const sel = $("#trx-coa"), dirSel = $("#trx-dir");
    const grpOf = () => tf.querySelector('[name="grp"]:checked').value;
    const fill = () => {
      $$("#trx-form .kp").forEach((l) => l.classList.toggle("on", l.querySelector("input").checked));
      const list = data.coa.filter((c) => c.input_dir && c.active && (grpOf() === "ops") === isOpsCode(data.coa, c.code) && (c.input_dir === dirSel.value || c.input_dir === "both"));
      const groups = {};
      list.forEach((c) => (groups[c.grp] = groups[c.grp] || []).push(c));
      sel.innerHTML = Object.entries(groups).map(([g, cs]) => `<optgroup label="${esc(g)}">${cs.map((c) => `<option value="${c.code}">${esc(coaLabel(c))}</option>`).join("")}</optgroup>`).join("")
        || '<option value="">(belum ada akun untuk pilihan ini)</option>';
    };
    tf.querySelectorAll('[name="grp"]').forEach((r) => r.addEventListener("change", fill));
    dirSel.addEventListener("change", fill);
    fill();
    tf.addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(tf);
        if (!f.get("coa_code")) throw new Error("Pilih akun (COA) terlebih dahulu");
        const btn = $("#trx-save");
        btn.disabled = true;
        try {
          const row = unwrap(await sb.from("transactions").insert({
            trx_date: f.get("trx_date"), coa_code: f.get("coa_code"), account_id: f.get("account_id"),
            direction: f.get("direction"), amount: Number(f.get("amount")), description: f.get("description").trim() || null,
          }).select("id").single());
          const file = f.get("file");
          if (file && file.size) {
            try { await uploadDocument({ type: "bukti_transaksi", date: f.get("trx_date"), trxId: row.id, note: null, file, label: `Bukti ${f.get("direction") === "in" ? "uang masuk" : "uang keluar"} ${f.get("description") || ""} ${f.get("trx_date")}` }); }
            catch (err) { toast("Transaksi tersimpan, tetapi bukti gagal diunggah: " + err.message, true); go("kas"); return; }
          }
          toast("Transaksi disimpan");
          go("kas");
        } finally { btn.disabled = false; }
      });
    });
  }
  bindSeg("kasGrp", () => go("kas"), "data-grp");
  $$("[data-proof]").forEach((b) => b.addEventListener("click", () => safe(() => trxProof(state._kasRows.find((t) => t.id === b.dataset.proof), `${fmtDate(state._kasRows.find((t) => t.id === b.dataset.proof).trx_date)} · ${coaName(state._kasRows.find((t) => t.id === b.dataset.proof).coa_code)}`))));
  $$("[data-openpo]").forEach((b) => b.addEventListener("click", () => { state.recView = b.dataset.openpo; go("barang"); }));
  $$("[data-deltrx]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus transaksi ini beserta bukti yang dilampirkan?")) return;
    safe(async () => {
      const docs = unwrap(await sb.from("documents").select("*").eq("trx_id", b.dataset.deltrx));
      for (const d of docs) await deleteDocument(d);
      unwrap(await sb.from("transactions").delete().eq("id", b.dataset.deltrx));
      go("kas");
    });
  }));

  const trf = $("#trf-form");
  if (trf) trf.addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(trf);
      if (f.get("from_account") === f.get("to_account")) throw new Error("Rekening asal dan tujuan harus berbeda");
      unwrap(await sb.from("transfers").insert({
        trx_date: f.get("trx_date"), from_account: f.get("from_account"), to_account: f.get("to_account"),
        amount: Number(f.get("amount")), note: f.get("note").trim() || null,
      }));
      toast("Transfer disimpan");
      go("kas");
    });
  });
  $$("[data-deltrf]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus transfer ini?")) return;
    safe(async () => { unwrap(await sb.from("transfers").delete().eq("id", b.dataset.deltrf)); go("kas"); });
  }));

  const la = $("#l-acc");
  if (la) {
    const upd = () => { state.kasAcc = la.value; state.kasFrom = $("#l-from").value || from; state.kasTo = $("#l-to").value || to; go("kas"); };
    la.addEventListener("change", upd); $("#l-from").addEventListener("change", upd); $("#l-to").addEventListener("change", upd);
    $("#btn-print").addEventListener("click", () => window.print());
  }
};
const inMonth = (d, a, b) => d >= a && d <= b;

/* =====================================================================
   LAPORAN KEUANGAN
   ===================================================================== */
const FIN_COLS = 5;
const finSec = (t) => `<tr class="sec"><td colspan="${FIN_COLS}">${esc(t)}</td></tr>`;
// satu baris laporan: kolom Kode | Keterangan | Periode ini | % | Periode lalu
function finRow(cls, code, name, cur, prev, base) {
  return `<tr class="${cls}"><td class="code">${esc(code || "")}</td><td>${esc(name)}</td>
    <td class="num">${cur === null ? "" : nf(cur)}</td><td class="pct">${base && cur !== null ? pctText(cur, base) : ""}</td>
    <td class="num">${prev === null ? "" : nf(prev)}</td></tr>`;
}
// gabungkan baris periode ini dan periode lalu berdasarkan kunci
function mergeLines(curLines, prevLines, keyFn = (l) => l.code || l.name) {
  const map = new Map();
  curLines.forEach((l) => map.set(keyFn(l), { code: l.code, name: l.name, cur: l.value, prev: 0 }));
  prevLines.forEach((l) => {
    const k = keyFn(l);
    if (map.has(k)) map.get(k).prev = l.value;
    else map.set(k, { code: l.code, name: l.name, cur: 0, prev: l.value });
  });
  return [...map.values()];
}
const finHead = (name, sub) => `<div class="fin-head"><div class="co">${esc(CONFIG.BUSINESS_NAME)}</div><div class="nm">${esc(name)}</div>
  <div class="pr">${sub}</div><div class="pr">Disajikan dalam Rupiah</div></div>`;
const finFoot = () => `<div class="fin-foot"><span>Dicetak ${fmtDate(today())} oleh ${esc(me.full_name || me.username)}</span><span>${esc(CONFIG.BUSINESS_NAME)} System</span></div>`;
const finTable = (rows, heads = ["Periode ini", "%", "Periode lalu"]) =>
  `<div class="table-wrap"><table class="fin"><thead><tr><th class="code">Kode</th><th>Keterangan</th><th class="num">${heads[0]}</th><th class="pct">${heads[1]}</th><th class="num">${heads[2]}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
const periodStr = (f, t) => `Periode ${fmtDate(f)} s/d ${fmtDate(t)}`;

PAGES.laporan = async function () {
  const data = await loadBooks();
  const tab = state.reportTab || "pl";
  if (!state.repFrom) { state.repFrom = monthStart(today()); state.repTo = monthEnd(today()); }
  const periodTabs = ["pl", "cf", "eq", "dep"];
  const body = { pl: reportPL, bs: reportBS, cf: reportCF, eq: reportEQ, dep: reportDep, inv: reportInv }[tab](data);

  const lastMonth = Calc.shiftMonthStart(monthStart(today()), -1);
  $("#main").innerHTML = `
    ${tabsHtml([["pl", "Laba Rugi"], ["bs", "Neraca"], ["cf", "Arus Kas"], ["eq", "Perubahan Ekuitas"], ["dep", "Penyusutan Aset"], ["inv", "Persediaan Akhir"]], tab)}
    ${tab !== "inv" ? `<div class="card no-print"><div class="card-b"><div class="row end">
      ${tab === "bs" ? "" : `<label>Dari <input type="date" id="r-from" value="${state.repFrom}"></label>`}
      <label>${tab === "bs" ? "Posisi per tanggal" : "Sampai"} <input type="date" id="r-to" value="${state.repTo}"></label>
      <button class="btn" data-preset="this">Bulan ini</button>
      <button class="btn" data-preset="last">Bulan lalu</button>
      <button class="btn" data-preset="year">Tahun ini</button>
      <button class="btn dark" id="btn-print">Cetak / PDF</button>
    </div></div></div>` : ""}
    <div class="card"><div class="card-b"><div class="fin-wrap">${body}</div></div></div>`;

  bindTabs("reportTab", () => go("laporan"));
  const setRange = (f, t) => { state.repFrom = f; state.repTo = t; go("laporan"); };
  const rf = $("#r-from"), rt = $("#r-to");
  if (rf) rf.addEventListener("change", () => setRange(rf.value || state.repFrom, state.repTo));
  if (rt) rt.addEventListener("change", () => setRange(state.repFrom, rt.value || state.repTo));
  $$("[data-preset]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.preset;
    if (k === "this") setRange(monthStart(today()), monthEnd(today()));
    if (k === "last") setRange(lastMonth, Calc.monthEndOf(lastMonth));
    if (k === "year") setRange(today().slice(0, 4) + "-01-01", today().slice(0, 4) + "-12-31");
  }));
  const pb = $("#btn-print");
  if (pb) pb.addEventListener("click", () => window.print());
  if (tab === "inv") bindInventory();
  void periodTabs;
};

/* ----- Laba Rugi ----- */
function reportPL(data) {
  const [pf, pt] = Calc.prevPeriod(state.repFrom, state.repTo);
  const c = Calc.profitLoss(data, state.repFrom, state.repTo), p = Calc.profitLoss(data, pf, pt);
  const B = c.revenue;
  let h = "";
  h += finSec("Pendapatan Usaha");
  mergeLines(c.revenueLines, p.revenueLines).forEach((l) => (h += finRow("sub", l.code, l.name, l.cur, l.prev, B)));
  h += finRow("total", "", "Penjualan Bersih", c.revenue, p.revenue, B);

  h += finSec("Harga Pokok Penjualan");
  h += finRow("sub", "1-1300", "Persediaan awal", c.invBegin, p.invBegin, B);
  h += finRow("sub", "", "Pembelian barang dagang (PO dan kedatangan)", c.purchases, p.purchases, B);
  mergeLines(c.freightLines, p.freightLines).forEach((l) => (h += finRow("sub", l.code, l.name, l.cur, l.prev, B)));
  h += finRow("sub", "1-1300", c.transitEnd ? "Persediaan akhir (termasuk barang PO dalam perjalanan)" : "Persediaan akhir", -c.invEnd, -p.invEnd, B);
  h += finRow("total", "5-1100", "Harga Pokok Penjualan (HPP)", c.cogs, p.cogs, B);
  h += finRow("total", "", "LABA KOTOR", c.grossProfit, p.grossProfit, B);

  h += finSec("Beban Operasional");
  const names = [...new Set([...c.opexGroups.map((g) => g.name), ...p.opexGroups.map((g) => g.name)])];
  names.forEach((n) => {
    const gc = c.opexGroups.find((g) => g.name === n) || { lines: [], total: 0 };
    const gp = p.opexGroups.find((g) => g.name === n) || { lines: [], total: 0 };
    h += finRow("grp", "", n, gc.total, gp.total, B);
    mergeLines(gc.lines, gp.lines).forEach((l) => (h += finRow("sub", l.code, l.name, l.cur, l.prev, B)));
  });
  h += finRow("total", "", "Total Beban Operasional", c.opex, p.opex, B);
  h += finRow("total", "", "LABA USAHA (OPERASIONAL)", c.operatingProfit, p.operatingProfit, B);

  h += finSec("Pendapatan & Beban Non-Operasional (Lain-lain)");
  mergeLines(c.otherIncomeLines, p.otherIncomeLines).forEach((l) => (h += finRow("sub", l.code, l.name, l.cur, l.prev, B)));
  mergeLines(c.otherExpenseLines.map((l) => ({ ...l, value: -l.value })), p.otherExpenseLines.map((l) => ({ ...l, value: -l.value })))
    .forEach((l) => (h += finRow("sub", l.code, l.name, l.cur, l.prev, B)));
  h += finRow("total", "", "Total Non-Operasional", c.otherIncome - c.otherExpense, p.otherIncome - p.otherExpense, B);
  h += finRow("grand", "", "LABA (RUGI) BERSIH", c.net, p.net, B);

  const warn = !c.invEndFilled
    ? `<div class="note no-print">Persediaan akhir periode ini <b>belum diisi</b> (tab Persediaan Akhir). Laporan memakai nilai persediaan terakhir yang ada, sehingga HPP dan laba bisa kurang akurat.</div>` : "";
  return `${warn}${finHead("Laporan Laba Rugi", `${periodStr(c.from, c.to)}<br>Pembanding: ${periodStr(pf, pt)}`)}${finTable(h)}${finFoot()}`;
}

/* ----- Neraca ----- */
function reportBS(data) {
  const to = state.repTo;
  const prevDate = Calc.addDays(Calc.shiftMonthStart(to.slice(0, 7) + "-01", 0), -1); // akhir bulan sebelumnya
  const c = Calc.balanceSheet(data, to), p = Calc.balanceSheet(data, prevDate);
  let h = "";
  const R = (cls, code, name, cv, pv) => finRow(cls, code, name, cv, pv, 0);
  h += finSec("Aset");
  h += finRow("grp", "", "Aset Lancar", null, null);
  c.cashLines.forEach((l, i) => (h += R("sub", l.kind === "cash" ? "1-1100" : "1-1200", `${l.kind === "cash" ? "Kas" : "Bank"} — ${l.name}`, l.balance, (p.cashLines[i] || {}).balance || 0)));
  h += R("sub", "1-1300", "Persediaan Barang Dagang", c.inventory, p.inventory);
  if (c.inTransit || p.inTransit) h += R("sub", "1-1300", "Barang PO dalam perjalanan (belum datang)", c.inTransit, p.inTransit);
  h += R("total", "", "Total Aset Lancar", c.currentAssets, p.currentAssets);
  h += finRow("grp", "", "Aset Tetap", null, null);
  mergeLines(c.fixedLines, p.fixedLines).forEach((l) => (h += R("sub", l.code, l.name, l.cur, l.prev)));
  h += R("sub", "1-2900", "Akumulasi Penyusutan", -c.accum, -p.accum);
  h += R("total", "", "Nilai Buku Aset Tetap", c.fixedNet, p.fixedNet);
  h += R("grand", "", "TOTAL ASET", c.totalAssets, p.totalAssets);

  h += finSec("Liabilitas & Ekuitas");
  h += finRow("grp", "", "Liabilitas", null, null);
  h += R("sub", "2-1100", "Utang Usaha (Brand/Supplier)", c.ap, p.ap);
  h += R("sub", "2-2100", "Utang Bank / Pinjaman", c.loan, p.loan);
  h += R("total", "", "Total Liabilitas", c.totalLiab, p.totalLiab);
  h += finRow("grp", "", "Ekuitas", null, null);
  h += R("sub", "3-1100", "Modal Pemilik", c.modalAwal + c.modalTambahan, p.modalAwal + p.modalTambahan);
  h += R("sub", "3-1200", "Prive (Penarikan Pemilik)", c.prive, p.prive);
  h += R("sub", "3-2100", "Laba Ditahan", c.retained, p.retained);
  h += R("sub", "3-2200", "Laba Tahun Berjalan", c.current, p.current);
  h += R("total", "", "Total Ekuitas", c.totalEquity, p.totalEquity);
  h += R("grand", "", "TOTAL LIABILITAS DAN EKUITAS", c.totalLE, p.totalLE);

  const ok = `<p class="check-ok">${c.balanced ? "✓ Neraca seimbang (Total Aset = Total Liabilitas + Ekuitas)." : "! Neraca tidak seimbang, selisih " + rp(c.diff) + ". Periksa saldo awal di menu Pengaturan."}</p>`;
  return `${finHead("Neraca", `Per ${fmtDate(c.asOf)}<br>Pembanding: per ${fmtDate(p.asOf)}`)}${finTable(h, ["Per tanggal", "", "Akhir bulan lalu"])}${ok}${finFoot()}`;
}

/* ----- Arus Kas ----- */
function reportCF(data) {
  const [pf, pt] = Calc.prevPeriod(state.repFrom, state.repTo);
  const c = Calc.cashFlow(data, state.repFrom, state.repTo), p = Calc.cashFlow(data, pf, pt);
  const R = (cls, code, name, cv, pv) => finRow(cls, code, name, cv, pv, 0);
  let h = "";
  h += finSec("Arus Kas dari Aktivitas Operasi");
  h += finRow("grp", "", "Penerimaan kas", null, null);
  mergeLines(c.rec, p.rec).forEach((l) => (h += R("sub", l.code, l.name, l.cur, l.prev)));
  h += R("total", "", "Total penerimaan kas", c.receiptsTotal, p.receiptsTotal);
  h += finRow("grp", "", "Pengeluaran kas", null, null);
  mergeLines(c.pay, p.pay, (l) => l.code + "|" + l.name).forEach((l) => (h += R("sub", l.code, l.name, l.cur, l.prev)));
  h += R("total", "", "Total pengeluaran kas", c.paymentsTotal, p.paymentsTotal);
  { const cm = Calc.poCommitment(data, state.repTo), pm = Calc.poCommitment(data, pf);
    if (cm.total || pm.total) h += R("sub", "", "Memo: PO dan tagihan brand yang belum dibayar (akan keluar sebagai Pembelian Barang Dagang)", cm.total, pm.total); }
  h += R("total", "", "Kas Bersih dari Aktivitas Operasi", c.operating, p.operating);

  h += finSec("Arus Kas dari Aktivitas Investasi");
  mergeLines(c.investing, p.investing, (l) => l.name).forEach((l) => (h += R("sub", l.code, l.name, l.cur, l.prev)));
  h += R("total", "", "Kas Bersih dari Aktivitas Investasi", c.investingTotal, p.investingTotal);

  h += finSec("Arus Kas dari Aktivitas Pendanaan");
  mergeLines(c.fin, p.fin).forEach((l) => (h += R("sub", l.code, l.name, l.cur, l.prev)));
  h += R("total", "", "Kas Bersih dari Aktivitas Pendanaan", c.financing, p.financing);

  h += R("total", "", "KENAIKAN (PENURUNAN) KAS & BANK BERSIH", c.net, p.net);
  h += R("sub", "", "Saldo kas & bank awal periode", c.begin, p.begin);
  h += R("grand", "", "SALDO KAS & BANK AKHIR PERIODE", c.end, p.end);

  const sumA = (k) => c.accounts.reduce((s, a) => s + a[k], 0);
  const recon = `<h3 style="margin:22px 0 8px">Rekonsiliasi per rekening</h3>
    ${tbl([{ h: "Rekening" }, { h: "Saldo awal", cls: "right" }, { h: "Penerimaan", cls: "right" }, { h: "Pengeluaran", cls: "right" }, { h: "Transfer (bersih)", cls: "right" }, { h: "Saldo akhir", cls: "right" }],
      [...c.accounts.map((a) => [`${esc(a.name)} <span class="muted small">${a.kind === "cash" ? "Kas" : "Bank"}</span>`, nf(a.begin), nf(a.inflow), nf(a.outflow), nf(a.transfer), `<b>${nf(a.end)}</b>`]),
       ["<b>Total</b>", `<b>${nf(c.begin)}</b>`, `<b>${nf(sumA("inflow"))}</b>`, `<b>${nf(sumA("outflow"))}</b>`, `<b>${nf(sumA("transfer"))}</b>`, `<b>${nf(c.end)}</b>`]])}`;
  const ok = `<p class="check-ok">${c.matches ? "✓ Saldo akhir cocok dengan saldo seluruh rekening kas & bank." : "! Saldo tidak cocok, periksa data."}</p>`;
  return `${finHead("Laporan Arus Kas", `${periodStr(c.from, c.to)}<br>Pembanding: ${periodStr(pf, pt)}`)}${finTable(h)}${ok}${recon}${finFoot()}`;
}

/* ----- Perubahan Ekuitas ----- */
function reportEQ(data) {
  const e = Calc.equityChanges(data, state.repFrom, state.repTo);
  const rows = `${finSec("Perubahan Ekuitas Pemilik")}
    ${finRow("sub", "3-1100", "Ekuitas awal periode", e.begin, null, 0)}
    ${finRow("sub", "3-1100", "Penambahan modal", e.additions, null, 0)}
    ${finRow("sub", "3-1200", "Prive (penarikan pemilik)", e.prive, null, 0)}
    ${finRow("sub", "", "Laba (rugi) bersih periode berjalan", e.net, null, 0)}
    ${finRow("grand", "", "EKUITAS AKHIR PERIODE", e.end, null, 0)}`;
  const ok = `<p class="check-ok">${e.matches ? "✓ Sesuai dengan total ekuitas di Neraca." : "! Tidak sesuai dengan Neraca, periksa data."}</p>`;
  return `${finHead("Laporan Perubahan Ekuitas", periodStr(e.from, e.to))}${finTable(rows, ["Jumlah", "", ""])}${ok}${finFoot()}`;
}

/* ----- Penyusutan ----- */
function reportDep(data) {
  const from = state.repFrom, to = state.repTo;
  const cname = (code) => (data.coa.find((x) => x.code === code) || {}).name || code;
  let tCost = 0, tDep = 0, tAcc = 0, tNbv = 0;
  const rows = data.assets.map((a) => {
    const own = a.purchase_date <= to;
    const dep = own ? Math.max(0, Calc.depInPeriod(a, from, to)) : 0, acc = own ? Calc.accumUpTo(a, to) : 0, nbv = own ? Number(a.cost) - acc : 0;
    if (own) { tCost += Number(a.cost); tDep += dep; tAcc += acc; tNbv += nbv; }
    return [esc(a.name), esc(cname(a.coa_code)), fmtDate(a.purchase_date), nf(a.cost), nf(Calc.monthlyDep(a)), nf(dep), nf(acc), nf(nbv)];
  });
  rows.push(["<b>Total</b>", "", "", `<b>${nf(tCost)}</b>`, "", `<b>${nf(tDep)}</b>`, `<b>${nf(tAcc)}</b>`, `<b>${nf(tNbv)}</b>`]);
  return `${finHead("Jadwal Penyusutan Aset Tetap", periodStr(from, to))}
    ${tbl([{ h: "Aset" }, { h: "Kelompok", cls: "wrap" }, { h: "Tgl beli" }, { h: "Harga perolehan", cls: "right" }, { h: "Per bulan", cls: "right" }, { h: "Penyusutan periode", cls: "right" }, { h: "Akumulasi", cls: "right" }, { h: "Nilai buku", cls: "right" }], rows, { empty: "Belum ada aset." })}
    <p class="muted small">Metode garis lurus. Penyusutan diakui di akhir tiap bulan, dimulai dari bulan pembelian, dan berhenti saat umur manfaat habis.</p>${finFoot()}`;
}

/* ----- Persediaan akhir ----- */
function reportInv(data) {
  const snaps = [...data.snapshots].sort((a, b) => (a.period_end < b.period_end ? 1 : -1));
  state._snaps = snaps;
  return `<div class="note">Isi <b>nilai persediaan di akhir bulan</b>. Tombol <b>Isi dari stok sistem</b> menghitung otomatis dari stok di sistem x harga modal terakhir pada tanggal tersebut (lakukan stock opname dulu agar akurat). Nilai ini dipakai menghitung HPP di Laba Rugi dan persediaan di Neraca.</div>
    <form id="snap-form" class="mb"><div class="fgrid">
      <label>Akhir periode (tanggal terakhir bulan) <input type="date" name="period_end" value="${monthEnd(today())}" required></label>
      <label>Nilai persediaan (Rp) <input type="number" inputmode="decimal" name="value" id="snap-val" min="0" step="any" required></label>
      <div class="full"><button type="button" class="btn" id="btn-sysinv">Isi dari stok sistem</button> <span class="muted small" id="sysinv-note"></span></div>
      <label class="full">Catatan <input name="note" placeholder="Isi catatan (opsional)"></label>
    </div><button class="btn dark" type="submit">Simpan</button> <span class="muted small">Jika tanggal sudah ada, nilainya diperbarui.</span></form>
    ${tbl([{ h: "Akhir periode" }, { h: "Nilai persediaan", cls: "right" }, { h: "Catatan", cls: "wrap" }, { h: "" }],
      snaps.map((s) => [fmtDate(s.period_end), rp(s.value), esc(s.note), `<button class="btn small danger" data-delsnap="${s.id}">Hapus</button>`]), { empty: "Belum ada data." })}`;
}
function bindInventory() {
  $("#btn-sysinv").addEventListener("click", () => safe(async () => {
    const d = $('#snap-form [name="period_end"]').value;
    const v = unwrap(await sb.rpc("stock_value_at", { p_date: d }));
    $("#snap-val").value = Math.round(v);
    $("#sysinv-note").textContent = `Nilai stok sistem per ${fmtDate(d)}: ${rp(v)}. Periksa lalu simpan.`;
  }));
  $("#snap-form").addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(e.target);
      unwrap(await sb.from("inventory_snapshots").upsert({ period_end: f.get("period_end"), value: Number(f.get("value")), note: f.get("note").trim() || null }, { onConflict: "period_end" }));
      toast("Persediaan disimpan");
      go("laporan");
    });
  });
  $$("[data-delsnap]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus data persediaan ini?")) return;
    safe(async () => { unwrap(await sb.from("inventory_snapshots").delete().eq("id", b.dataset.delsnap)); go("laporan"); });
  }));
}

/* =====================================================================
   ASET
   ===================================================================== */
const ASSET_LIFE = { "1-2100": 48, "1-2200": 48, "1-2300": 48, "1-2400": 60, "1-2500": 96, "1-2600": 48 };

PAGES.aset = async function () {
  const [assets, coa, accounts, settings] = await Promise.all([
    sb.from("assets").select("*").order("purchase_date", { ascending: false }),
    sb.from("coa").select("*").order("code"),
    sb.from("cash_accounts").select("*").eq("active", true).order("sort"),
    sb.from("settings").select("*").eq("id", 1).single(),
  ]).then((r) => r.map(unwrap));
  const classes = coa.filter((c) => c.type === "asset" && c.code.startsWith("1-2") && c.code !== "1-2900");
  const cname = (code) => (coa.find((c) => c.code === code) || {}).name || code;
  const accName = (id) => (accounts.find((a) => a.id === id) || {}).name || "-";
  const t = today();
  let tCost = 0, tNbv = 0, tMonthly = 0;
  assets.forEach((a) => {
    if (a.purchase_date > t) return;
    const acc = Calc.accumUpTo(a, t);
    tCost += Number(a.cost); tNbv += Number(a.cost) - acc;
    if (acc < Number(a.cost) - Number(a.salvage_value)) tMonthly += Calc.monthlyDep(a);
  });

  const form = `<div class="note">Aset yang dibeli <b>pada/setelah tanggal mulai pembukuan</b> (${fmtDate(settings.book_start_date)}) dibayar dari rekening yang dipilih dan otomatis masuk Arus Kas (investasi). Aset lama (dibeli sebelum tanggal itu) cukup diisi tanggal beli aslinya; nilainya sudah termasuk di modal awal.</div>
    <form id="asset-form"><div class="fgrid">
      <label>Nama aset <input name="name" required placeholder="Isi nama aset"></label>
      <label>Kelompok aset <select name="coa_code" id="asset-cls">${classes.map((c) => `<option value="${c.code}">${esc(c.name)}</option>`).join("")}</select></label>
      <label>Tanggal beli <input type="date" name="purchase_date" id="asset-date" value="${t}" required></label>
      <label>Harga perolehan (Rp) <input type="number" inputmode="decimal" name="cost" min="1" step="any" required></label>
      <label>Nilai sisa / residu (Rp) <input type="number" inputmode="decimal" name="salvage_value" min="0" step="any" value="0"> <span class="muted small">Isi 0 bila dianggap habis. Jangan diisi sama dengan harga, nanti tidak disusutkan</span></label>
      <label>Umur manfaat (bulan) <input type="number" inputmode="numeric" name="life_months" id="asset-life" min="1" step="1" value="${ASSET_LIFE[classes[0]?.code] || 48}" required></label>
      <label id="asset-acc-wrap">Dibayar dari rekening <select name="account_id">${accounts.map((a) => `<option value="${a.id}">${esc(accLabel(a))}</option>`).join("")}</select></label>
      <label class="full">Catatan <input name="note" placeholder="Isi catatan (opsional)"></label>
    </div><button class="btn dark" type="submit">Simpan aset</button></form>`;

  $("#main").innerHTML = `
    <div class="grid g3 mb">
      ${stat("Total harga perolehan", rp(tCost), "Aset terdaftar", "building")}
      ${stat("Nilai buku saat ini", rp(tNbv), "Setelah akumulasi penyusutan", "wallet")}
      ${stat("Penyusutan per bulan", rp(tMonthly), "Aset yang masih disusutkan", "trend")}
    </div>
    ${card("Tambah aset", "Penyusutan garis lurus dihitung otomatis", form, { fold: true })}
    ${card(`Daftar aset (${assets.length})`, "", tbl(
      [{ h: "Aset", cls: "wrap" }, { h: "Kelompok", cls: "wrap" }, { h: "Tgl beli" }, { h: "Harga", cls: "right" }, { h: "Residu", cls: "right" }, { h: "Umur" }, { h: "Per bulan", cls: "right" }, { h: "Akumulasi", cls: "right" }, { h: "Nilai buku", cls: "right" }, { h: "Dibayar dari" }, { h: "" }],
      assets.map((a) => {
        const acc = a.purchase_date <= t ? Calc.accumUpTo(a, t) : 0;
        const noDep = Number(a.salvage_value) >= Number(a.cost);
        return [`${esc(a.name)}${a.note ? `<div class="muted small">${esc(a.note)}</div>` : ""}${noDep ? '<div class="small"><b>Residu sama dengan harga, jadi tidak disusutkan. Tekan Ubah.</b></div>' : ""}`, esc(cname(a.coa_code)), fmtDate(a.purchase_date), rp(a.cost), rp(a.salvage_value), `${a.life_months} bln`,
          rp(Calc.monthlyDep(a)), rp(acc), rp(Number(a.cost) - acc), a.account_id ? esc(accName(a.account_id)) : '<span class="muted">aset lama</span>',
          `<div class="row"><button class="btn small" data-editasset="${a.id}">Ubah</button><button class="btn small danger" data-delasset="${a.id}">Hapus</button></div>`];
      }), { empty: "Belum ada aset." }))}`;

  const syncAcc = () => $("#asset-acc-wrap").classList.toggle("hidden", $("#asset-date").value < settings.book_start_date);
  $("#asset-date").addEventListener("change", syncAcc); syncAcc();
  $("#asset-cls").addEventListener("change", (e) => { $("#asset-life").value = ASSET_LIFE[e.target.value] || 48; });

  $("#asset-form").addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(e.target);
      const cost = Number(f.get("cost")), salvage = Number(f.get("salvage_value") || 0);
      const date = f.get("purchase_date"), isNewBuy = date >= settings.book_start_date;
      if (salvage >= cost) throw new Error("Nilai sisa harus lebih kecil dari harga perolehan, kalau tidak aset tidak akan disusutkan. Isi 0 bila dianggap habis");
      if (isNewBuy && !f.get("account_id")) throw new Error("Pilih rekening pembayaran");
      unwrap(await sb.from("assets").insert({
        name: f.get("name").trim(), coa_code: f.get("coa_code"), purchase_date: date, cost, salvage_value: salvage,
        life_months: parseInt(f.get("life_months"), 10), account_id: isNewBuy ? f.get("account_id") : null, note: f.get("note").trim() || null,
      }));
      toast("Aset disimpan");
      go("aset");
    });
  });
  $$("[data-editasset]").forEach((b) => b.addEventListener("click", () => {
    const a = assets.find((x) => x.id === b.dataset.editasset);
    openModal(`Ubah aset: ${a.name}`, `<div class="fgrid">
      <label class="full">Nama aset <input name="name" value="${esc(a.name)}" required></label>
      <label>Nilai sisa / residu (Rp) <input type="number" inputmode="decimal" name="salvage_value" min="0" step="any" value="${a.salvage_value}"></label>
      <label>Umur manfaat (bulan) <input type="number" inputmode="numeric" name="life_months" min="1" step="1" value="${a.life_months}" required></label>
      <label class="full">Catatan <input name="note" value="${esc(a.note || "")}" placeholder="Isi catatan (opsional)"></label></div>
      <p class="muted small">Harga dan tanggal beli tidak diubah di sini (menyangkut kas). Bila salah, hapus lalu catat ulang.</p>`, async (f) => {
      const salvage = Number(f.get("salvage_value") || 0);
      if (salvage >= Number(a.cost)) throw new Error("Nilai sisa harus lebih kecil dari harga perolehan. Isi 0 bila dianggap habis");
      unwrap(await sb.from("assets").update({ name: f.get("name").trim(), salvage_value: salvage, life_months: parseInt(f.get("life_months"), 10), note: f.get("note").trim() || null }).eq("id", a.id));
      toast("Aset diperbarui"); go("aset");
    }, "Simpan");
  }));
  $$("[data-delasset]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus aset ini?")) return;
    safe(async () => { unwrap(await sb.from("assets").delete().eq("id", b.dataset.delasset)); go("aset"); });
  }));
};

/* =====================================================================
   PENGATURAN: Pembukuan, Rekening, Daftar Akun (COA)
   ===================================================================== */
PAGES.pengaturan = async function () {
  const tab = state.setTab || "book";
  const [s, accounts, coa] = await Promise.all([
    sb.from("settings").select("*").eq("id", 1).single(),
    sb.from("cash_accounts").select("*").order("sort"),
    sb.from("coa").select("*").order("code"),
  ]).then((r) => r.map(unwrap));

  let body = "";
  if (tab === "book") {
    body = card("Pengaturan pembukuan", "Isi sekali saat mulai memakai sistem",
      `<div class="note"><b>Tanggal mulai</b> adalah awal pembukuan di sistem ini; data sebelum tanggal itu tidak dihitung. Saldo awal tiap rekening diisi di tab <b>Rekening Kas & Bank</b>. Semua saldo awal harus sesuai kondisi nyata pada tanggal mulai agar Neraca seimbang.</div>
      <form id="set-form"><div class="fgrid">
        <label>Tanggal mulai pembukuan <input type="date" name="book_start_date" value="${s.book_start_date}" required></label>
        <label>Nilai persediaan awal (Rp) <input type="number" inputmode="decimal" name="opening_inventory" min="0" step="any" value="${s.opening_inventory}" required></label>
        <label>Utang usaha awal ke brand (Rp) <input type="number" inputmode="decimal" name="opening_payable" min="0" step="any" value="${s.opening_payable}" required></label>
        <label>Utang bank / pinjaman awal (Rp) <input type="number" inputmode="decimal" name="opening_loan" min="0" step="any" value="${s.opening_loan}" required></label>
      </div><button class="btn dark" type="submit">Simpan pengaturan</button>
      <p class="muted small">Mengubah pengaturan ini setelah ada transaksi akan mengubah seluruh laporan. Lakukan dengan hati-hati.</p></form>`);
  } else if (tab === "acc") {
    body = card("Tambah rekening", "Kas dan bank dipisah. Bisa lebih dari satu bank",
      `<form id="acc-form"><div class="fgrid">
        <label>Nama rekening <input name="name" required placeholder="Isi nama rekening"></label>
        <label>Jenis <select name="kind"><option value="cash">Kas (tunai)</option><option value="bank">Bank</option></select></label>
        <label>Saldo awal (Rp) <input type="number" inputmode="decimal" name="opening_balance" step="any" value="0" required></label>
      </div><button class="btn dark" type="submit">+ Tambah rekening</button></form>`) +
      card("Daftar rekening", "Saldo awal = saldo pada tanggal mulai pembukuan " + fmtDate(s.book_start_date),
        tbl([{ h: "Nama" }, { h: "Jenis" }, { h: "Saldo awal", cls: "right" }, { h: "Status" }, { h: "" }],
          accounts.map((a) => [esc(a.name), a.kind === "cash" ? "Kas" : "Bank", rp(a.opening_balance), `<span class="badge ${a.active ? "dark" : "dash"}">${a.active ? "Aktif" : "Nonaktif"}</span>`,
            `<div class="row"><button class="btn small" data-editacc="${a.id}">Ubah</button><button class="btn small" data-toggleacc="${a.id}">${a.active ? "Nonaktifkan" : "Aktifkan"}</button></div>`])));
  } else if (tab === "geo") {
    const on = s.store_lat != null && s.store_lng != null;
    body = card("Lokasi absen", "Karyawan hanya bisa absen bila berada dekat titik toko",
      `<div class="note">Berdirilah di titik absen (mis. dekat kasir), buka halaman ini di HP, lalu tekan <b>Pakai lokasi saya sekarang</b>. Radius default <b>5 meter</b>. GPS HP biasanya akurat ±3–15 meter, jadi bila karyawan yang sudah di toko sering ditolak, besarkan radius sedikit (mis. 10–15 m). ${on ? "" : "<b>Selama titik belum diatur, absen belum dibatasi jarak.</b>"}</div>
      <form id="geo-form"><div class="fgrid">
        <label>Garis lintang (latitude) <input name="store_lat" inputmode="decimal" value="${s.store_lat ?? ""}" placeholder="Isi atau pakai tombol di bawah"></label>
        <label>Garis bujur (longitude) <input name="store_lng" inputmode="decimal" value="${s.store_lng ?? ""}" placeholder="Isi atau pakai tombol di bawah"></label>
        <label>Radius absen (meter) <input type="number" name="att_radius_m" min="1" max="500" step="any" value="${s.att_radius_m ?? 5}" required></label>
      </div><p id="geo-msg" class="muted small">${on ? "Titik toko sudah tersimpan." : "Titik toko belum diatur."}</p>
      <div class="row"><button class="btn" type="button" id="geo-here">Pakai lokasi saya sekarang</button><button class="btn dark" type="submit">Simpan lokasi absen</button>${on ? '<button class="btn" type="button" id="geo-clear">Matikan batas lokasi</button>' : ""}</div></form>`);
  } else if (tab === "foto") {
    body = card("Foto & penyimpanan", "Foto barang disimpan di Supabase Storage. Cek pemakaian dan bersihkan foto yang tidak lagi dipakai",
      `<div id="foto-info" class="muted">Menghitung...</div>
       <div class="note mt">Google Drive: ${useDrive() ? "<b>aktif</b>. Foto barang baru otomatis disalin ke folder <b>Orsyle System / Foto Barang</b> di Drive Anda, dan dokumen disimpan di Drive." : "<b>belum aktif</b>. Isi <code>DRIVE_SCRIPT_URL</code> di js/config.js (lihat README bagian G) agar foto barang disalin ke Drive dan dokumen disimpan di Drive."}</div>`);
  } else if (tab === "pos") {
    const [pc, pms] = await Promise.all([
      sb.from("pos_settings").select("*").eq("id", 1).single(),
      sb.from("payment_methods").select("*").order("sort"),
    ]).then((r) => r.map(unwrap));
    const act = accounts.filter((a) => a.active);
    const accN = (id) => (accounts.find((a) => a.id === id) || {}).name || "-";
    const revIn = coa.filter((c) => c.type === "revenue" && c.active && ["in", "both"].includes(c.input_dir));
    const revOut = coa.filter((c) => c.type === "revenue" && c.active && ["out", "both"].includes(c.input_dir));
    body = card("Struk & kasir", "Tampil di struk yang dicetak",
      `<form id="pos-form"><div class="fgrid">
        <label>Nama toko <input name="store_name" required value="${esc(pc.store_name)}"></label>
        <label>Telepon <input name="phone" value="${esc(pc.phone || "")}"></label>
        <label class="full">Alamat <input name="address" value="${esc(pc.address || "")}"></label>
        <label class="full">Teks di bawah struk <input name="receipt_footer" value="${esc(pc.receipt_footer || "")}"></label>
        <label class="check full"><input type="checkbox" name="allow_negative_stock" ${pc.allow_negative_stock ? "checked" : ""}> Boleh menjual walau stok sistem 0 atau kurang (kasir hanya diberi peringatan)</label>
      </div><button class="btn dark" type="submit">Simpan</button></form>`) +
    card("Pembukuan penjualan kasir", "Penjualan POS otomatis masuk ke laporan keuangan memakai akun ini",
      `<form id="posacc-form"><div class="fgrid">
        <label>Akun pendapatan penjualan <select name="pos_sales_coa">${revIn.map((c) => `<option value="${c.code}" ${c.code === s.pos_sales_coa ? "selected" : ""}>${esc(c.code + " · " + c.name)}</option>`).join("")}</select></label>
        <label>Akun retur (saat penjualan dibatalkan) <select name="pos_return_coa">${revOut.map((c) => `<option value="${c.code}" ${c.code === s.pos_return_coa ? "selected" : ""}>${esc(c.code + " · " + c.name)}</option>`).join("")}</select></label>
      </div><button class="btn dark" type="submit">Simpan</button></form>`) +
    card("Metode pembayaran", "Setiap metode masuk ke rekening kas / bank tertentu. Tunai boleh ada kembalian",
      tbl([{ h: "Nama" }, { h: "Masuk ke rekening" }, { h: "Tunai" }, { h: "Status" }, { h: "" }],
        pms.map((m) => [esc(m.name), esc(accN(m.account_id)), m.is_cash ? "Ya" : "-", `<span class="badge ${m.active ? "dark" : "dash"}">${m.active ? "Aktif" : "Nonaktif"}</span>`,
          `<div class="row"><button class="btn small" data-editpm="${m.id}" type="button">Ubah</button><button class="btn small" data-togglepm="${m.id}" type="button">${m.active ? "Nonaktifkan" : "Aktifkan"}</button></div>`])) +
      `<form id="pm-form" class="mt"><div class="fgrid">
        <label>Nama metode <input name="name" required placeholder="Isi nama metode bayar"></label>
        <label>Masuk ke rekening <select name="account_id" required>${act.map((a) => `<option value="${a.id}">${esc(accLabel(a))}</option>`).join("")}</select></label>
        <label class="check"><input type="checkbox" name="is_cash"> Pembayaran tunai</label>
      </div><button class="btn dark" type="submit">+ Tambah metode</button></form>`);
    state._pos = { pc, pms, act };
  } else {
    const grouped = {};
    coa.forEach((c) => (grouped[c.type] = grouped[c.type] || []).push(c));
    const expGroups = [...new Set(coa.filter((c) => c.type === "expense").map((c) => c.grp))];
    const dirText = (d) => (d === "in" ? "Uang masuk" : d === "out" ? "Uang keluar" : d === "both" ? "Masuk / keluar" : '<span class="muted">Otomatis</span>');
    body = card("Tambah akun baru", "Tambahkan akun pendapatan atau beban yang belum ada. Semua akun, termasuk bawaan, bisa diubah namanya",
      `<form id="coa-form"><div class="fgrid">
        <label>Jenis akun <select name="type" id="coa-type">
          <option value="expense">Beban operasional (6-xxxx)</option><option value="revenue">Pendapatan usaha (4-xxxx)</option>
          <option value="other_income">Pendapatan non-operasional (7-1xxx)</option><option value="other_expense">Beban non-operasional (7-2xxx)</option></select></label>
        <label id="coa-grp-wrap">Kelompok beban <input name="grp" id="coa-grp" list="dl-grp" placeholder="Pilih atau isi nama kelompok baru"></label>
        <datalist id="dl-grp">${expGroups.map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
        <input type="hidden" name="code" id="coa-code">
        <label>Nama akun <input name="name" required></label>
        <label>Dipakai untuk <select name="input_dir" id="coa-dir"><option value="out">Uang keluar</option><option value="in">Uang masuk</option><option value="both">Masuk / keluar</option></select></label>
      </div><button class="btn dark" type="submit">+ Tambah akun</button></form>`) +
      Object.entries(grouped).map(([type, list]) => card(COA_TYPE_LABEL[type], "",
        tbl([{ h: "Nama akun", cls: "wrap" }, { h: "Kelompok laporan", cls: "wrap" }, { h: "Dipakai untuk" }, { h: "Status" }, { h: "" }],
          list.map((c) => [esc(c.name), esc(c.grp), dirText(c.input_dir),
            `<span class="badge ${c.active ? "dark" : "dash"}">${c.active ? "Aktif" : "Nonaktif"}</span>`,
            `<div class="row"><button class="btn small" data-editcoa="${c.code}" type="button">Ubah</button><button class="btn small" data-togglecoa="${c.code}" type="button">${c.active ? "Nonaktifkan" : "Aktifkan"}</button>${c.system ? "" : `<button class="btn small danger" data-delcoa="${c.code}" type="button">Hapus</button>`}</div>`])))).join("");
    state._expGroups = expGroups;
  }

  $("#main").innerHTML = `${tabsHtml([["book", "Pembukuan"], ["acc", "Rekening Kas & Bank"], ["pos", "Kasir & Pembayaran"], ["coa", "Daftar Akun (COA)"], ["geo", "Lokasi Absen"], ["foto", "Foto & Penyimpanan"]], tab)}${body}`;
  bindTabs("setTab", () => go("pengaturan"));

  if (tab === "foto") bindFotoStorage();
  const gf = $("#geo-form");
  if (gf) {
    $("#geo-here").addEventListener("click", () => safe(async () => {
      $("#geo-msg").textContent = "Membaca lokasi... tunggu sampai 12 detik";
      const p = await getBestPosition();
      gf.store_lat.value = p.lat.toFixed(7); gf.store_lng.value = p.lng.toFixed(7);
      $("#geo-msg").textContent = `Lokasi terbaca (akurasi ±${Math.round(p.acc)} m). Tekan Simpan untuk menyimpan.${p.acc > 10 ? " Akurasi kurang baik; coba lagi di tempat terbuka." : ""}`;
    }));
    const saveGeo = (lat, lng, rad) => safe(async () => {
      unwrap(await sb.from("settings").update({ store_lat: lat, store_lng: lng, att_radius_m: rad, updated_at: new Date().toISOString() }).eq("id", 1));
      toast("Lokasi absen disimpan"); go("pengaturan");
    });
    gf.addEventListener("submit", (e) => {
      e.preventDefault();
      const lat = parseFloat(String(gf.store_lat.value).replace(",", ".")), lng = parseFloat(String(gf.store_lng.value).replace(",", "."));
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return toast("Isi titik lokasi dengan benar atau pakai tombol lokasi saya");
      saveGeo(lat, lng, Number(gf.att_radius_m.value) || 5);
    });
    const gc = $("#geo-clear");
    if (gc) gc.addEventListener("click", () => { if (confirm("Matikan batas lokasi? Karyawan bisa absen dari mana saja.")) saveGeo(null, null, Number(gf.att_radius_m.value) || 5); });
  }
  const sf = $("#set-form");
  if (sf) sf.addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(sf);
      unwrap(await sb.from("settings").update({
        book_start_date: f.get("book_start_date"), opening_inventory: Number(f.get("opening_inventory")),
        opening_payable: Number(f.get("opening_payable")), opening_loan: Number(f.get("opening_loan")), updated_at: new Date().toISOString(),
      }).eq("id", 1));
      toast("Pengaturan disimpan");
    });
  });

  const af = $("#acc-form");
  if (af) {
    af.addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(af);
        unwrap(await sb.from("cash_accounts").insert({ name: f.get("name").trim(), kind: f.get("kind"), opening_balance: Number(f.get("opening_balance")), sort: accounts.length + 1 }));
        toast("Rekening ditambahkan");
        go("pengaturan");
      });
    });
    $$("[data-toggleacc]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const a = accounts.find((x) => x.id === b.dataset.toggleacc);
      unwrap(await sb.from("cash_accounts").update({ active: !a.active }).eq("id", a.id));
      go("pengaturan");
    })));
    $$("[data-editacc]").forEach((b) => b.addEventListener("click", () => {
      const a = accounts.find((x) => x.id === b.dataset.editacc);
      openModal("Ubah rekening",
        `<label>Nama <input name="name" required value="${esc(a.name)}"></label>
         <label>Jenis <select name="kind"><option value="cash" ${a.kind === "cash" ? "selected" : ""}>Kas</option><option value="bank" ${a.kind === "bank" ? "selected" : ""}>Bank</option></select></label>
         <label>Saldo awal (Rp) <input name="opening_balance" type="number" step="any" value="${a.opening_balance}" required></label>`,
        async (f) => {
          unwrap(await sb.from("cash_accounts").update({ name: f.get("name").trim(), kind: f.get("kind"), opening_balance: Number(f.get("opening_balance")) }).eq("id", a.id));
          toast("Rekening diperbarui");
          go("pengaturan");
        });
    }));
  }

  // ---- Kasir & pembayaran ----
  const pf = $("#pos-form");
  if (pf) {
    pf.addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(pf);
        unwrap(await sb.from("pos_settings").update({
          store_name: f.get("store_name").trim(), phone: f.get("phone").trim() || null, address: f.get("address").trim() || null,
          receipt_footer: f.get("receipt_footer").trim(), allow_negative_stock: f.get("allow_negative_stock") === "on", updated_at: new Date().toISOString(),
        }).eq("id", 1));
        state.posCfg = null;
        toast("Pengaturan kasir disimpan");
      });
    });
    $("#posacc-form").addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(e.target);
        unwrap(await sb.from("settings").update({ pos_sales_coa: f.get("pos_sales_coa"), pos_return_coa: f.get("pos_return_coa"), updated_at: new Date().toISOString() }).eq("id", 1));
        toast("Akun pembukuan kasir disimpan");
      });
    });
    $("#pm-form").addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(e.target);
        unwrap(await sb.from("payment_methods").insert({ name: f.get("name").trim(), account_id: f.get("account_id"), is_cash: f.get("is_cash") === "on", sort: state._pos.pms.length + 1 }));
        toast("Metode pembayaran ditambahkan");
        go("pengaturan");
      });
    });
    $$("[data-togglepm]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const m = state._pos.pms.find((x) => x.id === b.dataset.togglepm);
      unwrap(await sb.from("payment_methods").update({ active: !m.active }).eq("id", m.id));
      go("pengaturan");
    })));
    $$("[data-editpm]").forEach((b) => b.addEventListener("click", () => {
      const m = state._pos.pms.find((x) => x.id === b.dataset.editpm);
      openModal("Ubah metode pembayaran", `<label>Nama <input name="name" required value="${esc(m.name)}"></label>
        <label>Masuk ke rekening <select name="account_id">${state._pos.act.concat(accounts.filter((a) => !a.active && a.id === m.account_id)).map((a) => `<option value="${a.id}" ${a.id === m.account_id ? "selected" : ""}>${esc(accLabel(a))}</option>`).join("")}</select></label>
        <label class="check"><input type="checkbox" name="is_cash" ${m.is_cash ? "checked" : ""}> Pembayaran tunai (boleh ada kembalian)</label>`, async (f) => {
        unwrap(await sb.from("payment_methods").update({ name: f.get("name").trim(), account_id: f.get("account_id"), is_cash: f.get("is_cash") === "on" }).eq("id", m.id));
        toast("Metode diperbarui");
        go("pengaturan");
      });
    }));
  }

  // ---- COA ----
  const cf = $("#coa-form");
  if (cf) {
    const typeSel = $("#coa-type"), codeIn = $("#coa-code"), grpIn = $("#coa-grp"), dirSel = $("#coa-dir");
    const DEF_DIR = { revenue: "in", expense: "out", other_income: "in", other_expense: "out" };
    const suggest = () => {
      const type = typeSel.value, used = new Set(coa.map((c) => c.code));
      let base;
      if (type === "expense") {
        const same = coa.find((c) => c.type === "expense" && c.grp === grpIn.value.trim() && !c.system);
        base = same ? same.code.slice(0, 3) : "6-4";
      } else base = { revenue: "4-1", other_income: "7-1", other_expense: "7-2" }[type];
      for (let n = 1; n <= 9; n++) if (!used.has(`${base}${n}00`)) return `${base}${n}00`;
      for (let n = 1; n <= 99; n++) if (!used.has(`${base}${String(n).padStart(2, "0")}0`.slice(0, 6))) return `${base}${String(n).padStart(2, "0")}0`.slice(0, 6);
      return "";
    };
    let touchedCode = false;
    codeIn.addEventListener("input", () => (touchedCode = true));
    const sync = () => {
      $("#coa-grp-wrap").classList.toggle("hidden", typeSel.value !== "expense");
      dirSel.value = DEF_DIR[typeSel.value];
      if (!touchedCode) codeIn.value = suggest();
    };
    typeSel.addEventListener("change", () => { touchedCode = false; sync(); });
    grpIn.addEventListener("input", () => { if (!touchedCode) codeIn.value = suggest(); });
    sync();
    cf.addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(cf), type = f.get("type"), code = f.get("code").trim();
        if (!code || coa.some((c) => c.code === code)) throw new Error("Kode otomatis bentrok, coba pilih kelompok lain");
        const grp = type === "expense" ? (f.get("grp").trim() || "Beban Umum & Administrasi") : { revenue: "Pendapatan Usaha", other_income: "Pendapatan Lain-lain", other_expense: "Beban Lain-lain" }[type];
        unwrap(await sb.from("coa").insert({ code, name: f.get("name").trim(), type, grp, input_dir: f.get("input_dir"), cf: "operating", system: false }));
        toast("Akun ditambahkan");
        go("pengaturan");
      });
    });
    $$("[data-togglecoa]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const c = coa.find((x) => x.code === b.dataset.togglecoa);
      unwrap(await sb.from("coa").update({ active: !c.active }).eq("code", c.code));
      go("pengaturan");
    })));
    $$("[data-editcoa]").forEach((b) => b.addEventListener("click", () => {
      const c = coa.find((x) => x.code === b.dataset.editcoa);
      openModal("Ubah akun", `<label>Nama akun <input name="name" required value="${esc(c.name)}"></label>
        ${["expense", "revenue", "other_income", "other_expense"].includes(c.type) ? `<label>Kelompok laporan <input name="grp" list="dl-grp" value="${esc(c.grp)}"></label>` : ""}
        ${c.input_dir ? `<label>Dipakai untuk <select name="input_dir">${[["out", "Uang keluar"], ["in", "Uang masuk"], ["both", "Masuk / keluar"]].map(([v, l]) => `<option value="${v}" ${c.input_dir === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}`, async (f) => {
        const upd = { name: f.get("name").trim() };
        if (c.input_dir) upd.input_dir = f.get("input_dir");
        if (["expense", "revenue", "other_income", "other_expense"].includes(c.type)) upd.grp = (f.get("grp") || "").trim() || c.grp;
        unwrap(await sb.from("coa").update(upd).eq("code", c.code));
        toast("Akun diperbarui");
        go("pengaturan");
      });
    }));
    $$("[data-delcoa]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const c = coa.find((x) => x.code === b.dataset.delcoa);
      if (c.code === s.pos_sales_coa || c.code === s.pos_return_coa) throw new Error("Akun ini dipakai oleh Kasir (tab Kasir & Pembayaran). Ganti dulu akunnya.");
      const [t, a] = await Promise.all([
        sb.from("transactions").select("id", { count: "exact", head: true }).eq("coa_code", c.code),
        sb.from("assets").select("id", { count: "exact", head: true }).eq("coa_code", c.code),
      ]);
      const used = (t.count || 0) + (a.count || 0);
      if (used > 0) throw new Error(`Akun ini sudah dipakai di ${used} transaksi/aset, jadi tidak bisa dihapus. Nonaktifkan saja agar tidak muncul lagi di pilihan.`);
      if (!confirm(`Hapus akun ${c.name}?`)) return;
      unwrap(await sb.from("coa").delete().eq("code", c.code));
      toast("Akun dihapus");
      go("pengaturan");
    })));
  }
};

/* ---------- Foto & penyimpanan: hitung pemakaian, hapus foto yang tidak dipakai barang mana pun ---------- */
async function scanPhotoStorage() {
  const files = [];
  for (let off = 0; ; off += 1000) {
    const r = await sb.storage.from("product-photos").list("p", { limit: 1000, offset: off });
    if (r.error) throw new Error("Gagal membaca penyimpanan foto: " + r.error.message);
    (r.data || []).forEach((x) => x.name && x.id !== null && files.push({ path: "p/" + x.name, size: (x.metadata && x.metadata.size) || 0, at: x.created_at ? new Date(x.created_at).getTime() : 0 }));
    if (!r.data || r.data.length < 1000) break;
  }
  const [a, b] = await Promise.all([
    fetchAll(() => sb.from("items").select("photo_path").not("photo_path", "is", null)),
    fetchAll(() => sb.from("goods_receipt_items").select("photo_path").not("photo_path", "is", null)),
  ]);
  const used = new Set([...a, ...b].map((x) => x.photo_path));
  const old = Date.now() - 3600 * 1000;               // foto yang baru diunggah (< 1 jam) tidak disentuh
  const orphans = files.filter((f) => !used.has(f.path) && f.at < old);
  return { files, orphans, total: files.reduce((s, f) => s + f.size, 0), orphanSize: orphans.reduce((s, f) => s + f.size, 0) };
}
const fmtMB = (b) => (b / 1048576).toFixed(1) + " MB";
function bindFotoStorage() {
  const box = $("#foto-info");
  const draw = async () => {
    try {
      const r = await scanPhotoStorage();
      box.innerHTML = `<div class="grid g3 mb">${stat("Jumlah foto", String(r.files.length), "di penyimpanan", "box")}${stat("Terpakai", fmtMB(r.total), "dari sekitar 1000 MB (paket gratis)", "wallet")}${stat("Tidak terpakai", String(r.orphans.length), fmtMB(r.orphanSize) + " bisa dibebaskan", "alert")}</div>
        <button class="btn dark" id="foto-clean" ${r.orphans.length ? "" : "disabled"}>Hapus ${r.orphans.length} foto tidak terpakai</button>
        <p class="muted small">Hanya foto yang tidak dipakai barang atau baris PO mana pun yang dihapus. Foto barang aktif tidak tersentuh. Angka 1000 MB adalah batas paket gratis Supabase saat ini, cek di dashboard Supabase bila berubah.</p>`;
      $("#foto-clean")?.addEventListener("click", () => {
        if (!confirm(`Hapus ${r.orphans.length} foto yang tidak dipakai? Tindakan ini tidak bisa dibatalkan.`)) return;
        safe(async () => {
          for (let i = 0; i < r.orphans.length; i += 100) {
            const x = await sb.storage.from("product-photos").remove(r.orphans.slice(i, i + 100).map((f) => f.path));
            if (x.error) throw new Error("Gagal menghapus: " + x.error.message);
          }
          toast(`${r.orphans.length} foto dihapus, ${fmtMB(r.orphanSize)} dibebaskan`);
          draw();
        });
      });
    } catch (e) { box.textContent = e.message; }
  };
  draw();
}
