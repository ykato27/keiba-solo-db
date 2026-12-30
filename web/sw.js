// 予想の知らせを受け取る部品（web/notice.js が登録する）。知らせには中身がないので、出す文はここに書く。画面やデータの控えは持たない。
self.addEventListener("push", (e) => e.waitUntil(self.registration.showNotification("次の開催日の予想が出ました", { body: "開くと、レースごとに買うか見送るかを見られます。", icon: "/icon-192.png", tag: "forecast" })));
self.addEventListener("notificationclick", (e) => {
  e.notification.close(); const to = new URL("/#race", self.location).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async ([c]) => { if (!c) return self.clients.openWindow(to); const w = await c.focus(); return w.navigate(to).catch(() => self.clients.openWindow(to)); }));
});
