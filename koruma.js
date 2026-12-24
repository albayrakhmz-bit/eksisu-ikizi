'use strict';
// KORUMA SAYFASI: koruma durumu, endemik türler, su kaynakları, toprak, mesire alanı yoğunluğu
// ve iki ek canlı veri: hava kalitesi, toprak nemi.
// Nadir bitkilerin yeri bu uygulamada bilerek gösterilmez.

// ---------- EK CANLI VERİ ----------
let kalite=depo_al('kalite'),toprak=depo_al('toprak');
function depo_al(k){try{return JSON.parse(localStorage.getItem('eksisu-m-'+k))}catch{return null}}
// Hava kalitesi: CAMS Avrupa modeli (yaklaşık 11 km). Toprak: Open-Meteo hava modeli. Biri gelmezse ötekiler etkilenmez.
async function ekVeriAl(){
  const son=async(u,k)=>{const j=await(await getir(u,20)).json(),v={an:Date.now(),simdi:j.current,saat:j.hourly};depo.yaz(k,v);return v};
  const[a,b]=await Promise.allSettled([
    son(`https://air-quality-api.open-meteo.com/v1/air-quality?${YER}&current=european_aqi,pm10,pm2_5,nitrogen_dioxide,ozone&hourly=european_aqi&forecast_days=3`,'kalite'),
    son(`https://api.open-meteo.com/v1/forecast?${YER}&current=soil_temperature_0_to_7cm,soil_moisture_0_to_7cm`,'toprak')]);
  if(a.status==='fulfilled')kalite=a.value;if(b.status==='fulfilled')toprak=b.value;
}
// Avrupa hava kalitesi endeksi sınıfları
const KALITE=[[20,'İyi','#8cc084'],[40,'Makul','#c9cf5f'],[60,'Orta','#f3b73b'],[80,'Kötü','#e07b39'],[100,'Çok kötü','#c22f2a'],[Infinity,'Aşırı kötü','#7b2d8b']];
const kaliteSinif=v=>KALITE.find(k=>v<=k[0]);
const anYaz=t=>new Date(t).toLocaleString('tr-TR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
const kutu=(a,v)=>`<div><b>${v}</b>${a}</div>`;
function kaliteHtml(){
  if(!kalite||!kalite.simdi||kalite.simdi.european_aqi==null)return'<h3>Hava kalitesi</h3><p>Hava kalitesi verisi alınamadı.</p>';
  const s=kalite.simdi,k=kaliteSinif(s.european_aqi),i=kalite.saat.time.indexOf(s.time.slice(0,13)+':00'),g=i<0?[]:kalite.saat.european_aqi.slice(i+1,i+25).filter(v=>v!=null),m=g.length?kaliteSinif(Math.max(...g)):null,o=(v,b=0)=>v==null?'–':tr(v,b);
  return`<h3>Hava kalitesi</h3><p class="soluk">Copernicus hava modeli, ${anYaz(s.time)}</p><div class="deger">${kutu(`Avrupa endeksi ${tr(s.european_aqi)}`,`<span class="im" style="background:${k[2]}"></span>${k[1]}`)}${kutu('İnce toz (PM2,5)',o(s.pm2_5,1))}${kutu('Toz (PM10)',o(s.pm10,1))}${kutu('Ozon',o(s.ozone))}${kutu('Azot dioksit',o(s.nitrogen_dioxide,1))}${m?kutu('24 saatte en kötü',`<span class="im" style="background:${m[2]}"></span>${m[1]}`):''}</div>
   <p class="soluk" style="margin-top:8px">Değerler µg/m³’tür. Sazlıkta yapılmış ölçüm değil, model tahminidir. Erzincan şehir merkezindeki resmî istasyonda 2025 PM10 ortalaması 44 idi. Saz yangınında duman, modelin gösterdiğinden çok daha yoğun olabilir.</p>`;
}

// ---------- SABİT BİLGİLER ----------
// Alanlar: ad, bilimsel ad, aile, tehlike sınıfı, çiçek rengi (yoksa null), açıklama
const TURLER=[
 ['Erzincan sütotu','Sonchus erzincanicus','Papatyagiller','Kritik tehlikede (CR, IUCN)','#f5cf00','Kuzukürkü de denir. Yaklaşık 80 cm boyunda, parlak sarı çiçekli, çok yıllık bir ottur. Yazın çiçek açar. Dombayotu öbeklerinin üstünde yetişir, bu yüzden dombayotunu korumak onu da korur. Toprak hem fazla ıslanırsa hem fazla kurursa gelişemez.','Erzincan Ovası’na özgü kabul edilir. 2022 tarihli bir çalışma, Ermenistan’daki bir türün de aynı bitki olabileceğini öne sürüyor.'],
 ['Ekşisu kılıçotu','Gladiolus hamzaoglui','Süsengiller','Tehlikede (EN, türü tanımlayanların değerlendirmesi)','#e58aa8','Soğanlı, çok yıllık bir bitkidir. Boyu 40–50 cm, çiçekleri gül pembesidir. Haziran sonu ile Temmuz arasında çiçek açar.','Resmî listede Gladiolus halophilus (çorak kılıçotu) adıyla geçer. Erzincan’daki bitkiler 2021’de ayrı bir tür olarak tanımlandı. Hangi adın kullanılacağı uzmana sorulacak.'],
 ['Boncuk sarımsak','Allium sieheanum','Nergisgiller','Düşük riskli (LC, IUCN)',null,'Soğanlı bir bitkidir. 900–1.200 m arasında, tuzlu sulak alanlarda ve çayırlarda yetişir.',''],
 ['Tunceli çivitotu','Isatis spectabilis','Turpgiller','Tehlike sınıfı bulunamadı',null,'Büyük, çok dallı ve piramit biçimli çiçek kümesiyle tanınır.',''],
 ['Türkçe adı doğrulanamadı','Anthemis wiedemanniana','Papatyagiller','Tehlike sınıfı bulunamadı',null,'Papatyaya benzer, tek yıllık bir ottur. Bugün Cota wiedemanniana adıyla da geçer.','']];
const turHtml=t=>`<article class="tur"><h4>${t[4]?`<i style="background:${t[4]}" title="Çiçek rengi"></i>`:''}${t[0]}</h4><p class="soluk"><em>${t[1]}</em>, ${t[2].toLocaleLowerCase('tr')}</p><p><b>${t[3]}</b></p><p>${t[5]}</p>${t[6]?`<p class="soluk">${t[6]}</p>`:''}</article>`;
const satir=(a,b)=>`<tr><td>${a}</td><td>${b}</td></tr>`;

// ---------- SAYFA ----------
const MESIRE_HA=18.4; // OpenStreetMap'teki mesire alanı sınırının alanı
const mesireOrta=()=>{const p=KATMAN.mesire[0];return[p.reduce((a,q)=>a+q[0],0)/p.length,p.reduce((a,q)=>a+q[1],0)/p.length]};
// Ortası kesin korunacak alanın içinde kalan hücreler
let korunan=null;
function korunanHucre(){
  if(!korunan){const h=KORUMA.map(p=>Array.isArray(p[0][0])?p[0]:p);
    korunan=HUCRE.map((c,i)=>{const[y,x]=enBoy(c[1]+5,c[2]+5);return h.some(p=>{let ic=false;for(let a=0,b=p.length-1;a<p.length;b=a++)if((p[a][0]>y)!==(p[b][0]>y)&&x<(p[b][1]-p[a][1])*(y-p[a][0])/(p[b][0]-p[a][0])+p[a][1])ic=!ic;return ic})?i:-1}).filter(i=>i>=0)}
  return korunan;
}
const su_km=()=>KATMAN.su.reduce((t,p)=>{for(let i=1;i<p.length;i++)t+=hr.distance(p[i-1],p[i]);return t},0)/1e3;
function korumaKur(){
  $('koruma').innerHTML=`
  <p class="soluk">Sazlığın neden korunduğu, burada yaşayan özel türler ve onları etkileyen su, toprak ve insan yoğunluğu.</p>
  <h3>Koruma durumu</h3><div id="kDurum"></div>
  <ul><li><b>Kesin korunacak hassas alan:</b> iki parça, 23,6 ve 17,7 hektar. Haritada kırmızı kesik çizgidir (Resmî Gazete, 23.05.2025).</li>
  <li><b>Nitelikli doğal koruma alanı</b> ile <b>sürdürülebilir koruma ve kontrollü kullanım alanı:</b> sınırları henüz haritada yok.</li>
  <li><b>Sulak alan:</b> 8.736 hektarlık bölge ulusal öneme haiz sulak alan olarak tescillidir.</li></ul>
  <div class="dizi"><button type="button" class="ana" id="kHarita">Haritada göster</button></div>
  <h3>Ziyaretçi ne yapmalı?</h3><ul><li>Sazlığa girmeyin, yoldan veya mesire alanından izleyin.</li><li>Bitki koparmayın, soğan sökmeyin.</li><li>Ateş yakmayın. Duman görürseniz 112’yi arayın.</li><li>Nadir bir bitki görürseniz yerini internette paylaşmayın.</li></ul>
  <h3>Endemik bitkiler</h3><p class="soluk">Endemik, yalnızca belli bir bölgede yetişen demektir. Sazlıkta 258 bitki türü kayıtlıdır, resmî listeye göre 5’i endemiktir. Toplanmasınlar diye yerleri burada gösterilmez.</p>${TURLER.map(turHtml).join('')}
  <h3>Kuşlar ve öteki hayvanlar</h3><p>Resmî kayıtlara göre 90 kuş, 7 memeli, 5 sürüngen ve 2 iki yaşamlı türü vardır. Turna burada ürer. Elmabaş patka dünya ölçeğinde duyarlı (VU), pasbaş patka tehdide yakın (NT) türdür. Kaynak suları kışın donmadığı için alan kışın da önemlidir.</p>
  <h3>Su kaynakları</h3><table><tbody>${satir('Kaynak göleti (haritada)',KATMAN.gol.length)}${satir('Kanal ve dere (çevre dahil)',tr(su_km())+' km')}${satir('Uydudan görülen en geniş açık su','25 ha, ilkbahar')}${satir('Ağustos–Kasım açık su','Neredeyse yok')}${satir('Mesire kaynağı','Saniyede 1–10&nbsp;L')}${satir('Mesire kaynağının pH’si','6,1–6,2')}</tbody></table>
  <p>Sazlığı yer altı suyu, kaynaklar ve dereler besler. Kaynaklar sazların sık olduğu yerlerde çıkar ve kışın donmaz. Bir jeoloğun basına verdiği bilgiye göre alanda ekşi su, kükürtlü su, tatlı su, sıcak su ve maden suyu bulunur.</p>
  <p>Ortadan geçen büyük boşaltma kanalı suyu Fırat’a taşır. 1950’lerden beri açılan kanallar yer altı suyunu düşürdü, batıdaki ıslak çayırların çoğunu kuruttu.</p><p class="soluk">Uydu, kamışın altındaki suyu göremez. Su derinliği ve debisi için canlı ölçüm yoktur.</p>
  <h3>Toprak yapısı</h3><div id="kToprak"></div>
  <table><thead><tr><th>Özellik</th><th>Ölçüm</th><th>Model</th></tr></thead><tbody><tr><td>Bünye</td><td>Killi, ağır killi</td><td>Kil %${ort(6)}, kum %${ort(7)}</td></tr><tr><td>pH</td><td>8,15–9,10</td><td>${ort(8,1)}</td></tr><tr><td>Organik madde</td><td>%9,8–14,2</td><td>–</td></tr><tr><td>Kireç</td><td>%5,8–31,4</td><td>–</td></tr><tr><td>Tuz</td><td>%0,05–0,23</td><td>–</td></tr></tbody></table>
  <p class="soluk">Ölçüm, Erzincan sütotunun yetiştiği yerlerden alınan topraktır (Aslay ve Kandemir, 2009). Model, sazlığın SoilGrids ortalamasıdır. Model pH’yi ölçümden düşük gösteriyor. Toprak değerleri risk hesabına girmez.</p>
  <h3>Mesire alanı yoğunluğu</h3><div id="kMesire"></div>
  <p>Erzincan’daki beş dinlenme yerini karşılaştıran bir araştırmada (524 geçerli anket) en çok gidilen yer %45,8 ile Ekşisu Mesire Alanı çıktı. Merkez ilçenin nüfusu 166.181’dir (2022).</p>
  <p class="soluk">Alanın günlük ziyaretçi sayısı yayımlanmamış. Gözlem bölümünden kişi sayısı girerseniz uygulama hektara düşen kişiyi hesaplar. Bu sayı şimdilik risk puanına katılmaz.</p>
  <div class="dizi"><button type="button" id="kSay">Kişi sayısı ekle</button></div>
  <h3>Başlıca tehditler</h3><ul><li><b>Kurutma:</b> kanallar yer altı suyunu düşürüyor. En önemli neden budur.</li><li><b>Saz yakma:</b> 2011’de 160 hektar yandı.</li><li><b>Aşırı otlatma:</b> hayvanlar genç sürgünleri yiyor.</li><li><b>Kirlilik ve doldurma:</b> atık su, çöp ve moloz.</li><li><b>Kum ocağı, yapılaşma ve mesire alanının genişlemesi.</b></li></ul>
  <details><summary>Bu sayfanın kaynakları</summary><ul>
  <li>Koruma sınırı: Resmî Gazete, 23.05.2025, sayı 32908, Karar 9872.</li>
  <li>Tür sayıları ve endemik listesi: DKMP 13. Bölge Müdürlüğü, Sulak Alanlar sayfası.</li>
  <li>Erzincan sütotu: Matthews (1975), Flora of Turkey 5; Aslay ve Kandemir (2009), erzifbed 2(1); Güzel (2022), Phytotaxa 531(3); IUCN Kırmızı Listesi.</li>
  <li>Kılıçotu: Tekşen, Duman ve Sağıroğlu (2021), Phytotaxa 496(3). Türkçe adlar: Kandemir ve ark. (2022), Bağbahçe 9(1).</li>
  <li>Boncuk sarımsak: IUCN Kırmızı Listesi (2018). Çivitotu: Davis (1964), Notes RBG Edinburgh.</li>
  <li>Kanallar, su ve tehditler: Baylan ve Karadeniz (2018), doi 10.15666/aeer/1601_199223; Doğa Derneği, eksisu.com; Nefes gazetesi, 08.05.2026.</li>
  <li>Mesire anketi: Yalçınyavuz ve Yılmaz (2016), doi 10.17475/kastorman.289745. Nüfus: TÜİK. Alan: OpenStreetMap.</li>
  <li>Hava kalitesi: CAMS ENSEMBLE, Copernicus Atmosfer İzleme Servisi, Open-Meteo aracılığıyla.</li></ul></details>`;
  $('kHarita').onclick=()=>{sayfaAc('harita');VEKTOR.koruma[1].addTo(hr);hr.fitBounds(L.latLngBounds(KORUMA.flat(Infinity).reduce((a,v,i)=>(i%2?a[a.length-1].push(v):a.push([v]),a),[])),{padding:[30,80]})};
  $('kSay').onclick=()=>{sayfaAc('gozlem');$('gTur').value='kalabalik';$('gTur').onchange();$('gAdet').focus()};
}
function ort(k,b=0){return tr(COGRAFYA.reduce((t,c)=>t+c[k],0)/COGRAFYA.length,b)}
function korumaYaz(){
  if(!$('koruma').firstChild)korumaKur();
  const k=korunanHucre();
  if(sonuc){const s=v=>k.filter(i=>sonuc.hucre[i].sinif===v).length,ne=senaryoVar()?'Senaryoda':secim.tur==='simdi'?'Şu an':tarihAd(secim.tarih,{day:'numeric',month:'long',year:'numeric'})+' için';
    $('kDurum').innerHTML=`<p>${ne} kesin korunacak alandaki ${k.length} hücrenin risk durumu:</p><div class="deger">${[3,2,1].map(v=>kutu(SINIF[v]+' risk',`<span class="im" style="background:${RENK[v]}"></span>${s(v)}`)).join('')}</div>`}
  $('kToprak').innerHTML=toprak&&toprak.simdi&&toprak.simdi.soil_moisture_0_to_7cm!=null?`<p class="soluk">Hava modeli, ilk 7 cm, ${anYaz(toprak.simdi.time)}</p><div class="deger">${kutu('Toprak nemi','%'+tr(toprak.simdi.soil_moisture_0_to_7cm*100))}${kutu('Toprak sıcaklığı',tr(toprak.simdi.soil_temperature_0_to_7cm,1)+' °C')}</div>`:'<p class="soluk">Canlı toprak verisi alınamadı.</p>';
  const g=gozlem.filter(o=>o.tur==='kalabalik'),y=o=>tr(o.adet/MESIRE_HA,1);
  $('kMesire').innerHTML=g.length?`<div class="deger">${kutu('Son sayım, '+new Date(g[0].an).toLocaleDateString('tr-TR',{day:'numeric',month:'short'}),tr(g[0].adet)+' kişi')}${kutu('Hektar başına',y(g[0])+' kişi')}${kutu('En kalabalık sayım',tr(Math.max(...g.map(o=>o.adet)))+' kişi')}</div>`:`<p>Alan ${tr(MESIRE_HA,1)} hektardır. Henüz kişi sayımı yok.</p>`;
}
