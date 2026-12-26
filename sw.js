const CACHE='church-treasurer-v6';
const FILES=['./','index.html','app.js','supabase.js','manifest.webmanifest','icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  /* طلبات الخادم (Supabase) وسعر الدولار وكل ما هو خارجي أو غير GET
     تمرّ مباشرة إلى الشبكة ولا يتدخل فيها العامل إطلاقاً */
  if(e.request.method!=='GET')return;
  if(new URL(e.request.url).origin!==self.location.origin)return;
  /* ملفات التطبيق: الشبكة أولاً حتى يصل كل تحديث فوراً، والذاكرة عند انقطاع الاتصال */
  e.respondWith(
    fetch(e.request).then(res=>{
      if(res.ok){const copy=res.clone();
        caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{});}
      return res;
    }).catch(()=>caches.match(e.request,{ignoreSearch:true}))
  );
});
