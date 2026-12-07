// Notifications only; never cache authenticated responses or private records.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const kind=event.notification.data?.kind;
  const route=kind==='WATER'||kind==='PROTEIN'?'nutrition':kind==='WORKOUT'?'gym':kind==='MEASUREMENT'?'progress':'home';
  event.waitUntil(self.clients.openWindow('/#/'+route));
});
