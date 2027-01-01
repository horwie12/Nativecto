/* NativeCTO social layer: profiles, public timeline, likes, comments, reshares, follows. */
(function () {
  "use strict";
  let app, sb, me = null, myProfile = null, following = new Set();
  let filter = "all", viewing = null, openComments = new Set(), loadSeq = 0;

  const q = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = (m, t) => app.showToast(m, t);
  const ago = (d) => {
    const s = Math.max(0, (Date.now() - new Date(d)) / 1000);
    return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
  };
  const fail = (error) => { if (error) { console.error(error); toast(/does not exist|schema cache/i.test(error.message) ? "Run social_setup.sql in Supabase first" : error.message); } return Boolean(error); };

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
  .sx-modal>div{width:100%;max-width:520px;max-height:90vh;overflow-y:auto;background:#0b1018;border:1px solid rgba(255,255,255,.14);border-radius:26px;padding:18px}`;

  const avatar = (p, cls = "") => /^https:\/\//.test(p?.avatar_url || "")
    ? `<img class="av ${cls}" src="${esc(p.avatar_url)}" alt="">`
    : `<span class="av ${cls}">${esc((p?.display_name || "M").slice(0, 1).toUpperCase())}</span>`;

  async function profilesById(ids) {
    const map = new Map();
    const list = [...new Set(ids)];
    if (!list.length) return map;
    const { data, error } = await sb.from("profiles").select("id,handle,display_name,bio,avatar_url").in("id", list);
    if (!fail(error)) data.forEach((p) => map.set(p.id, p));
    return map;
  }
  const nameOf = (p) => p || { display_name: "Member", handle: "member" };

  function requireProfile() {
    if (!me) { q("#btnAccountChip").click(); toast("Sign in first"); return false; }
    if (!myProfile) { openEditor(); toast("Create your profile first"); return false; }
    return true;
  }

  async function postsHtml(authorIds) {
    let query = sb.from("posts").select("*").order("created_at", { ascending: false }).limit(50);
    if (authorIds) query = query.in("author_id", authorIds);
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
          <button class="row" data-act="profile" data-id="${esc(post.author_id)}">${avatar(author)}<span style="text-align:left"><b>${esc(author.display_name)}</b><br><span class="muted">@${esc(author.handle)} · ${ago(post.created_at)}</span></span></button>
          ${me && row.author_id === me.id ? `<button class="muted" data-act="delete" data-id="${esc(row.id)}">Delete</button>` : ""}
        </div>
        <div class="body">${esc(post.body)}</div>
        <div class="row acts">
          <button class="${liked ? "on" : ""}" data-act="like" data-id="${esc(post.id)}" data-on="${liked ? 1 : ""}">${liked ? "♥" : "♡"} ${l.length}</button>
          <button data-act="comments" data-id="${esc(row.id)}">💬 ${c.length}</button>
          <button class="${shared ? "shared" : ""}" data-act="share" data-id="${esc(post.id)}" data-on="${shared ? 1 : ""}">🔁 ${s.length}</button>
        </div>
        ${open ? `<div style="margin-top:10px">${c.map((x) => {
          const a = nameOf(people.get(x.author_id));
          return `<div class="row between" style="margin-top:6px;align-items:flex-start"><div><button data-act="profile" data-id="${esc(x.author_id)}"><b>${esc(a.display_name)}</b></button> <span class="muted">${ago(x.created_at)}</span><div style="overflow-wrap:anywhere">${esc(x.body)}</div></div>${me && x.author_id === me.id ? `<button class="muted" data-act="uncomment" data-id="${esc(x.id)}">✕</button>` : ""}</div>`;
        }).join("")}
          <form class="row" data-form="comment" data-id="${esc(post.id)}" style="margin-top:8px"><input name="body" maxlength="300" placeholder="Write a comment…" required><button class="btn">Reply</button></form></div>` : ""}
      </article>`;
    }).join("");
  }

  async function loadFeed() {
    const seq = ++loadSeq;
    const html = await postsHtml(filter === "following" && me ? [me.id, ...following] : null);
    if (seq === loadSeq) q("#sxList").innerHTML = html;
    q("#sxCount").textContent = me ? `${following.size} following` : "Public timeline";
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
      content = ids.length ? ids.map((x) => { const u = nameOf(map.get(x)); return `<button class="row card" style="width:100%" data-act="profile" data-id="${esc(x)}">${avatar(u)}<span style="text-align:left"><b>${esc(u.display_name)}</b><br><span class="muted">@${esc(u.handle)}</span></span></button>`; }).join("") : `<div class="card muted">Nobody yet.</div>`;
    } else content = await postsHtml([id]);
    if (!viewing || viewing.id !== id || viewing.list !== list) return;
    const mine = me && id === me.id;
    showModal(`
      <div class="row between"><button class="ghost" data-act="${list ? "profile" : "close"}" data-id="${esc(id)}">${list ? "← Back" : "Close"}</button>
        ${mine ? `<button class="btn" data-act="edit">Edit profile</button>` : `<button class="btn" data-act="follow" data-id="${esc(id)}">${following.has(id) ? "Following ✓" : "Follow"}</button>`}</div>
      <div style="text-align:center;margin-top:8px"><div style="display:inline-block">${avatar(p, "big")}</div>
        <h2 style="margin:8px 0 0;font-size:19px">${esc(p.display_name)}</h2><div class="muted">@${esc(p.handle)}</div>
        <div class="body">${esc(p.bio)}</div>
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
        <div class="row" style="margin-top:14px;gap:14px">${avatar(p, "big")}<label style="flex:1">Profile picture<input type="file" name="photo" accept="image/*"></label></div>
        <label style="display:block;margin-top:10px">Name<input name="display_name" maxlength="40" required value="${esc(p.display_name)}"></label>
        <label style="display:block;margin-top:10px">Handle<input name="handle" minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" required value="${esc(p.handle)}"></label>
        <label style="display:block;margin-top:10px">Bio<textarea name="bio" rows="3" maxlength="160">${esc(p.bio)}</textarea></label>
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

  async function saveProfile(form) {
    const handle = form.handle.value.trim().toLowerCase();
    const row = { id: me.id, handle, username: handle, display_name: form.display_name.value.trim(), bio: form.bio.value.trim(), updated_at: new Date().toISOString() };
    if (!row.display_name || !/^[a-z0-9_]{3,20}$/.test(handle)) return toast("Handle: 3–20 letters, numbers or _");
    const file = form.photo.files[0];
    if (file) {
      let blob;
      try { blob = await squareJpeg(file); } catch (e) { return toast("That picture could not be read. Try a JPG or PNG."); }
      const path = `${me.id}/${Date.now()}.jpg`;
      const up = await sb.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg" });
      if (fail(up.error)) return;
      row.avatar_url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    }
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
    q("#sxHint").textContent = myProfile ? `Posting as @${myProfile.handle}` : me ? "Create a profile to post" : "Sign in to post";
  }

  // Coins follow the account: load the saved wallet, or save the starting one.
  async function loadWallet() {
    const { data, error } = await sb.from("wallets").select("*").eq("user_id", me.id).maybeSingle();
    if (!fail(error)) app.applyWallet(data);
  }

  async function setUser(user) {
    if ((user?.id || null) === (me?.id || null) && user) return;
    me = user || null; myProfile = null; closeModal();
    if (me) {
      app.useUser(me);
      await loadWallet();
      const { data, error } = await sb.from("profiles").select("*").eq("id", me.id).maybeSingle();
      if (!fail(error) && data?.handle) myProfile = data;
      if (!error && !myProfile) { q("#btnCloseAccountModal").click(); openEditor(); }
    }
    await loadFollowing();
    applyProfile();
    loadFeed();
  }

  async function refresh() {
    await loadFeed();
    if (viewing) await openProfile(viewing.id, viewing.list);
  }

  async function act(el) {
    const { act: a, id } = el.dataset;
    if (a === "close") return closeModal();
    if (a === "profile") return openProfile(id);
    if (a === "list") return openProfile(id, el.dataset.list);
    if (a === "filter") {
      if (id === "following" && !requireProfile()) return;
      filter = id;
      document.querySelectorAll(".sx .tabs button").forEach((b) => b.classList.toggle("sel", b.dataset.id === id));
      return loadFeed();
    }
    if (a === "comments") { openComments.has(id) ? openComments.delete(id) : openComments.add(id); return refresh(); }
    if (a === "refresh") return refresh();
    if (!requireProfile()) return;
    if (a === "mine") return openProfile(me.id);
    if (a === "edit") return openEditor();
    let res;
    if (a === "like") res = el.dataset.on ? await sb.from("post_likes").delete().eq("post_id", id).eq("user_id", me.id) : await sb.from("post_likes").insert({ post_id: id, user_id: me.id });
    else if (a === "share") res = el.dataset.on ? await sb.from("posts").delete().eq("repost_of", id).eq("author_id", me.id) : await sb.from("posts").insert({ author_id: me.id, body: "", repost_of: id });
    else if (a === "delete") { if (!confirm("Delete this post?")) return; res = await sb.from("posts").delete().eq("id", id); }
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
    if (!requireProfileFor(kind)) return;
    if (kind === "profile") return saveProfile(form);
    const body = form.body.value.trim();
    if (!body) return;
    const res = kind === "post"
      ? await sb.from("posts").insert({ author_id: me.id, body })
      : await sb.from("comments").insert({ post_id: form.dataset.id, author_id: me.id, body });
    if (fail(res.error)) return;
    form.reset();
    refresh();
  }
  const requireProfileFor = (kind) => (kind === "profile" ? Boolean(me) : requireProfile());

  function init(bridge) {
    app = bridge; sb = bridge.client;
    window.NCTOSocialActive = true;
    document.head.insertAdjacentHTML("beforeend", `<style>${CSS}</style>`);
    const panel = q("#panelTimeline");
    panel.classList.add("sx");
    panel.innerHTML = `
      <div class="row between"><div class="row tabs"><button class="sel" data-act="filter" data-id="all">All</button><button data-act="filter" data-id="following">Following</button></div>
        <div class="row"><button class="ghost" data-act="refresh">↻</button><button class="ghost" data-act="mine">My profile</button></div></div>
      <div class="muted" id="sxCount" style="margin-top:6px"></div>
      <form class="card" data-form="post"><textarea name="body" rows="2" maxlength="500" placeholder="What's your NCTO call today?" required></textarea>
        <div class="row between" style="margin-top:8px"><span class="muted" id="sxHint">Sign in to post</span><button class="btn">Post</button></div></form>
      <div id="sxList" class="scroll"></div>`;
    document.body.insertAdjacentHTML("beforeend", `<div id="sxModal" class="sx sx-modal" role="dialog" aria-modal="true"><div></div></div>`);
    // The old sandbox profile tools don't apply once real accounts are on.
    ["#savedAccountsSection", "#authTabCreate", "#createAccountForm", "#recoverAccountForm"].forEach((s) => {
      const el = q(s); (s === "#authTabCreate" ? el.parentElement : el).style.display = "none";
    });
    [panel, q("#sxModal")].forEach((root) => {
      root.addEventListener("click", (e) => { const el = e.target.closest("[data-act]"); if (el) act(el); else if (e.target.id === "sxModal") closeModal(); });
      root.addEventListener("submit", (e) => { e.preventDefault(); submit(e.target); });
    });
    q('[data-tab="timeline"]').addEventListener("click", loadFeed);
    loadFeed();
    // Deferred: calling Supabase inside this callback can deadlock it.
    sb.auth.onAuthStateChange((_event, session) => setTimeout(() => setUser(session?.user), 0));
  }

  window.NCTOSocial = { init };
})();
