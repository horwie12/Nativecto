/* Shows $Native notifications, also when the site is closed. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data.json(); } catch (err) {}
  e.waitUntil(self.registration.showNotification("$Native", {
    body: data.body || "You have a new notification",
    icon: "assets/icon-192.png",
    badge: "assets/icon-192.png",
    tag: data.tag,
    data: { link: data.link || "" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const link = e.notification.data?.link || "";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
    const page = open.find((c) => c.url.startsWith(self.registration.scope));
    if (page) { page.postMessage({ link }); return page.focus(); }
    return self.clients.openWindow(self.registration.scope + link);
  }));
});
