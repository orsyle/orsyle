/* =====================================================================
   HALAMAN SDM: Checklist Shift, Absensi, Karyawan
   ===================================================================== */

/* =====================================================================
   CHECKLIST SHIFT
   ===================================================================== */
PAGES.checklist = async function () {
  const owner = isMgr();
  const date = owner ? state.chkDate || today() : today();

  const [shifts, tpls, logs, att] = await Promise.all([
    sb.from("shifts").select("*").order("start_time"),
    sb.from("checklist_templates").select("*").order("sort").order("created_at"),
    sb.from("checklist_logs").select("*").eq("work_date", date),
    sb.from("attendance").select("*").eq("user_id", me.id).eq("work_date", today()).maybeSingle(),
  ]).then((r) => r.map(unwrap));

  const activeShifts = shifts.filter((s) => s.active && s.auto_pick !== false);
  if (!activeShifts.length) {
    $("#main").innerHTML = card("Checklist belum bisa dipakai", "", `<p class="muted">Belum ada shift aktif. ${owner ? "Tambahkan shift di menu Absensi." : "Minta Owner menambahkan shift."}</p>`);
    return;
  }

  // shift yang tampil: pilihan terakhir, atau shift absensi hari ini, atau shift terdekat
  let tab = state.chkShift;
  if (!tab || !activeShifts.some((s) => s.id === tab)) {
    tab = att && att.shift_id && activeShifts.some((s) => s.id === att.shift_id) ? att.shift_id : (pickShift(activeShifts, new Date()) || activeShifts[0]).id;
  }

  const live = tpls.filter((t) => t.active);
  const progOf = (sid) => {
    const ts = live.filter((t) => t.shift_id === sid);
    return { total: ts.length, done: ts.filter((t) => logs.some((l) => l.template_id === t.id)).length };
  };
  const shiftItems = activeShifts.map((s) => {
    const p = progOf(s.id);
    return [s.id, `${s.name} ${p.done}/${p.total}`];
  });

  const cur = activeShifts.find((s) => s.id === tab);
  const tasks = live.filter((t) => t.shift_id === tab);
  const p = progOf(tab);
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const canToggle = owner || date === today();

  const taskRows = tasks.length
    ? tasks.map((t) => {
        const log = logs.find((l) => l.template_id === t.id);
        const locked = !canToggle || (log && !owner && log.done_by !== me.id);
        return `<label class="task ${log ? "done" : ""} ${locked ? "lock" : ""}">
          <input type="checkbox" data-task="${t.id}" ${log ? `checked data-log="${log.id}"` : ""} ${locked ? "disabled" : ""}>
          <span class="tt"><b>${esc(t.title)}</b>${log ? `<small>✓ ${esc(log.done_name || "")} · ${fmtTime(log.done_at)}</small>` : ""}</span></label>`;
      }).join("")
    : '<p class="muted">Belum ada tugas untuk shift ini.</p>';

  const manage = owner
    ? card("Kelola tugas checklist", "Tambah, ubah, urutkan, nonaktifkan, atau hapus tugas tiap shift (pagi dan siang)",
        `<form id="tpl-form" class="row end mb">
          <label style="flex:0 0 170px">Shift <select name="shift_id">${activeShifts.map((s) => `<option value="${s.id}" ${s.id === tab ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
          <label style="flex:1;min-width:200px">Tugas baru <input name="title" required placeholder="Isi tugas checklist"></label>
          <button class="btn dark" type="submit">+ Tambah tugas</button>
        </form>` +
        tbl([{ h: "Shift" }, { h: "Tugas", cls: "wrap" }, { h: "Status" }, { h: "" }],
          [...tpls].sort((a, b) => (a.shift_id === b.shift_id ? a.sort - b.sort : (shifts.find((s) => s.id === a.shift_id)?.start_time || "") < (shifts.find((s) => s.id === b.shift_id)?.start_time || "") ? -1 : 1))
            .map((t) => [esc(shifts.find((s) => s.id === t.shift_id)?.name || "-"), esc(t.title), `<span class="badge ${t.active ? "dark" : "dash"}">${t.active ? "Aktif" : "Nonaktif"}</span>`,
              `<div class="row"><button class="btn small" data-tpl-up="${t.id}" title="Naikkan" type="button">&uarr;</button><button class="btn small" data-tpl-down="${t.id}" title="Turunkan" type="button">&darr;</button><button class="btn small" data-tpl-edit="${t.id}" type="button">Ubah</button><button class="btn small" data-tpl-toggle="${t.id}" type="button">${t.active ? "Nonaktifkan" : "Aktifkan"}</button><button class="btn small danger" data-tpl-del="${t.id}" type="button">Hapus</button></div>`]),
          { empty: "Belum ada tugas." }))
    : "";

  $("#main").innerHTML = `
    <div class="row between mb">
      ${seg(shiftItems, tab, "data-shift")}
      ${owner ? `<label style="margin:0">Tanggal <input type="date" id="chk-date" value="${date}"></label>` : `<span class="muted small">${fmtDate(date)}</span>`}
    </div>
    ${card(`Checklist shift ${esc(cur.name)}`, `${hhmm(cur.start_time)}–${hhmm(cur.end_time)} · ${fmtDate(date)}`,
      `<div class="pg-row"><b>${p.done} dari ${p.total} selesai</b><span>${pct}%</span></div><div class="progress"><i style="width:${pct}%"></i></div>${taskRows}`)}
    ${!canToggle ? '<p class="muted small">Checklist hari lain hanya bisa dilihat.</p>' : ""}
    ${manage}`;

  bindSeg("chkShift", () => go("checklist"), "data-shift");
  const dp = $("#chk-date");
  if (dp) dp.addEventListener("change", () => { state.chkDate = dp.value || today(); go("checklist"); });

  $$("[data-task]").forEach((cb) =>
    cb.addEventListener("change", () =>
      safe(async () => {
        try {
          if (cb.checked) {
            unwrap(await sb.from("checklist_logs").insert({ template_id: cb.dataset.task, work_date: date, done_name: me.full_name || me.username }));
          } else {
            unwrap(await sb.from("checklist_logs").delete().eq("id", cb.dataset.log));
          }
        } finally {
          go("checklist");
        }
      })
    )
  );

  const tf = $("#tpl-form");
  if (tf) {
    tf.addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(tf);
        const sid = f.get("shift_id");
        const maxSort = tpls.filter((t) => t.shift_id === sid).reduce((m, t) => Math.max(m, t.sort), 0);
        unwrap(await sb.from("checklist_templates").insert({ shift_id: sid, title: f.get("title").trim(), sort: maxSort + 1 }));
        toast("Tugas ditambahkan");
        go("checklist");
      });
    });
    $$("[data-tpl-edit]").forEach((b) => b.addEventListener("click", () => {
      const t = tpls.find((x) => x.id === b.dataset.tplEdit);
      openModal("Ubah tugas checklist", `<label>Tugas <input name="title" required value="${esc(t.title)}"></label>
        <label>Shift <select name="shift_id">${activeShifts.concat(shifts.filter((s) => !s.active && s.id === t.shift_id)).map((s) => `<option value="${s.id}" ${s.id === t.shift_id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>`, async (f) => {
        unwrap(await sb.from("checklist_templates").update({ title: f.get("title").trim(), shift_id: f.get("shift_id") }).eq("id", t.id));
        toast("Tugas diperbarui");
        go("checklist");
      });
    }));
    const move = (id, dir) => safe(async () => {
      const t = tpls.find((x) => x.id === id);
      const sameShift = tpls.filter((x) => x.shift_id === t.shift_id).sort((a, b) => a.sort - b.sort || (a.created_at < b.created_at ? -1 : 1));
      const i = sameShift.findIndex((x) => x.id === id), j = i + dir;
      if (j < 0 || j >= sameShift.length) return;
      [sameShift[i], sameShift[j]] = [sameShift[j], sameShift[i]];
      for (let k = 0; k < sameShift.length; k++) {
        if (sameShift[k].sort !== k + 1) unwrap(await sb.from("checklist_templates").update({ sort: k + 1 }).eq("id", sameShift[k].id));
      }
      go("checklist");
    });
    $$("[data-tpl-up]").forEach((b) => b.addEventListener("click", () => move(b.dataset.tplUp, -1)));
    $$("[data-tpl-down]").forEach((b) => b.addEventListener("click", () => move(b.dataset.tplDown, 1)));
    $$("[data-tpl-toggle]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const t = tpls.find((x) => x.id === b.dataset.tplToggle);
      unwrap(await sb.from("checklist_templates").update({ active: !t.active }).eq("id", t.id));
      go("checklist");
    })));
    $$("[data-tpl-del]").forEach((b) => b.addEventListener("click", () => {
      if (!confirm("Hapus tugas ini? Riwayat centangnya juga ikut terhapus.")) return;
      safe(async () => { unwrap(await sb.from("checklist_templates").delete().eq("id", b.dataset.tplDel)); go("checklist"); });
    }));
  }
};

/* =====================================================================
   ABSENSI (berbasis shift)
   ===================================================================== */
/* ---------- lokasi absen: ambil posisi GPS terbaik (maks 12 detik) ---------- */
function getBestPosition(stopAcc = 3, maxMs = 12000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Peramban ini tidak mendukung lokasi. Gunakan HP dengan GPS."));
    let best = null, done = false, wid = null;
    const finish = () => {
      if (done) return; done = true;
      if (wid != null) navigator.geolocation.clearWatch(wid);
      clearTimeout(tm);
      best ? resolve(best) : reject(new Error("Lokasi tidak terbaca. Aktifkan GPS/lokasi di HP lalu coba lagi."));
    };
    const tm = setTimeout(finish, maxMs);
    wid = navigator.geolocation.watchPosition(
      (p) => {
        if (!best || p.coords.accuracy < best.acc) best = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
        if (best.acc <= stopAcc) finish();
      },
      (e) => {
        if (best) return finish();
        done = true; clearTimeout(tm);
        if (wid != null) navigator.geolocation.clearWatch(wid);
        reject(new Error(e.code === 1 ? "Izin lokasi ditolak. Izinkan lokasi untuk situs ini di pengaturan peramban, lalu coba lagi." : "Lokasi tidak terbaca. Aktifkan GPS/lokasi di HP lalu coba lagi."));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs }
    );
  });
}

// cek jarak ke titik toko; kembalikan koordinat untuk disimpan
async function checkStoreRadius(settings) {
  if (settings.store_lat == null || settings.store_lng == null) return {}; // titik toko belum diatur Owner
  toast("Membaca lokasi... tunggu sebentar");
  const p = await getBestPosition();
  const d = Calc.distM(p.lat, p.lng, Number(settings.store_lat), Number(settings.store_lng));
  const max = Number(settings.att_radius_m) || 5;
  if (d > max) throw new Error(`Anda berjarak ${Math.round(d)} m dari toko (akurasi GPS ±${Math.round(p.acc)} m). Absen hanya bisa dalam radius ${max} m. Mendekatlah ke titik absen dan coba lagi.`);
  return p;
}

PAGES.absensi = async function () {
  const owner = isOwner(), mgr = isMgr();
  const m = state.attMonth || today().slice(0, 7);
  const from = monthStart(m + "-01"), to = monthEnd(m + "-01");

  const horizon = Calc.addDays(today(), 14) > to ? Calc.addDays(today(), 14) : to;
  const [shifts, todayRow, rows, sched, geoSet] = await Promise.all([
    sb.from("shifts").select("*").order("start_time"),
    sb.from("attendance").select("*").eq("user_id", me.id).eq("work_date", today()).maybeSingle(),
    sb.from("attendance").select("*").gte("work_date", from).lte("work_date", to).order("work_date", { ascending: false }),
    sb.from("work_schedule").select("*").gte("work_date", from < today() ? from : today()).lte("work_date", horizon),
    sb.from("pay_settings").select("*").eq("id", 1).single(),
  ]).then((r) => r.map(unwrap));
  const activeShifts = shifts.filter((s) => s.active);
  const plan = resolveShift(me, today(), sched, activeShifts);

  const names = {};
  if (mgr) unwrap(await teamRows("id, full_name, username")).forEach((p) => (names[p.id] = p.full_name || p.username));
  else names[me.id] = me.full_name || me.username;

  const guess = plan.shift || pickShift(activeShifts, new Date());
  let status = "Anda belum absen hari ini.";
  if (todayRow && !todayRow.check_out)
    status = `Masuk pukul <b>${fmtTime(todayRow.check_in)}</b> (${esc(todayRow.shift_name || "tanpa shift")}${todayRow.late_minutes ? `, terlambat ${todayRow.late_minutes} menit` : ""}). Jangan lupa absen pulang.`;
  if (todayRow && todayRow.check_out)
    status = `Masuk <b>${fmtTime(todayRow.check_in)}</b> · Pulang <b>${fmtTime(todayRow.check_out)}</b>. Terima kasih!`;
  const geoOn = geoSet.store_lat != null && geoSet.store_lng != null;
  const geoNote = geoOn
    ? `<p class="muted small">Absen masuk dan pulang hanya bisa dilakukan di dalam radius <b>${Number(geoSet.att_radius_m) || 5} meter</b> dari titik toko. Aktifkan GPS dan izinkan lokasi.</p>`
    : (mgr ? `<p class="muted small">Titik lokasi toko belum diatur, jadi absen belum dibatasi jarak. Atur di Pengaturan → Lokasi Absen.</p>` : "");
  const hint = !todayRow && guess
    ? `<p class="muted small">Shift terdekat saat ini: <b>${esc(guess.name)}</b> (${hhmm(guess.start_time)}–${hhmm(guess.end_time)}). ${plan.shift ? "Sesuai jadwal Anda." : "Dipilih otomatis saat Anda absen masuk."}</p>` : "";
  const offNote = !todayRow && plan.off ? `<p><span class="badge dark">Jadwal LIBUR hari ini</span> <span class="muted small">Absen tetap bisa dilakukan bila Anda diminta masuk.</span></p>` : "";

  const today_ = card(`Hari ini · ${fmtDate(today())}`, "", `<p>${status}</p>${offNote}${hint}${geoNote}
    <div class="row"><button class="btn dark" id="btn-in" ${todayRow ? "disabled" : ""}>Absen Masuk</button>
    <button class="btn" id="btn-out" ${!todayRow || todayRow.check_out ? "disabled" : ""}>Absen Pulang</button></div>`);

  let summary = "";
  {
    const settings = unwrap(await sb.from("pay_settings").select("*").eq("id", 1).single());
    const people = mgr ? unwrap(await teamRows("*").eq("active", true).order("created_at")) : [me];
    const daysBy = {};
    people.forEach((p) => (daysBy[p.id] = Calc.attendanceDays(p, m, rows, today(), settings, sched)));
    const mine = [];
    for (let i = 0; i < 14; i++) {
      const d = Calc.addDays(today(), i), x = resolveShift(me, d, sched, activeShifts);
      mine.push([`${DOWN[Calc.weekday(d)]}, ${fmtDate(d)}${i === 0 ? ' <span class="badge">Hari ini</span>' : ""}`,
        x.off ? '<span class="badge dark">Libur</span>' : x.shift ? `<b>${esc(x.shift.name)}</b> <span class="muted small">${hhmm(x.shift.start_time)}–${hhmm(x.shift.end_time)}</span>` : '<span class="muted">Shift otomatis (sesuai jam datang)</span>']);
    }
    summary = card("Jadwal saya (14 hari ke depan)", "Libur dan full shift diatur Owner", tbl([{ h: "Tanggal" }, { h: "Jadwal" }], mine)) + '<div class="mt"></div>' + card("Rekap bulanan " + monthLabel(m), "Hijau = tepat waktu · kuning = telat · merah = tidak masuk", attGridHtml(people, daysBy, m));
  }
  if (mgr) {
    const agg = {};
    rows.forEach((r) => {
      const a = (agg[r.user_id] = agg[r.user_id] || { days: 0, late: 0, lateDays: 0, early: 0 });
      a.days++; a.late += r.late_minutes || 0; a.early += r.early_leave_minutes || 0;
      if (r.late_minutes > 0) a.lateDays++;
    });
    summary += card("Ringkasan bulan ini", "", tbl(
      [{ h: "Karyawan" }, { h: "Hari hadir", cls: "right" }, { h: "Hari terlambat", cls: "right" }, { h: "Menit terlambat", cls: "right" }, { h: "Menit pulang cepat", cls: "right" }],
      Object.keys(agg).map((id) => [esc(names[id] || "-"), String(agg[id].days), String(agg[id].lateDays), String(agg[id].late), String(agg[id].early)]),
      { empty: "Belum ada data." }));
  }

  const cols = [{ h: "Tanggal" }, ...(mgr ? [{ h: "Karyawan" }] : []), { h: "Shift" }, { h: "Masuk" }, { h: "Pulang" }, { h: "Terlambat" }, { h: "Pulang cepat" }, { h: "Durasi" }, ...(owner ? [{ h: "" }] : [])];
  const recap = tbl(cols, rows.map((r) => {
    let dur = "-";
    if (r.check_in && r.check_out) {
      const mins = Math.round((new Date(r.check_out) - new Date(r.check_in)) / 60000);
      dur = `${Math.floor(mins / 60)} j ${mins % 60} m`;
    }
    return [fmtDate(r.work_date), ...(mgr ? [esc(names[r.user_id] || "-")] : []),
      `${esc(r.shift_name) || "-"}${r.shift_start ? `<div class="muted small">${hhmm(r.shift_start)}–${hhmm(r.shift_end)}</div>` : ""}`,
      fmtTime(r.check_in), fmtTime(r.check_out),
      r.late_minutes ? `<span class="badge dark">${r.late_minutes} mnt</span>` : '<span class="badge">Tepat</span>',
      r.early_leave_minutes ? `<span class="badge line">${r.early_leave_minutes} mnt</span>` : "-", dur,
      ...(owner ? [`<button class="btn small danger" data-delatt="${r.id}">Hapus</button>`] : [])];
  }), { empty: "Belum ada data absensi bulan ini." });

  const shiftCard = owner
    ? card("Jadwal shift", "Atur jam masuk & pulang. Karyawan otomatis masuk ke shift dengan jam mulai terdekat",
        `<form id="shift-form" class="row end mb">
          <label>Nama shift <input name="name" placeholder="Isi nama shift" required></label>
          <label>Jam masuk <input type="time" name="start_time" required></label>
          <label>Jam pulang <input type="time" name="end_time" required></label>
          <button class="btn dark" type="submit">+ Tambah shift</button>
        </form>` +
        tbl([{ h: "Shift" }, { h: "Masuk" }, { h: "Pulang" }, { h: "Status" }, { h: "" }],
          shifts.map((s) => [esc(s.name), hhmm(s.start_time), hhmm(s.end_time), `<span class="badge ${s.active ? "dark" : "dash"}">${s.active ? "Aktif" : "Nonaktif"}</span>`,
            `<div class="row"><button class="btn small" data-toggleshift="${s.id}">${s.active ? "Nonaktifkan" : "Aktifkan"}</button><button class="btn small danger" data-delshift="${s.id}">Hapus</button></div>`]),
          { empty: "Belum ada shift. Tambahkan dulu agar karyawan bisa absen." }) +
        '<p class="muted small">Perubahan jam shift tidak mengubah riwayat absensi yang sudah tercatat.</p>')
    : "";

  $("#main").innerHTML = `
    <div class="row between mb"><span></span><label style="margin:0">Bulan <input type="month" id="f-month" value="${m}"></label></div>
    ${today_}${summary}
    ${card(mgr ? "Rekap absensi semua karyawan" : "Rekap absensi saya", "", recap)}
    ${shiftCard}`;

  $("#f-month").addEventListener("change", (e) => { state.attMonth = e.target.value || today().slice(0, 7); go("absensi"); });

  $("#btn-in").addEventListener("click", () =>
    safe(async () => {
      const now = new Date();
      let shift = plan.shift;
      if (plan.off && !confirm("Hari ini jadwal LIBUR Anda. Tetap absen masuk?")) return;
      if (!shift) shift = pickShift(activeShifts, now);
      if (!shift) throw new Error("Belum ada jadwal shift aktif. Minta Owner menambahkannya di menu Absensi.");
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const late = Math.max(0, wrapDiff(nowMin - toMin(shift.start_time)));
      const pos = await checkStoreRadius(geoSet);
      unwrap(await sb.from("attendance").insert({
        in_lat: pos.lat ?? null, in_lng: pos.lng ?? null, in_acc: pos.acc != null ? Math.round(pos.acc * 10) / 10 : null,
        user_id: me.id, work_date: today(), shift_id: shift.id, shift_name: shift.name,
        shift_start: shift.start_time, shift_end: shift.end_time, check_in: now.toISOString(), late_minutes: late,
      }));
      state.chkShift = shift.id;
      toast(`Absen masuk tercatat (${shift.name})${late ? `, terlambat ${late} menit` : ""}`);
      go("absensi");
    })
  );

  $("#btn-out").addEventListener("click", () =>
    safe(async () => {
      const now = new Date();
      let early = 0;
      if (todayRow.shift_end) early = Math.max(0, wrapDiff(toMin(todayRow.shift_end) - (now.getHours() * 60 + now.getMinutes())));
      const pos = await checkStoreRadius(geoSet);
      unwrap(await sb.from("attendance").update({ check_out: now.toISOString(), early_leave_minutes: early,
        out_lat: pos.lat ?? null, out_lng: pos.lng ?? null, out_acc: pos.acc != null ? Math.round(pos.acc * 10) / 10 : null }).eq("id", todayRow.id));
      toast("Absen pulang tercatat");
      go("absensi");
    })
  );

  $$("[data-delatt]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Hapus data absensi ini?")) return;
    safe(async () => { unwrap(await sb.from("attendance").delete().eq("id", b.dataset.delatt)); go("absensi"); });
  }));

  const sf = $("#shift-form");
  if (sf) {
    sf.addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(sf);
        unwrap(await sb.from("shifts").insert({ name: f.get("name").trim(), start_time: f.get("start_time"), end_time: f.get("end_time") }));
        toast("Shift ditambahkan");
        go("absensi");
      });
    });
    $$("[data-toggleshift]").forEach((b) => b.addEventListener("click", () => safe(async () => {
      const s = shifts.find((x) => x.id === b.dataset.toggleshift);
      unwrap(await sb.from("shifts").update({ active: !s.active }).eq("id", s.id));
      go("absensi");
    })));
    $$("[data-delshift]").forEach((b) => b.addEventListener("click", () => {
      if (!confirm("Hapus shift ini beserta tugas checklist-nya? Riwayat absensi tetap tersimpan.")) return;
      safe(async () => { unwrap(await sb.from("shifts").delete().eq("id", b.dataset.delshift)); go("absensi"); });
    }));
  }
};

/* =====================================================================
   KARYAWAN (khusus Owner) - akun dibuat oleh Owner, login pakai username
   ===================================================================== */
PAGES.karyawan = async function () {
  const people = unwrap(await sb.from("profiles").select("*").order("created_at"));

  const list = tbl(
    [{ h: "Nama" }, { h: "Username" }, { h: "Peran" }, { h: "Aktif" }, { h: "" }],
    people.map((p) => {
      const self = p.id === me.id;
      return [
        `${esc(p.full_name)}${self ? ' <span class="badge">Anda</span>' : ""}`,
        esc(p.username),
        `<select data-role="${p.id}" ${self ? "disabled" : ""} style="margin:0;min-width:96px"><option value="staff" ${p.role === "staff" ? "selected" : ""}>Karyawan</option><option value="supervisor" ${p.role === "supervisor" ? "selected" : ""}>Supervisor</option><option value="owner" ${p.role === "owner" ? "selected" : ""}>Owner</option></select>`,
        `<input type="checkbox" data-active="${p.id}" ${p.active ? "checked" : ""} ${self ? "disabled" : ""}>`,
        `<div class="row"><button class="btn small" data-rename="${p.id}">Ubah nama</button><button class="btn small" data-reset="${p.id}">Reset PIN</button>${self ? "" : `<button class="btn small danger" data-deluser="${p.id}">Hapus</button>`}</div>`,
      ];
    })
  );

  const form = `<form id="user-form">
    <div class="fgrid">
      <label>Nama lengkap <input name="full_name" required placeholder="Isi nama lengkap"></label>
      <label>Username <input name="username" required pattern="[a-z0-9._\\-]{3,30}" autocapitalize="none" autocomplete="off" placeholder="Isi username" title="3-30 karakter: huruf kecil, angka, titik, strip"></label>
      <label>PIN awal (6 angka) <input name="password" type="text" required inputmode="numeric" maxlength="6" pattern="\\d{6}" autocomplete="off" placeholder="Isi PIN 6 angka" title="PIN harus 6 angka"></label>
      <label>Peran <select name="role"><option value="staff">Karyawan</option><option value="supervisor">Supervisor</option><option value="owner">Owner</option></select>
        <span class="muted small">Karyawan: kasir, stok, absen, checklist, barang datang (perubahan butuh persetujuan). Supervisor: operasional toko, setujui pengajuan, ubah stok, jadwal, opname, tanpa keuangan dan gaji. Owner: akses penuh.</span></label>
    </div>
    <button class="btn dark" type="submit">+ Buat akun</button>
    <p class="muted small">Karyawan login memakai username dan PIN 6 angka ini, tanpa email. Berikan keduanya ke karyawan; mereka bisa mengganti PIN sendiri lewat ikon kunci di pojok kanan atas. Hindari PIN mudah ditebak seperti 123456 atau 000000.</p>
  </form>`;

  $("#main").innerHTML = `${card("Buat akun karyawan", "Hanya Owner yang bisa membuat akun", form)}${card(`Daftar pengguna (${people.length})`, "", list)}`;

  $("#user-form").addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      const f = new FormData(e.target);
      const username = f.get("username").trim().toLowerCase();
      if (!isPin(f.get("password"))) throw new Error(PIN_RULE);
      unwrap(await sb.rpc("admin_create_user", {
        p_email: emailFor(username), p_password: f.get("password"), p_full_name: f.get("full_name").trim(), p_role: f.get("role"),
      }));
      toast(`Akun "${username}" dibuat`);
      go("karyawan");
    });
  });

  $$("[data-role]").forEach((sel) => sel.addEventListener("change", () => safe(async () => {
    unwrap(await sb.from("profiles").update({ role: sel.value }).eq("id", sel.dataset.role));
    toast("Peran diperbarui");
  })));
  $$("[data-active]").forEach((chk) => chk.addEventListener("change", () => safe(async () => {
    unwrap(await sb.from("profiles").update({ active: chk.checked }).eq("id", chk.dataset.active));
    toast(chk.checked ? "Akun diaktifkan" : "Akun dinonaktifkan");
  })));

  $$("[data-rename]").forEach((b) => b.addEventListener("click", () => {
    const p = people.find((x) => x.id === b.dataset.rename);
    openModal("Ubah nama", `<label>Nama lengkap <input name="full_name" required value="${esc(p.full_name)}"></label>`, async (f) => {
      unwrap(await sb.from("profiles").update({ full_name: f.get("full_name").trim() }).eq("id", p.id));
      toast("Nama diperbarui");
      go("karyawan");
    });
  }));
  $$("[data-deluser]").forEach((b) => b.addEventListener("click", () => {
    const p = people.find((x) => x.id === b.dataset.deluser);
    if (!confirm(`Hapus akun "${p.username}" (${p.full_name}) secara permanen?\n\nAkun tidak bisa login lagi dan riwayat absensinya ikut terhapus. Penjualan dan transaksi yang pernah dibuat tetap ada. Jika hanya ingin menutup akses sementara, cukup hilangkan centang Aktif.`)) return;
    safe(async () => {
      unwrap(await sb.rpc("admin_delete_user", { p_user: p.id }));
      toast(`Akun "${p.username}" dihapus`);
      go("karyawan");
    });
  }));
  $$("[data-reset]").forEach((b) => b.addEventListener("click", () => {
    const p = people.find((x) => x.id === b.dataset.reset);
    openModal(`Reset PIN: ${p.username}`, `<label>PIN baru (6 angka) <input name="password" type="text" required inputmode="numeric" maxlength="6" pattern="\\d{6}" autocomplete="off" title="PIN harus 6 angka" placeholder="Isi PIN 6 angka"></label>`, async (f) => {
      if (!isPin(f.get("password"))) throw new Error(PIN_RULE);
      unwrap(await sb.rpc("admin_set_password", { p_user: p.id, p_password: f.get("password") }));
      toast("PIN diganti");
    }, "Ganti PIN");
  }));
};
