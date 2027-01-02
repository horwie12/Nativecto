// $Native phone notifications. Deploy as an Edge Function named "push" with "Verify JWT" turned OFF.
// No secrets to copy: the keys are created on first use and kept in the private table push_config.
const te = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const hmac = async (key, data) => new Uint8Array(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), data));

// Message encryption for Web Push (RFC 8291, aes128gcm).
async function encrypt(text, p256dh, auth) {
  const theirs = unb64u(p256dh);
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, pair.privateKey, 256));
  const ikm = await hmac(await hmac(unb64u(auth), secret), join(te.encode("WebPush: info\0"), theirs, ours, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, te.encode("Content-Encoding: aes128gcm\0\x01"))).slice(0, 16);
  const nonce = (await hmac(prk, te.encode("Content-Encoding: nonce\0\x01"))).slice(0, 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(te.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

// Proves to Apple or Google that the notification comes from us (VAPID).
async function vapid(endpoint, config) {
  const part = (v) => b64u(te.encode(JSON.stringify(v)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://horwie12.github.io" })}`;
  const key = await crypto.subtle.importKey("jwk", config.private_jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(unsigned));
  return `vapid t=${unsigned}.${b64u(signature)}, k=${config.public_key}`;
}

async function db(path, init = {}) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")).default;
  const headers = { apikey: key, "Content-Type": "application/json", Prefer: "return=representation", ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) };
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers });
  if (!res.ok) throw new Error(`Database ${res.status}: ${await res.text()}`);
  return res.status === 204 ? [] : res.json();
}

async function loadConfig() {
  let [config] = await db("push_config?id=eq.1&select=*");
  if (config.public_key) return config;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const made = { public_key: b64u(await crypto.subtle.exportKey("raw", pair.publicKey)), private_jwk: await crypto.subtle.exportKey("jwk", pair.privateKey) };
  // Only fills an empty row, so two first calls cannot overwrite each other.
  await db("push_config?id=eq.1&public_key=is.null", { method: "PATCH", body: JSON.stringify(made) });
  [config] = await db("push_config?id=eq.1&select=*");
  return config;
}

const TEXT = { like: "liked your post", comment: "commented on your post", message: "sent you a message", story: "added to their story" };
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type" };
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function handle(req) {
  try {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const config = await loadConfig();
    // The public key is meant to be public.
    if (req.method === "GET") return reply({ publicKey: config.public_key });
    // Only the database knows this secret, so nobody else can send notifications.
    if (req.headers.get("x-hook-secret") !== config.hook_secret) return reply({ error: "Not allowed" }, 401);
    const { id } = await req.json();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: "Bad id" }, 400);
    const [note] = await db(`notifications?id=eq.${id}&select=*`);
    if (!note) return reply({ sent: 0 });
    const [[actor], devices] = await Promise.all([
      db(`profiles?id=eq.${note.actor_id}&select=display_name`),
      db(`push_subscriptions?user_id=eq.${note.user_id}&select=*`),
    ]);
    const target = note.kind === "like" || note.kind === "comment" ? note.post_id : note.actor_id;
    const text = JSON.stringify({ body: `${actor?.display_name || "Someone"} ${TEXT[note.kind]}`, link: `?n=${note.kind}:${target}`, tag: `${note.kind}-${target}` });
    let sent = 0;
    await Promise.all(devices.map(async (d) => {
      try {
        const res = await fetch(d.endpoint, {
          method: "POST",
          headers: { Authorization: await vapid(d.endpoint, config), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" },
          body: await encrypt(text, d.p256dh, d.auth),
        });
        if (res.ok) sent++;
        else console.warn("Push refused", res.status, await res.text());
        // The device unsubscribed: forget it.
        if (res.status === 404 || res.status === 410) await db(`push_subscriptions?endpoint=eq.${encodeURIComponent(d.endpoint)}`, { method: "DELETE" });
      } catch (e) { console.warn("Push failed", e.message); }
    }));
    return reply({ sent });
  } catch (e) {
    console.error(e);
    return reply({ error: "Server error" }, 500);
  }
}

Deno.serve(handle);
