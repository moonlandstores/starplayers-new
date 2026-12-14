self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
// Network-only: never cache wallet, account, admin or session responses.
self.addEventListener('fetch',()=>{});
