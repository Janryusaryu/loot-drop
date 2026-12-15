{
const d=document.getElementById('bd'),nav=navigator;
const ios=/iPhone|iPad|iPod/.test(nav.userAgent)||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1);
const app=matchMedia('(display-mode: standalone)').matches||nav.standalone===true;
if('serviceWorker' in nav)nav.serviceWorker.register('sw.js').catch(()=>{});
const show=(title,html)=>{d.innerHTML='<div class="in"><h2 id="bt">'+title+'</h2>'+html+'<div class="row act"><button class="got" data-x>Close</button></div></div>'};
const bytes=k=>Uint8Array.from(atob((k+'='.repeat((4-k.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
function start(){show('Notifications',`<p><b>Notifications are only for my family and friends.</b> Loot Drop is a personal project.</p>
<p><b>Don’t know me?</b> Please don’t send me your code. Set a daily reminder in your phone’s calendar instead.</p>
<div class="row act"><a class="btn" href="reminder.ics">Daily reminder</a><button class="got" data-code>I know you</button></div>`)}
/* Choices live on this phone only, so changing them never needs a new code. sw.js reads them. */
const GAMES=['Silver Palace','Fortnite','Roblox','Genshin Impact','Honkai: Star Rail','Zenless Zone Zero','Wuthering Waves'];
const getP=async()=>{try{const r=await (await caches.open('prefs')).match('prefs');return r?await r.json():null}catch(e){return null}};
const putP=async p=>(await caches.open('prefs')).put('prefs',new Response(JSON.stringify(p),{headers:{'content-type':'application/json'}}));
const esc=t=>String(t).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const tick=(k,t,on)=>`<label><input type="checkbox" data-k="${esc(k)}"${on?' checked':''}> ${esc(t)}</label>`;
function home(){show('Notifications','<p>You’re set up ✓ You get one message a day, just after 5pm.</p><div class="row act"><button class="btn" data-pick>Choose what I get</button><button class="got" data-code>Show my code</button></div>')}
async function pick(){
 const p=await getP()||{free:true,cheap:true,money:true,games:null,wish:[]};
 let names=GAMES;try{const d=await (await fetch('deals.json',{cache:'no-cache'})).json();names=[...new Set([...GAMES,...d.items.filter(i=>i.cat==='money'&&i.game).map(i=>i.game)])]}catch(e){}
 show('Choose what I get',`<p>Saved on this phone only. Change it any time.</p>
<div class="pick">${tick('free','Free games',p.free)}${tick('cheap','Cheap games',p.cheap)}${tick('money','Game money',p.money)}</div>
<p><b>Game money from:</b></p><div class="pick">${names.map(n=>tick('g:'+n,n,!p.games||p.games.includes(n))).join('')}</div>
<p><b>Wish list</b> (one game per line). You always hear when these turn up.</p><textarea class="box" data-wish aria-label="Wish list" placeholder="Spyro&#10;Tomb Raider">${esc(p.wish.join('\n'))}</textarea>
<div class="row act"><button class="btn" data-save>Save</button></div>`)}
async function keep(b){
 const on=k=>!!d.querySelector(`[data-k="${CSS.escape(k)}"]`)?.checked;
 const all=[...d.querySelectorAll('[data-k^="g:"]')],games=all.filter(x=>x.checked).map(x=>x.dataset.k.slice(2));
 const p={free:on('free'),cheap:on('cheap'),money:on('money'),games:games.length===all.length?null:games,wish:d.querySelector('[data-wish]').value.split('\n').map(t=>t.trim()).filter(Boolean).slice(0,30)};
 try{await putP(p);b.textContent='Saved ✓'}catch(e){b.textContent='Couldn’t save. Try again'}}
async function code(){
 if(ios&&!app)return show('Add the app first','<ol><li>Open this page in <b>Safari</b></li><li>Tap <b>Share</b></li><li>Tap <b>Add to Home Screen</b></li><li>Open Loot Drop from your Home Screen</li><li>Tap the bell again</li></ol>');
 if(!('PushManager' in window)||!('Notification' in window)||!('serviceWorker' in nav))return show('Not on this browser','<p>Try Chrome on Android, or update your iPhone to iOS 16.4 or newer.</p>');
 try{
  /* Ask first: phones only allow the question straight after a tap. */
  if(await Notification.requestPermission()!=='granted')return show('Notifications are off','<p>Turn them on for Loot Drop in your phone’s settings, then tap the bell again.</p>');
  const key=(await (await fetch('config.json',{cache:'no-cache'})).json()).vapidPublicKey;
  if(!key)return show('Nearly ready','<p>I haven’t finished setting up notifications yet.</p>');
  const reg=await nav.serviceWorker.ready;
  let sub=await reg.pushManager.getSubscription();
  const want=bytes(key),have=sub&&sub.options.applicationServerKey;
  if(have&&String(new Uint8Array(have))!==String(want)){await sub.unsubscribe();sub=null}
  sub=sub||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:want});
  show('Your code','<p>Send this <b>only to me</b>, in a private message. Never post it in a group.</p><textarea class="box" readonly aria-label="Your code"></textarea><div class="row act"><button class="btn" data-copy>Copy code</button><button class="got" data-pick>Choose what I get</button></div>');
  d.querySelector('textarea').value=JSON.stringify(sub);
 }catch(e){show('That didn’t work','<p>Close the app, open it again and tap the bell.</p>')}
}
const setUp=async()=>{try{return Notification.permission==='granted'&&!!await (await nav.serviceWorker.getRegistration())?.pushManager.getSubscription()}catch(e){return false}};
document.getElementById('bell').onclick=async()=>{(await setUp())?home():start();d.showModal()};
d.onclick=async e=>{const b=e.target.closest('button');if(e.target===d||b&&'x' in b.dataset)return d.close();if(!b)return;
 if('code' in b.dataset)code();
 if('pick' in b.dataset)pick();
 if('save' in b.dataset)keep(b);
 if('copy' in b.dataset){const t=d.querySelector('textarea');try{await nav.clipboard.writeText(t.value);b.textContent='Copied ✓'}catch(x){t.select();b.textContent='Hold the code to copy'}}};
}
