/* =====================================================================
   MAIN: login (username), ganti password, keluar, dan mulai aplikasi
   ===================================================================== */
$("#btn-menu").innerHTML = icon("menu", 20);
$("#btn-pass").innerHTML = icon("key", 18);
$("#btn-logout").innerHTML = icon("logout", 18);

/* ---------- Login 2 langkah: username -> PIN 6 angka ---------- */
const LAST_KEY = "orsyle_last_user";
const lastUser = {
  get() { try { return localStorage.getItem(LAST_KEY) || ""; } catch (e) { return ""; } },
  set(v) { try { localStorage.setItem(LAST_KEY, v); } catch (e) { /* abaikan */ } },
  clear() { try { localStorage.removeItem(LAST_KEY); } catch (e) { /* abaikan */ } },
};
const login = { id: "", pin: "", busy: false, mode: "login", first: "", name: "" };   // mode: login | setup1 | setup2
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"];

$("#keypad").innerHTML = KEYS.map((k) =>
  k === "" ? "<span></span>"
  : k === "del" ? `<button type="button" data-k="del" aria-label="Hapus">${icon("backspace", 22)}</button>`
  : `<button type="button" data-k="${k}">${k}</button>`).join("");
$("#btn-back").innerHTML = icon("back", 16) + " <span>Kembali</span>";
$("#btn-setup-back").innerHTML = icon("back", 16) + " <span>Kembali</span>";

function renderDots(state) {
  $$("#pin-dots i").forEach((d, i) => d.classList.toggle("on", i < login.pin.length));
  $("#pin-dots").classList.toggle("ok", state === "ok");
}
function setHint(text, bad) {
  const h = $("#pin-hint");
  h.textContent = text;
  h.classList.toggle("bad", !!bad);
}
function loginStep(n) {   // 1 = username, 2 = PIN, 3 = buat Owner
  $("#step-user").classList.toggle("hidden", n !== 1);
  $("#step-pin").classList.toggle("hidden", n !== 2);
  $("#step-setup").classList.toggle("hidden", n !== 3);
  if (n === 1) setTimeout(() => $("#login-user").focus(), 30);
  if (n === 3) setTimeout(() => $("#setup-name").focus(), 30);
}
function startPin(id, mode = "login") {
  login.id = id; login.mode = mode; login.pin = ""; login.first = ""; login.busy = false;
  $("#pin-avatar").textContent = id.charAt(0).toUpperCase();
  $("#pin-name").textContent = "@" + id;
  setHint(mode === "setup1" ? "Buat PIN 6 angka" : "Masukkan PIN 6 angka");
  renderDots();
  loginStep(2);
}
function resetLogin() {
  login.pin = ""; login.busy = false; login.mode = "login";
  $("#login-user").value = "";
  renderDots();
  loginStep(1);
}
function badPin(msg) {
  login.busy = false;
  setHint(msg, true);
  const dots = $("#pin-dots");
  dots.classList.remove("shake"); void dots.offsetWidth; dots.classList.add("shake");
  try { navigator.vibrate && navigator.vibrate(150); } catch (e) { /* abaikan */ }
  login.pin = "";
  setTimeout(() => renderDots(), 380);
}

async function signInPin(pin) {
  const { error } = await sb.auth.signInWithPassword({ email: emailFor(login.id), password: pin });
  return error;
}
async function tryLogin(pin) {
  login.busy = true;
  $("#step-pin").classList.add("busy");
  setHint("Memeriksa...");
  let error = null;
  try { error = await signInPin(pin); } catch (e) { error = e; }
  $("#step-pin").classList.remove("busy");
  if (!error) {
    lastUser.set(login.id);
    renderDots("ok");
    setHint("Berhasil, memuat...");
    return;
  }
  const limited = /rate|too many|429/i.test(error.message || "");
  badPin(limited ? "Terlalu banyak percobaan. Tunggu sebentar." : "PIN salah, coba lagi");
}
// Buat akun Owner pertama: hanya username + PIN (tanpa email)
async function createOwner(pin) {
  login.busy = true;
  $("#step-pin").classList.add("busy");
  setHint("Membuat akun...");
  let err = null;
  try {
    const r = await sb.auth.signUp({ email: emailFor(login.id), password: pin, options: { data: { full_name: login.name } } });
    err = r.error;
    if (err && /invalid|valid email|domain/i.test(err.message || "")) {
      // beberapa proyek menolak domain email internal: buat lewat fungsi database
      const q = await sb.rpc("bootstrap_owner", { p_username: login.id, p_pin: pin, p_full_name: login.name });
      err = q.error;
    }
    if (!err) err = await signInPin(pin);
  } catch (e) { err = e; }
  $("#step-pin").classList.remove("busy");
  if (!err) { lastUser.set(login.id); renderDots("ok"); setHint("Akun Owner dibuat, memuat..."); return; }
  login.busy = false;
  const msg = /already|registered|sudah/i.test(err.message || "") ? "Username sudah dipakai" : err.message || "Gagal membuat akun";
  setHint(msg, true);
  login.mode = "setup1"; login.pin = ""; login.first = ""; renderDots();
  toast(msg, true);
}

function pinPress(k) {
  if (login.busy) return;
  if (k === "del") login.pin = login.pin.slice(0, -1);
  else if (login.pin.length < 6) login.pin += k;
  if (login.mode === "setup1") setHint("Buat PIN 6 angka");
  else if (login.mode === "setup2") setHint("Ulangi PIN untuk konfirmasi");
  else setHint("Masukkan PIN 6 angka");
  renderDots();
  if (login.pin.length !== 6) return;
  const p = login.pin;
  if (login.mode === "login") setTimeout(() => tryLogin(p), 140);
  else if (login.mode === "setup1") setTimeout(() => { login.first = p; login.pin = ""; login.mode = "setup2"; renderDots(); setHint("Ulangi PIN untuk konfirmasi"); }, 200);
  else setTimeout(() => (p === login.first ? createOwner(p) : (login.mode = "setup1", login.first = "", badPin("PIN tidak sama. Buat PIN lagi dari awal."))), 140);
}
$("#keypad").addEventListener("click", (e) => {
  const b = e.target.closest("[data-k]");
  if (b) pinPress(b.dataset.k);
});
// keyboard fisik: hanya angka
document.addEventListener("keydown", (e) => {
  if ($("#view-login").classList.contains("hidden") || $("#step-pin").classList.contains("hidden")) return;
  if (/^\d$/.test(e.key)) pinPress(e.key);
  else if (e.key === "Backspace") pinPress("del");
});

const USER_RULE = "Username 3-30 karakter: huruf kecil, angka, titik, strip";
const okUser = (id) => /^[a-z0-9._-]{3,30}$/.test(id);
$("#login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (login.busy) return;
  if (!$("#step-user").classList.contains("hidden")) {
    const id = $("#login-user").value.trim().toLowerCase();
    if (!okUser(id)) { $("#login-user").classList.add("bad"); toast(USER_RULE, true); return; }
    $("#login-user").classList.remove("bad");
    startPin(id);
  } else if (!$("#step-setup").classList.contains("hidden")) {
    const name = $("#setup-name").value.trim(), id = $("#setup-user").value.trim().toLowerCase();
    if (!name) { toast("Isi nama lengkap", true); return; }
    if (!okUser(id)) { toast(USER_RULE, true); return; }
    login.name = name;
    startPin(id, "setup1");
  }
});
$("#btn-back").addEventListener("click", () => {
  if (login.mode !== "login") { login.mode = "login"; loginStep(3); return; }
  lastUser.clear(); resetLogin();
});
$("#btn-setup-back").addEventListener("click", () => loginStep(1));
$("#btn-toggle-owner").addEventListener("click", () => loginStep(3));

const logout = () => { me = null; return sb.auth.signOut(); };
$("#btn-logout").addEventListener("click", logout);
$("#btn-logout-pending").addEventListener("click", logout);

$("#btn-pass").addEventListener("click", () => {
  openModal("Ganti PIN", `
    <label>PIN baru (6 angka) <input name="pin" type="password" inputmode="numeric" maxlength="6" pattern="\\d{6}" title="PIN harus 6 angka" required autocomplete="new-password"></label>
    <label>Ulangi PIN baru <input name="pin2" type="password" inputmode="numeric" maxlength="6" pattern="\\d{6}" required autocomplete="new-password"></label>`, async (f) => {
    if (!isPin(f.get("pin"))) throw new Error(PIN_RULE);
    if (f.get("pin") !== f.get("pin2")) throw new Error("Kedua PIN tidak sama");
    const { error } = await sb.auth.updateUser({ password: f.get("pin") });
    if (error) throw new Error(error.message);
    toast("PIN diganti");
  }, "Ganti PIN");
});
$("#btn-menu").addEventListener("click", () => document.body.classList.add("drawer-open"));
$("#scrim").addEventListener("click", closeDrawer);

async function showLogin() {
  show("view-login");
  $("#login-form").classList.remove("hidden");
  const remembered = lastUser.get();
  if (remembered) startPin(remembered); else resetLogin();
  // tampilkan opsi "buat Owner" hanya jika belum ada Owner
  try {
    const { data } = await sb.rpc("has_owner");
    $("#btn-toggle-owner").classList.toggle("hidden", data !== false);
  } catch (e) { /* abaikan */ }
}

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    me = null;
    return showLogin();
  }

  // Profil dibuat otomatis oleh database; coba beberapa kali jika belum siap
  let profile = null;
  for (let i = 0; i < 5 && !profile; i++) {
    const { data } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
    profile = data;
    if (!profile) await new Promise((r) => setTimeout(r, 500));
  }
  if (!profile) {
    toast("Profil tidak ditemukan. Pastikan schema.sql sudah dijalankan.", true);
    await sb.auth.signOut();
    return showLogin();
  }

  me = profile;
  if (!me.active) return show("view-pending");

  $("#user-label").textContent = me.full_name || me.username;
  $("#sb-user").textContent = me.full_name || me.username;
  $("#sb-role").textContent = me.role === "owner" ? "Owner" : "Staff";
  buildNav();
  if (!isOwner() && currentPage === "dashboard") currentPage = "kasir";   // karyawan langsung ke kasir
  show("view-app");
  go(currentPage);
  loadCustomers();
  if (CONFIG.SHOPIFY_ENABLED) { shopifyPush(); if (!window._shTimer) window._shTimer = setInterval(shopifyPush, 60 * 1000); }
}

sb.auth.onAuthStateChange((event) => {
  // Abaikan SIGNED_IN berulang (mis. saat tab kembali aktif) agar halaman tidak ter-reset
  if (event === "SIGNED_IN" && me) return;
  if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "INITIAL_SESSION") {
    setTimeout(boot, 0); // hindari memanggil Supabase langsung di dalam callback auth
  }
});

document.title = CONFIG.BUSINESS_NAME + " System";
$("#brand-login").textContent = CONFIG.BUSINESS_NAME + " System";
