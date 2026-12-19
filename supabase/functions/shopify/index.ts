// @ts-nocheck
/**
 * ORSYLE SYSTEM - Edge Function "shopify"
 * Stok di sistem ini adalah SUMBER TUNGGAL. Shopify hanya menerima angka stok mutlak.
 *  - Webhook Shopify (orders/create, orders/cancelled, refunds/create) -> kurangi/kembalikan stok di sini
 *  - Perubahan stok di sini (kasir, barang datang, opname, dll) -> dikirim ke Shopify sebagai angka mutlak
 * Deploy dengan "Verify JWT" = OFF (webhook Shopify tidak membawa JWT Supabase; keamanan memakai tanda tangan HMAC).
 * Aksi dari aplikasi memakai token login Supabase dan diperiksa di dalam fungsi ini.
 *
 * Secrets yang diperlukan (Edge Functions > Secrets):
 *   SHOPIFY_SHOP            mis. orsyle.myshopify.com
 *   SHOPIFY_CLIENT_ID       dari Shopify Dev Dashboard (aplikasi Anda)
 *   SHOPIFY_CLIENT_SECRET   dari Shopify Dev Dashboard
 *   SHOPIFY_API_VERSION     opsional, bawaan 2025-10
 * SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY sudah disediakan otomatis oleh Supabase.
 */

const enc = new TextEncoder();
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" } });

function b64(buf) { let s = ""; new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b))); return btoa(s); }
async function hmacBase64(secret, body) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
}
function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const gidNum = (g) => String(g || "").split("/").pop();
const gid = (type, id) => (String(id).startsWith("gid://") ? String(id) : `gid://shopify/${type}/${id}`);

export function makeHandler(env, fetchFn = fetch) {
  const SB = env.SUPABASE_URL, KEY = env.SUPABASE_SERVICE_ROLE_KEY;
  const SHOP = env.SHOPIFY_SHOP, VER = env.SHOPIFY_API_VERSION || "2025-10";
  let tok = null; // cache token Shopify (berlaku 24 jam)

  const sbHeaders = { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" };
  async function rpc(name, args = {}) {
    const r = await fetchFn(`${SB}/rest/v1/rpc/${name}`, { method: "POST", headers: sbHeaders, body: JSON.stringify(args) });
    const t = await r.text();
    if (!r.ok) throw new Error(`${name}: ${t}`);
    return t ? JSON.parse(t) : null;
  }
  async function rest(path) {
    const r = await fetchFn(`${SB}/rest/v1/${path}`, { headers: sbHeaders });
    const t = await r.text();
    if (!r.ok) throw new Error(t);
    return JSON.parse(t);
  }
  async function caller(req) {
    const h = req.headers.get("authorization") || "";
    const token = h.replace(/^Bearer\s+/i, "");
    if (!token) throw new Error("Belum login");
    const r = await fetchFn(`${SB}/auth/v1/user`, { headers: { apikey: KEY, Authorization: "Bearer " + token } });
    if (!r.ok) throw new Error("Sesi tidak valid");
    const id = (await r.json()).id;
    const p = await rest(`profiles?select=role,active&id=eq.${id}`);
    if (!p.length || !p[0].active) throw new Error("Akun tidak aktif");
    return { id, role: p[0].role };
  }

  async function shopToken() {
    if (tok && tok.exp > Date.now() + 60000) return tok.v;
    if (!SHOP || !env.SHOPIFY_CLIENT_ID || !env.SHOPIFY_CLIENT_SECRET) throw new Error("Secrets Shopify belum diisi (SHOPIFY_SHOP, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET)");
    const r = await fetchFn(`https://${SHOP}/admin/oauth/access_token`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: env.SHOPIFY_CLIENT_ID, client_secret: env.SHOPIFY_CLIENT_SECRET }).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error("Gagal mengambil token Shopify: " + (j.error_description || j.error || r.status));
    tok = { v: j.access_token, exp: Date.now() + (Number(j.expires_in) || 86000) * 1000 };
    return tok.v;
  }
  async function gql(query, variables) {
    const t = await shopToken();
    const r = await fetchFn(`https://${SHOP}/admin/api/${VER}/graphql.json`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": t }, body: JSON.stringify({ query, variables }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Shopify ${r.status}: ${JSON.stringify(j.errors || j).slice(0, 300)}`);
    if (j.errors) throw new Error("Shopify: " + JSON.stringify(j.errors).slice(0, 300));
    return j.data;
  }
  async function settings() {
    const s = await rest("shopify_settings?id=eq.1&select=*");
    return s[0] || {};
  }
  const fail = async (e) => { try { await rpc("shopify_set_state", { p_enabled: null, p_domain: null, p_location: null, p_error: String(e.message || e).slice(0, 500), p_pushed: false }); } catch (_) {} };

  /* ---------- kirim stok (angka mutlak) ---------- */
  const SET_Q = `mutation($input: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $input) { userErrors { field message } } }`;
  async function pushBatch(rows, location) {
    const input = {
      name: "available", reason: "correction", ignoreCompareQuantity: true,
      quantities: rows.map((r) => ({ inventoryItemId: gid("InventoryItem", r.inventory_item_id), locationId: gid("Location", location), quantity: Math.max(0, Number(r.qty) || 0) })),
    };
    const d = await gql(SET_Q, { input });
    const errs = d.inventorySetQuantities.userErrors || [];
    if (errs.length) throw new Error(errs.map((e) => e.message).join("; "));
  }
  async function push() {
    const st = await settings();
    if (!st.enabled) return { skipped: "nonaktif" };
    if (!st.location_id) throw new Error("Lokasi stok belum dipilih");
    let sent = 0, failed = 0, lastErr = null;
    for (let round = 0; round < 6; round++) {
      const rows = await rpc("shopify_pending", { p_limit: 50 });
      if (!rows.length) break;
      try {
        await pushBatch(rows, st.location_id);
        for (const r of rows) await rpc("shopify_done", { p_item: r.item_id, p_queued_at: r.queued_at });
        sent += rows.length;
      } catch (e) {
        // satu barang bermasalah tidak boleh menahan yang lain: coba satu per satu
        lastErr = e;
        let okAny = false;
        for (const r of rows) {
          try { await pushBatch([r], st.location_id); await rpc("shopify_done", { p_item: r.item_id, p_queued_at: r.queued_at }); sent++; okAny = true; }
          catch (e2) { failed++; lastErr = e2; }
        }
        if (!okAny) break;
      }
    }
    if (failed || (lastErr && !sent)) { await fail(lastErr); return { sent, failed, error: String(lastErr.message || lastErr) }; }
    await rpc("shopify_set_state", { p_enabled: null, p_domain: null, p_location: null, p_error: null, p_pushed: true });
    return { sent, failed: 0 };
  }

  /* ---------- pemetaan produk Shopify <-> barang ---------- */
  const VARIANTS = `query($after: String) { productVariants(first: 250, after: $after) { pageInfo { hasNextPage endCursor }
    nodes { id sku title selectedOptions { name value } inventoryItem { id } product { title } } } }`;
  async function mapProducts() {
    const variants = [];
    let after = null;
    for (let i = 0; i < 40; i++) {
      const d = await gql(VARIANTS, { after });
      variants.push(...d.productVariants.nodes);
      if (!d.productVariants.pageInfo.hasNextPage) break;
      after = d.productVariants.pageInfo.endCursor;
    }
    const items = await rest("items?select=id,barcode,name,color,size,shopify_variant_id&active=eq.true&limit=10000");
    const bySku = new Map(), byKey = new Map();
    items.forEach((it) => { bySku.set(norm(it.barcode), it); byKey.set([norm(it.name), norm(it.color), norm(it.size)].join("|"), it); });
    const used = new Set(), rows = [], loose = [];
    const opt = (v, names) => (v.selectedOptions.find((o) => names.includes(norm(o.name))) || {}).value;
    for (const v of variants) {
      let it = v.sku ? bySku.get(norm(v.sku)) : null;
      if (!it) {
        const color = opt(v, ["color", "colour", "warna"]), size = opt(v, ["size", "ukuran"]);
        it = byKey.get([norm(v.product.title), norm(color), norm(size)].join("|"));
      }
      if (!it || used.has(it.id)) { loose.push(`${v.product.title} / ${v.title}`); continue; }
      used.add(it.id);
      rows.push({ item_id: it.id, variant_id: gidNum(v.id), inventory_item_id: gidNum(v.inventoryItem.id) });
    }
    await rpc("shopify_save_mapping", { p_rows: rows });
    return { variants: variants.length, matched: rows.length, unmatched_variants: loose.slice(0, 30), unmatched_variants_total: loose.length, items_without_variant: items.length - used.size };
  }

  /* ---------- webhook ---------- */
  const TOPICS = [["ORDERS_CREATE", "orders/create"], ["ORDERS_CANCELLED", "orders/cancelled"], ["REFUNDS_CREATE", "refunds/create"]];
  async function registerWebhooks(url) {
    const d = await gql(`query { webhookSubscriptions(first: 100) { nodes { id topic endpoint { __typename ... on WebhookHttpEndpoint { callbackUrl } } } } }`);
    const have = new Set(d.webhookSubscriptions.nodes.filter((n) => n.endpoint && n.endpoint.callbackUrl === url).map((n) => n.topic));
    const made = [];
    for (const [T] of TOPICS) {
      if (have.has(T)) continue;
      const r = await gql(`mutation($t: WebhookSubscriptionTopic!, $u: URL!) { webhookSubscriptionCreate(topic: $t, webhookSubscription: { callbackUrl: $u, format: JSON }) { userErrors { field message } } }`, { t: T, u: url });
      const e = r.webhookSubscriptionCreate.userErrors;
      if (e.length) throw new Error(`${T}: ${e.map((x) => x.message).join("; ")}`);
      made.push(T);
    }
    return { created: made, already: [...have] };
  }

  async function onWebhook(req) {
    const raw = await req.text();
    const given = req.headers.get("x-shopify-hmac-sha256") || "";
    if (!env.SHOPIFY_CLIENT_SECRET) return json({ error: "secret belum diisi" }, 500);
    const want = await hmacBase64(env.SHOPIFY_CLIENT_SECRET, raw);
    if (!safeEq(given, want)) return json({ error: "tanda tangan tidak valid" }, 401);
    const topic = req.headers.get("x-shopify-topic") || "";
    let payload;
    try { payload = JSON.parse(raw); } catch (_) { return json({ error: "JSON rusak" }, 400); }
    let res;
    try { res = await rpc("shopify_order_event", { p_topic: topic, p_payload: payload }); }
    catch (e) { await fail(e); return json({ error: String(e.message) }, 500); } // Shopify akan mengulang
    if (res && res.status === "order_unknown") return json(res, 409);           // refund tiba sebelum pesanan -> minta ulang
    try { await push(); } catch (e) { await fail(e); }                          // terbaik-upaya; antrean tetap aman
    return json(res || { status: "ok" });
  }

  async function onAction(req) {
    const me = await caller(req);
    const body = await req.json().catch(() => ({}));
    const owner = me.role === "owner";
    const need = () => { if (!owner) throw new Error("Hanya Owner"); };
    switch (body.action) {
      case "push": return await push();
      case "pushall": need(); await rpc("shopify_queue_all"); return await push();
      case "test": {
        need();
        const d = await gql(`query { shop { name myshopifyDomain } locations(first: 50) { nodes { id name isActive } } }`);
        return { shop: d.shop.name, domain: d.shop.myshopifyDomain, locations: d.locations.nodes.filter((l) => l.isActive).map((l) => ({ id: gidNum(l.id), name: l.name })) };
      }
      case "map": need(); return await mapProducts();
      case "register_webhooks": need(); return await registerWebhooks(body.url || `${SB}/functions/v1/shopify`);
      case "enable": {
        need();
        if (body.enabled && !body.location_id) throw new Error("Pilih lokasi stok dulu");
        await rpc("shopify_set_state", { p_enabled: !!body.enabled, p_domain: SHOP || null, p_location: body.location_id ? String(body.location_id) : null, p_error: null, p_pushed: false });
        if (body.enabled) await rpc("shopify_queue_all");
        return { ok: true };
      }
      case "status": {
        need();
        const [q, m] = await Promise.all([rest("shopify_queue?select=item_id"), rest("items?select=id&shopify_inventory_item_id=not.is.null")]);
        const o = await rest("shopify_orders?select=name,unmapped&order=created_at.desc&limit=200");
        return { pending: q.length, mapped: m.length, orders_with_unmapped: o.filter((x) => (x.unmapped || []).length).map((x) => x.name).slice(0, 20) };
      }
    }
    throw new Error("Aksi tidak dikenal");
  }

  return async function handler(req) {
    if (req.method === "OPTIONS") return json({});
    try {
      if (req.headers.get("x-shopify-hmac-sha256")) return await onWebhook(req);
      if (req.method !== "POST") return json({ ok: true, service: "orsyle-shopify" });
      return json(await onAction(req));
    } catch (e) {
      return json({ error: String(e.message || e) }, 400);
    }
  };
}

if (typeof Deno !== "undefined") {
  Deno.serve(makeHandler({
    SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    SHOPIFY_SHOP: Deno.env.get("SHOPIFY_SHOP"), SHOPIFY_CLIENT_ID: Deno.env.get("SHOPIFY_CLIENT_ID"),
    SHOPIFY_CLIENT_SECRET: Deno.env.get("SHOPIFY_CLIENT_SECRET"), SHOPIFY_API_VERSION: Deno.env.get("SHOPIFY_API_VERSION"),
  }));
}
