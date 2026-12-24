const CACHE='church-treasurer-v3';
const FILES=['./','index.html','app.js','manifest.webmanifest','icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  /* طلبات سعر الدولار الخارجية تمرّ مباشرة ولا تُخزَّن */
  if(new URL(e.request.url).origin!==self.location.origin)return; /* يشمل Supabase وسعر الدولار: تمرّ مباشرة */
  if(e.request.method!=='GET')return;
  /* ملفات التطبيق: الشبكة أولاً حتى يصل كل تحديث فوراً، والذاكرة عند انقطاع الاتصال */
  e.respondWith(
    fetch(e.request).then(res=>{
      const copy=res.clone();
      caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{});
      return res;
    }).catch(()=>caches.match(e.request,{ignoreSearch:true}))
  );
});
