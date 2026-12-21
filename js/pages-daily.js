/* =====================================================================
   REPORT DAILY: laporan closing kasir per shift (Shift 1 & Shift 2)
   Mengikuti format file ORSYLE REPORT DAILY:
   Total Cash = Penjualan - Qris - Debit - Pengeluaran
   Cash Seharusnya = Total Cash + Uang Lebih - Uang Kurang
   Selisih = Cash Saat Ini (hasil hitung) - Cash Seharusnya
   ===================================================================== */
const SH_FIELDS = [
  ["sales", "Penjualan (total)"], ["qris", "Qris"], ["debit", "Debit"], ["other_noncash", "Transfer / non-tunai lain"],
  ["expense", "Pengeluaran (tunai dari laci)"],
];
const num0 = (v) => (v === null || v === undefined || v === "" ? 0 : Number(v));
function shiftCalc(r) {
  const cash = num0(r.sales) - num0(r.qris) - num0(r.debit) - num0(r.other_noncash) - num0(r.expense);
  const should = cash + num0(r.cash_over) - num0(r.cash_short);
  const closed = r.cash_actual !== null && r.cash_actual !== undefined && r.cash_actual !== "";
  const diff = closed ? num0(r.cash_actual) - should : null;
  return { cash, should, closed, diff };
}
const diffHtml = (d) => d === null ? '<span class="badge line">Open</span>'
  : Math.abs(d) < 1 ? '<b class="pos-t">Pas</b>' : d > 0 ? `<b class="pos-t">+${rp(d)}</b>` : `<b class="neg-t">-${rp(-d)}</b>`;
const blankShift = (date, n) => ({ report_date: date, shift_no: n, pic: "", sales: 0, qris: 0, debit: 0, other_noncash: 0, expense: 0, cash_over: 0, cash_short: 0, cash_actual: null, note: "" });
const shiftName = (n) => "Shift " + n;
const dayNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const dayName = (d) => dayNames[new Date(d + "T00:00:00").getDay()];

// Isi angka dari penjualan POS pada tanggal itu, dibagi per shift menurut jam mulai Shift 2
async function posForDay(date) {
  const shifts = unwrap(await sb.from("shifts").select("*").eq("active", true).order("start_time")).filter((s) => s.auto_pick !== false);
  const cut = shifts[1] ? toMin(shifts[1].start_time) : 13 * 60;
  const pm = unwrap(await sb.from("payment_methods").select("name, is_cash"));
  const cashByName = {};
  pm.forEach((m) => (cashByName[m.name.toLowerCase()] = m.is_cash));
  const sales = unwrap(await sb.from("sales").select("total, status, sold_at, sale_payments(method_name, amount)").eq("sale_date", date).eq("channel", "toko").limit(1000));
  const out = { 1: { sales: 0, qris: 0, debit: 0, other_noncash: 0, n: 0 }, 2: { sales: 0, qris: 0, debit: 0, other_noncash: 0, n: 0 }, cut };
  sales.filter((s) => s.status === "done").forEach((s) => {
    const d = new Date(s.sold_at), n = d.getHours() * 60 + d.getMinutes() >= cut ? 2 : 1;
    out[n].sales += Number(s.total); out[n].n++;
    (s.sale_payments || []).forEach((p) => {
      const nm = String(p.method_name || "").toLowerCase(), amt = Number(p.amount);
      if (/qris/.test(nm)) out[n].qris += amt;
      else if (/debit|edc|kartu/.test(nm)) out[n].debit += amt;
      else if (cashByName[nm] === false) out[n].other_noncash += amt;
    });
  });
  return out;
}

function printDaily(date, reps) {
  const g = (n) => reps[n] || blankShift(date, n);
  const c1 = shiftCalc(g(1)), c2 = shiftCalc(g(2));
  const t = {};
  ["sales", "qris", "debit", "other_noncash", "expense", "cash_over", "cash_short"].forEach((k) => (t[k] = num0(g(1)[k]) + num0(g(2)[k])));
  const ct = { cash: c1.cash + c2.cash, should: c1.should + c2.should, diff: (c1.diff ?? 0) + (c2.diff ?? 0) };
  const actT = num0(g(1).cash_actual) + num0(g(2).cash_actual);
  const row = (l, a, b, c, cls = "") => `<tr class="${cls}"><td>${l}</td><td>${a}</td><td>${b}</td><td>${c}</td></tr>`;
  const R = (k) => [rp(num0(g(1)[k])), rp(num0(g(2)[k])), rp(t[k])];
  const dtxt = (c) => (c.diff === null ? "Open" : (c.diff > 0 ? "+" : c.diff < 0 ? "-" : "") + rp(Math.abs(c.diff)));
  $("#doc-print").innerHTML = `
    <div class="dp-head"><div><b>${esc(CONFIG.BUSINESS_NAME)}</b><br>REPORT DAILY</div><div class="r">${dayName(date)}, ${fmtDate(date)}</div></div>
    <table class="dp"><thead><tr><th></th><th>Shift 1</th><th>Shift 2</th><th>Total</th></tr></thead><tbody>
      ${row("PIC", esc(g(1).pic || "-"), esc(g(2).pic || "-"), "")}
      ${row("Laporan Penjualan", ...R("sales"))}
      ${row("Qris", ...R("qris"))}
      ${row("Debit", ...R("debit"))}
      ${t.other_noncash ? row("Transfer / non-tunai lain", ...R("other_noncash")) : ""}
      ${row("Pengeluaran", ...R("expense"))}
      ${row("<b>Total Cash</b>", `<b>${rp(c1.cash)}</b>`, `<b>${rp(c2.cash)}</b>`, `<b>${rp(ct.cash)}</b>`)}
      ${row("Uang Lebih", ...R("cash_over"))}
      ${row("Uang Kurang", ...R("cash_short"))}
      ${row("<b>Cash Seharusnya</b>", `<b>${rp(c1.should)}</b>`, `<b>${rp(c2.should)}</b>`, `<b>${rp(ct.should)}</b>`)}
      ${row("Cash Saat Ini (hasil hitung)", c1.closed ? rp(g(1).cash_actual) : "-", c2.closed ? rp(g(2).cash_actual) : "-", rp(actT))}
      ${row("<b>Selisih</b>", `<b>${dtxt(c1)}</b>`, `<b>${dtxt(c2)}</b>`, `<b>${c1.closed || c2.closed ? (ct.diff > 0 ? "+" : ct.diff < 0 ? "-" : "") + rp(Math.abs(ct.diff)) : "-"}</b>`)}
      ${row("Keterangan", esc(g(1).note || "-"), esc(g(2).note || "-"), "")}
    </tbody></table>
    <div class="dp-foot">Dicetak ${fmtDate(today())} oleh ${esc(me.full_name || me.username)}</div>`;
  document.body.classList.add("print-doc");
  const done = () => { document.body.classList.remove("print-doc"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(done, 1500);
}

PAGES.daily = async function () {
  const tab = state.dailyTab || "form";
  const tabs = [["form", "Isi Laporan"], ["month", "Rekap Bulan"]];
  if (isOwner()) tabs.push(["dash", "Dashboard"]);
  const body = tab === "month" ? await dailyMonth() : tab === "dash" && isOwner() ? await dailyDash() : await dailyForm();
  $("#main").innerHTML = `${tabsHtml(tabs, tab)}${body.html}`;
  bindTabs("dailyTab", () => go("daily"));
  body.bind && body.bind();
};

/* ---------- Isi laporan 1 hari ---------- */
async function dailyForm() {
  const date = state.dailyDate || today();
  const rows = unwrap(await sb.from("shift_reports").select("*").eq("report_date", date));
  const reps = {};
  rows.forEach((r) => (reps[r.shift_no] = r));
  let names = [];
  try { names = unwrap(await sb.from("profiles").select("full_name, username").eq("active", true)).map((p) => p.full_name || p.username); } catch (e) { /* abaikan */ }
  if (!names.length && me) names = [me.full_name || me.username];

  const shiftCard = (n) => {
    const r = reps[n] || { ...blankShift(date, n), pic: me.full_name || me.username };
    const c = shiftCalc(r);
    const inp = (k, l) => `<label>${l}<input type="number" inputmode="decimal" step="any" min="0" data-s="${n}" name="${k}" value="${num0(r[k]) || ""}" placeholder="0"></label>`;
    return `<div class="card sh-card" data-card="${n}">
      <div class="card-h"><div><h3>${shiftName(n)}</h3><span class="sub">${reps[n] ? (c.closed ? "Sudah closing" : "Tersimpan, belum closing") : "Belum diisi"}</span></div>
        <button type="button" class="btn small" data-pos="${n}">Isi dari POS</button></div>
      <div class="card-b">
        <label>PIC (penanggung jawab) <input data-s="${n}" name="pic" list="pic-list" value="${esc(r.pic || "")}" placeholder="Isi nama PIC"></label>
        <div class="fgrid">${SH_FIELDS.map(([k, l]) => inp(k, l)).join("")}</div>
        <div class="calc-line"><span>Total Cash</span><b data-o="cash">${rp(c.cash)}</b></div>
        <div class="fgrid">${inp("cash_over", "Uang Lebih")}${inp("cash_short", "Uang Kurang")}</div>
        <div class="calc-line"><span>Cash Seharusnya</span><b data-o="should">${rp(c.should)}</b></div>
        <label>Cash Saat Ini (hasil hitung uang di laci)<input type="number" inputmode="decimal" step="any" min="0" data-s="${n}" name="cash_actual" value="${c.closed ? num0(r.cash_actual) : ""}" placeholder="Isi hasil hitung saat closing"></label>
        <div class="calc-line big"><span>Selisih</span><span data-o="diff">${diffHtml(c.diff)}</span></div>
        <label>Keterangan<input data-s="${n}" name="note" value="${esc(r.note || "")}" placeholder="Isi catatan (opsional)"></label>
        <button type="button" class="btn dark" data-save="${n}">Simpan ${shiftName(n)}</button>
      </div></div>`;
  };

  const sum = (k) => num0(reps[1]?.[k]) + num0(reps[2]?.[k]);
  const c1 = shiftCalc(reps[1] || blankShift(date, 1)), c2 = shiftCalc(reps[2] || blankShift(date, 2));
  const summary = `<div class="grid g4 mb">
    ${stat("Total penjualan", rp(sum("sales")), "Shift 1 + Shift 2", "cart", "blue")}
    ${stat("Qris + Debit", rp(sum("qris") + sum("debit") + sum("other_noncash")), `Qris ${rp(sum("qris"))} · Debit ${rp(sum("debit"))}`, "bank", "violet")}
    ${stat("Total cash masuk laci", rp(c1.cash + c2.cash), `Pengeluaran ${rp(sum("expense"))}`, "cash", "green")}
    ${stat("Selisih cash", c1.closed || c2.closed ? rp((c1.diff ?? 0) + (c2.diff ?? 0)) : "-", c1.closed && c2.closed ? "Kedua shift closing" : "Menunggu closing", "alert", "amber")}
  </div>`;

  const html = `
    <div class="card no-print"><div class="card-b"><div class="row end">
      <button class="btn" id="d-prev">‹</button>
      <label style="margin:0">Tanggal <input type="date" id="d-date" value="${date}"></label>
      <button class="btn" id="d-next">›</button>
      <button class="btn" id="d-today">Hari ini</button>
      <b class="muted">${dayName(date)}</b>
      <span style="flex:1"></span>
      <button class="btn dark" id="d-print">${icon("print", 16)} Cetak / PDF</button>
    </div></div></div>
    <datalist id="pic-list">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
    ${summary}
    <div class="grid g2 mb sh-grid">${shiftCard(1)}${shiftCard(2)}</div>
    <div class="note">Rumus mengikuti file Report Daily: <b>Total Cash</b> = Penjualan − Qris − Debit − Pengeluaran; <b>Cash Seharusnya</b> = Total Cash + Uang Lebih − Uang Kurang; <b>Selisih</b> = Cash Saat Ini − Cash Seharusnya. Tombol <b>Isi dari POS</b> mengambil penjualan, Qris, dan Debit dari Kasir (sebelum jam mulai Shift 2 masuk Shift 1, setelahnya Shift 2). Laporan ini untuk closing dan tidak menambah pendapatan lagi ke laporan keuangan, jadi tidak ada hitungan ganda.</div>`;

  const bind = () => {
    const nav = (d) => { state.dailyDate = d; go("daily"); };
    $("#d-date").addEventListener("change", (e) => e.target.value && nav(e.target.value));
    $("#d-prev").addEventListener("click", () => nav(Calc.addDays(date, -1)));
    $("#d-next").addEventListener("click", () => nav(Calc.addDays(date, 1)));
    $("#d-today").addEventListener("click", () => nav(today()));
    $("#d-print").addEventListener("click", () => printDaily(date, reps));
    const read = (n) => {
      const o = { report_date: date, shift_no: n };
      $$(`[data-s="${n}"]`).forEach((el) => {
        o[el.name] = el.type === "number" ? (el.value === "" ? (el.name === "cash_actual" ? null : 0) : Number(el.value)) : el.value.trim();
      });
      return o;
    };
    const refresh = (n) => {
      const c = shiftCalc(read(n)), card = $(`[data-card="${n}"]`);
      $('[data-o="cash"]', card).textContent = rp(c.cash);
      $('[data-o="should"]', card).textContent = rp(c.should);
      $('[data-o="diff"]', card).innerHTML = diffHtml(c.diff);
    };
    $$("[data-s]").forEach((el) => el.addEventListener("input", () => refresh(Number(el.dataset.s))));
    $$("[data-save]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const n = Number(b.dataset.save), r = read(n);
      if (!r.pic) throw new Error("Isi nama PIC terlebih dahulu");
      r.pic = r.pic.slice(0, 80);
      r.updated_by = me.id; r.updated_at = new Date().toISOString();
      unwrap(await sb.from("shift_reports").upsert(r, { onConflict: "report_date,shift_no" }));
      toast(shiftName(n) + " disimpan");
      go("daily");
    })));
    $$("[data-pos]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const n = Number(b.dataset.pos), p = await posForDay(date);
      if (!p[n].n) { toast("Belum ada penjualan POS untuk " + shiftName(n) + " pada tanggal ini", true); return; }
      ["sales", "qris", "debit", "other_noncash"].forEach((k) => { $(`[data-s="${n}"][name="${k}"]`).value = p[n][k] || ""; });
      refresh(n);
      toast(`Terisi dari POS (${p[n].n} transaksi). Periksa lalu Simpan.`);
    })));
  };
  return { html, bind };
}

/* ---------- Rekap sebulan ---------- */
async function loadMonthReports(month) {
  const a = month + "-01", b = monthEnd(a);
  return fetchAll(() => sb.from("shift_reports").select("*").gte("report_date", a).lte("report_date", b).order("report_date"));
}
async function dailyMonth() {
  const month = state.dailyMonth || today().slice(0, 7);
  const rows = await loadMonthReports(month);
  const byDay = {};
  rows.forEach((r) => ((byDay[r.report_date] = byDay[r.report_date] || {})[r.shift_no] = r));
  const days = Object.keys(byDay).sort();
  const T = { sales: 0, qris: 0, debit: 0, expense: 0, cash: 0, diff: 0 };
  const trs = days.map((d) => {
    const s = byDay[d], c1 = shiftCalc(s[1] || blankShift(d, 1)), c2 = shiftCalc(s[2] || blankShift(d, 2));
    const v = (k) => num0(s[1]?.[k]) + num0(s[2]?.[k]);
    const open = (s[1] && !c1.closed) || (s[2] && !c2.closed) || !s[1] || !s[2];
    const diff = (c1.diff ?? 0) + (c2.diff ?? 0);
    T.sales += v("sales"); T.qris += v("qris"); T.debit += v("debit"); T.expense += v("expense"); T.cash += c1.cash + c2.cash; T.diff += diff;
    const pics = [...new Set([s[1]?.pic, s[2]?.pic].filter(Boolean))].join(" / ");
    return [`<a href="#" data-day="${d}">${dayName(d).slice(0, 3)}, ${fmtDate(d)}</a>`, esc(pics) || "-", rp(v("sales")), rp(v("qris")), rp(v("debit")), rp(v("expense")), rp(c1.cash + c2.cash),
      open ? '<span class="badge line">Open</span>' : diffHtml(diff)];
  });
  trs.push([`<b>TOTAL</b>`, `<b>${days.length} hari</b>`, `<b>${rp(T.sales)}</b>`, `<b>${rp(T.qris)}</b>`, `<b>${rp(T.debit)}</b>`, `<b>${rp(T.expense)}</b>`, `<b>${rp(T.cash)}</b>`, `<b>${rp(T.diff)}</b>`]);
  const html = card(`Rekap ${new Date(month + "-01T00:00:00").toLocaleDateString("id-ID", { month: "long", year: "numeric" })}`, "Ketuk tanggal untuk membuka laporan hari itu",
    tbl([{ h: "Tanggal" }, { h: "PIC", cls: "wrap" }, { h: "Penjualan", cls: "right" }, { h: "Qris", cls: "right" }, { h: "Debit", cls: "right" }, { h: "Pengeluaran", cls: "right" }, { h: "Total Cash", cls: "right" }, { h: "Selisih", cls: "right" }],
      trs.map((r) => r.map((x, i) => (i >= 2 ? { h: x, c: "right" } : x))), { empty: "Belum ada laporan di bulan ini." }),
    { action: `<label style="margin:0">Bulan <input type="month" id="d-month" value="${month}"></label>` });
  const bind = () => {
    $("#d-month").addEventListener("change", (e) => { state.dailyMonth = e.target.value || month; go("daily"); });
    $$("[data-day]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); state.dailyDate = a.dataset.day; state.dailyTab = "form"; go("daily"); }));
  };
  return { html, bind };
}

/* ---------- Dashboard (Owner): bulan ini, per PIC, perbandingan antar bulan ---------- */
async function dailyDash() {
  const month = state.dailyMonth || today().slice(0, 7), year = month.slice(0, 4);
  const all = await fetchAll(() => sb.from("shift_reports").select("*").gte("report_date", year + "-01-01").lte("report_date", year + "-12-31"));
  const mRows = all.filter((r) => r.report_date.slice(0, 7) === month);
  const agg = (rs) => {
    const o = { sales: 0, qris: 0, debit: 0, expense: 0, cash: 0, diff: 0, days: new Set() };
    rs.forEach((r) => { const c = shiftCalc(r); o.sales += num0(r.sales); o.qris += num0(r.qris); o.debit += num0(r.debit); o.expense += num0(r.expense); o.cash += c.cash; o.diff += c.diff ?? 0; o.days.add(r.report_date); });
    return o;
  };
  const m = agg(mRows);
  const perMonth = Array.from({ length: 12 }, (_, i) => agg(all.filter((r) => +r.report_date.slice(5, 7) === i + 1)));
  const labels = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const pics = {};
  mRows.forEach((r) => { const k = (r.pic || "-").trim() || "-"; (pics[k] = pics[k] || { sales: 0, n: 0, diff: 0 }); pics[k].sales += num0(r.sales); pics[k].n++; pics[k].diff += shiftCalc(r).diff ?? 0; });
  const picRows = Object.entries(pics).sort((a, b) => b[1].sales - a[1].sales);
  const maxP = Math.max(1, ...picRows.map(([, v]) => v.sales));
  const prevM = year + "-" + String(+month.slice(5) - 1).padStart(2, "0");
  const pm = +month.slice(5) > 1 ? perMonth[+month.slice(5) - 2] : null;
  const dlt = pm && pm.sales ? `${m.sales >= pm.sales ? "▲" : "▼"} <b>${Math.abs(((m.sales - pm.sales) / pm.sales) * 100).toFixed(1).replace(".", ",")}%</b> dibanding bulan lalu` : "Belum ada pembanding bulan lalu";
  const html = `
    <div class="row end mb no-print"><label>Bulan <input type="month" id="d-month" value="${month}"></label></div>
    <div class="grid g4 mb">
      ${stat("Total penjualan", rp(m.sales), dlt, "cart", "blue")}
      ${stat("Qris + Debit", rp(m.qris + m.debit), `Qris ${rp(m.qris)}`, "bank", "violet")}
      ${stat("Total cash", rp(m.cash), `Pengeluaran ${rp(m.expense)}`, "cash", "green")}
      ${stat("Selisih cash bulan ini", rp(m.diff), `${m.days.size} hari tercatat · rata-rata ${rp(m.days.size ? m.sales / m.days.size : 0)}/hari`, "alert", "amber")}
    </div>
    <div class="grid gmain mb">
      ${card("Perbandingan per bulan " + year, "Penjualan, Qris + Debit, dan Cash dari laporan shift", groupChart(labels, [
        { name: "Penjualan", values: perMonth.map((x) => x.sales) },
        { name: "Qris + Debit", values: perMonth.map((x) => x.qris + x.debit) },
        { name: "Total Cash", values: perMonth.map((x) => x.cash) },
      ]))}
      ${card("Penjualan per PIC", "Bulan terpilih", picRows.length ? picRows.map(([n, v]) => `<div class="pg-row"><b>${esc(n)}</b><span>${rp(v.sales)} · ${v.n} shift</span></div><div class="progress"><i style="width:${Math.round((v.sales / maxP) * 100)}%"></i></div>`).join("") : '<p class="muted small">Belum ada data.</p>')}
    </div>`;
  return { html, bind: () => $("#d-month").addEventListener("change", (e) => { state.dailyMonth = e.target.value || month; go("daily"); }) };
}
