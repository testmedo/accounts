// ====================================================================
//  طبقة الاتصال مع التحويل التلقائي للقاعدة الاحتياطية (Failover)
//  p = القاعدة الرئيسية ، b = القاعدة الاحتياطية
// ====================================================================
const EP={p:{url:'https://jupcllnvlaxsvfyoyisb.supabase.co',key:'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp1cGNsbG52bGF4c3ZmeW95aXNiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTExNzUxOTcsImV4cCI6MjEwNjc1MTE5N30.wfjngx7XEfXz432ZpRNFiSMvcxNRdhotuvelmltEcLI'},
 b:{url:'https://myizthdmrdmfxikbozhd.supabase.co',key:'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im15aXp0aGRtcmRtZnhpa2JvemhkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUwNjE2NzcsImV4cCI6MjA5MDYzNzY3N30.4PFIKlWWm84c0fOgZgBu5DlcB4q2S2pPrnOD3RYqHS0'}};
const LS={g(k){try{return localStorage.getItem(k)}catch(_){return null}},s(k,v){try{localStorage.setItem(k,v)}catch(_){}},d(k){try{localStorage.removeItem(k)}catch(_){}}};
try{const po=JSON.parse(LS.g('fo_p')||'null');if(po&&po.url&&po.key)EP.p=po}catch(_){}   // رئيسية جديدة بعد إعادة إنشائها (تُقرأ من sys_state)
let FOM=LS.g('fo_mode')=='b'?'b':'p';                 // الوضع الحالي لهذا المتصفح
let SB=EP[FOM].url,KEY=EP[FOM].key;                    // تبقى بنفس الأسماء لبقية الصفحات (backup.html مثلًا)
const curEp=()=>EP[FOM],FH=e=>({apikey:e.key,Authorization:'Bearer '+e.key});
const fsleep=ms=>new Promise(r=>setTimeout(r,ms));
function setMode(m){FOM=m;LS.s('fo_mode',m);SB=EP[m].url;KEY=EP[m].key;foBanner()}
async function tmo(url,o,ms){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms||20000);try{return await fetch(url,{...o,signal:c.signal})}finally{clearTimeout(t)}}
function uuid(){if(crypto.randomUUID)return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)}
const UT=new Set(['users','accounts','suppliers','contracts','contract_months','contract_periods','invoices','payments','treasury_opening','audit_log']);
// معرّفات تُولَّد من المتصفح ليصبح أي تكرار/إعادة محاولة آمنًا (نفس السجل لا يتكرر في القاعدتين)
function withIds(path,body){const t=path.split('?')[0];if(!UT.has(t)||!body)return body;
 const f=o=>{if(o&&typeof o=='object'&&!o.id)o={...o,id:uuid()};if(t=='audit_log'&&o&&!o.created_at)o={...o,created_at:new Date().toISOString()};return o};return Array.isArray(body)?body.map(f):f(body)}
// ---- فحص الرئيسية (3 محاولات) قبل اعتبارها متوقفة ----
async function probe(e){for(let i=0;i<3;i++){try{const r=await tmo(e.url+'/rest/v1/users?select=id&limit=1',{headers:FH(e)},4000);if(r.status<500&&r.status!=402)return true}catch(_){}await fsleep(1200)}return false}
async function rawSend(e,path,method,body,prefer,ms){const r=await tmo(e.url+'/rest/v1/'+path,{method,headers:{...FH(e),'Content-Type':'application/json',Prefer:prefer},body:body!=null?JSON.stringify(body):undefined},ms||(method=='GET'?20000:60000));return{ok:r.ok,status:r.status,text:await r.text()}}
// يرجع: 'retry' (عطل عابر) | 'switched' (تم التحويل للاحتياطية) | false (لا يمكن)
async function failOver(e){if(FOM!='p')return false;if(await probe(e))return 'retry';
 try{const r=await rawSend(EP.b,'rpc/mark_failover','POST',{},'return=minimal',8000);if(!r.ok)return false}catch(_){return false}
 setMode('b');return 'switched'}
// ---- حالة النظام من الاحتياطية (مرجع وحيد لمن يعمل الآن) ----
let FOT=+LS.g('fo_t')||0;
async function foState(force){if(!force&&Date.now()-FOT<20000)return;FOT=Date.now();LS.s('fo_t',FOT);
 try{const r=await rawSend(EP.b,'sys_state?id=eq.1&select=active,primary_url,primary_key','GET',null,'return=representation',4000);if(!r.ok)return;const s=JSON.parse(r.text)[0];if(!s)return;
  if(s.primary_url&&s.primary_key&&(s.primary_url!=EP.p.url||s.primary_key!=EP.p.key)){EP.p={url:s.primary_url,key:s.primary_key};LS.s('fo_p',JSON.stringify(EP.p));if(FOM=='p')setMode('p')}
  if(s.active=='backup'&&FOM=='p')setMode('b');else if(s.active=='primary'&&FOM=='b')setMode('p')}catch(_){}}
// ---- نسخ مرآة للاحتياطية بعد كل كتابة ناجحة على الرئيسية ----
let MQ=[],MBUSY=false,STALE=LS.g('fo_stale')=='1';try{MQ=JSON.parse(LS.g('fo_q')||'[]')}catch(_){}
const mSave=()=>{try{const s=JSON.stringify(MQ);if(s.length<2e6)LS.s('fo_q',s);else{LS.d('fo_q');stale()}}catch(_){}};
function stale(){STALE=true;LS.s('fo_stale','1');foBanner()}
function mirror(path,method,rows){const t=path.split('?')[0];if(t.startsWith('rpc/'))return;if(/[?&]select=/.test(path)){stale();return}
 const j=method=='DELETE'?{t,op:'D',ids:rows.map(r=>r.id).filter(Boolean),n:0}:{t,op:'U',rows,n:0};if(j.op=='D'&&!j.ids.length||j.op=='U'&&!rows.length)return;MQ.push(j);mSave();mPump()}
async function mPump(){if(MBUSY||FOM!='p'||!MQ.length)return;MBUSY=true;
 try{while(MQ.length&&FOM=='p'){const j=MQ[0];let r;
   try{r=j.op=='D'?await rawSend(EP.b,j.t+'?id=in.('+j.ids.join(',')+')','DELETE',null,'return=minimal'):await rawSend(EP.b,j.t+'?on_conflict=id','POST',j.rows,'resolution=merge-duplicates,return=minimal')}catch(_){break}
   if(r.ok||r.status==404){MQ.shift();mSave();continue}
   if(r.status>=500){break}
   if(++j.n<5){MQ.push(MQ.shift());mSave();await fsleep(500);continue}   // مثلًا مفتاح أجنبي لم يصل بعد
   MQ.shift();mSave();stale()}}
 finally{MBUSY=false;foBanner()}}
setInterval(()=>{if(FOM=='p')mPump();foState()},20000);
// ---- الواجهة الرئيسية للاتصال (نفس التوقيع القديم) ----
async function api(path,method='GET',body,prefer='return=representation'){
 await foState();if(method=='POST')body=withIds(path,body);let orig=0;
 for(let a=0;a<3;a++){const e=curEp();let r;
  try{r=await rawSend(e,path,method,body,prefer)}
  catch(err){const f=await failOver(e);if(f){orig++;continue}throw new Error('تعذر الاتصال بالخادم: '+(err.name=='AbortError'?'انتهت المهلة':err.message))}
  if(!r.ok&&(r.status>=500||r.status==402)&&FOM=='p'){const f=await failOver(e);if(f){orig++;continue}}
  if(!r.ok){
   // إعادة محاولة POST بعد انقطاع غامض: إن كان السجل سُجّل فعلًا نقرأه بدل أن نعطي خطأ تكرار
   if(orig&&method=='POST'&&/_pkey/.test(r.text)&&body){const ids=(Array.isArray(body)?body:[body]).map(x=>x.id).filter(Boolean);if(ids.length){const g=await rawSend(curEp(),path.split('?')[0]+'?id=in.('+ids.join(',')+')','GET',null,'return=representation');if(g.ok)return JSON.parse(imgFix(g.text))}}
   const er=new Error(r.text);er.dup=/23505/.test(r.text);throw er}
  let raw=null;if(FOM=='p'&&method!='GET'&&r.text)try{raw=JSON.parse(r.text)}catch(_){}
  if(FOM=='p'&&method!='GET'){if(prefer.includes('return=minimal'))mirror(path,method,method=='POST'?(Array.isArray(body)?body:[body]):[]);else if(raw)mirror(path,method,Array.isArray(raw)?raw:[raw])}
  return r.text?JSON.parse(imgFix(r.text)):[]}
 throw new Error('تعذر إتمام الطلب')}
// روابط الصور تُعاد كتابتها لتشير للقاعدة العاملة حاليًا (الرئيسية أو الاحتياطية)
const imgFix=t=>t.includes('/storage/v1/object/public/photo/')?t.replace(/https:\/\/[a-z0-9]+\.supabase\.co(\/storage\/v1\/object\/public\/photo\/)/g,(m,p)=>curEp().url+p):t;
// جلب كل الصفوف على دفعات (مشترك لكل الصفحات)
async function apiAll(p){let o=[],i=0;p=/order=/.test(p)?p.replace(/order=([^&]+)/,'order=$1,id'):p+(p.includes('?')?'&':'?')+'order=id';for(;;){const r=await api(p+'&limit=1000&offset='+i);o=o.concat(r);if(r.length<1000)return o;i+=1000}}
async function upload(file){
 const n=Date.now()+'_'+file.name.replace(/[^\w.]/g,''),put=async e=>{const r=await tmo(`${e.url}/storage/v1/object/photo/${n}`,{method:'POST',headers:{...FH(e),'Content-Type':file.type},body:file},60000);if(!r.ok)throw new Error(await r.text())};
 let e=curEp();
 try{await put(e)}catch(err){const f=FOM=='p'?await failOver(e):false;if(!f)throw err;e=curEp();await put(e)}
 if(FOM=='p')put(EP.b).catch(stale);   // نسخة الصورة في الاحتياطية (تُستكمل من صفحة المزامنة إن فشلت)
 return `${e.url}/storage/v1/object/public/photo/${n}`}
// ---- شريط الحالة ----
function foBanner(){const f=()=>{let b=document.getElementById('fob');if(!b){b=document.createElement('div');b.id='fob';b.className='noprint';document.body.appendChild(b)}
  const u=(()=>{try{return JSON.parse(sessionStorage.getItem('u')||'null')}catch(_){return null}})(),adm=u&&(u.role=='admin'||u.role=='manager');
  if(FOM=='b'){b.style.cssText='position:fixed;bottom:0;inset-inline:0;z-index:99;background:#b3341f;color:#fff;padding:8px 12px;font-size:.85rem;text-align:center';b.textContent='⚠ النظام يعمل الآن على القاعدة الاحتياطية — ستُنقل كل المعاملات تلقائيًا إلى الرئيسية عند عودتها (لا تُغلق العمل).'}
  else if(adm&&(STALE||MQ.length)){b.style.cssText='position:fixed;bottom:0;inset-inline:0;z-index:99;background:#fff4d6;color:#8a6200;padding:6px 12px;font-size:.8rem;text-align:center';b.textContent='النسخة الاحتياطية تحتاج مزامنة'+(MQ.length?' ('+MQ.length+' عملية معلقة)':'')+' — افتح صفحة «المزامنة».'}
  else b.style.display='none'};
 if(document.body)f();else document.addEventListener('DOMContentLoaded',f)}
foBanner();if(FOM=='p')mPump();
async function sha(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
const $=s=>document.querySelector(s);
const me=()=>JSON.parse(sessionStorage.getItem('u')||'null');
const money=n=>Number(n||0).toLocaleString('ar-EG',{maximumFractionDigits:2})+' ج.م';
const fdate=d=>new Date(d).toLocaleDateString('ar-EG');
// رابط آمن لفتح صورة الفاتورة الورقية في تبويب جديد (يعيد نصًا فارغًا إن لم تُرفع صورة)
const imgL=(u,t)=>u?`<a href="${String(u).replace(/&/g,'&amp;').replace(/"/g,'&quot;')}" target="_blank" rel="noopener">${t||'📎 عرض صورة الفاتورة'}</a>`:'';
// ===== الصلاحيات التفصيلية (تُخزَّن في users.perms) =====
const PERM_PAGES=[['accountant.html','المحاسبة'],['treasury.html','الخزينة'],['students.html','إيرادات الطلاب'],['report.html','التقارير وكشف الحساب'],['approvals.html','الاعتمادات'],['chairman.html','متابعة المورد'],['audit.html','سجل التدقيق'],['admin.html','الرفع'],['accounts.html','دليل الحسابات'],['manage.html','التعديل والحذف'],['users.html','إدارة المستخدمين'],['stamp.html','ختم الجامعة'],['backup.html','النسخ الاحتياطي'],['sync.html','المزامنة والتحويل'],['overview.html','اللوحة التنفيذية']];
const PERM_TILES={
'accountant.html':[["go('sup')",'مورد جديد'],["go('con')",'عقد رئيسي جديد'],["go('mon')",'العقود الشهرية'],["go('inv')",'فاتورة فرعية'],["go('open')",'دفع المتبقي'],["go('edit')",'تعديل فاتورة'],["go('mine')",'فواتيري'],["go('mrep')",'المتبقي من العقود الشهرية'],["go('bsum')",'ملخص أرصدة الخزينة'],["go('imp')",'رفع Excel'],["go('list')",'الموردون والعقود'],["location.href='report.html'",'كشف الحساب والتقارير']],
'treasury.html':[['tab(1)','المستحقات'],['tab(2)','قيد جديد'],['tab(3)','آخر العمليات'],['tab(4)','تقرير الخزينة'],['tab(5)','رصيد الخزينة'],['tab(6)','ملخص أرصدة الخزينة']],
'approvals.html':[['tab(3)','فواتير الخزينة بانتظار الاعتماد'],['tab(1)','تحويلات بانتظار الاعتماد'],['tab(4)','قرارات الفواتير السابقة'],['tab(2)','قرارات التحويلات السابقة']],
'chairman.html':[['pendInv()','فواتير الخزينة بانتظار الاعتماد'],['pend()','تحويلات بانتظار الاعتماد'],['repOpen()','تقرير سريع'],["cashOpen('treasury')",'إيراد الخزينة الطبيعي'],["cashOpen('accounts')",'التحويلات'],['acctOpen()','كشف الحسابات']]};
const permsOfMe=()=>((me()||{}).perms)||{};
const tileOk=on=>{const u=me();if(!u||u.role=='admin')return true;const L=(permsOfMe().tiles||{})[location.pathname.split('/').pop()];return !Array.isArray(L)||L.includes(on)};
// هل يحق للمستخدم الحالي اعتماد بند حسابه a؟
const canApv=a=>{const u=me();if(!u||u.role=='admin')return true;const P=permsOfMe(),m=P.apv||'role';if(m=='role')return true;if(m=='none')return false;return a!=null&&(P.apvAcc||[]).map(String).includes(String(a))};
async function apvChk(t,id){const u=me(),m=permsOfMe().apv||'role';if(!u||u.role=='admin'||m=='role')return true;
 if(m=='none'){msg('لا تملك صلاحية الاعتماد',1);return false}
 try{const r=(await api(t=='payments'?'payments?id=eq.'+id+'&select=invoices(account_id)':'invoices?id=eq.'+id+'&select=account_id'))[0];if(r&&canApv(t=='payments'?(r.invoices||{}).account_id:r.account_id))return true}catch(e){}
 msg('لا تملك صلاحية اعتماد هذا البند (حسابه خارج الحسابات المسموح لك بها)',1);return false}
const home={treasury:'treasury.html',accountant:'accountant.html',manager:'approvals.html',chairman:'chairman.html',admin:'admin.html'};
const links={treasury:[['treasury.html','الخزينة'],['students.html','إيرادات الطلاب'],['stamp.html','ختم الجامعة'],['report.html','التقارير']],accountant:[['accountant.html','المحاسبة'],['report.html','كشف الحساب']],manager:[['approvals.html','الاعتمادات'],['treasury.html','الخزينة'],['students.html','إيرادات الطلاب'],['stamp.html','ختم الجامعة'],['audit.html','سجل التدقيق'],['accountant.html','المحاسبة'],['report.html','كشف الحساب'],['chairman.html','متابعة المورد'],['overview.html','اللوحة التنفيذية']],chairman:[['chairman.html','متابعة المورد'],['overview.html','اللوحة التنفيذية']],admin:[['admin.html','الرفع'],['accounts.html','الحسابات'],['treasury.html','الخزينة'],['students.html','إيرادات الطلاب'],['stamp.html','ختم الجامعة'],['audit.html','سجل التدقيق'],['users.html','الحسابات'],['manage.html','التعديل والحذف'],['report.html','التقارير'],['accountant.html','المحاسبة'],['approvals.html','الاعتمادات'],['chairman.html','متابعة المورد'],['backup.html','النسخ الاحتياطي'],['overview.html','اللوحة التنفيذية']]};
const IC={user:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6',folder:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',receipt:'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',wallet:'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l3-3h12M16 14h2',list:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',cal:'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',coin:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v12M9 9h4.5a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3H15',shield:'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zM9 12l2 2 4-4',up:'M12 3v12M7 8l5-5 5 5M5 21h14',edit:'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',chart:'M3 3v18h18M7 15l4-4 3 3 5-6'};
const card=(ic,t,s,on)=>!tileOk(on)?'':`<button class="ct" onclick="${on}"><span class="ci"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${IC[ic]}"/></svg></span><span class="cx"><b>${t}</b><small>${s}</small></span><span class="cv">‹</span></button>`;
function guard(roles){const u=me(),P=(u&&u.perms)||{},pg=(u&&u.role!='admin'&&Array.isArray(P.pages)&&P.pages.length)?P.pages:null,cur=location.pathname.split('/').pop();
 if(!u||(pg?!pg.includes(cur):!roles.includes(u.role))){location.href=(u&&pg)?pg[0]:'index.html';return null}
 const L=pg?pg.map(p=>[p,(PERM_PAGES.find(x=>x[0]==p)||[0,p])[1]]):links[u.role];
 document.body.insertAdjacentHTML('afterbegin',`<header><img src="assets/logo.png" alt="شعار الجامعة"><h1>${u.full_name}</h1><button onclick="sessionStorage.clear();location.href='index.html'">خروج</button></header>`+(L.length>1?`<nav>${L.map(l=>`<a href="${l[0]}" class="${l[0]==cur?'on':''}">${l[1]}</a>`).join('')}</nav>`:''));
 document.body.insertAdjacentHTML('beforeend','<footer><img src="assets/logo.png" alt=""><span>نظام متابعة مدفوعات الموردين والمقاولين</span></footer>');
 // تحديث الصلاحيات من قاعدة البيانات (تسري تغييرات الأدمن دون إعادة تسجيل الدخول)
 api('users?id=eq.'+u.id+'&select=role,active,perms').then(r=>{const f=r[0];if(!f)return;if(f.active===false){sessionStorage.clear();location.href='index.html';return}
  if(f.role!=u.role||JSON.stringify(f.perms||null)!=JSON.stringify(u.perms||null)){u.role=f.role;u.perms=f.perms||null;sessionStorage.setItem('u',JSON.stringify(u));location.reload()}}).catch(()=>{});
 return u}
const paidOf=i=>(i.payments||[]).filter(p=>p.status=='approved').reduce((s,p)=>s+Number(p.amount),0);
const msg=(t,e)=>{const m=$('#msg');m.className='msg'+(e?' e':'');m.textContent=t;m.scrollIntoView({block:'center'})};

const nz=s=>String(s==null?'':s).trim().replace(/\s+/g,' ').toLowerCase();
const errT=e=>{if(e.dup)return'هذا السجل مكرر ولا يمكن إضافته أو حفظه';try{const j=JSON.parse(e.message);if(j&&j.code=='P0001')return j.message}catch(_){}return'خطأ: '+e.message};

const pendOf=i=>(i.payments||[]).filter(p=>p.status=='pending').reduce((s,p)=>s+Number(p.amount),0);

function months(list,dk,row,tot,ft){const g={};list.forEach(x=>{const d=new Date(dk(x)),k=d.getUTCFullYear()+'-'+d.getUTCMonth();(g[k]=g[k]||{y:d.getUTCFullYear(),m:d.getUTCMonth(),a:[]}).a.push(x)});
return Object.values(g).sort((a,b)=>b.y*12+b.m-a.y*12-a.m).map(m=>{const f=new Date(m.y,m.m,1),l=new Date(m.y,m.m+1,0);
return `<div class="mh"><b>${f.toLocaleDateString('ar-EG',{month:'long',year:'numeric'})}</b><span>بداية الشهر: ${fdate(f)}</span></div><div class="mb">${m.a.map(row).join('')}</div><div class="mf">نهاية الشهر: ${fdate(l)} • ${ft?ft(m.a):`إجمالي الشهر: <b>${money(m.a.reduce((s,x)=>s+tot(x),0))}</b>`}</div>`}).join('')}

// ===== التاريخ والشهور =====
const ts=d=>d+' 09:00:00+00';
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const mlabel=m=>new Date(String(m).slice(0,7)+'-01T00:00:00Z').toLocaleDateString('ar-EG',{month:'long',year:'numeric',timeZone:'UTC'});
const fdu=s=>new Date(String(s).slice(0,10)+'T00:00:00Z').toLocaleDateString('ar-EG',{timeZone:'UTC'});
const rnd=x=>Math.round(x*100)/100;
function monthsBetween(a,b){const o=[];let y=+a.slice(0,4),m=+a.slice(5,7);const ey=+b.slice(0,4),em=+b.slice(5,7);while(y<ey||(y==ey&&m<=em)){o.push(y+'-'+String(m).padStart(2,'0')+'-01');m++;if(m>12){m=1;y++}}return o}
async function ensureMonth(cid,dateStr,uid){const m=String(dateStr).slice(0,7)+'-01',q=`contract_months?contract_id=eq.${cid}&month=eq.${m}&select=id`;
 let r=await api(q);if(r.length)return r[0].id;
 try{r=await api('contract_months','POST',{contract_id:cid,month:m,created_by:uid||null});return r[0].id}catch(e){r=await api(q);if(r.length)return r[0].id;throw e}}
// ===== سجل التدقيق (يُسجَّل باسم المستخدم الحالي) =====
async function audit(action,entity,eid,cid,oldv,newv,note){const u=me();
 try{await api('audit_log','POST',{user_id:u.id,user_name:u.full_name,action,entity:entity||null,entity_id:eid||null,contract_id:cid||null,old_value:oldv||null,new_value:newv||null,note:note||null},'return=minimal')}
 catch(e){throw new Error('تمت العملية لكن تعذر تسجيلها في سجل التدقيق: '+e.message)}}
// ===== غرامة التأخير: نسبة شهرية على المتبقي من آخر موعد/تحصيل حتى يوم السداد، (أيام ÷ 30) =====
const D0=s=>{const d=new Date(String(s).length>10?s:s+'T00:00:00Z');return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())};
function _lateInfo(inv,monthStr,contract,payDate){
 const gd=+(contract&&contract.grace_day||10),rate=contract&&contract.late_rate!=null?+contract.late_rate:20,y=+monthStr.slice(0,4),mo=+monthStr.slice(5,7),deadline=Date.UTC(y,mo-1,gd);
 const ps=(inv.payments||[]).filter(p=>p.status=='approved').sort((a,b)=>new Date(a.created_at)-new Date(b.created_at)),bal=rnd(inv.amount-ps.reduce((s,p)=>s+ +p.amount,0));
 const last=ps.length?D0(ps[ps.length-1].created_at):0,S=Math.max(deadline,last),P=D0(payDate),days=Math.max(0,Math.round((P-S)/864e5)),fee=bal>0?rnd(bal*rate/100*days/30):0;
 const iso=t=>new Date(t).toISOString().slice(0,10);
 return{bal,rate,days,fee,deadline:iso(deadline),from:iso(S),to:iso(P),note:days>0?`غرامة تأخير ${rate}% شهريًا على المتبقي ${bal} من ${iso(S)} إلى ${iso(P)} (${days} يوم): ${fee}`:''}}

const kindOf=i=>i.type=='income'?(i.cr&&i.cr.role=='treasury'?'deposit':'collect'):'pay';
const KN={collect:'تحصيل',deposit:'إيداع',pay:'دفع / صرف'};

// غرامة التأخير تُطبَّق فقط على العقد السنوي (بفترة زمنية وعقود شهرية) الذي فُعِّلت له الغرامة (contracts.late_fee)، وليس على أي إيداع
function lateInfo(inv,monthStr,contract,payDate){const r=_lateInfo(inv,monthStr,contract,payDate);if(contract&&contract.late_fee&&!(inv&&inv.fee_incl))return r;return{...r,days:0,fee:0,note:'',off:true}}

// ===== إيصال دفع / إيداع قابل للطباعة من المتصفح (يظهر فور إنشاء الفاتورة أو من آخر العمليات) =====
function closeReceipt(){const e=document.getElementById('rcov');if(e)e.remove();document.body.classList.remove('rcp');const s=document.getElementById('rcpg');if(s)s.remove()}
// ===== تفقيط: المبلغ كتابةً بالجنيه المصري =====
function tafqeet(v){v=Math.round(Number(v)*100)/100;if(!isFinite(v)||v<0)return'';const g=Math.floor(v),p=Math.round((v-g)*100);
 const on=['','واحد','اثنان','ثلاثة','أربعة','خمسة','ستة','سبعة','ثمانية','تسعة','عشرة','أحد عشر','اثنا عشر','ثلاثة عشر','أربعة عشر','خمسة عشر','ستة عشر','سبعة عشر','ثمانية عشر','تسعة عشر'],tn=['','','عشرون','ثلاثون','أربعون','خمسون','ستون','سبعون','ثمانون','تسعون'],hn=['','مائة','مائتان','ثلاثمائة','أربعمائة','خمسمائة','ستمائة','سبعمائة','ثمانمائة','تسعمائة'];
 const b3=n=>{const h=Math.floor(n/100),r=n%100,o=[];if(h)o.push(hn[h]);if(r)o.push(r<20?on[r]:(r%10?on[r%10]+' و':'')+tn[Math.floor(r/10)]);return o.join(' و')};
 const grp=(c,one,two,few,many)=>c==1?one:c==2?two:c<=10?b3(c)+' '+few:c==200?'مائتا '+many:b3(c)+' '+many+(c<100?'ًا':'');
 const parts=[];let n=g;const bl=Math.floor(n/1e9);n%=1e9;const ml=Math.floor(n/1e6);n%=1e6;const th=Math.floor(n/1e3);n%=1e3;
 if(bl)parts.push(grp(bl,'مليار','ملياران','مليارات','مليار'));if(ml)parts.push(grp(ml,'مليون','مليونان','ملايين','مليون'));if(th)parts.push(grp(th,'ألف','ألفان','آلاف','ألف'));if(n)parts.push(b3(n));
 const num=parts.join(' و'),r2=n%100,pg=g==0?'':g==1?'جنيه مصري واحد':g==2?'جنيهان مصريان':n==0?num+' جنيه مصري':r2==0?num.replace(/مائتان$/,'مائتا')+' جنيه مصري':r2>=3&&r2<=10?num+' جنيهات مصرية':num+' جنيهًا مصريًا',pp=p==0?'':p==1?'قرش واحد':p==2?'قرشان':p<=10?b3(p)+' قروش':b3(p)+' قرشًا';
 return 'فقط '+(g==0&&p==0?'صفر جنيه مصري':[pg,pp].filter(Boolean).join(' و'))+' لا غير'}
function showReceipt(d){closeReceipt();const L=s=>String(s==null?'':s).replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/٬/g,',').replace(/٫/g,'.'),E=s=>L(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),isP=d.kind=='pay',u=me();
 const rows=[['المورد',d.supplier],['العقد الرئيسي',d.contract],['الحساب',d.account],['الشهر التعاقدي',d.month],['نوع الفاتورة',d.typeLabel],['توجيه الفاتورة إلى',d.destLabel],['كود الفاتورة',d.code],['تاريخ الفاتورة',d.date],['المبلغ',d.amount]].concat(d.rows||[],[['صورة الفاتورة الورقية',d.image?'مرفقة':'غير مرفقة'],['البيان',d.desc||'—']]).filter(r=>r[1]!=null&&r[1]!==''),
  wide=r=>r[0]=='البيان'||String(r[1]).length>38,S=rows.filter(r=>!wide(r)),Wd=rows.filter(wide);let tb='';
 const ac=r=>/^(المبلغ|الإجمالي)/.test(r[0])?' class="rc-amt"':'',cv=r=>r[0]=='صورة الفاتورة الورقية'&&d.image?imgL(d.image,'مرفقة — اضغط لعرض الصورة'):E(r[1]);
 for(let k=0;k<S.length;k+=2){const a=S[k],b=S[k+1];tb+=`<tr><th>${E(a[0])}</th><td${ac(a)}>${cv(a)}</td>${b?`<th>${E(b[0])}</th><td${ac(b)}>${cv(b)}</td>`:'<td colspan="2"></td>'}</tr>`}
 Wd.forEach(r=>{tb+=`<tr><th>${E(r[0])}</th><td colspan="3"${ac(r)}>${cv(r)}</td></tr>`});
 const ks=['الإجمالي المستلم','المبلغ المحصَّل الآن','المبلغ المصروف الآن','المبلغ المحصَّل','المبلغ المصروف','المبلغ المراد دفعه الآن'],pk=ks.map(k=>(d.rows||[]).find(r=>r[0]==k)).find(Boolean)||['المبلغ',d.amount],pv=parseFloat(L(pk[1]).replace(/[^\d.]/g,'')),words=isFinite(pv)?tafqeet(pv):'';
 const o=document.createElement('div');o.id='rcov';o.className='rc-ov';
 o.innerHTML=`<div class="rc-bar"><b>${E(d.banner||'')}</b><div><button class="b s" onclick="window.print()">طباعة الإيصال</button> <button class="b s g" onclick="closeReceipt()">إغلاق</button></div></div>
<div class="rc-sheet">${d.done?`<div class="rc-wm">${isP?'تم الصرف':'تم الإيداع'}</div>`:''}<div class="rc-h"><img src="assets/logo.png" alt=""><div><small>نظام متابعة مدفوعات الموردين والمقاولين</small><div class="rc-t">${isP?'إيصال دفع':'إيصال إيداع'}</div></div><div class="rc-n">رقم: ${E(d.code)}</div></div>
<table class="rc-tb">${tb}</table>${words?`<div class="rc-w"><b>المبلغ كتابةً:</b> ${E(words)}${pk[0]!='المبلغ'?` <small>(${E(pk[0])})</small>`:''}</div>`:''}
<div class="rc-sig"><div><div class="ln"></div><b>${d.src=='treasury'?'توقيع محاسب الخزينة':'توقيع مدير الحسابات'}</b></div><div><div class="ln"></div><b>توقيع المستلم</b></div></div>
<div class="rc-f">أُعدّ بواسطة: ${E(u?u.full_name:'')} • تاريخ الطباعة: ${new Date().toLocaleDateString('en-GB')}</div></div>`;
 document.body.appendChild(o);document.body.classList.add('rcp');const s=document.createElement('style');s.id='rcpg';s.textContent='@page{size:A4 portrait;margin:8mm}';document.head.appendChild(s);o.scrollTop=0}

// ===== كود الفاتورة التلقائي: E001 للدفع/الصرف، D001 للإيراد/الإيداع (قابل للتعديل) =====
async function nextInvCode(p){const L=await apiAll('invoices?select=code&code=ilike.'+p+'*'),re=new RegExp('^'+p+'(\\d+)$','i');let m=0;L.forEach(x=>{const r=re.exec(String(x.code||'').trim());if(r)m=Math.max(m,+r[1])});return p+String(m+1).padStart(3,'0')}
async function fillCode(el,p,force){if(!el||(!force&&el.value&&el.dataset.auto!='1'))return;try{el.value=await nextInvCode(p);el.dataset.auto='1'}catch(e){}}

// ===== تحويل جدول/تقرير (عنصر HTML) إلى PDF حقيقي بكل الصفوف (يتطلب html2canvas و jsPDF) =====
async function sheetToPdf(sel,n,name){try{msg('جارٍ إنشاء ملف PDF… قد يستغرق بعض الوقت للتقارير الكبيرة');await document.fonts.ready;
 const el=$(sel),id=el.id,land=n>6,W=land?1500:1000,fs=n>11?11:n>8?12:14,{jsPDF}=window.jspdf;
 const css=e=>{e.style.width=W+'px';e.style.overflow='visible';e.style.border='0';e.style.padding='16px';e.style.background='#fff';e.querySelectorAll('table').forEach(t=>{t.style.fontSize=fs+'px';t.style.width='100%'})};
 const m=el.cloneNode(true);m.removeAttribute('id');m.querySelectorAll('.noprint').forEach(e=>e.remove());m.style.position='absolute';m.style.left='-99999px';m.style.top='0';document.body.appendChild(m);css(m);
 const top=m.getBoundingClientRect().top,H=Math.ceil(m.scrollHeight),cuts=[...m.querySelectorAll('tr')].map(t=>t.getBoundingClientRect().bottom-top).filter(v=>v>0);document.body.removeChild(m);
 const pdf=new jsPDF({orientation:land?'l':'p',unit:'pt',format:'a4'}),pw=pdf.internal.pageSize.getWidth(),ph=pdf.internal.pageSize.getHeight(),k=(pw-40)/W,pagePx=(ph-55)/k,rg=[];
 let y=0;while(y<H-1){const lim=y+pagePx;let end=H;if(lim<H){const c=cuts.filter(v=>v>y+40&&v<=lim);end=c.length?Math.max(...c):lim}rg.push([y,end]);y=end}
 for(let i=0;i<rg.length;i++){const [s,e2]=rg[i];msg(`جارٍ إنشاء ملف PDF… صفحة ${i+1} من ${rg.length}`);const sc=Math.min(2,Math.sqrt(12e6/(W*(e2-s))));
  const cv=await html2canvas(el,{scale:sc,backgroundColor:'#fff',windowWidth:W+60,windowHeight:H+300,y:s,height:e2-s,width:W,scrollX:0,scrollY:0,onclone:d=>{const x=d.getElementById(id);x.querySelectorAll('.noprint').forEach(e=>e.remove());css(x);x.style.position='absolute';x.style.left='0';x.style.top='0'}});
  if(i)pdf.addPage();pdf.addImage(cv.toDataURL('image/png'),'PNG',20,20,W*k,(e2-s)*k);cv.width=cv.height=0}
 for(let p=1;p<=rg.length;p++){pdf.setPage(p);pdf.setFontSize(9);pdf.text(p+' / '+rg.length,pw/2,ph-12,{align:'center'})}
 pdf.save(name);msg('تم تحميل ملف PDF ('+rg.length+' صفحة)')}catch(e){msg('تعذر إنشاء PDF: '+e.message+' — جرّب زر "طباعة" أو تحميل Excel',1)}}

// ===== تقرير حركة الخزينة / التحويلات (مشترك: رئيس المجلس + محاسب الخزينة) — يعرض المبالغ المنفَّذة فقط =====
const CRF=[['d','التاريخ'],['time','وقت التحصيل'],['k','النوع'],['name','الاسم'],['code','الكود'],['college','الكلية'],['level','المستوى'],['inv','كود الفاتورة / السريال'],['desc','البيان / نوع الإذن'],['contract','العقد'],['account','الحساب'],['who','المحصِّل / المنفِّذ'],['amount','المبلغ'],['fee','رسوم التأخير'],['total','الإجمالي'],['note','ملاحظة'],['img','صورة الفاتورة']],CRD=['d','k','name','code','inv','desc','who','amount','fee','total'];
async function cashFetch(dest,a,b){
 let q='payments?status=eq.approved&select=amount,fee,note,created_at,invoices!inner(type,code,description,dest,account_id,image_url,suppliers(name,code,field,kind,level),contracts(title)),pc:users!payments_created_by_fkey(full_name)&invoices.dest=eq.'+dest+'&order=created_at.desc';
 if(a)q+='&created_at=gte.'+a+'T00:00:00Z';if(b)q+='&created_at=lte.'+b+'T23:59:59Z';
 try{await accLoad()}catch(e){}
 return(await apiAll(q)).map(x=>{const v=x.invoices,s=v.suppliers||{},inc=v.type=='income',stu=s.kind=='student';let who='',time='',rest=[],mm;
  String(x.note||'').split(' • ').map(z=>z.trim()).filter(Boolean).forEach((z,i)=>{if(i==0&&(mm=z.match(/^المحص\S{1,3}ل\s*:\s*(.*)$/)))who=mm[1];else if(!time&&/^\d{1,2}:\d{2}$/.test(z))time=z;else rest.push(z)});
  return{d:x.created_at.slice(0,10),inc,k:inc?'إيراد':'مصروف',name:s.name||'',code:s.code||'',college:stu?(s.field||''):'',level:stu?(s.level||''):'',inv:v.code||'',desc:v.description||'',contract:v.contracts?.title||'',img:v.image_url||'',account:accPath(v.account_id),who:who||(x.pc?.full_name||''),time,amount:+x.amount,fee:+x.fee||0,total:rnd(+x.amount+(+x.fee||0)),note:rest.join(' • ')}})}
function cashWidget(box,cfg){
 const id=cfg.id,Sx={p:'day',rows:[],f:new Set(cfg.fields||CRD),a:'',b:'',tk:0,v:'both'},E=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),q=s=>box.querySelector('[data-r='+s+']');
 box.innerHTML=`<div class="card frm noprint"><h2>${cfg.title}</h2><small>${cfg.hint||''}</small>
<div class="tabs" data-r="p" style="flex-wrap:wrap;margin-top:10px"><button data-v="day" class="on">اليوم</button><button data-v="pday">يوم محدد</button><button data-v="month">شهر كامل</button><button data-v="range">فترة</button></div>
${cfg.split?'<div class="tabs" data-r="v" style="margin-top:8px"><button data-v="inc">الإيرادات فقط</button><button data-v="out">المدفوعات فقط</button><button data-v="both" class="on">الاثنان معًا</button></div>':''}
<div data-r="wd" class="hide"><label>اختر اليوم</label><input data-r="d1" type="date" value="${today()}"></div>
<div data-r="wm" class="hide"><label>اختر الشهر</label><input data-r="m1" type="month" value="${today().slice(0,7)}"></div>
<div data-r="wr" class="grid hide"><div><label>من</label><input data-r="r1" type="date" value="${today()}"></div><div><label>إلى</label><input data-r="r2" type="date" value="${today()}"></div></div>
${cfg.choose?`<details style="margin-top:10px"><summary>اختيار الحقول المراد إظهارها في التقرير</summary><div class="chk" data-r="f" style="margin-top:8px">${CRF.map(([k,l])=>`<label><input type="checkbox" data-k="${k}" ${Sx.f.has(k)?'checked':''}>${l}</label>`).join('')}</div></details>`:''}
<div class="grid"><button class="b" data-r="xl">تحميل Excel</button><button class="b g" data-r="pdf">تحميل PDF</button></div>${cfg.print?'<button class="b s" data-r="pr" style="margin-top:8px;background:#4a5f66">طباعة</button>':''}</div>
<div class="sheet" data-r="sh" id="${id}sh"></div>`;
 const sh=q('sh'),rng=()=>{const t=today();if(Sx.p=='day')return[t,t];if(Sx.p=='pday'){const v=q('d1').value;return[v,v]}if(Sx.p=='month'){const v=q('m1').value;return v?[v+'-01',v+'-'+String(new Date(+v.slice(0,4),+v.slice(5,7),0).getDate()).padStart(2,'0')]:['','']}return[q('r1').value,q('r2').value]};
 const sm=(l,k)=>rnd(l.reduce((s,r)=>s+r[k],0)),fl=()=>CRF.filter(([k])=>Sx.f.has(k)),
  vis=()=>cfg.split?(Sx.v=='inc'?Sx.rows.filter(r=>r.inc):Sx.v=='out'?Sx.rows.filter(r=>!r.inc):[...Sx.rows.filter(r=>r.inc),...Sx.rows.filter(r=>!r.inc)]):Sx.rows;
 const fv=(r,k)=>k=='d'?fdu(r.d):k=='amount'||k=='total'?money(r[k]):k=='fee'?(r.fee?money(r.fee):''):k=='img'?(r.img?imgL(r.img,'📎 عرض'):'—'):E(r[k]);
 const splitHtml=(F,inc,out)=>{const T=(L,e)=>`<table><thead><tr>${F.map(([,l])=>`<th>${l}</th>`).join('')}</tr></thead><tbody>${L.map(r=>`<tr>${F.map(([k])=>`<td>${fv(r,k)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${F.length}">${e}</td></tr>`}</tbody></table>`,
  sec=(t,L,e,c)=>`<div class="mh" style="background:${c}"><b>${t}</b><span>${L.length} حركة</span></div>${T(L,e)}<div class="mf">إجمالي ${t}: <b>${money(sm(L,'total'))}</b></div>`;
  return(Sx.v!='out'?sec('الإيرادات',inc,'لا توجد إيرادات في هذه الفترة','#237a4b'):'')+(Sx.v!='inc'?sec('المدفوعات',out,'لا توجد مدفوعات في هذه الفترة','#b3341f'):'')};
 function paint(){const F=fl(),R=Sx.rows,inc=R.filter(r=>r.inc),out=R.filter(r=>!r.inc);
  sh.innerHTML=`<div class="sh"><img src="assets/logo.png" alt=""><div><b>${cfg.title}</b><br><small>${Sx.a==Sx.b?fdu(Sx.a):fdu(Sx.a)+' ← '+fdu(Sx.b)} • أعدّه: ${E(me().full_name)}</small></div></div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:10px 0"><div class="stat"><small>عدد الحركات</small><b>${cfg.split?(Sx.v=='inc'?inc.length:Sx.v=='out'?out.length:R.length):R.length}</b></div><div class="stat"><small>إجمالي الإيراد (${inc.length})</small><b style="color:#237a4b">${money(sm(inc,'total'))}</b></div><div class="stat"><small>إجمالي المصروف (${out.length})</small><b style="color:#b3341f">${money(sm(out,'total'))}</b></div>${Sx.bl&&Sx.bl.open!=null?`<div class="stat"><small>رصيد أول ${Sx.a==Sx.b?'اليوم':'الفترة'}</small><b>${money(Sx.bl.open)}</b></div><div class="stat" style="border-color:var(--gold)"><small>رصيد آخر ${Sx.a==Sx.b?'اليوم':'الفترة'}${Sx.b==today()?' (حتى الآن)':''}</small><b>${money(Sx.bl.close)}</b></div>`:(Sx.bl&&Sx.bl.none?'<div class="stat"><small>رصيد الخزينة</small><b style="font-size:.9rem">لا يوجد رصيد أول مدة قبل هذا التاريخ</b></div>':'')}</div>`+
  (F.length?(cfg.split?splitHtml(F,inc,out):`<table><thead><tr>${F.map(([,l])=>`<th>${l}</th>`).join('')}</tr></thead><tbody>${R.map(r=>`<tr>${F.map(([k])=>`<td>${fv(r,k)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${F.length}">لا توجد حركات في هذه الفترة</td></tr>`}</tbody></table>`):'<div class="msg noprint">اختر حقلًا واحدًا على الأقل</div>')}
 async function run(){const [a,b]=rng(),tk=++Sx.tk;Sx.rows=[];if(!a||!b){sh.innerHTML='<div class="msg noprint">حدّد التاريخ</div>';return}sh.innerHTML='<div class="msg">جارٍ التحميل…</div>';
  try{const R=await cashFetch(cfg.dest,a,b);let bl=null;if(cfg.bal){try{const ops=await api(OPQ),[x,y]=await Promise.all([trBal(a,ops),trBal(b,ops)]);bl=(x&&y)?{open:x.open,close:y.close}:{none:true}}catch(e){bl=null}}if(tk!=Sx.tk)return;Sx.rows=R;Sx.bl=bl;Sx.a=a;Sx.b=b;paint()}catch(e){if(tk==Sx.tk)sh.innerHTML='<div class="msg e">'+E(errT(e))+'</div>'}}
 q('p').querySelectorAll('button').forEach(bt=>bt.onclick=()=>{Sx.p=bt.dataset.v;q('p').querySelectorAll('button').forEach(x=>x.classList.toggle('on',x==bt));q('wd').classList.toggle('hide',Sx.p!='pday');q('wm').classList.toggle('hide',Sx.p!='month');q('wr').classList.toggle('hide',Sx.p!='range');run()});
 if(cfg.split)q('v').querySelectorAll('button').forEach(bt=>bt.onclick=()=>{Sx.v=bt.dataset.v;q('v').querySelectorAll('button').forEach(x=>x.classList.toggle('on',x==bt));paint()});
 ['d1','m1','r1','r2'].forEach(k=>q(k).oninput=run);
 if(cfg.choose)q('f').querySelectorAll('input').forEach(c=>c.onchange=()=>{c.checked?Sx.f.add(c.dataset.k):Sx.f.delete(c.dataset.k);paint()});
 const nm=()=>(cfg.file||'report')+'_'+Sx.a+(Sx.b!=Sx.a?'_'+Sx.b:'');
 q('xl').onclick=()=>{const F=fl(),R=vis();if(!R.length)return msg('لا توجد بيانات لتحميلها',1);if(!F.length)return msg('اختر حقلًا واحدًا على الأقل',1);
  const rows=R.map(r=>{const o={};F.forEach(([k,l])=>o[l]=r[k]);return o}),tk=F.find(([k])=>k=='total')||F.find(([k])=>k=='amount')||F[F.length-1],c0=F[0][1];
  rows.push({});rows.push({[c0]:'إجمالي الإيراد',[tk[1]]:sm(R.filter(r=>r.inc),'total')});rows.push({[c0]:'إجمالي المصروف',[tk[1]]:sm(R.filter(r=>!r.inc),'total')});if(Sx.bl&&Sx.bl.open!=null){rows.push({[c0]:'رصيد أول الفترة',[tk[1]]:Sx.bl.open});rows.push({[c0]:'رصيد آخر الفترة',[tk[1]]:Sx.bl.close})}
  const ws=XLSX.utils.json_to_sheet(rows),wb=XLSX.utils.book_new();ws['!cols']=F.map(([k])=>({wch:k=='name'||k=='desc'||k=='contract'?30:k=='inv'||k=='college'?22:14}));wb.Workbook={Views:[{RTL:true}]};XLSX.utils.book_append_sheet(wb,ws,'التقرير');XLSX.writeFile(wb,nm()+'.xlsx');msg('تم تحميل ملف Excel ('+R.length+' حركة)')};
 q('pdf').onclick=()=>{if(!Sx.rows.length)return msg('لا توجد بيانات لتحميلها',1);if(!fl().length)return msg('اختر حقلًا واحدًا على الأقل',1);sheetToPdf('#'+id+'sh',fl().length,nm()+'.pdf')};
 if(cfg.print)q('pr').onclick=()=>{if(!Sx.rows.length)return msg('لا توجد بيانات للطباعة',1);let s=document.getElementById('pgc');if(!s){s=document.createElement('style');s.id='pgc';document.head.appendChild(s)}s.textContent='@page{size:A4 landscape;margin:8mm}@media print{.sheet table{font-size:9px}}';window.print()};
 run()}

// ===== رصيد الخزينة (مشترك): رصيد أول المدة + إيراد الخزينة − مصروفها المنفَّذ، دون التحويلات =====
const OPQ='treasury_opening?select=*,cr:users!treasury_opening_created_by_fkey(full_name)&order=open_date.desc,created_at.desc';
const addDays=(s,n)=>{const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
async function sumQ(a,b){let q='payments?status=eq.approved&select=amount,fee,invoices!inner(type,dest)&invoices.dest=eq.treasury&order=created_at';if(a)q+='&created_at=gte.'+a+'T00:00:00Z';if(b)q+='&created_at=lte.'+b+'T23:59:59Z';
 let inc=0,exp=0;(await apiAll(q)).forEach(p=>{if(p.invoices.type=='income')inc+=+p.amount+(+p.fee||0);else exp+=+p.amount});return{inc:rnd(inc),exp:rnd(exp)}}
const TRC={};
// رصيد أول اليوم d ورصيد آخره (بعد حركات اليوم حتى الآن). يعيد null إن لم يوجد رصيد أول مدة قبل التاريخ
async function trBal(d,ops){ops=ops||await api(OPQ);const o=ops.find(x=>x.open_date<=d);if(!o)return null;const y=addDays(d,-1),k=o.id+'|'+d;let s=TRC[k];
 if(!s||Date.now()-s.at>120000){s={at:Date.now(),...(o.open_date<=y?await sumQ(o.open_date,y):{inc:0,exp:0})};TRC[k]=s}
 const day=await sumQ(d,d),open=rnd(+o.amount+s.inc-s.exp);return{o,open,inc:day.inc,exp:day.exp,close:rnd(open+day.inc-day.exp)}}

// ===== ملخص أرصدة الخزينة: يوميًا (رصيد أول اليوم • مدين=الإيداع • دائن=المدفوع • رصيد نهاية اليوم) — عمليات الخزينة فقط =====
function bsCalc(ops,s,b,P,startOpen){const M={};P.forEach(p=>{const d=p.created_at.slice(0,10),m=M[d]||(M[d]={inc:0,exp:0});if(p.invoices.type=='income')m.inc+=+p.amount+(+p.fee||0);else m.exp+=+p.amount});
 let bal=startOpen,prev=ops.find(x=>x.open_date<=s);const rows=[];
 for(let d=s;d<=b;d=addDays(d,1)){const eff=ops.find(x=>x.open_date<=d);let reset=false;if(d>s&&eff.id!==prev.id){bal=+eff.amount;reset=true}prev=eff;const m=M[d]||{inc:0,exp:0},open=rnd(bal),inc=rnd(m.inc),exp=rnd(m.exp),close=rnd(open+inc-exp);rows.push({d,open,inc,exp,close,reset,isOpen:eff.open_date==d});bal=close}
 return rows}
function balSummary(box,cfg){
 const E=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),q=s=>box.querySelector('[data-r='+s+']'),Sx={p:'month',tk:0,D:null},pad=n=>String(n).padStart(2,'0'),id=cfg.id;
 box.innerHTML=`<div class="card frm noprint"><h2>ملخص أرصدة الخزينة</h2><small>أرصدة الخزينة يومًا بيوم (عمليات الخزينة فقط، دون التحويلات): رصيد أول اليوم، مدين (إجمالي الإيداع)، دائن (إجمالي المدفوع)، رصيد نهاية اليوم.</small>
<div class="tabs" data-r="p" style="margin-top:10px"><button data-v="month" class="on">شهر محدد</button><button data-v="range">فترة من / إلى</button></div>
<div data-r="wm"><label>الشهر</label><input data-r="m1" type="month" value="${today().slice(0,7)}"></div>
<div data-r="wr" class="grid hide"><div><label>من</label><input data-r="r1" type="date" value="${today().slice(0,8)}01"></div><div><label>إلى</label><input data-r="r2" type="date" value="${today()}"></div></div>
<div class="grid"><button class="b" data-r="xl">تحميل Excel</button><button class="b g" data-r="pdf">تحميل PDF</button></div><button class="b s" data-r="pr" style="margin-top:8px;background:#4a5f66">طباعة</button></div>
<div class="sheet" data-r="sh" id="${id}sh"></div>`;
 const sh=q('sh'),rng=()=>{if(Sx.p=='month'){const v=q('m1').value;return v?[v+'-01',v+'-'+pad(new Date(+v.slice(0,4),+v.slice(5,7),0).getDate())]:['','']}return[q('r1').value,q('r2').value]};
 const wd=d=>new Date(d+'T00:00:00Z').toLocaleDateString('ar-EG',{weekday:'long',timeZone:'UTC'});
 async function run(){let [a,b]=rng();const tk=++Sx.tk;Sx.D=null;if(b&&b>today())b=today();if(!a||!b||b<a){sh.innerHTML='<div class="msg noprint">'+(!a||!b?'حدّد الفترة':a>today()?'الفترة في المستقبل':'تاريخ النهاية قبل البداية')+'</div>';return}
  if((new Date(b)-new Date(a))/864e5>1100){sh.innerHTML='<div class="msg noprint">الفترة أطول من 3 سنوات — قلّصها</div>';return}
  sh.innerHTML='<div class="msg">جارٍ التحميل…</div>';
  try{const ops=await api(OPQ),first=[...ops].sort((x,y)=>x.open_date<y.open_date?-1:1).find(x=>x.open_date<=b);
   if(!first){if(tk==Sx.tk)sh.innerHTML='<div class="msg">لا يوجد رصيد أول مدة مسجّل قبل نهاية هذه الفترة. يحدده مدير الحسابات من «رصيد الخزينة».</div>';return}
   const s=a<first.open_date?first.open_date:a,st=await trBal(s,ops);let qq='payments?status=eq.approved&select=amount,fee,created_at,invoices!inner(type,dest)&invoices.dest=eq.treasury&order=created_at&created_at=gte.'+s+'T00:00:00Z&created_at=lte.'+b+'T23:59:59Z';
   const P=await apiAll(qq);if(tk!=Sx.tk)return;const rows=bsCalc(ops,s,b,P,st.open),eff=ops.find(x=>x.open_date<=s);
   Sx.D={a,b,s,rows,eff,tin:rnd(rows.reduce((t,r)=>t+r.inc,0)),tex:rnd(rows.reduce((t,r)=>t+r.exp,0)),o:rows[0].open,c:rows[rows.length-1].close,multi:rows.some(r=>r.reset)};paint()}catch(e){if(tk==Sx.tk)sh.innerHTML='<div class="msg e">'+E(errT(e))+'</div>'}}
 function paint(){const D=Sx.D;if(!D)return;
  sh.innerHTML=`<div class="sh"><img src="assets/logo.png" alt=""><div><b>ملخص أرصدة الخزينة</b><br><small>${fdu(D.s)} ← ${fdu(D.b)} • أعدّه: ${E(me().full_name)}</small></div></div>
<div class="msg" style="margin:8px 0"><b>الرصيد الافتتاحي الرئيسي:</b> ${money(D.eff.amount)} بتاريخ ${fdu(D.eff.open_date)}${D.s!=D.a?'<br><small>بدأ التقرير من تاريخ الرصيد الافتتاحي لأن الفترة المطلوبة تسبقه</small>':''}${D.multi?'<br><small>تخلل الفترة رصيد افتتاحي جديد (موضَّح في الجدول)</small>':''}</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:10px 0"><div class="stat"><small>رصيد أول الفترة</small><b>${money(D.o)}</b></div><div class="stat"><small>إجمالي المدين (الإيداع)</small><b style="color:#237a4b">${money(D.tin)}</b></div><div class="stat"><small>إجمالي الدائن (المدفوع)</small><b style="color:#b3341f">${money(D.tex)}</b></div><div class="stat" style="border-color:var(--gold)"><small>رصيد آخر الفترة</small><b>${money(D.c)}</b></div></div>
<table><thead><tr><th>التاريخ</th><th>اليوم</th><th>رصيد أول اليوم</th><th>مدين (إجمالي الإيداع)</th><th>دائن (إجمالي المدفوع)</th><th>رصيد نهاية اليوم</th></tr></thead><tbody>${D.rows.map(r=>`<tr><td>${fdu(r.d)}${r.reset||r.isOpen?'<small style="display:block">رصيد افتتاحي</small>':''}</td><td>${wd(r.d)}</td><td>${money(r.open)}</td><td>${r.inc?money(r.inc):'—'}</td><td>${r.exp?money(r.exp):'—'}</td><td><b>${money(r.close)}</b></td></tr>`).join('')}</tbody>
<tfoot><tr><th colspan="2">الإجماليات</th><th>${money(D.o)}</th><th>${money(D.tin)}</th><th>${money(D.tex)}</th><th>${money(D.c)}</th></tr></tfoot></table>
<div class="rc-sig"><div><div class="ln"></div><b>توقيع مراجع الحسابات</b></div><div><div class="ln"></div><b>توقيع مدير الحسابات</b></div></div>`}
 q('p').querySelectorAll('button').forEach(bt=>bt.onclick=()=>{Sx.p=bt.dataset.v;q('p').querySelectorAll('button').forEach(x=>x.classList.toggle('on',x==bt));q('wm').classList.toggle('hide',Sx.p!='month');q('wr').classList.toggle('hide',Sx.p!='range');run()});
 ['m1','r1','r2'].forEach(k=>q(k).oninput=run);
 const nm=()=>'treasury_balances_'+(Sx.D?Sx.D.s+'_'+Sx.D.b:'');
 q('xl').onclick=()=>{const D=Sx.D;if(!D)return msg('لا توجد بيانات لتحميلها',1);
  const aoa=[['ملخص أرصدة الخزينة'],['الفترة',D.s,D.b],['الرصيد الافتتاحي الرئيسي',D.eff.amount,D.eff.open_date],[],['التاريخ','اليوم','رصيد أول اليوم','مدين (إجمالي الإيداع)','دائن (إجمالي المدفوع)','رصيد نهاية اليوم'],...D.rows.map(r=>[r.d,wd(r.d),r.open,r.inc,r.exp,r.close]),[],['الإجماليات','',D.o,D.tin,D.tex,D.c],[],['توقيع مراجع الحسابات','','','توقيع مدير الحسابات']];
  const ws=XLSX.utils.aoa_to_sheet(aoa),wb=XLSX.utils.book_new();ws['!cols']=[14,12,16,22,22,18].map(w=>({wch:w}));wb.Workbook={Views:[{RTL:true}]};XLSX.utils.book_append_sheet(wb,ws,'ملخص الأرصدة');XLSX.writeFile(wb,nm()+'.xlsx');msg('تم تحميل ملف Excel ('+D.rows.length+' يوم)')};
 q('pdf').onclick=()=>{if(!Sx.D)return msg('لا توجد بيانات لتحميلها',1);sheetToPdf('#'+id+'sh',6,nm()+'.pdf')};
 q('pr').onclick=()=>{if(!Sx.D)return msg('لا توجد بيانات للطباعة',1);let s=document.getElementById('pgb');if(!s){s=document.createElement('style');s.id='pgb';document.head.appendChild(s)}s.textContent='@page{size:A4 portrait;margin:10mm}@media print{.sheet table{font-size:10px}}';window.print()};
 run()}

// ===== دليل الحسابات: حساب رئيسي (له كود) ← حسابات فرعية (لكل منها كود) =====
let ACC=[];const AFM={};
async function accLoad(force){if(force||!ACC.length)ACC=await apiAll('accounts?select=*&order=code');return ACC}
const accById=id=>ACC.find(a=>a.id==id);

const accLabel=a=>a.code+' — '+accPath(a.id);
const accCmp=(x,y)=>String(x.code).localeCompare(String(y.code),'en',{numeric:true});
// أبناء حساب مباشرون (null = الحسابات الرئيسية)
const accKids=id=>ACC.filter(a=>(a.parent_id||null)==(id||null)).sort(accCmp);
// كل الأبناء بكل المستويات (بلا الحساب نفسه) — آمن ضد الحلقات
function accDesc(id){const out=[],seen=new Set([id]),st=[id];while(st.length){const p=st.pop();ACC.forEach(a=>{if(a.parent_id==p&&!seen.has(a.id)){seen.add(a.id);out.push(a);st.push(a.id)}})}return out}
// الأسلاف من الجذر إلى الأب المباشر
function accAnc(id){const o=[],seen=new Set();let a=accById(id);while(a&&a.parent_id&&!seen.has(a.id)){seen.add(a.id);a=accById(a.parent_id);if(a)o.unshift(a)}return o}
const accDepth=id=>accAnc(id).length;
const accRoot=id=>{const an=accAnc(id);return an.length?an[0]:accById(id)};
// المسار الكامل: أب › ابن › حفيد ...
function accPath(id){const a=accById(id);if(!a)return'';return [...accAnc(id),a].map(x=>x.name).join(' › ')}
// الشجرة كقائمة مسطحة بترتيب العرض (الحساب ثم فروعه بكل المستويات)
function accTree(){const o=[],seen=new Set(),walk=(a)=>{if(seen.has(a.id))return;seen.add(a.id);o.push(a);accKids(a.id).forEach(walk)};accKids(null).forEach(walk);ACC.slice().sort(accCmp).forEach(a=>{if(!seen.has(a.id))walk(a)});return o}
// الحساب مع كل فروعه بترتيب العرض (للتقارير)
function accSubtree(id){const a=accById(id);if(!a)return[];const o=[],seen=new Set(),walk=x=>{if(seen.has(x.id))return;seen.add(x.id);o.push(x);accKids(x.id).forEach(walk)};walk(a);return o}
// كود مقترح لحساب جديد تحت pid (فارغ = حساب رئيسي) مع ضمان عدم التكرار
function accSugCode(pid){if(!pid){const n=ACC.filter(x=>!x.parent_id).map(x=>parseInt(x.code)).filter(isFinite);let c=(n.length?Math.max(...n):0)+1;while(ACC.some(x=>nz(x.code)==nz(String(c))))c++;return String(c)}
 const p=accById(pid),mx=Math.max(0,...ACC.filter(x=>x.parent_id==pid).map(x=>{const m=String(x.code).match(/(\d+)$/);return m?+m[1]:0})),pre=p?p.code:'';let n=mx+1,c;do{c=pre+'-'+String(n++).padStart(2,'0')}while(ACC.some(x=>nz(x.code)==nz(c)));return c}
function acctVal(id){const m=AFM[id],el=document.querySelector('#'+id);return m&&el?(m.get(el.value.trim())||null):null}
// حقل «اسم الحساب» مع إمكانية إضافة حساب رئيسي/فرعي جديد من نفس الموضع. o:{id,label,addOnly,onSaved}
function acctField(box,o){const id=o.id,q=s=>box.querySelector('[data-a='+s+']'),E=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
 box.innerHTML=`<div ${o.addOnly?'class="hide"':''}><label>${o.label||'اسم الحساب'}</label><div style="display:flex;gap:6px;align-items:stretch"><input id="${id}" list="${id}dl" autocomplete="off" placeholder="ابحث بكود الحساب أو اسمه" style="flex:1"><button type="button" class="b s g" data-a="plus" style="margin:0;white-space:nowrap">+ حساب جديد</button></div><datalist id="${id}dl"></datalist></div>${o.addOnly?'<button type="button" class="b s g" data-a="plus2">+ إضافة حساب جديد</button>':''}
<div data-a="nf" class="card hide" style="margin-top:8px"><b>إضافة حساب جديد</b><label>الحساب الأب (اتركه فارغًا لإنشاء حساب رئيسي، أو اختر أي حساب — رئيسي أو فرعي — ليتفرع منه)</label><select data-a="par"></select><div class="grid"><div><label>الكود</label><input data-a="cd"></div><div><label>الاسم</label><input data-a="nm"></div></div><div data-a="kw"><label>نوع الحساب</label><select data-a="kd"><option value="expense">مصروف</option><option value="revenue">إيراد</option></select></div><div class="grid"><button type="button" class="b" data-a="sv">حفظ الحساب</button><button type="button" class="b g" data-a="cx">إلغاء</button></div><div data-a="er" class="msg e hide"></div></div>`;
 const sug=()=>accSugCode(q('par').value);
 function fill(){const T=accTree();AFM[id]=new Map(T.map(x=>[accLabel(x),x.id]));const dl=box.querySelector('#'+id+'dl');if(dl)dl.innerHTML=T.map(x=>`<option value="${E(accLabel(x))}">`).join('');q('par').innerHTML='<option value="">— حساب رئيسي جديد —</option>'+T.map(x=>`<option value="${x.id}">${'— '.repeat(accDepth(x.id))}${E(x.code)} — ${E(x.name)}</option>`).join('')}
 const upd=()=>{q('cd').value=sug();q('kw').classList.toggle('hide',!!q('par').value)},open=()=>{q('nf').classList.remove('hide');q('nm').value='';q('er').className='msg e hide';upd()};
 q('plus').onclick=open;if(q('plus2'))q('plus2').onclick=open;q('par').onchange=upd;q('cx').onclick=()=>q('nf').classList.add('hide');
 q('sv').onclick=async()=>{const er=m=>{q('er').textContent=m;q('er').className='msg e'},cd=q('cd').value.trim(),nm=q('nm').value.trim(),pid=q('par').value||null;if(!cd||!nm)return er('أدخل كود الحساب واسمه');
  try{await accLoad(true);if(ACC.some(x=>nz(x.code)==nz(cd)))return er('كود الحساب مستخدم من قبل');if(ACC.some(x=>(x.parent_id||null)==pid&&nz(x.name)==nz(nm)))return er('يوجد حساب بنفس الاسم تحت نفس الحساب الأب');
   const r=(await api('accounts','POST',{code:cd,name:nm,parent_id:pid,kind:pid?accById(pid).kind:q('kd').value,created_by:me().id}))[0];await accLoad(true);fill();const inp=box.querySelector('#'+id);if(inp)inp.value=accLabel(accById(r.id));q('nf').classList.add('hide');msg('تمت إضافة الحساب «'+nm+'»');if(o.onSaved)o.onSaved(r)}catch(e){er(errT(e))}};
 accLoad().then(fill).catch(e=>{const inp=box.querySelector('#'+id);if(inp)inp.placeholder='تعذر تحميل الحسابات — شغّل migration_v11_accounts.sql'})}
