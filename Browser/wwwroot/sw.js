// Shows notifications when Glint is closed. It keeps no copy of the page, so Glint is always the latest version.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

const pages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

self.addEventListener('push', event => event.waitUntil((async () => {
  const { id, kind, title, body, at } = event.data.json();
  // Glint is telling you itself.
  if ((await pages()).some(({ visibilityState }) => visibilityState === 'visible')) return;
  await self.registration.showNotification(title, {
    body, tag: id, renotify: true, timestamp: at, icon: './icon-192.png', badge: './badge.png', data: { kind }
  });
})()));

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const [page] = await pages(), { kind } = event.notification.data;
    if (!page) return self.clients.openWindow(`./?about=${kind}`);
    page.postMessage({ about: kind });
    return page.focus();
  })());
});
