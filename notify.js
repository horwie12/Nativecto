/* $Native notifications: bell, list, pop-ups and phone notifications. */
(function () {
  "use strict";
  let s, timer = null, unread = 0, seen = null;
  const q = (x) => document.querySelector(x);
  const TEXT = { like: "liked your post", comment: "commented on your post", message: "sent you a message", story: "added to their story" };
  const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const iPhone = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = () => navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;

  function status() {
    if (!supported()) return iPhone() && !installed() ? "Add $Native to your Home Screen first (Share → Add to Home Screen)" : "This browser can't show notifications";
    if (Notification.permission === "denied") return "Blocked. Allow them in your phone's settings";
    return Notification.permission === "granted" ? "On" : "Tap to turn on";
  }

  function paint() {
    const dot = q(".sx-bell span");
    if (dot) dot.textContent = unread ? (unread > 99 ? "99+" : unread) : "";
  }

  const fromBase64 = (v) => Uint8Array.from(atob(v.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

  // Registers this device so the server can reach it while the site is closed.
  async function subscribe() {
    await navigator.serviceWorker.register("sw.js");
    const reg = await navigator.serviceWorker.ready;
    const res = await fetch(`${window.NCTO_AUTH_CONFIG.supabaseUrl}/functions/v1/push`).catch(() => null);
    if (!res?.ok) return false;
    const { publicKey } = await res.json();
    const key = fromBase64(publicKey);
    let sub = await reg.pushManager.getSubscription();
    // A subscription made with another key can never be delivered to.
    const old = sub?.options?.applicationServerKey;
    if (sub && old && new Uint8Array(old).join() !== key.join()) { await sub.unsubscribe(); sub = null; }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint, keys } = sub.toJSON();
    const { error } = await s.sb().rpc("save_push", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
    if (error) console.warn(error);
    return !error;
  }

  async function enable() {
    if (!supported()) return s.toast(status());
    const answer = await Notification.requestPermission();
    if (answer !== "granted") return s.toast("Notifications were not allowed");
    let ok = false;
    try { ok = await subscribe(); } catch (e) { console.warn(e); }
    s.toast(ok ? "Notifications are on" : "Allowed, but alerts while the app is closed are not set up yet", ok ? "buy" : undefined);
    card();
  }

  // A one-time invitation on the home screen.
  function card() {
    q("#sxAskNotify")?.remove();
    if (!s.me() || !supported() || Notification.permission !== "default") return;
    let hidden = false;
    try { hidden = localStorage.getItem("native_ask") === "no"; } catch (e) {}
    if (hidden) return;
    document.body.insertAdjacentHTML("beforeend", `<div id="sxAskNotify" class="sx"><b>🔔 Turn on notifications</b><div class="muted">Messages, likes, comments and new stories</div><div class="row" style="margin-top:8px"><button class="btn" data-n="allow" style="flex:1">Allow</button><button class="ghost" data-n="later">Not now</button></div></div>`);
  }

  async function check() {
    const me = s.me();
    if (!me) return;
    const { data, error } = await s.sb().from("notifications").select("*").eq("user_id", me.id).is("read_at", null).order("created_at", { ascending: false }).limit(100);
    if (error || s.me()?.id !== me.id) return;
    unread = data.length;
    paint();
    // Messages already have their own pop-up.
    const fresh = seen ? data.filter((n) => !seen.has(n.id) && n.kind !== "message") : [];
    seen = new Set([...(seen || []), ...data.map((n) => n.id)]);
    if (fresh.length && document.visibilityState === "visible") pop(fresh[0]);
  }

  async function pop(n) {
    const people = await s.profilesById([n.actor_id]);
    const name = people.get(n.actor_id)?.display_name || "Someone";
    q("#sxNote")?.remove();
    document.body.insertAdjacentHTML("beforeend", `<button id="sxNote" class="sx" data-n="go" data-kind="${s.esc(n.kind)}" data-actor="${s.esc(n.actor_id)}" data-post="${s.esc(n.post_id || "")}">🔔 <b>${s.esc(name)}</b> ${TEXT[n.kind] || ""}</button>`);
    const box = q("#sxNote");
    setTimeout(() => box.remove(), 6000);
  }

  function go(kind, actor, post) {
    s.closeModal();
    if (kind === "message") return s.openChat(actor);
    if (kind === "story") return s.openStory(actor);
    if (post) return s.openPost(post);
  }

  async function open() {
    const me = s.me();
    if (!me) return;
    const { data, error } = await s.sb().from("notifications").select("*").eq("user_id", me.id).order("created_at", { ascending: false }).limit(50);
    if (error) return s.toast(/does not exist|schema cache/i.test(error.message) ? "Run update8_notifications.sql in Supabase first" : error.message);
    const people = await s.profilesById(data.map((n) => n.actor_id));
    s.showModal(`<div class="row between"><h2 style="margin:0;font-size:18px">Notifications</h2><button class="ghost" data-act="close">Close</button></div>
      ${supported() && Notification.permission === "default" ? `<button class="btn" data-n="allow" style="width:100%;margin-top:10px">Allow notifications</button>` : ""}
      ${data.map((n) => { const p = people.get(n.actor_id) || { display_name: "Member" }; return `<button class="row card" style="width:100%;text-align:left${n.read_at ? "" : ";border-color:#22d3ee"}" data-n="go" data-kind="${s.esc(n.kind)}" data-actor="${s.esc(n.actor_id)}" data-post="${s.esc(n.post_id || "")}">${s.avatar(p)}<span><b>${s.esc(p.display_name)}</b>${s.badge(n.actor_id)} ${TEXT[n.kind] || ""}<br><span class="muted">${s.ago(n.created_at)}</span></span></button>`; }).join("") || `<div class="card muted">Nothing yet.</div>`}`);
    await s.sb().from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", me.id).is("read_at", null);
    unread = 0; paint();
  }

  // Opens what a tapped phone notification points to.
  function openFromLink(search) {
    const found = /^\?n=(message|story|like|comment):([0-9a-f-]{36})$/i.exec(search || "");
    if (!found) return;
    history.replaceState(null, "", location.pathname);
    const [, kind, id] = found;
    go(kind, id, id);
  }

  function userChanged(user) {
    clearInterval(timer); seen = null; unread = 0; paint();
    q("#sxNote")?.remove(); q("#sxAskNotify")?.remove();
    // Signed out: this device must stop receiving that account's notifications.
    if (!user) return void navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).then((sub) => sub?.unsubscribe()).catch(() => {});
    timer = setInterval(check, 8000);
    setTimeout(check, 600);
    setTimeout(card, 5000);
    if (supported() && Notification.permission === "granted") subscribe().catch((e) => console.warn(e));
  }

  function init(api) {
    s = api;
    document.head.insertAdjacentHTML("beforeend", `<style>
      #sxNote,#sxAskNotify{position:fixed;left:50%;transform:translateX(-50%);width:min(520px,92vw);box-sizing:border-box;border-radius:20px;background:rgba(30,41,59,.95)!important;border:1px solid rgba(255,255,255,.2)!important;box-shadow:0 12px 40px rgba(0,0,0,.6);padding:14px 16px!important;text-align:left}
      #sxNote{top:calc(12px + env(safe-area-inset-top));z-index:62}
      #sxAskNotify{bottom:calc(92px + env(safe-area-inset-bottom));z-index:42}</style>`);
    navigator.serviceWorker?.addEventListener("message", (e) => openFromLink(e.data?.link));
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-n]");
      if (!el) return;
      const a = el.dataset.n;
      if (a === "allow") { q("#sxAskNotify")?.remove(); enable(); s.closeModal(); }
      else if (a === "later") { try { localStorage.setItem("native_ask", "no"); } catch (err) {} q("#sxAskNotify").remove(); }
      else { el.id === "sxNote" && el.remove(); go(el.dataset.kind, el.dataset.actor, el.dataset.post); }
    });
  }

  window.NCTONotify = { init, userChanged, open, enable, status, paint, openFromLink };
})();
