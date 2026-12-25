/* =====================================================================
   CASHFLOW (Owner): ringkasan setahun, per kategori, dan buku per rekening
   Mengikuti file ORSYLE 2027 CASHFLOW (Cash / Bank Kecil / Bank Besar),
   tetapi terisi otomatis dari Kasir, Kas & Bank, Barang Datang, dan Aset.
   ===================================================================== */
const MON = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MON_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

PAGES.cashflow = async function () {
  const data = await loadBooks();
  const year = Number(state.cfYear || today().slice(0, 4));
  const tab = state.cfTab || "sum";
  const cy = Calc.cashflowYear(data, year);
  const accs = data.accounts.filter((a) => a.active || cy.months.some((m) => m.balances[a.id]));
  const yearBar = `<div class="card no-print"><div class="card-b"><div class="row end">
      <button class="btn" id="cf-prev">‹</button><label style="margin:0">Tahun <input type="number" id="cf-year" value="${year}" min="2000" max="2100" style="width:100px"></label><button class="btn" id="cf-next">›</button>
      <span style="flex:1"></span><span class="muted small">Transfer antar rekening (Pemindahbukuan) tidak dihitung sebagai masuk / keluar.</span>
    </div></div></div>`;
  let body = "";

  if (tab === "sum") {
    const labels = MON;
    const last = cy.months.filter((m) => m.in || m.out).pop() || cy.months[0];
    const stats = `<div class="grid g4 mb">
      ${stat("Total masuk " + year, rp(cy.totalIn), "Tanpa transfer antar rekening", "trend", "green")}
      ${stat("Total keluar " + year, rp(cy.totalOut), "Termasuk bayar brand & beli aset", "cash", "red")}
      ${stat("Arus bersih " + year, rp(cy.totalIn - cy.totalOut), cy.totalIn - cy.totalOut >= 0 ? "Uang bertambah" : "Uang berkurang", "chart", "blue")}
      ${stat("Saldo akhir " + MON_LONG[+last.month.slice(5) - 1], rp(last.closing), `${accs.length} rekening`, "wallet", "violet")}
    </div>`;
    const heads = [{ h: "Bulan" }, ...accs.map((a) => ({ h: a.name, cls: "right" })), { h: "Total Saldo", cls: "right" }, { h: "Total Masuk", cls: "right" }, { h: "Total Keluar", cls: "right" }, { h: "Arus Bersih", cls: "right" }];
    const rows = cy.months.map((m, i) => [`<a href="#" data-bookm="${m.month}">${MON_LONG[i]}</a>`, ...accs.map((a) => ({ h: rp(m.balances[a.id]), c: "right" })),
      { h: `<b>${rp(m.closing)}</b>`, c: "right" }, { h: m.in ? rp(m.in) : "-", c: "right pos-t" }, { h: m.out ? rp(m.out) : "-", c: "right neg-t" },
      { h: m.in || m.out ? `<b class="${m.net >= 0 ? "pos-t" : "neg-t"}">${m.net < 0 ? "-" : ""}${rp(Math.abs(m.net))}</b>` : "-", c: "right" }]);
    rows.push([`<b>TOTAL ${year}</b>`, ...accs.map((a) => ({ h: `<b>${rp(last.balances[a.id])}</b>`, c: "right" })), { h: `<b>${rp(last.closing)}</b>`, c: "right" },
      { h: `<b>${rp(cy.totalIn)}</b>`, c: "right" }, { h: `<b>${rp(cy.totalOut)}</b>`, c: "right" }, { h: `<b>${rp(cy.totalIn - cy.totalOut)}</b>`, c: "right" }]);
    const cm = Calc.poCommitment(data, today());
    const commit = cm.total ? `<div class="note mb"><b>PO dan tagihan brand belum dibayar: ${rp(cm.total)}</b> (${cm.rows.length} dokumen${cm.poOnly ? `, termasuk PO belum datang ${rp(cm.poOnly)}` : ""}). Nilai ini akan tercatat sebagai pengeluaran <b>Pembelian Barang Dagang</b> di cashflow saat dibayar, dan sudah masuk sebagai pembelian dan hutang di Laporan Keuangan.</div>` : "";
    body = `${stats}${commit}
      ${card("Perbandingan per bulan", "Uang masuk vs keluar, dan arus bersih", groupChart(labels, [
        { name: "Masuk", values: cy.months.map((m) => m.in), color: "#161616" },
        { name: "Keluar", values: cy.months.map((m) => m.out), color: "#9a9a9a" },
        { name: "Arus bersih", values: cy.months.map((m) => m.net), color: "#5a5a5a" },
      ]))}
      <div class="mt"></div>
      ${card("Ringkasan per bulan", "Saldo akhir tiap rekening. Ketuk nama bulan untuk membuka bukunya", tbl(heads, rows))}`;
  } else if (tab === "cat") {
    const heads = [{ h: "Kategori", cls: "wrap" }, ...MON.map((m) => ({ h: m, cls: "right" })), { h: "Total", cls: "right" }];
    const f = (v) => (v ? `<span class="${v >= 0 ? "pos-t" : "neg-t"}">${v < 0 ? "-" : ""}${nf(Math.abs(v))}</span>` : '<span class="muted">-</span>');
    const rows = cy.cats.map((c) => [esc(c.name), ...c.months.map((v) => ({ h: f(v), c: "right" })), { h: `<b>${f(c.total)}</b>`, c: "right" }]);
    const tot = MON.map((_, i) => cy.cats.reduce((a, c) => a + c.months[i], 0));
    rows.push([`<b>NET</b>`, ...tot.map((v) => ({ h: `<b>${f(v)}</b>`, c: "right" })), { h: `<b>${f(tot.reduce((a, b) => a + b, 0))}</b>`, c: "right" }]);
    body = card("Net per kategori per bulan " + year, "Hijau = uang masuk lebih besar, merah = uang keluar lebih besar. Jumlah dalam Rupiah.", `<div class="table-wrap wide"><table class="rtable matrix"><thead><tr>${heads.map((h) => `<th class="${h.cls || ""}">${esc(h.h)}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((c, i) => `<td data-label="${esc(heads[i].h)}" class="${(heads[i].cls || "")}${c && c.c ? " " + c.c : ""}">${c && typeof c === "object" ? c.h : c}</td>`).join("")}</tr>`).join("") : '<tr><td colspan="14" class="muted">Belum ada transaksi.</td></tr>'}</tbody></table></div>`);
  } else {
    const accId = state.cfAcc && data.accounts.some((a) => a.id === state.cfAcc) ? state.cfAcc : data.accounts[0]?.id;
    const month = state.cfMonth && state.cfMonth.startsWith(String(year)) ? state.cfMonth : (today().startsWith(String(year)) ? today().slice(0, 7) : year + "-01");
    const from = month + "-01", to = monthEnd(from);
    const lg = accId ? Calc.ledger(data, accId, from, to) : null;
    const acc = data.accounts.find((a) => a.id === accId);
    const rows = lg ? lg.rows.map((e) => [fmtDate(e.date), esc(e.cat || ""), esc(e.note || (e.kind === "trx" ? "" : e.label)), { h: e.in ? rp(e.in) : "-", c: "right" }, { h: e.out ? rp(e.out) : "-", c: "right" }, { h: rp(e.balance), c: "right" },
      e.kind === "trx" && e.src === "manual" ? `<button class="btn small danger" data-deltx="${e.id}">Hapus</button>` : (e.src === "pos" ? '<span class="badge line">POS</span>' : "")]) : [];
    const coaOpts = (dir) => {
      const g = {};
      data.coa.filter((c) => c.input_dir && c.active && c.code !== "2-1100" && (c.input_dir === dir || c.input_dir === "both")).forEach((c) => (g[c.grp] = g[c.grp] || []).push(c));
      return Object.entries(g).sort((a, b) => (a[1][0].code >= "4" ? 0 : 1) - (b[1][0].code >= "4" ? 0 : 1)).map(([k, cs]) => `<optgroup label="${esc(k)}">${cs.map((c) => `<option value="${c.code}">${esc(coaLabel(c))}</option>`).join("")}</optgroup>`).join("");
    };
    body = `
      <div class="row mb no-print">${seg(data.accounts.filter((a) => a.active).map((a) => [a.id, a.name]), accId, "data-acc")}
        <label style="margin:0">Bulan <select id="cf-month">${MON_LONG.map((n, i) => { const v = year + "-" + String(i + 1).padStart(2, "0"); return `<option value="${v}" ${v === month ? "selected" : ""}>${n} ${year}</option>`; }).join("")}</select></label></div>
      <div class="grid g4 mb">
        ${stat("Uang awal bulan", rp(lg ? lg.opening : 0), esc(acc ? accLabel(acc) : ""), "wallet", "violet")}
        ${stat("Masuk", rp(lg ? lg.totalIn : 0), "Termasuk transfer masuk", "trend", "green")}
        ${stat("Keluar", rp(lg ? lg.totalOut : 0), "Termasuk transfer keluar", "cash", "red")}
        ${stat("Uang akhir bulan", rp(lg ? lg.closing : 0), "Saldo rekening", "bank", "blue")}
      </div>
      ${card("Catat cepat", "Tambah satu baris ke " + esc(acc ? acc.name : "rekening") + ". Untuk lampiran bukti, pakai menu Kas & Bank",
        `<form id="cf-form"><div class="fgrid">
          <label>Tanggal <input type="date" name="trx_date" value="${today().startsWith(month) ? today() : from}" required></label>
          <label>Arah <select name="direction" id="cf-dir"><option value="out">Keluar</option><option value="in">Masuk</option></select></label>
          <label>Kategori <select name="coa_code" id="cf-coa" required>${coaOpts("out")}</select></label>
          <label>Jumlah (Rp) <input type="number" inputmode="decimal" name="amount" min="1" step="any" required></label>
          <label class="full">Keterangan <input name="description" placeholder="Isi keterangan (opsional)"></label>
          <label class="full">Bukti transaksi (foto / PDF, opsional) <input type="file" name="file" accept="image/*,application/pdf"></label>
        </div><button class="btn dark" type="submit">Simpan</button></form>`)}
      <div class="mt"></div>
      ${card("Buku " + esc(acc ? acc.name : "") + " · " + MON_LONG[+month.slice(5) - 1] + " " + year, "Saldo berjalan",
        tbl([{ h: "Tanggal" }, { h: "Kategori", cls: "wrap" }, { h: "Keterangan", cls: "wrap" }, { h: "Masuk", cls: "right" }, { h: "Keluar", cls: "right" }, { h: "Saldo", cls: "right" }, { h: "" }], rows, { empty: "Belum ada transaksi di bulan ini." }))}`;
    state._cf = { coaOpts, accId };
  }

  $("#main").innerHTML = `${yearBar}${tabsHtml([["sum", "Ringkasan"], ["cat", "Per Kategori"], ["book", "Buku Rekening"]], tab)}${body}`;
  bindTabs("cfTab", () => go("cashflow"));
  const setYear = (y) => { state.cfYear = y; go("cashflow"); };
  $("#cf-year").addEventListener("change", (e) => e.target.value && setYear(Number(e.target.value)));
  $("#cf-prev").addEventListener("click", () => setYear(year - 1));
  $("#cf-next").addEventListener("click", () => setYear(year + 1));
  $$("[data-bookm]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); state.cfMonth = a.dataset.bookm; state.cfTab = "book"; go("cashflow"); }));
  if (tab === "book") {
    bindSeg("cfAcc", () => go("cashflow"), "data-acc");
    $("#cf-month").addEventListener("change", (e) => { state.cfMonth = e.target.value; go("cashflow"); });
    const dir = $("#cf-dir");
    dir.addEventListener("change", () => { $("#cf-coa").innerHTML = state._cf.coaOpts(dir.value); });
    $("#cf-form").addEventListener("submit", (e) => {
      e.preventDefault();
      safe(async () => {
        const f = new FormData(e.target);
        if (!f.get("coa_code")) throw new Error("Pilih kategori");
        const row = unwrap(await sb.from("transactions").insert({
          trx_date: f.get("trx_date"), coa_code: f.get("coa_code"), account_id: state._cf.accId,
          direction: f.get("direction"), amount: Number(f.get("amount")), description: f.get("description").trim() || null,
        }).select("id").single());
        const file = f.get("file");
        if (file && file.size) {
          try { await uploadDocument({ type: "bukti_transaksi", date: f.get("trx_date"), trxId: row.id, note: null, file, label: `Bukti ${f.get("direction") === "in" ? "uang masuk" : "uang keluar"} ${f.get("description") || ""} ${f.get("trx_date")}` }); }
          catch (err) { toast("Transaksi tersimpan, tetapi bukti gagal diunggah: " + err.message, true); go("cashflow"); return; }
        }
        toast("Tersimpan");
        go("cashflow");
      });
    });
    $$("[data-deltx]").forEach((b) => b.addEventListener("click", () => {
      if (!confirm("Hapus baris ini beserta bukti yang dilampirkan?")) return;
      safe(async () => {
        const docs = unwrap(await sb.from("documents").select("*").eq("trx_id", b.dataset.deltx));
        for (const d of docs) await deleteDocument(d);
        unwrap(await sb.from("transactions").delete().eq("id", b.dataset.deltx));
        go("cashflow");
      });
    }));
  }
};
