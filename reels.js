/* NativeCTO reels (full-screen video feed) and user search. */
(function () {
  "use strict";
  let s, observer = null, muted = true, open = 0, searchTimer = null, searchSeq = 0;
  const q = (x) => document.querySelector(x);
  const url = (u) => (/^https:\/\//.test(u || "") ? s.esc(u) : "");
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON = {
    like: '<path d="M12 20s-8.5-5-8.5-11A4.7 4.7 0 0 1 12 6.2 4.7 4.7 0 0 1 20.5 9c0 6-8.5 11-8.5 11Z"/>',
    comment: '<path d="M21 11.5a8.5 8 0 0 1-12.5 7L3 20l1.6-4.6A8 8 0 1 1 21 11.5Z"/>',
    share: '<path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5 21 3Z"/>',
  };

  const CSS = `
  #sxReels{position:fixed;inset:0;z-index:38;background:#000;display:none;overflow-y:auto;scroll-snap-type:y mandatory;overscroll-behavior:contain}
  #sxReels .reel{position:relative;height:100%;scroll-snap-align:start;scroll-snap-stop:always;overflow:hidden}
  #sxReels video{width:100%;height:100%;object-fit:contain;background:#000}
  #sxReels .side{position:absolute;right:10px;bottom:110px;display:flex;flex-direction:column;align-items:center;gap:18px;text-shadow:0 1px 4px #000}
  #sxReels .side button{display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12px}
  #sxReels .side svg{width:30px;height:30px;filter:drop-shadow(0 1px 3px #000)}#sxReels .side .on{color:#fb7185}#sxReels .side .on svg{fill:currentColor}
  #sxReels .info{position:absolute;left:12px;right:74px;bottom:100px;text-shadow:0 1px 4px #000;overflow-wrap:anywhere}
  #sxReels .bar{position:fixed;top:calc(10px + env(safe-area-inset-top));left:12px;right:12px;z-index:2;display:flex;justify-content:space-between;align-items:center}
  #sxSheet{position:fixed;left:0;right:0;bottom:0;z-index:72;max-height:70vh;overflow-y:auto;display:none;background:#0b1018;border-radius:24px 24px 0 0;border-top:1px solid rgba(255,255,255,.18);padding:16px 16px calc(16px + env(safe-area-inset-bottom));box-shadow:0 -12px 40px rgba(0,0,0,.6)}
  .sx .search{display:flex;gap:8px;margin-top:4px}
  #sxResults .card{width:100%}`;

  /* ---------- Reels ---------- */
  function close() {
    open++;
    observer?.disconnect();
    const box = q("#sxReels");
    box.style.display = "none";
    box.innerHTML = "";
    closeSheet();
  }
  function closeSheet() { const sheet = q("#sxSheet"); sheet.style.display = "none"; sheet.innerHTML = ""; }

  async function show(startId) {
    const mine = ++open, sb = s.sb(), me = s.me();
    const box = q("#sxReels");
    const bar = `<div class="bar"><b style="font-size:18px">Reels</b><span class="row"><button class="ghost" data-r="sound">${muted ? "🔇 Sound off" : "🔊 Sound on"}</button><button class="ghost" data-r="close" aria-label="Close">✕</button></span></div>`;
    box.style.display = "block";
    box.innerHTML = `${bar}<div class="reel"></div>`;
    const { data, error } = await sb.from("posts").select("*").eq("media_type", "video").order("created_at", { ascending: false }).limit(30);
    if (s.fail(error) || mine !== open) return;
    let posts = data.filter((p) => !p.repost_of);
    if (startId) {
      // A shared reel opens first, even if it is older than the latest ones.
      const one = posts.find((p) => p.id === startId) || (await sb.from("posts").select("*").eq("id", startId).maybeSingle()).data;
      if (one?.media_type === "video") posts = [one, ...posts.filter((p) => p.id !== startId)];
      else s.toast("That video is no longer available");
    }
    if (mine !== open) return;
    if (!posts.length) { box.innerHTML = `${bar}<div class="reel" style="display:flex;align-items:center;justify-content:center">No videos yet. Post the first one!</div>`; return; }
    const ids = posts.map((p) => p.id);
    const [likes, comments, people] = await Promise.all([
      sb.from("post_likes").select("post_id,user_id").in("post_id", ids),
      sb.from("comments").select("post_id").in("post_id", ids),
      s.profilesById(posts.map((p) => p.author_id)),
    ]);
    if (mine !== open) return;
    box.innerHTML = bar + posts.map((p) => {
      const a = people.get(p.author_id) || { display_name: "Member", handle: "member" };
      const l = (likes.data || []).filter((x) => x.post_id === p.id);
      const liked = l.some((x) => x.user_id === me?.id);
      return `<section class="reel" data-id="${s.esc(p.id)}">
        <video loop playsinline preload="metadata" muted src="${url(p.media_url)}"></video>
        <div class="side">
          <button data-r="author" data-id="${s.esc(p.author_id)}" aria-label="Profile">${s.avatar(a)}</button>
          <button data-r="like" class="${liked ? "on" : ""}" aria-label="Like">${svg(ICON.like)}<span>${l.length}</span></button>
          <button data-r="comments" aria-label="Comments">${svg(ICON.comment)}<span>${(comments.data || []).filter((x) => x.post_id === p.id).length}</span></button>
          <button data-r="share" aria-label="Share">${svg(ICON.share)}<span>Share</span></button>
        </div>
        <div class="info"><b>@${s.esc(a.handle)}${s.badge(p.author_id)}</b><div>${s.esc(p.body)}</div></div></section>`;
    }).join("");
    box.scrollTop = 0;
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => entries.forEach((e) => {
      const v = e.target.querySelector("video");
      if (e.isIntersecting) { v.muted = muted; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }
      else v.pause();
    }), { root: box, threshold: 0.6 });
    box.querySelectorAll(".reel").forEach((r) => observer.observe(r));
  }

  async function like(button, id) {
    if (!s.requireProfile() || button.disabled) return;
    const me = s.me().id, on = button.classList.contains("on");
    button.disabled = true;
    const res = on ? await s.sb().from("post_likes").delete().eq("post_id", id).eq("user_id", me) : await s.sb().from("post_likes").insert({ post_id: id, user_id: me });
    button.disabled = false;
    if (s.fail(res.error)) return;
    button.classList.toggle("on", !on);
    const count = button.querySelector("span");
    count.textContent = Number(count.textContent) + (on ? -1 : 1);
  }

  async function comments(id) {
    const { data, error } = await s.sb().from("comments").select("*").eq("post_id", id).order("created_at", { ascending: true });
    if (s.fail(error)) return;
    const people = await s.profilesById(data.map((c) => c.author_id));
    const sheet = q("#sxSheet");
    sheet.style.display = "block";
    sheet.innerHTML = `<div class="row between"><b>${data.length} comments</b><button class="ghost" data-r="closesheet">✕</button></div>
      ${data.map((c) => `<div style="margin-top:10px"><b>${s.esc(people.get(c.author_id)?.display_name || "Member")}${s.badge(c.author_id)}</b> <span class="muted">${s.ago(c.created_at)}</span><div style="overflow-wrap:anywhere">${s.esc(c.body)}</div></div>`).join("") || `<div class="muted" style="margin-top:10px">Be the first to comment.</div>`}
      <form class="row" data-rform="comment" data-id="${s.esc(id)}" style="margin-top:12px"><input name="body" maxlength="300" placeholder="Add a comment…" required><button class="btn">Post</button></form>`;
  }

  /* ---------- Share inside NativeCTO ---------- */
  async function share(id) {
    if (!s.requireProfile()) return;
    const ids = [...s.following()];
    const sheet = q("#sxSheet");
    sheet.style.display = "block";
    sheet.innerHTML = `<div class="row between"><b>Send to</b><button class="ghost" data-r="closesheet">✕</button></div>
      <input data-find="share" data-post="${s.esc(id)}" placeholder="Search a name or @handle" autocapitalize="off" style="margin-top:10px">
      <div id="sxShareList"></div>
      <button class="ghost" data-r="outside" data-id="${s.esc(id)}" style="width:100%;margin-top:12px">Share outside NativeCTO</button>`;
    const people = await s.profilesById(ids);
    const list = q("#sxShareList");
    if (list && !list.dataset.searched) list.innerHTML = rows(ids.map((x) => people.get(x)).filter(Boolean), id) || `<div class="muted" style="margin-top:10px">Search for someone to send this to.</div>`;
  }
  const rows = (people, post) => people.map((p) => `<div class="row between card"><span class="row">${s.avatar(p)}<span><b>${s.esc(p.display_name)}</b>${s.badge(p.id)}<br><span class="muted">@${s.esc(p.handle)}</span></span></span><button class="btn" data-r="send" data-id="${s.esc(p.id)}" data-post="${s.esc(post)}">Send</button></div>`).join("");

  /* ---------- Search ---------- */
  async function findUsers(text) {
    // Keep letters, numbers, spaces and _ only, so nothing can change the filter.
    const term = text.replace(/^@/, "").replace(/[^\p{L}\p{N}_ ]/gu, "").trim().slice(0, 30);
    if (!term) return null;
    const like = `%${term.replace(/_/g, "\\_")}%`;
    const [a, b] = await Promise.all([
      s.sb().from("profiles").select("*").ilike("handle", like).limit(20),
      s.sb().from("profiles").select("*").ilike("display_name", like).limit(20),
    ]);
    if (s.fail(a.error) || s.fail(b.error)) return [];
    return [...new Map([...a.data, ...b.data].filter((p) => p.handle).map((p) => [p.id, p])).values()];
  }

  async function search(input) {
    const seq = ++searchSeq, sharing = input.dataset.find === "share";
    const people = await findUsers(input.value);
    const target = q(sharing ? "#sxShareList" : "#sxResults");
    if (seq !== searchSeq || !target) return;
    if (sharing) {
      target.dataset.searched = "1";
      target.innerHTML = rows((people || []).filter((p) => p.id !== s.me()?.id), input.dataset.post) || (people ? `<div class="muted" style="margin-top:10px">No user found.</div>` : "");
    } else {
      target.innerHTML = !people ? "" : people.map((p) => `<button class="row card" data-act="profile" data-id="${s.esc(p.id)}">${s.avatar(p)}<span style="text-align:left"><b>${s.esc(p.display_name)}</b>${s.badge(p.id)}<br><span class="muted">@${s.esc(p.handle)}</span></span></button>`).join("") || `<div class="card muted">No user found.</div>`;
    }
  }

  function init(api) {
    s = api;
    document.head.insertAdjacentHTML("beforeend", `<style>${CSS}</style>`);
    document.body.insertAdjacentHTML("beforeend", `<div id="sxReels" class="sx"></div><div id="sxSheet" class="sx"></div>`);
    document.addEventListener("input", (e) => {
      if (!e.target.dataset?.find) return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => search(e.target), 300);
    });
    document.addEventListener("submit", async (e) => {
      const f = e.target;
      if (f.dataset.rform !== "comment") return;
      e.preventDefault();
      const body = f.body.value.trim(), id = f.dataset.id;
      if (!body || !s.requireProfile()) return;
      const res = await s.sb().from("comments").insert({ post_id: id, author_id: s.me().id, body });
      if (s.fail(res.error)) return;
      const count = q(`#sxReels .reel[data-id="${CSS_ESCAPE(id)}"] [data-r="comments"] span`);
      if (count) count.textContent = Number(count.textContent) + 1;
      comments(id);
    });
    document.addEventListener("click", async (e) => {
      const el = e.target.closest("[data-r]");
      if (!el) {
        // Tapping the video pauses or resumes it.
        const v = e.target.closest("#sxReels video");
        if (v) v.paused ? v.play().catch(() => {}) : v.pause();
        return;
      }
      const a = el.dataset.r, reel = el.closest(".reel")?.dataset.id;
      if (a === "close") close();
      else if (a === "sound") {
        muted = !muted;
        el.textContent = muted ? "🔇 Sound off" : "🔊 Sound on";
        document.querySelectorAll("#sxReels video").forEach((v) => (v.muted = muted));
      }
      else if (a === "closesheet") closeSheet();
      else if (a === "author") { close(); s.openProfile(el.dataset.id); }
      else if (a === "like") like(el, reel);
      else if (a === "comments") comments(reel);
      else if (a === "share") share(reel);
      else if (a === "outside") {
        const link = `${location.origin}${location.pathname}?post=${el.dataset.id}`;
        if (navigator.share) navigator.share({ title: "NativeCTO", url: link }).catch(() => {});
        else navigator.clipboard.writeText(link).then(() => s.toast("Link copied"));
      }
      else if (a === "send") {
        el.disabled = true;
        const sent = await window.NCTOExtras.sendTo(el.dataset.id, `reel:${el.dataset.post}`);
        el.disabled = sent;
        if (sent) el.textContent = "Sent ✓";
      }
    });
  }
  const CSS_ESCAPE = (v) => String(v).replace(/["\\]/g, "");

  window.NCTOReels = { init, show, close };
})();
