// Sends the daily message through OneSignal. Each mix of picks (free, cheap, money tags) gets its own message.
// Never prints the API key, because logs in a public repo are public.
const fs=require('fs'),{execFileSync}=require('child_process');
const test=process.env.TEST==='true',dry=process.env.DRY==='true',now=Date.now();
const site='https://janryusaryu.github.io/loot-drop/';
const list=t=>{try{const i=JSON.parse(t).items;return Array.isArray(i)?i:[]}catch{return[]}};
const live=i=>!(Date.parse(i.ends)<=now)&&!(Date.parse(i.starts)>now);
let before=[];try{before=list(execFileSync('git',['show',`${process.env.BEFORE||'HEAD^'}:deals.json`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}))}catch{}
// A deal is new if it wasn't live in yesterday's list when that list was made.
const old=new Set(before.filter(i=>!(Date.parse(i.starts)>now-864e5)).map(i=>i.id));
const items=list(fs.readFileSync('deals.json','utf8')).filter(live);
const fresh=items.filter(i=>!old.has(i.id)).sort((a,b)=>(b.kind==='free')-(a.kind==='free')||!!b.top-!!a.top);
// Game money with no platform suits everyone. Games with no platform are PC.
const PLATS=['all','pc','ps','xbox','switch','mobile'];
const fits=(i,p)=>p==='all'||i.cat==='money'&&!i.platform||(i.platform||'pc')===p;
const group=i=>i.cat==='money'?'money':i.kind==='free'?'free':'cheap';
const name=i=>(i.cat==='money'?`${i.game}: ${i.name}`:i.name)+(i.kind==='free'?' (free)':i.price?` (${i.price})`:'');
const few=(l,f=name)=>l.slice(0,3).map(f).join(', ')+(l.length>3?` + ${l.length-3} more`:'');

// Always says whether anything is new, so people know if it's worth opening.
function message(want,p){
 const mine=fresh.filter(i=>fits(i,p)&&want.includes(group(i)));
 if(mine.length)return{title:`${mine.length} new deal${mine.length>1?'s':''} in Loot Drop`,body:(want.includes('free')&&!mine.some(i=>group(i)==='free')?'No new free games today, but: ':'')+few(mine)};
 // Nothing new: remind people what's still worth grabbing, best first.
 const best=(a,b)=>!!b.top-!!a.top||(Date.parse(a.ends)||9e15)-(Date.parse(b.ends)||9e15);
 const pick=g=>want.includes(g)?items.filter(i=>fits(i,p)&&group(i)===g).sort(best):[];
 // Rotate through the best few each day, so the reminder isn't the same game every time.
 const day=Math.floor(now/864e5),spin=l=>{const t=l.slice(0,5);if(!t.length)return l;const k=day%t.length;return[t[k],...l.filter(i=>i!==t[k])]};
 const free=spin(pick('free')),cheap=spin(pick('cheap')),cash=spin(pick('money')),more=l=>l.length>1?` + ${l.length-1} more`:'';
 const bits=[free.length&&`Don’t forget to claim ${free[0].name}${more(free)}.`,cheap.length&&`Still cheap: ${name(cheap[0])}${more(cheap)}.`,cash.length&&`Game money still live: ${cash[0].game}${more(cash)}.`].filter(Boolean);
 return{title:'No new deals in Loot Drop today',body:bits.length?bits.join(' '):'Older deals are still in the app.'};
}
const KEYS=['free','cheap','money'];
// Every mix of picks except "none". A missing tag counts as picked.
const mixes=test?[null]:[1,2,3,4,5,6,7].flatMap(n=>PLATS.map(p=>[KEYS.filter((k,b)=>n&1<<b),p]));
const filters=(want,p)=>[...KEYS.flatMap(k=>[{field:'tag',key:k,relation:want.includes(k)?'!=':'=',value:'0'},{operator:'AND'}]),{field:'tag',key:'plat',relation:'=',value:p}];

(async()=>{
 const app_id=JSON.parse(fs.readFileSync('config.json','utf8')).oneSignalAppId,key=(process.env.ONESIGNAL_API_KEY||'').trim();
 if(!dry&&(!app_id||!key)){console.log('OneSignal is not set up yet.');process.exit(test?1:0)}
 let bad=0;
 for(const mix of mixes){
  const [want,p]=mix||[];
  const m=want?message(want,p):{title:'Loot Drop',body:'Test worked! You will get new deals here.'};
  const body={app_id,target_channel:'push',headings:{en:m.title},contents:{en:m.body},url:site,chrome_web_icon:site+'icons/icon-192.png',ttl:43200,
   ...(want?{filters:filters(want,p)}:{filters:[{field:'tag',key:'plat',relation:'exists'}]})};
  const who=want?want.join('+')+' on '+p:'everyone';
  if(dry){console.log(who,'|',m.title,'|',m.body);continue}
  try{const r=await fetch('https://api.onesignal.com/notifications?c=push',{method:'POST',headers:{Authorization:'Key '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
   const j=await r.json().catch(()=>({}));
   if(!r.ok){bad++;console.log(`${who}: failed (${r.status}) ${JSON.stringify(j.errors||'')}`)}
   else console.log(`${who}: ${j.id?'sent':'nobody with these picks'}`+(j.errors&&!j.id?' '+JSON.stringify(j.errors):''))}
  catch(e){bad++;console.log(`${who}: failed (${e.message})`)}
 }
 if(bad)process.exit(1);
})();
