/* NativeCTO verification: paid requests, reviewed by the owner. */
(function () {
  "use strict";
  let s;
  const q = (x) => document.querySelector(x);
  const codeFor = (id) => "NCTO-" + id.slice(0, 8).toUpperCase();
  const https = (u) => { try { const x = new URL(u); return x.protocol === "https:" && !x.username ? x.href : ""; } catch (e) { return ""; } };
  const panel = (html) => s.showModal(`<div class="row between"><h2 style="margin:0;font-size:18px">Verification</h2><button class="ghost" data-act="close">Close</button></div>${html}`);

  async function open() {
    if (!s.requireProfile()) return;
    const sb = s.sb(), me = s.me().id;
    const admin = await sb.rpc("is_admin");
    if (s.fail(admin.error)) return;
    const settings = (await sb.from("verify_settings").select("*").eq("id", 1).maybeSingle()).data || { price: "", pay_url: "" };
    return admin.data === true ? owner(settings) : request(settings, me);
  }

  async function request(settings, me) {
    const [mine, badge] = await Promise.all([
      s.sb().from("verify_requests").select("*").eq("user_id", me).maybeSingle(),
      s.sb().from("verified").select("user_id").eq("user_id", me).maybeSingle(),
    ]);
    if (s.fail(mine.error) || s.fail(badge.error)) return;
    if (badge.data) return panel(`<div class="card">You are verified ${s.badgeIcon}<div class="muted">Changing your name or handle removes the badge.</div></div>`);
    if (mine.data?.status === "pending") return panel(`<div class="card">Your request is waiting for review.<div class="muted">Keep the code <b>${codeFor(me)}</b> in your social media bio until then.</div></div>`);
    const pay = https(settings.pay_url);
    if (!pay) return panel(`<div class="card">Verification is not open yet. Check back soon.</div>`);
    panel(`${mine.data ? `<div class="card">Your last request was not approved. You can send it again.</div>` : ""}
      <div class="card"><b>1. Prove it's you</b><div class="muted">Add this code to the bio of your own Instagram, X or TikTok:</div><div style="font-size:22px;font-weight:700;text-align:center;margin-top:8px">${codeFor(me)}</div></div>
      <div class="card"><b>2. Pay ${s.esc(settings.price)}</b><div class="muted">Keep the payment reference from your receipt.</div><a class="ghost" target="_blank" rel="noopener noreferrer" href="${s.esc(pay)}" style="display:block;text-align:center;margin-top:8px">Open payment page ↗</a></div>
      <form class="card" data-vform="request"><b>3. Send your request</b>
        <input name="full_name" placeholder="Your real name" minlength="2" maxlength="80" required style="margin-top:8px">
        <input name="social_link" type="url" placeholder="https://instagram.com/yourname" maxlength="200" required style="margin-top:8px">
        <input name="payment_ref" placeholder="Payment reference" minlength="3" maxlength="100" required style="margin-top:8px">
        <button class="btn" style="width:100%;margin-top:10px">Submit</button>
        <div class="muted" style="margin-top:8px">The badge is given only after your identity and payment are checked.</div></form>`);
  }

  async function owner(settings) {
    const { data, error } = await s.sb().from("verify_requests").select("*").eq("status", "pending").order("created_at", { ascending: true });
    if (s.fail(error)) return;
    const people = await s.profilesById(data.map((r) => r.user_id));
    panel(`${data.map((r) => {
      const p = people.get(r.user_id) || { display_name: "Member", handle: "member" };
      const link = https(r.social_link);
      return `<div class="card"><b>${s.esc(p.display_name)}</b> <span class="muted">@${s.esc(p.handle)}</span>
        <div>Real name: ${s.esc(r.full_name)}</div><div>Payment reference: <b>${s.esc(r.payment_ref)}</b></div>
        <div style="overflow-wrap:anywhere">${link ? `<a target="_blank" rel="noopener noreferrer" href="${s.esc(link)}" style="color:#22d3ee">${s.esc(link)}</a>` : ""}</div>
        <div class="muted">Before approving: find <b>${codeFor(r.user_id)}</b> in that bio, check the account really is theirs, and find the payment in your payment dashboard.</div>
        <div class="row" style="margin-top:8px"><button class="btn" data-verify="yes" data-id="${s.esc(r.user_id)}" style="flex:1">Approve</button><button class="ghost" data-verify="no" data-id="${s.esc(r.user_id)}" style="flex:1">Reject</button></div></div>`;
    }).join("") || `<div class="card muted">No requests waiting.</div>`}
      <form class="card" data-vform="settings"><b>Price and payment link</b>
        <input name="price" placeholder="Price, e.g. ₦5,000" maxlength="40" value="${s.esc(settings.price)}" style="margin-top:8px">
        <input name="pay_url" type="url" placeholder="Your Paystack or Flutterwave payment link" value="${s.esc(settings.pay_url)}" style="margin-top:8px">
        <button class="btn" style="width:100%;margin-top:10px">Save</button>
        <div class="muted" style="margin-top:8px">Requests open once a payment link is saved.</div></form>`);
  }

  async function submit(form) {
    const sb = s.sb();
    if (form.dataset.vform === "settings") {
      const pay = form.pay_url.value.trim();
      if (pay && !https(pay)) return s.toast("The payment link must start with https://");
      const { error } = await sb.from("verify_settings").update({ price: form.price.value.trim(), pay_url: pay }).eq("id", 1);
      if (!s.fail(error)) s.toast("Saved", "buy");
      return;
    }
    const link = https(form.social_link.value.trim());
    if (!link) return s.toast("The social link must start with https://");
    const { error } = await sb.from("verify_requests").upsert({ user_id: s.me().id, full_name: form.full_name.value.trim(), social_link: link, payment_ref: form.payment_ref.value.trim(), status: "pending" });
    if (s.fail(error)) return;
    s.toast("Request sent", "buy");
    open();
  }

  function init(api) {
    s = api;
    document.addEventListener("submit", (e) => { if (e.target.dataset.vform) { e.preventDefault(); submit(e.target); } });
    document.addEventListener("click", async (e) => {
      const el = e.target.closest("[data-verify]");
      if (!el) return;
      const approve = el.dataset.verify === "yes";
      if (!confirm(approve ? "Give this account a verification badge?" : "Reject this request?")) return;
      const { error } = await s.sb().rpc("review_verification", { p_user: el.dataset.id, p_approve: approve });
      if (!s.fail(error)) open();
    });
  }

  window.NCTOVerify = { init, open };
})();
