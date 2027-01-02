/* $Native extras: bottom bar, practice-coin wallet, end-to-end encrypted chat. */
(function () {
  "use strict";
  const COINS = { btc: ["Bitcoin", "bitcoin", "#f7931a"], eth: ["Ethereum", "ethereum", "#8c8cf7"], sol: ["Solana", "solana", "#14f195"], bnb: ["BNB", "binancecoin", "#f3ba2f"], doge: ["Dogecoin", "dogecoin", "#c2a633"] };
  let s, prices = {}, peer = null, timer = null, watch = null, known = null, myKey = null, myKeyOwner = null;
  const q = (x) => document.querySelector(x);
  const num = (n, d = 6) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: d });

  const CSS = `
  #sxNav{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(10px + env(safe-area-inset-bottom));z-index:41;width:min(560px,94vw);display:flex;justify-content:space-between;padding:8px 10px;border-radius:28px;background:rgba(255,255,255,.09);backdrop-filter:blur(22px) saturate(180%);-webkit-backdrop-filter:blur(22px) saturate(180%);border:1px solid rgba(255,255,255,.2);box-shadow:0 10px 40px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.18)}
  #sxNav button{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:10px;color:#cbd5e1;border-radius:18px;padding:5px 0}
  #sxNav button.sel{color:#22d3ee;background:rgba(34,211,238,.14)}
  #sxNav svg{width:23px;height:23px}
  #sxHome .wrap{padding-bottom:110px}
  .sx select{width:100%;font:inherit;color:#fff;background:#0b1018;border:1px solid rgba(255,255,255,.15);border-radius:12px;padding:9px 12px}
  .sx .msg{max-width:80%;padding:8px 12px;border-radius:18px;margin-top:6px;overflow-wrap:anywhere;white-space:pre-wrap;background:rgba(255,255,255,.08)}
  .sx .msg.me{margin-left:auto;background:var(--mine,#0e7490)}
  .sx .msg{width:fit-content}
  .sx .stamp{display:block;font-size:10px;opacity:.7;text-align:right;margin-top:3px;font-family:'JetBrains Mono',monospace}
  .sx .day{text-align:center;font-size:11px;color:#94a3b8;margin:14px 0 4px}
  #sxThread{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;border-radius:22px;padding:4px 10px 10px;background:var(--chat,transparent)}
  #sxHome.chatting{overflow:hidden}
  #sxHome.chatting .wrap{height:100%;box-sizing:border-box;display:flex;flex-direction:column;padding:env(safe-area-inset-top) 8px calc(8px + env(safe-area-inset-bottom))}
  #sxHome.chatting .wrap>.card{flex:none;margin:8px 0 0}
  #sxHome.chatting #sxThread{margin-top:8px}
  #sxTyping{font-size:12px;color:#cbd5e1;height:18px;margin-top:4px;font-style:italic}
  .sx .badge{display:inline-block;min-width:18px;padding:0 5px;border-radius:999px;background:#f43f5e;color:#fff;font-size:11px;font-weight:700;line-height:18px;text-align:center}
  #sxNav button{position:relative}#sxNav .badge{position:absolute;top:0;left:54%}
  #sxPop{position:fixed;left:50%;transform:translateX(-50%);top:calc(12px + env(safe-area-inset-top));z-index:60;width:min(520px,92vw);display:none;text-align:left;padding:12px 16px!important;border-radius:20px;background:rgba(30,41,59,.92)!important;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.2)!important;box-shadow:0 12px 40px rgba(0,0,0,.6);animation:sxDrop .35s ease}
  @keyframes sxDrop{from{transform:translate(-50%,-140%)}}
  .sx .coin{width:34px;height:34px;border-radius:50%;flex:none}`;

  const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const NAV = [
    ["home", "Home", '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/>'],
    ["reels", "Reels", '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="m10 9 5 3-5 3Z"/>'],
    ["post", "Post", '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M12 8v8M8 12h8"/>'],
    ["wallet", "Crypto", '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M16 12.5h2M6 6l10-2.5V6"/>'],
    ["chat", "Chat", '<path d="M21 11.5a8.5 8 0 0 1-12.5 7L3 20l1.6-4.6A8 8 0 1 1 21 11.5Z"/>'],
    ["profile", "Profile", '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>'],
  ];

  function select(tab) { document.querySelectorAll("#sxNav button").forEach((b) => b.classList.toggle("sel", b.dataset.nav === tab)); }
  function stopChat() { clearTimeout(timer); timer = null; peer = null; fullScreen(false); }
  // An open conversation takes the whole screen, with the message box at the bottom.
  function fullScreen(on) {
    const home = q("#sxHome");
    if (!home) return;
    home.classList.toggle("chatting", on);
    home.style.height = home.style.bottom = "";
    const nav = q("#sxNav");
    if (on) { nav.style.display = "none"; fit(); }
    else if (s.me()) nav.style.display = "flex";
  }
  // Keep the message box above the phone keyboard.
  function fit() {
    const home = q("#sxHome"), vv = window.visualViewport;
    if (!vv || !home.classList.contains("chatting")) return;
    home.style.height = `${vv.height}px`;
    home.style.bottom = "auto";
    window.scrollTo(0, 0);
    const thread = q("#sxThread");
    if (thread) thread.scrollTop = thread.scrollHeight;
  }

  async function nav(tab) {
    if (!s.me()) return;
    stopChat(); s.closeModal();
    window.NCTOReels.close();
    if (tab === "reels") { select(tab); s.show("home"); return window.NCTOReels.show(); }
    if (tab === "home") { select(tab); return s.goHome(); }
    if (tab === "profile") { select(tab); return s.goProfile(); }
    if (tab === "post") { select("home"); return s.compose(); }
    if (!s.requireProfile()) return;
    select(tab);
    s.show("home");
    return tab === "wallet" ? openWallet() : openChats();
  }

  /* ---------- Wallet ---------- */
  async function loadPrices() {
    try {
      const ids = Object.values(COINS).map((c) => c[1]).join(",");
      const r = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`);
      if (!r.ok) return;
      const j = await r.json();
      for (const [k, [, id]] of Object.entries(COINS)) if (j[id]?.usd > 0) prices[k] = j[id].usd;
    } catch (e) { console.warn("Price feed unavailable", e); }
  }

  const page = (html) => { s.page(html); };
  const coinIcon = (k) => (k === "ncto" ? `<img src="coins/native.png" alt="" width="18" height="18" style="border-radius:50%">` : k === "usdt" || Object.hasOwn(COINS, k) ? `<img src="coins/${k}.svg" alt="" width="18" height="18">` : "");

  async function openWallet() {
    page(`<div class="card muted">Loading your wallet…</div>`);
    const sb = s.sb();
    const [w, h, t] = await Promise.all([
      sb.rpc("ensure_wallet"),
      sb.from("holdings").select("coin,amount").eq("user_id", s.me().id),
      sb.from("transfers").select("*").order("created_at", { ascending: false }).limit(20),
      loadPrices(),
    ]);
    if (s.fail(w.error) || s.fail(h.error) || s.fail(t.error)) return page(`<div class="card">Wallet is not ready. Run update3_setup.sql in Supabase.</div>`);
    s.applyWallet(w.data);
    const held = Object.fromEntries((h.data || []).map((x) => [x.coin, Number(x.amount)]));
    const people = await s.profilesById((t.data || []).flatMap((x) => [x.sender_id, x.recipient_id]));
    const total = Number(w.data.usdt) + Number(w.data.ncto) * s.nctoPrice() + Object.keys(COINS).reduce((a, k) => a + (held[k] || 0) * (prices[k] || 0), 0);
    const row = (code, name, logo, amount, price) => `<div class="row between" style="margin-top:10px"><div class="row"><img class="coin" src="${logo}" alt="${code}"><span><b>${name}</b><br><span class="muted">${price ? "$" + num(price, 4) : "price unavailable"}</span></span></div><div style="text-align:right"><b>${num(amount)}</b><br><span class="muted">${price ? "$" + num(amount * price, 2) : ""}</span></div></div>`;
    const options = (list) => list.map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
    const others = Object.entries(COINS).map(([k, c]) => [k, c[0]]);
    page(`<div class="card" style="text-align:center"><div class="muted">Practice balance (not real money)</div><div style="font-size:32px;font-weight:700">$${num(total, 2)}</div></div>
      <div class="card">${row("USDT", "Tether", "coins/usdt.svg", w.data.usdt, 1)}${row("$Native", "Native", "coins/native.png", w.data.ncto, s.nctoPrice())}
        ${Object.entries(COINS).map(([k, c]) => row(k.toUpperCase(), c[0], `coins/${k}.svg`, held[k] || 0, prices[k])).join("")}
        <button class="ghost" data-x="terminal" style="width:100%;margin-top:14px">Open $Native trading terminal</button></div>
      <form class="card" data-xform="trade"><b>Buy or sell coins</b>
        <select name="coin" style="margin-top:8px">${options(others)}</select>
        <input name="usd" inputmode="decimal" placeholder="Amount in USDT" required style="margin-top:8px">
        <div class="row" style="margin-top:8px"><button class="btn" name="side" value="buy" style="flex:1">Buy</button><button class="ghost" name="side" value="sell" style="flex:1">Sell</button></div></form>
      <form class="card" data-xform="send"><b>Send coins</b>
        <div class="muted" style="margin-top:4px">These are practice coins with no cash value. Never pay money for them.</div>
        <input name="email" type="email" placeholder="Their sign-up email" required style="margin-top:8px">
        <select name="coin" style="margin-top:8px">${options([["usdt", "USDT"], ["ncto", "$Native"], ...others])}</select>
        <input name="amount" inputmode="decimal" placeholder="How many coins" required style="margin-top:8px">
        <button class="btn" style="width:100%;margin-top:8px">Send</button></form>
      <div class="card"><b>History</b>${(t.data || []).map((x) => {
        const out = x.sender_id === s.me().id, other = people.get(out ? x.recipient_id : x.sender_id);
        return `<div class="row between" style="margin-top:8px"><span>${out ? "Sent to" : "From"} @${s.esc(other?.handle || "member")}${s.badge(other?.id)}</span><b class="row" style="color:${out ? "#fb7185" : "#34d399"}">${out ? "−" : "+"}${num(x.amount, 8)} ${x.coin === "ncto" ? "$Native" : s.esc(x.coin.toUpperCase())} ${coinIcon(x.coin)}</b></div>`;
      }).join("") || `<div class="muted">Nothing yet.</div>`}</div>`);
  }

  let busy = false;
  async function walletSubmit(form, side) {
    if (busy) return;
    const coin = form.coin.value, sb = s.sb();
    let res;
    if (form.dataset.xform === "trade") {
      const usd = Number(form.usd.value);
      if (!(usd > 0)) return s.toast("Enter an amount");
      await loadPrices();
      if (!prices[coin]) return s.toast("Price unavailable. Try again shortly.");
      busy = true;
      res = await sb.rpc("trade", { p_coin: coin, p_side: side, p_qty: Number((usd / prices[coin]).toFixed(8)), p_price: prices[coin] });
    } else {
      const amount = Number(form.amount.value), email = form.email.value.trim();
      if (!(amount > 0)) return s.toast("Enter an amount");
      if (!confirm(`Send ${amount} ${coin === "ncto" ? "$Native" : coin.toUpperCase()} to ${email}?`)) return;
      busy = true;
      res = await sb.rpc("send_coins", { p_email: email, p_coin: coin, p_amount: amount });
      if (!res.error && res.data !== "ok") res = { error: { message: res.data || "Not sent" } };
    }
    busy = false;
    if (s.fail(res.error)) return;
    s.toast(form.dataset.xform === "send" ? "Sent" : "Done", "buy");
    openWallet();
  }

  /* ---------- Encrypted chat: ECDH P-256 + AES-GCM, in the browser ---------- */
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (buf) => { let out = ""; new Uint8Array(buf).forEach((b) => (out += String.fromCharCode(b))); return btoa(out); };
  const un64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

  function idb(mode, fn) {
    return new Promise((ok) => {
      const open = indexedDB.open("ncto_chat", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("keys");
      open.onerror = () => ok(null);
      open.onsuccess = () => {
        const req = fn(open.result.transaction("keys", mode).objectStore("keys"));
        req.onsuccess = () => ok(req.result); req.onerror = () => ok(null);
      };
    });
  }
  const clock = (d) => new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  function dayLabel(d) {
    const date = new Date(d), today = new Date(), yesterday = new Date(Date.now() - 86400000);
    if (date.toDateString() === today.toDateString()) return "Today";
    if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
    return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }
  async function sharedKey(jwk) {
    const theirs = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return crypto.subtle.deriveKey({ name: "ECDH", public: theirs }, myKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function decrypt(m, key) {
    try {
      return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(m.iv), additionalData: enc.encode(m.sender_id + m.recipient_id) }, key, un64(m.ciphertext)));
    } catch (e) { return null; }
  }
  const REEL = /^reel:([0-9a-f-]{1,36}|[a-z0-9]{1,12})$/i;
  const messageHtml = (text) => {
    const reel = REEL.exec(text);
    return reel ? `<button class="ghost" data-x="reel" data-id="${s.esc(reel[1])}">▶ Watch reel</button>` : s.esc(text);
  };

  // Sends a message from outside the chat screen (used by reel sharing).
  async function sendTo(id, text) {
    const me = s.me().id, sb = s.sb();
    const [own, theirs] = await Promise.all([
      sb.from("chat_keys").select("public_key").eq("user_id", me).maybeSingle(),
      sb.from("chat_keys").select("public_key").eq("user_id", id).maybeSingle(),
    ]);
    if (s.fail(own.error) || s.fail(theirs.error)) return false;
    const saved = own.data && (await idb("readonly", (st) => st.get(me)));
    if (!saved || saved.x !== own.data.public_key.x) { s.toast("Open the Chat tab and unlock your chats first"); return false; }
    if (!theirs.data) { s.toast("They have not turned on chat yet"); return false; }
    myKey = saved.key; myKeyOwner = me;
    const key = await sharedKey(theirs.data.public_key), iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(me + id) }, key, enc.encode(text));
    const { error } = await sb.from("dm").insert({ sender_id: me, recipient_id: id, iv: b64(iv), ciphertext: b64(cipher) });
    return !s.fail(error);
  }

  const pairOf = (other) => { const [a, b] = [s.me().id, other].sort(); return { a, b }; };

  /* ---------- New-message watcher: badge, pop-up, chat list ---------- */
  function badge(n) {
    const button = q('#sxNav [data-nav="chat"]');
    button.querySelector(".badge")?.remove();
    if (n) button.insertAdjacentHTML("beforeend", `<span class="badge">${n > 99 ? "99+" : n}</span>`);
    document.title = document.title.replace(/^\(\d+\+?\) /, "");
    if (n) document.title = `(${n}) ${document.title}`;
  }

  async function check() {
    const me = s.me();
    if (!me) return;
    const { data, error } = await s.sb().from("dm").select("*").eq("recipient_id", me.id).is("read_at", null).order("created_at", { ascending: false }).limit(200);
    if (error || s.me()?.id !== me.id) return;
    // The open conversation is about to be marked as seen, so don't count it.
    const open = peer && document.visibilityState === "visible" ? peer.id : null;
    const unread = data.filter((m) => m.sender_id !== open);
    badge(unread.length);
    const fresh = known ? unread.filter((m) => !known.has(m.id)) : [];
    const first = !known;
    known = new Set([...(known || []), ...data.map((m) => m.id)]);
    if (fresh.length) pop(fresh[0], fresh.length);
    if ((fresh.length || first) && q("#sxChatList")) openChats();
  }

  async function pop(m, count) {
    const [people, k] = await Promise.all([s.profilesById([m.sender_id]), s.sb().from("chat_keys").select("public_key").eq("user_id", m.sender_id).maybeSingle()]);
    const p = people.get(m.sender_id) || { display_name: "Member" };
    let text = null;
    if (myKey && k.data) text = await decrypt(m, await sharedKey(k.data.public_key));
    const box = q("#sxPop");
    box.dataset.id = m.sender_id;
    box.innerHTML = `<div class="row">${s.avatar(p)}<span style="min-width:0"><b>${s.esc(p.display_name)}</b>${s.badge(m.sender_id)}${count > 1 ? ` <span class="badge">${count}</span>` : ""}<br>${s.esc(!text ? "🔒 Sent you a message" : REEL.test(text) ? "🎬 Sent you a reel" : text.slice(0, 80))}</span></div>`;
    box.style.display = "block";
    navigator.vibrate?.(150);
    clearTimeout(box.hideTimer);
    box.hideTimer = setTimeout(() => (box.style.display = "none"), 6000);
  }

  const importPrivate = (jwk) => crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"]);
  async function lockKey(pass, salt) {
    const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  // Keeps the unlocked key on this device, tied to the public key it belongs to.
  async function remember(key, pub) { myKey = key; myKeyOwner = s.me().id; await idb("readwrite", (st) => st.put({ key, x: pub.x }, myKeyOwner)); }

  async function unlocked() {
    const sb = s.sb(), id = s.me().id;
    const { data, error } = await sb.from("chat_keys").select("public_key").eq("user_id", id).maybeSingle();
    if (s.fail(error)) return false;
    if (data) {
      const saved = await idb("readonly", (st) => st.get(id));
      if (saved && saved.x === data.public_key.x) { myKey = saved.key; myKeyOwner = id; return true; }
    }
    page(`<form class="card" data-xform="${data ? "unlock" : "newkey"}"><b>🔒 ${data ? "Unlock your chats" : "Set a chat password"}</b>
      <div class="muted" style="margin:6px 0">${data ? "Enter the chat password you created." : "At least 8 characters. It protects your messages and cannot be recovered, so save it somewhere safe."}</div>
      <input name="pass" type="password" minlength="8" required placeholder="Chat password">
      <button class="btn" style="width:100%;margin-top:8px">${data ? "Unlock" : "Turn on encrypted chat"}</button>
      ${data ? `<button type="button" class="muted" data-x="reset" style="margin-top:10px">Forgot it? Start over (old messages become unreadable)</button>` : ""}</form>`);
    return false;
  }

  async function createKeys(pass) {
    const sb = s.sb(), id = s.me().id;
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    const priv = await crypto.subtle.exportKey("jwk", pair.privateKey), pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lockKey(pass, salt), enc.encode(JSON.stringify(priv)));
    let r = await sb.from("chat_private").upsert({ user_id: id, salt: b64(salt), iv: b64(iv), wrapped: b64(wrapped) });
    if (s.fail(r.error)) return;
    r = await sb.from("chat_keys").upsert({ user_id: id, public_key: pub });
    if (s.fail(r.error)) return;
    await remember(await importPrivate(priv), pub);
    openChats();
  }

  async function unlock(pass) {
    const sb = s.sb(), id = s.me().id;
    const [a, b] = await Promise.all([sb.from("chat_private").select("*").eq("user_id", id).maybeSingle(), sb.from("chat_keys").select("public_key").eq("user_id", id).maybeSingle()]);
    if (s.fail(a.error) || s.fail(b.error) || !a.data) return;
    let jwk;
    try {
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(a.data.iv) }, await lockKey(pass, un64(a.data.salt)), un64(a.data.wrapped));
      jwk = JSON.parse(dec.decode(plain));
    } catch (e) { return s.toast("Wrong chat password"); }
    await remember(await importPrivate(jwk), b.data.public_key);
    openChats();
  }

  async function openChats() {
    stopChat();
    if (!(await unlocked())) return;
    const sb = s.sb(), id = s.me().id;
    const { data, error } = await sb.from("dm").select("sender_id,recipient_id,created_at,read_at").order("created_at", { ascending: false }).limit(200);
    if (s.fail(error)) return;
    const last = new Map(), unread = {};
    data.forEach((m) => {
      const other = m.sender_id === id ? m.recipient_id : m.sender_id;
      if (!last.has(other)) last.set(other, m.created_at);
      if (m.recipient_id === id && !m.read_at) unread[other] = (unread[other] || 0) + 1;
    });
    const ids = [...new Set([...last.keys(), ...s.following()])];
    const people = await s.profilesById(ids);
    const when = (d) => (dayLabel(d) === "Today" ? clock(d) : dayLabel(d));
    page(`<div class="card" id="sxChatList"><b>Messages</b><div class="muted">🔒 End-to-end encrypted</div></div>
      ${ids.map((x) => { const p = people.get(x); return p ? `<button class="row between card" style="width:100%" data-x="thread" data-id="${s.esc(x)}"><span class="row">${s.avatar(p)}<span style="text-align:left"><b>${s.esc(p.display_name)}</b>${s.badge(x)}<br><span class="muted">@${s.esc(p.handle)}</span></span></span><span style="text-align:right"><span class="muted">${last.has(x) ? s.esc(when(last.get(x))) : ""}</span><br>${unread[x] ? `<span class="badge">${unread[x]}</span>` : ""}</span></button>` : ""; }).join("") || `<div class="card muted">Follow someone, or open their profile and tap Message.</div>`}`);
  }

  function applyTheme(name) {
    const box = q("#sxThread");
    if (!box) return;
    const [, , dark, mid] = s.themeOf(name);
    box.style.setProperty("--mine", mid);
    box.style.setProperty("--chat", `linear-gradient(160deg,${dark}cc,rgba(0,0,0,.25))`);
  }

  async function openThread(id) {
    stopChat(); select("chat"); s.closeModal(); s.show("home");
    q("#sxPop").style.display = "none";
    if (!(await unlocked())) return;
    const sb = s.sb();
    const [k, people] = await Promise.all([sb.from("chat_keys").select("public_key").eq("user_id", id).maybeSingle(), s.profilesById([id])]);
    const p = people.get(id) || { display_name: "Member", handle: "member" };
    if (s.fail(k.error)) return;
    if (!k.data) return page(`<div class="card">${s.esc(p.display_name)} has not turned on chat yet. Ask them to open the Chat tab once.</div>`);
    const t = (peer = { id, key: await sharedKey(k.data.public_key), seen: "", count: 0, typedAt: 0 });
    page(`<div class="card row between"><span class="row"><button class="ghost" data-x="chats">←</button>${s.avatar(p)}<span><b>${s.esc(p.display_name)}</b>${s.badge(id)}<br><span class="muted">🔒 End-to-end encrypted</span></span></span><button class="ghost" data-x="designs" aria-label="Chat design">🎨</button></div>
      <div class="card" id="sxDesigns" style="display:none">Design for this chat<div class="row" style="flex-wrap:wrap;margin-top:8px">${Object.entries(s.themes).map(([key, [label, accent, , mid]]) => `<button class="ghost" data-x="design" data-id="${key}" style="background:${mid};border-color:${accent}">${label}</button>`).join("")}</div></div>
      <div id="sxThread"><div id="sxMsgs"></div><div id="sxTyping"></div></div>
      <form class="row card" data-xform="message"><input name="text" maxlength="1000" placeholder="Message…" autocomplete="off" required><button class="btn">Send</button></form>`);
    fullScreen(true);
    await tick();
    const loop = async () => { if (peer !== t) return; await tick(); timer = setTimeout(loop, 2000); };
    if (peer === t) timer = setTimeout(loop, 2000);
  }

  // One round of the open conversation: messages, receipts, typing and design.
  async function tick() {
    const t = peer;
    if (!t || !q("#sxMsgs") || !s.me()) return stopChat();
    const sb = s.sb(), pair = pairOf(t.id);
    const [, typing, design] = await Promise.all([
      loadMessages(),
      sb.rpc("peer_typing", { p_peer: t.id }),
      sb.from("chat_themes").select("theme").eq("a", pair.a).eq("b", pair.b).maybeSingle(),
    ]);
    if (peer !== t || !q("#sxTyping")) return;
    q("#sxTyping").textContent = typing.data === true ? "typing…" : "";
    applyTheme(design.data?.theme);
  }

  async function loadMessages() {
    const t = peer, box = q("#sxMsgs");
    if (!t || !box || !s.me()) return;
    const me = s.me().id;
    const { data, error } = await s.sb().from("dm").select("*").in("sender_id", [me, t.id]).in("recipient_id", [me, t.id]).order("created_at", { ascending: false }).limit(100);
    if (error || peer !== t) return;
    if (document.visibilityState === "visible" && data.some((m) => m.recipient_id === me && !m.read_at)) s.sb().rpc("mark_read", { p_sender: t.id }).then(() => check());
    const stamp = data.map((m) => m.id + (m.read_at ? "r" : "")).join();
    if (stamp === t.seen && box.innerHTML) return;
    t.seen = stamp;
    const list = data.reverse();
    let day = "";
    const out = await Promise.all(list.map(async (m) => ({ m, text: (await decrypt(m, t.key)) ?? "🔒 Can't decrypt this message" })));
    if (peer !== t) return;
    box.innerHTML = out.map(({ m, text }) => {
      const label = dayLabel(m.created_at), separator = label !== day ? `<div class="day">${s.esc((day = label))}</div>` : "";
      const mine = m.sender_id === me;
      return `${separator}<div class="msg ${mine ? "me" : ""}">${messageHtml(text)}<span class="stamp">${clock(m.created_at)}${mine ? (m.read_at ? " · ✓✓ Seen" : " · ✓ Sent") : ""}</span></div>`;
    }).join("") || `<div class="muted" style="text-align:center;padding-top:20px">Say hello.</div>`;
    // Scroll down for new messages only, not when a receipt changes.
    if (list.length !== t.count) q("#sxThread").scrollTop = q("#sxThread").scrollHeight;
    t.count = list.length;
  }

  async function sendMessage(form) {
    const t = peer, text = form.text.value.trim();
    if (!t || !text) return;
    const me = s.me().id, iv = crypto.getRandomValues(new Uint8Array(12));
    form.reset();
    q("#sxMsgs").insertAdjacentHTML("beforeend", `<div class="msg me">${s.esc(text)}<span class="stamp">Sending…</span></div>`);
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(me + t.id) }, t.key, enc.encode(text));
    const { error } = await s.sb().from("dm").insert({ sender_id: me, recipient_id: t.id, iv: b64(iv), ciphertext: b64(cipher) });
    t.seen = ""; t.typedAt = 0;
    if (s.fail(error)) form.text.value = text;
    else s.sb().rpc("set_typing", { p_peer: t.id, p_on: false }).then(() => {});
    loadMessages();
  }

  function init(api) {
    s = api;
    document.head.insertAdjacentHTML("beforeend", `<style>${CSS}</style>`);
    document.body.insertAdjacentHTML("beforeend", `<nav id="sxNav" class="sx" style="display:none">${NAV.map(([k, label, d]) => `<button data-nav="${k}">${icon(d)}${label}</button>`).join("")}</nav>`);
    document.body.insertAdjacentHTML("beforeend", `<button id="sxPop" class="sx"></button>`);
    window.visualViewport?.addEventListener("resize", fit);
    q("#sxPop").addEventListener("click", (e) => { const id = e.currentTarget.dataset.id; if (s.requireProfile()) openThread(id); });
    document.addEventListener("input", (e) => {
      const t = peer;
      if (!t || e.target.closest("form")?.dataset.xform !== "message" || Date.now() - t.typedAt < 2000) return;
      t.typedAt = Date.now();
      s.sb().rpc("set_typing", { p_peer: t.id, p_on: Boolean(e.target.value) }).then(() => {});
    });
    q("#sxNav").addEventListener("click", (e) => { const b = e.target.closest("[data-nav]"); if (b) nav(b.dataset.nav); });
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-x]");
      if (!el) return;
      const a = el.dataset.x;
      if (a === "terminal") { stopChat(); s.show("wallet"); }
      else if (a === "chats") openChats();
      else if (a === "reel") { stopChat(); select("reels"); window.NCTOReels.show(el.dataset.id); }
      else if (a === "thread") openThread(el.dataset.id);
      else if (a === "designs") q("#sxDesigns").style.display = q("#sxDesigns").style.display === "none" ? "block" : "none";
      else if (a === "design" && peer) {
        applyTheme(el.dataset.id);
        q("#sxDesigns").style.display = "none";
        s.sb().from("chat_themes").upsert({ ...pairOf(peer.id), theme: el.dataset.id }).then((r) => s.fail(r.error));
      }
      else if (a === "reset" && confirm("Old messages will become unreadable. Continue?")) {
        page(`<form class="card" data-xform="newkey"><b>New chat password</b><input name="pass" type="password" minlength="8" required style="margin-top:8px"><button class="btn" style="width:100%;margin-top:8px">Save</button></form>`);
      }
    });
    document.addEventListener("submit", (e) => {
      const f = e.target, kind = f.dataset.xform;
      if (!kind) return;
      e.preventDefault();
      if (kind === "trade" || kind === "send") walletSubmit(f, e.submitter?.value || "buy");
      else if (kind === "newkey") createKeys(f.pass.value);
      else if (kind === "unlock") unlock(f.pass.value);
      else if (kind === "message") sendMessage(f);
    });
  }

  function userChanged(user) {
    stopChat();
    if (!user) q("#sxNav").style.display = "none";
    clearInterval(watch); known = null; badge(0);
    q("#sxPop").style.display = "none";
    if (user) { watch = setInterval(check, 4000); setTimeout(check, 500); }
    if (!user || user.id !== myKeyOwner) myKey = null;
    // Signed out: forget the unlocked chat key on this device.
    if (!user) idb("readwrite", (st) => st.clear());
    q("#sxNav").style.display = user ? "flex" : "none";
    select("home");
  }

  window.NCTOExtras = { init, userChanged, openThread, sendTo, openWallet: () => nav("wallet"), leave: stopChat };
})();
