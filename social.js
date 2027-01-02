/* $Native social layer: profiles, public timeline, likes, comments, reshares, follows. */
(function () {
  "use strict";
  let app, sb, me = null, myProfile = null, following = new Set();
  let filter = "all", screen = "home", viewing = null, openComments = new Set(), loadSeq = 0;

  const q = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let lastMessage = "";
  const toast = (m, t) => { lastMessage = m; app.showToast(m, t); };
  const ago = (d) => {
    const s = Math.max(0, (Date.now() - new Date(d)) / 1000);
    return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
  };
  const fail = (error) => { if (error) { console.error(error); toast(/does not exist|schema cache/i.test(error.message) ? "Run the latest setup SQL file in Supabase first" : error.message.replace(/NCTO(?![\w-])/g, () => "$Native")); } return Boolean(error); };

  const CSS = `
  .sx{font-family:'Space Grotesk',sans-serif;color:#e2e8f0;font-size:13px}
  .sx button{cursor:pointer;font:inherit;color:inherit;background:none;border:0;padding:0}
  .sx input,.sx textarea{width:100%;font:inherit;color:#fff;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.15);border-radius:12px;padding:9px 12px;outline:none;box-sizing:border-box}
  .sx input:focus,.sx textarea:focus{border-color:#22d3ee}
  .sx .btn{background:#22d3ee;color:#020617;font-weight:700;border-radius:999px;padding:7px 16px}
  .sx .ghost{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:999px;padding:6px 14px}
  .sx .row{display:flex;align-items:center;gap:8px}.sx .between{justify-content:space-between}
  .sx .card{background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:12px;margin-top:10px}
  .sx .av{width:38px;height:38px;flex:none;border-radius:50%;object-fit:cover;background:linear-gradient(135deg,#10b981,#0ea5e9);display:flex;align-items:center;justify-content:center;font-weight:700;color:#020617}
  .sx .av.big{width:84px;height:84px;font-size:30px;border:3px solid #22d3ee}
  .sx .muted{color:#94a3b8;font-size:11px;font-family:'JetBrains Mono',monospace}
  .sx .body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5;margin:8px 0}
  .sx .acts{gap:20px;color:#94a3b8;font-size:12px}.sx .on{color:#fb7185}.sx .shared{color:#34d399}
  .sx .tabs button{padding:5px 12px;border-radius:10px;color:#94a3b8}.sx .tabs button.sel{background:rgba(255,255,255,.15);color:#fff;font-weight:700}
  .sx .scroll{max-height:60vh;overflow-y:auto}
  .sx-modal{position:fixed;inset:0;z-index:45;background:rgba(0,0,0,.8);display:none;align-items:center;justify-content:center;padding:14px}
  .sx-modal>div{width:100%;max-width:520px;max-height:90vh;overflow-y:auto;background:#0b1018;border:1px solid rgba(255,255,255,.14);border-radius:26px;padding:18px}
  #sxHome{position:fixed;inset:0;z-index:30;overflow-y:auto;background:radial-gradient(900px 500px at 50% -10%,#0f2a33 0%,#050608 60%);display:none}
  #sxHome .wrap{max-width:620px;margin:0 auto;padding:0 12px 60px}
  #sxHome .top{position:sticky;top:0;z-index:2;display:flex;justify-content:space-between;align-items:center;padding:12px 0;background:rgba(5,6,8,.92)}
  #sxHome .brand{font-size:20px;font-weight:700;background:linear-gradient(90deg,#34d399,#22d3ee);-webkit-background-clip:text;background-clip:text;color:transparent}
  #sxHome .head{text-align:center;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);border-radius:22px;padding-bottom:14px}
  #sxHome .composer{width:100%;text-align:left;border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:12px 16px;color:#94a3b8;background:rgba(255,255,255,.05)}
  #sxHome .wallet{background:linear-gradient(90deg,#34d399,#22d3ee);color:#020617;font-weight:700;border-radius:999px;padding:8px 16px}
  #sxHome .login{margin-top:12vh;text-align:center}
  #sxHome .login .card>*{width:100%;margin-top:10px;box-sizing:border-box}
  .sx input,.sx textarea,.sx select{font-size:16px!important}
  .sx button,.sx input,.sx a{touch-action:manipulation}
  .sx .media{width:100%;max-height:70vh;border-radius:16px;background:#000;object-fit:contain;display:block;margin:8px 0}
  .sx .acts{justify-content:space-between;gap:0!important;padding:2px 4px}
  .sx .acts button{display:flex;align-items:center;gap:6px;min-width:44px;min-height:34px;transition:transform .15s,color .15s}
  .sx .acts button:active{transform:scale(1.25)}
  .sx .acts svg{width:19px;height:19px}.sx .acts .on svg{fill:currentColor}
  .sx a.ghost{color:#e2e8f0;text-decoration:none;font-size:12px}
  .sx .cover{display:block;width:100%;height:150px;object-fit:cover;border-radius:22px 22px 0 0}
  .sx .pfp{position:relative;display:flex;justify-content:center;margin-top:-56px}
  .sx .pfp .av.big{width:108px;height:108px;font-size:40px;margin:0;border:4px solid var(--ring)}
  .sx .bubble{position:absolute;bottom:100%;left:50%;margin-bottom:6px;transform:translateX(-18%);max-width:200px;overflow-wrap:anywhere;background:#fff!important;color:#0f172a!important;font-size:12px;padding:7px 12px!important;border-radius:16px;box-shadow:0 6px 20px rgba(0,0,0,.45)}
  .sx .bubble::after{content:"";position:absolute;left:18px;bottom:-5px;width:11px;height:11px;border-radius:50%;background:#fff}
  .sx .swatches{display:flex;gap:10px;flex-wrap:wrap;margin-top:6px}
  .sx .swatches label{cursor:pointer;text-align:center;font-size:10px}
  .sx .swatches input{position:absolute;opacity:0;width:1px}
  .sx .swatches span{display:block;width:38px;height:38px;border-radius:50%;border:3px solid transparent;margin:0 auto 3px}
  .sx .swatches input:checked+span{border-color:#fff}
  #toast{z-index:90!important;white-space:normal!important;width:max-content;max-width:88vw;text-align:center}
  .sx .btn:disabled{opacity:.45}
  .sx .sx-bell{position:relative;display:flex;align-items:center;min-height:32px}.sx .sx-bell svg{width:19px;height:19px}
  .sx .sx-bell span:not(:empty){position:absolute;top:-6px;right:-4px;min-width:18px;border-radius:999px;background:#f43f5e;color:#fff;font-size:11px;font-weight:700;line-height:18px;text-align:center}
  .sx .sx-error{margin-top:10px;padding:10px 12px;border-radius:12px;background:rgba(244,63,94,.16);border:1px solid #fb7185;color:#fecdd3;font-size:13px;overflow-wrap:anywhere}
  #sxUpload{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(96px + env(safe-area-inset-bottom));z-index:75;width:min(520px,92vw);box-sizing:border-box;padding:14px 16px;border-radius:20px;background:rgba(15,23,42,.96);border:1px solid rgba(255,255,255,.2);box-shadow:0 12px 40px rgba(0,0,0,.6)}
  #sxUpload .track{height:10px;border-radius:999px;background:rgba(255,255,255,.14);overflow:hidden;margin:10px 0 6px}
  #sxUpload .track div{height:100%;width:0;background:linear-gradient(90deg,#34d399,#22d3ee);transition:width .2s}
  #sxBack{position:fixed;left:12px;bottom:92px;z-index:40;display:none;background:#22d3ee;color:#020617;font-weight:700;border-radius:999px;padding:12px 18px;box-shadow:0 8px 24px rgba(0,0,0,.5)}`;

  const avatar = (p, cls = "") => /^https:\/\//.test(p?.avatar_url || "")
    ? `<img class="av ${cls}" src="${esc(p.avatar_url)}" alt="">`
    : `<span class="av ${cls}">${esc((p?.display_name || "M").slice(0, 1).toUpperCase())}</span>`;

  // Who has a badge. Only the server can change this list.
  const verified = new Set();
  const badgeIcon = `<svg viewBox="0 0 24 24" role="img" aria-label="Verified" style="display:inline-block;width:1em;height:1em;vertical-align:-.15em;margin-left:3px"><path fill="#1d9bf0" d="m12 1 3 2.6 4-.1.9 3.9 3.2 2.3L21.6 13l1.5 3.7-3.2 2.3-.9 3.9-4-.1L12 25.4 9 22.8l-4 .1-.9-3.9L.9 16.7 2.4 13 .9 9.7l3.2-2.3L5 3.5l4 .1Z" transform="translate(0 -1.2) scale(1 .98)"/><path fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="m7.5 12.2 3 3 6-6.2"/></svg>`;
  const badge = (id) => (verified.has(id) ? badgeIcon : "");
  async function loadBadges(ids) {
    const { data, error } = await sb.from("verified").select("user_id").in("user_id", ids);
    if (error) return; // update6_setup.sql not run yet
    ids.forEach((id) => verified.delete(id));
    data.forEach((r) => verified.add(r.user_id));
  }

  async function profilesById(ids) {
    const map = new Map();
    const list = [...new Set(ids)];
    if (!list.length) return map;
    const [{ data, error }] = await Promise.all([sb.from("profiles").select("*").in("id", list), loadBadges(list)]);
    if (!fail(error)) data.forEach((p) => map.set(p.id, p));
    return map;
  }
  // Designs shared by profiles and chats.
  const THEMES = {
    ocean: ["Ocean", "#22d3ee", "#064e3b", "#0e7490"],
    sunset: ["Sunset", "#fb923c", "#7c2d12", "#be185d"],
    galaxy: ["Galaxy", "#a78bfa", "#1e1b4b", "#6d28d9"],
    emerald: ["Emerald", "#34d399", "#022c22", "#047857"],
    rose: ["Rose", "#fb7185", "#4c0519", "#9f1239"],
    gold: ["Gold", "#fbbf24", "#292524", "#a16207"],
  };
  const themeOf = (k) => THEMES[Object.hasOwn(THEMES, k) ? k : "ocean"];
  const liveStatus = (p) => (p?.status_text && Date.now() - new Date(p.status_at) < 86400000 ? p.status_text : "");

  // Banner, status bubble and picture, laid out like a TikTok profile.
  function profileTop(p, mine) {
    const [, accent, dark, mid] = themeOf(p.theme), status = liveStatus(p);
    const banner = /^https:\/\//.test(p.banner_url || "") ? `<img class="cover" src="${esc(p.banner_url)}" alt="">` : `<div class="cover" style="background:linear-gradient(120deg,${dark},${mid} 60%,${accent})"></div>`;
    const bubble = mine ? `<button class="bubble" data-act="status">${status ? esc(status) : "+ Add status"}</button>` : status ? `<div class="bubble">${esc(status)}</div>` : "";
    return `${banner}<div class="pfp" style="--ring:${accent}">${bubble}${avatar(p, "big")}</div>`;
  }
  const headStyle = (p) => { const [, accent, dark] = themeOf(p.theme); return `background:linear-gradient(180deg,${dark}66,rgba(255,255,255,.03));border-color:${accent}55`; };

  // Social links: a username or a full link. Only the matching site is accepted.
  const LINKS = {
    x: ["X", "https://x.com/", ["x.com", "twitter.com"]],
    instagram: ["Instagram", "https://instagram.com/", ["instagram.com"]],
    tiktok: ["TikTok", "https://www.tiktok.com/@", ["tiktok.com"]],
    facebook: ["Facebook", "https://facebook.com/", ["facebook.com", "fb.com"]],
    youtube: ["YouTube", "https://youtube.com/@", ["youtube.com", "youtu.be"]],
    telegram: ["Telegram", "https://t.me/", ["t.me"]],
    website: ["Website", "https://", null],
  };
  function linkUrl(key, value) {
    const [, base, hosts] = LINKS[key], v = String(value || "").trim();
    if (!v) return "";
    if (hosts && /^@?[A-Za-z0-9._-]{1,60}$/.test(v) && !hosts.some((h) => v.toLowerCase().includes(h))) return base + v.replace(/^@/, "");
    try {
      const u = new URL(/^https?:\/\//i.test(v) ? v : "https://" + v);
      u.protocol = "https:";
      const host = u.hostname.toLowerCase();
      if (u.username || u.password || !host.includes(".")) return null;
      return !hosts || hosts.some((h) => host === h || host.endsWith("." + h)) ? u.href : null;
    } catch (e) { return null; }
  }
  function linksHtml(p) {
    const chips = Object.keys(LINKS).map((k) => {
      const u = linkUrl(k, p.links?.[k]);
      return u ? `<a class="ghost" target="_blank" rel="noopener noreferrer" href="${esc(u)}">${LINKS[k][0]} ↗</a>` : "";
    }).join("");
    return chips ? `<div class="row" style="justify-content:center;flex-wrap:wrap;margin:10px 0;padding:0 10px">${chips}</div>` : "";
  }

  const nameOf = (p) => p || { display_name: "Member", handle: "member" };

  function requireProfile() {
    if (!me) { q("#btnAccountChip").click(); toast("Sign in first"); return false; }
    if (!myProfile) { openEditor(); toast("Create your profile first"); return false; }
    return true;
  }

  const ICONS = {
    comment: '<path d="M21 11.5a8.5 8 0 0 1-12.5 7L3 20l1.6-4.6A8 8 0 1 1 21 11.5Z"/>',
    repost: '<path d="m17 3 3.5 3.5L17 10"/><path d="M3.5 11V9.5a3 3 0 0 1 3-3h14"/><path d="M7 21l-3.5-3.5L7 14"/><path d="M20.5 13v1.5a3 3 0 0 1-3 3h-14"/>',
    like: '<path d="M12 20s-8.5-5-8.5-11A4.7 4.7 0 0 1 12 6.2 4.7 4.7 0 0 1 20.5 9c0 6-8.5 11-8.5 11Z"/>',
    share: '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M5 13v5.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V13"/>',
  };
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const mediaHtml = (p) => !/^https:\/\//.test(p.media_url || "") ? "" : p.media_type === "video"
    ? `<video class="media" controls playsinline preload="metadata" src="${esc(p.media_url)}#t=0.1"></video>`
    : `<img class="media" loading="lazy" alt="" src="${esc(p.media_url)}">`;

  // iPhones may never report a video's details, so give up after a few seconds (NaN = unknown).
  function videoSeconds(file) {
    return new Promise((ok) => {
      const v = document.createElement("video"), url = URL.createObjectURL(file);
      let timer = null;
      const done = (n) => { clearTimeout(timer); v.onloadedmetadata = v.onerror = null; v.removeAttribute("src"); URL.revokeObjectURL(url); ok(n); };
      v.preload = "metadata"; v.muted = true; v.playsInline = true;
      v.onloadedmetadata = () => done(v.duration); v.onerror = () => done(NaN);
      timer = setTimeout(() => done(NaN), 6000);
      v.src = url; v.load();
    });
  }
  async function smallerPhoto(file) {
    const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    if (!blob) throw new Error("Photo could not be prepared");
    return blob;
  }
  // Upload card with a live percentage. supabase-js reports no progress, so the file is sent with XMLHttpRequest.
  let activeUpload = null;
  function progress(text, percent) {
    let card = q("#sxUpload");
    if (!card) {
      document.body.insertAdjacentHTML("beforeend", `<div id="sxUpload" class="sx" role="status"><div class="row between"><b></b><button class="ghost" type="button">Cancel</button></div><div class="track"><div></div></div><div class="muted"></div></div>`);
      card = q("#sxUpload");
      card.querySelector("button").addEventListener("click", () => activeUpload?.abort());
    }
    card.querySelector("b").textContent = percent === null ? text : `${text} ${percent}%`;
    card.querySelector(".track div").style.width = `${percent || 0}%`;
    card.querySelector(".muted").textContent = "";
    return card;
  }
  const hideProgress = () => q("#sxUpload")?.remove();

  async function sendFile(path, blob, label) {
    const cfg = window.NCTO_AUTH_CONFIG, { data } = await sb.auth.getSession();
    if (!data.session) return { error: { message: "Sign in again to upload" } };
    return new Promise((done) => {
      const xhr = new XMLHttpRequest(), form = new FormData();
      form.append("cacheControl", "3600");
      form.append("", blob);
      xhr.open("POST", `${cfg.supabaseUrl}/storage/v1/object/media/${path}`);
      xhr.setRequestHeader("Authorization", `Bearer ${data.session.access_token}`);
      xhr.setRequestHeader("apikey", cfg.supabaseAnonKey);
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        // Hold at 99% until the server confirms it has saved the file.
        const card = progress(label, Math.min(99, Math.floor((e.loaded / e.total) * 100)));
        card.querySelector(".muted").textContent = `${(e.loaded / 1048576).toFixed(1)} of ${(e.total / 1048576).toFixed(1)} MB`;
        if (e.loaded >= e.total) card.querySelector(".muted").textContent = "Processing…";
      };
      const end = (error) => { activeUpload = null; done({ error }); };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) { progress(label, 100); return end(null); }
        let message = `Upload failed (${xhr.status})`;
        try { message = JSON.parse(xhr.responseText).message || message; } catch (e) {}
        end({ message });
      };
      xhr.onerror = () => end({ message: "Upload failed. Check your connection and try again." });
      xhr.onabort = () => end({ message: "Upload cancelled" });
      activeUpload = xhr;
      xhr.send(form);
    });
  }

  // Returns the columns to add to the post, or null if the file was refused.
  async function uploadMedia(file, recorded, count = "") {
    let blob = file, type = "image", ext = "jpg";
    if (file.type.startsWith("video/")) {
      const seconds = recorded ? 0 : await videoSeconds(file);
      if (seconds > 30.5 && seconds !== Infinity) { toast("Videos can be 30 seconds at most"); return null; }
      if (file.size > 50 * 1024 * 1024) { toast(`That video is ${Math.ceil(file.size / 1048576)} MB. The limit is 50 MB: trim it or record with the camera here.`); return null; }
      type = "video";
      ext = file.type === "video/quicktime" ? "mov" : file.type === "video/webm" ? "webm" : "mp4";
    } else {
      try { blob = await smallerPhoto(file); } catch (e) { toast("That photo could not be read"); return null; }
    }
    const label = `Uploading ${type === "video" ? "video" : "photo"}${count}`;
    progress(label, 0);
    const path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const up = await sendFile(path, blob, label);
    hideProgress();
    if (fail(up.error)) return null;
    return { media_url: sb.storage.from("media").getPublicUrl(path).data.publicUrl, media_type: type };
  }

  // A shared link (?post=id) opens that post on its own.
  async function openShared() {
    const id = new URLSearchParams(location.search).get("post");
    if (!/^[0-9a-f-]{36}$/i.test(id || "")) return;
    history.replaceState(null, "", location.pathname);
    const html = await postsHtml(null, id);
    showModal(`<button class="ghost" data-act="close">Close</button>${html}`);
  }

  async function postsHtml(authorIds, onlyId) {
    let query = sb.from("posts").select("*").order("created_at", { ascending: false }).limit(50);
    if (authorIds) query = query.in("author_id", authorIds);
    if (onlyId) query = query.eq("id", onlyId);
    const { data: posts, error } = await query;
    if (fail(error)) return `<div class="card muted">Could not load posts.</div>`;
    if (!posts.length) return `<div class="card muted">No posts yet.</div>`;

    const origIds = posts.map((p) => p.repost_of).filter(Boolean);
    const originals = new Map(posts.map((p) => [p.id, p]));
    if (origIds.length) {
      const res = await sb.from("posts").select("*").in("id", origIds);
      if (!fail(res.error)) res.data.forEach((p) => originals.set(p.id, p));
    }
    const ids = [...new Set(posts.map((p) => p.repost_of || p.id))];
    const [likes, comments, shares] = await Promise.all([
      sb.from("post_likes").select("post_id,user_id").in("post_id", ids),
      sb.from("comments").select("*").in("post_id", ids).order("created_at", { ascending: true }),
      sb.from("posts").select("repost_of,author_id").in("repost_of", ids),
    ]);
    [likes, comments, shares].forEach((r) => fail(r.error));
    const people = await profilesById([
      ...posts.map((p) => p.author_id), ...[...originals.values()].map((p) => p.author_id), ...(comments.data || []).map((c) => c.author_id),
    ]);

    return posts.map((row) => {
      const post = originals.get(row.repost_of || row.id);
      if (!post) return "";
      const author = nameOf(people.get(post.author_id));
      const l = (likes.data || []).filter((x) => x.post_id === post.id);
      const c = (comments.data || []).filter((x) => x.post_id === post.id);
      const s = (shares.data || []).filter((x) => x.repost_of === post.id);
      const liked = me && l.some((x) => x.user_id === me.id);
      const shared = me && s.some((x) => x.author_id === me.id);
      const open = openComments.has(row.id);
      return `<article class="card">
        ${row.repost_of ? `<div class="muted">🔁 ${esc(nameOf(people.get(row.author_id)).display_name)} reshared</div>` : ""}
        <div class="row between">
          <button class="row" data-act="profile" data-id="${esc(post.author_id)}">${avatar(author)}<span style="text-align:left"><b>${esc(author.display_name)}${badge(post.author_id)}</b><br><span class="muted">@${esc(author.handle)} · ${ago(post.created_at)}</span></span></button>
          ${me && row.author_id === me.id ? `<button class="muted" data-act="delete" data-id="${esc(row.id)}">Delete</button>` : ""}
        </div>
        <div class="body">${esc(post.body)}</div>
        ${mediaHtml(post)}
        <div class="row acts">
          <button aria-label="Comment" data-act="comments" data-id="${esc(row.id)}">${svg(ICONS.comment)}${c.length}</button>
          <button aria-label="Repost" class="${shared ? "shared" : ""}" data-act="share" data-id="${esc(post.id)}" data-on="${shared ? 1 : ""}">${svg(ICONS.repost)}${s.length}</button>
          <button aria-label="Like" class="${liked ? "on" : ""}" data-act="like" data-id="${esc(post.id)}" data-on="${liked ? 1 : ""}">${svg(ICONS.like)}${l.length}</button>
          <button aria-label="Share" data-act="link" data-id="${esc(post.id)}">${svg(ICONS.share)}</button>
        </div>
        ${open ? `<div style="margin-top:10px">${c.map((x) => {
          const a = nameOf(people.get(x.author_id));
          return `<div class="row between" style="margin-top:6px;align-items:flex-start"><div><button data-act="profile" data-id="${esc(x.author_id)}"><b>${esc(a.display_name)}${badge(x.author_id)}</b></button> <span class="muted">${ago(x.created_at)}</span><div style="overflow-wrap:anywhere">${esc(x.body)}</div></div>${me && x.author_id === me.id ? `<button class="muted" data-act="uncomment" data-id="${esc(x.id)}">✕</button>` : ""}</div>`;
        }).join("")}
          <form class="row" data-form="comment" data-id="${esc(post.id)}" style="margin-top:8px"><input name="body" maxlength="300" placeholder="Write a comment…" required><button class="btn">Reply</button></form></div>` : ""}
      </article>`;
    }).join("");
  }

  async function loadFeed() {
    const seq = ++loadSeq;
    if (!me) return;
    const ids = screen === "profile" ? [me.id] : filter === "following" ? [me.id, ...following] : null;
    if (!q("#sxList")) return;
    const [html, ers] = await Promise.all([postsHtml(ids), sb.from("follows").select("follower_id").eq("following_id", me.id), loadBadges([me.id])]);
    if (seq !== loadSeq || !q("#sxList")) return;
    q("#sxList").innerHTML = html;
    if (screen === "profile") renderHead((ers.data || []).length);
  }

  function renderHead(followers) {
    if (!q("#sxHead")) return;
    const acc = app.getAccount();
    const p = myProfile || { display_name: acc.displayName };
    q("#sxHead").style.cssText = "margin-top:10px;" + headStyle(p);
    q("#sxHead").innerHTML = `${profileTop(p, Boolean(myProfile))}
      <h2 style="margin:8px 0 0;font-size:22px">${esc(p.display_name)}${badge(me.id)}</h2>
      <div class="muted">${myProfile ? "@" + esc(myProfile.handle) : "Profile not created yet"}</div>
      <div class="body" style="padding:0 14px">${esc(myProfile?.bio)}</div>${linksHtml(myProfile || {})}
      <div class="row" style="justify-content:center;gap:22px"><button data-act="list" data-id="${esc(me.id)}" data-list="following"><b>${following.size}</b> Following</button><button data-act="list" data-id="${esc(me.id)}" data-list="followers"><b>${followers}</b> Followers</button></div>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="ghost" data-act="edit">Edit profile</button><button class="wallet" data-act="wallet">👛 My crypto wallet</button></div>`;
  }

  // "home" is the timeline (or the sign-in screen); "wallet" is the trading terminal.
  function show(view) {
    q("#sxHome").style.display = view === "home" ? "block" : "none";
    q("#sxBack").style.display = view === "wallet" ? "block" : "none";
  }

  function open(next) {
    screen = next; window.NCTOExtras.leave(); renderHome(); show("home");
    q("#sxHome").scrollTop = 0;
    return loadFeed();
  }
  function goHome(which) { if (which) filter = which; return open("home"); }
  const goProfile = () => open("profile");
  function page(html) { loadSeq++; q("#sxHome .wrap").innerHTML = html; q("#sxHome").scrollTop = 0; }
  async function compose() {
    await goHome();
    const button = q('[data-act="compose"]');
    if (button) act(button);
  }

  function renderHome() {
    const home = q("#sxHome .wrap");
    if (!me) {
      home.innerHTML = `<div class="login"><img src="assets/native-logo.jpg" alt="" style="width:120px;height:120px;border-radius:50%;border:3px solid #fbbf24"><br><div class="brand" style="font-size:34px">$Native</div><div class="muted">Sign in or create your account</div>
        <div class="card"><button class="ghost" data-act="oauth" data-id="btnOAuthGoogle">Continue with Google</button><button class="ghost" data-act="oauth" data-id="btnOAuthApple">Continue with Apple / iPhone ID</button>
        <form data-form="email"><input name="email" type="email" placeholder="you@example.com" required><button class="btn" style="width:100%;margin-top:8px">Email me a sign-in link</button></form>
        <div class="muted">Open the email on this device and tap the link.</div></div></div>`;
      return;
    }
    const mine = screen === "profile";
    const bell = `<button class="ghost sx-bell" data-act="notices" aria-label="Notifications">${svg('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>')}<span></span></button>`;
    const gear = `<button class="ghost" data-act="settings" aria-label="Settings">⚙️ Settings</button>`;
    const composer = `<div class="card"><button class="composer" data-act="compose">What's on your mind?</button>
        <form data-form="post" id="sxComposer" style="display:none"><textarea name="body" rows="4" maxlength="500" placeholder="What's on your mind?"></textarea>
          <button type="button" class="ghost" data-act="camera" style="display:block;width:100%;margin-top:8px">🎥 Record with camera</button>
          <label class="ghost" style="display:block;margin-top:8px">📷 Photo or 🎬 video (30s max)<input type="file" name="media" accept="image/*,video/*"></label>
          <div class="row between" style="margin-top:8px"><span class="muted">Everyone can see this</span><button class="btn">Post</button></div></form></div>`;
    home.innerHTML = mine
      ? `<div class="top"><span class="brand">My profile</span><div class="row">${bell}${gear}</div></div>
        <div class="head" id="sxHead"></div>
        <div style="margin:16px 4px 0;font-weight:700">My posts</div><div id="sxList"></div>`
      : `<div class="top"><span class="row"><img src="coins/native.png" alt="" style="width:30px;height:30px;border-radius:50%"><span class="brand">$Native</span></span><div class="row">${bell}<button class="ghost" data-act="refresh" aria-label="Refresh">↻</button></div></div>
        <div class="search"><input data-find="users" type="search" placeholder="🔍 Search people" autocapitalize="off" autocomplete="off" aria-label="Search people"></div><div id="sxResults"></div>
        <div class="tray" id="sxStories" style="margin-top:12px;padding-bottom:0"></div>
        ${composer}
        <div class="row tabs" style="margin-top:14px">${[["all", "Everyone"], ["following", "Following"]].map(([k, t]) => `<button data-act="filter" data-id="${k}" class="${filter === k ? "sel" : ""}">${t}</button>`).join("")}</div>
        <div id="sxList"></div>`;
    window.NCTONotify.paint();
    if (mine) renderHead(0);
    else window.NCTOStories.render();
  }

  function openSettings() {
    viewing = null;
    const item = (act, icon, title, note) => `<button class="row card" style="width:100%;text-align:left" data-act="${act}"><span style="font-size:20px">${icon}</span><span><b>${title}</b><br><span class="muted">${note}</span></span></button>`;
    showModal(`<div class="row between"><h2 style="margin:0;font-size:18px">Settings</h2><button class="ghost" data-act="close">Close</button></div>
      ${item("edit", "✏️", "Edit profile", "Name, pictures, bio and links")}
      ${item("notify", "🔔", "Notifications", window.NCTONotify.status())}
      ${item("verify", badgeIcon, "Verification", "Get the blue badge")}
      ${item("signout", "🚪", "Sign out", "On this device")}`);
  }

  async function loadFollowing() {
    following = new Set();
    if (!me) return;
    const { data, error } = await sb.from("follows").select("following_id").eq("follower_id", me.id);
    if (!fail(error)) data.forEach((r) => following.add(r.following_id));
  }

  function showModal(html) { const m = q("#sxModal"); m.firstElementChild.innerHTML = html; m.style.display = "flex"; }
  function closeModal() { viewing = null; q("#sxModal").style.display = "none"; }

  async function openProfile(id, list) {
    viewing = { id, list };
    const [people, ers, ing] = await Promise.all([
      profilesById([id]),
      sb.from("follows").select("follower_id").eq("following_id", id),
      sb.from("follows").select("following_id").eq("follower_id", id),
    ]);
    const p = nameOf(people.get(id));
    const followers = (ers.data || []).map((r) => r.follower_id);
    const follows = (ing.data || []).map((r) => r.following_id);
    let content;
    if (list) {
      const ids = list === "followers" ? followers : follows;
      const map = await profilesById(ids);
      content = ids.length ? ids.map((x) => { const u = nameOf(map.get(x)); return `<button class="row card" style="width:100%" data-act="profile" data-id="${esc(x)}">${avatar(u)}<span style="text-align:left"><b>${esc(u.display_name)}${badge(x)}</b><br><span class="muted">@${esc(u.handle)}</span></span></button>`; }).join("") : `<div class="card muted">Nobody yet.</div>`;
    } else content = await postsHtml([id]);
    if (!viewing || viewing.id !== id || viewing.list !== list) return;
    const mine = me && id === me.id;
    showModal(`
      <div class="row between"><button class="ghost" data-act="${list ? "profile" : "close"}" data-id="${esc(id)}">${list ? "← Back" : "Close"}</button>
        ${mine ? `<button class="btn" data-act="edit">Edit profile</button>` : `<div class="row"><button class="ghost" data-act="message" data-id="${esc(id)}">Message</button><button class="btn" data-act="follow" data-id="${esc(id)}">${following.has(id) ? "Following ✓" : "Follow"}</button></div>`}</div>
      <div class="head" style="text-align:center;margin-top:10px;border:1px solid;border-radius:22px;padding-bottom:12px;${headStyle(p)}">${profileTop(p, false)}
        <h2 style="margin:8px 0 0;font-size:19px">${esc(p.display_name)}${badge(id)}</h2><div class="muted">@${esc(p.handle)}</div>
        <div class="body">${esc(p.bio)}</div>${linksHtml(p)}
        <div class="row" style="justify-content:center;gap:22px"><button data-act="list" data-id="${esc(id)}" data-list="following"><b>${follows.length}</b> Following</button><button data-act="list" data-id="${esc(id)}" data-list="followers"><b>${followers.length}</b> Followers</button></div>
      </div>${content}`);
  }

  function openEditor() {
    viewing = null;
    const acc = app.getAccount();
    const p = myProfile || { display_name: acc.displayName, handle: acc.handle.replace(/[^a-z0-9_]/g, "").slice(0, 20), bio: "" };
    showModal(`
      <div class="row between"><h2 style="margin:0;font-size:18px">${myProfile ? "Edit profile" : "Create your profile"}</h2><button class="ghost" data-act="close">Close</button></div>
      <form data-form="profile">
        <label style="display:block;margin-top:14px">Banner<input type="file" name="banner" accept="image/*"></label>
        <label style="display:block;margin-top:10px">Status (shows for 24 hours)<input name="status_text" maxlength="60" value="${esc(liveStatus(p))}" placeholder="What are you up to?"></label>
        <div style="margin-top:10px">Profile design<div class="swatches">${Object.entries(THEMES).map(([k, [label, accent, dark, mid]]) => `<label><input type="radio" name="theme" value="${k}" ${(Object.hasOwn(THEMES, p.theme) ? p.theme : "ocean") === k ? "checked" : ""}><span style="background:linear-gradient(135deg,${dark},${mid},${accent})"></span>${label}</label>`).join("")}</div></div>
        <div class="row" style="margin-top:14px;gap:14px">${avatar(p, "big")}<label style="flex:1">Profile picture<input type="file" name="photo" accept="image/*"></label></div>
        <label style="display:block;margin-top:10px">Name<input name="display_name" maxlength="40" required value="${esc(p.display_name)}"></label>
        <label style="display:block;margin-top:10px">Handle<input name="handle" minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" required value="${esc(p.handle)}"></label>
        <label style="display:block;margin-top:10px">Bio<textarea name="bio" rows="3" maxlength="160">${esc(p.bio)}</textarea></label>
        <div style="margin-top:14px"><b>My social media</b><div class="muted">Type your username or paste the link</div>
          ${Object.entries(LINKS).map(([k, [label]]) => `<label style="display:block;margin-top:8px">${label}<input name="link_${k}" maxlength="200" autocapitalize="off" value="${esc(p.links?.[k])}"></label>`).join("")}</div>
        <button class="btn" style="width:100%;margin-top:12px">Save profile</button>
        <div class="muted" style="margin-top:8px">Your profile and posts are public. Your coins are visible only to you.</div>
      </form>`);
  }

  // Shrink photos to a 320px square so phone pictures upload quickly.
  async function squareJpeg(file) {
    const img = await createImageBitmap(file);
    const side = Math.min(img.width, img.height), c = document.createElement("canvas");
    c.width = c.height = 320;
    c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 320, 320);
    return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  }

  async function bannerJpeg(file) {
    const img = await createImageBitmap(file), c = document.createElement("canvas");
    c.width = 1200; c.height = 500;
    const k = Math.max(c.width / img.width, c.height / img.height);
    c.getContext("2d").drawImage(img, (c.width - img.width * k) / 2, (c.height - img.height * k) / 2, img.width * k, img.height * k);
    return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  }

  async function saveProfile(form) {
    const handle = form.handle.value.trim().toLowerCase();
    const row = { id: me.id, handle, username: handle, display_name: form.display_name.value.trim(), bio: form.bio.value.trim(), updated_at: new Date().toISOString() };
    if (!row.display_name || !/^[a-z0-9_]{3,20}$/.test(handle)) return toast("Handle: 3–20 letters, numbers or _");
    row.links = {};
    for (const key of Object.keys(LINKS)) {
      const u = linkUrl(key, form[`link_${key}`].value);
      if (u === null) return toast(`Check your ${LINKS[key][0]} link`);
      if (u) row.links[key] = u;
    }
    const file = form.photo.files[0];
    if (file) {
      let blob;
      try { blob = await squareJpeg(file); } catch (e) { return toast("That picture could not be read. Try a JPG or PNG."); }
      const path = `${me.id}/${Date.now()}.jpg`;
      const up = await sb.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg" });
      if (fail(up.error)) return;
      row.avatar_url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    }
    const banner = form.banner.files[0];
    if (banner) {
      let blob;
      try { blob = await bannerJpeg(banner); } catch (e) { return toast("That banner could not be read. Try a JPG or PNG."); }
      const path = `${me.id}/banner-${Date.now()}.jpg`;
      const up = await sb.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg" });
      if (fail(up.error)) return;
      row.banner_url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    }
    row.theme = form.theme.value;
    const status = form.status_text.value.trim();
    if (status !== liveStatus(myProfile)) Object.assign(row, { status_text: status, status_at: new Date().toISOString() });
    const { error } = await sb.from("profiles").upsert(row);
    if (error && error.code === "23505") return toast("That handle is taken");
    if (fail(error)) return;
    myProfile = { ...myProfile, ...row };
    applyProfile();
    closeModal();
    toast("Profile saved", "buy");
    loadFeed();
  }

  function applyProfile() {
    const chip = q("#navAvatar"), url = myProfile?.avatar_url;
    chip.style.backgroundImage = /^https:\/\/[^"\\]+$/.test(url || "") ? `url("${url}")` : "";
    chip.style.backgroundSize = "cover";
    chip.style.color = chip.style.backgroundImage ? "transparent" : "";
    if (myProfile) app.setIdentity(myProfile.display_name, "@" + myProfile.handle);
  }

  // Coins follow the account: load the saved wallet, or save the starting one.
  async function loadWallet() {
    const { data, error } = await sb.rpc("ensure_wallet");
    if (!fail(error)) app.applyWallet(data);
  }

  async function setUser(user) {
    if ((user?.id || null) === (me?.id || null) && user) return;
    me = user || null; myProfile = null; filter = "all"; screen = "home"; closeModal();
    q("#btnCloseAccountModal").click();
    window.NCTOExtras.userChanged(me);
    window.NCTOStories.userChanged();
    window.NCTOReels.close();
    window.NCTONotify.userChanged(me);
    renderHome(); show("home");
    if (me) {
      app.useUser(me);
      await loadWallet();
      const { data, error } = await sb.from("profiles").select("*").eq("id", me.id).maybeSingle();
      if (!fail(error) && data?.handle) myProfile = data;
      if (!error && !myProfile) openEditor();
    }
    await loadFollowing();
    applyProfile();
    await loadFeed();
    window.NCTOStories.render();
    app.ready();
    if (me) window.NCTONotify.openFromLink(location.search);
    openShared();
  }

  async function refresh() {
    await loadFeed();
    if (viewing) await openProfile(viewing.id, viewing.list);
  }

  async function act(el) {
    const { act: a, id } = el.dataset;
    if (a === "close") return closeModal();
    if (a === "home") return goHome();
    if (a === "wallet") return window.NCTOExtras.openWallet();
    if (a === "message") return window.NCTOExtras.openThread(id);
    if (a === "link") {
      const url = `${location.origin}${location.pathname}?post=${id}`;
      if (navigator.share) return navigator.share({ title: "$Native", url }).catch(() => {});
      return navigator.clipboard.writeText(url).then(() => toast("Link copied"));
    }
    if (a === "oauth") return q("#" + el.dataset.id).click();
    if (a === "signout") { closeModal(); return q("#btnSignOutAccount").click(); }
    if (a === "settings") return openSettings();
    if (a === "notices") return window.NCTONotify.open();
    if (a === "notify") return window.NCTONotify.enable().then(openSettings);
    if (a === "compose") { if (!requireProfile()) return; el.style.display = "none"; q("#sxComposer").style.display = "block"; return q("#sxComposer textarea").focus(); }
    if (a === "profile") return openProfile(id);
    if (a === "list") return openProfile(id, el.dataset.list);
    if (a === "filter") {
      filter = id;
      document.querySelectorAll(".sx .tabs button").forEach((b) => b.classList.toggle("sel", b.dataset.id === id));
      return loadFeed();
    }
    if (a === "comments") { openComments.has(id) ? openComments.delete(id) : openComments.add(id); return refresh(); }
    if (a === "refresh") return refresh();
    if (!requireProfile()) return;
    if (a === "mine") return openProfile(me.id);
    if (a === "edit") return openEditor();
    if (a === "camera") return window.NCTOStories.openCamera();
    if (a === "verify") return window.NCTOVerify.open();
    if (a === "status") { openEditor(); return q("#sxModal [name=status_text]").focus(); }
    let res;
    if (a === "like") res = el.dataset.on ? await sb.from("post_likes").delete().eq("post_id", id).eq("user_id", me.id) : await sb.from("post_likes").insert({ post_id: id, user_id: me.id });
    else if (a === "share") res = el.dataset.on ? await sb.from("posts").delete().eq("repost_of", id).eq("author_id", me.id) : await sb.from("posts").insert({ author_id: me.id, body: "", repost_of: id });
    else if (a === "delete") { if (!confirm("Delete this post?")) return;
      const old = await sb.from("posts").select("media_url").eq("id", id).maybeSingle();
      res = await sb.from("posts").delete().eq("id", id);
      const file = old.data?.media_url?.split("/object/public/media/")[1];
      if (!res.error && file) await sb.storage.from("media").remove([file]);
    }
    else if (a === "uncomment") res = await sb.from("comments").delete().eq("id", id);
    else if (a === "follow") {
      res = following.has(id) ? await sb.from("follows").delete().eq("follower_id", me.id).eq("following_id", id) : await sb.from("follows").insert({ follower_id: me.id, following_id: id });
      await loadFollowing();
    } else return;
    fail(res.error);
    refresh();
  }

  async function submit(form) {
    const kind = form.dataset.form;
    if (kind === "email") { q("#otpEmailInput").value = form.email.value; return q("#btnSendOtp").click(); }
    if (!requireProfileFor(kind)) return;
    if (kind === "profile") return saveProfile(form);
    const body = form.body.value.trim();
    const file = kind === "post" ? form.media.files[0] : null;
    if (!body && !file) return;
    const button = form.querySelector(".btn");
    const problem = (text) => {
      form.querySelector(".sx-error")?.remove();
      if (text) form.insertAdjacentHTML("beforeend", `<div class="sx-error" role="alert">${esc(text)}</div>`);
    };
    button.disabled = true;
    problem("");
    lastMessage = "";
    try {
      const media = file ? await uploadMedia(file) : {};
      if (!media) return problem(`Not posted. ${lastMessage}`);
      const res = kind === "post"
        ? await sb.from("posts").insert({ author_id: me.id, body, ...media })
        : await sb.from("comments").insert({ post_id: form.dataset.id, author_id: me.id, body });
      if (fail(res.error)) return problem(`Not posted. ${res.error.message}`);
    } catch (e) {
      console.error(e);
      hideProgress();
      return problem(`Not posted. ${e.message || e}`);
    } finally {
      button.disabled = false;
    }
    form.reset();
    if (kind === "post") { form.style.display = "none"; q('[data-act="compose"]').style.display = ""; }
    refresh();
  }
  const requireProfileFor = (kind) => (kind === "profile" ? Boolean(me) : requireProfile());

  function init(bridge) {
    app = bridge; sb = bridge.client;
    window.NCTOSocialActive = true;
    document.head.insertAdjacentHTML("beforeend", `<style>${CSS}</style>`);
    const panel = q("#panelTimeline");
    panel.classList.add("sx");
    panel.innerHTML = `<button class="btn" data-act="home" style="width:100%">Open my timeline</button>`;
    document.body.insertAdjacentHTML("beforeend", `<div id="sxHome" class="sx"><div class="wrap"></div></div><button id="sxBack" class="sx">← My timeline</button><div id="sxModal" class="sx sx-modal" role="dialog" aria-modal="true"><div></div></div>`);
    q("#sxBack").addEventListener("click", () => goHome());
    window.NCTOExtras.init({
      sb: () => sb, me: () => me, esc, toast, fail, avatar, profilesById, closeModal, show, goHome, compose, page, requireProfile, goProfile,
      themes: THEMES, themeOf, badge, following: () => [...following], applyWallet: app.applyWallet, nctoPrice: app.nctoPrice,
    });
    window.NCTOStories.init({ sb: () => sb, me: () => me, esc, toast, fail, badge, avatar, profilesById, requireProfile, uploadMedia, goHome, following: () => [...following] });
    window.NCTOReels.init({ sb: () => sb, me: () => me, esc, toast, fail, ago, badge, avatar, profilesById, requireProfile, openProfile, following: () => [...following] });
    window.NCTOVerify.init({ sb: () => sb, me: () => me, esc, toast, fail, profilesById, requireProfile, showModal, badgeIcon });
    window.NCTONotify.init({ sb: () => sb, me: () => me, esc, toast, ago, badge, avatar, profilesById, showModal, closeModal,
      openChat: (id) => window.NCTOExtras.openThread(id), openStory: (id) => { goHome(); return window.NCTOStories.viewAuthor(id); },
      openPost: async (id) => { const html = await postsHtml(null, id); openComments.add(id); showModal(`<button class="ghost" data-act="close">Close</button>${html}`); } });
    // The old sandbox profile tools don't apply once real accounts are on.
    ["#savedAccountsSection", "#authTabCreate", "#createAccountForm", "#recoverAccountForm"].forEach((s) => {
      const el = q(s); (s === "#authTabCreate" ? el.parentElement : el).style.display = "none";
    });
    [panel, q("#sxHome"), q("#sxModal")].forEach((root) => {
      root.addEventListener("click", (e) => { const el = e.target.closest("[data-act]"); if (el) act(el); else if (e.target.id === "sxModal") closeModal(); });
      root.addEventListener("submit", (e) => { if (!e.target.dataset.form) return; e.preventDefault(); submit(e.target); });
    });
    q('[data-tab="timeline"]').addEventListener("click", () => goHome());
    // The old device-only chat and the reset button don't apply to real accounts.
    q('[data-tab="chat"]').style.display = "none";
    q("#btnResetWallet").style.display = "none";
    // Deferred: calling Supabase inside this callback can deadlock it.
    sb.auth.onAuthStateChange((_event, session) => setTimeout(() => setUser(session?.user), 0));
  }

  window.NCTOSocial = { init };
})();
