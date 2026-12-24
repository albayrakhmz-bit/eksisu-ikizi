// Uygulamanın kendi dosyalarını telefonda saklar, böylece internet yokken de açılır.
// Dosyalardan birini değiştirirseniz SURUM sayısını artırın.
const SURUM='eksisu-5',DOSYA=['./','index.html','stil.css','veri.js','cografya.js','uygulama.js','koruma.js','sayac.html','sayac.js','k-arazi.png','k-su.png','k-egim.png','k-yukselti.png','k-kil.png','k-metan.png','manifest.webmanifest','ikon-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(SURUM).then(c=>c.addAll(DOSYA)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(a=>a.startsWith('eksisu-')&&a!==SURUM).map(a=>caches.delete(a)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET')return;
  const kendi=u.origin===location.origin,kutuphane=/(^|\.)(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname);
  if(!kendi&&!kutuphane)return; // canlı veri ve harita karoları her zaman internetten gelir
  e.respondWith((async()=>{const c=await caches.open(SURUM),v=await c.match(e.request,{ignoreSearch:kendi});
    const ag=fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r});
    if(kendi)return ag.catch(()=>v||c.match('index.html'));           // kendi dosyaları: önce internet, yoksa kayıt
    if(v)return v;return ag})());
});
