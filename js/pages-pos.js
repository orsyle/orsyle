/* =====================================================================
   POS: Kasir dan Riwayat Penjualan
   Setiap penjualan otomatis: mengurangi stok, dan masuk ke Kas/Bank + laporan keuangan
   (semua dikerjakan database lewat fungsi pos_checkout, jadi tidak ada langkah yang terlewat).
   ===================================================================== */

/* ---------- Pengaturan kasir (nama toko di struk, metode bayar) ---------- */
async function loadPos() {
  const [c, m] = await Promise.all([
    sb.from("pos_settings").select("*").eq("id", 1).single(),
    sb.from("payment_methods").select("*").eq("active", true).order("sort"),
  ]);
  state.posCfg = unwrap(c);
  state.posMethods = unwrap(m);
  return { cfg: state.posCfg, methods: state.posMethods };
}

const itemMeta = (it) => [it.brand, it.color, it.size].filter(Boolean).join(" · ");

/* ---------- Struk ---------- */
function receiptHtml(cfg, s, items, pays) {
  const d = new Date(s.sold_at);
  const line = (a, b) => `<div class="r-row"><span>${a}</span><span>${b}</span></div>`;
  return `<div class="r-c"><b class="r-big">${esc(cfg.store_name)}</b>${cfg.address ? `<br>${esc(cfg.address)}` : ""}${cfg.phone ? `<br>${esc(cfg.phone)}` : ""}</div>
    <hr>
    ${line("No", esc(s.sale_no))}
    ${line("Tanggal", d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) + " " + fmtTime(s.sold_at))}
    ${line("Kasir", esc(s.cashier_name || "-"))}
    ${s.customer ? line("Pelanggan", esc(s.customer)) : ""}
    <hr>
    ${items.map((i) => `<div>${esc(i.name)}${i.detail ? " (" + esc(i.detail) + ")" : ""}</div>${line(`${i.qty} x ${Math.round(i.unit_price).toLocaleString("id-ID")}`, Math.round(i.line_total).toLocaleString("id-ID"))}`).join("")}
    <hr>
    ${line("Subtotal", Math.round(s.subtotal).toLocaleString("id-ID"))}
    ${Number(s.discount) > 0 ? line("Diskon", "-" + Math.round(s.discount).toLocaleString("id-ID")) : ""}
    <div class="r-row r-big"><b>TOTAL</b><b>${Math.round(s.total).toLocaleString("id-ID")}</b></div>
    <hr>
    ${pays.map((p) => line(esc(p.method_name), Math.round(p.amount).toLocaleString("id-ID"))).join("")}
    ${Number(s.change_amount) > 0 ? line("Kembali", Math.round(s.change_amount).toLocaleString("id-ID")) : ""}
    ${s.status === "void" ? '<div class="r-c"><b>** DIBATALKAN **</b></div>' : ""}
    <hr>
    <div class="r-c">${esc(cfg.receipt_footer || "")}</div>`;
}
function printReceipt(html) {
  $("#receipt-print").innerHTML = html;
  document.body.classList.add("print-receipt");
  setTimeout(() => window.print(), 50);
}
window.addEventListener("afterprint", () => document.body.classList.remove("print-receipt"));

async function getSaleFull(id) {
  const [s, i, p] = await Promise.all([
    sb.from("sales").select("*").eq("id", id).single(),
    sb.from("sale_items").select("*").eq("sale_id", id),
    sb.from("sale_payments").select("*").eq("sale_id", id),
  ]);
  return { sale: unwrap(s), items: unwrap(i), pays: unwrap(p) };
}
async function printSale(id) {
  const cfg = state.posCfg || (await loadPos()).cfg;
  const { sale, items, pays } = await getSaleFull(id);
  printReceipt(receiptHtml(cfg, sale, items, pays));
}

/* =====================================================================
   KASIR
   ===================================================================== */
const posTotals = (P) => {
  const sub = P.cart.reduce((a, l) => a + l.qty * l.price, 0);
  let disc = P.disc.type === "pct" ? Math.round((sub * Math.min(P.disc.value, 100)) / 100) : P.disc.value;
  disc = Math.max(0, Math.min(disc, sub));
  return { sub, disc, total: sub - disc, qty: P.cart.reduce((a, l) => a + l.qty, 0) };
};

PAGES.kasir = async function () {
  const { methods } = await loadPos();
  const P = (state.pos = state.pos || { cart: [], disc: { type: "rp", value: 0 } });
  if (!methods.length) {
    $("#main").innerHTML = card("Kasir belum siap", "", `<p class="muted">Belum ada metode pembayaran. ${isOwner() ? 'Tambahkan di <b>Pengaturan → Kasir</b>.' : "Hubungi Owner."}</p>`);
    return;
  }

  $("#main").innerHTML = `
    <div class="kasir-bar"><div><b>MODE KASIR</b><small>${esc(me.full_name || me.username)} · keranjang dan data shift tetap tersimpan saat keluar</small></div><button class="btn" id="kasir-exit" type="button">Keluar mode kasir</button></div>
    <div class="pos">
      <div class="pos-left">
        <div class="card pos-search">
          <div class="card-b">
            <div class="row">
              <input id="pos-q" type="search" inputmode="search" autocomplete="off" placeholder="Cari nama / brand / warna / ukuran" style="flex:1;margin:0">
              <button class="btn" id="pos-clear" type="button" title="Kosongkan pencarian">Hapus</button>
            </div>
            <div class="small muted" style="margin-top:6px" id="pos-hint">Ketik untuk mencari. Ketuk barang, lalu pilih size untuk masuk keranjang.</div>
          </div>
        </div>
        <div id="pos-results" class="pos-results"></div>
      </div>

      <div class="pos-right">
        <div class="card pos-cart" id="pos-cart"></div>
      </div>
    </div>
    <div class="pos-bar" id="pos-bar"></div>`;

  $("#kasir-exit").addEventListener("click", () => go("dashboard"));
  const q = $("#pos-q");
  let timer, seq = 0;

  async function search(text) {
    const mine = ++seq;
    const term = text.trim().toLowerCase();
    let qb = sb.from("items").select("*").eq("active", true);
    term.split(/\s+/).filter(Boolean).forEach((w) => (qb = qb.ilike("search", `%${w.replace(/[%_]/g, "")}%`)));
    const rows = unwrap(await qb.order("name").limit(400));
    if (mine !== seq) return;
    P.results = rows;
    renderResults();
  }
  // satu barang (nama + brand + warna) = satu kartu; size dipilih setelah kartu diketuk
  const groupKey = (it) => [it.name, it.brand, it.color].map((x) => String(x || "").trim().toLowerCase()).join("|");
  function renderResults() {
    const rows = P.results || [];
    const groups = [];
    const idx = {};
    rows.forEach((it) => { const k = groupKey(it); if (idx[k] == null) { idx[k] = groups.length; groups.push({ key: k, rows: [] }); } groups[idx[k]].rows.push(it); });
    P.groups = groups;
    $("#pos-results").innerHTML = groups.length
      ? groups
          .map((g, gi) => {
            const f = g.rows[0], total = g.rows.reduce((a, x) => a + Math.max(0, x.qty_on_hand), 0);
            const prices = g.rows.map((x) => Number(x.sell_price)).filter((x) => x > 0);
            const lo = Math.min(...prices), hi = Math.max(...prices);
            const photo = (g.rows.find((x) => x.photo_path) || {}).photo_path;
            const sizes = g.rows.filter((x) => x.size).length;
            return `<button type="button" class="pc ${total <= 0 ? "pc-out" : ""}" data-g="${gi}">
              <span class="pc-img">${photo ? `<img src="${photoUrl(photo)}" alt="" loading="lazy">` : `<i>${esc((f.name || "?").trim().charAt(0).toUpperCase())}</i>`}</span>
              <span class="pc-n">${esc(f.name)}</span>
              <span class="pc-m">${esc([f.brand, f.color].filter(Boolean).join(" · ")) || "&nbsp;"}</span>
              <span class="pc-p">${prices.length ? (lo === hi ? rp(lo) : `${rp(lo)} - ${rp(hi)}`) : '<i class="neg">Harga kosong</i>'}</span>
              <span class="pc-s ${total <= 0 ? "out" : ""}">${total <= 0 ? "Stok habis" : `Stok total ${total}`}${sizes > 1 ? ` · ${sizes} size` : ""}</span>
            </button>`;
          })
          .join("")
      : '<div class="card"><div class="card-b muted">Barang tidak ditemukan. Cek ejaan.</div></div>';
    $$("[data-g]", $("#pos-results")).forEach((b) => b.addEventListener("click", () => safe(() => openGroup(groups[Number(b.dataset.g)]))));
  }

  const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "ALL", "ALL SIZE", "ONE SIZE", "FREE"];
  const sizeRank = (z) => { const u = String(z || "").toUpperCase(); const i = SIZE_ORDER.indexOf(u); return i >= 0 ? i : /^\d+(\.\d+)?$/.test(u) ? 100 + Number(u) : 500; };
  async function openGroup(g) {
    const f = g.rows[0];
    // ambil semua size barang ini (hasil pencarian bisa hanya memuat sebagian)
    let qb = sb.from("items").select("*").eq("active", true).eq("name", f.name);
    qb = f.brand ? qb.eq("brand", f.brand) : qb.is("brand", null);
    qb = f.color ? qb.eq("color", f.color) : qb.is("color", null);
    const all = unwrap(await qb);
    const rows = (all.length ? all : g.rows).slice().sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || String(a.size || "").localeCompare(String(b.size || "")));
    const photo = (rows.find((x) => x.photo_path) || {}).photo_path;
    openModal(f.name, `
      <div class="sz-head">${photo ? `<img class="sz-img" src="${photoUrl(photo)}" alt="">` : ""}<div><b>${esc(f.name)}</b><div class="muted small">${esc([f.brand, f.color].filter(Boolean).join(" · "))}</div><div class="muted small">Pilih size. Size yang habis tidak bisa dipilih.</div></div></div>
      <div class="sz-grid">${rows.map((it) => {
        const ok = it.qty_on_hand > 0;
        return `<button type="button" class="sz ${ok ? "" : "sz-out"}" data-sz="${it.id}" ${ok ? "" : "disabled"}>
          <b>${esc(it.size || "All size")}</b>
          <span>${ok ? `Stock : ${it.qty_on_hand}` : "Habis"}</span>
          <em>${Number(it.sell_price) > 0 ? rp(it.sell_price) : "Harga kosong"}</em></button>`;
      }).join("")}</div>`, async () => {}, "Tutup");
    $$("[data-sz]", $("#modal-body")).forEach((b) => b.addEventListener("click", () => { const it = rows.find((x) => x.id === b.dataset.sz); closeModal(); addItem(it); }));
  }

  function addItem(it) {
    if (!it) return;
    if (!(Number(it.sell_price) > 0) && !isOwner()) return toast("Harga barang ini belum diisi. Hubungi Owner.", true);
    const line = P.cart.find((l) => l.item.id === it.id);
    if (line) line.qty += 1;
    else P.cart.push({ item: it, qty: 1, price: Number(it.sell_price) });
    renderCart();
  }

  function renderCart() {
    const t = posTotals(P);
    const lines = P.cart.length
      ? P.cart
          .map((l, i) => {
            const over = l.qty > l.item.qty_on_hand;
            return `<div class="cl">
              <div class="cl-top"><div><b>${esc(l.item.name)}</b><div class="small muted">${esc(itemMeta(l.item))}</div></div>
                <button type="button" class="x" data-rm="${i}" aria-label="Hapus">&times;</button></div>
              <div class="cl-bot">
                <div class="qty"><button type="button" data-dec="${i}">&minus;</button><input type="text" inputmode="numeric" value="${l.qty}" data-q="${i}"><button type="button" data-inc="${i}">+</button></div>
                <div class="cl-price ${isOwner() ? "edit" : ""}" ${isOwner() ? `data-price="${i}"` : ""}>${rp(l.price)}</div>
                <b class="cl-tot">${rp(l.qty * l.price)}</b>
              </div>
              ${over ? `<div class="small neg">Stok sistem ${l.item.qty_on_hand}, pastikan barang ada.</div>` : ""}
            </div>`;
          })
          .join("")
      : '<p class="muted" style="text-align:center;padding:26px 0">Keranjang kosong.<br>Cari dan pilih barang.</p>';

    $("#pos-cart").innerHTML = `
      <div class="card-h"><div><h3>Keranjang</h3><span class="sub">${t.qty} pcs · ${P.cart.length} jenis</span></div>
        ${P.cart.length ? '<button class="btn small" id="cart-clear" type="button">Kosongkan</button>' : ""}</div>
      <div class="card-b">
        <div class="cart-lines">${lines}</div>
        <div class="sum-row"><span>Subtotal</span><b>${rp(t.sub)}</b></div>
        <div class="sum-row"><span>Diskon ${P.disc.type === "pct" && P.disc.value ? `(${P.disc.value}%)` : ""} <button class="link" type="button" id="btn-disc">${t.disc ? "ubah" : "tambah"}</button></span><b>${t.disc ? "-" + rp(t.disc) : "-"}</b></div>
        <div class="pos-total"><span>Total</span><b>${rp(t.total)}</b></div>
        <button class="btn dark big" id="btn-pay" type="button" ${P.cart.length ? "" : "disabled"}>Bayar ${P.cart.length ? rp(t.total) : ""}</button>
      </div>`;
    $("#pos-bar").innerHTML = P.cart.length
      ? `<div class="pb-info" id="pb-info"><b>${rp(t.total)}</b><span>${t.qty} pcs</span></div><button class="btn dark" id="pb-pay" type="button">Bayar</button>`
      : "";
    $("#pos-bar").classList.toggle("on", P.cart.length > 0);

    const cart = $("#pos-cart");
    $$("[data-rm]", cart).forEach((b) => b.addEventListener("click", () => { P.cart.splice(+b.dataset.rm, 1); renderCart(); }));
    $$("[data-inc]", cart).forEach((b) => b.addEventListener("click", () => { P.cart[+b.dataset.inc].qty++; renderCart(); }));
    $$("[data-dec]", cart).forEach((b) => b.addEventListener("click", () => {
      const l = P.cart[+b.dataset.dec];
      if (l.qty > 1) l.qty--; else P.cart.splice(+b.dataset.dec, 1);
      renderCart();
    }));
    $$("[data-q]", cart).forEach((inp) => inp.addEventListener("change", () => {
      const n = parseInt(inp.value.replace(/\D/g, ""), 10);
      if (!n || n < 1) P.cart.splice(+inp.dataset.q, 1); else P.cart[+inp.dataset.q].qty = n;
      renderCart();
    }));
    $$("[data-price]", cart).forEach((el) => el.addEventListener("click", () => editPrice(+el.dataset.price)));
    $("#cart-clear")?.addEventListener("click", () => { if (confirm("Kosongkan keranjang?")) { P.cart = []; P.disc = { type: "rp", value: 0 }; renderCart(); } });
    $("#btn-disc").addEventListener("click", editDiscount);
    $("#btn-pay").addEventListener("click", openPay);
    $("#pb-pay")?.addEventListener("click", openPay);
    $("#pb-info")?.addEventListener("click", () => $("#pos-cart").scrollIntoView({ behavior: "smooth" }));
  }

  function editPrice(i) {
    const l = P.cart[i];
    openModal("Ubah harga (Owner)", `<p class="muted small">${esc(l.item.name)} ${esc(itemMeta(l.item))}</p>
      <label>Harga satuan <input name="price" type="text" inputmode="numeric" value="${Math.round(l.price)}" required></label>`, async (f) => {
      const v = parseInt(String(f.get("price")).replace(/\D/g, ""), 10);
      if (isNaN(v) || v < 0) throw new Error("Harga tidak valid");
      l.price = v;
      renderCart();
    });
  }
  function editDiscount() {
    openModal("Diskon", `<div class="seg mb"><button type="button" data-dt="rp" class="${P.disc.type === "rp" ? "on" : ""}">Rupiah</button><button type="button" data-dt="pct" class="${P.disc.type === "pct" ? "on" : ""}">Persen</button></div>
      <input type="hidden" name="type" value="${P.disc.type}">
      <label><span id="disc-l">${P.disc.type === "pct" ? "Diskon (%)" : "Diskon (Rp)"}</span> <input name="value" type="text" inputmode="numeric" value="${P.disc.value || ""}" placeholder="0"></label>`, async (f) => {
      const v = parseInt(String(f.get("value") || "0").replace(/\D/g, ""), 10) || 0;
      const type = f.get("type");
      if (type === "pct" && v > 100) throw new Error("Maksimal 100%");
      P.disc = { type, value: v };
      renderCart();
    }, "Terapkan");
    $$("[data-dt]", $("#modal-body")).forEach((b) => b.addEventListener("click", () => {
      $$("[data-dt]", $("#modal-body")).forEach((x) => x.classList.toggle("on", x === b));
      $('#modal-body [name="type"]').value = b.dataset.dt;
      $("#disc-l").textContent = b.dataset.dt === "pct" ? "Diskon (%)" : "Diskon (Rp)";
    }));
  }

  /* ---------- Pembayaran ---------- */
  function openPay() {
    const t = posTotals(P);
    if (!P.cart.length) return toast("Keranjang masih kosong", true);
    if (t.total <= 0) return toast("Total belanja harus lebih dari 0", true);
    const cashM = methods.find((m) => m.is_cash) || methods[0];
    let pays = [{ method_id: cashM.id, amount: t.total }];
    const mById = (id) => methods.find((m) => m.id === id);

    openModal("Pembayaran", `
      <div class="pay-total"><span>Total belanja</span><b>${rp(t.total)}</b></div>
      <div class="pay-methods">${methods.map((m) => `<button type="button" class="pm" data-pm="${m.id}">${esc(m.name)}</button>`).join("")}</div>
      <div id="pay-lines"></div>
      <div id="pay-quick" class="chips"></div>
      <button type="button" class="link" id="pay-split">+ Bagi pembayaran (lebih dari 1 metode)</button>
      <div id="pay-sum" class="pay-sum"></div>
      <div class="fgrid" style="margin-top:12px">
        <label>Nama pelanggan (opsional) <input name="customer" autocomplete="off" list="cust-list" placeholder="Isi nama pelanggan"></label>
        <label>No. HP / WhatsApp (opsional) <input name="cphone" type="tel" inputmode="tel" autocomplete="off" placeholder="Isi nomor HP"></label>
      </div>
      <datalist id="cust-list">${(state._customers || []).map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist>`,
      async (f) => {
        const paid = pays.reduce((a, p) => a + p.amount, 0);
        if (paid < t.total) throw new Error("Pembayaran masih kurang");
        const res = unwrap(await sb.rpc("pos_checkout", {
          p_items: P.cart.map((l) => ({ item_id: l.item.id, qty: l.qty, price: isOwner() ? l.price : null })),
          p_discount: t.disc,
          p_payments: pays.filter((p) => p.amount > 0).map((p) => ({ method_id: p.method_id, amount: p.amount })),
          p_customer: f.get("customer") || null,
          p_note: null,
        }));
        const change = paid - t.total;
        await saveCustomer(f.get("customer"), f.get("cphone"));
        shopifyPush();   // kirim stok baru ke Shopify (diam-diam, tidak menghambat kasir)
        P.cart = []; P.disc = { type: "rp", value: 0 };
        renderCart();
        search(q.value);
        setTimeout(() => showDone(res, t.total, change), 0);
      }, "Selesaikan penjualan");

    const body = $("#modal-body");
    const cn = $('#modal-body [name="customer"]'), cp = $('#modal-body [name="cphone"]');
    cn.addEventListener("input", () => { const c = (state._customers || []).find((x) => x.name.toLowerCase() === cn.value.trim().toLowerCase()); if (c && c.phone && !cp.value) cp.value = c.phone; });
    const submit = $('#modal-form button[type="submit"]');
    const digits = (s) => parseInt(String(s).replace(/\D/g, ""), 10) || 0;

    function renderSum() {
      const paid = pays.reduce((a, p) => a + p.amount, 0);
      const cashPaid = pays.filter((p) => mById(p.method_id)?.is_cash).reduce((a, p) => a + p.amount, 0);
      const diff = paid - t.total;
      const bad = diff < 0 || diff > cashPaid;
      $("#pay-sum").innerHTML = diff < 0
        ? `<span>Kurang</span><b class="neg">${rp(-diff)}</b>`
        : diff > cashPaid
          ? `<span class="neg">Kembalian hanya dari tunai</span><b>${rp(diff)}</b>`
          : `<span>Kembalian</span><b class="chg">${rp(diff)}</b>`;
      submit.disabled = bad;
    }
    function renderQuick() {
      const only = pays.length === 1 && mById(pays[0].method_id)?.is_cash;
      const el = $("#pay-quick");
      if (!only) { el.innerHTML = ""; return; }
      const up = (n) => Math.ceil(t.total / n) * n;
      const opts = [...new Set([t.total, up(5000), up(10000), up(50000), up(100000)])].filter((v) => v >= t.total).slice(0, 5);
      el.innerHTML = opts.map((v) => `<button type="button" class="chip-b" data-q="${v}">${v === t.total ? "Uang pas" : rp(v)}</button>`).join("");
      $$("[data-q]", el).forEach((b) => b.addEventListener("click", () => { pays[0].amount = +b.dataset.q; renderLines(); }));
    }
    function renderLines() {
      $("#pay-lines").innerHTML = pays
        .map((p, i) => `<div class="pay-line">
          <select data-m="${i}">${methods.map((m) => `<option value="${m.id}" ${m.id === p.method_id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>
          <input type="text" inputmode="numeric" data-a="${i}" value="${p.amount || ""}" placeholder="Isi nominal" autocomplete="off">
          ${pays.length > 1 ? `<button type="button" class="x" data-prm="${i}">&times;</button>` : ""}
        </div>`)
        .join("");
      $$("[data-m]", body).forEach((s) => s.addEventListener("change", () => {
        pays[+s.dataset.m].method_id = s.value;
        if (pays.length === 1 && !mById(s.value).is_cash) pays[0].amount = t.total;
        renderLines();
      }));
      $$("[data-a]", body).forEach((inp) => inp.addEventListener("input", () => { pays[+inp.dataset.a].amount = digits(inp.value); renderSum(); }));
      $$("[data-prm]", body).forEach((b) => b.addEventListener("click", () => { pays.splice(+b.dataset.prm, 1); renderLines(); }));
      renderQuick();
      renderSum();
    }
    $$("[data-pm]", body).forEach((b) => b.addEventListener("click", () => {
      const m = mById(b.dataset.pm);
      pays = [{ method_id: m.id, amount: t.total }];
      renderLines();
      if (m.is_cash) { const inp = $("[data-a]", body); inp.focus(); inp.select(); }
    }));
    $("#pay-split").addEventListener("click", () => {
      const paid = pays.reduce((a, p) => a + p.amount, 0);
      const next = methods.find((m) => !pays.some((p) => p.method_id === m.id)) || methods[0];
      pays.push({ method_id: next.id, amount: Math.max(0, t.total - paid) });
      renderLines();
    });
    renderLines();
  }

  function showDone(res, total, change) {
    openModal("Penjualan berhasil", `
      <div class="done">
        <div class="done-ic">${icon("check", 34)}</div>
        <div class="muted">${esc(res.sale_no)}</div>
        <div class="done-t">${rp(total)}</div>
        ${change > 0 ? `<div class="done-c">Kembalian <b>${rp(change)}</b></div>` : ""}
        <button type="button" class="btn" id="done-print">Cetak struk</button>
      </div>`, async () => { /* tutup */ }, "Transaksi baru");
    $("#done-print").addEventListener("click", () => safe(() => printSale(res.id)));
    $("#modal-form button[type=submit]").focus();
    setTimeout(() => q.focus(), 200);
  }

  /* ---------- Pencarian ---------- */
  q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => safe(() => search(q.value)), 220); });
  $("#pos-clear").addEventListener("click", () => { q.value = ""; search(""); q.focus(); });

  renderCart();
  await search("");
  if (window.matchMedia("(min-width: 700px)").matches) q.focus();
};

/* =====================================================================
   RIWAYAT PENJUALAN
   ===================================================================== */
PAGES.penjualan = async function () {
  const f = (state.salesF = state.salesF || { from: today(), to: today() });
  await loadPos();
  const rows = unwrap(
    await sb.from("sales").select("*, sale_payments(method_name, amount), sale_items(qty)")
      .gte("sale_date", f.from).lte("sale_date", f.to).order("sold_at", { ascending: false }).limit(1000)
  );
  const ok = rows.filter((r) => r.status === "done");
  const total = ok.reduce((a, r) => a + Number(r.total), 0);
  const pcs = ok.reduce((a, r) => a + r.sale_items.reduce((x, i) => x + i.qty, 0), 0);
  const byM = {};
  ok.forEach((r) => r.sale_payments.forEach((p) => (byM[p.method_name] = (byM[p.method_name] || 0) + Number(p.amount))));
  const voided = rows.length - ok.length;

  $("#main").innerHTML = `
    <div class="row mb end">
      <label>Dari <input type="date" id="s-from" value="${f.from}"></label>
      <label>Sampai <input type="date" id="s-to" value="${f.to}"></label>
      <button class="btn" id="s-today" type="button">Hari ini</button>
      <span style="flex:1"></span>${pdfBtn()}
    </div>
    <div class="grid g4 mb">
      ${stat("Penjualan bersih", rp(total), `<b>${ok.length}</b> transaksi${voided ? ` · ${voided} dibatalkan` : ""}`, "cash")}
      ${stat("Barang terjual", pcs.toLocaleString("id-ID") + " pcs", ok.length ? `Rata-rata <b>${rp(total / ok.length)}</b> / transaksi` : "-", "box")}
      ${stat("Diskon diberikan", rp(ok.reduce((a, r) => a + Number(r.discount), 0)), "Total potongan harga", "trend")}
      ${stat("Per metode bayar", Object.keys(byM).length ? Object.entries(byM).map(([k, v]) => `${esc(k)}: ${rp(v)}`).join("<br>") : "-", "Uang yang masuk (setelah kembalian)", "wallet")}
    </div>
    ${card("Daftar transaksi", `${rows.length} transaksi`, tbl(
      [{ h: "No" }, { h: "Waktu" }, { h: "Kasir" }, { h: "Pcs", cls: "right" }, { h: "Total", cls: "right" }, { h: "Bayar" }, { h: "Status" }, { h: "" }],
      rows.map((r) => [
        `<b>${esc(r.sale_no)}</b>`,
        `${fmtDate(r.sale_date)} ${fmtTime(r.sold_at)}`,
        (r.channel === "online" ? '<span class="badge line">Online</span> ' : "") + esc(r.cashier_name || "-"),
        { h: r.sale_items.reduce((x, i) => x + i.qty, 0), c: "right" },
        { h: `<b>${rp(r.total)}</b>`, c: "right" },
        esc([...new Set(r.sale_payments.map((p) => p.method_name))].join(", ")),
        r.status === "void" ? '<span class="badge dash">Batal</span>' : '<span class="badge dark">Selesai</span>',
        `<button class="btn small" data-view="${r.id}" type="button">Detail</button>`,
      ]),
      { empty: "Tidak ada penjualan pada periode ini." }
    ))}`;

  const reload = () => { f.from = $("#s-from").value || today(); f.to = $("#s-to").value || f.from; if (f.to < f.from) f.to = f.from; go("penjualan"); };
  $("#btn-pdf").addEventListener("click", () => printDoc("Riwayat Penjualan", f.from === f.to ? fmtDate(f.from) : `${fmtDate(f.from)} s/d ${fmtDate(f.to)}`,
    [{ h: "No" }, { h: "Waktu" }, { h: "Kasir" }, { h: "Pelanggan" }, { h: "Pcs", cls: "right" }, { h: "Total", cls: "right" }, { h: "Bayar" }, { h: "Status" }],
    [...rows.map((r) => [r.sale_no, `${fmtDate(r.sale_date)} ${fmtTime(r.sold_at)}`, r.cashier_name || "-", r.customer || "-", r.sale_items.reduce((x, i) => x + i.qty, 0), rp(r.total), [...new Set(r.sale_payments.map((q) => q.method_name))].join(", "), r.status === "void" ? "Batal" : "Selesai"]),
      { total: true, cells: ["TOTAL (tanpa yang batal)", "", "", "", pcs, rp(total), "", ""] }]));
  $("#s-from").addEventListener("change", reload);
  $("#s-to").addEventListener("change", reload);
  $("#s-today").addEventListener("click", () => { f.from = f.to = today(); go("penjualan"); });
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => safe(() => saleDetail(b.dataset.view))));
};

async function saleDetail(id) {
  const cfg = state.posCfg || (await loadPos()).cfg;
  const { sale, items, pays } = await getSaleFull(id);
  openModal(`Struk ${sale.sale_no}`, `
    <div class="rcpt-view">${receiptHtml(cfg, sale, items, pays)}</div>
    ${sale.status === "void" ? `<div class="note mt">Dibatalkan ${sale.voided_at ? fmtDate(sale.voided_at.slice(0, 10)) : ""}${sale.void_reason ? ": " + esc(sale.void_reason) : ""}</div>` : ""}
    <div class="row mt">
      <button class="btn" type="button" id="sd-print">Cetak ulang</button>
      ${isMgr() && sale.status === "done" && sale.channel !== "online" ? '<button class="btn danger" type="button" id="sd-void">Batalkan penjualan</button>' : ""}
      ${!isMgr() && sale.status === "done" && sale.channel !== "online" ? '<button class="btn" type="button" id="sd-ask">Ajukan pembatalan</button>' : ""}
    </div>`, async () => {}, "Tutup");
  $("#sd-print").addEventListener("click", () => printReceipt(receiptHtml(cfg, sale, items, pays)));
  $("#sd-ask")?.addEventListener("click", () => { closeModal(); setTimeout(() => askVoid(sale), 0); });
  $("#sd-void")?.addEventListener("click", () => {
    closeModal();
    setTimeout(() => openModal(`Batalkan ${sale.sale_no}?`, `<p class="muted small">Stok barang dikembalikan, dan uangnya dicatat sebagai <b>Retur penjualan</b> pada hari ini di rekening yang sama.</p>
      <label>Alasan <input name="reason" required placeholder="Isi alasan pembatalan"></label>`, async (fd) => {
      unwrap(await sb.rpc("pos_void_sale", { p_sale: id, p_reason: fd.get("reason") }));
      toast("Penjualan dibatalkan");
      go("penjualan");
    }, "Ya, batalkan"), 0);
  });
}

/* simpan pelanggan (opsional): nama baru dibuat, nama yang sudah ada diperbarui nomor HP-nya bila diisi. Gagal = tidak menghambat penjualan */
async function saveCustomer(name, phone) {
  name = String(name || "").trim(); phone = String(phone || "").trim();
  if (!name) return;
  try {
    const ex = unwrap(await sb.from("customers").select("id, phone").ilike("name", name.replace(/[%_]/g, "\\$&")).limit(1));
    if (ex.length) { if (phone && ex[0].phone !== phone) unwrap(await sb.from("customers").update({ phone }).eq("id", ex[0].id)); }
    else unwrap(await sb.from("customers").insert({ name, phone: phone || null }));
    state._customers = unwrap(await sb.from("customers").select("name, phone").order("name"));
  } catch (e) { console.warn("saveCustomer:", e.message); }
}
