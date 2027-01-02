/* NativeCTO stories and in-site camera. */
(function () {
  "use strict";
  let s, groups = [], stream = null, recorder = null, facing = "user", captured = null, ticker = null, viewTimer = null, previewUrl = null, session = 0, thumbs = [];
  const q = (x) => document.querySelector(x);
  const url = (u) => (/^https:\/\//.test(u || "") ? s.esc(u) : "");

  const CSS = `
  .sx .tray{display:flex;gap:12px;overflow-x:auto;padding:4px 2px 12px}
  .sx .tray button{flex:none;width:72px;text-align:center;font-size:11px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .sx .ring{position:relative;display:flex;width:66px;height:66px;margin:0 auto 4px;border-radius:50%;padding:3px;box-sizing:border-box;align-items:center;justify-content:center;background:rgba(255,255,255,.14)}
  .sx .ring.live{background:conic-gradient(#22d3ee,#a78bfa,#fb7185,#fbbf24,#22d3ee)}
  .sx .ring .av{width:58px;height:58px;border:3px solid #050608;box-sizing:border-box}
  .sx .plus{position:absolute;right:-1px;bottom:-1px;width:22px;height:22px;border-radius:50%;background:#22d3ee;color:#020617;font-weight:700;font-size:16px;line-height:22px;border:2px solid #050608}
  #sxStory,#sxCam{position:fixed;inset:0;z-index:70;background:#000;display:none;flex-direction:column}
  #sxStory .stage,#sxCam .stage{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
  #sxStory .stage img,#sxStory .stage video,#sxCam .stage img,#sxCam .stage video{width:100%;height:100%;object-fit:contain}
  #sxStory .top .av{width:34px;height:34px;flex:none;object-fit:cover}
  #sxStory .top{position:absolute;top:calc(8px + env(safe-area-inset-top));left:10px;right:10px;z-index:2}
  #sxStory .bars{display:flex;gap:4px;margin-bottom:8px}.bars i{flex:1;height:3px;border-radius:3px;background:rgba(255,255,255,.3);overflow:hidden}
  .bars b{display:block;height:100%;width:0;background:#fff}.bars b.done{width:100%}
  #sxStory .tap{position:absolute;top:80px;bottom:80px;width:40%;z-index:1}
  #sxCam .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:calc(10px + env(safe-area-inset-top)) 10px 10px;width:100%;height:100%;box-sizing:border-box;overflow-y:auto;align-content:start}
  #sxCam .grid>div{position:relative;aspect-ratio:3/4}
  #sxCam .stage .grid img,#sxCam .stage .grid video{object-fit:cover;border-radius:12px}
  #sxCam .grid button{position:absolute;top:4px;right:4px;width:28px;height:28px;border-radius:50%;background:rgba(0,0,0,.7)}
  #sxCam .bar{padding:12px 14px calc(14px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:10px}
  #sxCam .shutter{width:76px;height:76px;border-radius:50%;border:5px solid #fff;background:#f43f5e;margin:0 auto;display:block}
  #sxCam .shutter.rec{border-radius:22px;box-shadow:0 0 0 8px rgba(244,63,94,.35)}
  #sxCam .clock{position:absolute;top:calc(14px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);background:#f43f5e;border-radius:999px;padding:3px 12px;font-weight:700;display:none}`;

  /* ---------- Story tray ---------- */
  async function render() {
    const me = s.me();
    if (!me || !q("#sxStories")) return;
    const since = new Date(Date.now() - 86400000).toISOString();
    const { data, error } = await s.sb().from("stories").select("*").gt("created_at", since).order("created_at", { ascending: true }).limit(200);
    const rows = error ? [] : data;
    const people = await s.profilesById([me.id, ...rows.map((r) => r.author_id)]);
    const byAuthor = new Map();
    rows.forEach((r) => byAuthor.set(r.author_id, [...(byAuthor.get(r.author_id) || []), r]));
    const following = new Set(s.following());
    const others = [...byAuthor.keys()].filter((id) => id !== me.id).sort((a, b) => following.has(b) - following.has(a));
    groups = [me.id, ...others].map((id) => ({ id, person: people.get(id) || { display_name: "Member" }, items: byAuthor.get(id) || [] }));
    const tray = q("#sxStories");
    if (!tray) return;
    tray.innerHTML = groups.map((g, i) => {
      const mine = g.id === me.id;
      const latest = g.items[g.items.length - 1];
      return `<button data-story="${i}"><span class="ring ${g.items.length ? "live" : ""}">${s.avatar(g.person)}${mine ? `<span class="plus" data-story-add="1">+</span>` : ""}</span>${mine ? "Your story" : s.esc(g.person.display_name)}${s.badge(g.id)}${latest ? `<br><span class="muted">${age(latest.created_at)}</span>` : ""}</button>`;
    }).join("");
    // A clear second tile for adding more once you already have a story.
    if (groups[0].items.length) tray.firstElementChild.insertAdjacentHTML("afterend", `<button data-story-add="1"><span class="ring" style="border:2px dashed #22d3ee;background:none;font-size:28px;color:#22d3ee">+</span>Add more</button>`);
  }

  // How long a story has been up.
  const age = (d) => {
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(d)) / 60000));
    return minutes < 1 ? "just now" : minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
  };

  function closeViewer() {
    clearTimeout(viewTimer);
    const box = q("#sxStory");
    box.style.display = "none";
    box.innerHTML = "";
  }

  function view(g, i) {
    clearTimeout(viewTimer);
    const group = groups[g];
    if (!group) return closeViewer();
    if (i < 0) i = 0;
    const item = group.items[i];
    if (!item) return g + 1 < groups.length && group.items.length ? view(g + 1, 0) : closeViewer();
    const mine = s.me()?.id === group.id, video = item.media_type === "video";
    const box = q("#sxStory");
    box.style.display = "flex";
    box.innerHTML = `<div class="top"><div class="bars">${group.items.map((_, n) => `<i><b class="${n < i ? "done" : ""}"></b></i>`).join("")}</div>
        <div class="row between"><span class="row">${s.avatar(group.person)}<b>${s.esc(group.person.display_name)}${s.badge(group.id)}</b><span style="opacity:.75;font-size:12px">${age(item.created_at)}</span></span>
        <span class="row">${mine ? `<button class="ghost" data-v="delete">Delete</button>` : ""}<button class="ghost" data-v="close" aria-label="Close">✕</button></span></div></div>
      <div class="stage">${video ? `<video playsinline autoplay src="${url(item.media_url)}"></video>` : `<img alt="" src="${url(item.media_url)}">`}</div>
      ${mine ? `<button class="btn" data-story-add="1" style="position:absolute;z-index:2;left:50%;transform:translateX(-50%);bottom:calc(20px + env(safe-area-inset-bottom));white-space:nowrap">+ Add to story</button>` : ""}
      <button class="tap" data-v="prev" style="left:0" aria-label="Previous"></button><button class="tap" data-v="next" style="right:0;width:60%" aria-label="Next"></button>`;
    box.dataset.g = g; box.dataset.i = i;
    const bar = box.querySelectorAll(".bars b")[i];
    const run = (seconds) => {
      bar.style.transition = `width ${seconds}s linear`;
      requestAnimationFrame(() => requestAnimationFrame(() => (bar.style.width = "100%")));
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => view(g, i + 1), seconds * 1000);
    };
    if (!video) return run(5);
    const v = box.querySelector("video");
    v.onloadedmetadata = () => run(Number.isFinite(v.duration) ? Math.min(v.duration, 30) : 30);
    v.onended = () => view(g, i + 1);
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  }

  async function removeStory(g, i) {
    const item = groups[g]?.items[i];
    clearTimeout(viewTimer);
    if (!item || !confirm("Delete this story?")) return view(g, i);
    const { error } = await s.sb().from("stories").delete().eq("id", item.id);
    if (s.fail(error)) return;
    const file = item.media_url.split("/object/public/media/")[1];
    if (file) await s.sb().storage.from("media").remove([file]);
    closeViewer();
    render();
  }

  /* ---------- Camera ---------- */
  function stopStream() {
    clearInterval(ticker);
    if (recorder && recorder.state !== "inactive") { recorder.onstop = null; recorder.stop(); }
    recorder = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  function closeCamera() {
    session++;
    stopStream();
    captured = null;
    URL.revokeObjectURL(previewUrl);
    const box = q("#sxCam");
    box.style.display = "none";
    box.innerHTML = "";
  }

  function openCamera() {
    if (!s.requireProfile()) return;
    closeViewer();
    live();
  }

  async function live() {
    const mine = ++session;
    stopStream();
    captured = null;
    const box = q("#sxCam");
    box.style.display = "flex";
    box.innerHTML = `<div class="stage"><video autoplay muted playsinline style="${facing === "user" ? "transform:scaleX(-1)" : ""}"></video><div class="clock">0:00 / 0:30</div></div>
      <div class="bar"><button class="shutter" data-c="record" aria-label="Record video"></button><div class="muted" style="text-align:center">Red button records up to 30 seconds</div>
        <div class="row between"><button class="ghost" data-c="close">Close</button><button class="ghost" data-c="photo">📷 Take photo</button><button class="ghost" data-c="flip">🔄 Flip</button></div>
        <label class="ghost" style="text-align:center">Choose from phone (pick one or many)<input type="file" accept="image/*,video/*" multiple data-c="file" style="display:none"></label></div>`;
    const video = { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } };
    let media = null;
    try { media = await navigator.mediaDevices.getUserMedia({ video, audio: true }); }
    catch (e) {
      try { media = await navigator.mediaDevices.getUserMedia({ video }); s.toast("Microphone is off, so videos will have no sound"); }
      catch (err) { s.toast("Camera not available. Allow camera access, or choose a file."); }
    }
    // The person may have closed or flipped the camera while we were waiting.
    if (mine !== session) return media?.getTracks().forEach((t) => t.stop());
    stream = media;
    if (media) box.querySelector("video").srcObject = media;
  }

  function record() {
    if (recorder && recorder.state === "recording") return recorder.stop();
    if (!stream) return s.toast("Camera is not ready");
    if (!window.MediaRecorder) return s.toast("This browser can't record. Choose a file instead.");
    const type = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const chunks = [];
    recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 2500000 });
    const current = recorder;
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const mime = (current.mimeType || type || "video/mp4").split(";")[0];
      preview(new File(chunks, `clip.${mime === "video/webm" ? "webm" : "mp4"}`, { type: mime }), true);
    };
    recorder.start();
    const started = Date.now(), clock = q("#sxCam .clock");
    q("#sxCam .shutter").classList.add("rec");
    clock.style.display = "block";
    ticker = setInterval(() => {
      const sec = Math.min(30, Math.floor((Date.now() - started) / 1000));
      clock.textContent = `0:${String(sec).padStart(2, "0")} / 0:30`;
      if (Date.now() - started >= 30000 && current.state === "recording") current.stop();
    }, 200);
  }

  function snap() {
    const v = q("#sxCam video");
    if (!stream || !v.videoWidth) return s.toast("Camera is not ready");
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    c.toBlob((blob) => preview(new File([blob], "photo.jpg", { type: "image/jpeg" }), true), "image/jpeg", 0.9);
  }

  function preview(file, recorded) {
    session++;
    stopStream();
    captured = { file, recorded };
    URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    const isVideo = file.type.startsWith("video/");
    q("#sxCam").innerHTML = `<div class="stage">${isVideo ? `<video controls autoplay loop playsinline src="${previewUrl}"></video>` : `<img alt="" src="${previewUrl}">`}</div>
      <div class="bar"><input name="caption" maxlength="500" placeholder="Caption (for timeline posts)">
        <div class="row"><button class="btn" data-c="story" style="flex:1">Add to story</button><button class="wallet" data-c="post" style="flex:1">Post to timeline</button></div>
        <div class="row between"><button class="ghost" data-c="close">Discard</button><button class="ghost" data-c="retake">Retake</button></div></div>`;
  }

  // Several photos and videos at once: they become separate stories, in the order picked.
  function previewMany(files) {
    session++;
    stopStream();
    if (files.length > 10) s.toast("Only the first 10 were added");
    captured = { files: files.slice(0, 10) };
    URL.revokeObjectURL(previewUrl);
    thumbs.forEach((u) => URL.revokeObjectURL(u));
    thumbs = captured.files.map((f) => URL.createObjectURL(f));
    drawMany();
  }
  function drawMany() {
    q("#sxCam").innerHTML = `<div class="stage"><div class="grid">${captured.files.map((f, i) => `<div>${f.type.startsWith("video/") ? `<video muted playsinline preload="metadata" src="${thumbs[i]}#t=0.1"></video>` : `<img alt="" src="${thumbs[i]}">`}<button data-c="drop" data-i="${i}" aria-label="Remove">✕</button></div>`).join("")}</div></div>
      <div class="bar"><button class="btn" data-c="story">Add ${captured.files.length} to story</button>
        <div class="row between"><button class="ghost" data-c="close">Discard</button><button class="ghost" data-c="retake">Back to camera</button></div></div>`;
  }

  async function publishMany() {
    const item = captured, total = item.files.length, failed = [];
    item.busy = true;
    let added = 0;
    for (let i = 0; i < total; i++) {
      // Discarding while uploading stops the rest.
      if (captured !== item) break;
      let media = null;
      try { media = await s.uploadMedia(item.files[i], false, ` ${i + 1} of ${total}`); }
      catch (e) { console.error(e); s.toast(`Not posted. ${e.message || e}`); }
      const res = media && (await s.sb().from("stories").insert({ author_id: s.me().id, ...media }));
      if (media && !s.fail(res.error)) added++;
      else failed.push(i);
    }
    item.busy = false;
    if (added) s.toast(`Added ${added} of ${total} to your story`, "buy");
    if (captured !== item) return s.goHome("mine");
    if (!failed.length) { closeCamera(); return s.goHome("mine"); }
    // Keep only what didn't upload, so trying again can't post anything twice.
    thumbs = thumbs.filter((_, i) => failed.includes(i));
    item.files = item.files.filter((_, i) => failed.includes(i));
    drawMany();
    if (added) render();
  }

  async function publish(target) {
    const item = captured;
    if (!item || item.busy) return;
    if (item.files) return publishMany();
    item.busy = true;
    const caption = q("#sxCam [name=caption]").value.trim();
    let media = null;
    try { media = await s.uploadMedia(item.file, item.recorded); }
    catch (e) { console.error(e); s.toast(`Not posted. ${e.message || e}`); }
    if (!media) { item.busy = false; return; }
    const me = s.me().id;
    const res = target === "story"
      ? await s.sb().from("stories").insert({ author_id: me, ...media })
      : await s.sb().from("posts").insert({ author_id: me, body: caption, ...media });
    item.busy = false;
    if (s.fail(res.error)) return;
    closeCamera();
    s.toast(target === "story" ? "Added to your story" : "Posted", "buy");
    s.goHome("mine");
  }

  function init(api) {
    s = api;
    document.head.insertAdjacentHTML("beforeend", `<style>${CSS}</style>`);
    document.body.insertAdjacentHTML("beforeend", `<div id="sxStory" class="sx" role="dialog" aria-modal="true"></div><div id="sxCam" class="sx" role="dialog" aria-modal="true"></div>`);
    document.addEventListener("click", (e) => {
      const add = e.target.closest("[data-story-add]"), story = e.target.closest("[data-story]"), v = e.target.closest("[data-v]"), c = e.target.closest("button[data-c]");
      if (add) return openCamera();
      if (story) { const g = Number(story.dataset.story); return groups[g]?.items.length ? view(g, 0) : openCamera(); }
      if (v) {
        const box = q("#sxStory"), g = Number(box.dataset.g), i = Number(box.dataset.i);
        if (v.dataset.v === "close") return closeViewer();
        if (v.dataset.v === "delete") return removeStory(g, i);
        return view(g, i + (v.dataset.v === "next" ? 1 : -1));
      }
      if (!c) return;
      const a = c.dataset.c;
      if (a === "close") closeCamera();
      else if (a === "record") record();
      else if (a === "photo") snap();
      else if (a === "flip") { facing = facing === "user" ? "environment" : "user"; live(); }
      else if (a === "retake") live();
      else if (a === "drop") {
        if (captured?.busy) return;
        const i = Number(c.dataset.i);
        captured.files.splice(i, 1); thumbs.splice(i, 1);
        captured.files.length ? drawMany() : live();
      }
      else publish(a);
    });
    document.addEventListener("change", (e) => {
      if (e.target.dataset?.c !== "file" || !e.target.files.length) return;
      e.target.files.length > 1 ? previewMany([...e.target.files]) : preview(e.target.files[0], false);
    });
  }

  function userChanged() { closeViewer(); closeCamera(); }

  window.NCTOStories = { init, render, openCamera, userChanged };
})();
