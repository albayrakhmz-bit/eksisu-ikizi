'use strict';
// Hayvan sayacı: telefondaki kamera görüntüsünde hayvanları bulur, dikey orta çizgiyi geçenleri sayar.
const $=i=>document.getElementById(i),HAYVAN={sheep:'koyun',cow:'sığır',horse:'at'},ESIK=.45;
const al=(k,v)=>{try{return JSON.parse(localStorage.getItem('eksisu-s-'+k))??v}catch{return v}},yaz=(k,v)=>{try{localStorage.setItem('eksisu-s-'+k,JSON.stringify(v))}catch{}};
const gun=()=>new Date().toLocaleDateString('sv-SE');
let kayit=al('gun',null);const taze=()=>{if(!kayit||kayit.gun!==gun())kayit={gun:gun(),koyun:0,sığır:0,at:0,gonderilen:0}};taze();
const toplam=()=>kayit.koyun+kayit.sığır+kayit.at;
function goster(){$('say').textContent=toplam();$('ayrinti').textContent=`${kayit.koyun} koyun, ${kayit.sığır} sığır, ${kayit.at} at`}

// İzleme: her hayvanı bir önceki karedeki en yakın hayvanla eşler. Çizginin öbür yanına geçen bir kez sayılır.
const PAY=.03; // çizginin iki yanındaki kararsız bölge (genişliğin %3'ü), titreme yanlış saydırmasın diye
let izler=[];
function izle(kutular,gen){
  const yeni=kutular.map(k=>({x:k.bbox[0]+k.bbox[2]/2,y:k.bbox[1]+k.bbox[3]/2,b:Math.max(k.bbox[2],k.bbox[3]),tur:HAYVAN[k.class]})),cift=[];
  izler.forEach((z,i)=>yeni.forEach((n,j)=>{const s=z.kayip+1,d=Math.hypot(z.x+z.hx*s-n.x,z.y+z.hy*s-n.y);if(d<Math.max(z.b,n.b)*.8)cift.push([d,i,j])}));
  cift.sort((a,b)=>a[0]-b[0]);const zi=new Set,nj=new Set;let gecen=0;
  for(const[,i,j]of cift){if(zi.has(i)||nj.has(j))continue;zi.add(i);nj.add(j);const z=izler[i],n=yeni[j];const s=z.kayip+1;z.hx=z.hx*.5+(n.x-z.x)/s*.5;z.hy=z.hy*.5+(n.y-z.y)/s*.5;z.x=n.x;z.y=n.y;z.b=n.b;z.kayip=0; // hız: kısa süre kaybolan hayvanın yeri tahmin edilir
    const yan=n.x<gen*(.5-PAY)?-1:n.x>gen*(.5+PAY)?1:0;if(yan&&z.yan&&yan!==z.yan&&!z.sayildi){z.sayildi=true;taze();kayit[n.tur]++;gecen++}if(yan)z.yan=yan}
  izler=izler.filter((z,i)=>zi.has(i)||++z.kayip<8);
  yeni.forEach((n,j)=>{if(!nj.has(j))izler.push({...n,hx:0,hy:0,kayip:0,sayildi:false,yan:n.x<gen*(.5-PAY)?-1:n.x>gen*(.5+PAY)?1:0})});
  if(gecen){yaz('gun',kayit);goster()}return gecen;
}

let model=null,akis=null,video=null,calisiyor=false,tur=0;
async function modelAl(){if(!model){$('durumY').textContent='Yapay zekâ modeli yükleniyor…';model=await cocoSsd.load({base:'lite_mobilenet_v2'})}return model}
const c=$('tuval'),g=c.getContext('2d');
function ciz(k,w,h,kutular,cizgi){
  const o=Math.min(1,960/w);c.width=Math.round(w*o);c.height=Math.round(h*o);g.drawImage(k,0,0,c.width,c.height);g.lineWidth=3;g.font='600 16px Barlow,sans-serif';
  if(cizgi){g.strokeStyle='#e9c766';g.beginPath();g.moveTo(c.width/2,0);g.lineTo(c.width/2,c.height);g.stroke()}
  for(const b of kutular){const[x,y,bw,bh]=b.bbox.map(q=>q*o);g.strokeStyle='#8cdc84';g.strokeRect(x,y,bw,bh);g.fillStyle='#10292a';g.fillRect(x,y,68,22);g.fillStyle='#fff';g.fillText(HAYVAN[b.class],x+5,y+16)}
}
const bul=async(k)=>(await model.detect(k,60,ESIK)).filter(b=>HAYVAN[b.class]);
function durdur(){calisiyor=false;tur++;if(akis)akis.getTracks().forEach(t=>t.stop());akis=null;if(video)video.pause();$('dur').disabled=true;$('kamera').disabled=false}
async function videoCalistir(v){
  const no=++tur;video=v;izler=[];calisiyor=true;$('dur').disabled=false;$('durumY').textContent='Sayılıyor.';
  while(calisiyor&&no===tur&&!v.ended){if(v.readyState>=2){const k=await bul(v);if(no!==tur)return;izle(k,v.videoWidth);ciz(v,v.videoWidth,v.videoHeight,k,true)}await new Promise(r=>setTimeout(r,60))}
  if(no===tur){durdur();$('durumY').textContent='Video bitti.'}
}
$('kamera').onclick=async()=>{try{durdur();$('kamera').disabled=true;await modelAl();akis=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:960}},audio:false});const v=document.createElement('video');v.muted=v.playsInline=true;v.srcObject=akis;await v.play();videoCalistir(v)}catch(h){durdur();$('durumY').textContent=h.name==='NotAllowedError'?'Kamera izni verilmedi. Tarayıcı ayarlarından izin verin.':'Kamera açılamadı. Fotoğraf veya video seçebilirsiniz.'}};
$('dur').onclick=()=>{durdur();$('durumY').textContent='Durduruldu.'};
$('dosya').onchange=async e=>{const f=e.target.files[0];if(!f)return;durdur();const u=URL.createObjectURL(f);
  try{await modelAl();if(f.type.startsWith('video')){const v=document.createElement('video');v.muted=v.playsInline=true;v.src=u;await v.play();videoCalistir(v)}
    else{const r=new Image;r.src=u;await r.decode();const k=await bul(r);ciz(r,r.naturalWidth,r.naturalHeight,k,false);$('durumY').textContent=`Fotoğrafta ${k.length} hayvan bulundu. Fotoğraf günlük sayıya eklenmez.`}
  }catch{$('durumY').textContent='Dosya açılamadı veya model yüklenemedi. İnternet bağlantısını kontrol edin.'}};
$('sifirla').onclick=()=>{const b=$('sifirla');if(b.dataset.emin){kayit=null;taze();yaz('gun',kayit);goster();b.textContent='Bugünün sayısını sil';delete b.dataset.emin}else{b.dataset.emin=1;b.textContent='Silinsin mi?';setTimeout(()=>{b.textContent='Bugünün sayısını sil';delete b.dataset.emin},4000)}};
$('anahtar').value=al('anahtar','');$('anahtar').onchange=()=>yaz('anahtar',$('anahtar').value.trim());
// Son gönderimden bu yana geçen hayvan sayısı ThingSpeak kanalının 1. alanına yazılır
setInterval(async()=>{const a=al('anahtar','');taze();const n=toplam()-kayit.gonderilen;if(!a||n<=0)return;try{const r=await fetch('https://api.thingspeak.com/update',{method:'POST',body:new URLSearchParams({api_key:a,field1:n})});if(r.ok&&+(await r.text())>0){kayit.gonderilen+=n;yaz('gun',kayit)}}catch{}},6e4);
goster();
