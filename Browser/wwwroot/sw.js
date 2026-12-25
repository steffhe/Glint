// Shows reminders when Glint is closed. It keeps no copy of the page, so Glint is always the latest version.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

const pages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

self.addEventListener('push', event => event.waitUntil((async () => {
  const { id, text, at } = event.data.json();
  // Glint is telling you itself.
  if ((await pages()).some(({ visibilityState }) => visibilityState === 'visible')) return;
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(at);
  // It may arrive late, for example if the phone was off.
  const day = new Date(at).toDateString() === new Date().toDateString() ? '' : `${new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(at)} `;
  await self.registration.showNotification(text, {
    body: `Reminder · ${day}${time}`, tag: id, renotify: true, timestamp: at, icon: './icon-192.png', badge: './badge.png'
  });
})()));

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const [page] = await pages();
    return page ? page.focus() : self.clients.openWindow('./');
  })());
});
