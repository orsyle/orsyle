// Jalankan: node test/calc.test.js
const assert = require("assert");
const Calc = require("../js/calc.js");

const COA = [
  { code: "2-1100", name: "Utang Usaha", type: "liability", grp: "Liabilitas", cf: "operating" },
  { code: "2-2100", name: "Utang Bank / Pinjaman", type: "liability", grp: "Pinjaman", cf: "financing" },
  { code: "3-1100", name: "Modal Pemilik", type: "equity", grp: "Ekuitas", cf: "financing" },
  { code: "3-1200", name: "Prive", type: "equity", grp: "Ekuitas", cf: "financing" },
  { code: "4-1100", name: "Penjualan Toko", type: "revenue", grp: "Pendapatan Usaha", cf: "operating" },
  { code: "4-1300", name: "Penjualan Marketplace", type: "revenue", grp: "Pendapatan Usaha", cf: "operating" },
  { code: "4-2100", name: "Retur & Diskon", type: "revenue", grp: "Pendapatan Usaha", cf: "operating" },
  { code: "5-1200", name: "Biaya Angkut Pembelian", type: "cogs", grp: "HPP", cf: "operating" },
  { code: "6-1100", name: "Iklan", type: "expense", grp: "Beban Penjualan", cf: "operating" },
  { code: "6-2100", name: "Gaji", type: "expense", grp: "Beban Karyawan", cf: "operating" },
  { code: "6-3100", name: "Sewa", type: "expense", grp: "Beban Umum", cf: "operating" },
  { code: "7-1100", name: "Bunga Bank", type: "other_income", grp: "Pendapatan Lain", cf: "operating" },
  { code: "7-2100", name: "Beban Bunga", type: "other_expense", grp: "Beban Lain", cf: "operating" },
  { code: "1-2100", name: "Peralatan Toko", type: "asset", grp: "Aset Tetap" },
  { code: "1-2200", name: "Peralatan Elektronik", type: "asset", grp: "Aset Tetap" },
];
const eq = (a, b, msg) => assert.strictEqual(a, b, `${msg}: ${a} != ${b}`);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.5, `${msg}: ${a} != ${b}`);

/* ================= Skenario hitungan manual ================= */
const base = () => ({
  settings: { book_start_date: "2026-01-01", opening_inventory: 30000000, opening_payable: 0, opening_loan: 0 },
  accounts: [
    { id: "kas", name: "Kas Toko", kind: "cash", opening_balance: 10000000 },
    { id: "bca", name: "Bank BCA", kind: "bank", opening_balance: 40000000 },
  ],
  coa: COA,
  transactions: [
    { trx_date: "2026-01-31", account_id: "bca", coa_code: "4-1100", direction: "in", amount: 70000000 },
    { trx_date: "2026-01-31", account_id: "kas", coa_code: "4-1100", direction: "in", amount: 10000000 },
    { trx_date: "2026-01-20", account_id: "bca", coa_code: "4-2100", direction: "out", amount: 1000000 },
    { trx_date: "2026-01-05", account_id: "bca", coa_code: "6-3100", direction: "out", amount: 10000000 },
    { trx_date: "2026-01-25", account_id: "bca", coa_code: "6-2100", direction: "out", amount: 15000000 },
    { trx_date: "2026-01-12", account_id: "kas", coa_code: "5-1200", direction: "out", amount: 500000 },
    { trx_date: "2026-01-10", account_id: "bca", coa_code: "3-1100", direction: "in", amount: 20000000 },
    { trx_date: "2026-02-10", account_id: "bca", coa_code: "3-1200", direction: "out", amount: 5000000 },
    { trx_date: "2026-02-15", account_id: "bca", coa_code: "7-1100", direction: "in", amount: 100000 },
  ],
  transfers: [{ trx_date: "2026-01-31", from_account: "kas", to_account: "bca", amount: 8000000 }],
  assets: [
    { name: "Rak lama", coa_code: "1-2100", account_id: null, purchase_date: "2025-11-10", cost: 12000000, salvage_value: 0, life_months: 60 },
    { name: "AC", coa_code: "1-2200", account_id: "bca", purchase_date: "2026-01-15", cost: 6000000, salvage_value: 600000, life_months: 36 },
  ],
  snapshots: [
    { period_end: "2026-01-31", value: 35000000 },
    { period_end: "2026-02-28", value: 28000000 },
  ],
  receipts: [
    { id: "r1", receipt_date: "2026-01-12", brand: "A", invoice_no: "I1", invoice_amount: 40000000, actual_amount: 39000000 },
    { id: "r2", receipt_date: "2026-02-08", brand: "B", invoice_no: "I2", invoice_amount: 25000000, actual_amount: null },
  ],
  payments: [
    { receipt_id: "r1", pay_date: "2026-01-20", amount: 39000000, account_id: "bca" },
  ],
});
const data = base();

// penyusutan
near(Calc.monthlyDep(data.assets[1]), 150000, "dep bulanan AC");
near(Calc.accumUpTo(data.assets[1], "2026-01-15"), 0, "belum diakui di tengah bulan beli");
near(Calc.accumUpTo(data.assets[1], "2026-01-31"), 150000, "akumulasi akhir Jan");
near(Calc.accumUpTo(data.assets[0], "2025-12-31"), 400000, "rak lama akhir Des");
near(Calc.accumUpTo(data.assets[1], "2040-12-31"), 5400000, "dibatasi umur");

// laba rugi Januari
const pl = Calc.profitLoss(data, "2026-01-01", "2026-01-31");
near(pl.revenue, 79000000, "pendapatan bersih Jan (80jt - retur 1jt)");
near(pl.purchases, 39000000, "pembelian Jan (nilai aktual)");
near(pl.freight, 500000, "biaya angkut");
near(pl.invBegin, 30000000, "persediaan awal");
near(pl.invEnd, 35000000, "persediaan akhir");
near(pl.cogs, 30000000 + 39000000 + 500000 - 35000000, "HPP Jan");
near(pl.opex, 25000000 + 350000, "beban operasional + penyusutan");
near(pl.depreciation, 350000, "penyusutan Jan");
near(pl.net, 79000000 - 34500000 - 25350000, "laba bersih Jan");
assert.deepStrictEqual(pl.opexGroups.map((g) => g.name), ["Beban Karyawan", "Beban Umum", "Penyusutan"]);
assert.ok(pl.revenueLines.some((l) => l.code === "4-2100" && l.value === -1000000), "retur tampil negatif");

// periode pembanding
assert.deepStrictEqual(Calc.prevPeriod("2026-02-01", "2026-02-28"), ["2026-01-01", "2026-01-31"]);
assert.deepStrictEqual(Calc.prevPeriod("2026-01-01", "2026-03-31"), ["2025-10-01", "2025-12-31"]);
assert.deepStrictEqual(Calc.prevPeriod("2026-03-10", "2026-03-19"), ["2026-02-28", "2026-03-09"]);

// saldo rekening
const kasJan = Calc.accountBalance(data, data.accounts[0], "2026-01-31");
near(kasJan, 10000000 + 10000000 - 500000 - 8000000, "saldo Kas Jan");
const bcaJan = Calc.accountBalance(data, data.accounts[1], "2026-01-31");
near(bcaJan, 40000000 + 70000000 - 1000000 - 10000000 - 15000000 + 20000000 + 8000000 - 39000000 - 6000000, "saldo Bank Jan");

// arus kas
const cf = Calc.cashFlow(data, "2026-01-01", "2026-01-31");
near(cf.begin, 50000000, "kas awal");
near(cf.investingTotal, -6000000, "investasi");
near(cf.financing, 20000000, "pendanaan");
assert.ok(cf.matches, "arus kas cocok");
cf.accounts.forEach((a) => near(a.begin + a.inflow - a.outflow + a.transfer, a.end, "rekonsiliasi " + a.name));

// buku kas
const lg = Calc.ledger(data, "bca", "2026-01-01", "2026-01-31");
near(lg.closing, bcaJan, "saldo akhir buku bank = saldo neraca");
near(lg.opening + lg.totalIn - lg.totalOut, lg.closing, "buku bank konsisten");

// neraca Feb
const bs = Calc.balanceSheet(data, "2026-02-28");
near(bs.ap, 25000000, "utang usaha");
near(bs.inventory, 28000000, "persediaan");
assert.ok(bs.balanced, "neraca Feb seimbang, selisih " + bs.diff);

/* ================= Uji acak (properti) ================= */
let seed = 20261215;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[ri(0, arr.length - 1)];
const pad = (n) => String(n).padStart(2, "0");
const rdate = (y0, m0, y1, m1) => {
  const idx = ri(y0 * 12 + m0 - 1, y1 * 12 + m1 - 1);
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}-${pad(ri(1, 28))}`;
};
const money = () => ri(1, 500) * 10000;

function randomData() {
  const startY = 2025 + ri(0, 1), startM = ri(1, 12);
  const start = `${startY}-${pad(startM)}-01`;
  const accounts = [
    { id: "a1", name: "Kas", kind: "cash", opening_balance: money() * 3 },
    { id: "a2", name: "Bank 1", kind: "bank", opening_balance: money() * 5 },
    { id: "a3", name: "Bank 2", kind: "bank", opening_balance: money() },
  ];
  const ids = accounts.map((a) => a.id);
  const inputs = COA.filter((c) => ["revenue", "expense", "other_income", "other_expense", "cogs"].includes(c.type) || ["2-1100", "2-2100", "3-1100", "3-1200"].includes(c.code));
  const dirOf = (c) => (["revenue"].includes(c.type) ? (c.code === "4-2100" ? "out" : "in")
    : c.type === "other_income" ? "in" : c.code === "3-1100" ? "in"
    : c.code === "2-2100" ? pick(["in", "out"]) : "out");
  const transactions = [];
  for (let i = ri(10, 40); i > 0; i--) {
    const c = pick(inputs);
    transactions.push({ trx_date: rdate(startY, startM, startY + 2, startM), account_id: pick(ids), coa_code: c.code, direction: dirOf(c), amount: money() });
  }
  const transfers = [];
  for (let i = ri(0, 5); i > 0; i--) {
    const f = pick(ids); let t = pick(ids); while (t === f) t = pick(ids);
    transfers.push({ trx_date: rdate(startY, startM, startY + 2, startM), from_account: f, to_account: t, amount: money() });
  }
  const assets = [];
  for (let i = ri(0, 4); i > 0; i--) {
    const cost = money() * 4;
    const old = rnd() < 0.4;
    assets.push({
      name: "Aset" + i, coa_code: pick(["1-2100", "1-2200"]), account_id: old ? null : pick(ids),
      purchase_date: old ? rdate(startY - 1, 1, startY, Math.max(1, startM - 1)) : rdate(startY, startM, startY + 2, startM),
      cost, salvage_value: Math.floor(cost * rnd() * 0.3), life_months: pick([12, 24, 36, 48, 60]),
    });
  }
  const snapshots = [];
  for (let i = ri(0, 5); i > 0; i--) {
    const d = rdate(startY, startM, startY + 2, startM);
    if (!snapshots.some((s) => s.period_end.slice(0, 7) === d.slice(0, 7)))
      snapshots.push({ period_end: Calc.monthEndOf(d), value: money() * 6 });
  }
  const receipts = [], payments = [];
  for (let i = ri(0, 8); i > 0; i--) {
    const inv = money() * 3;
    const r = { id: "r" + i, receipt_date: rdate(startY, startM, startY + 2, startM), brand: "B" + i, invoice_no: "I" + i, invoice_amount: inv, actual_amount: rnd() < 0.5 ? null : Math.floor(inv * (0.8 + rnd() * 0.2)) };
    receipts.push(r);
    for (let k = ri(0, 2); k > 0; k--)
      payments.push({ receipt_id: r.id, pay_date: Calc.addDays(r.receipt_date, ri(0, 60)), amount: Math.floor(Calc.actualAmount(r) * rnd() * 0.6), account_id: pick(ids) });
  }
  return {
    settings: { book_start_date: start, opening_inventory: money() * 5, opening_payable: rnd() < 0.5 ? money() * 2 : 0, opening_loan: rnd() < 0.5 ? money() * 3 : 0 },
    accounts, coa: COA, transactions, transfers, assets, snapshots, receipts,
    payments: payments.filter((p) => p.amount > 0),
  };
}

const RUNS = 300;
for (let n = 0; n < RUNS; n++) {
  const d = randomData();
  const st = d.settings.book_start_date;
  const dates = [Calc.addDays(st, -40), Calc.addDays(st, -1), st];
  for (let k = 0; k < 8; k++) dates.push(rdate(Number(st.slice(0, 4)), Number(st.slice(5, 7)), Number(st.slice(0, 4)) + 2, Number(st.slice(5, 7))));
  dates.forEach((dt) => {
    const bs = Calc.balanceSheet(d, dt);
    assert.ok(bs.balanced, `neraca ${dt} tidak seimbang (run ${n}), selisih ${bs.diff}`);
  });
  for (let k = 0; k < 4; k++) {
    let a = pick(dates), b = pick(dates);
    if (a > b) [a, b] = [b, a];
    const cf = Calc.cashFlow(d, a, b);
    assert.ok(cf.matches, `arus kas ${a}..${b} tidak cocok (run ${n})`);
    cf.accounts.forEach((x) => near(x.begin + x.inflow - x.outflow + x.transfer, x.end, "rekonsiliasi rekening"));
    near(cf.accounts.reduce((s, x) => s + x.end, 0), cf.end, "total rekening = kas akhir");
    const eqc = Calc.equityChanges(d, a, b);
    assert.ok(eqc.matches, `perubahan ekuitas ${a}..${b} tidak cocok dengan neraca (run ${n})`);
    // laba bersih periode-periode berurutan = laba bersih gabungan
    const mid = Calc.addDays(a, Math.max(0, Math.floor(Calc.daysBetween(a, b) / 2)));
    if (mid < b) {
      const p1 = Calc.profitLoss(d, a, mid).net, p2 = Calc.profitLoss(d, Calc.addDays(mid, 1), b).net;
      near(p1 + p2, Calc.profitLoss(d, a, b).net, "laba bersih periode dipecah");
    }
  }
  // cashflow setahun: konsisten dengan saldo rekening & kategori
  {
    const y = Number(st.slice(0, 4));
    const cy = Calc.cashflowYear(d, y);
    for (let i = 0; i < 12; i++) {
      const mo = cy.months[i];
      near(mo.closing - mo.opening, mo.byAccNet ?? (mo.closing - mo.opening), "dummy");
      near(mo.closing, Calc.cashTotal(d, mo.end), "saldo akhir bulan = total rekening");
      near(mo.net, mo.in - mo.out, "arus bersih");
      if (i > 0) near(cy.months[i - 1].closing, mo.opening, "saldo akhir bulan lalu = awal bulan ini");
    }
    // matriks kategori: jumlah per bulan = arus bersih bulan itu
    for (let i = 0; i < 12; i++) near(cy.cats.reduce((a, c) => a + c.months[i], 0), cy.months[i].net, "total kategori = arus bersih bulan");
    near(cy.totalIn - cy.totalOut, cy.months.reduce((a, m) => a + m.net, 0), "total tahun");
  }
  d.accounts.forEach((acc) => {
    const lg = Calc.ledger(d, acc.id, st, Calc.addDays(st, 400));
    near(lg.closing, Calc.accountBalance(d, acc, Calc.addDays(st, 400)), "saldo akhir buku kas");
  });
}


// ---------- potongan telat, absensi, KPI, gaji ----------
{
  const st = { late_fee_per_min: 1000, late_max_min: 50, late_grace_min: 0 };
  eq(Calc.lateFee(0, st), 0, "tepat waktu tanpa potongan");
  eq(Calc.lateFee(1, st), 1000, "telat 1 menit = 1000");
  eq(Calc.lateFee(30, st), 30000, "telat 30 menit");
  eq(Calc.lateFee(50, st), 50000, "telat 50 menit");
  eq(Calc.lateFee(51, st), 50000, "maksimal 50 menit");
  eq(Calc.lateFee(240, st), 50000, "telat 4 jam tetap maksimal 50 menit");
  eq(Calc.lateFee(10, { ...st, late_grace_min: 5 }), 5000, "toleransi 5 menit");
  const user = { id: "u", created_at: "2026-12-05T00:00:00Z", off_days: [0] };   // libur hari Minggu
  const rows = [
    { user_id: "u", work_date: "2026-12-07", late_minutes: 0 },
    { user_id: "u", work_date: "2026-12-08", late_minutes: 12 },
    { user_id: "u", work_date: "2026-12-09", late_minutes: 90 },
    { user_id: "x", work_date: "2026-12-10", late_minutes: 0 },
  ];
  const days = Calc.attendanceDays(user, "2026-12", rows, "2026-12-12", st);
  const g = (d) => days.find((x) => x.date === d);
  eq(days.length, 31, "31 hari");
  eq(g("2026-12-03").status, "before", "sebelum akun dibuat");
  eq(g("2026-12-06").status, "off", "Minggu libur");
  eq(g("2026-12-05").status, "absent", "Sabtu tanpa absen = tidak masuk");
  eq(g("2026-12-07").status, "ontime", "tepat waktu");
  eq(g("2026-12-08").status, "late", "telat");
  eq(g("2026-12-08").fee, 12000, "potongan 12 menit");
  eq(g("2026-12-09").fee, 50000, "potongan dibatasi");
  eq(g("2026-12-10").status, "absent", "absen orang lain tidak dihitung");
  eq(g("2026-12-12").status, "pending", "hari ini belum absen");
  eq(g("2026-12-13").status, "future", "masa depan");
  // jadwal: timpa libur mingguan, libur tanggal tertentu, pola full shift
  const sched = [{ user_id: "u", work_date: "2026-12-06", off: false, shift_id: "S1" }, { user_id: "u", work_date: "2026-12-11", off: true, shift_id: null }];
  const d2 = Calc.attendanceDays({ ...user, full_days: [3] }, "2026-12", rows, "2026-12-12", st, sched);
  const g2 = (d) => d2.find((x) => x.date === d);
  eq(g2("2026-12-06").status, "absent", "Minggu dijadwalkan masuk -> dihitung tidak masuk bila tidak absen");
  eq(g2("2026-12-11").status, "off", "libur khusus tanggal");
  eq(g2("2026-12-13").status, "future", "masa depan tetap future");
  eq(Calc.scheduleFor({ ...user, full_days: [3] }, "2026-12-09", []).shift_id, "__full__", "Rabu = full shift (pola)");
  eq(Calc.scheduleFor({ ...user, full_days: [3] }, "2026-12-09", [{ user_id: "u", work_date: "2026-12-09", off: true }]).off, true, "tanggal menimpa pola");
  eq(Calc.scheduleFor(user, "2026-12-07", []).src, "auto", "tanpa jadwal = deteksi otomatis");
  const prog = Calc.kpiProgress({ id: "k1", metric: "ontime_days", target: 2, reward: 100000 }, { att: rows.filter((r) => r.user_id === "u") }, st);
  eq(prog.value, 1, "hari tepat waktu"); eq(prog.achieved, false, "belum tercapai");
  const p2 = Calc.kpiProgress({ id: "k2", metric: "sales_total", target: 1000, reward: 50000 }, { sales: [{ total: 700, status: "done" }, { total: 400, status: "done" }, { total: 999, status: "void" }] }, st);
  eq(p2.value, 1100, "penjualan tanpa void"); eq(p2.achieved, true, "tercapai");
  const p3 = Calc.kpiProgress({ id: "k3", metric: "manual", target: 5, reward: 1 }, { manual: { k3: 5 } }, st);
  eq(p3.achieved, true, "manual tercapai");
  const pm = Calc.payrollMonth([
    { kind: "daily", amount: 100000 }, { kind: "daily", amount: 100000 }, { kind: "bonus", amount: 20000 }, { kind: "deduction", amount: 5000 },
  ], days, [{ prog: p2 }, { prog }], st);
  eq(pm.gross, 200000 + 20000 + 50000, "gaji kotor = harian + bonus + KPI tercapai");
  eq(pm.lateTotal, 62000, "potongan telat total");
  eq(pm.net, 270000 - 62000 - 5000, "gaji bersih");
  eq(pm.counts.late, 2, "dua hari telat");
}


{ // PO masuk pembelian + hutang sejak tanggal PO; barang belum datang = persediaan dalam perjalanan (HPP tidak berubah); DP mengurangi hutang
  const data = { settings: { book_start_date: "2026-12-01", opening_inventory: 0, opening_payable: 0, opening_loan: 0 }, coa: [], transactions: [], transfers: [],
    accounts: [{ id: "k", name: "Kas", kind: "cash", opening_balance: 1000 }],
    receipts: [{ id: "a", receipt_date: "2026-12-05", po_date: "2026-12-05", brand: "X", invoice_amount: 1000, stage: "po" }, { id: "b", receipt_date: "2026-12-06", brand: "Y", invoice_amount: 500, stage: "datang" }],
    payments: [{ receipt_id: "a", pay_date: "2026-12-07", amount: 400, account_id: "k" }], assets: [], snapshots: [] };
  eq(Calc.apAsOf(data, "2026-12-31"), 1500 - 400, "hutang = semua PO dan kedatangan - pembayaran");
  const pl = Calc.profitLoss(data, "2026-12-01", "2026-12-31");
  eq(pl.purchases, 1500, "pembelian termasuk PO");
  eq(pl.transitEnd, 1000, "PO belum datang = barang dalam perjalanan");
  eq(pl.cogs, 500, "HPP hanya dari barang yang sudah datang");
  const bs = Calc.balanceSheet(data, "2026-12-31");
  eq(bs.inTransit, 1000, "neraca: barang PO dalam perjalanan");
  eq(Math.round(bs.diff), 0, "neraca seimbang dengan PO");
  // setelah barang datang (po_date tetap, receipt_date = tanggal datang) pembelian tetap di bulan PO, transit hilang
  data.receipts[0] = { ...data.receipts[0], stage: "datang", receipt_date: "2027-01-10" };
  eq(Calc.profitLoss(data, "2026-12-01", "2026-12-31").purchases, 1500, "pembelian tetap diakui di tanggal PO");
  eq(Calc.transitAt(data, "2026-12-31"), 1000, "masih dalam perjalanan sebelum tanggal datang");
  eq(Calc.transitAt(data, "2027-01-10"), 0, "tidak lagi dalam perjalanan setelah datang");
  eq(Calc.poCommitment(data, "2026-12-31").total, 1100, "sisa bayar PO dan tagihan");
}

console.log(`SEMUA TES LULUS (1 skenario manual + ${RUNS} skenario acak)`);
