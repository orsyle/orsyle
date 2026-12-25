/* =====================================================================
   MESIN HITUNG LAPORAN KEUANGAN ORSYLE (berbasis COA)
   Murni perhitungan (tanpa tampilan & tanpa database), sehingga bisa dites.

   Bentuk data (semua tanggal "YYYY-MM-DD"):
     settings     {book_start_date, opening_inventory, opening_payable, opening_loan}
     accounts     [{id, name, kind: cash|bank, opening_balance}]   rekening kas & bank
     coa          [{code, name, type, grp, input_dir, cf, ...}]
     transactions [{trx_date, account_id, coa_code, direction: in|out, amount, description}]
     transfers    [{trx_date, from_account, to_account, amount, note}]
     assets       [{name, coa_code, account_id, purchase_date, cost, salvage_value, life_months}]
     snapshots    [{period_end, value}]                             persediaan akhir bulan
     receipts     [{id, receipt_date, brand, invoice_no, invoice_amount, actual_amount}]
     payments     [{receipt_id, pay_date, amount, account_id}]

   Aturan pembukuan:
   - Pembukuan mulai di settings.book_start_date dengan saldo awal tiap
     rekening, persediaan awal, utang usaha awal dan pinjaman awal.
   - Pendapatan & beban dicatat saat uang diterima/dibayar (kas/bank).
   - Pembelian barang = nilai AKTUAL kedatangan barang (diakui saat datang).
     Pembayarannya mengurangi Utang Usaha.
   - HPP = persediaan awal + pembelian + biaya angkut - persediaan akhir.
   - Penyusutan garis lurus per bulan, diakui di akhir bulan, mulai bulan beli.
   - Pembelian aset pada/setelah tanggal mulai dianggap dibayar dari rekening
     yang dipilih (arus kas investasi).
   ===================================================================== */
const Calc = (() => {
  const num = (v) => Number(v || 0);
  const sum = (arr) => arr.reduce((s, x) => s + x, 0);
  const toDate = (s) => new Date(s + "T00:00:00Z");
  const fmt = (d) => d.toISOString().slice(0, 10);
  const addDays = (s, n) => {
    const d = toDate(s);
    d.setUTCDate(d.getUTCDate() + n);
    return fmt(d);
  };
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
  const monthIdx = (s) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
  const isLastDay = (s) => addDays(s, 1).slice(0, 7) !== s.slice(0, 7);
  const lastRecognizedIdx = (s) => (isLastDay(s) ? monthIdx(s) : monthIdx(s) - 1);
  const inRange = (d, a, b) => d >= a && d <= b;
  const maxDate = (a, b) => (a > b ? a : b);

  // awal bulan, k bulan dari bulan s (k boleh negatif)
  function shiftMonthStart(s, k) {
    const idx = monthIdx(s) + k;
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
  }
  const monthEndOf = (s) => addDays(shiftMonthStart(s, 1), -1);

  // Periode pembanding: bulan penuh -> bulan-bulan sebelumnya; selain itu -> rentang hari sama panjang
  function prevPeriod(from, to) {
    if (from.endsWith("-01") && isLastDay(to)) {
      const n = monthIdx(to) - monthIdx(from) + 1;
      return [shiftMonthStart(from, -n), addDays(from, -1)];
    }
    const len = daysBetween(from, to) + 1;
    const to2 = addDays(from, -1);
    return [addDays(to2, -(len - 1)), to2];
  }

  const actualAmount = (r) =>
    r.actual_amount === null || r.actual_amount === undefined || r.actual_amount === ""
      ? num(r.invoice_amount)
      : num(r.actual_amount);

  const startOf = (data) => data.settings.book_start_date;
  const coaMap = (data) => new Map((data.coa || []).map((c) => [c.code, c]));
  const byCode = (a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

  /* ---------- Aset tetap & penyusutan ---------- */
  const monthlyDep = (a) => (num(a.cost) - num(a.salvage_value)) / a.life_months;
  function accumUpTo(a, date) {
    const months = Math.min(a.life_months, Math.max(0, lastRecognizedIdx(date) - monthIdx(a.purchase_date) + 1));
    return months * monthlyDep(a);
  }
  const depInPeriod = (a, from, to) => accumUpTo(a, to) - accumUpTo(a, addDays(from, -1));

  /* ---------- Persediaan ---------- */
  /* Pembelian barang dagang diakui sejak tanggal PO (atau tanggal datang bila tidak ada tanggal PO), baik barang belum datang maupun sudah.
     Barang yang sudah dipesan tetapi belum datang dihitung sebagai "barang PO dalam perjalanan" (bagian persediaan), jadi HPP tidak terganggu. */
  const purchDate = (r) => r.po_date || r.receipt_date;
  const purchasesIn = (data, from, to) => sum((data.receipts || []).filter((r) => inRange(purchDate(r), from, to)).map(actualAmount));
  function transitAt(data, date) {
    const st = startOf(data);
    return sum((data.receipts || [])
      .filter((r) => purchDate(r) >= st && purchDate(r) <= date && (r.stage === "po" || r.receipt_date > date))
      .map(actualAmount));
  }
  // sisa bayar semua PO dan tagihan brand sampai tanggal tertentu (belum keluar dari kas)
  function poCommitment(data, asOf) {
    const st = startOf(data);
    const list = (data.receipts || []).filter((r) => purchDate(r) >= st && purchDate(r) <= asOf);
    const paidBy = (r) => sum((data.payments || []).filter((p) => p.receipt_id === r.id && p.pay_date <= asOf).map((p) => num(p.amount)));
    const rows = list.map((r) => ({ r, due: actualAmount(r), paid: paidBy(r) })).map((x) => ({ ...x, rest: x.due - x.paid })).filter((x) => x.rest > 0.5);
    return { total: sum(rows.map((x) => x.rest)), rows, poOnly: sum(rows.filter((x) => x.r.stage === "po").map((x) => x.rest)) };
  }

  function invAt(data, date) {
    const st = startOf(data);
    let best = null;
    (data.snapshots || []).forEach((s) => {
      if (s.period_end >= st && s.period_end <= date && (!best || s.period_end > best.period_end)) best = s;
    });
    return best ? num(best.value) : num(data.settings.opening_inventory);
  }

  /* ---------- Total per akun COA (arus kas masuk - keluar) ---------- */
  function rawByCoa(data, fromRaw, to) {
    const from = maxDate(fromRaw, startOf(data));
    const m = new Map();
    (data.transactions || []).forEach((t) => {
      if (!inRange(t.trx_date, from, to)) return;
      const e = m.get(t.coa_code) || { in: 0, out: 0 };
      if (t.direction === "in") e.in += num(t.amount);
      else e.out += num(t.amount);
      m.set(t.coa_code, e);
    });
    return m;
  }
  const rawVal = (m, code) => {
    const e = m.get(code);
    return e ? e.in - e.out : 0;
  };

  /* ---------- Rekening kas & bank ---------- */
  function entriesFor(data, accId) {
    const st = startOf(data);
    const cmap = coaMap(data);
    const accName = (id) => ((data.accounts || []).find((a) => a.id === id) || {}).name || "?";
    const first = (data.accounts || [])[0] && data.accounts[0].id;
    const out = [];
    (data.transactions || []).forEach((t) => {
      if (t.account_id !== accId || t.trx_date < st) return;
      const c = cmap.get(t.coa_code);
      out.push({
        id: t.id, date: t.trx_date, kind: "trx", cat: c ? c.name : t.coa_code, note: t.description || "", src: t.source || "manual",
        label: (c ? c.name : t.coa_code) + (t.description ? " — " + t.description : ""),
        in: t.direction === "in" ? num(t.amount) : 0,
        out: t.direction === "out" ? num(t.amount) : 0,
      });
    });
    (data.transfers || []).forEach((t) => {
      if (t.trx_date < st) return;
      if (t.from_account === accId)
        out.push({ date: t.trx_date, kind: "transfer", cat: "Pemindahbukuan", note: (t.note || ""), label: "Transfer ke " + accName(t.to_account) + (t.note ? " — " + t.note : ""), in: 0, out: num(t.amount) });
      if (t.to_account === accId)
        out.push({ date: t.trx_date, kind: "transfer", cat: "Pemindahbukuan", note: (t.note || ""), label: "Transfer dari " + accName(t.from_account) + (t.note ? " — " + t.note : ""), in: num(t.amount), out: 0 });
    });
    (data.payments || []).forEach((p) => {
      if (p.account_id !== accId || p.pay_date < st) return;
      const r = (data.receipts || []).find((x) => x.id === p.receipt_id) || {};
      out.push({ date: p.pay_date, kind: "payment", cat: "Pembelian Barang Dagang", note: ((r.brand || "") + (r.invoice_no ? " · " + r.invoice_no : "")), label: "Bayar brand " + (r.brand || "") + (r.invoice_no ? " · " + r.invoice_no : ""), in: 0, out: num(p.amount) });
    });
    (data.assets || []).forEach((a) => {
      if (a.purchase_date < st) return;
      if ((a.account_id || first) !== accId) return;
      out.push({ date: a.purchase_date, kind: "asset", cat: "Pembelian Aset", note: a.name, label: "Beli aset: " + a.name, in: 0, out: num(a.cost) });
    });
    out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
    return out;
  }

  function accountBalance(data, acc, asOf) {
    let bal = num(acc.opening_balance);
    entriesFor(data, acc.id).forEach((e) => {
      if (e.date <= asOf) bal += e.in - e.out;
    });
    return bal;
  }
  const cashTotal = (data, asOf) => sum((data.accounts || []).map((a) => accountBalance(data, a, asOf)));
  const balancesAt = (data, asOf) =>
    (data.accounts || []).map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: accountBalance(data, a, asOf) }));

  // Buku kas/bank satu rekening, dengan saldo berjalan
  function ledger(data, accId, fromRaw, to) {
    const acc = (data.accounts || []).find((a) => a.id === accId);
    const from = fromRaw;
    const opening = accountBalance(data, acc, addDays(from, -1));
    let bal = opening, totalIn = 0, totalOut = 0;
    const rows = entriesFor(data, accId)
      .filter((e) => inRange(e.date, from, to))
      .map((e) => {
        bal += e.in - e.out;
        totalIn += e.in;
        totalOut += e.out;
        return { ...e, balance: bal };
      });
    return { account: acc, opening, rows, totalIn, totalOut, closing: bal };
  }

  /* ---------- Utang ---------- */
  function apAsOf(data, asOf) {
    const st = startOf(data);
    const raw = rawByCoa(data, st, asOf);
    const purchases = purchasesIn(data, st, asOf);
    const paid = sum((data.payments || []).filter((p) => inRange(p.pay_date, st, asOf)).map((p) => num(p.amount)));
    return num(data.settings.opening_payable) + purchases + rawVal(raw, "2-1100") - paid;
  }
  function loanAsOf(data, asOf) {
    const raw = rawByCoa(data, startOf(data), asOf);
    return num(data.settings.opening_loan) + rawVal(raw, "2-2100");
  }

  /* ---------- LABA RUGI ---------- */
  function profitLoss(data, fromRaw, toRaw) {
    const st = startOf(data);
    const from = maxDate(fromRaw, st);
    const to = toRaw < from ? addDays(from, -1) : toRaw;
    const raw = rawByCoa(data, from, to);
    const coa = [...(data.coa || [])].sort(byCode);

    const linesOf = (types, sign) =>
      coa
        .filter((c) => types.includes(c.type) && raw.has(c.code))
        .map((c) => ({ code: c.code, name: c.name, grp: c.grp, value: sign * rawVal(raw, c.code) }))
        .filter((l) => l.value !== 0);

    const revenueLines = linesOf(["revenue"], 1);
    const revenue = sum(revenueLines.map((l) => l.value));

    const invBegin = invAt(data, addDays(from, -1)) + transitAt(data, addDays(from, -1));
    const transitEnd = transitAt(data, to);
    const invEnd = invAt(data, to) + transitEnd;
    const invEndFilled = (data.snapshots || []).some((s) => inRange(s.period_end, from, to));
    const purchases = purchasesIn(data, from, to);
    const freightLines = linesOf(["cogs"], -1);
    const freight = sum(freightLines.map((l) => l.value));
    const cogs = invBegin + purchases + freight - invEnd;
    const grossProfit = revenue - cogs;

    const expLines = linesOf(["expense"], -1);
    const opexGroups = [];
    expLines.forEach((l) => {
      let g = opexGroups.find((x) => x.name === l.grp);
      if (!g) opexGroups.push((g = { name: l.grp, lines: [], total: 0 }));
      g.lines.push(l);
      g.total += l.value;
    });
    const depreciation = sum((data.assets || []).filter((a) => a.purchase_date <= to).map((a) => depInPeriod(a, from, to)));
    if (depreciation !== 0)
      opexGroups.push({ name: "Penyusutan", lines: [{ code: "6-9100", name: "Beban Penyusutan Aset Tetap", value: depreciation }], total: depreciation });
    const opex = sum(opexGroups.map((g) => g.total));
    const operatingProfit = grossProfit - opex;

    const otherIncomeLines = linesOf(["other_income"], 1);
    const otherExpenseLines = linesOf(["other_expense"], -1);
    const otherIncome = sum(otherIncomeLines.map((l) => l.value));
    const otherExpense = sum(otherExpenseLines.map((l) => l.value));
    const net = operatingProfit + otherIncome - otherExpense;

    return {
      from, to, revenueLines, revenue, invBegin, transitEnd, purchases, freightLines, freight, invEnd, invEndFilled,
      cogs, grossProfit, opexGroups, opex, depreciation, operatingProfit,
      otherIncomeLines, otherIncome, otherExpenseLines, otherExpense, net,
    };
  }

  /* ---------- ARUS KAS (metode langsung) ---------- */
  function cashFlow(data, fromRaw, toRaw) {
    const st = startOf(data);
    const from = maxDate(fromRaw, st);
    const to = toRaw < from ? addDays(from, -1) : toRaw;
    const cmap = coaMap(data);
    const raw = rawByCoa(data, from, to);

    const rec = [], pay = [], fin = [];
    [...raw.entries()].forEach(([code, e]) => {
      const c = cmap.get(code) || { code, name: code, type: "expense" };
      const line = { code, name: c.name, value: e.in - e.out };
      const section = c.cf || (["liability", "equity"].includes(c.type) ? "financing" : "operating");
      if (section === "financing") fin.push(line);
      else if (["revenue", "other_income"].includes(c.type)) rec.push(line);
      else pay.push(line);
    });
    rec.sort(byCode); pay.sort(byCode); fin.sort(byCode);

    const supplierPaid = sum((data.payments || []).filter((p) => inRange(p.pay_date, from, to)).map((p) => num(p.amount)));
    if (supplierPaid !== 0) pay.unshift({ code: "", name: "Pembelian barang dagang (bayar ke brand)", value: -supplierPaid });

    const investing = (data.assets || [])
      .filter((a) => inRange(a.purchase_date, from, to))
      .map((a) => ({ code: a.coa_code, name: "Pembelian " + a.name, value: -num(a.cost) }));

    const receiptsTotal = sum(rec.map((l) => l.value));
    const paymentsTotal = sum(pay.map((l) => l.value));
    const operating = receiptsTotal + paymentsTotal;
    const investingTotal = sum(investing.map((l) => l.value));
    const financing = sum(fin.map((l) => l.value));
    const net = operating + investingTotal + financing;

    const begin = cashTotal(data, addDays(from, -1));
    const end = cashTotal(data, to);

    const accounts = (data.accounts || []).map((a) => {
      const es = entriesFor(data, a.id).filter((e) => inRange(e.date, from, to));
      const inflow = sum(es.filter((e) => e.kind !== "transfer").map((e) => e.in));
      const outflow = sum(es.filter((e) => e.kind !== "transfer").map((e) => e.out));
      const transfer = sum(es.filter((e) => e.kind === "transfer").map((e) => e.in - e.out));
      return {
        id: a.id, name: a.name, kind: a.kind,
        begin: accountBalance(data, a, addDays(from, -1)), inflow, outflow, transfer,
        end: accountBalance(data, a, to),
      };
    });

    return {
      from, to, rec, receiptsTotal, pay, paymentsTotal, operating,
      investing, investingTotal, fin, financing, net, begin, end, accounts,
      matches: Math.abs(begin + net - end) < 1,
    };
  }

  /* ---------- NERACA ---------- */
  function openingEquity(data) {
    const st = startOf(data);
    const cash = sum((data.accounts || []).map((a) => num(a.opening_balance)));
    const oldNbv = sum(
      (data.assets || []).filter((a) => a.purchase_date < st).map((a) => num(a.cost) - accumUpTo(a, addDays(st, -1)))
    );
    return cash + num(data.settings.opening_inventory) + oldNbv - num(data.settings.opening_payable) - num(data.settings.opening_loan);
  }

  function balanceSheet(data, asOfRaw) {
    const st = startOf(data);
    const asOf = maxDate(asOfRaw, addDays(st, -1));
    const cmap = coaMap(data);

    const cashLines = balancesAt(data, asOf);
    const kasTotal = sum(cashLines.filter((l) => l.kind === "cash").map((l) => l.balance));
    const bankTotal = sum(cashLines.filter((l) => l.kind === "bank").map((l) => l.balance));
    const inventory = invAt(data, asOf);
    const inTransit = transitAt(data, asOf);
    const currentAssets = kasTotal + bankTotal + inventory + inTransit;

    const owned = (data.assets || []).filter((a) => a.purchase_date <= asOf);
    const fixedMap = new Map();
    owned.forEach((a) => fixedMap.set(a.coa_code, (fixedMap.get(a.coa_code) || 0) + num(a.cost)));
    const fixedLines = [...fixedMap.entries()]
      .map(([code, value]) => ({ code, name: (cmap.get(code) || { name: code }).name, value }))
      .sort(byCode);
    const fixedCost = sum(fixedLines.map((l) => l.value));
    const accum = sum(owned.map((a) => accumUpTo(a, asOf)));
    const fixedNet = fixedCost - accum;
    const totalAssets = currentAssets + fixedNet;

    const ap = apAsOf(data, asOf);
    const loan = loanAsOf(data, asOf);
    const totalLiab = ap + loan;

    const raw = rawByCoa(data, st, asOf);
    const modalAwal = openingEquity(data);
    const modalTambahan = rawVal(raw, "3-1100");
    const prive = rawVal(raw, "3-1200"); // negatif
    const yearStart = asOf.slice(0, 4) + "-01-01";
    const curFrom = maxDate(yearStart, st);
    const current = asOf >= curFrom ? profitLoss(data, curFrom, asOf).net : 0;
    const retained = yearStart > st ? profitLoss(data, st, addDays(yearStart, -1)).net : 0;
    const totalEquity = modalAwal + modalTambahan + prive + retained + current;

    const totalLE = totalLiab + totalEquity;
    const diff = totalAssets - totalLE;
    return {
      asOf, cashLines, kasTotal, bankTotal, inventory, inTransit, currentAssets,
      fixedLines, fixedCost, accum, fixedNet, totalAssets,
      ap, loan, totalLiab,
      modalAwal, modalTambahan, prive, retained, current, totalEquity,
      totalLE, diff, balanced: Math.abs(diff) < 1,
    };
  }

  /* ---------- PERUBAHAN EKUITAS ---------- */
  function equityChanges(data, fromRaw, toRaw) {
    const st = startOf(data);
    const from = maxDate(fromRaw, st);
    const to = toRaw < from ? addDays(from, -1) : toRaw;
    const begin = from <= st ? openingEquity(data) : balanceSheet(data, addDays(from, -1)).totalEquity;
    const raw = rawByCoa(data, from, to);
    const additions = rawVal(raw, "3-1100");
    const prive = rawVal(raw, "3-1200");
    const net = profitLoss(data, from, to).net;
    const end = begin + additions + prive + net;
    const check = balanceSheet(data, to).totalEquity;
    return { from, to, begin, additions, prive, net, end, matches: Math.abs(end - check) < 1 };
  }


  /* ---------- Cashflow setahun (gaya buku Cash / Bank Kecil / Bank Besar) ---------- */
  // Hasil: per bulan -> saldo akhir tiap rekening, total masuk/keluar (tanpa transfer antar rekening),
  // arus bersih; dan matriks net per kategori per bulan.
  function cashflowYear(data, year) {
    const accs = data.accounts || [];
    const months = [];
    const catMap = new Map();
    for (let m = 1; m <= 12; m++) {
      const ms = year + "-" + String(m).padStart(2, "0") + "-01";
      months.push({ month: ms.slice(0, 7), start: ms, end: monthEndOf(ms), balances: {}, opening: 0, closing: 0, in: 0, out: 0, net: 0, byAcc: {} });
    }
    const entries = {};
    accs.forEach((a) => (entries[a.id] = entriesFor(data, a.id)));
    months.forEach((mo) => {
      accs.forEach((a) => {
        mo.balances[a.id] = accountBalance(data, a, mo.end);
        mo.byAcc[a.id] = { in: 0, out: 0 };
        entries[a.id].forEach((e) => {
          if (e.date < mo.start || e.date > mo.end) return;
          mo.byAcc[a.id].in += e.in;
          mo.byAcc[a.id].out += e.out;
          if (e.kind === "transfer") return;
          mo.in += e.in;
          mo.out += e.out;
          const k = e.cat || "Lainnya";
          if (!catMap.has(k)) catMap.set(k, Array(12).fill(0));
          catMap.get(k)[+mo.month.slice(5) - 1] += e.in - e.out;
        });
      });
      mo.net = mo.in - mo.out;
      mo.closing = sum(accs.map((a) => mo.balances[a.id]));
      mo.opening = mo.closing - (mo.byAcc && sum(accs.map((a) => mo.byAcc[a.id].in - mo.byAcc[a.id].out)));
    });
    const cats = [...catMap.entries()].map(([name, v]) => ({ name, months: v, total: sum(v) })).sort((a, b) => b.total - a.total);
    return { year, accounts: accs, months, cats, totalIn: sum(months.map((m) => m.in)), totalOut: sum(months.map((m) => m.out)) };
  }


  /* ---------- Absensi, potongan telat, gaji & KPI ---------- */
  const weekday = (s) => new Date(s + "T00:00:00").getDay();
  // potongan telat: Rp per menit, dengan batas menit (mis. maks 50 menit) dan toleransi opsional
  // jarak dua titik GPS (meter), rumus haversine
  function distM(lat1, lng1, lat2, lng2) {
    const R = 6371000, rad = (x) => (x * Math.PI) / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function lateFee(min, st) {
    const per = st && st.late_fee_per_min != null ? Number(st.late_fee_per_min) : 1000;
    const cap = st && st.late_max_min != null ? Number(st.late_max_min) : 50;
    const grace = st && st.late_grace_min != null ? Number(st.late_grace_min) : 0;
    const m = Math.max(0, (Number(min) || 0) - grace);
    return Math.min(m, cap) * per;
  }
  // status tiap hari dalam sebulan untuk satu karyawan
  // ontime | late | absent | off | pending (hari ini belum absen) | future | before (sebelum akun dibuat)
  // sched (opsional): baris work_schedule {user_id, work_date, off, shift_id} yang menimpa pola mingguan (user.off_days)
  function scheduleFor(user, d, sched) {
    const ov = (sched || []).find((s) => s.user_id === user.id && s.work_date === d);
    if (ov) return ov.off ? { off: true, shift_id: null, src: "tanggal" } : { off: false, shift_id: ov.shift_id, src: "tanggal" };
    const wd = weekday(d);
    if ((user.off_days || []).includes(wd)) return { off: true, shift_id: null, src: "pola" };
    if ((user.full_days || []).includes(wd)) return { off: false, shift_id: "__full__", src: "pola" };
    return { off: false, shift_id: null, src: "auto" };
  }
  function attendanceDays(user, month, rows, todayStr, st, sched) {
    const first = month + "-01", last = monthEndOf(first), out = [];
    const byDate = {};
    rows.filter((r) => r.user_id === user.id).forEach((r) => (byDate[r.work_date] = r));
    const startDate = String(user.created_at || "1970-01-01").slice(0, 10);
    const grace = st && st.late_grace_min != null ? Number(st.late_grace_min) : 0;
    for (let d = first; d <= last; d = addDays(d, 1)) {
      const r = byDate[d];
      let status;
      if (r) status = (Number(r.late_minutes) || 0) > grace ? "late" : "ontime";
      else if (d > todayStr) status = "future";
      else if (d < startDate) status = "before";
      else if (scheduleFor(user, d, sched).off) status = "off";
      else if (d === todayStr) status = "pending";
      else status = "absent";
      out.push({ date: d, status, row: r || null, late: r ? Number(r.late_minutes) || 0 : 0, fee: r ? lateFee(r.late_minutes, st) : 0 });
    }
    return out;
  }
  // ctx: { att: [...baris absensi user bulan itu], sales: [...penjualan user bulan itu], checklist: jumlah tugas, manual: {kpi_id: nilai} }
  function kpiProgress(k, ctx, st) {
    let value = 0;
    if (k.metric === "ontime_days") value = (ctx.att || []).filter((r) => (Number(r.late_minutes) || 0) <= (st && st.late_grace_min ? Number(st.late_grace_min) : 0)).length;
    else if (k.metric === "sales_total") value = sum((ctx.sales || []).filter((x) => x.status !== "void").map((x) => Number(x.total)));
    else if (k.metric === "checklist_done") value = Number(ctx.checklist) || 0;
    else value = Number((ctx.manual || {})[k.id]) || 0;
    const target = Number(k.target);
    return { value, target, pct: target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0, achieved: target > 0 && value >= target, reward: Number(k.reward) || 0 };
  }
  // Ringkasan gaji sebulan: entries = payroll_entries bulan itu (user itu), days = hasil attendanceDays, kpis = [{kpi, prog}]
  function payrollMonth(entries, days, kpiList, st) {
    const by = (k) => sum(entries.filter((e) => e.kind === k).map((e) => Number(e.amount)));
    const daily = by("daily"), bonus = by("bonus"), manualDed = by("deduction");
    const lateTotal = sum(days.map((d) => d.fee));
    const lateMin = sum(days.map((d) => Math.min(Math.max(0, d.late - (st && st.late_grace_min ? Number(st.late_grace_min) : 0)), st && st.late_max_min != null ? Number(st.late_max_min) : 50)));
    const kpiReward = sum(kpiList.filter((x) => x.prog.achieved).map((x) => x.prog.reward));
    const gross = daily + bonus + kpiReward;
    return { daily, bonus, kpiReward, gross, lateTotal, lateMin, manualDed, deductions: lateTotal + manualDed, net: gross - lateTotal - manualDed,
      counts: { ontime: days.filter((d) => d.status === "ontime").length, late: days.filter((d) => d.status === "late").length, absent: days.filter((d) => d.status === "absent").length } };
  }

  /* ---------- Deret bulanan untuk grafik dashboard ---------- */
  function monthlySeries(data, endDate, n) {
    const out = [];
    const endStart = endDate.slice(0, 7) + "-01";
    for (let i = n - 1; i >= 0; i--) {
      const ms = shiftMonthStart(endStart, -i);
      const pl = profitLoss(data, ms, monthEndOf(ms));
      out.push({ month: ms.slice(0, 7), revenue: pl.revenue, net: pl.net });
    }
    return out;
  }

  return {
    addDays, daysBetween, shiftMonthStart, monthEndOf, prevPeriod, actualAmount, purchDate, transitAt, poCommitment,
    monthlyDep, accumUpTo, depInPeriod, invAt,
    accountBalance, cashTotal, balancesAt, ledger, entriesFor, apAsOf, loanAsOf,
    profitLoss, cashFlow, balanceSheet, openingEquity, equityChanges, monthlySeries, cashflowYear, distM, lateFee, attendanceDays, scheduleFor, kpiProgress, payrollMonth, weekday,
  };
})();

if (typeof module !== "undefined") module.exports = Calc;
