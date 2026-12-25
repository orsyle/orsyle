/* =====================================================================
   GAJI, POTONGAN TELAT, KPI + rekap absensi berwarna
   - Gaji harian ditambahkan Owner per hari; langsung tampil di Dashboard karyawan
   - Telat: Rp per menit (default Rp 1.000, maksimal 50 menit) dari pengaturan
   - KPI: bonus otomatis masuk perhitungan gaji saat target tercapai
   ===================================================================== */
const DOW = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const ST_LABEL = { ontime: "Tepat waktu", late: "Telat", absent: "Tidak masuk", off: "Libur", pending: "Belum absen", future: "", before: "" };
const METRICS = {
  ontime_days: { label: "Hari masuk tepat waktu", unit: "hari", money: false },
  sales_total: { label: "Total penjualan kasir", unit: "Rp", money: true },
  checklist_done: { label: "Tugas checklist selesai", unit: "tugas", money: false },
  manual: { label: "Diisi manual oleh Owner", unit: "", money: false },
};
const fmtMetric = (k, v) => (METRICS[k.metric].money ? rp(v) : nf(v) + (METRICS[k.metric].unit ? " " + METRICS[k.metric].unit : ""));
const monthLabel = (m) => new Date(m + "-01T00:00:00").toLocaleDateString("id-ID", { month: "long", year: "numeric" });

/* ---------- kotak berwarna per hari: hijau tepat, kuning telat, merah tidak masuk ---------- */
function attGridHtml(people, daysBy, month) {
  const last = Number(monthEnd(month + "-01").slice(8));
  const head = Array.from({ length: last }, (_, i) => {
    const d = month + "-" + String(i + 1).padStart(2, "0");
    return `<th class="${Calc.weekday(d) === 0 ? "sun" : ""}"><span>${i + 1}</span><small>${DOW[Calc.weekday(d)]}</small></th>`;
  }).join("");
  const rows = people.map((p) => {
    const days = daysBy[p.id] || [];
    const c = { ontime: 0, late: 0, absent: 0 };
    days.forEach((d) => { if (c[d.status] !== undefined) c[d.status]++; });
    const cells = days.map((d) => {
      const tip = `${fmtDate(d.date)} · ${ST_LABEL[d.status] || "-"}${d.status === "late" ? ` ${d.late} mnt` : ""}${d.row && d.row.check_in ? " · masuk " + fmtTime(d.row.check_in) : ""}`;
      return `<td><i class="box ${d.status}" title="${esc(tip)}"></i></td>`;
    }).join("");
    return `<tr><th class="who">${esc(p.full_name || p.username)}<small><b class="c-ok">${c.ontime}</b> · <b class="c-late">${c.late}</b> · <b class="c-abs">${c.absent}</b></small></th>${cells}</tr>`;
  }).join("");
  return `<div class="att-legend"><span><i class="box ontime"></i>Masuk tepat waktu</span><span><i class="box late"></i>Telat</span><span><i class="box absent"></i>Tidak masuk</span><span><i class="box off"></i>Libur</span></div>
    <div class="att-wrap"><table class="att-grid"><thead><tr><th class="who">Karyawan<small>tepat · telat · absen</small></th>${head}</tr></thead><tbody>${rows || `<tr><td colspan="${last + 1}" class="muted">Belum ada karyawan.</td></tr>`}</tbody></table></div>`;
}

/* ---------- ambil semua data bulan itu & hitung per karyawan ---------- */
async function loadPay(month, onlyMe) {
  const a = month + "-01", b = monthEnd(a);
  const [settings, profiles, att, entries, kpis, results, sched] = await Promise.all([
    sb.from("pay_settings").select("*").eq("id", 1).single(),
    onlyMe ? Promise.resolve({ data: [me], error: null }) : sb.from("profiles").select("*").eq("active", true).order("created_at"),
    fetchAll(() => sb.from("attendance").select("*").gte("work_date", a).lte("work_date", b)).then((d) => ({ data: d, error: null })),
    fetchAll(() => sb.from("payroll_entries").select("*").gte("work_date", a).lte("work_date", b).order("work_date")).then((d) => ({ data: d, error: null })),
    sb.from("kpis").select("*").eq("active", true).order("created_at"),
    sb.from("kpi_results").select("*").eq("month", month),
    sb.from("work_schedule").select("*").gte("work_date", a).lte("work_date", b),
  ]).then((r) => r.map(unwrap));
  const needSales = kpis.some((k) => k.metric === "sales_total"), needChk = kpis.some((k) => k.metric === "checklist_done");
  const sales = needSales ? await fetchAll(() => sb.from("sales").select("cashier_id, total, status").gte("sale_date", a).lte("sale_date", b)) : [];
  const chk = needChk ? await fetchAll(() => sb.from("checklist_logs").select("done_by").gte("work_date", a).lte("work_date", b)) : [];
  const staff = onlyMe ? profiles : profiles.filter((p) => p.role === "staff" || true);
  const out = {};
  staff.forEach((p) => {
    const days = Calc.attendanceDays(p, month, att, today(), settings, sched);
    const my = (k) => k.user_id === null || k.user_id === p.id;
    const manual = {};
    results.filter((r) => r.user_id === p.id).forEach((r) => (manual[r.kpi_id] = r.value));
    const ctx = { att: att.filter((r) => r.user_id === p.id), sales: sales.filter((s) => s.cashier_id === p.id), checklist: chk.filter((c) => c.done_by === p.id).length, manual };
    const klist = kpis.filter(my).map((k) => ({ kpi: k, prog: Calc.kpiProgress(k, ctx, settings) }));
    const ents = entries.filter((e) => e.user_id === p.id);
    out[p.id] = { person: p, days, entries: ents, kpis: klist, sum: Calc.payrollMonth(ents, days, klist, settings) };
  });
  return { settings, people: staff, by: out, kpis, month };
}

const kpiBar = (x) => `<div class="kpi-row"><div class="pg-row"><b>${esc(x.kpi.name)}</b><span>${fmtMetric(x.kpi, x.prog.value)} / ${fmtMetric(x.kpi, x.prog.target)}</span></div>
  <div class="progress ${x.prog.achieved ? "done" : ""}"><i style="width:${x.prog.pct}%"></i></div>
  <small class="muted">${x.prog.achieved ? `✓ Tercapai · bonus ${rp(x.prog.reward)} sudah masuk gaji` : `Bonus ${rp(x.prog.reward)} jika target tercapai`}</small></div>`;

/* ---------- kartu "Gaji & KPI saya" untuk Dashboard karyawan ---------- */
async function myPayHtml() {
  const month = today().slice(0, 7);
  const d = await loadPay(month, true);
  const u = d.by[me.id];
  if (!u) return "";
  const s = u.sum;
  const dayRows = u.days.filter((x) => x.date <= today() && x.status !== "before").reverse().map((x) => {
    const e = u.entries.find((en) => en.kind === "daily" && en.work_date === x.date);
    return [fmtDate(x.date), `<i class="box ${x.status}"></i> ${ST_LABEL[x.status]}${x.status === "late" ? ` · ${x.late} mnt` : ""}`,
      { h: e ? rp(e.amount) : "-", c: "right" }, { h: x.fee ? `<span class="neg-t">-${rp(x.fee)}</span>` : "-", c: "right" }];
  });
  const extra = u.entries.filter((e) => e.kind !== "daily").map((e) => `<li><b>${e.kind === "bonus" ? "Bonus" : "Potongan"} ${rp(e.amount)}</b><span>${fmtDate(e.work_date)}${e.note ? " · " + esc(e.note) : ""}</span></li>`).join("");
  return `
    <div class="grid g4 mb">
      ${stat("Gaji bersih " + monthLabel(month), rp(s.net), "Sampai hari ini", "cash")}
      ${stat("Gaji harian + bonus", rp(s.daily + s.bonus + s.kpiReward), `Harian ${rp(s.daily)}${s.kpiReward ? " · KPI " + rp(s.kpiReward) : ""}`, "wallet")}
      ${stat("Potongan telat", rp(s.lateTotal), `${s.counts.late} hari · ${s.lateMin} menit`, "clock")}
      ${stat("Tidak masuk", String(s.counts.absent), `Tepat waktu ${s.counts.ontime} hari`, "alert")}
    </div>
    <div class="grid g2 mb">
      ${card("Gaji harian saya", "Rincian per hari, update langsung saat Owner menambahkan", tbl([{ h: "Tanggal" }, { h: "Absensi" }, { h: "Gaji", cls: "right" }, { h: "Potongan telat", cls: "right" }], dayRows, { empty: "Belum ada data." }) + (extra ? `<ul class="tl" style="margin-top:10px">${extra}</ul>` : ""))}
      ${card("KPI saya", "Target bulan ini", u.kpis.length ? u.kpis.map(kpiBar).join("") : '<p class="muted small">Belum ada KPI yang ditetapkan.</p>')}
    </div>
    ${card("Absensi " + monthLabel(month), "", attGridHtml([me], { [me.id]: u.days }, month))}`;
}

/* =====================================================================
   HALAMAN GAJI (Owner)
   ===================================================================== */
PAGES.gaji = async function () {
  const month = state.payMonth || today().slice(0, 7);
  const tab = state.payTab || "sum";
  const d = await loadPay(month, false);
  const ids = d.people.map((p) => p.id);
  const uid = state.payUser && ids.includes(state.payUser) ? state.payUser : ids[0];
  const bar = `<div class="row between mb no-print"><span></span><label style="margin:0">Bulan <input type="month" id="pay-month" value="${month}"></label></div>`;
  let body = "";

  if (tab === "sum") {
    const T = { daily: 0, bonus: 0, kpiReward: 0, lateTotal: 0, manualDed: 0, net: 0 };
    const rows = d.people.map((p) => {
      const s = d.by[p.id].sum;
      Object.keys(T).forEach((k) => (T[k] += s[k]));
      return [`<a href="#" data-user="${p.id}">${esc(p.full_name || p.username)}</a>`, { h: `${s.counts.ontime} / ${s.counts.late} / ${s.counts.absent}`, c: "right" }, { h: rp(s.daily), c: "right" }, { h: rp(s.bonus), c: "right" }, { h: rp(s.kpiReward), c: "right" },
        { h: s.lateTotal ? "-" + rp(s.lateTotal) : "-", c: "right" }, { h: s.manualDed ? "-" + rp(s.manualDed) : "-", c: "right" }, { h: `<b>${rp(s.net)}</b>`, c: "right" }];
    });
    rows.push([`<b>TOTAL</b>`, "", { h: `<b>${rp(T.daily)}</b>`, c: "right" }, { h: `<b>${rp(T.bonus)}</b>`, c: "right" }, { h: `<b>${rp(T.kpiReward)}</b>`, c: "right" }, { h: `<b>-${rp(T.lateTotal)}</b>`, c: "right" }, { h: `<b>-${rp(T.manualDed)}</b>`, c: "right" }, { h: `<b>${rp(T.net)}</b>`, c: "right" }]);
    const st = d.settings;
    body = `<div class="grid g3 mb">
        ${stat("Total gaji bersih", rp(T.net), monthLabel(month), "cash")}
        ${stat("Total potongan telat", rp(T.lateTotal), "Dari absensi otomatis", "clock")}
        ${stat("Bonus KPI tercapai", rp(T.kpiReward), "Otomatis masuk gaji", "trend")}
      </div>
      <div class="row end mb no-print"><button class="btn" id="pay-pdf" type="button">${icon("print", 16)} Unduh PDF</button></div>
      ${card("Rekap gaji " + monthLabel(month), "Ketuk nama untuk mengisi gaji harian · kolom hadir = tepat / telat / tidak masuk", tbl(
        [{ h: "Karyawan" }, { h: "Hadir", cls: "right" }, { h: "Gaji harian", cls: "right" }, { h: "Bonus", cls: "right" }, { h: "KPI", cls: "right" }, { h: "Telat", cls: "right" }, { h: "Potongan lain", cls: "right" }, { h: "Gaji bersih", cls: "right" }], rows))}
      <div class="mt"></div>
      ${card("Absensi " + monthLabel(month), "Kotak hijau tepat waktu, kuning telat, merah tidak masuk", attGridHtml(d.people, Object.fromEntries(d.people.map((p) => [p.id, d.by[p.id].days])), month))}
      <div class="mt"></div>
      ${card("Aturan potongan telat", "Berlaku otomatis untuk semua karyawan", `<form id="late-form"><div class="fgrid">
          <label>Potongan per menit (Rp) <input type="number" name="late_fee_per_min" min="0" step="any" value="${st.late_fee_per_min}" required></label>
          <label>Maksimal menit dipotong <input type="number" name="late_max_min" min="0" step="1" value="${st.late_max_min}" required></label>
          <label>Toleransi (menit) <input type="number" name="late_grace_min" min="0" step="1" value="${st.late_grace_min}" required></label>
        </div><p class="muted small">Contoh: telat 12 menit dipotong ${rp(Calc.lateFee(12, st))}; telat 90 menit tetap dipotong maksimal ${rp(Calc.lateFee(90, st))} per hari.</p>
        <button class="btn dark" type="submit">Simpan aturan</button></form>`)}`;
  } else {
    const u = d.by[uid];
    if (!u) { body = card("Belum ada karyawan", "", '<p class="muted">Tambahkan akun di menu Karyawan.</p>'); }
    else {
      const p = u.person, s = u.sum;
      const dailyBy = {};
      u.entries.filter((e) => e.kind === "daily").forEach((e) => (dailyBy[e.work_date] = e));
      const dayRows = u.days.filter((x) => x.status !== "before" && x.status !== "future").map((x) => {
        const e = dailyBy[x.date];
        return [`${DOW[Calc.weekday(x.date)]}, ${fmtDate(x.date)}`, `<i class="box ${x.status}"></i> ${ST_LABEL[x.status]}`,
          x.row ? fmtTime(x.row.check_in) : "-", { h: x.late ? `${x.late} mnt` : "-", c: "right" }, { h: x.fee ? `<span class="neg-t">-${rp(x.fee)}</span>` : "-", c: "right" },
          `<input type="number" class="pay-in" data-date="${x.date}" min="0" step="any" inputmode="decimal" placeholder="0" value="${e ? Number(e.amount) : ""}">`];
      });
      const extra = u.entries.filter((e) => e.kind !== "daily").map((e) => [fmtDate(e.work_date), e.kind === "bonus" ? '<span class="badge">Bonus</span>' : '<span class="badge dark">Potongan</span>', { h: rp(e.amount), c: "right" }, esc(e.note || ""), `<button class="btn small danger" data-delpay="${e.id}">Hapus</button>`]);
      body = `<div class="row mb no-print"><label style="margin:0;min-width:220px">Karyawan <select id="pay-user">${d.people.map((x) => `<option value="${x.id}" ${x.id === uid ? "selected" : ""}>${esc(x.full_name || x.username)}</option>`).join("")}</select></label></div>
        <div class="grid g4 mb">
          ${stat("Gaji bersih", rp(s.net), monthLabel(month), "cash")}
          ${stat("Gaji harian + bonus", rp(s.gross), `Harian ${rp(s.daily)} · bonus ${rp(s.bonus)} · KPI ${rp(s.kpiReward)}`, "wallet")}
          ${stat("Potongan", rp(s.deductions), `Telat ${rp(s.lateTotal)} · lain ${rp(s.manualDed)}`, "alert")}
          ${stat("Kehadiran", `${s.counts.ontime + s.counts.late} hari`, `Tepat ${s.counts.ontime} · telat ${s.counts.late} · absen ${s.counts.absent}`, "clock")}
        </div>
        ${card("Pengaturan gaji " + esc(p.full_name || p.username), "Gaji pokok per hari dipakai oleh tombol isi otomatis", `<form id="rate-form">
          <div class="fgrid"><label>Gaji per hari (Rp) <input type="number" name="daily_rate" min="0" step="any" value="${Number(p.daily_rate) || ""}" placeholder="Isi gaji per hari (Rp)"></label></div>
          <p class="muted small">Libur mingguan dan full shift diatur di menu <b>Jadwal</b>.</p>
          <button class="btn dark" type="submit">Simpan</button></form>`)}
        <div class="mt"></div>
        ${card("Gaji harian · " + monthLabel(month), "Isi nominal tiap hari, tersimpan otomatis saat selesai mengetik dan langsung tampil di dashboard karyawan",
          `<div class="row mb no-print"><button class="btn" id="btn-fill">Isi otomatis hari hadir (${rp(Number(p.daily_rate) || 0)})</button><button class="btn dark" id="btn-addpay">+ Bonus / Potongan</button></div>` +
          tbl([{ h: "Tanggal" }, { h: "Absensi" }, { h: "Masuk" }, { h: "Telat", cls: "right" }, { h: "Potongan telat", cls: "right" }, { h: "Gaji hari itu (Rp)" }], dayRows, { empty: "Belum ada hari." }))}
        <div class="mt"></div>
        ${card("Bonus & potongan lain", "", tbl([{ h: "Tanggal" }, { h: "Jenis" }, { h: "Jumlah", cls: "right" }, { h: "Catatan", cls: "wrap" }, { h: "" }], extra, { empty: "Belum ada." }))}
        <div class="mt"></div>
        ${card("KPI " + esc(p.full_name || p.username), "Bonus KPI otomatis dihitung saat target tercapai", u.kpis.length ? u.kpis.map(kpiBar).join("") : '<p class="muted small">Belum ada KPI. Buat di menu KPI.</p>')}`;
    }
  }

  $("#main").innerHTML = `${bar}${tabsHtml([["sum", "Ringkasan"], ["emp", "Per Karyawan"]], tab)}${body}`;
  bindTabs("payTab", () => go("gaji"));
  $("#pay-month").addEventListener("change", (e) => { state.payMonth = e.target.value || month; go("gaji"); });
  $$("[data-user]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); state.payUser = a.dataset.user; state.payTab = "emp"; go("gaji"); }));
  $("#pay-pdf")?.addEventListener("click", () => printDoc("Rekap Gaji", monthLabel(month),
    [{ h: "Karyawan" }, { h: "Tepat / Telat / Absen" }, { h: "Gaji harian", cls: "right" }, { h: "Bonus", cls: "right" }, { h: "KPI", cls: "right" }, { h: "Potongan telat", cls: "right" }, { h: "Potongan lain", cls: "right" }, { h: "Gaji bersih", cls: "right" }],
    d.people.map((p) => { const s = d.by[p.id].sum; return [p.full_name || p.username, `${s.counts.ontime} / ${s.counts.late} / ${s.counts.absent}`, rp(s.daily), rp(s.bonus), rp(s.kpiReward), rp(s.lateTotal), rp(s.manualDed), rp(s.net)]; })));
  const lf = $("#late-form");
  if (lf) lf.addEventListener("submit", (e) => { e.preventDefault(); safe(async () => {
    const f = new FormData(lf);
    unwrap(await sb.from("settings").update({ late_fee_per_min: Number(f.get("late_fee_per_min")), late_max_min: Number(f.get("late_max_min")), late_grace_min: Number(f.get("late_grace_min")) }).eq("id", 1));
    toast("Aturan disimpan"); go("gaji");
  }); });
  if (tab !== "emp" || !d.by[uid]) return;

  const u = d.by[uid], p = u.person;
  $("#pay-user").addEventListener("change", (e) => { state.payUser = e.target.value; go("gaji"); });
  $("#rate-form").addEventListener("submit", (e) => { e.preventDefault(); safe(async () => {
    const f = new FormData(e.target);
    unwrap(await sb.from("profiles").update({ daily_rate: Number(f.get("daily_rate")) || 0 }).eq("id", p.id));
    toast("Tersimpan"); go("gaji");
  }); });
  const dailyBy = {};
  u.entries.filter((x) => x.kind === "daily").forEach((x) => (dailyBy[x.work_date] = x));
  $$(".pay-in").forEach((inp) => inp.addEventListener("change", () => safe(async () => {
    const date = inp.dataset.date, ex = dailyBy[date], v = inp.value === "" ? null : Number(inp.value);
    if (v !== null && (!isFinite(v) || v < 0)) throw new Error("Jumlah tidak valid");
    if (ex && v === null) unwrap(await sb.from("payroll_entries").delete().eq("id", ex.id));
    else if (ex) unwrap(await sb.from("payroll_entries").update({ amount: v }).eq("id", ex.id));
    else if (v !== null) unwrap(await sb.from("payroll_entries").insert({ user_id: p.id, work_date: date, kind: "daily", amount: v }));
    go("gaji");
  })));
  $("#btn-fill").addEventListener("click", () => safe(async () => {
    const rate = Number(p.daily_rate) || 0;
    if (!rate) throw new Error("Isi dulu Gaji per hari di pengaturan karyawan ini");
    const rows = u.days.filter((x) => (x.status === "ontime" || x.status === "late") && !dailyBy[x.date]).map((x) => ({ user_id: p.id, work_date: x.date, kind: "daily", amount: rate }));
    if (!rows.length) { toast("Semua hari hadir sudah terisi"); return; }
    unwrap(await sb.from("payroll_entries").insert(rows));
    toast(`${rows.length} hari terisi`); go("gaji");
  }));
  $("#btn-addpay").addEventListener("click", () => openModal("Tambah bonus / potongan", `
    <label>Tanggal <input type="date" name="work_date" value="${today().startsWith(month) ? today() : month + "-01"}" required></label>
    <label>Jenis <select name="kind"><option value="bonus">Bonus (menambah gaji)</option><option value="deduction">Potongan (mengurangi gaji)</option></select></label>
    <label>Jumlah (Rp) <input type="number" name="amount" min="1" step="any" required></label>
    <label>Catatan <input name="note" placeholder="Isi keterangan (opsional)"></label>`, async (f) => {
    unwrap(await sb.from("payroll_entries").insert({ user_id: p.id, work_date: f.get("work_date"), kind: f.get("kind"), amount: Number(f.get("amount")), note: f.get("note").trim() || null }));
    toast("Tersimpan"); go("gaji");
  }));
  $$("[data-delpay]").forEach((b) => b.addEventListener("click", () => safe(async () => {
    if (!confirm("Hapus baris ini?")) return;
    unwrap(await sb.from("payroll_entries").delete().eq("id", b.dataset.delpay)); go("gaji");
  })));
};

/* =====================================================================
   KPI (Owner): target, bonus, dan input hasil manual
   ===================================================================== */
PAGES.kpi = async function () {
  const month = state.kpiMonth || today().slice(0, 7);
  const d = await loadPay(month, false);
  const all = unwrap(await sb.from("kpis").select("*").order("created_at"));
  const people = d.people;
  const who = (k) => (k.user_id ? esc((people.find((p) => p.id === k.user_id) || {}).full_name || "-") : "Semua karyawan");
  const list = tbl([{ h: "KPI" }, { h: "Ukuran" }, { h: "Target", cls: "right" }, { h: "Bonus", cls: "right" }, { h: "Untuk" }, { h: "Status" }, { h: "" }],
    all.map((k) => [esc(k.name), METRICS[k.metric].label, { h: fmtMetric(k, k.target), c: "right" }, { h: rp(k.reward), c: "right" }, who(k),
      `<span class="badge ${k.active ? "dark" : "dash"}">${k.active ? "Aktif" : "Nonaktif"}</span>`,
      `<div class="row"><button class="btn small" data-kedit="${k.id}">Ubah</button><button class="btn small" data-ktog="${k.id}">${k.active ? "Nonaktifkan" : "Aktifkan"}</button><button class="btn small danger" data-kdel="${k.id}">Hapus</button></div>`]),
    { empty: "Belum ada KPI. Tambahkan di atas." });
  const progRows = [];
  people.forEach((p) => d.by[p.id].kpis.forEach((x) => progRows.push([esc(p.full_name || p.username), esc(x.kpi.name),
    { h: `${fmtMetric(x.kpi, x.prog.value)} / ${fmtMetric(x.kpi, x.prog.target)}`, c: "right" },
    `<div class="progress sm ${x.prog.achieved ? "done" : ""}"><i style="width:${x.prog.pct}%"></i></div>`,
    x.prog.achieved ? `<span class="badge">Tercapai +${rp(x.prog.reward)}</span>` : '<span class="badge line">Belum</span>',
    x.kpi.metric === "manual" ? `<input type="number" class="kres" data-k="${x.kpi.id}" data-u="${p.id}" min="0" step="any" value="${x.prog.value || ""}" placeholder="Isi hasil">` : ""])));
  $("#main").innerHTML = `
    ${card("Tambah KPI", "Saat target tercapai, bonus otomatis menambah gaji karyawan di bulan itu", `<form id="kpi-form"><div class="fgrid">
        <label>Nama KPI <input name="name" required placeholder="Isi nama KPI"></label>
        <label>Ukuran <select name="metric">${Object.entries(METRICS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("")}</select></label>
        <label>Target (angka) <input type="number" name="target" min="1" step="any" required placeholder="Isi angka target"></label>
        <label>Bonus jika tercapai (Rp) <input type="number" name="reward" min="0" step="any" required></label>
        <label>Berlaku untuk <select name="user_id"><option value="">Semua karyawan</option>${people.map((p) => `<option value="${p.id}">${esc(p.full_name || p.username)}</option>`).join("")}</select></label>
      </div><button class="btn dark" type="submit">Simpan KPI</button></form>`, { fold: true })}
    <div class="mt"></div>${card("Target penjualan " + monthLabel(month), "Target bulanan toko dan per karyawan. Progres tampil di Dashboard", await targetEditor(month, people))}
    <div class="mt"></div>${card("Daftar KPI", "", list)}
    <div class="mt"></div>
    ${card("Capaian " + monthLabel(month), "Hasil dihitung otomatis dari absensi, kasir, dan checklist. KPI manual diisi di kolom hasil", `<div class="row end mb no-print"><label style="margin:0">Bulan <input type="month" id="kpi-month" value="${month}"></label></div>` +
      tbl([{ h: "Karyawan" }, { h: "KPI" }, { h: "Capaian", cls: "right" }, { h: "" }, { h: "Status" }, { h: "Hasil manual" }], progRows, { empty: "Belum ada capaian." }))}`;

  $("#kpi-month").addEventListener("change", (e) => { state.kpiMonth = e.target.value || month; go("kpi"); });
  $("#tg-form").addEventListener("submit", (e) => { e.preventDefault(); safe(async () => { await saveTargets(e.target, month, people); toast("Target disimpan"); go("kpi"); }); });
  $("#kpi-form").addEventListener("submit", (e) => { e.preventDefault(); safe(async () => {
    const f = new FormData(e.target);
    unwrap(await sb.from("kpis").insert({ name: f.get("name").trim(), metric: f.get("metric"), target: Number(f.get("target")), reward: Number(f.get("reward")), user_id: f.get("user_id") || null }));
    toast("KPI ditambahkan"); go("kpi");
  }); });
  $$("[data-kedit]").forEach((b) => b.addEventListener("click", () => {
    const k = all.find((x) => x.id === b.dataset.kedit);
    openModal("Ubah KPI", `<label>Nama <input name="name" required value="${esc(k.name)}"></label>
      <label>Target <input type="number" name="target" min="1" step="any" required value="${Number(k.target)}"></label>
      <label>Bonus (Rp) <input type="number" name="reward" min="0" step="any" required value="${Number(k.reward)}"></label>`, async (f) => {
      unwrap(await sb.from("kpis").update({ name: f.get("name").trim(), target: Number(f.get("target")), reward: Number(f.get("reward")) }).eq("id", k.id));
      go("kpi");
    });
  }));
  $$("[data-ktog]").forEach((b) => b.addEventListener("click", () => safe(async () => {
    const k = all.find((x) => x.id === b.dataset.ktog);
    unwrap(await sb.from("kpis").update({ active: !k.active }).eq("id", k.id)); go("kpi");
  })));
  $$("[data-kdel]").forEach((b) => b.addEventListener("click", () => safe(async () => {
    if (!confirm("Hapus KPI ini?")) return;
    unwrap(await sb.from("kpis").delete().eq("id", b.dataset.kdel)); go("kpi");
  })));
  $$(".kres").forEach((i) => i.addEventListener("change", () => safe(async () => {
    unwrap(await sb.from("kpi_results").upsert({ kpi_id: i.dataset.k, user_id: i.dataset.u, month, value: Number(i.value) || 0 }, { onConflict: "kpi_id,user_id,month" }));
    toast("Tersimpan"); go("kpi");
  })));
};
