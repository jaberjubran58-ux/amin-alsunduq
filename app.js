'use strict';
/* صندوق الكنيسة — وارد، مصروف، صافي حالي، دائن ومدين، سعر الدولار.
   مزامنة حقيقية عبر Supabase: أمين الصندوق يسجّل ويعدّل ويحذف،
   والراعي والراعي المساعد اطلاع فقط (مفروض في الخادم لا الواجهة فقط).
   نسخة محلية على الهاتف للعمل دون اتصال، مع نسخ احتياطي وتصدير. */
const KEY='church-treasurer-v1';
const SUPABASE_URL='https://ozcnpujsswxadxcmiiap.supabase.co';
const SUPABASE_KEY='sb_publishable_gcsESetUN4JQoQtzXRXxig_p9sgnI0q';
const SESSION_KEY='church-treasurer-session';
let ME=null;               /* {name, role} بعد الدخول */
let serverVersion=0, pendingSync=false, syncing=false, syncTimer=null;
let loginUsers=[], setupDone=null, loginMsg='', applyingRemote=false;
const ROLE_LABEL={treasurer:'أمين الصندوق',pastor:'الراعي — اطلاع فقط',assistant:'الراعي المساعد — اطلاع فقط'};
function canWrite(){return !!(ME&&ME.role==='treasurer');}
function session(){try{return JSON.parse(localStorage.getItem(SESSION_KEY));}catch(e){return null;}}
/* الاتصال عبر مكتبة supabase-js الرسمية المدمجة محلياً (supabase.js)
   كما في «أمانة السر» و«عند قدمي يسوع» الشغالين على المشروع نفسه.
   الاتصال اليدوي السابق بـfetch وترويسة Authorization Bearer بمفتاح
   sb_publishable_ كان يفشل في المتصفحات الحقيقية رغم نجاحه من curl.
   لا جلسة Auth هنا: الدخول بالاسم والرمز عبر دوال fund_*، لذا تُعطَّل
   جلسة المكتبة حتى لا تتداخل أقفالها وتخزينها مع جلسة التطبيق. */
const sb=(typeof window!=='undefined'&&window.supabase)
  ?window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,
    {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  :null;
async function rpc(fn,args){
  if(!sb)throw new Error('مكتبة الاتصال لم تُحمَّل. حدّث الصفحة وجرّب مجدداً.');
  const{data,error}=await sb.rpc(fn,args||{});
  if(error)throw new Error(error.message||'تعذّر الاتصال بالخادم');
  return data;
}
/* إظهار سبب الفشل الحقيقي بجانب التنبيه حتى يُشخَّص من لقطة واحدة */
function connMsg(e){
  const d=e&&e.message?String(e.message).trim():'';
  return 'تعذّر الاتصال بالخادم. تأكد من الإنترنت وجرّب مجدداً.'
    +(d&&d!=='تعذّر الاتصال بالخادم'?' ('+d+')':'');
}
function applyRemote(state,version){
  applyingRemote=true;
  S=Object.assign(seed(),state||{});
  ['incomeCats','expenseCats','debtCats','tx','debts'].forEach(k=>{if(!Array.isArray(S[k]))S[k]=seed()[k];});
  if(!S.usd||!(+S.usd.buy>0&&+S.usd.sell>0))S.usd=null;
  serverVersion=version||serverVersion;
  localStorage.setItem(KEY,JSON.stringify(S));
  applyingRemote=false;
}
function schedulePush(){
  if(!canWrite()||applyingRemote)return;
  pendingSync=true;
  clearTimeout(syncTimer);syncTimer=setTimeout(pushState,600);
}
async function pushState(){
  if(!canWrite()||syncing||!pendingSync)return;
  const ses=session();if(!ses)return;
  syncing=true;
  try{
    const r=await rpc('fund_save',{p_name:ses.name,p_code:ses.code,p_state:S,p_base_version:serverVersion});
    if(r&&r.ok){serverVersion=r.version;pendingSync=false;}
    else if(r&&r.conflict){pendingSync=false;applyRemote(r.state,r.version);render();alert(r.error);}
    else if(r){pendingSync=false;alert(r.error||'تعذّر الحفظ في الخادم.');}
  }catch(e){/* دون اتصال: تبقى النسخة المحلية وتُرفع عند رجوع الاتصال */}
  syncing=false;
  if(pendingSync&&navigator.onLine!==false)schedulePush();
}
async function refreshFromServer(manual){
  const ses=session();if(!ME||!ses)return;
  try{
    const r=await rpc('fund_get',{p_name:ses.name,p_code:ses.code});
    if(r&&r.ok){
      ME={name:r.name,role:r.role};
      if(r.version>serverVersion&&!pendingSync){applyRemote(r.state,r.version);render();
        if(manual)alert('تم التحديث ✓ آخر نسخة من '+(r.updated_by||'الخادم')+'.');}
      else if(manual)alert('عندك أحدث نسخة أصلاً ✓');
    }else if(r&&manual)alert(r.error||'تعذّر التحديث.');
  }catch(e){if(manual)alert('تعذّر الاتصال بالخادم الآن. جرّب بعد قليل.');}
}
function enterApp(r){
  const localOld=S;
  ME={name:r.name,role:r.role};
  applyRemote(r.state,r.version);
  view='home';render();
  /* بيانات محلية قديمة عند أمين الصندوق والخادم فارغ: عرض استيرادها */
  if(canWrite()&&!S.tx.length&&!S.debts.length&&
     (localOld.tx.length||localOld.debts.length)){
    if(confirm('وجدت بيانات صندوق محفوظة على هذا الهاتف من النسخة القديمة ('+
      localOld.tx.length+' وارد/مصروف و'+localOld.debts.length+' دائن ومدين) والنسخة المتزامنة فارغة بعد.\n\nاستيرادها إلى النسخة المتزامنة حتى يراها الراعي والمساعد؟')){
      S=localOld;save();render();
    }
  }
  if(navigator.onLine!==false)fetchUsd();
}
async function doLogin(){
  const name=($('#login-name')||{}).value||'', code=($('#login-code')||{}).value||'';
  if(!name.trim()||!code){loginMsg='اكتب الاسم والرمز.';render();return;}
  loginMsg='جارٍ الدخول…';render();
  try{
    const r=await rpc('fund_login',{p_name:name.trim(),p_code:code});
    if(r&&r.ok){localStorage.setItem(SESSION_KEY,JSON.stringify({name:r.name,code}));loginMsg='';enterApp(r);}
    else{loginMsg=(r&&r.error)||'تعذّر الدخول.';render();}
  }catch(e){loginMsg=connMsg(e);render();}
}
async function doSetup(){
  const name=($('#setup-name')||{}).value||'', code=($('#setup-code')||{}).value||'',
        code2=($('#setup-code2')||{}).value||'';
  if(name.trim().length<2){loginMsg='اكتب اسم أمين الصندوق.';render();return;}
  if(code.length<4){loginMsg='الرمز قصير: 4 أحرف أو أرقام على الأقل.';render();return;}
  if(code!==code2){loginMsg='الرمزان غير متطابقين.';render();return;}
  loginMsg='جارٍ إنشاء الحساب…';render();
  try{
    const r=await rpc('fund_setup',{p_name:name.trim(),p_code:code});
    if(r&&r.ok){localStorage.setItem(SESSION_KEY,JSON.stringify({name:r.name,code}));
      setupDone=true;loginMsg='';enterApp(r);
      alert('أُنشئ حساب أمين الصندوق ✓\nمن «إدارة الحسابات» في الرئيسية أضف حساب الراعي وحساب الراعي المساعد (اطلاع فقط) وأعطِ كل واحد رمزه.');}
    else{loginMsg=(r&&r.error)||'تعذّر إنشاء الحساب.';render();}
  }catch(e){loginMsg=connMsg(e);render();}
}
function logout(){
  if(pendingSync&&!confirm('عندك تعديلات لم تُرفع بعد لانقطاع الاتصال. الخروج الآن يبقيها على الهاتف وستُرفع عند دخول أمين الصندوق مجدداً. متابعة الخروج؟'))return;
  localStorage.removeItem(SESSION_KEY);ME=null;view='home';loginMsg='';boot();
}
function viewLogin(){
  if(setupDone===null)
    return `<div class="empty" style="padding-top:60px">جارٍ الاتصال…</div>`;
  if(!setupDone)return `
  <div class="totals" style="border:2px solid var(--gold);margin-top:26px">
    <div class="sect" style="margin-top:0">إنشاء حساب أمين الصندوق</div>
    <p style="color:var(--muted);margin:0">أول مرة فقط: أنشئ حساب أمين الصندوق (هو وحده يسجّل ويعدّل ويحذف)،
    وبعدها من «إدارة الحسابات» أضف حساب الراعي وحساب الراعي المساعد للاطلاع فقط.</p>
    <label>اسم أمين الصندوق</label><input id="setup-name" placeholder="الاسم كما سيظهر عند الدخول">
    <label>رمز الدخول</label><input id="setup-code" type="password" placeholder="4 أحرف أو أرقام على الأقل">
    <label>أعد كتابة الرمز</label><input id="setup-code2" type="password">
    ${loginMsg?`<div class="alert amber" style="margin-top:12px">${esc(loginMsg)}</div>`:''}
    <button class="addbtn" onclick="doSetup()">إنشاء الحساب والدخول</button>
  </div>`;
  return `
  <div class="totals" style="border:2px solid var(--gold);margin-top:26px">
    <div class="sect" style="margin-top:0">تسجيل الدخول</div>
    <label>الاسم</label>
    ${loginUsers.length?`<select id="login-name">${loginUsers.map(u=>`<option value="${esc(u.name)}">${esc(u.name)} — ${esc(ROLE_LABEL[u.role]||u.role)}</option>`).join('')}</select>`
      :'<input id="login-name" placeholder="اسمك كما سجّله أمين الصندوق">'}
    <label>رمز الدخول</label><input id="login-code" type="password" placeholder="رمزك الشخصي">
    ${loginMsg?`<div class="alert amber" style="margin-top:12px">${esc(loginMsg)}</div>`:''}
    <button class="addbtn" onclick="doLogin()">دخول</button>
    <p style="color:var(--muted);font-size:13.5px;margin:0">أمين الصندوق يسجّل ويعدّل، والراعي والراعي المساعد يطّلعان فقط.</p>
  </div>`;
}
async function boot(){
  render();
  try{
    const st=await rpc('fund_status',{});
    if(st&&st.ok){setupDone=!!st.setup_done;loginUsers=st.users||[];}
  }catch(e){setupDone=true;loginUsers=[];loginMsg=connMsg(e)+' حدّث الصفحة.';}
  const ses=session();
  if(ses&&setupDone){
    try{
      const r=await rpc('fund_login',{p_name:ses.name,p_code:ses.code});
      if(r&&r.ok){enterApp(r);return;}
      localStorage.removeItem(SESSION_KEY);
    }catch(e){/* دون اتصال: نبقى على شاشة الدخول مع التنبيه */}
  }
  render();
}
/* ---------- إدارة الحسابات (أمين الصندوق) ---------- */
let fundUsers=[];
async function viewUsersLoad(){
  const ses=session();
  try{
    const r=await rpc('fund_users_list',{p_name:ses.name,p_code:ses.code});
    if(r&&r.ok){fundUsers=r.users||[];render();}
    else alert((r&&r.error)||'تعذّر جلب الحسابات.');
  }catch(e){alert('تعذّر الاتصال بالخادم.');}
}
function viewUsers(){
  return `${backBtn()}<h2 class="page">👥 إدارة الحسابات</h2>
  <div class="alert green">أمين الصندوق يسجّل ويعدّل ويحذف. الراعي والراعي المساعد يطّلعان فقط،
  ولا يقدرا على أي تسجيل أو تعديل أو حذف — مفروض في الخادم نفسه.</div>
  <button class="addbtn" onclick="userForm()">+ أضف حساباً</button>
  ${fundUsers.length?fundUsers.map(u=>`<div class="row"><div class="grow">
    <div class="t">${esc(u.name)}</div>
    <div class="s">${esc(ROLE_LABEL[u.role]||u.role)}</div></div>
    <button class="iconbtn" onclick="userRoleForm('${esc(u.name)}','${u.role}')">الدور</button>
    <button class="iconbtn" onclick="userResetForm('${esc(u.name)}')">رمز جديد</button>
    ${ME&&u.name!==ME.name?`<button class="iconbtn" onclick="userDelete('${esc(u.name)}')">🗑️</button>`:''}
  </div>`).join(''):'<div class="empty">جارٍ جلب الحسابات…</div>'}`;
}
function userForm(){
  openSheet(`<h3>إضافة حساب</h3>
  <label>الاسم</label><input id="f-uname" placeholder="اسم صاحب الحساب">
  <label>الدور</label><select id="f-urole">
    <option value="pastor">الراعي — اطلاع فقط</option>
    <option value="assistant">الراعي المساعد — اطلاع فقط</option>
    <option value="treasurer">أمين صندوق — تسجيل وتعديل وحذف</option></select>
  <label>رمز الدخول</label><input id="f-ucode" type="password" placeholder="4 أحرف أو أرقام على الأقل">
  <p style="color:var(--muted);font-size:13.5px">أعطِ الرمز لصاحب الحساب بنفسك، ويقدر يغيّره من حسابه.</p>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="userAdd()">إضافة</button></div>`);
}
async function userManage(action,target,role,code){
  const ses=session();
  try{
    const r=await rpc('fund_user_manage',{p_name:ses.name,p_code:ses.code,
      p_action:action,p_target:target,p_role:role||null,p_new_code:code||null});
    if(r&&r.ok){closeSheet();viewUsersLoad();return true;}
    alert((r&&r.error)||'تعذّر تنفيذ الطلب.');return false;
  }catch(e){alert('تعذّر الاتصال بالخادم.');return false;}
}
function userAdd(){
  const name=$('#f-uname').value.trim(),role=$('#f-urole').value,code=$('#f-ucode').value;
  if(name.length<2){alert('اكتب الاسم.');return;}
  if(code.length<4){alert('الرمز قصير: 4 أحرف أو أرقام على الأقل.');return;}
  userManage('add',name,role,code);
}
function userRoleForm(name,role){
  openSheet(`<h3>دور ${esc(name)}</h3>
  <label>الدور</label><select id="f-urole">
    <option value="pastor" ${role==='pastor'?'selected':''}>الراعي — اطلاع فقط</option>
    <option value="assistant" ${role==='assistant'?'selected':''}>الراعي المساعد — اطلاع فقط</option>
    <option value="treasurer" ${role==='treasurer'?'selected':''}>أمين صندوق — تسجيل وتعديل وحذف</option></select>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="userManage('role','${esc(name)}',$('#f-urole').value)">حفظ الدور</button></div>`);
}
function userResetForm(name){
  openSheet(`<h3>رمز جديد — ${esc(name)}</h3>
  <label>الرمز الجديد</label><input id="f-ucode" type="password" placeholder="4 أحرف أو أرقام على الأقل">
  <p style="color:var(--muted);font-size:13.5px">الرمز القديم يبطل فوراً. أعطِ الجديد لصاحب الحساب بنفسك.</p>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="userReset('${esc(name)}')">حفظ الرمز</button></div>`);
}
function userReset(name){
  const code=$('#f-ucode').value;
  if(code.length<4){alert('الرمز قصير: 4 أحرف أو أرقام على الأقل.');return;}
  userManage('reset_code',name,null,code);
}
function userDelete(name){
  if(confirm('حذف حساب «'+name+'» نهائياً؟ لن يقدر بعدها على الدخول.'))
    userManage('delete',name);
}
function changeCodeForm(){
  openSheet(`<h3>تغيير رمزي</h3>
  <label>الرمز الحالي</label><input id="f-oldcode" type="password">
  <label>الرمز الجديد</label><input id="f-newcode" type="password" placeholder="4 أحرف أو أرقام على الأقل">
  <label>أعد كتابة الجديد</label><input id="f-newcode2" type="password">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="changeCode()">حفظ</button></div>`);
}
async function changeCode(){
  const ses=session(),old=$('#f-oldcode').value,
        nw=$('#f-newcode').value,nw2=$('#f-newcode2').value;
  if(nw.length<4){alert('الرمز قصير: 4 أحرف أو أرقام على الأقل.');return;}
  if(nw!==nw2){alert('الرمزان الجديدان غير متطابقين.');return;}
  try{
    const r=await rpc('fund_change_code',{p_name:ses.name,p_old:old,p_new:nw});
    if(r&&r.ok){localStorage.setItem(SESSION_KEY,JSON.stringify({name:ses.name,code:nw}));
      closeSheet();alert('تم تغيير رمزك ✓');}
    else alert((r&&r.error)||'تعذّر تغيير الرمز.');
  }catch(e){alert('تعذّر الاتصال بالخادم.');}
}
function accountBar(){
  if(!ME)return '';
  return `<div class="totals" style="padding:10px 14px">
    <div class="line"><span>👤 <b>${esc(ME.name)}</b> — ${esc(ROLE_LABEL[ME.role]||ME.role)}${pendingSync?' <span class="badge amber">بانتظار الرفع</span>':''}</span></div>
    <div class="chips" style="padding-bottom:2px">
      <button class="chip" onclick="refreshFromServer(true)">🔄 تحديث من الخادم</button>
      ${canWrite()?`<button class="chip" onclick="go('users');viewUsersLoad()">👥 إدارة الحسابات</button>`:''}
      <button class="chip" onclick="changeCodeForm()">🔑 تغيير رمزي</button>
      <button class="chip" onclick="logout()">خروج</button>
    </div></div>`;
}
function readOnlyGuard(){
  if(canWrite())return false;
  alert('حسابك للاطلاع فقط: التسجيل والتعديل والحذف لأمين الصندوق وحده.');
  return true;
}
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const MONTHS=['كانون الثاني','شباط','آذار','نيسان','أيار','حزيران','تموز','آب','أيلول','تشرين الأول','تشرين الثاني','كانون الأول'];
const CUR={'SYP':'ل.س','USD':'$'};
function fmt(n,cur){return (Math.round((+n||0)*100)/100).toLocaleString('en-US')+' '+(CUR[cur]||cur||'ل.س');}
function fmtDate(d){if(!d)return '';const p=d.split('-');return p.length===3?(+p[2])+' '+MONTHS[+p[1]-1]+' '+p[0]:d;}

/* ---------- سعر الدولار (المصدر: الليرة اليوم sp-today.com) ---------- */
const USD_SRC='https://sp-today.com/currency/us-dollar';
const USD_SRC_EN='https://sp-today.com/en/currency/us-dollar';
let usdBusy=false,usdMsg='',usdMsgKind='',usdLastTry=0,convUsdVal='',convSypVal='';
function usdRate(){return (typeof S!=='undefined'&&S.usd&&+S.usd.buy>0&&+S.usd.sell>0)?S.usd:null;}
function fmtUSD(n){const v=Math.round((+n||0)*100)/100;return '$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});}
function toUSD(amount,cur){const r=usdRate();amount=+amount||0;
  if(cur==='USD')return amount;
  return r?amount/r.sell:null;}
function equivText(amount,cur){const r=usdRate();amount=+amount||0;
  if(!r||!amount)return '';
  return cur==='USD'?'≈ '+fmt(amount*r.buy,'SYP'):'≈ '+fmtUSD(amount/r.sell);}
function sumsEquivText(m){let total=0,has=false;
  for(const c of Object.keys(m)){const v=toUSD(m[c],c);if(v===null)return '';total+=v;has=true;}
  return has?'≈ '+fmtUSD(total):'';}
function fmtDateTime(iso){if(!iso)return '';const d=new Date(iso);if(isNaN(d))return '';
  return d.getDate()+' '+MONTHS[d.getMonth()]+' '+d.getFullYear()+'، الساعة '+
    String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');}
function normalizeUsdText(text){
  let t=String(text||'');
  /* أرقام عربية مشرقية ومغربية، وفاصلة عشرية عربية */
  t=t.replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d))
     .replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
     .replace(/٫/g,'.').replace(/٬/g,'');
  /* كيانات HTML الشائعة ثم إزالة الوسوم حتى لا تقطع الأرقام عن عناوينها */
  t=t.replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&')
     .replace(/&#(\d+);/g,(m,n)=>String.fromCharCode(+n))
     .replace(/<[^>]*>/g,' ');
  /* فاصلة الآلاف تُحذف، والفاصلة العشرية (رقم أو رقمان بعدها) تصير نقطة */
  t=t.replace(/(\d),(?=\d{3}(?:\D|$))/g,'$1')
     .replace(/(\d),(?=\d{1,2}(?:\D|$))/g,'$1.');
  return t.replace(/[ \t\r\n]+/g,' ');
}
function validUsdRate(buy,sell){
  buy=parseFloat(buy);sell=parseFloat(sell);
  if(!(buy>0&&sell>0))return null;
  /* إن جاء الرقمان بالليرة القديمة (مثل 14300/14500) نحوّلهما للجديدة */
  if(buy>=5000&&sell>=5000){buy/=100;sell/=100;}
  if(buy>=50&&buy<=1000&&sell>=buy&&sell<=1000&&sell-buy<=Math.max(10,buy*0.25))
    return{buy:Math.round(buy*100)/100,sell:Math.round(sell*100)/100};
  return null;
}
function parseUsdRate(text){
  if(!text)return null;
  const t=normalizeUsdText(text);
  const N='([0-9]+(?:\\.[0-9]+)?)';
  const pats=[
    /* شراء 143.00 ل.س جديدة ... بيع/مبيع 145.00 ل.س جديدة */
    new RegExp('شراء[^0-9]{0,60}'+N+'\\s*ل\\.س جديدة[\\s\\S]{0,160}?(?:بيع|مبيع)[^0-9]{0,60}'+N+'\\s*ل\\.س جديدة'),
    /* Buy 143.00 SYP (new) ... Sell 145.00 SYP (new) */
    new RegExp('Buy[^0-9]{0,60}'+N+'\\s*SYP \\(new\\)[\\s\\S]{0,160}?Sell[^0-9]{0,60}'+N+'\\s*SYP \\(new\\)','i'),
    /* جدول التحويل: 1 USD | 143.00 ل.س جديدة | 145.00 ل.س جديدة */
    new RegExp('1\\s*USD\\s*\\|?\\s*'+N+'\\s*(?:ل\\.س جديدة|SYP \\(new\\))\\s*\\|?\\s*'+N+'\\s*(?:ل\\.س جديدة|SYP \\(new\\))','i'),
    /* صياغة الأسئلة الشائعة: 143.00 ليرة جديدة (14300 قديمة) للشراء و145.00 ... للبيع */
    new RegExp(N+'\\s*(?:ليرة جديدة|new SYP)[^0-9]{0,40}(?:\\(?[0-9]+\\s*(?:قديمة|old)\\)?)?\\s*(?:للشراء|for buying)[\\s\\S]{0,80}?'+N+'\\s*(?:ليرة جديدة|new SYP)[^0-9]{0,40}(?:\\(?[0-9]+\\s*(?:قديمة|old)\\)?)?\\s*(?:للبيع|للمبيع|for selling)','i'),
    /* شراء/مبيع بلا لاحقة عملة، وبينهما مسافة قصيرة */
    new RegExp('شراء[^0-9]{0,30}'+N+'[\\s\\S]{0,120}?(?:بيع|مبيع)[^0-9]{0,30}'+N),
    new RegExp('\\bBuy\\b[^0-9]{0,30}'+N+'[\\s\\S]{0,120}?\\bSell\\b[^0-9]{0,30}'+N,'i'),
    /* بيانات JSON مضمّنة في الصفحة */
    new RegExp('"buy(?:Price|Rate|_price|_rate)?"\\s*:\\s*"?'+N+'"?[\\s\\S]{0,240}?"sell(?:Price|Rate|_price|_rate)?"\\s*:\\s*"?'+N+'"?','i'),
    new RegExp('"buying"\\s*:\\s*"?'+N+'"?[\\s\\S]{0,240}?"selling"\\s*:\\s*"?'+N+'"?','i')
  ];
  for(const p of pats){const m=t.match(p);if(!m)continue;
    const r=validUsdRate(m[1],m[2]);if(r)return r;}
  return null;
}
/* مسارات القراءة: المصدر نفسه «الليرة اليوم» دائماً، لكن القراءة المباشرة
   من المتصفح محجوبة بـCORS وقارئ Jina لا يرسل ترويسات CORS، فنجرّب عدة
   وسطاء قراءة عامين بلا مفتاح بالتوازي وأول قراءة صحيحة تفوز. */
function usdAttempts(){
  const bust='?_='+Date.now();
  const ar=USD_SRC+bust, en=USD_SRC_EN+bust, enc=encodeURIComponent;
  return [
    {via:'allorigins', url:'https://api.allorigins.win/raw?url='+enc(ar)},
    {via:'cors-worker', url:'https://test.cors.workers.dev/?'+ar},
    {via:'allorigins-json', url:'https://api.allorigins.win/get?url='+enc(ar), unwrap:true},
    {via:'cors-lol', url:'https://api.cors.lol/?url='+enc(ar)},
    {via:'jina', url:'https://r.jina.ai/'+USD_SRC},
    {via:'direct', url:ar},
    {via:'allorigins-en', url:'https://api.allorigins.win/raw?url='+enc(en)},
    {via:'cors-anywhere', url:'https://cors-anywhere.com/'+ar},
    {via:'whateverorigin', url:'https://www.whateverorigin.org/get?url='+enc(ar), unwrap:true}
  ];
}
async function tryUsdAttempt(a,controllers){
  const ctl=new AbortController();controllers.push(ctl);
  const timer=setTimeout(()=>ctl.abort(),12000);
  try{
    const res=await fetch(a.url,{cache:'no-store',signal:ctl.signal});
    if(!res.ok)return null;
    let text=await res.text();
    if(a.unwrap){try{const j=JSON.parse(text);text=j.contents||j.content||text;}catch(e){}}
    const rate=parseUsdRate(text);
    return rate?{rate,via:a.via}:null;
  }catch(e){return null;}
  finally{clearTimeout(timer);}
}
async function fetchUsd(){
  if(usdBusy)return;
  usdBusy=true;usdLastTry=Date.now();
  usdMsg='جارٍ جلب السعر الحي من «الليرة اليوم»…';usdMsgKind='';
  if(view==='home'||view==='balance')render();
  const controllers=[], attempts=usdAttempts();
  const got=await new Promise(resolve=>{
    let pending=attempts.length, done=false;
    attempts.forEach(a=>{
      tryUsdAttempt(a,controllers).then(r=>{
        if(done)return;
        if(r){done=true;controllers.forEach(c=>{try{c.abort();}catch(e){}});resolve(r);}
        else if(--pending<=0){done=true;resolve(null);}
      });
    });
  });
  usdBusy=false;
  if(got){
    S.usd={buy:got.rate.buy,sell:got.rate.sell,updatedAt:new Date().toISOString(),source:'live',via:got.via};
    usdMsg='تم تحديث السعر الآن من «الليرة اليوم» ✓';usdMsgKind='green';save();
  }else{
    const r=usdRate();
    usdMsgKind='amber';
    usdMsg=r?('تعذّر الجلب الحي الآن، فالسعر الظاهر هو آخر سعر محفوظ من '+fmtDateTime(r.updatedAt)+' وليس بالضرورة أحدث سعر. جرّب «تحديث السعر» بعد قليل أو أدخله يدوياً.')
            :'تعذّر الجلب الحي الآن ولم يُحفظ أي سعر بعد. تأكد من الاتصال وجرّب «تحديث السعر» مرة أخرى، أو أدخل السعر يدوياً.';
  }
  if(view==='home'||view==='balance')render();
}
function usdCard(){
  const r=usdRate();
  const body=r?`
    <div class="usdvals">
      <div class="usdval"><div class="lbl">شراء</div><div class="v">${fmt(r.buy,'SYP')}</div><div class="sub">ل.س جديدة</div></div>
      <div class="usdval"><div class="lbl">مبيع</div><div class="v">${fmt(r.sell,'SYP')}</div><div class="sub">ل.س جديدة</div></div>
    </div>
    <div class="usdmeta">آخر تحديث ناجح: ${fmtDateTime(r.updatedAt)} (${r.source==='manual'?'إدخال يدوي':'جلب حي من «الليرة اليوم»'})${(Date.now()-new Date(r.updatedAt).getTime()>3*60*60*1000)?'<br>هذا السعر قد لا يكون أحدث سعر الآن — اضغط «تحديث السعر».':''}<br>
    المصدر: «الليرة اليوم» <a href="${USD_SRC}" target="_blank" rel="noopener">sp-today.com</a> — التحويلات في التطبيق تقريبية بهذا السعر.</div>
    <div class="usdconv">
      <div><label>دولار $</label><input id="conv-usd" type="number" inputmode="decimal" min="0" step="any" value="${esc(convUsdVal)}" placeholder="100" oninput="convFrom('usd')"></div>
      <div class="usdarrow">⇄</div>
      <div><label>ليرة سورية جديدة</label><input id="conv-syp" type="number" inputmode="decimal" min="0" step="any" value="${esc(convSypVal)}" placeholder="${Math.round(100*r.buy).toLocaleString('en-US')}" oninput="convFrom('syp')"></div>
    </div>`
  :`<div class="usdmeta">لا يوجد سعر محفوظ بعد. اضغط «تحديث السعر» لجلبه حياً من «الليرة اليوم» (sp-today.com)، أو أدخله يدوياً.<br>
    المصدر: <a href="${USD_SRC}" target="_blank" rel="noopener">sp-today.com</a></div>`;
  return `<div class="usdcard">
    <div class="usdhead"><span>💵 سعر الدولار</span><span class="badge navy">الليرة اليوم</span></div>
    ${body}
    ${usdMsg?`<div class="alert ${usdMsgKind==='green'?'green':'amber'}" style="margin:10px 0 0">${esc(usdMsg)}</div>`:''}
    <div class="usdbtns">
      <button class="btn primary" ${usdBusy?'disabled':''} onclick="fetchUsd()">${usdBusy?'جارٍ التحديث…':'🔄 تحديث السعر'}</button>
      ${canWrite()?'<button class="btn ghost" onclick="usdForm()">✏️ إدخال يدوي</button>':''}
    </div>
  </div>`;
}
function convFrom(side){
  const r=usdRate();if(!r)return;
  const u=$('#conv-usd'),s=$('#conv-syp');if(!u||!s)return;
  if(side==='usd'){convUsdVal=u.value;const v=parseFloat(u.value);
    convSypVal=v>0?String(Math.round(v*r.buy*100)/100):'';s.value=convSypVal;}
  else{convSypVal=s.value;const v=parseFloat(s.value);
    convUsdVal=v>0?String(Math.round(v/r.sell*100)/100):'';u.value=convUsdVal;}
}
function usdForm(){
  if(readOnlyGuard())return;
  const r=usdRate();
  openSheet(`<h3>💵 سعر الدولار — إدخال يدوي</h3>
  <p style="color:var(--muted);margin:0">بالليرة السورية الجديدة، كما في «الليرة اليوم» (sp-today.com). يُحفظ مع تاريخه ويُستعمل في التحويلات حتى ينجح تحديث حي.</p>
  <div class="two"><div><label>شراء</label><input id="f-usdbuy" type="number" inputmode="decimal" min="0" step="any" value="${r?r.buy:''}" placeholder="142"></div>
  <div><label>مبيع</label><input id="f-usdsell" type="number" inputmode="decimal" min="0" step="any" value="${r?r.sell:''}" placeholder="144"></div></div>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveUsdManual()">حفظ السعر</button></div>`);
}
function saveUsdManual(){
  if(readOnlyGuard())return;
  const buy=parseFloat($('#f-usdbuy').value),sell=parseFloat($('#f-usdsell').value);
  if(!(buy>0&&sell>0)){alert('اكتب سعري الشراء والمبيع.');return;}
  if(sell<buy){alert('سعر المبيع عادة أعلى من الشراء أو يساويه. راجع الرقمين.');return;}
  S.usd={buy,sell,updatedAt:new Date().toISOString(),source:'manual'};
  usdMsg='حُفظ السعر اليدوي ✓';usdMsgKind='green';save();closeSheet();render();
}
function updConv(amountId,curId,fixedCur){
  const el=$('#conv-hint');if(!el)return;
  const amount=parseFloat(($('#'+amountId)||{}).value);
  const cur=fixedCur||(($('#'+curId)||{}).value);
  if(!(amount>0)){el.textContent='';return;}
  el.textContent=usdRate()?('يعادل تقريباً '+equivText(amount,cur).replace('≈ ','')+' بسعر الدولار المحفوظ')
    :'لا سعر دولار محفوظ بعد — حدّثه من الرئيسية لتظهر المعادلة.';
}


function seed(){return {
  incomeCats:['عطاء الأحد','تقدمات','عشور','مساعدات','تبرعات خاصة','إيجارات','غيره'],
  expenseCats:['كهرباء وماء','صيانة','مساعدات محتاجين','ضيافة','رواتب وبدلات','قرطاسية ومطبوعات','مواصلات','خدمات وأنشطة','غيره'],
  debtCats:['سلفة','قرض','فاتورة مؤجلة','مساعدة مستردة','غيره'],
  tx:[], debts:[], usd:null
};}
let S;
try{S=JSON.parse(localStorage.getItem(KEY))||seed();}catch(e){S=seed();}
['incomeCats','expenseCats','debtCats','tx','debts'].forEach(k=>{if(!Array.isArray(S[k]))S[k]=seed()[k];});
if(!S.usd||!(+S.usd.buy>0&&+S.usd.sell>0))S.usd=null;
function save(){localStorage.setItem(KEY,JSON.stringify(S));schedulePush();}

let view='home';
let curMonth=today().slice(0,7);
let period='month'; /* month | all | range */
let fromDate=today().slice(0,8)+'01', toDate=today();
let filterCat='الكل', query='';
let debtTab='all';

function catsOf(kind){return kind==='in'?S.incomeCats:kind==='out'?S.expenseCats:S.debtCats;}
function inPeriod(date){
  if(!date)return period==='all';
  if(period==='month')return date.slice(0,7)===curMonth;
  if(period==='range')return date>=fromDate&&date<=toDate;
  return true;
}
function periodLabel(){
  if(period==='all')return 'كل الفترات';
  if(period==='range')return 'من '+fmtDate(fromDate)+' إلى '+fmtDate(toDate);
  const[y,mo]=curMonth.split('-').map(Number);return MONTHS[mo-1]+' '+y;
}
function periodTx(type){return S.tx.filter(t=>t.type===type&&inPeriod(t.date));}
function allTx(type){return S.tx.filter(t=>t.type===type);}
function sumsBy(list){const m={};list.forEach(t=>{m[t.currency]=(m[t.currency]||0)+(+t.amount||0);});return m;}
function sumsText(m){const ks=Object.keys(m);return ks.length?ks.map(k=>fmt(m[k],k)).join(' + '):fmt(0,'SYP');}
function netMap(inc,out){const curs=[...new Set([...Object.keys(inc),...Object.keys(out)])];const m={};curs.forEach(c=>m[c]=(inc[c]||0)-(out[c]||0));return m;}
function netText(m){const ks=Object.keys(m);return ks.length?ks.map(k=>fmt(m[k],k)).join(' + '):fmt(0,'SYP');}
function shiftMonth(n){let[y,mo]=curMonth.split('-').map(Number);mo+=n;if(mo<1){mo=12;y--;}if(mo>12){mo=1;y++;}curMonth=y+'-'+String(mo).padStart(2,'0');render();}
function monthBar(){const[y,mo]=curMonth.split('-').map(Number);
  return `<div class="monthbar"><button onclick="shiftMonth(-1)">‹ السابق</button><div class="m">${MONTHS[mo-1]} ${y}</div><button onclick="shiftMonth(1)">التالي ›</button></div>`;}
function periodBar(){
  return `<div class="chips">${[['month','بالشهر'],['all','كل الفترات'],['range','فترة محددة']].map(([k,l])=>`<button class="chip ${period===k?'on':''}" onclick="period='${k}';render()">${l}</button>`).join('')}</div>
  ${period==='month'?monthBar():''}
  ${period==='range'?`<div class="two" style="margin-bottom:12px"><div><label style="margin-top:0">من تاريخ</label><input type="date" value="${fromDate}" onchange="fromDate=this.value;render()"></div>
  <div><label style="margin-top:0">إلى تاريخ</label><input type="date" value="${toDate}" onchange="toDate=this.value;render()"></div></div>`:''}`;
}
function debtPaid(d){return (d.payments||[]).reduce((a,p)=>a+(+p.amount||0),0);}
function debtLeft(d){return Math.max(0,(+d.amount||0)-debtPaid(d));}
function debtDone(d){return debtLeft(d)<=0;}
function daysTo(due){if(!due)return null;const a=new Date(today()+'T00:00:00'),b=new Date(due+'T00:00:00');return Math.round((b-a)/86400000);}

function render(){
  const app=$('#app');
  if(!ME)app.innerHTML=viewLogin();
  else if(view==='home')app.innerHTML=viewHome();
  else if(view==='users')app.innerHTML=viewUsers();
  else if(view==='in')app.innerHTML=viewTx('in');
  else if(view==='out')app.innerHTML=viewTx('out');
  else if(view==='balance')app.innerHTML=viewBalance();
  else if(view==='debts')app.innerHTML=viewDebts();
  else if(view==='backup')app.innerHTML=viewBackup();
  window.scrollTo(0,0);
}
function go(v){view=v;filterCat='الكل';query='';render();}
function backBtn(){return `<button class="back" onclick="go('home')">→ رجوع</button>`;}
function setFilterCat(kind,i){filterCat=i<0?'الكل':catsOf(kind)[i];render();}

function alertsHtml(){
  let alerts='';
  S.debts.filter(d=>!debtDone(d)&&d.due).sort((a,b)=>a.due<b.due?-1:1).forEach(d=>{
    const dd=daysTo(d.due);
    if(dd<0)alerts+=`<div class="alert red">⏰ تأخّر الاستحقاق: ${d.dir==='mine'?'للكنيسة عند':'على الكنيسة لـ'} <b>${esc(d.name)}</b> مبلغ ${fmt(debtLeft(d),d.currency)}، كان الاستحقاق ${fmtDate(d.due)}.</div>`;
    else if(dd<=7)alerts+=`<div class="alert amber">⏳ قرب الاستحقاق: ${d.dir==='mine'?'للكنيسة عند':'على الكنيسة لـ'} <b>${esc(d.name)}</b> مبلغ ${fmt(debtLeft(d),d.currency)}، الاستحقاق ${dd===0?'اليوم':dd===1?'غداً':'بعد '+dd+' أيام'} (${fmtDate(d.due)}).</div>`;
  });
  return alerts;
}

function viewHome(){
  const incAll=sumsBy(allTx('in')),outAll=sumsBy(allTx('out'));
  const netAll=netMap(incAll,outAll);
  const inc=sumsBy(periodTx('in')),out=sumsBy(periodTx('out'));
  const net=netMap(inc,out);
  const mine=S.debts.filter(d=>d.dir==='mine'&&!debtDone(d));
  const theirs=S.debts.filter(d=>d.dir==='theirs'&&!debtDone(d));
  const mineMap=sumsBy(mine.map(d=>({amount:debtLeft(d),currency:d.currency})));
  const theirsMap=sumsBy(theirs.map(d=>({amount:debtLeft(d),currency:d.currency})));
  const mineSum=sumsText(mineMap)+(sumsEquivText(mineMap)?' ('+sumsEquivText(mineMap)+')':'');
  const theirsSum=sumsText(theirsMap)+(sumsEquivText(theirsMap)?' ('+sumsEquivText(theirsMap)+')':'');
  return `${accountBar()}${periodBar()}
  ${usdCard()}
  <div class="totals" style="border:2px solid var(--gold)">
    <div class="line"><span><b>الصافي الحالي في الصندوق</b><br><span style="color:var(--muted);font-size:13px">كل الوارد ناقص كل المصروف منذ البداية، كل عملة لوحدها</span></span>
    <b style="font-size:19px">${netText(netAll)}</b></div>
    ${sumsEquivText(netAll)?`<div class="line"><span>الصافي الموحّد التقريبي بسعر الدولار</span><b>${sumsEquivText(netAll)}</b></div>`
      :`<div class="line"><span style="color:var(--muted)">الصافي الموحّد التقريبي يظهر بعد تحديث سعر الدولار</span></div>`}
  </div>
  <div class="sum">
    <div class="box"><div class="lbl">الوارد — ${esc(periodLabel())}</div><div class="val in">${sumsText(inc)}</div>${sumsEquivText(inc)?`<div class="sub">${sumsEquivText(inc)}</div>`:''}</div>
    <div class="box"><div class="lbl">المصروف — ${esc(periodLabel())}</div><div class="val out">${sumsText(out)}</div>${sumsEquivText(out)?`<div class="sub">${sumsEquivText(out)}</div>`:''}</div>
    <div class="box"><div class="lbl">صافي الفترة</div><div class="val">${netText(net)}</div><div class="sub">وارد ناقص مصروف${sumsEquivText(net)?' — '+sumsEquivText(net):''}</div></div>
  </div>
  ${alertsHtml()}
  <div class="grid">
    <button class="navcard" onclick="go('in')"><div class="ic">💰</div><div class="t">الوارد</div><div class="s">عطاء وتقدمات ومساعدات، بأقسام تزيدها كما تريد</div></button>
    <button class="navcard" onclick="go('out')"><div class="ic">🧾</div><div class="t">المصروف</div><div class="s">فواتير وصيانة ومساعدات وضيافة وغيرها</div></button>
    <button class="navcard" onclick="go('balance')"><div class="ic">⚖️</div><div class="t">الصافي الحالي</div><div class="s">${netText(netAll)}${sumsEquivText(netAll)?'<br>'+sumsEquivText(netAll):''}</div></button>
    <button class="navcard" onclick="go('debts')"><div class="ic">🤝</div><div class="t">دائن ومدين</div><div class="s">للكنيسة: ${mineSum}<br>على الكنيسة: ${theirsSum}</div></button>
  </div>
  <button class="addbtn" onclick="go('backup')">💾 النسخ الاحتياطي والتصدير</button>`;
}

/* ---------- الصافي الحالي ---------- */
function catTotals(type,list){
  const byCat={};list.forEach(t=>{byCat[t.cat]=byCat[t.cat]||{};byCat[t.cat][t.currency]=(byCat[t.cat][t.currency]||0)+(+t.amount||0);});
  return Object.keys(byCat).length?Object.keys(byCat).map(c=>`<div class="line"><span>${esc(c)}</span><span>${sumsText(byCat[c])}${sumsEquivText(byCat[c])?' <span class="eq">'+sumsEquivText(byCat[c])+'</span>':''}</span></div>`).join('')
    :'<div class="line"><span>لا شيء بعد</span></div>';
}
function viewBalance(){
  const incAll=sumsBy(allTx('in')),outAll=sumsBy(allTx('out')),netAll=netMap(incAll,outAll);
  const inc=sumsBy(periodTx('in')),out=sumsBy(periodTx('out')),net=netMap(inc,out);
  const mineMap=sumsBy(S.debts.filter(d=>d.dir==='mine'&&!debtDone(d)).map(d=>({amount:debtLeft(d),currency:d.currency})));
  const theirsMap=sumsBy(S.debts.filter(d=>d.dir==='theirs'&&!debtDone(d)).map(d=>({amount:debtLeft(d),currency:d.currency})));
  return `${backBtn()}<h2 class="page">⚖️ الصافي الحالي</h2>
  ${usdCard()}
  <div class="totals" style="border:2px solid var(--gold)">
    <div class="line"><span><b>الصافي الحالي في الصندوق</b></span><b style="font-size:19px">${netText(netAll)}</b></div>
    <div class="line"><span>مجموع كل الوارد</span><span>${sumsText(incAll)}</span></div>
    <div class="line"><span>مجموع كل المصروف</span><span>${sumsText(outAll)}</span></div>
    ${sumsEquivText(netAll)?`<div class="line"><span>الصافي الموحّد التقريبي بسعر الدولار</span><b>${sumsEquivText(netAll)}</b></div>`
      :`<div class="line"><span style="color:var(--muted)">حدّث سعر الدولار ليظهر الصافي الموحّد التقريبي</span></div>`}
    <div class="line"><span style="color:var(--muted);font-size:13.5px">كل عملة محسوبة لوحدها، والموحّد تقريبي بسعر «الليرة اليوم» المحفوظ.</span></div>
  </div>
  ${periodBar()}
  <div class="totals">
    <div class="line"><span><b>صافي ${esc(periodLabel())}</b></span><b>${netText(net)}${sumsEquivText(net)?' <span class="eq">'+sumsEquivText(net)+'</span>':''}</b></div>
    <div class="line"><span>وارد الفترة</span><span>${sumsText(inc)}</span></div>
    <div class="line"><span>مصروف الفترة</span><span>${sumsText(out)}</span></div>
  </div>
  <div class="sect">الوارد حسب القسم — ${esc(periodLabel())}</div>
  <div class="totals">${catTotals('in',periodTx('in'))}</div>
  <div class="sect">المصروف حسب القسم — ${esc(periodLabel())}</div>
  <div class="totals">${catTotals('out',periodTx('out'))}</div>
  <div class="sect">دائن ومدين — الباقي غير المسدّد</div>
  <div class="totals">
    <div class="line"><span>للكنيسة عند الناس</span><b>${sumsText(mineMap)}${sumsEquivText(mineMap)?' <span class="eq">'+sumsEquivText(mineMap)+'</span>':''}</b></div>
    <div class="line"><span>على الكنيسة للناس</span><b>${sumsText(theirsMap)}${sumsEquivText(theirsMap)?' <span class="eq">'+sumsEquivText(theirsMap)+'</span>':''}</b></div>
  </div>
  ${alertsHtml()}`;
}

/* ---------- الوارد والمصروف ---------- */
function viewTx(type){
  const cats=catsOf(type);
  let list=periodTx(type).slice().sort((a,b)=>a.date<b.date?1:-1);
  let shown=list;
  if(filterCat!=='الكل')shown=shown.filter(t=>t.cat===filterCat);
  if(query)shown=shown.filter(t=>(t.cat+' '+(t.name||'')+' '+(t.reason||'')+' '+(t.note||'')+' '+t.amount).includes(query));
  const totalMap=sumsBy(list), shownMap=sumsBy(shown);
  return `${backBtn()}<h2 class="page">${type==='in'?'💰 الوارد':'🧾 المصروف'}</h2>${periodBar()}
  <div class="totals"><div class="line"><span>مجموع ${esc(periodLabel())}</span><b>${sumsText(totalMap)}${sumsEquivText(totalMap)?' <span class="eq">'+sumsEquivText(totalMap)+'</span>':''}</b></div>
  ${catTotals(type,list)}
  ${(filterCat!=='الكل'||query)?`<div class="line"><span>مجموع الظاهر بعد التصفية</span><b>${sumsText(shownMap)}</b></div>`:''}</div>
  ${canWrite()?`<button class="addbtn" onclick="txForm('${type}')">${type==='in'?'+ أضف وارداً':'+ أضف مصروفاً'}</button>`:''}
  <input class="search" placeholder="ابحث بالاسم أو السبب أو القسم أو الملاحظة أو المبلغ…" value="${esc(query)}" oninput="query=this.value;renderKeep(this)">
  <div class="chips"><button class="chip ${filterCat==='الكل'?'on':''}" onclick="setFilterCat('${type}',-1)">الكل</button>
  ${cats.map((c,i)=>`<button class="chip ${filterCat===c?'on':''}" onclick="setFilterCat('${type}',${i})">${esc(c)}</button>`).join('')}
  ${canWrite()?`<button class="chip" onclick="catForm('${type}')">+ قسم جديد / تعديل الأقسام</button>`:''}</div>
  ${shown.length?shown.map(t=>`<div class="row"><div class="grow">
    <div class="t">${esc(t.cat)}${t.name?' — '+esc(t.name):''}</div>
    <div class="s">${fmtDate(t.date)}${t.reason?'<br>السبب: '+esc(t.reason):''}${t.note?'<br>ملاحظات: '+esc(t.note):''}</div></div>
    <div><div class="amt ${type}">${type==='in'?'+':'−'}${fmt(t.amount,t.currency)}</div>${equivText(t.amount,t.currency)?`<div class="eq">${equivText(t.amount,t.currency)}</div>`:''}</div>
    ${canWrite()?`<button class="iconbtn" onclick="txForm('${type}','${t.id}')">✏️</button>
    <button class="iconbtn" onclick="delTx('${t.id}')">🗑️</button>`:''}</div>`).join('')
  :'<div class="empty">لا يوجد شيء هنا بعد.<br>اضغط زر الإضافة وسجّل أول واحد.</div>'}`;
}
function renderKeep(el){const v=el.value,pos=el.selectionStart;render();const n=document.querySelector('.search');if(n){n.focus();n.setSelectionRange(pos,pos);}}
function txForm(type,id){
  if(readOnlyGuard())return;
  const t=id?S.tx.find(x=>x.id===id):null;
  const cats=catsOf(type);
  openSheet(`<h3>${t?'تعديل':'إضافة'} ${type==='in'?'وارد':'مصروف'}</h3>
  <label>القسم</label>
  <select id="f-cat">${cats.map(c=>`<option ${t&&t.cat===c?'selected':''}>${esc(c)}</option>`).join('')}</select>
  <button class="btn ghost" style="width:100%;margin-top:8px;padding:10px" onclick="catForm('${type}')">+ قسم جديد / تعديل الأقسام</button>
  <label>الاسم</label>
  <input id="f-name" value="${t?esc(t.name||''):''}" placeholder="${type==='in'?'اسم المقدِّم أو الجهة (اختياري)':'اسم المستلِم أو الجهة (اختياري)'}">
  <div class="two"><div><label>المبلغ</label><input id="f-amount" type="number" inputmode="decimal" min="0" step="any" value="${t?t.amount:''}" placeholder="0" oninput="updConv('f-amount','f-cur')"></div>
  <div><label>العملة</label><select id="f-cur" onchange="updConv('f-amount','f-cur')"><option value="SYP" ${!t||t.currency==='SYP'?'selected':''}>ليرة سورية</option><option value="USD" ${t&&t.currency==='USD'?'selected':''}>دولار $</option></select></div></div>
  <div id="conv-hint" class="convhint"></div>
  <label>السبب</label>
  <input id="f-reason" value="${t?esc(t.reason||''):''}" placeholder="${type==='in'?'مثلاً: عطاء اجتماع الأحد، تقدمة لصيانة السقف':'مثلاً: فاتورة كهرباء شهر…، إصلاح مضخة'}">
  <label>التاريخ</label><input id="f-date" type="date" value="${t?t.date:today()}">
  <label>ملاحظات أخرى (اختياري)</label>
  <textarea id="f-note" rows="2" placeholder="أي تفاصيل إضافية: رقم إيصال، من سلّم أو استلم…">${t?esc(t.note||''):''}</textarea>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveTx('${type}','${id||''}')">حفظ</button></div>`);
  updConv('f-amount','f-cur');
}
function saveTx(type,id){
  if(readOnlyGuard())return;
  const amount=parseFloat($('#f-amount').value);
  if(!(amount>0)){alert('اكتب مبلغاً صحيحاً أكبر من صفر.');return;}
  const data={type,cat:$('#f-cat').value,name:$('#f-name').value.trim(),reason:$('#f-reason').value.trim(),
    amount,currency:$('#f-cur').value,date:$('#f-date').value||today(),note:$('#f-note').value.trim()};
  if(id){Object.assign(S.tx.find(x=>x.id===id),data);}
  else S.tx.push({id:uid(),...data});
  curMonth=data.date.slice(0,7);save();closeSheet();render();
}
function delTx(id){if(readOnlyGuard())return;if(confirm('حذف هذا السجل نهائياً؟')){S.tx=S.tx.filter(x=>x.id!==id);save();render();}}

/* ---------- الأقسام: إضافة وتعديل وحذف في كل قسم ---------- */
function catTitle(kind){return kind==='in'?'الوارد':kind==='out'?'المصروف':'دائن ومدين';}
function catForm(kind){
  if(readOnlyGuard())return;
  openSheet(`<h3>أقسام ${catTitle(kind)}</h3>
  <label>قسم جديد</label><input id="f-newcat" placeholder="${kind==='in'?'مثلاً: تقدمة عيد الميلاد':kind==='out'?'مثلاً: صيانة مولّد':'مثلاً: سلفة خدمة'}">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إغلاق</button>
  <button class="btn primary" onclick="saveCat('${kind}')">إضافة القسم</button></div>
  <div class="sect">الأقسام الحالية</div>
  ${catsOf(kind).map((c,i)=>`<div class="row"><div class="grow"><div class="t">${esc(c)}</div></div>
  <button class="iconbtn" onclick="renameCat('${kind}',${i})">✏️</button>
  <button class="iconbtn" onclick="delCat('${kind}',${i})">🗑️</button></div>`).join('')}`);
}
function saveCat(kind){
  if(readOnlyGuard())return;const v=$('#f-newcat').value.trim();if(!v)return;
  const arr=catsOf(kind);
  if(!arr.includes(v))arr.push(v);save();catForm(kind);render();}
function renameCat(kind,i){
  if(readOnlyGuard())return;const old=catsOf(kind)[i];const v=prompt('الاسم الجديد للقسم:',old);if(!v||!v.trim())return;
  catsOf(kind)[i]=v.trim();
  if(kind==='debt')S.debts.forEach(d=>{if(d.cat===old)d.cat=v.trim();});
  else S.tx.forEach(t=>{if(t.type===kind&&t.cat===old)t.cat=v.trim();});
  if(filterCat===old)filterCat=v.trim();
  save();catForm(kind);render();}
function delCat(kind,i){
  if(readOnlyGuard())return;const c=catsOf(kind)[i];
  if(!confirm('حذف قسم «'+c+'»؟ السجلات القديمة بهذا القسم تبقى كما هي.'))return;
  catsOf(kind).splice(i,1);
  if(filterCat===c)filterCat='الكل';save();catForm(kind);render();}

/* ---------- دائن ومدين ---------- */
function viewDebts(){
  const mine=S.debts.filter(d=>d.dir==='mine'),theirs=S.debts.filter(d=>d.dir==='theirs');
  const mineLeftMap=sumsBy(mine.filter(d=>!debtDone(d)).map(d=>({amount:debtLeft(d),currency:d.currency})));
  const theirsLeftMap=sumsBy(theirs.filter(d=>!debtDone(d)).map(d=>({amount:debtLeft(d),currency:d.currency})));
  let list=S.debts.slice().sort((a,b)=>(debtDone(a)-debtDone(b))||((a.due||'9999')<(b.due||'9999')?-1:1));
  if(debtTab==='mine')list=list.filter(d=>d.dir==='mine');
  if(debtTab==='theirs')list=list.filter(d=>d.dir==='theirs');
  if(debtTab==='open')list=list.filter(d=>!debtDone(d));
  if(filterCat!=='الكل')list=list.filter(d=>d.cat===filterCat);
  if(query)list=list.filter(d=>(d.name+' '+(d.cat||'')+' '+(d.reason||'')+' '+(d.note||'')).includes(query));
  return `${backBtn()}<h2 class="page">🤝 دائن ومدين</h2>
  <div class="sum" style="grid-template-columns:1fr 1fr">
    <div class="box"><div class="lbl">للكنيسة عند الناس (الباقي)</div><div class="val in">${sumsText(mineLeftMap)}</div>${sumsEquivText(mineLeftMap)?`<div class="sub">${sumsEquivText(mineLeftMap)}</div>`:''}</div>
    <div class="box"><div class="lbl">على الكنيسة للناس (الباقي)</div><div class="val out">${sumsText(theirsLeftMap)}</div>${sumsEquivText(theirsLeftMap)?`<div class="sub">${sumsEquivText(theirsLeftMap)}</div>`:''}</div>
  </div>
  ${alertsHtml()}
  ${canWrite()?'<button class="addbtn" onclick="debtForm()">+ أضف دائناً أو مديناً</button>':''}
  <input class="search" placeholder="ابحث بالاسم أو القسم أو السبب…" value="${esc(query)}" oninput="query=this.value;renderKeep(this)">
  <div class="chips">${[['all','الكل'],['mine','للكنيسة'],['theirs','على الكنيسة'],['open','غير مسدّد']].map(([k,l])=>`<button class="chip ${debtTab===k?'on':''}" onclick="debtTab='${k}';render()">${l}</button>`).join('')}</div>
  <div class="chips"><button class="chip ${filterCat==='الكل'?'on':''}" onclick="setFilterCat('debt',-1)">كل الأقسام</button>
  ${S.debtCats.map((c,i)=>`<button class="chip ${filterCat===c?'on':''}" onclick="setFilterCat('debt',${i})">${esc(c)}</button>`).join('')}
  ${canWrite()?'<button class="chip" onclick="catForm(\'debt\')">+ قسم جديد / تعديل الأقسام</button>':''}</div>
  ${list.length?list.map(d=>{const left=debtLeft(d),paid=debtPaid(d),done=debtDone(d),dd=daysTo(d.due);
    const dueBadge=done?'<span class="badge green">مسدّد ✓</span>'
      :d.due?(dd<0?`<span class="badge red">تأخّر ${-dd} يوم</span>`:dd<=7?`<span class="badge amber">الاستحقاق ${dd===0?'اليوم':dd===1?'غداً':'بعد '+dd+' أيام'}</span>`:`<span class="badge navy">الاستحقاق ${fmtDate(d.due)}</span>`):'';
    return `<div class="row"><div class="grow">
    <div class="t">${d.dir==='mine'?'للكنيسة عند':'على الكنيسة لـ'} ${esc(d.name)} ${dueBadge}</div>
    <div class="s">${d.cat?'القسم: '+esc(d.cat)+' — ':''}المبلغ ${fmt(d.amount,d.currency)}${equivText(d.amount,d.currency)?' ('+equivText(d.amount,d.currency)+')':''}${paid?' — سُدّد منه '+fmt(paid,d.currency)+' وبقي '+fmt(left,d.currency)+(equivText(left,d.currency)?' ('+equivText(left,d.currency)+')':''):''}<br>
    التاريخ ${fmtDate(d.date)}${d.duration?' — المدة '+esc(d.duration):''}${d.due&&!done?' — الاستحقاق '+fmtDate(d.due):''}${d.reason?'<br>السبب: '+esc(d.reason):''}${d.note?'<br>ملاحظات: '+esc(d.note):''}</div>
    ${paid&&!done?`<div class="progress"><i style="width:${Math.min(100,paid/d.amount*100)}%"></i></div>`:''}
    ${(d.payments||[]).length?`<div class="s">التسديدات: ${d.payments.map(p=>fmt(p.amount,d.currency)+' ('+fmtDate(p.date)+(p.note?' — '+esc(p.note):'')+')').join('، ')}</div>`:''}
    </div>
    ${canWrite()?`<div style="display:flex;flex-direction:column;gap:6px">
    ${!done?`<button class="iconbtn" onclick="payForm('${d.id}')">💵 تسديد</button>`:''}
    <button class="iconbtn" onclick="debtForm('${d.id}')">✏️</button>
    <button class="iconbtn" onclick="delDebt('${d.id}')">🗑️</button></div>`:''}</div>`;}).join('')
  :'<div class="empty">لا دائن ولا مدين مسجل هنا.<br>اضغط زر الإضافة وسجّل أول واحد.</div>'}`;
}
function debtForm(id){
  if(readOnlyGuard())return;
  const d=id?S.debts.find(x=>x.id===id):null;
  openSheet(`<h3>${d?'تعديل':'إضافة'} دائن / مدين</h3>
  <label>الاتجاه</label><select id="f-dir">
    <option value="mine" ${d&&d.dir==='mine'?'selected':''}>للكنيسة — الكنيسة دائنة (أعطت)</option>
    <option value="theirs" ${d&&d.dir==='theirs'?'selected':''}>على الكنيسة — الكنيسة مدينة (أخذت)</option></select>
  <label>القسم</label>
  <select id="f-cat">${S.debtCats.map(c=>`<option ${d&&d.cat===c?'selected':''}>${esc(c)}</option>`).join('')}</select>
  <button class="btn ghost" style="width:100%;margin-top:8px;padding:10px" onclick="catForm('debt')">+ قسم جديد / تعديل الأقسام</button>
  <label>الاسم</label>
  <input id="f-name" value="${d?esc(d.name):''}" placeholder="اسم الشخص أو الجهة">
  <div class="two"><div><label>المبلغ</label><input id="f-amount" type="number" inputmode="decimal" min="0" step="any" value="${d?d.amount:''}" oninput="updConv('f-amount','f-cur')"></div>
  <div><label>العملة</label><select id="f-cur" onchange="updConv('f-amount','f-cur')"><option value="SYP" ${!d||d.currency==='SYP'?'selected':''}>ليرة سورية</option><option value="USD" ${d&&d.currency==='USD'?'selected':''}>دولار $</option></select></div></div>
  <div id="conv-hint" class="convhint"></div>
  <label>السبب</label>
  <input id="f-reason" value="${d?esc(d.reason||''):''}" placeholder="مثلاً: سلفة لشراء وقود، فاتورة مؤجلة…">
  <div class="two"><div><label>التاريخ</label><input id="f-date" type="date" value="${d?d.date:today()}"></div>
  <div><label>تاريخ الاستحقاق</label><input id="f-due" type="date" value="${d?d.due||'':''}"></div></div>
  <label>المدة</label><input id="f-duration" value="${d?esc(d.duration||''):''}" placeholder="مثلاً: شهر، أو حتى آخر السنة">
  <label>ملاحظات أخرى (اختياري)</label>
  <textarea id="f-note" rows="2" placeholder="أي تفاصيل إضافية…">${d?esc(d.note||''):''}</textarea>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveDebt('${id||''}')">حفظ</button></div>`);
  updConv('f-amount','f-cur');
}
function saveDebt(id){
  if(readOnlyGuard())return;
  const name=$('#f-name').value.trim(),amount=parseFloat($('#f-amount').value);
  if(!name){alert('اكتب الاسم.');return;}
  if(!(amount>0)){alert('اكتب مبلغاً صحيحاً أكبر من صفر.');return;}
  const data={dir:$('#f-dir').value,cat:$('#f-cat').value,name,amount,currency:$('#f-cur').value,
    reason:$('#f-reason').value.trim(),date:$('#f-date').value||today(),due:$('#f-due').value||'',
    duration:$('#f-duration').value.trim(),note:$('#f-note').value.trim()};
  if(id)Object.assign(S.debts.find(x=>x.id===id),data);
  else S.debts.push({id:uid(),payments:[],...data});
  save();closeSheet();render();
}
function delDebt(id){if(readOnlyGuard())return;if(confirm('حذف هذا السجل وتسديداته نهائياً؟')){S.debts=S.debts.filter(x=>x.id!==id);save();render();}}
function payForm(id){
  if(readOnlyGuard())return;
  const d=S.debts.find(x=>x.id===id);
  openSheet(`<h3>تسديد — ${esc(d.name)}</h3>
  <p style="color:var(--muted);margin:0">المبلغ ${fmt(d.amount,d.currency)}، سُدّد ${fmt(debtPaid(d),d.currency)}، الباقي <b>${fmt(debtLeft(d),d.currency)}</b></p>
  <label>مبلغ التسديد</label><input id="f-pay" type="number" inputmode="decimal" min="0" step="any" value="${debtLeft(d)}" oninput="updConv('f-pay',null,'${d.currency}')">
  <div id="conv-hint" class="convhint"></div>
  <label>التاريخ</label><input id="f-paydate" type="date" value="${today()}">
  <label>ملاحظة (اختياري)</label><input id="f-paynote">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="savePay('${id}')">تسجيل التسديد</button></div>
  ${(d.payments||[]).length?`<div class="sect">التسديدات السابقة</div>`+d.payments.map((p,i)=>`<div class="row"><div class="grow"><div class="t">${fmt(p.amount,d.currency)}</div><div class="s">${fmtDate(p.date)}${p.note?' — '+esc(p.note):''}</div></div>
  <button class="iconbtn" onclick="delPay('${id}',${i})">🗑️</button></div>`).join(''):''}`);
  updConv('f-pay',null,d.currency);
}
function savePay(id){
  if(readOnlyGuard())return;
  const d=S.debts.find(x=>x.id===id),amount=parseFloat($('#f-pay').value);
  if(!(amount>0)){alert('اكتب مبلغ تسديد صحيحاً.');return;}
  d.payments=d.payments||[];
  d.payments.push({amount,date:$('#f-paydate').value||today(),note:$('#f-paynote').value.trim()});
  save();closeSheet();render();
}
function delPay(id,i){if(readOnlyGuard())return;const d=S.debts.find(x=>x.id===id);d.payments.splice(i,1);save();payForm(id);}

/* ---------- النسخ الاحتياطي ---------- */
function viewBackup(){
  return `${backBtn()}<h2 class="page">💾 النسخ الاحتياطي والتصدير</h2>
  <div class="alert green">بيانات الصندوق متزامنة: أمين الصندوق يسجّل، والراعي والراعي المساعد يطّلعان على النسخة نفسها.
  النسخة الاحتياطية تبقى أماناً إضافياً، اعملها من وقت لوقت واحفظها بمكان آمن.</div>
  <button class="addbtn" onclick="exportJSON()">⬇️ تنزيل نسخة احتياطية (ملف)</button>
  ${canWrite()?`<label>استيراد نسخة احتياطية إلى النسخة المتزامنة</label>
  <input type="file" accept=".json,application/json" onchange="importJSON(this)">
  <p style="color:var(--muted);font-size:13.5px">الاستيراد يستبدل بيانات الصندوق المتزامنة ببيانات الملف، ويراه الراعي والمساعد فوراً.</p>`:''}
  <button class="addbtn" onclick="exportCSV()">⬇️ تصدير الوارد والمصروف ودائن ومدين (جدول CSV)</button>
  <div class="totals"><div class="line"><span>سجلات الوارد</span><b>${S.tx.filter(t=>t.type==='in').length}</b></div>
  <div class="line"><span>سجلات المصروف</span><b>${S.tx.filter(t=>t.type==='out').length}</b></div>
  <div class="line"><span>دائن ومدين</span><b>${S.debts.length}</b></div>
  <div class="line"><span>الصافي الحالي</span><b>${netText(netMap(sumsBy(allTx('in')),sumsBy(allTx('out'))))}</b></div></div>`;
}
function download(name,text,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type:type||'application/json'}));
  a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function exportJSON(){download('church-treasurer-backup-'+today()+'.json',JSON.stringify(S,null,1));}
function importJSON(input){
  if(readOnlyGuard())return;
  const f=input.files&&input.files[0];if(!f)return;
  f.text().then(t=>{
    let data;try{data=JSON.parse(t);}catch(e){alert('هذا الملف ليس نسخة احتياطية صحيحة.');return;}
    if(!data||!Array.isArray(data.tx)||!Array.isArray(data.debts)){alert('هذا الملف ليس نسخة احتياطية من صندوق الكنيسة.');return;}
    if(!confirm('استيراد النسخة سيستبدل بيانات الصندوق المتزامنة الحالية ويراه الراعي والمساعد. متأكد؟'))return;
    S=Object.assign(seed(),data);
    ['incomeCats','expenseCats','debtCats'].forEach(k=>{if(!Array.isArray(S[k]))S[k]=seed()[k];});
    if(!S.usd||!(+S.usd.buy>0&&+S.usd.sell>0))S.usd=null;
    save();go('home');alert('تم الاستيراد بنجاح ✓');
  });
}
function exportCSV(){
  const rows=[['النوع','القسم','الاسم','السبب','المبلغ','العملة','التاريخ','ملاحظات']];
  S.tx.slice().sort((a,b)=>a.date<b.date?-1:1).forEach(t=>rows.push([t.type==='in'?'وارد':'مصروف',t.cat,t.name||'',t.reason||'',t.amount,CUR[t.currency]||t.currency,t.date,t.note||'']));
  S.debts.slice().sort((a,b)=>a.date<b.date?-1:1).forEach(d=>rows.push([d.dir==='mine'?'للكنيسة (مدين للكنيسة)':'على الكنيسة (دائن على الكنيسة)',d.cat||'',d.name,d.reason||'',d.amount,CUR[d.currency]||d.currency,d.date,
    'الاستحقاق: '+(d.due||'—')+' | سُدّد: '+debtPaid(d)+' | الباقي: '+debtLeft(d)+(d.note?' | '+d.note:'')]));
  const csv='\ufeff'+rows.map(r=>r.map(c=>'"'+String(c).replace(/"/g,'""')+'"').join(',')).join('\n');
  download('church-treasurer-'+today()+'.csv',csv,'text/csv;charset=utf-8');
}

/* ---------- النافذة ---------- */
function openSheet(html){$('#sheet').innerHTML=html;$('#modal').classList.add('open');}
function closeSheet(){$('#modal').classList.remove('open');}
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeSheet();});

boot();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js')
  .then(r=>r.update()).catch(()=>{});
/* مزامنة: رفع التعديلات المعلّقة وجلب أحدث نسخة عند العودة ورجوع الاتصال وكل دقيقة */
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState!=='visible'||navigator.onLine===false)return;
  if(pendingSync)pushState();else refreshFromServer(false);
  if(ME&&Date.now()-usdLastTry>5*60*1000)fetchUsd();
});
window.addEventListener('online',()=>{
  if(pendingSync)pushState();else refreshFromServer(false);
  if(ME&&Date.now()-usdLastTry>60*1000)fetchUsd();
});
setInterval(()=>{if(ME&&navigator.onLine!==false&&document.visibilityState==='visible'){
  if(pendingSync)pushState();else refreshFromServer(false);}},60000);
