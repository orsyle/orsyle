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
const login = { id: "", viaEmail: false, pin: "", busy: false };
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"];

$("#keypad").innerHTML = KEYS.map((k) =>
  k === "" ? "<span></span>"
  : k === "del" ? `<button type="button" data-k="del" aria-label="Hapus">${icon("backspace", 22)}</button>`
  : `<button type="button" data-k="${k}">${k}</button>`).join("");
$("#btn-back").innerHTML = icon("back", 16) + " <span>Ganti username</span>";

function renderDots(state) {
  $$("#pin-dots i").forEach((d, i) => d.classList.toggle("on", i < login.pin.length));
  $("#pin-dots").classList.toggle("ok", state === "ok");
}
function setHint(text, bad) {
  const h = $("#pin-hint");
  h.textContent = text;
  h.classList.toggle("bad", !!bad);
}
function loginStep(n) {
  $("#step-user").classList.toggle("hidden", n !== 1);
  $("#step-pin").classList.toggle("hidden", n !== 2);
  if (n === 1) setTimeout(() => $("#login-user").focus(), 30);
  if (n === 2 && login.viaEmail) setTimeout(() => $("#login-password").focus(), 30);
}
function startPin(id) {
  login.id = id;
  login.viaEmail = id.includes("@");
  login.pin = "";
  login.busy = false;
  $("#pin-avatar").textContent = id.charAt(0).toUpperCase();
  $("#pin-name").textContent = login.viaEmail ? id : "@" + id;
  $("#pin-box").classList.toggle("hidden", login.viaEmail);
  $("#pass-box").classList.toggle("hidden", !login.viaEmail);
  $("#login-password").value = "";
  setHint(login.viaEmail ? "Masukkan password" : "Masukkan PIN 6 angka");
  renderDots();
  loginStep(2);
}
function resetLogin() {
  login.pin = ""; login.busy = false;
  $("#login-user").value = "";
  renderDots();
  loginStep(1);
}

async function tryLogin(pass) {
  login.busy = true;
  $("#step-pin").classList.add("busy");
  setHint("Memeriksa...");
  const email = login.viaEmail ? login.id.toLowerCase() : emailFor(login.id);
  let error = null;
  try { ({ error } = await sb.auth.signInWithPassword({ email, password: pass })); } catch (e) { error = e; }
  $("#step-pin").classList.remove("busy");
  if (!error) {
    if (!login.viaEmail) lastUser.set(login.id);
    renderDots("ok");
    setHint("Berhasil, memuat...");
    return;
  }
  login.busy = false;
  const limited = /rate|too many|429/i.test(error.message || "");
  setHint(limited ? "Terlalu banyak percobaan. Tunggu sebentar." : login.viaEmail ? "Email atau password salah" : "PIN salah, coba lagi", true);
  const dots = $("#pin-dots");
  dots.classList.remove("shake"); void dots.offsetWidth; dots.classList.add("shake");
  try { navigator.vibrate && navigator.vibrate(150); } catch (e) { /* abaikan */ }
  login.pin = "";
  setTimeout(() => renderDots(), 380);
  if (login.viaEmail) $("#login-password").select();
}

function pinPress(k) {
  if (login.busy || login.viaEmail) return;
  if (k === "del") login.pin = login.pin.slice(0, -1);
  else if (login.pin.length < 6) login.pin += k;
  setHint("Masukkan PIN 6 angka");
  renderDots();
  if (login.pin.length === 6) { const p = login.pin; setTimeout(() => tryLogin(p), 140); }
}
$("#keypad").addEventListener("click", (e) => {
  const b = e.target.closest("[data-k]");
  if (b) pinPress(b.dataset.k);
});
// keyboard fisik (laptop / HP dengan keyboard)
document.addEventListener("keydown", (e) => {
  if ($("#view-login").classList.contains("hidden") || $("#step-pin").classList.contains("hidden") || login.viaEmail) return;
  if (/^\d$/.test(e.key)) pinPress(e.key);
  else if (e.key === "Backspace") pinPress("del");
});

$("#login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (login.busy) return;
  if (!$("#step-user").classList.contains("hidden")) {
    const id = $("#login-user").value.trim().toLowerCase();
    if (!(id.includes("@") || /^[a-z0-9._-]{3,30}$/.test(id))) {
      $("#login-user").classList.add("bad");
      toast("Username 3-30 karakter: huruf kecil, angka, titik, strip", true);
      return;
    }
    $("#login-user").classList.remove("bad");
    startPin(id);
  } else if (login.viaEmail) {
    const p = $("#login-password").value;
    if (p.length < 6) return setHint("Password minimal 6 karakter", true);
    tryLogin(p);
  }
});
$("#btn-back").addEventListener("click", () => { lastUser.clear(); resetLogin(); });

// Akun Owner pertama (hanya muncul saat belum ada Owner)
$("#btn-toggle-owner").addEventListener("click", () => {
  $("#login-form").classList.add("hidden");
  $("#btn-toggle-owner").classList.add("hidden");
  $("#owner-form").classList.remove("hidden");
});
$("#owner-form").addEventListener("submit", (e) => {
  e.preventDefault();
  safe(async () => {
    const { data, error } = await sb.auth.signUp({
      email: $("#owner-email").value.trim().toLowerCase(),
      password: $("#owner-password").value,
      options: { data: { full_name: $("#owner-name").value.trim() } },
    });
    if (error) throw error;
    if (!data.session) throw new Error("Akun dibuat, tetapi perlu konfirmasi email. Matikan 'Confirm email' di Supabase (Authentication → Sign In / Providers → Email), lalu coba login.");
  });
});

const logout = () => { me = null; return sb.auth.signOut(); };
$("#btn-logout").addEventListener("click", logout);
$("#btn-logout-pending").addEventListener("click", logout);

$("#btn-pass").addEventListener("click", async () => {
  const { data } = await sb.auth.getSession();
  const email = data?.session?.user?.email || "";
  const pin = email.endsWith("@" + CONFIG.EMAIL_DOMAIN);   // akun buatan Owner = PIN
  const f1 = pin
    ? `<label>PIN baru (6 angka) <input name="password" type="password" inputmode="numeric" maxlength="6" pattern="\\d{6}" title="PIN harus 6 angka" required autocomplete="new-password"></label>
       <label>Ulangi PIN baru <input name="password2" type="password" inputmode="numeric" maxlength="6" pattern="\\d{6}" required autocomplete="new-password"></label>`
    : `<label>Password baru <input name="password" type="password" required minlength="6" autocomplete="new-password"></label>
       <label>Ulangi password baru <input name="password2" type="password" required minlength="6" autocomplete="new-password"></label>`;
  const word = pin ? "PIN" : "password";
  openModal(pin ? "Ganti PIN" : "Ganti password", f1, async (f) => {
    if (pin && !isPin(f.get("password"))) throw new Error(PIN_RULE);
    if (f.get("password") !== f.get("password2")) throw new Error(`Kedua ${word} tidak sama`);
    const { error } = await sb.auth.updateUser({ password: f.get("password") });
    if (error) throw new Error(error.message);
    toast(`${pin ? "PIN" : "Password"} diganti`);
  }, pin ? "Ganti PIN" : "Ganti password");
});
$("#btn-menu").addEventListener("click", () => document.body.classList.add("drawer-open"));
$("#scrim").addEventListener("click", closeDrawer);

async function showLogin() {
  show("view-login");
  $("#login-form").classList.remove("hidden");
  $("#owner-form").classList.add("hidden");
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
