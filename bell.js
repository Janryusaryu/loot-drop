{
/* Notifications go through OneSignal. Picks are saved as 3 OneSignal tags: free, cheap, money. */
const d=document.getElementById('bd'),nav=navigator;
const ios=/iPhone|iPad|iPod/.test(nav.userAgent)||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1);
const app=matchMedia('(display-mode: standalone)').matches||nav.standalone===true;
if('serviceWorker' in nav)nav.serviceWorker.register('sw.js').catch(()=>{});
const show=(title,html)=>{d.innerHTML='<div class="in"><h2 id="bt">'+title+'</h2>'+html+'<div class="row act"><button class="got" data-x>Close</button></div></div>'};
const PICKS=[['free','Free games'],['cheap','Cheap games'],['money','Game money']];
const PLATS=[['all','All platforms'],['pc','PC'],['ps','PlayStation'],['xbox','Xbox'],['switch','Switch'],['mobile','Mobile']];
let os=null;
/* Loads OneSignal once. Its worker sits in push/ so it doesn't clash with sw.js. */
const ready=new Promise(async(ok,no)=>{try{
 const id=(await (await fetch('config.json',{cache:'no-cache'})).json()).oneSignalAppId;if(!id)return no('setup');
 window.OneSignalDeferred=window.OneSignalDeferred||[];
 /* OneSignal reads the worker path from the site root, so it must include /loot-drop/. */
 const dir=location.pathname.replace(/[^/]*$/,'');
 OneSignalDeferred.push(async o=>{try{await o.init({appId:id,serviceWorkerPath:dir.slice(1)+'push/OneSignalSDKWorker.js',serviceWorkerParam:{scope:dir+'push/'}});os=o;ok(o)}catch(e){no(e)}});
 const s=document.createElement('script');s.src='https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';s.defer=true;s.onerror=()=>no('load');document.head.appendChild(s);
}catch(e){no(e)}});
ready.catch(()=>{});
const on=()=>!!os?.User.PushSubscription.optedIn;
function picker(tags){const t=k=>tags[k]!=='0',cur=tags.plat||plat();
 return '<div class="pick">'+PICKS.map(([k,n])=>`<label><input type="checkbox" data-k="${k}"${t(k)?' checked':''}> ${n}</label>`).join('')+'</div><label class="psel"><span>Platform / Console</span><select data-plat>'+PLATS.map(([k,n])=>`<option value="${k}"${k===cur?' selected':''}>${n}</option>`).join('')+'</select></label>'}
async function open(){
 if(ios&&!app)return show('Add the app first','<ol><li>Open this page in <b>Safari</b></li><li>Tap <b>Share</b></li><li>Tap <b>Add to Home Screen</b></li><li>Open Loot Drop from your Home Screen</li><li>Tap the bell again</li></ol>');
 show('Notifications','<p>Loading…</p>');
 let o;try{o=await ready}catch(e){return show('Nearly ready',e==='setup'?'<p>Notifications aren’t switched on yet. Check back soon.</p>':'<p>Couldn’t load notifications. Check your signal and tap the bell again.</p>')}
 if(!o.Notifications.isPushSupported())return show('Not on this browser','<p>Try Chrome on Android, or update your iPhone to iOS 16.4 or newer.</p>');
 const tags=o.User.getTags()||{};
 if(on())return show('Notifications','<p>You’re set up ✓ One message a day, just after 5pm. Choose what it tells you about:</p>'+picker(tags)+'<div class="row act"><button class="btn" data-save>Save</button><button class="got" data-off>Turn off</button></div>');
 show('Get a daily message','<p>One message a day, just after 5pm, saying what’s new. Choose what you want:</p>'+picker(tags)+'<div class="row act"><button class="btn" data-on>Turn on</button></div>');
}
/* The platform comes from the app's PC / PlayStation / ... chips. */
const plat=()=>{try{return localStorage.getItem('lootPlat')||'all'}catch(e){return 'all'}};
const syncPlat=p=>{const v=p==='all'?'':p;try{localStorage.setItem('lootPlat',v)}catch(e){}document.querySelector(`#plats [data-p="${v}"]`)?.click()};
const chosen=()=>{const p=d.querySelector('[data-plat]')?.value||plat();return{...Object.fromEntries(PICKS.map(([k])=>[k,d.querySelector(`[data-k="${k}"]`)?.checked?'1':'0'])),plat:p}};
window.lootPlat=p=>{if(on())os.User.addTag('plat',p||'all')};
async function turnOn(b){const t=chosen();b.textContent='Turning on…';
 try{/* Ask straight after the tap: phones only allow it then. */
  if(!os.Notifications.permission)await os.Notifications.requestPermission();
  if(!os.Notifications.permission)return show('Notifications are off','<p>Turn them on for Loot Drop in your phone’s settings, then tap the bell again.</p>');
  await os.User.PushSubscription.optIn();os.User.addTags(t);syncPlat(t.plat);
  show('All set ✓','<p>You’ll get one message a day, just after 5pm. Tap the bell any time to change it.</p>');
 }catch(e){show('That didn’t work','<p>Close the app, open it again and tap the bell.</p>')}}
document.getElementById('bell').onclick=()=>{d.showModal();open()};
d.onclick=async e=>{const b=e.target.closest('button');if(e.target===d||b&&'x' in b.dataset)return d.close();if(!b)return;
 if('on' in b.dataset)turnOn(b);
 if('save' in b.dataset){const t=chosen();os.User.addTags(t);syncPlat(t.plat);b.textContent='Saved ✓'}
 if('off' in b.dataset){await os.User.PushSubscription.optOut();show('Turned off','<p>No more messages. Tap the bell to turn them back on.</p>')}};
}
