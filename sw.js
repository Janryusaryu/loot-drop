const CACHE='loot-v14',SHELL=['./','manifest.webmanifest','bell.js','icons/icon-192.png?v=2'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('loot-')&&n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
/* Newest first. The saved copy is only used when there is no signal. */
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==location.origin)return;
 e.respondWith(fetch(r,r.mode==='navigate'?undefined:{cache:'no-cache'}).then(x=>{if(x.ok){const c=x.clone();e.waitUntil(caches.open(CACHE).then(s=>s.put(r,c)))}return x}).catch(async()=>await caches.match(r,{ignoreSearch:true})||(r.mode==='navigate'?caches.match('./'):Response.error())))});
/* Notifications are handled by OneSignal's own worker in push/. */
