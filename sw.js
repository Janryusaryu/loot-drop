const CACHE='loot-v2',SHELL=['./','manifest.webmanifest','bell.js','icons/icon-192.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('loot-')&&n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
/* Newest first. The saved copy is only used when there is no signal. */
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==location.origin)return;
 e.respondWith(fetch(r,r.mode==='navigate'?undefined:{cache:'no-cache'}).then(x=>{if(x.ok){const c=x.clone();e.waitUntil(caches.open(CACHE).then(s=>s.put(r,c)))}return x}).catch(async()=>await caches.match(r,{ignoreSearch:true})||(r.mode==='navigate'?caches.match('./'):Response.error())))});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){}
 e.waitUntil(mine(d).catch(()=>d).then(m=>self.registration.showNotification(m.title||'Loot Drop',{body:m.body||'New deals are in.',icon:'icons/icon-192.png',tag:'loot-drop',renotify:true})))});
/* Turns the daily message into one that only names this phone's picks. With no picks saved, the message stays as sent. */
async function mine(d){
 if(!Array.isArray(d.fresh))return d;
 const r=await (await caches.open('prefs')).match('prefs');if(!r)return d;
 const p=await r.json(),now=Date.now(),items=(await (await fetch('deals.json',{cache:'no-cache'})).json()).items||[];
 const live=i=>!(Date.parse(i.ends)<=now)&&!(Date.parse(i.starts)>now);
 const wish=(p.wish||[]).map(w=>String(w).toLowerCase().trim()).filter(Boolean);
 const wished=i=>wish.some(w=>`${i.name} ${i.game||''}`.toLowerCase().includes(w));
 const want=i=>wished(i)||(i.cat==='money'?p.money&&(!p.games||p.games.includes(i.game)):i.kind==='free'?p.free:p.cheap);
 const name=i=>(i.cat==='money'?`${i.game}: ${i.name}`:i.name)+(i.kind==='free'?' (free)':i.price?` (${i.price})`:'');
 const few=(l,f=name)=>l.slice(0,3).map(f).join(', ')+(l.length>3?` + ${l.length-3} more`:'');
 const fresh=new Set(d.fresh),got=items.filter(i=>fresh.has(i.id)&&live(i)&&want(i)).sort((a,b)=>wished(b)-wished(a)||(b.kind==='free')-(a.kind==='free'));
 const w=got.filter(wished);
 if(got.length)return{title:w.length?`⭐ Wish list deal in Loot Drop`:`${got.length} new for you in Loot Drop`,body:few(got)};
 const still=items.filter(i=>live(i)&&want(i)&&i.cat==='game'&&i.kind==='free');
 return{title:'Nothing new for you today',body:still.length?`No new picks, but ${still.length} free game${still.length>1?'s':''} still to claim: `+few(still,i=>i.name):'Older deals are still in the app.'}}
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window'}).then(w=>w.length?w[0].focus():self.clients.openWindow('./')))});
