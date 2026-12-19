// Uji Edge Function Shopify dengan Supabase & Shopify palsu (tanpa jaringan): node test/shopify_fn.test.js
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert"), crypto = require("crypto");
const tmp = path.join(os.tmpdir(), "orsyle_shopify_fn.mjs");
fs.writeFileSync(tmp, fs.readFileSync(path.join(__dirname, "../supabase/functions/shopify/index.ts"), "utf8"));

(async () => {
  const { makeHandler } = await import(tmp);
  const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "SRK", SHOPIFY_SHOP: "orsyle.myshopify.com", SHOPIFY_CLIENT_ID: "cid", SHOPIFY_CLIENT_SECRET: "sec" };
  const J = (o, s = 200) => ({ ok: s < 300, status: s, text: async () => JSON.stringify(o), json: async () => o });

  function world() {
    const w = { rpcs: [], gql: [], tokens: 0, enabled: true, pending: [], eventResult: { status: "ok" }, failItems: new Set(), failAll: false, variants: [], items: [], profiles: { staffT: { id: "s1", role: "staff", active: true }, ownerT: { id: "o1", role: "owner", active: true } } };
    w.fetch = async (url, o = {}) => {
      url = String(url);
      if (url.includes("/auth/v1/user")) { const t = o.headers.Authorization.replace("Bearer ", ""); return w.profiles[t] ? J({ id: w.profiles[t].id }) : J({}, 401); }
      if (url.includes("/rest/v1/profiles")) { const id = url.split("id=eq.")[1]; return J(Object.values(w.profiles).filter((p) => p.id === id)); }
      if (url.includes("/rest/v1/shopify_settings")) return J([{ enabled: w.enabled, location_id: "99" }]);
      if (url.includes("/rest/v1/items")) return J(w.items);
      if (url.includes("/rest/v1/shopify_queue")) return J(w.pending);
      if (url.includes("/rest/v1/shopify_orders")) return J([]);
      if (url.includes("/rest/v1/rpc/")) {
        const name = url.split("/rpc/")[1], args = JSON.parse(o.body);
        w.rpcs.push([name, args]);
        if (name === "shopify_order_event") return J(w.eventResult);
        if (name === "shopify_pending") return J(w.pending.splice(0, 50).map((p) => ({ ...p, _x: 1 })));
        return J(null);
      }
      if (url.endsWith("/admin/oauth/access_token")) { w.tokens++; assert(o.body.includes("grant_type=client_credentials")); return J({ access_token: "shpat", expires_in: 86399 }); }
      if (url.includes("/graphql.json")) {
        assert.strictEqual(o.headers["X-Shopify-Access-Token"], "shpat");
        const b = JSON.parse(o.body); w.gql.push(b);
        if (b.query.includes("inventorySetQuantities")) {
          const qs = b.variables.input.quantities;
          if (w.failAll || qs.some((q) => w.failItems.has(q.inventoryItemId))) return J({ data: { inventorySetQuantities: { userErrors: [{ message: "bad item" }] } } });
          return J({ data: { inventorySetQuantities: { userErrors: [] } } });
        }
        if (b.query.includes("productVariants")) return J({ data: { productVariants: { pageInfo: { hasNextPage: false }, nodes: w.variants } } });
        if (b.query.includes("webhookSubscriptions(")) return J({ data: { webhookSubscriptions: { nodes: [{ topic: "ORDERS_CREATE", endpoint: { callbackUrl: "https://x.supabase.co/functions/v1/shopify" } }] } } });
        if (b.query.includes("webhookSubscriptionCreate")) return J({ data: { webhookSubscriptionCreate: { userErrors: [] } } });
        if (b.query.includes("shop {")) return J({ data: { shop: { name: "Orsyle", myshopifyDomain: "orsyle.myshopify.com" }, locations: { nodes: [{ id: "gid://shopify/Location/99", name: "Toko", isActive: true }, { id: "gid://shopify/Location/1", name: "Lama", isActive: false }] } } });
      }
      throw new Error("URL tak terduga " + url);
    };
    return w;
  }
  const hm = (body) => crypto.createHmac("sha256", "sec").update(body).digest("base64");
  const webhook = (h, body, sig, topic = "orders/create") => h(new Request("https://f/shopify", { method: "POST", body, headers: { "x-shopify-hmac-sha256": sig === undefined ? hm(body) : sig, "x-shopify-topic": topic } }));
  const act = (h, token, body) => h(new Request("https://f/shopify", { method: "POST", body: JSON.stringify(body), headers: { Authorization: "Bearer " + token } }));

  // 1. tanda tangan salah ditolak, tidak menyentuh database
  let w = world(), h = makeHandler(env, w.fetch);
  let r = await webhook(h, '{"id":1}', "salah");
  assert.strictEqual(r.status, 401); assert.strictEqual(w.rpcs.length, 0);

  // 2. webhook sah -> RPC dipanggil, lalu stok antrean dikirim sebagai angka mutlak
  w.pending = [{ item_id: "i1", inventory_item_id: "555", qty: 7, queued_at: "t1" }];
  r = await webhook(h, '{"id":1,"line_items":[]}');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(w.rpcs[0][0], "shopify_order_event"); assert.strictEqual(w.rpcs[0][1].p_topic, "orders/create");
  const set = w.gql.find((g) => g.query.includes("inventorySetQuantities"));
  assert.deepStrictEqual(set.variables.input.quantities, [{ inventoryItemId: "gid://shopify/InventoryItem/555", locationId: "gid://shopify/Location/99", quantity: 7 }]);
  assert.strictEqual(set.variables.input.name, "available");
  assert(w.rpcs.some(([n, a]) => n === "shopify_done" && a.p_item === "i1" && a.p_queued_at === "t1"));
  assert.strictEqual(w.tokens, 1);
  // token dipakai ulang, tidak minta lagi
  w.pending = [{ item_id: "i2", inventory_item_id: "556", qty: -3, queued_at: "t2" }];
  await webhook(h, '{"id":2,"line_items":[]}');
  assert.strictEqual(w.tokens, 1);
  assert.strictEqual(w.gql.filter((g) => g.query.includes("inventorySetQuantities")).pop().variables.input.quantities[0].quantity, 0, "stok negatif dikirim 0");

  // 3. refund sebelum pesanan -> 409 agar Shopify mengulang
  w = world(); h = makeHandler(env, w.fetch); w.eventResult = { status: "order_unknown" };
  r = await webhook(h, '{"id":9,"order_id":8}', undefined, "refunds/create");
  assert.strictEqual(r.status, 409);

  // 4. satu barang bermasalah tidak menahan barang lain
  w = world(); h = makeHandler(env, w.fetch);
  w.failItems.add("gid://shopify/InventoryItem/2");
  w.pending = [{ item_id: "a", inventory_item_id: "1", qty: 1, queued_at: "q" }, { item_id: "b", inventory_item_id: "2", qty: 2, queued_at: "q" }, { item_id: "c", inventory_item_id: "3", qty: 3, queued_at: "q" }];
  r = await act(h, "staffT", { action: "push" }); let j = await r.json();
  assert.strictEqual(j.sent, 2); assert.strictEqual(j.failed, 1);
  const done = w.rpcs.filter(([n]) => n === "shopify_done").map(([, a]) => a.p_item).sort();
  assert.deepStrictEqual(done, ["a", "c"]);
  assert(w.rpcs.some(([n, a]) => n === "shopify_set_state" && a.p_error));

  // 5. otorisasi
  w = world(); h = makeHandler(env, w.fetch);
  assert.strictEqual((await act(h, "bogus", { action: "push" })).status, 400);
  r = await act(h, "staffT", { action: "pushall" }); assert.strictEqual(r.status, 400); assert(/Owner/.test((await r.json()).error));
  r = await act(h, "staffT", { action: "map" }); assert.strictEqual(r.status, 400);
  w.enabled = false; r = await act(h, "staffT", { action: "push" }); assert.deepStrictEqual(await r.json(), { skipped: "nonaktif" });

  // 6. test & pemetaan (SKU dulu, lalu nama+warna+ukuran), tanpa memakai varian ganda
  w = world(); h = makeHandler(env, w.fetch);
  j = await (await act(h, "ownerT", { action: "test" })).json();
  assert.deepStrictEqual(j.locations, [{ id: "99", name: "Toko" }]);
  w.items = [{ id: "I1", barcode: "OR0000001", name: "Kemeja", color: "Hitam", size: "M" }, { id: "I2", barcode: "OR0000002", name: "Celana", color: "Biru", size: "L" }, { id: "I3", barcode: "OR0000003", name: "Topi", color: null, size: null }];
  const V = (id, sku, pt, opts) => ({ id: "gid://shopify/ProductVariant/" + id, sku, title: "v", selectedOptions: opts, inventoryItem: { id: "gid://shopify/InventoryItem/" + id + "0" }, product: { title: pt } });
  w.variants = [V(1, "or0000001", "Apa saja", []), V(2, "", "Celana", [{ name: "Warna", value: "biru" }, { name: "Ukuran", value: "L" }]), V(3, "", "Tidak dikenal", []), V(4, "OR0000001", "Duplikat", [])];
  j = await (await act(h, "ownerT", { action: "map" })).json();
  assert.strictEqual(j.matched, 2); assert.strictEqual(j.unmatched_variants_total, 2); assert.strictEqual(j.items_without_variant, 1);
  const saved = w.rpcs.find(([n]) => n === "shopify_save_mapping")[1].p_rows;
  assert.deepStrictEqual(saved.map((x) => [x.item_id, x.variant_id, x.inventory_item_id]), [["I1", "1", "10"], ["I2", "2", "20"]]);

  // 7. webhook: yang sudah terdaftar tidak dibuat ulang
  j = await (await act(h, "ownerT", { action: "register_webhooks" })).json();
  assert.deepStrictEqual(j.created, ["ORDERS_CANCELLED", "REFUNDS_CREATE"]); assert.deepStrictEqual(j.already, ["ORDERS_CREATE"]);

  // 8. aktifkan: antrekan semua barang
  w = world(); h = makeHandler(env, w.fetch);
  await act(h, "ownerT", { action: "enable", enabled: true, location_id: "99" });
  assert(w.rpcs.some(([n]) => n === "shopify_queue_all"));
  assert.strictEqual((await act(h, "ownerT", { action: "enable", enabled: true })).status, 400);

  console.log("SEMUA TES EDGE FUNCTION SHOPIFY LULUS");
})().catch((e) => { console.error(e); process.exit(1); });
