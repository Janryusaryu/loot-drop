// Sends one notification per phone code. Never prints a code, because logs in a public repo are public.
const fs=require('fs'),{execFileSync}=require('child_process'),push=require('web-push');
const test=process.env.TEST==='true',now=Date.now();
const list=t=>{try{const i=JSON.parse(t).items;return Array.isArray(i)?i:[]}catch{return[]}};
const live=i=>!(Date.parse(i.ends)<=now)&&!(Date.parse(i.starts)>now);
let before=[];try{before=list(execFileSync('git',['show',`${process.env.BEFORE||'HEAD^'}:deals.json`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}))}catch{}
// A deal is new if it wasn't live in yesterday's list when that list was made.
const old=new Set(before.filter(i=>!(Date.parse(i.starts)>now-864e5)).map(i=>i.id));
const fresh=list(fs.readFileSync('deals.json','utf8')).filter(i=>live(i)&&!old.has(i.id)).sort((a,b)=>(b.kind==='free')-(a.kind==='free')||!!b.top-!!a.top);
const name=i=>(i.cat==='money'?`${i.game}: ${i.name}`:i.name)+(i.kind==='free'?' (free)':i.price?` (${i.price})`:'');
const few=(l,f=name)=>l.slice(0,3).map(f).join(', ')+(l.length>3?` + ${l.length-3} more`:'');
const freeGame=i=>i.cat==='game'&&i.kind==='free';
// Always says whether anything is new, so people know if it's worth opening.
const still=list(fs.readFileSync('deals.json','utf8')).filter(i=>live(i)&&freeGame(i));
const msg=test?{title:'Loot Drop',body:'Test worked! You will get new deals here.'}
 :fresh.length?{title:`${fresh.length} new deal${fresh.length>1?'s':''} in Loot Drop`,body:(fresh.some(freeGame)?'':'No new free games, but: ')+few(fresh)}
 :{title:'Nothing new in Loot Drop today',body:still.length?`No new free games, but ${still.length} still free to claim: `+few(still,i=>i.name):'No new free games today. Older deals are still in the app.'};
// Phones with saved picks rewrite the message from these ids (see sw.js).
if(!test)msg.fresh=fresh.map(i=>String(i.id)).slice(0,60);
const {VAPID_PUBLIC_KEY:pub,VAPID_PRIVATE_KEY:priv,VAPID_SUBJECT:subject}=process.env;
const pubKey=pub||JSON.parse(fs.readFileSync('config.json','utf8')).vapidPublicKey;
const codes=[];for(let n=1;n<=10;n++){const t=(process.env['PUSH_'+n]||'').trim();if(t)codes.push([n,t])}
if(!pubKey||!priv){console.log('Notification keys are not set up yet.');process.exit(test?1:0)}
if(!codes.length){console.log('No phone codes saved yet.');process.exit(test?1:0)}
push.setVapidDetails(subject,pubKey.trim(),priv.trim());
(async()=>{let bad=0;for(const [n,t] of codes){
 let sub;try{sub=JSON.parse(t)}catch{console.log(`PUSH_${n}: not a full code. Paste it again.`);bad++;continue}
 try{await push.sendNotification(sub,JSON.stringify(msg),{TTL:43200});console.log(`PUSH_${n}: sent`)}
 catch(e){bad++;console.log(`PUSH_${n}: `+([404,410].includes(e.statusCode)?'code expired. Ask for a new one.':`failed (${e.statusCode||'bad code'})`))}}
 if(bad===codes.length)process.exit(1)})();
