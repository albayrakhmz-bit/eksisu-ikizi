'use strict';
// EKŞİSU SAZLIĞI DİJİTAL İKİZİ: MOBİL UYGULAMA
// Döngü: canlı hava + son uydu görüntüsü -> her hücrenin puanı -> risk haritası -> 7 günlük tahmin
// Bölümler: 1 yardımcılar, 2 veri alma, 3 model, 4 harita, 5 sayfalar, 6 başlatma

// ---------- 1. YARDIMCILAR ----------
const $=i=>document.getElementById(i), GUN=864e5;
const tr=(n,d=0)=>{const s=n.toLocaleString('tr-TR',{minimumFractionDigits:d,maximumFractionDigits:d});return/[1-9]/.test(s)?s.replace('-','−'):s.replace('-','')};
const kacir=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const depo={al(k,v=null){try{const x=localStorage.getItem('eksisu-m-'+k);return x==null?v:JSON.parse(x)}catch{return v}},yaz(k,v){try{localStorage.setItem('eksisu-m-'+k,JSON.stringify(v))}catch{}}};
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const gunden=t=>new Date(t+'T12:00'), yilGunu=t=>{const d=gunden(t);return Math.round((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(d.getFullYear(),0,0))/GUN)};
const gunFark=(a,b)=>Math.round((gunden(b)-gunden(a))/GUN);
const tarihAd=(t,o={day:'numeric',month:'long'})=>gunden(t).toLocaleDateString('tr-TR',o);
const bugun=()=>iso(new Date);
async function getir(u,sn=30){const d=new AbortController,s=setTimeout(()=>d.abort(),sn*1e3);try{const r=await fetch(u,{signal:d.signal});if(!r.ok)throw Error('Sunucu yanıtı '+r.status);return r}finally{clearTimeout(s)}}
// 10 metrelik piksel <-> enlem, boylam
const enBoy=(x,y)=>[KONUM[0]+x*KONUM[2]+y*KONUM[4],KONUM[1]+x*KONUM[3]+y*KONUM[5]];
const piksel=(la,lo)=>{const a=la-KONUM[0],b=lo-KONUM[1],d=KONUM[2]*KONUM[5]-KONUM[4]*KONUM[3];return[(a*KONUM[5]-b*KONUM[4])/d,(b*KONUM[2]-a*KONUM[3])/d]};
const BOLGE=['Seyrek bitkili alan','Sazlık içi','Nemli kenar ve kaynak çevresi'],SINIF=['','Düşük','Orta','Yüksek'],RENK=['','#8cc084','#f3b73b','#c22f2a'],YANGIN=['','Düşük','Orta','Yüksek'];

// ---------- 2. VERİ ALMA ----------
const HAVA_ALAN='temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,snow_depth',YER='latitude=39.7196&longitude=39.6217&timezone=Europe%2FIstanbul';
let hava=depo.al('hava'),istasyon=null,maket=null,sayac=null,cevrimici=false;
async function havaAl(){
  const j=await(await getir(`https://api.open-meteo.com/v1/forecast?${YER}&current=${HAVA_ALAN}&hourly=${HAVA_ALAN}&daily=et0_fao_evapotranspiration&past_days=2&forecast_days=8`)).json();
  hava={an:Date.now(),simdi:j.current,saat:j.hourly,gunluk:j.daily};depo.yaz('hava',hava);
}
// Saatlik tablodan bir anın koşulları: sıcaklık, nem, son 24 saatin yağışı, kar
function kosul(saat,zaman){
  const i=saat.time.indexOf(zaman);if(i<0||saat.temperature_2m[i]==null)return null;
  let y=0;for(let k=Math.max(0,i-23);k<=i;k++)y+=saat.precipitation[k]||0;
  return{T:saat.temperature_2m[i],N:saat.relative_humidity_2m[i],R:saat.wind_speed_10m[i],Y:saat.wind_direction_10m?.[i],yagis:y,kar:saat.snow_depth[i]||0,kaynak:'Open-Meteo'};
}
function simdikiHava(){
  if(!hava)return null;const s=hava.simdi,k=kosul(hava.saat,s.time.slice(0,13)+':00');if(!k)return null;
  const o={...k,T:s.temperature_2m,N:s.relative_humidity_2m,R:s.wind_speed_10m,Y:s.wind_direction_10m,kar:s.snow_depth||0,an:s.time};
  if(istasyon&&istasyon.yeni){o.T=istasyon.T;o.N=istasyon.N;o.kaynak='Okul istasyonu';if(istasyon.yagis!=null)o.yagis=istasyon.yagis}
  return o;
}
const gecmisHava=new Map;
async function gunHavasi(t){ // geçmiş bir günün 13.00 koşulları
  if(gecmisHava.has(t))return gecmisHava.get(t);
  const once=iso(new Date(+gunden(t)-GUN)),yakin=gunFark(t,bugun())<60,kok=yakin?'https://api.open-meteo.com/v1/forecast':'https://archive-api.open-meteo.com/v1/archive';
  const j=await(await getir(`${kok}?${YER}&start_date=${once}&end_date=${t}&hourly=${HAVA_ALAN}`)).json(),k=kosul(j.hourly,t+'T13:00');gecmisHava.set(t,k);return k;
}
// ThingSpeak: istasyon alanları 1 sıcaklık, 2 nem, 3 basınç, 4 yağış; maket alanları 1 nem A, 2 nem B, 3 tahmin B
async function kanalAl(no,adet){return(await(await getir(`https://api.thingspeak.com/channels/${no}/feeds.json?results=${adet}`,15)).json()).feeds||[]}
const sayi=v=>{const n=v==null||v===''?NaN:Number(v);return Number.isFinite(n)?n:null};
async function kanallariAl(){
  const i=depo.al('kanal-ist',''),m=depo.al('kanal-mak',''),y=depo.al('kanal-say','');istasyon=maket=sayac=null;
  // Hayvan sayacı kanalı: 1. alan, son gönderimden bu yana çizgiyi geçen hayvan sayısı
  if(y)try{const g=new Map;for(const q of await kanalAl(y,8000)){const n=sayi(q.field1);if(n!=null){const t=iso(new Date(q.created_at));g.set(t,(g.get(t)||0)+n)}}sayac={gunler:[...g].slice(-7)}}catch{sayac={hata:'Sayaç kanalına ulaşılamadı.'}}
  if(i)try{const f=await kanalAl(i,200),s=[...f].reverse().find(q=>sayi(q.field1)!=null&&sayi(q.field2)!=null);
    if(!s)istasyon={hata:'Kanalda sıcaklık ve nem ölçümü yok.'};
    else{const an=+new Date(s.created_at),son=f.filter(q=>+new Date(q.created_at)>an-GUN);istasyon={an,T:+s.field1,N:+s.field2,P:sayi(s.field3),yagis:son.some(q=>sayi(q.field4)!=null)&&+new Date(f[0].created_at)<=an-GUN*.95?son.reduce((a,q)=>a+(sayi(q.field4)||0),0):null,makul:+s.field1>-45&&+s.field1<55&&+s.field2>=0&&+s.field2<=100};istasyon.yeni=istasyon.makul&&Date.now()-an<36e5}
  }catch{istasyon={hata:'İstasyon kanalına ulaşılamadı.'}}
  if(m)try{const f=await kanalAl(m,60),s=[...f].reverse().find(q=>sayi(q.field1)!=null||sayi(q.field2)!=null);maket=s?{an:+new Date(s.created_at),A:sayi(s.field1),B:sayi(s.field2),tahmin:sayi(s.field3)}:{hata:'Kanalda ölçüm yok.'}}catch{maket={hata:'Maket kanalına ulaşılamadı.'}}
}

// Uydu: görüntüyü telefonda işler. NDMI = (B08 - B11) / (B08 + B11), bulut ve kar piksellerini atar, hücre ortalamasını alır.
const PC='https://planetarycomputer.microsoft.com/api/';
let sahneler=[...SAHNE,...depo.al('sahneler',[])];
const uygunGun=t=>{const g=yilGunu(t);return g>=75&&g<=325}; // mevsim normali yalnızca bu günler için var
const ICERDE=(()=>{const p=SINIR_PX.split(' ').map(q=>q.split(',').map(Number)),m=new Uint8Array(180*190);for(let r=0;r<190;r++)for(let c=0;c<180;c++){const x=c*2+1,y=r*2+1;let ic=0;for(let i=0,j=p.length-1;i<p.length;j=i++)if((p[i][1]>y)!==(p[j][1]>y)&&x<(p[j][0]-p[i][0])*(y-p[i][1])/(p[j][1]-p[i][1])+p[i][0])ic^=1;m[r*180+c]=ic}return m})();
try{for(const k of Object.keys(localStorage))if(/^eksisu-m-h-/.test(k))localStorage.removeItem(k)}catch{} // eski sınırın (340 hücre) kayıtlarını siler
const uyduBellek=new Map;
async function uyduHucre([t,id,kayma]){
  if(uyduBellek.has(t))return uyduBellek.get(t);
  let v=depo.al('h440-'+t);
  if(!v){
    const b=await(await getir(`${PC}data/v1/item/bbox/551500,4394900,555100,4398700/180x190.npy?collection=sentinel-2-l2a&item=${id}&assets=B08&assets=B11&assets=SCL&coord_crs=epsg:32637&dst_crs=epsg:32637&resampling=nearest`,60)).arrayBuffer();
    const bas=10+new DataView(b).getUint16(8,true),n=180*190;if(b.byteLength<bas+n*8)throw Error('Uydu dosyası eksik geldi.');
    const d=new Uint16Array(b.slice(bas)),of=kayma?1000:0;
    v=HUCRE.map(h=>{let s=0,k=0,tum=0;for(let a=0;a<5;a++)for(let c=0;c<5;c++){const i=(h[2]/2+a)*180+h[1]/2+c;if(!ICERDE[i])continue;tum++;const scl=d[2*n+i];if(!d[3*n+i]||![2,4,5,6,7].includes(scl))continue;const ni=Math.max(1,d[i]-of),sw=Math.max(1,d[n+i]-of);s+=(ni-sw)/(ni+sw);k++}return k*2>=tum&&k?Math.round(s/k*1000):null});
    depo.yaz('h440-'+t,v);
  }
  uyduBellek.set(t,v);return v;
}
// Verilen tarihten önceki en yeni kullanılabilir görüntü
async function uyduSec(t){
  const a=sahneler.filter(s=>s[0]<=t&&uygunGun(s[0])).sort((a,b)=>a[0]<b[0]?1:-1).slice(0,4);let hata=null;
  for(const s of a){try{const v=await uyduHucre(s);if(v.filter(q=>q!=null).length>=HUCRE.length/2)return{tarih:s[0],id:s[1],kayma:s[2],v}}catch(e){hata=e}}
  if(hata)throw hata;return null;
}
async function yeniSahneAra(){
  const son=sahneler.reduce((a,s)=>s[0]>a?s[0]:a,''),bas=iso(new Date(+gunden(son)+GUN));if(bas>bugun())return;
  const j=await(await getir(`${PC}stac/v1/collections/sentinel-2-l2a/items?bbox=39.600,39.702,39.643,39.737&datetime=${bas}T00:00:00Z/${bugun()}T23:59:59Z&limit=1000`,60)).json(),ek=new Map;
  for(const s of j.features){const p=s.properties,t=p.datetime.slice(0,10);if(s.id.includes('_T37SED_')&&p['eo:cloud_cover']<40&&p['s2:nodata_pixel_percentage']<60&&uygunGun(t))ek.set(t,[t,s.id,parseFloat(p['s2:processing_baseline'])>=4?1:0])}
  const iyi=[];for(const s of ek.values()){const v=await uyduHucre(s);if(v.filter(q=>q!=null).length>=HUCRE.length/2)iyi.push(s)}
  if(iyi.length){depo.yaz('sahneler',[...depo.al('sahneler',[]),...iyi]);sahneler.push(...iyi)}
  depo.yaz('sahne-arama',Date.now());
}

// ---------- 3. MODEL ----------
const normal=(i,g)=>{const x=Math.min(25,Math.max(0,(g-75)/10)),a=Math.min(24,Math.floor(x)),n=NORMAL[i];return(n[a]+(n[a+1]-n[a])*(x-a))/1000};
const KALAN=.98; // mevsim normalinden sapmanın bir günde kalan payı (2017-2026 verisinden)
const senaryo={T:0,N:0,K:0,P:0},senaryoVar=()=>senaryo.T||senaryo.N||senaryo.K||senaryo.P;
// Angström indeksi: küçüldükçe yangın tehlikesi artar
function yangin(h){
  if(!h)return{puan:1,neden:'Hava verisi yok'};
  const i=h.N/20+(27-h.T)/10;
  if(h.kar>=.01)return{puan:1,i,neden:'Kar örtüsü var'};
  if(h.yagis>=5)return{puan:1,i,neden:`Son 24 saatte ${tr(h.yagis,1)} mm yağış`};
  return{puan:i<2?3:i<2.5?2:1,i,neden:`Angström indeksi ${tr(i,1)}`};
}
// Sürü yolları: köylüden, çobandan veya kurumdan öğrenilip haritada çizilir. Yola yakın hücrenin insan baskısı puanı yükselir.
// 100 m ve 250 m sınırları varsayımdır. Kış yolu Kasım-Nisan, yaz yolu Mayıs-Ekim arasında geçerlidir.
let suruYol=depo.al('suru-yol',[]),suruAcik=depo.al('suru-acik',true);const suruBellek=new Map,MEVSIM={kis:'Kış (Kasım–Nisan)',yaz:'Yaz (Mayıs–Ekim)',hep:'Bütün yıl'};
const mevsimde=(m,t)=>{const a=+t.slice(5,7);return m==='hep'||(m==='kis')===(a>=11||a<=4)};
function yolUzak(y){ // her hücre ortasının yola uzaklığı (metre)
  if(!suruBellek.has(y)){const p=y.yol.map(q=>piksel(...q));suruBellek.set(y,HUCRE.map(c=>{const x=c[1]+5,z=c[2]+5;let e=Infinity;for(let i=1;i<p.length;i++){const[ax,az]=p[i-1],dx=p[i][0]-ax,dz=p[i][1]-az,u=Math.min(1,Math.max(0,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));e=Math.min(e,Math.hypot(ax+u*dx-x,az+u*dz-z))}return e*10}))}
  return suruBellek.get(y)}
const suruUzak=(i,t)=>suruAcik?suruYol.reduce((e,y)=>mevsimde(y.mevsim,t)?Math.min(e,yolUzak(y)[i]):e,Infinity):Infinity;
function hesapla(h,uydu,t,sen=senaryo){
  const hs=h&&{...h,T:h.T+sen.T,N:Math.max(5,h.N-sen.N),...(sen.T>0?{kar:h.T+sen.T>5?0:h.kar}:{})},y=yangin(hs),alan=[0,0,0,0];let kuru=0,bulut=0;
  const kalan=uydu?KALAN**Math.max(0,gunFark(uydu.tarih,t)):0,g=yilGunu(t),gu=uydu?yilGunu(uydu.tarih):0;
  const hucre=HUCRE.map((c,i)=>{
    const olcum=uydu?uydu.v[i]:null;if(olcum==null)bulut++;
    const sapma=(olcum==null?0:(olcum/1000-normal(i,gu))*kalan)-sen.K,k=sapma<=-.08?3:sapma<=-.03?2:1,su=suruUzak(i,t),p=Math.min(3,Math.max(1,Math.max(c[7],su<=100?3:su<=250?2:1)+sen.P)),has=c[4]+1;
    const risk=(k+c[6]+p+y.puan)/4*has,sinif=risk>=6-1e-9?3:risk>=3-1e-9?2:1;alan[sinif]+=c[3];if(k>1)kuru+=c[3];
    return{k,b:c[6],p,su,y:y.puan,has,risk,sinif,sapma,ndmi:normal(i,g)+sapma,bulut:olcum==null};
  });
  return{hucre,alan,kuru,bulut,yangin:y,hava:hs};
}

// ---------- 4. HARİTA ----------
let cizim=null,secim={tur:'simdi',tarih:bugun()},sonuc=null,uydu=null,tema='risk',altlik='harita',seciliHucre=-1,istek=0;
const hr=L.map('harita',{zoomControl:false,zoomSnap:.25,minZoom:12,maxZoom:18,maxBounds:[[39.66,39.53],[39.78,39.71]]}).fitBounds(L.latLngBounds(KATMAN.sinir[0]),{paddingTopLeft:[14,20],paddingBottomRight:[14,76]});
new ResizeObserver(()=>hr.invalidateSize({pan:false})).observe($('harita'));
hr.attributionControl.setPrefix('Leaflet');L.control.scale({imperial:false}).addTo(hr);
const ciz=L.canvas({padding:.4});
let altKatman=null,altAnahtar='';
function altlikKur(){
  const a=altlik==='harita'?'harita':altlik+(uydu?uydu.id:'');if(a===altAnahtar)return;altAnahtar=a;if(altKatman)altKatman.remove();altKatman=null;
  if(altlik==='harita')altKatman=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap katkıcıları'});
  else if(uydu){const e=altlik==='uydu'?'assets=visual':`assets=B08&assets=B11&asset_as_band=true&expression=${encodeURIComponent(`(B08-B11)/(B08+B11-${uydu.kayma?2000:0})`)}&rescale=-0.1,0.4&colormap_name=brbg`;
    altKatman=L.tileLayer(`${PC}data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@1x?collection=sentinel-2-l2a&item=${uydu.id}&${e}`,{maxZoom:18,maxNativeZoom:15,attribution:'Copernicus Sentinel-2, '+tarihAd(uydu.tarih,{day:'numeric',month:'short',year:'numeric'})})}
  if(altKatman)altKatman.addTo(hr).bringToBack();
}
const kareler=HUCRE.map((h,i)=>L.polygon([enBoy(h[1],h[2]),enBoy(h[1]+10,h[2]),enBoy(h[1]+10,h[2]+10),enBoy(h[1],h[2]+10)],{renderer:ciz,weight:.6,color:'#fff',opacity:.5,fillOpacity:.68}).on('click',()=>{if(cizim)return;hucreAc(i);gorunurYap(i)}));
const hucreGrup=L.layerGroup(kareler).addTo(hr);
const cizgi=(ad,renk,o={})=>L.layerGroup(KATMAN[ad].map(p=>(o.dolgu?L.polygon:L.polyline)(p,{renderer:ciz,color:renk,weight:2,interactive:false,fillOpacity:.35,...o})));
const VEKTOR={sinir:['Bataklık sınırı',cizgi('sinir','#123a3c',{weight:3}),1],gol:['Kaynak göletleri',cizgi('gol','#1f78b4',{dolgu:1,fillOpacity:.8}),1],su:['Kanal ve dereler',cizgi('su','#1f78b4'),1],yol:['Yollar',cizgi('yol','#5b3a1e',{weight:2.5}),0],mesire:['Mesire alanı',cizgi('mesire','#7a4fa3',{dolgu:1}),0],yerlesim:['Yerleşim',cizgi('yerlesim','#7d7d7d',{dolgu:1}),0],gozlem:['Gözlemler',L.layerGroup(),1]};
for(const k in VEKTOR)if(VEKTOR[k][2])VEKTOR[k][1].addTo(hr);
// Coğrafi yapı: hazır harita resimleri (k-*.png), hepsi aynı çerçevede
const YON=['kuzey','kuzeydoğu','doğu','güneydoğu','güney','güneybatı','batı','kuzeybatı'],yonAd=d=>YON[Math.floor(((d+22.5)%360)/45)],KISA={K:0,KD:1,D:2,GD:3,G:4,GB:5,B:6,KB:7};
const COG={arazi:{ad:'Arazi örtüsü',l:[['#2c7a3d','Kamışlık'],['#a9d06c','Sulak çayır'],['#dfd88f','Kuru çayır'],['#b7a48f','Islak, çamurlu zemin'],['#faf6ea','Tuzlu düzlük'],['#1c68ae','Su'],['#86c5e8','Mevsimlik su'],['#c0935a','Tepe']],n:'2024–2026 arasındaki dokuz uydu görüntüsünden çıkarıldı, sahada doğrulanmadı. Renksiz yerler tarla, yerleşim ve dağdır.'},
  su:{ad:'Su ve ıslaklık',l:[['#08519c','Açık su'],['#4fa3dc','Zaman zaman su görülüyor'],['#9fd3c7','Çoğu zaman ıslak'],['#eadfb8','Su görülmedi']],n:'2024–2026 arasındaki 24 uydu görüntüsünden. Uydu, kamışın altında kalan suyu göremez. Renksiz yerler hesaba katılmadı.'},
  egim:{ad:'Eğim',l:[['#f3f1e4','%0'],['#dfa164','%6'],['#7a2e1e','%12 ve üstü']],n:'Copernicus yükseklik modelinden. Model kamış ve binaların tepesini ölçer.'},
  yukselti:{ad:'Yükselti',l:[['#3f7f6b','1135 m'],['#efe0a8','1185 m'],['#8a5f3e','1235 m ve üstü']],n:'Copernicus yükseklik modeli, 30 m.'},
  kil:{ad:'Toprakta kil oranı',l:[['#f6e7c8','%24'],['#c98f55','%32'],['#6e3f22','%40']],n:'SoilGrids küresel toprak modeli, 250 m. Sazlıkta ölçüm değildir. Boş yerlerde veri yok.'},
  metan:{ad:'Metan oluşma olasılığı',l:[['#efe6f2','Düşük'],['#b48ac9','Orta'],['#6a2c91','Yüksek']],n:'Metan ölçümü değildir. Suyla kaplı veya sürekli ıslak yerlerde metan oluşabileceği varsayılarak hesaplandı.'}};
let cog='yok',cogKatman=null;hr.createPane('cog').style.zIndex=250;
function cogKur(){if(cogKatman)cogKatman.remove();cogKatman=cog==='yok'?null:L.imageOverlay(`k-${cog}.png`,KATMAN_SINIR,{pane:'cog',opacity:.8,attribution:cog==='arazi'||cog==='su'||cog==='metan'?'Copernicus Sentinel-2':cog==='kil'?'SoilGrids, ISRIC':'© DLR, Airbus (Copernicus DEM)'}).addTo(hr)}
const ok=(d,r,b=26)=>L.divIcon({className:'ok',iconSize:[b,b],html:`<svg viewBox="0 0 24 24" style="transform:rotate(${d}deg)"><path d="M12 2l6 8h-4v12h-4V10H6z" fill="${r}" stroke="#fff" stroke-width="1.3"/></svg>`});
VEKTOR.koruma=['Kesin korunacak alan',L.layerGroup(KORUMA.map(p=>L.polygon(p,{renderer:ciz,color:'#b3261e',weight:2.5,dashArray:'7 5',fill:false,interactive:false}))),1];
VEKTOR.akis=['Su akış yönü (açık oklar eğimden tahmin)',L.layerGroup([...KATMAN.su.flatMap(p=>{let u=0;const s=[];for(let i=1;i<p.length;i++){const d=hr.distance(p[i-1],p[i]);u+=d;if(u>700||(i===p.length-1&&!s.length&&u>200)){u=0;const a=(Math.atan2((p[i][1]-p[i-1][1])*Math.cos(39.72*Math.PI/180),p[i][0]-p[i-1][0])*180/Math.PI+360)%360;s.push(L.marker(p[i],{icon:ok(a,'#1f78b4'),interactive:false,keyboard:false}))}}return s}),...OKLAR.map(o=>L.marker([o[0],o[1]],{icon:ok(o[2],'#6fb7e0',20),interactive:false,keyboard:false}))]),0];
VEKTOR.patika=['Patika ve toprak yollar',cizgi('patika','#c2571a',{weight:2.5,dashArray:'4 4'}),0];
VEKTOR.kamera=['Hayvan sayacı için aday yerler',L.layerGroup(KAMERA.map(p=>L.circleMarker(p,{renderer:ciz,radius:8,color:'#fff',weight:2,fillColor:'#7b2d8b',fillOpacity:1}).bindPopup('Yol burada kanalı kesiyor, sürüler buradan geçebilir. Haritadan çıkarılmış bir tahmindir. Kamera koymak için DKMP izni gerekir.'))),0];
VEKTOR.suru=['Çizdiğim sürü yolları',L.layerGroup(),1];VEKTOR.suru[1].addTo(hr);
VEKTOR.koruma[1].addTo(hr);
const ruzgarKutu=L.control({position:'topleft'});ruzgarKutu.onAdd=()=>{const d=L.DomUtil.create('div','ruzgar');d.id='ruzgar';return d};ruzgarKutu.addTo(hr);
function ruzgarYaz(){const h=sonuc&&sonuc.hava,e=$('ruzgar');e.hidden=!h||h.Y==null;if(!e.hidden)e.innerHTML=`<svg viewBox="0 0 24 24" style="transform:rotate(${(h.Y+180)%360}deg)" aria-hidden="true"><path d="M12 2l6 8h-4v12h-4V10H6z" fill="currentColor"/></svg><span>Rüzgâr ${YON[Math.floor(((h.Y+22.5)%360)/45)]}dan, ${tr(h.R)} km/sa</span>`.replace('kuzeydan','kuzeyden').replace('güneydan','güneyden')}
const cerceve=L.polygon([[0,0]],{renderer:ciz,color:'#10292a',weight:3.5,fill:false,interactive:false});

const karisim=(a,b,t)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.substr(i,2),16)*(1-t)+parseInt(b.substr(i,2),16)*t).toString(16).padStart(2,'0')).join('');
const olcek=(l,t)=>{t=Math.min(1,Math.max(0,t))*(l.length-1);const i=Math.min(l.length-2,Math.floor(t));return karisim(l[i],l[i+1],t-i)};
const R_SAPMA=['#8c510a','#d8b365','#f2f2ee','#5ab4ac','#01665e'],R_NEM=['#f6ecd0','#9fcf9f','#1b6b4f'],R_YUK=['#e8f0d8','#c9a66b','#6b4226'];
const pu=k=>({v:h=>h[k],r:v=>RENK[v],puan:1});
const TEMA={
  risk:{ad:'Canlı risk',v:h=>h.sinif,r:v=>RENK[v],puan:1},
  sapma:{ad:'Normalden nem farkı',v:h=>h.sapma,r:v=>olcek(R_SAPMA,(v+.12)/.24),sk:R_SAPMA,uc:['0,12 kuru','normal','0,12 nemli']},
  ndmi:{ad:'Bitki nemi (NDMI)',v:h=>h.ndmi,r:v=>olcek(R_NEM,(v+.1)/.5),sk:R_NEM,uc:['−0,1','','0,4']},
  k:{ad:'Kuraklık puanı',...pu('k')},b:{ad:'Bitki puanı',...pu('b')},p:{ad:'İnsan baskısı puanı',...pu('p')},has:{ad:'Hassasiyet',...pu('has')},
  yuk:{ad:'Yükseklik',v:(h,i)=>YUKSEKLIK[i],r:v=>olcek(R_YUK,(v-1142)/20),sk:R_YUK,uc:['1142 m','','1162 m']},
  yok:{ad:'Yalnızca altlık'}};
const nokta=(r,t)=>`<span><i style="background:${r}"></i>${t}</span>`;
function boya(){
  if(!sonuc)return;const t=TEMA[tema];
  if(tema==='yok')hucreGrup.remove();else{hucreGrup.addTo(hr);sonuc.hucre.forEach((h,i)=>kareler[i].setStyle({fillColor:t.r(t.v(h,i)),fillOpacity:cog==='yok'?.68:0,opacity:cog==='yok'?.5:.18}))}
  for(const k in VEKTOR)if(hr.hasLayer(VEKTOR[k][1])&&VEKTOR[k][1].eachLayer)VEKTOR[k][1].eachLayer(l=>l.bringToFront&&l.bringToFront());
  if(seciliHucre>=0)cerceve.bringToFront();
  altlikKur();
  const a=sonuc.alan,ne=secim.tur==='simdi'?'Şu an':secim.tur==='tahmin'?tarihAd(secim.tarih,{weekday:'long'})+' günü':tarihAd(secim.tarih,{day:'numeric',month:'long',year:'numeric'})+':';
  $('ozet').textContent=`${senaryoVar()?'Senaryoda':ne} ${tr(a[3])} hektar yüksek riskli`;
  [...$('cubuk').children].forEach((e,i)=>e.style.flexGrow=Math.max(.5,a[3-i]));
  $('lejant').innerHTML=tema==='yok'&&altlik==='ndmi'?'<span>Bitki nemi:</span>'+nokta('#543005','−0,1')+nokta('#f4f5f5','0,15')+nokta('#003c30','0,4'):tema==='risk'||tema==='yok'?[3,2,1].map(v=>nokta(RENK[v],`${SINIF[v]} ${tr(a[v])} ha`)).join(''):t.puan?`<span>${t.ad}:</span>`+[3,2,1].map(v=>nokta(RENK[v],v)).join(''):`<span>${t.ad}:</span>`+nokta(t.sk[0],t.uc[0])+(t.uc[1]?nokta(t.sk[2],t.uc[1]):'')+nokta(t.sk[t.sk.length-1],t.uc[2]);
  if(cog!=='yok')$('lejant').innerHTML=`<span>${COG[cog].ad}:</span>`+COG[cog].l.map(x=>nokta(...x)).join('');ruzgarYaz();
  $('senaryoNot').hidden=!senaryoVar();
}

// Seçilen zaman için veriyi toplar ve ikizi yeniden çalıştırır
async function yenile(){
  const no=++istek,s=secim;let h=null,u=uydu;
  try{h=s.tur==='simdi'?simdikiHava():s.tur==='tahmin'?hava&&kosul(hava.saat,s.tarih+'T13:00'):await gunHavasi(s.tarih)}catch{}
  if(no!==istek)return;
  sonuc=hesapla(h,u&&u.tarih<=s.tarih?u:null,s.tarih);boya();sayfalar();
  try{u=await uyduSec(s.tarih)}catch{u=null;if(s.tur==='gecmis')$('canli').lastElementChild.textContent='Uydu alınamadı'}
  if(no!==istek)return;uydu=u;sonuc=hesapla(h,u,s.tarih);boya();sayfalar();if(seciliHucre>=0&&!$('pencere').hidden&&pencereTur==='hucre')hucreAc(seciliHucre);
}
function zamanKur(){
  const k=$('zaman'),b=bugun(),eski=k.scrollLeft;k.innerHTML='';
  const ekle=(ad,puan,sec,f)=>{const d=document.createElement('button');d.type='button';d.innerHTML=(puan?`<i style="background:${RENK[puan]}"></i>`:'')+ad;if(sec){d.className='secili';d.setAttribute('aria-pressed','true')}if(puan)d.title='Yangın tehlikesi: '+YANGIN[puan];d.onclick=f;k.append(d)};
  const sn=simdikiHava();ekle('Şimdi',sn?yangin(sn).puan:0,secim.tur==='simdi',()=>zamanSec('simdi',b));
  for(let i=1;i<=7;i++){const t=iso(new Date(+gunden(b)+i*GUN)),h=hava&&kosul(hava.saat,t+'T13:00');if(h)ekle(tarihAd(t,{weekday:'short',day:'numeric'}),yangin(h).puan,secim.tur==='tahmin'&&secim.tarih===t,()=>zamanSec('tahmin',t))}
  const l=document.createElement('label');l.textContent=secim.tur==='gecmis'?tarihAd(secim.tarih,{day:'numeric',month:'short',year:'numeric'}):'Geçmiş tarih';if(secim.tur==='gecmis')l.className='secili';
  const g=document.createElement('input');g.type='date';g.min='2017-04-01';g.max=iso(new Date(Date.now()-GUN));if(secim.tur==='gecmis')g.value=secim.tarih;g.setAttribute('aria-label','Geçmiş bir tarih seç');
  g.onclick=()=>{try{g.showPicker()}catch{}};g.onchange=()=>{if(g.value&&g.value>=g.min&&g.value<=g.max)zamanSec('gecmis',g.value)};l.append(g);k.append(l);k.scrollLeft=eski;const se=k.querySelector('.secili');if(se)k.scrollLeft=Math.min(Math.max(k.scrollLeft,se.offsetLeft+se.offsetWidth+12-k.clientWidth),se.offsetLeft-12);
}
function zamanSec(tur,tarih){secim={tur,tarih};zamanKur();yenile()}

// Alt pencere
let pencereTur='',onceki=null; // onceki: pencere kapanınca dönülecek harita ortası
function pencere(tur,baslik,html){pencereTur=tur;$('pBaslik').textContent=baslik;$('pIcerik').innerHTML=html;const ilk=$('pencere').hidden;$('pencere').hidden=false;if(ilk)$('pBaslik').focus({preventScroll:true})}
function pencereKapat(){$('pencere').hidden=true;pencereTur='';seciliHucre=-1;cerceve.remove();if(onceki){hr.setView(onceki,hr.getZoom(),{animate:false});onceki=null}}
$('pKapat').onclick=pencereKapat;
function hucreAc(i){
  if(!sonuc)return;seciliHucre=i;const c=HUCRE[i],h=sonuc.hucre[i],y=sonuc.yangin;cerceve.setLatLngs(kareler[i].getLatLngs()).addTo(hr).bringToFront();
  const nem=h.bulut?'Bu hücrede bulutsuz ölçüm yok, normal sayıldı':`Bitki nemi normalin ${tr(Math.abs(h.sapma),3)} ${h.sapma<0?'altında':'üstünde'}`;
  const st=(a,b,p)=>`<tr><td>${a}<br><span class="soluk">${b}</span></td><td><span class="im" style="background:${RENK[p]}"></span>${p}</td></tr>`;
  pencere('hucre',`${SINIF[h.sinif]} risk (${tr(h.risk,1)})`,`<p class="soluk">Hücre ${c[0]}, ${BOLGE[c[4]].toLocaleLowerCase('tr')}, ${YUKSEKLIK[i]} m</p>
   <table>${st('Yangın',y.neden,h.y)}${st('Kuraklık',nem,h.k)}${st('Bitki',`Canlılık değişimi ${c[9]>0?'+':''}${tr(c[9],3)}`,h.b)}${st('İnsan baskısı',`En yakın yol, yerleşim, mesire veya kanal ${tr(c[10])} m${h.su<=250?`, sürü yolu ${tr(h.su)} m`:''}`,h.p)}${st('Hassasiyet',BOLGE[c[4]],h.has)}</table>
   <p style="margin-top:10px">(${h.y} + ${h.k} + ${h.b} + ${h.p}) ÷ 4 × ${h.has} = <b>${tr(h.risk,2)}</b></p>${hucreGrafik(i)}${hucreCog(i)}`);
}
// Seçilen hücreyi pencerenin kapatmadığı yere kaydırır
function gorunurYap(i){const w=$('pencere'),b=hr.getSize(),yan=w.offsetWidth<b.x,n=hr.latLngToContainerPoint(kareler[i].getBounds().getCenter()),hx=yan?(b.x-w.offsetWidth)/2:b.x/2,hy=yan?b.y/2:Math.max(40,(b.y-w.offsetHeight)/2);if(yan?n.x>b.x-w.offsetWidth-30:n.y>b.y-w.offsetHeight-30){if(!onceki)onceki=hr.getCenter();hr.panBy([n.x-hx,n.y-hy])}}
function hucreCog(i){const[e,a,s,w,u,m,kil,kum,ph,oc]=COGRAFYA[i],r=(x,y)=>`<tr><td>${x}</td><td>${y}</td></tr>`;return`<h3>Coğrafi yapı</h3><table>${r('Eğim','%'+tr(e,1)+(e<.5?', düz':', '+YON[KISA[a]]+' yönüne'))}${r('Kamışlık','%'+tr(s))}${r('Su görülen alan','%'+tr(u))}${r('Islak görülme sıklığı','%'+tr(w))}${r('Metan oluşma olasılığı',['','Düşük','Orta','Yüksek'][m])}${r('Toprak (model)',`kil %${kil}, kum %${kum}`)}${r('Toprak pH (model)',tr(ph,1))}</table><p class="soluk">Toprak değerleri 250 m’lik küresel modelden gelir. Aslay ve Kandemir (2009) Erzincan sütotunun yetiştiği yerde toprak pH’sini 8,15–9,10 ölçtü.</p>`}
function hucreGrafik(i){ // hücrenin mevsim normali, son ölçüm ve ikizin tahmini
  const X=g=>34+(g-75)/250*300,Y=v=>14+(.5-v)/.7*112,n=NORMAL[i].map((v,j)=>`${X(75+j*10).toFixed(1)},${Y(v/1000).toFixed(1)}`).join(' ');let s='';
  if(uydu&&uydu.v[i]!=null){const g=yilGunu(uydu.tarih),v=uydu.v[i]/1000,d=v-normal(i,g);let p='';for(let k=0;k<=35&&g+k<=325;k+=5)p+=(p?' ':'')+X(g+k).toFixed(1)+','+Y(normal(i,g+k)+d*KALAN**k).toFixed(1);s=`<polyline points="${p}" fill="none" stroke="#f47230" stroke-width="2.5"/><circle cx="${X(g)}" cy="${Y(v)}" r="4.5" fill="#257de0" stroke="var(--bg)" stroke-width="2"/>`}
  const ay=[['Nis',91],['Haz',152],['Ağu',213],['Eki',274]].map(([a,g])=>`<text x="${X(g)}" y="144" text-anchor="middle">${a}</text>`).join('');
  return`<svg viewBox="0 0 340 150" role="img" aria-label="Hücrenin yıl içindeki bitki nemi">${[0,.2,.4].map(v=>`<line x1="34" x2="334" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="28" y="${Y(v)+4}" text-anchor="end">${tr(v,1)}</text>`).join('')}<polyline points="${n}" fill="none" stroke="var(--soft)" stroke-width="2" stroke-dasharray="4 4"/>${s}${ay}</svg><p class="soluk">Bitki nemi (NDMI). Kesik çizgi mevsim normali${s?`, mavi nokta ${tarihAd(uydu.tarih)} ölçümü, turuncu çizgi ikizin tahmini`:''}.</p>`;
}
$('katmanAc').onclick=()=>{
  seciliHucre=-1;cerceve.remove();
  const r=(ad,l,s)=>Object.entries(l).map(([k,v])=>`<label><input type="radio" name="${ad}" value="${k}"${k===s?' checked':''}>${v}</label>`).join('');
  pencere('katman','Katmanlar',`<fieldset class="katman"><legend>Hücre haritası</legend>${r('tema',Object.fromEntries(Object.entries(TEMA).map(([k,v])=>[k,v.ad])),tema)}</fieldset>
   <fieldset class="katman"><legend>Coğrafi yapı</legend>${r('cog',{yok:'Kapalı',...Object.fromEntries(Object.entries(COG).map(([k,v])=>[k,v.ad]))},cog)}</fieldset><p class="soluk" id="cogNot">${cog==='yok'?'':COG[cog].n}</p>
   <fieldset class="katman"><legend>Altlık</legend>${r('alt',{harita:'Sokak haritası',uydu:'Son uydu fotoğrafı',ndmi:'Bitki nemi, 10–20 m'},altlik)}</fieldset>
   <fieldset class="katman"><legend>Çizgiler ve alanlar</legend>${Object.entries(VEKTOR).map(([k,v])=>`<label><input type="checkbox" value="${k}"${hr.hasLayer(v[1])?' checked':''}>${v[0]}</label>`).join('')}</fieldset><div class="dizi"><button type="button" id="hAktar">Haritayı QGIS için indir</button></div>`);
};
$('pIcerik').addEventListener('change',e=>{const t=e.target;if(t.name==='tema'){tema=t.value;if(cog!=='yok'){cog='yok';cogKur();$('cogNot').textContent='';$('pIcerik').querySelector('[name=cog][value=yok]').checked=true}}else if(t.name==='cog'){cog=t.value;if(cog!=='yok'&&tema==='yok'){tema='risk';$('pIcerik').querySelector('[name=tema][value=risk]').checked=true}cogKur();$('cogNot').textContent=cog==='yok'?'':COG[cog].n}else if(t.name==='alt')altlik=t.value;else if(t.type==='checkbox')t.checked?VEKTOR[t.value][1].addTo(hr):VEKTOR[t.value][1].remove();boya()});

// Ekrandaki haritayı CBS dosyası olarak verir (QGIS'te doğrudan açılır)
function indir(ad,ozellikler){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({type:'FeatureCollection',features:ozellikler})],{type:'application/geo+json'}));a.download=ad;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5e3)}
const haritaGeo=()=>HUCRE.map((c,i)=>{const h=sonuc.hucre[i],k=[[0,0],[0,10],[10,10],[10,0],[0,0]].map(([x,y])=>{const p=enBoy(c[1]+x,c[2]+y);return[+p[1].toFixed(6),+p[0].toFixed(6)]});
  return{type:'Feature',properties:{hucre:c[0],tarih:secim.tarih,uydu_tarihi:uydu?uydu.tarih:null,senaryo:!!senaryoVar(),yangin:h.y,kuraklik:h.k,bitki:h.b,baski:h.p,hassasiyet:h.has,risk:+h.risk.toFixed(2),sinif:SINIF[h.sinif],ndmi:+h.ndmi.toFixed(3),ndmi_fark:+h.sapma.toFixed(3),olcum_var:!h.bulut,yukseklik_m:YUKSEKLIK[i],alan_ha:c[3],egim_yuzde:COGRAFYA[i][0],akis_yonu:COGRAFYA[i][1],sik_kamis_yuzde:COGRAFYA[i][2],islak_siklik_yuzde:COGRAFYA[i][3],su_gorulen_alan_yuzde:COGRAFYA[i][4],metan_olasiligi:COGRAFYA[i][5],kil_yuzde_model:COGRAFYA[i][6],kum_yuzde_model:COGRAFYA[i][7],toprak_ph_model:COGRAFYA[i][8]},geometry:{type:'Polygon',coordinates:[k]}}});
$('pIcerik').addEventListener('click',e=>{if(e.target.id==='hAktar'&&sonuc)indir('eksisu_risk_'+secim.tarih+'.geojson',haritaGeo())});

// Konum
let benim=null;
const konumAl=()=>new Promise((ok,ol)=>navigator.geolocation?navigator.geolocation.getCurrentPosition(p=>ok(p.coords),e=>ol(Error(e.code===1?'Konum izni verilmedi. Tarayıcı ayarlarından izin verin.':'Konum bulunamadı. Açık alanda yeniden deneyin.')),{enableHighAccuracy:true,timeout:15000}):ol(Error('Bu tarayıcı konum vermiyor.')));
const hucreBul=(la,lo)=>{const[x,y]=piksel(la,lo);return HUCRE.findIndex(h=>x>=h[1]&&x<h[1]+10&&y>=h[2]&&y<h[2]+10)};
$('konum').onclick=async()=>{try{const k=await konumAl(),p=[k.latitude,k.longitude];if(benim)benim.remove();
  if(!hr.options.maxBounds.contains?.(p)&&!L.latLngBounds(hr.options.maxBounds).contains(p)){pencere('bilgi','Konumunuz haritanın dışında',`<p>Ekşisu Sazlığı’na uzaklığınız yaklaşık ${tr(hr.distance(p,[39.7196,39.6217])/1000,hr.distance(p,[39.7196,39.6217])<1e4?1:0)} km.</p>`);return}
  benim=L.layerGroup([L.circle(p,{radius:k.accuracy,weight:1,color:'#257de0',interactive:false}),L.circleMarker(p,{radius:8,color:'#fff',weight:3,fillColor:'#257de0',fillOpacity:1,interactive:false})]).addTo(hr);hr.setView(p,16);const i=hucreBul(...p);if(i>=0)hucreAc(i)}catch(h){pencere('bilgi','Konum alınamadı',`<p>${kacir(h.message)}</p>`)}};

// ---------- 5. SAYFALAR ----------
function sayfaAc(s){for(const b of document.querySelectorAll('nav button'))b.dataset.s===s?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');for(const e of document.querySelectorAll('.sayfa'))e.hidden=e.id!=='s-'+s;if(s!=='harita')pencereKapat();hr.invalidateSize();sayfalar()}
document.querySelector('nav').onclick=e=>{const b=e.target.closest('button');if(b){cizimBitir();sayfaAc(b.dataset.s)}};
const uyariHtml=(s,b,a)=>`<div class="uyari ${s}"><b>${b}</b><span class="soluk">${a}</span></div>`;
function sayfalar(){if(!$('s-durum').hidden)durumYaz();if(!$('s-koruma').hidden)korumaYaz();if(!$('s-senaryo').hidden)senaryoYaz()}
function durumYaz(){
  const sn=simdikiHava(),b=bugun(),u=[],y=yangin(sn),gunler=[];
  for(let i=0;i<=7;i++){const t=iso(new Date(+gunden(b)+i*GUN)),h=hava&&kosul(hava.saat,t+'T13:00');if(h)gunler.push([t,h,yangin(h)])}
  if(sn&&y.puan>1)u.push(uyariHtml(y.puan===3?'y':'o',`Yangın tehlikesi şu an ${YANGIN[y.puan].toLocaleLowerCase('tr')}`,`${y.neden}. Duman görürseniz 112’yi arayın.`));
  const ger=gunler.slice(1).filter(g=>g[2].puan>1);if(ger.length)u.push(uyariHtml(ger.some(g=>g[2].puan===3)?'y':'o',`Önümüzdeki günlerde yangın tehlikesi artıyor`,ger.map(g=>tarihAd(g[0],{weekday:'long'})).join(', ')));
  if(sonuc&&secim.tur==='simdi'&&!senaryoVar()&&sonuc.kuru>=10&&uydu&&gunFark(uydu.tarih,bugun())<=35)u.push(uyariHtml('o',`${tr(sonuc.kuru)} hektar mevsim normalinden kuru`,'Haritada “Normalden nem farkı” katmanına bakın.'));
  if(maket&&maket.B!=null&&maket.B<30)u.push(uyariHtml('o','Maketin B bölmesi kurudu',`Toprak nemi %${tr(maket.B)}`));
  if(!u.length)u.push(hava?uyariHtml('i','Uyarı yok','Canlı verilere göre yangın tehlikesi düşük.'):uyariHtml('o','Hava verisi alınamadı','İnternet bağlantısını kontrol edin.'));
  const d=(a,v)=>`<div><b>${v}</b>${a}</div>`,uy=uydu&&secim.tur==='simdi'?uydu:null;
  let h=u.join('')+'<h3>Hava</h3>'+(sn?`<p class="soluk">${sn.kaynak}, ${new Date(sn.kaynak==='Okul istasyonu'?istasyon.an:sn.an).toLocaleString('tr-TR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})}</p><div class="deger">${d('Sıcaklık',tr(sn.T,1)+' °C')}${d('Nem','%'+tr(sn.N))}${d('Rüzgâr'+(sn.Y==null?'':', '+yonAd(sn.Y)),tr(sn.R)+' km/sa')}${d('24 saatlik yağış',tr(sn.yagis,1)+' mm')}${d('Kar',tr(sn.kar*100)+' cm')}${d('Angström',y.i==null?'–':tr(y.i,1))}</div>`:'<p>Hava verisi yok.</p>');
  if(istasyon&&!istasyon.yeni)h+=`<p class="soluk" style="margin-top:10px">${istasyon.hata||!istasyon.makul&&'İstasyonun ölçümü gerçekçi değil, hava başka kaynaktan alınıyor.'||'İstasyonun son ölçümü bir saatten eski, hava Open-Meteo’dan alınıyor.'}</p>`;
  if(gunler.length)h+=`<h3>7 günlük yangın tehlikesi</h3><table><thead><tr><th>Gün, 13.00</th><th>Sıcaklık</th><th>Nem</th><th>Tehlike</th></tr></thead><tbody>${gunler.map(g=>`<tr><td>${tarihAd(g[0],{weekday:'short',day:'numeric',month:'short'})}</td><td>${tr(g[1].T)} °C</td><td>%${tr(g[1].N)}</td><td><span class="im" style="background:${RENK[g[2].puan]}"></span>${YANGIN[g[2].puan]}</td></tr>`).join('')}</tbody></table>`;
  h+=kaliteHtml();
  h+='<h3>Uydu</h3>';if(uydu&&sonuc){const f=gunFark(uydu.tarih,secim.tarih);h+=`<p>${secim.tur==='gecmis'?'Seçilen tarih için son':'Son'} kullanılabilir görüntü ${tarihAd(uydu.tarih,{day:'numeric',month:'long',year:'numeric'})}, ${f} gün önce. ${sonuc.bulut?sonuc.bulut+' hücrede ölçüm yok. ':''}Mevsim normalinden kuru alan ${tr(sonuc.kuru)} hektar.</p>`;if(uy&&f>30)h+='<p class="soluk" style="margin-top:6px">Kar, bulut ve kış dönemi yüzünden yeni ölçüm yok. Kuraklık puanı zamanla normale yaklaşır, yangın puanı canlı havayla değişmeye devam eder.</p>'}else h+='<p>Uydu verisi alınamadı.</p>';
  // Su dengesi: 336,5 ha sazlık, FAO referans buharlaşması; mesire kaynağı tescil belgesine göre 1-10 L/sn
  const gi=hava&&hava.gunluk?hava.gunluk.time.indexOf(b):-1,et=gi>=0?hava.gunluk.et0_fao_evapotranspiration[gi]:null;
  h+='<h3>Su</h3>'+(et==null?'':`<div class="deger">${d('Bugün buharlaşabilecek su',tr(et*3365)+' m³')}${d('Mesire kaynağı, günde en çok','864 m³')}</div>`)+`<p class="soluk" style="margin-top:8px">Mesire kaynağının suyu saniyede 1–10 litre, pH’si 6,1–6,2’dir (yayımlanmış değerler, canlı ölçüm değil). Temmuzda sazlık günde ortalama 21.300 m³ su yitirebilir, bu kaynak bunun en çok %4’ünü karşılar.</p>`;
  h+='<h3>Otlatma</h3>';const sg=gozlem.filter(o=>o.tur==='suru'&&iso(new Date(o.an))===b).reduce((t,o)=>t+(o.adet||0),0);
  h+=sayac&&!sayac.hata?`<div class="deger">${d('Kamera, bugün',tr((sayac.gunler.find(q=>q[0]===b)||[0,0])[1])+' hayvan')}${d('Elle sayım, bugün',tr(sg)+' hayvan')}</div>`:`<p>${sayac?sayac.hata:'Kamera sayacı bağlı değil.'}${sg?` Bugün elle sayılan hayvan ${tr(sg)}.`:''}</p>`;
  if(sonuc)h+=`<h3>Risk alanları</h3><p class="soluk">${secim.tur==='simdi'?'Şu an':tarihAd(secim.tarih,{day:'numeric',month:'long',year:'numeric'})}${senaryoVar()?', senaryo açık':''}</p><table><tbody>${[3,2,1].map(v=>`<tr><td><span class="im" style="background:${RENK[v]}"></span>${SINIF[v]}</td><td>${tr(sonuc.alan[v],1)} ha</td><td>%${tr(sonuc.alan[v]/3.256)}</td></tr>`).join('')}</tbody></table>`;
  if(maket)h+='<h3>Maket</h3>'+(maket.hata?`<p>${maket.hata}</p>`:`<div class="deger">${d('A bölmesi',maket.A==null?'–':'%'+tr(maket.A))}${d('B bölmesi',maket.B==null?'–':'%'+tr(maket.B))}${d('B için tahmin',maket.tahmin==null?'–':'%'+tr(maket.tahmin))}</div><p class="soluk" style="margin-top:8px">Son ölçüm ${new Date(maket.an).toLocaleString('tr-TR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})}</p>`);
  $('durum').innerHTML=h;
}
function senaryoYaz(){
  $('oT').textContent='+'+senaryo.T+' °C';$('oN').textContent='−'+senaryo.N+' puan';$('oK').textContent='−'+tr(senaryo.K,2);$('oP').textContent=['1 puan az','Bugünkü gibi','1 puan fazla'][senaryo.P+1];
  if(!sonuc)return;const s0={T:0,N:0,K:0,P:0};const h=sonHava,a=hesapla(h,uydu,secim.tarih,s0).alan[3],b=sonuc;
  $('senaryoSonuc').innerHTML=`<p><b>${Math.abs(b.alan[3]-a)<.05?`Yüksek riskli alan ${tr(a,1)} hektarda kalır`:`Yüksek riskli alan ${tr(a,1)} hektardan ${tr(b.alan[3],1)} hektara ${b.alan[3]>a?'çıkar':'iner'}`}</b></p><p class="soluk">Yangın tehlikesi: ${YANGIN[b.yangin.puan].toLocaleLowerCase('tr')} (${b.yangin.neden}). Hava ${b.hava?tr(b.hava.T)+' °C, nem %'+tr(b.hava.N):'verisi yok'}.</p>`;
}
let sonHava=null;const _h=hesapla;hesapla=function(h,u,t,s){if(!s)sonHava=h;return _h(h,u,t,s||senaryo)};
function senaryoUygula(){senaryo.T=+$('sT').value;senaryo.N=+$('sN').value;senaryo.K=+$('sK').value;senaryo.P=+$('sP').value;if(sonuc){sonuc=hesapla(sonHava,uydu,secim.tarih);boya()}senaryoYaz()}
for(const i of['sT','sN','sK','sP'])$(i).oninput=senaryoUygula;
const senaryoSil=()=>{for(const i of['sT','sN','sK','sP'])$(i).value=0;senaryoUygula()};
$('senaryoSifirla').onclick=$('senaryoKapat').onclick=senaryoSil;$('senaryoGoster').onclick=()=>sayfaAc('harita');

// Gözlem: ikizin o andaki puanıyla birlikte saklanır, böylece model sahadaki gözlemle karşılaştırılabilir
let gozlem=depo.al('gozlem',[]),gYer=null,gOto=false;const TUR={nemli:'Saz yeşil veya nemli',kuru:'Saz sararmış veya kuru',su:'Su yüzeyi görünüyor',duman:'Duman veya yanık izi',baski:'İnsan etkisi',suru:'Otlayan sürü',kalabalik:'Mesire alanındaki kişi sayısı'},SAYILI={suru:'hayvan',kalabalik:'kişi'};
function yerYaz(p,a){gYer=p;const i=hucreBul(...p);$('gYer').textContent=`${i>=0?'Hücre '+HUCRE[i][0]:'Sazlık hücrelerinin dışında'}${a?`, konum hatası yaklaşık ${tr(a)} m`:''}.`}
$('gKonum').onclick=async()=>{$('gYer').textContent='Konum alınıyor…';try{const k=await konumAl();yerYaz([k.latitude,k.longitude],k.accuracy)}catch(h){$('gYer').textContent=h.message}};
$('gMerkez').onclick=()=>{const c=hr.getCenter();yerYaz([c.lat,c.lng])};
$('gTur').onchange=()=>{const t=$('gTur').value;$('gAdetL').hidden=!SAYILI[t];$('gAdetAd').textContent=`Kaç ${SAYILI[t]||'hayvan'}?`;if(t==='kalabalik'){gYer=mesireOrta();$('gYer').textContent='Yer: mesire alanı.'}else if(gOto){gYer=null;$('gYer').textContent='Konum seçilmedi.'}gOto=t==='kalabalik'};
$('gForm').onsubmit=e=>{e.preventDefault();if(SAYILI[$('gTur').value]&&$('gAdet').value===''){$('gYer').textContent='Önce sayıyı yazın.';$('gAdet').focus();return}if(!gYer){$('gYer').textContent='Önce konum seçin.';return}
  const i=hucreBul(...gYer),m=secim.tur==='simdi'&&!senaryoVar()&&sonuc&&i>=0?sonuc.hucre[i]:null;
  gozlem.unshift({an:new Date().toISOString(),tur:$('gTur').value,adet:SAYILI[$('gTur').value]?Math.max(0,Math.round(+$('gAdet').value||0)):null,not:$('gNot').value.trim(),yer:gYer,hucre:i>=0?HUCRE[i][0]:null,kuraklik:m?m.k:null,risk:m?+m.risk.toFixed(2):null});
  depo.yaz('gozlem',gozlem);$('gNot').value=$('gAdet').value='';gYer=$('gTur').value==='kalabalik'?mesireOrta():null;$('gYer').textContent='Gözlem kaydedildi.';gozlemCiz()};
function gozlemCiz(){
  const g=VEKTOR.gozlem[1];g.clearLayers();for(const o of gozlem)L.circleMarker(o.yer,{radius:8,color:'#fff',weight:2.5,fillColor:o.tur==='duman'?'#c22f2a':o.tur==='kuru'?'#a86c00':'#257de0',fillOpacity:1}).bindTooltip(TUR[o.tur]).addTo(g);
  const e=gozlem.filter(o=>o.kuraklik!=null&&(o.tur==='kuru'||o.tur==='nemli')),u=e.filter(o=>(o.kuraklik>1)===(o.tur==='kuru')).length;
  $('gListe').innerHTML=gozlem.length?`<h3>Kayıtlı gözlemler (${gozlem.length})</h3>${e.length?`<p class="soluk">İkiz, karşılaştırılabilen ${e.length} gözlemin ${u} tanesiyle uyuşuyor.</p>`:''}<div class="dizi" style="margin-bottom:14px"><button type="button" id="gAktar">GeoJSON olarak aktar</button></div>${gozlem.map((o,i)=>`<div class="gz"><div><b>${TUR[o.tur]}${o.adet!=null?', '+tr(o.adet)+' '+SAYILI[o.tur]:''}</b><br><span class="soluk">${new Date(o.an).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}${o.hucre?', hücre '+o.hucre:''}${o.kuraklik?', ikizin kuraklık puanı '+o.kuraklik:''}${o.not?'<br>'+kacir(o.not):''}</span></div><button type="button" data-sil="${i}">Sil</button></div>`).join('')}`:'<h3>Kayıtlı gözlemler</h3><p class="soluk">Henüz gözlem yok. Kayıtlar yalnızca bu telefonda durur.</p>';
}
let silinecek=-1;
$('gListe').onclick=async e=>{const b=e.target.closest('button');if(!b)return;
  if(b.id==='gAktar'){indir('eksisu_gozlemler.geojson',gozlem.map(o=>({type:'Feature',properties:{zaman:o.an,tur:TUR[o.tur],hayvan_sayisi:o.tur==='suru'?o.adet:null,kisi_sayisi:o.tur==='kalabalik'?o.adet:null,not:o.not,hucre:o.hucre,ikiz_kuraklik:o.kuraklik,ikiz_risk:o.risk},geometry:{type:'Point',coordinates:[o.yer[1],o.yer[0]]}})));return}
  const i=+b.dataset.sil;if(silinecek!==i){silinecek=i;b.textContent='Silinsin mi?';setTimeout(()=>{if(silinecek===i){silinecek=-1;if(b.isConnected)b.textContent='Sil'}},4000);return}
  silinecek=-1;gozlem.splice(i,1);depo.yaz('gozlem',gozlem);gozlemCiz()};

// Sürü yolu çizme
const SURU_RENK={kis:'#1b4f8a',yaz:'#c2571a',hep:'#7b2d8b'};
function suruCiz(){
  const g=VEKTOR.suru[1];g.clearLayers();for(const y of suruYol)L.polyline(y.yol,{renderer:ciz,color:SURU_RENK[y.mevsim],weight:5,opacity:.9,interactive:false}).addTo(g);
  $('suruRisk').checked=suruAcik;
  $('suruListe').innerHTML=suruYol.map((y,i)=>`<div class="gz"><div><b>Sürü yolu ${i+1}, ${tr(y.metre)} m</b><br><span class="soluk">${MEVSIM[y.mevsim]}. Bilgi: ${y.kaynak?kacir(y.kaynak):'yazılmadı'}</span></div><button type="button" data-sil="${i}">Sil</button></div>`).join('')+(suruYol.length?'<div class="dizi"><button type="button" id="suruAktar">Sürü yollarını QGIS için indir</button></div>':'<p class="soluk" style="margin-top:12px">Henüz yol çizilmedi.</p>');
}
function suruYenile(){depo.yaz('suru-yol',suruYol);suruCiz();yenile()}
function cizimBitir(kaydet){
  const c=cizim;if(!c)return;cizim=null;c.hat.remove();$('cizBar').hidden=true;$('dugmeler').hidden=false;
  if(kaydet&&c.yol.length>1){let m=0;for(let i=1;i<c.yol.length;i++)m+=hr.distance(c.yol[i-1],c.yol[i]);suruYol.push({an:new Date().toISOString(),yol:c.yol,metre:Math.round(m/10)*10,mevsim:$('suruMevsim').value,kaynak:$('suruKaynak').value.trim()});suruYenile()}
}
function cizimGoster(){cizim.hat.clearLayers();L.polyline(cizim.yol,{renderer:ciz,color:'#7b2d8b',weight:5,interactive:false}).addTo(cizim.hat);cizim.yol.forEach(p=>L.circleMarker(p,{renderer:ciz,radius:5,color:'#fff',weight:2,fillColor:'#7b2d8b',fillOpacity:1,interactive:false}).addTo(cizim.hat));$('cizBitir').disabled=cizim.yol.length<2}
$('suruBasla').onclick=()=>{sayfaAc('harita');pencereKapat();cizimBitir();cizim={yol:[],hat:L.layerGroup().addTo(hr)};$('cizBar').hidden=false;$('dugmeler').hidden=true;cizimGoster()};
hr.on('click',e=>{if(cizim){cizim.yol.push([+e.latlng.lat.toFixed(6),+e.latlng.lng.toFixed(6)]);cizimGoster()}});
$('cizGeri').onclick=()=>{if(cizim){cizim.yol.pop();cizimGoster()}};$('cizBitir').onclick=()=>cizimBitir(true);$('cizVazgec').onclick=()=>cizimBitir(false);
$('suruRisk').onchange=()=>{suruAcik=$('suruRisk').checked;depo.yaz('suru-acik',suruAcik);yenile()};
let suruSil=-1;
$('suruListe').onclick=e=>{const b=e.target.closest('button');if(!b)return;
  if(b.id==='suruAktar'){indir('eksisu_suru_yollari.geojson',suruYol.map(y=>({type:'Feature',properties:{mevsim:MEVSIM[y.mevsim],bilgi:y.kaynak,uzunluk_m:y.metre,kayit:y.an},geometry:{type:'LineString',coordinates:y.yol.map(p=>[p[1],p[0]])}})));return}
  const i=+b.dataset.sil;if(suruSil!==i){suruSil=i;b.textContent='Silinsin mi?';setTimeout(()=>{if(suruSil===i){suruSil=-1;if(b.isConnected)b.textContent='Sil'}},4000);return}
  suruSil=-1;suruYol.splice(i,1);suruYenile()};
suruCiz();

// Ayarlar
for(const[i,k]of[['aIst','kanal-ist'],['aMak','kanal-mak'],['aSay','kanal-say']]){$(i).value=depo.al(k,'');$(i).onchange=async()=>{const v=$(i).value.trim();if(v&&!/^\d{1,10}$/.test(v)){$(i).value='';return}depo.yaz(k,v);await kanallariAl();if(i==='aIst')$('aIstNot').textContent=!istasyon?'Son ölçüm bir saatten yeniyse sıcaklık ve nem istasyondan alınır.':istasyon.hata||`Bağlandı. Son ölçüm ${tr(istasyon.T,1)} °C, nem %${tr(istasyon.N)}${istasyon.yeni?'.':istasyon.makul?', ama bir saatten eski olduğu için kullanılmıyor.':'. Bu değerler gerçekçi değil, sensörü ve kanal numarasını kontrol edin.'}`;zamanKur();yenile()}}

// ---------- 6. BAŞLATMA ----------
function canliYaz(){const c=$('canli'),e=c.lastElementChild,dk=hava?Math.round((Date.now()-hava.an)/6e4):null;c.className=cevrimici&&dk<30?'acik':'eski';e.textContent=dk==null?'Veri yok':cevrimici&&dk<1?'Canlı, şimdi güncellendi':cevrimici&&dk<30?`Canlı, ${dk} dk önce`:`Çevrimdışı, son veri ${new Date(hava.an).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`}
async function tazele(uyduDa){
  if(secim.tur==='simdi'&&secim.tarih!==bugun())secim.tarih=bugun();
  const[h]=await Promise.allSettled([havaAl(),kanallariAl(),ekVeriAl()]);cevrimici=h.status==='fulfilled';canliYaz();zamanKur();await yenile();
  if(uyduDa||Date.now()-depo.al('sahne-arama',0)>6*36e5)try{const n=sahneler.length;await yeniSahneAra();if(sahneler.length!==n)await yenile()}catch{}
}
$('canli').onclick=()=>{$('canli').lastElementChild.textContent='Yenileniyor…';tazele(true)};
setInterval(()=>{if(!document.hidden)tazele()},5*6e4);setInterval(canliYaz,3e4);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&hava&&Date.now()-hava.an>2*6e4)tazele()});
gozlemCiz();zamanKur();yenile();tazele();
if('serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('sw.js').catch(()=>{});
