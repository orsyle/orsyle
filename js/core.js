/* =====================================================================
   CORE: koneksi Supabase, fungsi bantu, ikon, grafik, tabel, modal, navigasi
   ===================================================================== */
const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);

let me = null;                 // profil pengguna yang login
let currentPage = "dashboard";
const state = {};              // status halaman (tab, filter, dll)
const PAGES = {};              // diisi oleh pages-*.js

/* ---------- Fungsi bantu ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Rp 1.000.000 / -Rp 1.000.000
const rp = (n) => {
  const v = Math.round(Number(n || 0));
  return (v < 0 ? "-Rp " : "Rp ") + Math.abs(v).toLocaleString("id-ID");
};
// Angka laporan: 1.000.000 / (1.000.000) / -
const nf = (n) => {
  const v = Math.round(Number(n || 0));
  if (v === 0) return "-";
  const s = Math.abs(v).toLocaleString("id-ID");
  return v < 0 ? `(${s})` : s;
};
const pctText = (a, b) => (b ? ((a / b) * 100).toFixed(1).replace(".", ",") + "%" : "");

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const monthStart = (s) => s.slice(0, 7) + "-01";
const monthEnd = (s) => ymd(new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)), 0));

const fmtDate = (d) =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "-";
const fmtMonth = (m) => new Date(m + "-01T00:00:00").toLocaleDateString("id-ID", { month: "short", year: "2-digit" });
const fmtTime = (ts) => (ts ? new Date(ts).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "-");
const hhmm = (t) => String(t || "").slice(0, 5);

let toastTimer;
function toast(msg, isError = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast" + (isError ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 4200);
}

// Jalankan fungsi async, tampilkan pesan jika gagal
async function safe(fn) {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    toast(e.message || "Terjadi kesalahan", true);
  }
}

// Ambil hasil query Supabase; lempar error jika gagal
function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

const isOwner = () => !!me && me.role === "owner";
const isSup = () => !!me && me.role === "supervisor";
const isMgr = () => isOwner() || isSup();          // Owner atau Supervisor (operasional toko)
const ROLE_LABEL = { owner: "Owner", supervisor: "Supervisor", staff: "Karyawan" };
// daftar tim: Owner membaca tabel profil, Supervisor membaca view tanpa data gaji
const teamRows = (cols) => (isOwner() ? sb.from("profiles").select(cols) : sb.from("team_basic").select(cols));
const isPin = (v) => /^\d{6}$/.test(String(v));
const PIN_RULE = "PIN harus 6 angka";
const emailFor = (username) => `${String(username).trim().toLowerCase()}@${CONFIG.EMAIL_DOMAIN}`;

function show(id) {
  ["view-login", "view-pending", "view-app"].forEach((v) => $("#" + v).classList.toggle("hidden", v !== id));
}

/* ---------- Ikon (garis, gaya feather) ---------- */
const ICONS = {
  upload: '<path d="M12 16V5M7.5 9.5L12 5l4.5 4.5"/><path d="M4.5 15v3.2A1.8 1.8 0 0 0 6.3 20h11.4a1.8 1.8 0 0 0 1.8-1.8V15"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  truck: '<rect x="1" y="4" width="14" height="12" rx="1.5"/><path d="M15 8h4l3 3.5V16h-7z"/><circle cx="5.5" cy="18" r="2.2"/><circle cx="18" cy="18" r="2.2"/>',
  file: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M8.5 13h7M8.5 17h5"/>',
  check: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="M8 12.2l3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><path d="M4 7.5V17a2 2 0 0 0 2 2h12.5a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18.5 8H6.5A2.5 2.5 0 0 1 4 5.5"/><circle cx="16" cy="13.5" r="1.2"/>',
  bank: '<path d="M3 9.5L12 4l9 5.5"/><path d="M5.5 10v7M9.8 10v7M14.2 10v7M18.5 10v7"/><path d="M3 20h18"/>',
  chart: '<path d="M4 20V11M10 20V4M16 20v-6M22 20H2"/>',
  building: '<rect x="4.5" y="3" width="15" height="18" rx="1.5"/><path d="M9 7.5h2M13 7.5h2M9 11.5h2M13 11.5h2M9 15.5h2M13 15.5h2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.8 20c.5-3.6 3.1-5.5 6.2-5.5s5.7 1.9 6.2 5.5"/><path d="M16 4.7a3.5 3.5 0 0 1 0 6.6M18.6 14.9c1.6.8 2.6 2.4 2.9 5.1"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h12M20 17h0"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  logout: '<path d="M9.5 4.5h-4A1.5 1.5 0 0 0 4 6v12a1.5 1.5 0 0 0 1.5 1.5h4"/><path d="M16 8l4 4-4 4M20 12H9.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>',
  store: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/><path d="M5.5 12v8h13v-8M10 20v-4.5h4V20"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  box: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
  cash: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v.01M18 14.5v.01"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  cart: '<circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M2.5 3.5h3l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.2a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/>',
  receipt: '<path d="M5.5 3h13v18l-2.2-1.6L14 21l-2-1.6L10 21l-2.3-1.6L5.5 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  tag: '<path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-8.5 8.5z"/><circle cx="8" cy="8" r="1.4"/>',
  clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3.5h6v1M9 11l2 2 4-4M9 17h6"/>',
  backspace: '<path d="M9 5h11a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19H9l-6.5-7z"/><path d="M13 9.5l5 5M18 9.5l-5 5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M8 14h2M13 14h3M8 17.5h2"/>',
  swap: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  print: '<path d="M7 9V3.5h10V9M7 17H4.5v-6.5h15V17H17M7 14h10v6.5H7z"/>',
  alert: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.2v.01"/>',
};
function icon(name, size = 20) {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
}

/* ---------- Komponen tampilan ---------- */
const stat = (label, value, footer, ic, tone = "") =>
  `<div class="stat ${tone ? "t-" + tone : ""}"><div class="stat-ic">${icon(ic, 22)}</div><div class="stat-l">${esc(label)}</div>
   <div class="stat-v">${value}</div><div class="stat-f">${footer}</div></div>`;

const card = (title, sub, body, opts = {}) => opts.fold ? foldCard(title, sub, body, opts) :
  `<div class="card ${opts.cls || ""}"><div class="card-h"><div><h3>${title}</h3>${sub ? `<span class="sub">${sub}</span>` : ""}</div>${opts.action || ""}</div>
   <div class="card-b">${body}</div>${opts.footer ? `<div class="card-f">${opts.footer}</div>` : ""}</div>`;

// Kartu form yang terlipat: daftar langsung terlihat, form dibuka lewat tombol "+ ..."
function foldCard(title, sub, body, opts = {}) {
  const lbl = opts.btn || "+ " + String(title).split(" ").slice(0, 2).join(" ");
  return `<details class="card fold" ${opts.open ? "open" : ""}><summary class="card-h"><div><h3>${title}</h3>${sub ? `<span class="sub">${sub}</span>` : ""}</div>
    <span class="btn dark small fold-open">${esc(lbl)}</span><span class="btn small fold-close">Tutup</span></summary><div class="card-b">${body}</div></details>`;
}

// Tabel yang otomatis menjadi kartu di HP.
// cols: [{h:'Judul', cls:'right wrap'}], rows: [[html, html, ...]] (sel boleh {h:html, c:'kelas'})
function trHtml(cols, r) {
  return `<tr>${r
    .map((cell, i) => {
      const html = cell && typeof cell === "object" ? cell.h : cell;
      const extra = cell && typeof cell === "object" && cell.c ? " " + cell.c : "";
      return `<td data-label="${esc(cols[i].h)}" class="${(cols[i].cls || "") + extra}">${html ?? ""}</td>`;
    })
    .join("")}</tr>`;
}
function tbl(cols, rows, opts = {}) {
  const head = cols.map((c) => `<th class="${c.cls || ""}">${esc(c.h)}</th>`).join("");
  const body = rows.length
    ? rows.map((r) => trHtml(cols, r)).join("")
    : `<tr><td colspan="${cols.length}" class="muted" data-label="">${opts.empty || "Belum ada data."}</td></tr>`;
  return `<div class="table-wrap"><table class="rtable" ${opts.id ? `id="${opts.id}"` : ""}><thead><tr>${head}</tr></thead><tbody ${opts.bodyId ? `id="${opts.bodyId}"` : ""}>${body}</tbody></table></div>`;
}

const seg = (items, active, attr = "data-seg") =>
  `<div class="seg">${items.map(([k, l]) => `<button type="button" ${attr}="${k}" class="${k === active ? "on" : ""}">${esc(l)}</button>`).join("")}</div>`;

function tabsHtml(tabs, active) {
  return `<div class="tabs">${tabs.map(([k, l]) => `<button type="button" data-tab="${k}" class="${k === active ? "active" : ""}">${esc(l)}</button>`).join("")}</div>`;
}
function bindTabs(stateKey, rerender) {
  $$("[data-tab]").forEach((b) =>
    b.addEventListener("click", () => {
      state[stateKey] = b.dataset.tab;
      rerender();
    })
  );
}
function bindSeg(stateKey, rerender, attr = "data-seg") {
  $$(`[${attr}]`).forEach((b) =>
    b.addEventListener("click", () => {
      state[stateKey] = b.getAttribute(attr);
      rerender();
    })
  );
}

/* ---------- Modal ---------- */
function openModal(title, bodyHtml, onSubmit, submitLabel = "Simpan") {
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML =
    bodyHtml +
    `<div class="row mt"><button class="btn dark" type="submit">${esc(submitLabel)}</button><button class="btn" type="button" data-close>Batal</button></div>`;
  $("#modal").classList.remove("hidden");
  const form = $("#modal-form");
  form.onsubmit = (e) => {
    e.preventDefault();
    safe(async () => {
      await onSubmit(new FormData(form));
      closeModal();
    });
  };
  const first = form.querySelector("input,select,textarea");
  if (first) first.focus();
}
function closeModal() {
  $("#modal").classList.add("hidden");
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]") || e.target.id === "modal") closeModal();
});

/* ---------- Grafik SVG sederhana (monokrom) ---------- */
function niceStep(x) {
  const p = Math.pow(10, Math.floor(Math.log10(x || 1)));
  const f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
function shortRp(n) {
  const a = Math.abs(n), s = n < 0 ? "-" : "";
  if (a >= 1e9) return s + +(a / 1e9).toFixed(1) + " M";
  if (a >= 1e6) return s + +(a / 1e6).toFixed(1) + " jt";
  if (a >= 1e3) return s + Math.round(a / 1e3) + " rb";
  return s + Math.round(a);
}
function chartFrame(labels, values) {
  const W = 600, H = 220, pl = 54, pr = 12, pt = 12, pb = 28;
  let min = Math.min(0, ...values), max = Math.max(0, ...values);
  if (max === min) max = min + 1;
  const step = niceStep((max - min) / 4);
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  const y = (v) => pt + ((max - v) / (max - min)) * (H - pt - pb);
  let grid = "";
  for (let v = min; v <= max + 1e-9; v += step) {
    grid += `<line class="${Math.abs(v) < 1e-9 ? "zero" : "grid-l"}" x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}"/><text x="${pl - 8}" y="${y(v) + 4}" text-anchor="end">${shortRp(v)}</text>`;
  }
  const slot = (W - pl - pr) / labels.length;
  const xs = labels.map((_, i) => pl + slot * i + slot / 2);
  const xl = labels.map((l, i) => `<text x="${xs[i]}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`).join("");
  return { W, H, y, grid, xs, xl, slot };
}
function barChart(labels, values) {
  const f = chartFrame(labels, values);
  const bw = Math.min(34, f.slot * 0.55);
  const bars = values
    .map((v, i) => {
      const top = Math.min(f.y(v), f.y(0)), h = Math.max(2, Math.abs(f.y(v) - f.y(0)));
      return `<rect x="${f.xs[i] - bw / 2}" y="${top}" width="${bw}" height="${h}" rx="4" fill="#222"><title>${esc(labels[i])}: ${rp(v)}</title></rect>`;
    })
    .join("");
  return `<svg class="chart" viewBox="0 0 ${f.W} ${f.H}" role="img">${f.grid}${bars}${f.xl}</svg>`;
}
// Grafik batang berkelompok: series = [{ name, values, color }]
const SERIES_COLORS = ["#161616", "#8a8a8a", "#c9c9c9", "#4a4a4a", "#a8a8a8"];
function groupChart(labels, series, opts = {}) {
  const all = series.flatMap((s) => s.values);
  const f = chartFrame(labels, all);
  const n = series.length;
  const gw = Math.min(46, f.slot * 0.78), bw = gw / n;
  const bars = series.map((s, si) => {
    const col = s.color || SERIES_COLORS[si % SERIES_COLORS.length];
    return s.values.map((v, i) => {
      const top = Math.min(f.y(v), f.y(0)), h = Math.max(v ? 2 : 0, Math.abs(f.y(v) - f.y(0)));
      return `<rect class="gbar" x="${f.xs[i] - gw / 2 + si * bw + 1}" y="${top}" width="${Math.max(2, bw - 2)}" height="${h}" rx="3" fill="${col}"><title>${esc(labels[i])} · ${esc(s.name)}: ${rp(v)}</title></rect>`;
    }).join("");
  }).join("");
  const legend = `<div class="legend">${series.map((s, si) => `<span><i style="background:${s.color || SERIES_COLORS[si % SERIES_COLORS.length]}"></i>${esc(s.name)}</span>`).join("")}</div>`;
  return `${legend}<svg class="chart" viewBox="0 0 ${f.W} ${f.H}" role="img">${f.grid}${bars}${f.xl}</svg>`;
}
function lineChart(labels, values) {
  const f = chartFrame(labels, values);
  const pts = values.map((v, i) => `${f.xs[i]},${f.y(v)}`).join(" ");
  const dots = values
    .map((v, i) => `<circle cx="${f.xs[i]}" cy="${f.y(v)}" r="4.5" fill="#fff" stroke="#111" stroke-width="2.4"><title>${esc(labels[i])}: ${rp(v)}</title></circle>`)
    .join("");
  return `<svg class="chart" viewBox="0 0 ${f.W} ${f.H}" role="img">${f.grid}<polyline points="${pts}" fill="none" stroke="#111" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>${dots}${f.xl}</svg>`;
}

/* ---------- Navigasi ---------- */
const NAV = [
  { sec: "Harian" },
  { key: "dashboard", label: "Dashboard", icon: "dashboard" },
  { key: "checklist", label: "Checklist Shift", icon: "check" },
  { key: "absensi", label: "Absensi", icon: "clock" },
  { key: "jadwal", label: "Jadwal", icon: "calendar", mgr: true },
  { sec: "Penjualan" },
  { key: "kasir", label: "Kasir (POS)", icon: "cart" },
  { key: "penjualan", label: "Riwayat Penjualan", icon: "receipt" },
  { key: "daily", label: "Report Daily", icon: "calendar" },
  { key: "pelanggan", label: "Pelanggan", icon: "users" },
  { sec: "Barang" },
  { key: "produk", label: "Barang & Stok", icon: "tag" },
  { key: "barang", label: "PO & Receiving", icon: "truck" },
  { key: "opname", label: "Stock Opname", icon: "clipboard" },
  { key: "restock", label: "Saran Restock", icon: "alert" },
  { key: "retur", label: "Retur Brand", icon: "undo" },
  { key: "analisa", label: "Analisa Produk", icon: "trend", mgr: true },
  { sec: "Keuangan", owner: true },
  { key: "kas", label: "Kas & Bank", icon: "wallet", owner: true },
  { key: "cashflow", label: "Cashflow", icon: "swap", owner: true },
  { key: "hutang", label: "Hutang Brand", icon: "bank", owner: true },
  { key: "laporan", label: "Laporan Keuangan", icon: "chart", owner: true },
  { key: "aset", label: "Aset & Penyusutan", icon: "building", owner: true },
  { sec: "Tim & Sistem", owner: true },
  { key: "karyawan", label: "Karyawan", icon: "users", owner: true },
  { key: "gaji", label: "Gaji", icon: "cash", owner: true },
  { key: "kpi", label: "KPI", icon: "trend", owner: true },
  { key: "shopify", label: "Shopify", icon: "store", owner: true },
  { key: "log", label: "Log Aktivitas", icon: "clipboard", owner: true },
  { key: "pengaturan", label: "Pengaturan", icon: "settings", owner: true },
];
const BOTTOM_STAFF = ["kasir", "dashboard", "daily", "checklist"];
const BOTTOM_OWNER = ["dashboard", "kasir", "kas", "laporan"];
// pindah halaman lewat menu = mulai dari daftar (bukan sisa detail sebelumnya)
const resetView = (k) => { if (k === "barang") state.recView = null; if (k === "opname") state.opnameId = null; };

function buildNav() {
  const nav = $("#nav");
  nav.innerHTML = "";
  let closed = [];
  try { closed = JSON.parse(localStorage.getItem("navClosed") || "[]"); } catch (e) { /* abaikan */ }
  let sec = "";
  NAV.forEach((n) => {
    if ((n.owner && !isOwner()) || (n.mgr && !isMgr())) return;
    if (n.sec) {
      sec = n.sec;
      nav.insertAdjacentHTML("beforeend", `<button type="button" class="nav-sec ${closed.includes(sec) ? "shut" : ""}" data-sec="${esc(sec)}"><span>${esc(sec)}</span><span class="nav-chev">${icon("back", 12)}</span></button>`);
      return;
    }
    const b = document.createElement("button");
    b.className = "nav-item" + (closed.includes(sec) ? " sec-shut" : "");
    b.dataset.page = n.key;
    b.dataset.in = sec;
    b.innerHTML = `<span class="nav-ic">${icon(n.icon, 18)}</span><span>${esc(n.label)}</span>`;
    b.addEventListener("click", () => { resetView(n.key); go(n.key); });
    nav.appendChild(b);
  });
  $$(".nav-sec", nav).forEach((h) => h.addEventListener("click", () => {
    const shut = h.classList.toggle("shut");
    $$(`.nav-item[data-in="${h.dataset.sec}"]`, nav).forEach((i) => i.classList.toggle("sec-shut", shut));
    const now = $$(".nav-sec.shut", nav).map((x) => x.dataset.sec);
    try { localStorage.setItem("navClosed", JSON.stringify(now)); } catch (e) { /* abaikan */ }
  }));

  const keys = isOwner() ? BOTTOM_OWNER : BOTTOM_STAFF;
  const bn = $("#bottom-nav");
  bn.innerHTML = keys
    .map((k) => {
      const n = NAV.find((x) => x.key === k);
      return `<button data-page="${k}"><span class="bn-ic">${icon(n.icon, 20)}</span>${esc(n.label.replace("Laporan Keuangan", "Laporan").replace("Barang Datang", "Barang").replace("Checklist Shift", "Checklist").replace("Kas & Bank", "Kas").replace("Kasir (POS)", "Kasir").replace("Barang & Stok", "Stok"))}</button>`;
    })
    .join("") + `<button data-more><span class="bn-ic">${icon("more", 20)}</span>Menu</button>`;
  $$("#bottom-nav [data-page]").forEach((b) => b.addEventListener("click", () => { resetView(b.dataset.page); go(b.dataset.page); }));
  $("#bottom-nav [data-more]").addEventListener("click", () => document.body.classList.add("drawer-open"));
}

function closeDrawer() {
  document.body.classList.remove("drawer-open");
}

function go(page) {
  const item = NAV.find((n) => n.key === page);
  if (!item || !PAGES[page] || ((item.owner && !isOwner()) || (item.mgr && !isMgr()))) page = "dashboard";
  const def = NAV.find((n) => n.key === page);
  currentPage = page;
  document.body.classList.toggle("kasir-mode", page === "kasir");   // mode kasir = layar fokus
  closeDrawer();
  $$("#nav [data-page], #bottom-nav [data-page]").forEach((b) => b.classList.toggle("active", b.dataset.page === page));
  $("#page-title").textContent = def.label;
  $("#crumb").textContent = "Halaman / " + def.label;
  $("#main").innerHTML = '<p class="muted">Memuat...</p>';
  window.scrollTo({ top: 0 });
  safe(async () => {
    try { await PAGES[page](); }
    finally {   // jaga-jaga: mode kasir selalu punya tombol keluar, walau halaman gagal dimuat
      if (page === "kasir" && currentPage === "kasir" && !$("#kasir-exit")) {
        $("#main").insertAdjacentHTML("afterbegin", '<div class="kasir-bar"><div><b>MODE KASIR</b></div><button class="btn" id="kasir-exit" type="button">Keluar mode kasir</button></div>');
        $("#kasir-exit").addEventListener("click", () => go("dashboard"));
      }
    }
  });
}

/* ---------- Ambil semua data pembukuan (untuk laporan & dashboard owner) ---------- */
async function loadBooks() {
  const q = (t, order) => sb.from(t).select("*").order(order);
  const [s, ac, coa, tx, tr, a, sn, r, p] = await Promise.all([
    sb.from("settings").select("*").eq("id", 1).single(),
    q("cash_accounts", "sort"),
    q("coa", "code"),
    q("transactions", "trx_date"),
    q("transfers", "trx_date"),
    q("assets", "purchase_date"),
    q("inventory_snapshots", "period_end"),
    q("goods_receipts", "receipt_date"),
    q("receipt_payments", "pay_date"),
  ]);
  // Transaksi/transfer manual yang tanggalnya sebelum "mulai pembukuan" (mis. Modal Awal) tidak akan terhitung di saldo.
  // Owner: tanggal mulai pembukuan otomatis dimajukan ke tanggal paling awal agar semuanya masuk saldo.
  const sset = unwrap(s);
  if (isOwner()) {
    const early = [...unwrap(tx).filter((t) => t.source === "manual").map((t) => t.trx_date), ...unwrap(tr).map((t) => t.trx_date)].sort()[0];
    if (early && early < sset.book_start_date) {
      const upd = await sb.from("settings").update({ book_start_date: early }).eq("id", 1);
      if (!upd.error) { sset.book_start_date = early; toast(`Tanggal mulai pembukuan dimajukan ke ${early} agar transaksi awal ikut masuk saldo`); }
    }
  }
  return {
    settings: sset,
    accounts: unwrap(ac),
    coa: unwrap(coa),
    transactions: unwrap(tx),
    transfers: unwrap(tr),
    assets: unwrap(a),
    snapshots: unwrap(sn),
    receipts: unwrap(r),
    payments: unwrap(p),
  };
}

/* ---------- Pemilihan shift terdekat (dipakai absensi & checklist) ---------- */
const toMin = (t) => {
  const [h, m] = String(t).split(":").map(Number);
  return h * 60 + m;
};
// selisih menit bertanda, dinormalisasi ke rentang [-720, 720)
const wrapDiff = (d) => ((((d + 720) % 1440) + 1440) % 1440) - 720;
const DOWN = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
// Jadwal efektif seorang karyawan pada tanggal tertentu: {off, shift (objek atau null = otomatis), src}
function resolveShift(user, date, sched, shifts) {
  const s = Calc.scheduleFor(user, date, sched);
  let shift = null;
  if (!s.off && s.shift_id) shift = s.shift_id === "__full__" ? shifts.find((x) => x.auto_pick === false && x.active !== false) || null : shifts.find((x) => x.id === s.shift_id) || null;
  return { ...s, shift };
}
function pickShift(shifts, now) {
  shifts = shifts.filter((s) => s.auto_pick !== false);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let best = null, bestDist = Infinity;
  shifts.forEach((s) => {
    const dist = Math.abs(wrapDiff(nowMin - toMin(s.start_time)));
    if (dist < bestDist) { bestDist = dist; best = s; }
  });
  return best;
}


/* ---------- Kolom unggah file yang rapi: semua <input type="file"> otomatis dipercantik ---------- */
function enhanceFiles(root) {
  (root.querySelectorAll ? root : document).querySelectorAll('input[type="file"]:not([data-noenh]):not(.vh)').forEach((inp) => {
    inp.classList.add("vh");
    const multi = inp.multiple, img = /image/.test(inp.accept || "") && !/pdf/.test(inp.accept || "");
    const dz = document.createElement("span");
    dz.className = "dz";
    dz.innerHTML = `<span class="dz-ic">${icon("upload", 20)}</span><span class="dz-t"><b>${multi ? "Pilih file (boleh lebih dari satu)" : "Pilih file"}</b><small class="dz-n">${img ? "Foto" : "Foto atau PDF"}, belum ada yang dipilih</small></span><span class="dz-th"></span>`;
    inp.after(dz);
    inp.addEventListener("change", () => {
      const fs = [...inp.files], n = dz.querySelector(".dz-n"), th = dz.querySelector(".dz-th");
      th.innerHTML = "";
      dz.classList.toggle("has", fs.length > 0);
      if (!fs.length) { n.textContent = `${img ? "Foto" : "Foto atau PDF"}, belum ada yang dipilih`; return; }
      n.textContent = fs.length === 1 ? fs[0].name : `${fs.length} file dipilih`;
      fs.slice(0, 5).forEach((f) => {
        if (/^image\//.test(f.type)) { const i = document.createElement("img"); i.src = URL.createObjectURL(f); i.onload = () => URL.revokeObjectURL(i.src); th.appendChild(i); }
        else { const t = document.createElement("span"); t.className = "dz-pdf"; t.textContent = "PDF"; th.appendChild(t); }
      });
    });
  });
}
// pilihan dropdown yang teksnya panjang: kolomnya dilebarkan agar terbaca penuh
function enhanceSelects(root) {
  (root.querySelectorAll ? root : document).querySelectorAll(".fgrid > label > select").forEach((sel) => {
    const longest = Math.max(0, ...[...sel.options].map((o) => o.text.length));
    if (longest > 26) sel.parentElement.classList.add("w2");
  });
}
document.addEventListener("DOMContentLoaded", () => {
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) { enhanceFiles(n); enhanceSelects(n); } }))).observe(document.body, { childList: true, subtree: true });
});


/* ---------- Harga modal dari harga jual dan diskon (%) ----------
   Isi harga jual + diskon, harga modal otomatis = harga jual dikurangi diskon. Harga modal tetap boleh diubah langsung
   (diskonnya ikut dihitung ulang). q = { price, cost, disc } berupa selector di dalam baris (tr) atau form. */
function discOf(price, cost) {
  const p = Number(price), c = Number(cost);
  if (!(p > 0) || !(c >= 0) || cost === "" || cost == null) return "";
  return String(Math.round((1 - c / p) * 1000) / 10);
}
function bindCostCalc(root, q) {
  root.addEventListener("input", (e) => {
    const t = e.target;
    if (!t.matches || !(t.matches(q.price) || t.matches(q.cost) || t.matches(q.disc))) return;
    const grp = t.closest("tr") || root;
    const P = grp.querySelector(q.price), C = grp.querySelector(q.cost), D = grp.querySelector(q.disc);
    if (!P || !C || !D) return;
    const val = (el) => (el.type === "number" ? parseFloat(el.value) : numIn(el.value));   // numIn membaca titik sebagai pemisah ribuan
    const price = val(P) || 0;
    if (t.matches(q.cost)) {
      D.value = C.value.trim() === "" ? "" : discOf(price, val(C));
    } else if (D.value.trim() !== "" && price > 0) {
      const d = Math.min(100, Math.max(0, parseFloat(String(D.value).replace(",", ".")) || 0));
      C.value = String(Math.round(price * (1 - d / 100)));
    }
  });
}


/* ---------- Nama file otomatis (Google Drive dan Storage) ----------
   Nama diambil dari data yang diisi di web (nama barang, warna, brand, nomor invoice, tanggal), bukan nama file bawaan kamera. */
function cleanFileName(s) {
  return String(s || "").replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 110);
}
function fileExt(file) {
  const t = (file.type || "").toLowerCase();
  if (t === "application/pdf") return "pdf";
  if (t === "image/webp") return "webp";
  if (t === "image/png") return "png";
  if (t === "image/jpeg") return "jpg";
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(file.name || "");
  return m ? m[1].toLowerCase() : "jpg";
}
function namedFile(file, label, n, total) {
  const base = cleanFileName(label);
  if (!base) return file;
  const suffix = total > 1 ? ` (${n})` : "";
  return new File([file], `${base}${suffix}.${fileExt(file)}`, { type: file.type, lastModified: file.lastModified });
}
