/* =====================================================================
   JADWAL LIBUR & SHIFT (Owner)
   - Pola mingguan per karyawan: 1 hari libur + 1 hari full shift (Pagi-Malam)
   - Penyesuaian per tanggal (menimpa pola): Libur / Pagi / Siang / Full
   Absensi, potongan telat, dan rekap gaji mengikuti jadwal ini.
   ===================================================================== */
const schLabel = (x) => (x.off ? "Libur" : x.shift ? (x.shift.auto_pick === false ? "Full" : x.shift.name) : "");

PAGES.jadwal = async function () {
  const month = state.schMonth || today().slice(0, 7);
  const first = month + "-01", last = monthEnd(first);
  const [people, shifts, sched] = await Promise.all([
    sb.from("profiles").select("*").eq("active", true).order("created_at"),
    sb.from("shifts").select("*").order("start_time"),
    sb.from("work_schedule").select("*").gte("work_date", first).lte("work_date", last),
  ]).then((r) => r.map(unwrap));
  const act = shifts.filter((s) => s.active);
  const hasFull = act.some((s) => s.auto_pick === false);
  const dayOpts = (sel) => `<option value="">— tidak ada —</option>${DOWN.map((n, i) => `<option value="${i}" ${sel === i ? "selected" : ""}>${n}</option>`).join("")}`;

  const pattern = tbl([{ h: "Karyawan" }, { h: "Libur mingguan" }, { h: "Hari full shift (Pagi–Malam)" }],
    people.map((p) => [`<b>${esc(p.full_name || p.username)}</b>`,
      `<select data-off="${p.id}" style="margin:0">${dayOpts((p.off_days || [])[0] ?? null)}</select>`,
      `<select data-full="${p.id}" style="margin:0" ${hasFull ? "" : "disabled"}>${dayOpts((p.full_days || [])[0] ?? null)}</select>`]));

  const head = Array.from({ length: Number(last.slice(8)) }, (_, i) => {
    const d = month + "-" + String(i + 1).padStart(2, "0");
    return `<th class="${Calc.weekday(d) === 0 ? "sun" : ""}"><span>${i + 1}</span><small>${DOW[Calc.weekday(d)]}</small></th>`;
  }).join("");
  const rows = people.map((p) => {
    const cells = [];
    for (let d = first; d <= last; d = Calc.addDays(d, 1)) {
      const x = resolveShift(p, d, sched, act), lab = schLabel(x);
      const cls = x.off ? "off" : x.shift && x.shift.auto_pick === false ? "full" : x.shift ? "sh" : "auto";
      cells.push(`<td><button type="button" class="sch ${cls} ${x.src === "tanggal" ? "ov" : ""}" data-cell="${p.id}|${d}" title="${esc(p.full_name || p.username)} · ${fmtDate(d)}">${lab || "·"}</button></td>`);
    }
    return `<tr><th class="who">${esc(p.full_name || p.username)}</th>${cells.join("")}</tr>`;
  }).join("");

  $("#main").innerHTML = `
    ${card("Pola mingguan", "Berulang setiap minggu. Libur mingguan tidak dihitung sebagai tidak masuk. Pada hari full shift, absen otomatis memakai shift Full (09:00–21:00).",
      pattern + (hasFull ? "" : '<p class="muted small">Shift Full belum ada atau nonaktif. Tambahkan di menu Absensi.</p>') + '<div class="row mt"><button class="btn dark" id="btn-pattern">Simpan pola</button></div>')}
    <div class="mt"></div>
    ${card("Jadwal " + monthLabel(month), "Ketuk kotak untuk mengubah satu tanggal (menimpa pola). Kotak tebal bergaris = diatur manual, kotak pudar = mengikuti pola, titik = shift otomatis.",
      `<div class="row between mb no-print"><div class="att-legend" style="margin:0"><span><i class="sch off">Libur</i></span><span><i class="sch sh">Shift</i></span><span><i class="sch full">Full</i></span><span><i class="sch auto">·</i>Otomatis</span></div>
        <label style="margin:0">Bulan <input type="month" id="sch-month" value="${month}"></label></div>
        <div class="att-wrap"><table class="att-grid sch-grid"><thead><tr><th class="who">Karyawan</th>${head}</tr></thead><tbody>${rows || '<tr><td class="muted">Belum ada karyawan.</td></tr>'}</tbody></table></div>`)}`;

  $("#sch-month").addEventListener("change", (e) => { state.schMonth = e.target.value || month; go("jadwal"); });
  $("#btn-pattern").addEventListener("click", () => safe(async () => {
    for (const p of people) {
      const o = $(`[data-off="${p.id}"]`).value, f = $(`[data-full="${p.id}"]`).value;
      if (o !== "" && o === f) throw new Error(`${p.full_name || p.username}: hari libur dan hari full shift tidak boleh sama`);
    }
    for (const p of people) {
      const o = $(`[data-off="${p.id}"]`).value, f = $(`[data-full="${p.id}"]`).value;
      unwrap(await sb.from("profiles").update({ off_days: o === "" ? [] : [Number(o)], full_days: f === "" ? [] : [Number(f)] }).eq("id", p.id));
    }
    toast("Pola tersimpan"); go("jadwal");
  }));
  $$("[data-cell]").forEach((b) => b.addEventListener("click", () => {
    const [uid, date] = b.dataset.cell.split("|");
    const p = people.find((x) => x.id === uid);
    const ov = sched.find((s) => s.user_id === uid && s.work_date === date);
    const cur = ov ? (ov.off ? "off" : ov.shift_id) : "auto";
    const opt = (v, t, sub = "") => `<label class="check" style="display:flex;margin:6px 0"><input type="radio" name="opt" value="${v}" ${cur === v ? "checked" : ""}> <span><b>${t}</b> <span class="muted small">${sub}</span></span></label>`;
    openModal(`${p.full_name || p.username} · ${DOWN[Calc.weekday(date)]}, ${fmtDate(date)}`,
      opt("auto", "Ikuti pola / otomatis", "pola mingguan atau shift terdekat saat absen") + opt("off", "Libur") +
      act.map((s) => opt(s.id, s.auto_pick === false ? "Full (Pagi–Malam)" : "Shift " + esc(s.name), `${hhmm(s.start_time)}–${hhmm(s.end_time)}`)).join(""),
      async (f) => {
        const v = f.get("opt");
        if (v === "auto") unwrap(await sb.from("work_schedule").delete().eq("user_id", uid).eq("work_date", date));
        else unwrap(await sb.from("work_schedule").upsert({ user_id: uid, work_date: date, off: v === "off", shift_id: v === "off" ? null : v }, { onConflict: "user_id,work_date" }));
        toast("Jadwal disimpan"); go("jadwal");
      });
  }));
};
