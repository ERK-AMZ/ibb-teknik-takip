// v5.48 · İş yükü hesapları (saf işlevler; ekran Yuk.jsx, asıl hesap sunucuda: yuk_hesapla / yuk_benzet)
export const iki=n=>String(n).padStart(2,"0");
export const gunStr=d=>`${d.getFullYear()}-${iki(d.getMonth()+1)}-${iki(d.getDate())}`;
export const gunEkle=(s,n)=>{const[y,m,g]=s.split("-").map(Number);return gunStr(new Date(y,m-1,g+n));};
export const saat=dk=>`${iki(8+Math.floor(dk/60))}:${iki(dk%60)}`; // 08:00'den dakika → saat
export const sureYaz=dk=>{const d=Math.round(Number(dk)||0);if(d<60)return `${d} dk`;if(d<1440){const h=Math.floor(d/60),m=d%60;return m?`${h} sa ${m} dk`:`${h} sa`;}return `${Math.round(d/1440)} gün`;};
export const virgul=(x,b=1)=>Number(x||0).toLocaleString("tr-TR",{maximumFractionDigits:b,minimumFractionDigits:0});
export const oran=(a,b)=>b>0?Math.round(100*a/b):0;
// Doluluk bölgeleri: ad + renk birlikte (renk tek başına anlam taşımaz)
export const BOLGE=[{a:0,b:25,k:"bos",ad:"Sakin",r:"#8FA3B8"},{a:25,b:55,k:"normal",ad:"Normal",r:"#0aac23"},{a:55,b:85,k:"yogun",ad:"Yoğun",r:"#fbb315"},{a:85,b:Infinity,k:"tasti",ad:"Çok yoğun",r:"#dc3c3d"}];
export const bolge=y=>BOLGE.find(z=>y<z.b)||BOLGE[3];
export const gunYuk=g=>oran((g.is_dk||0)+(g.rutin||0),g.kap||0);
// Verilen günlerde işlerin en az %90'ını 30 dk içinde başlatan en az kişi
export function yeten(gunler){
  const t=new Map();
  gunler.forEach(g=>{const b=g.benzet||[];if(!b.length)return;const son=b[b.length-1];
    for(let n=1;n<=12;n++){const x=b.find(q=>q.n===n)||(n>son.n?son:null);if(!x)continue;const o=t.get(n)||{n,tam:0,tot:0,bek:0};o.tam+=x.tam;o.tot+=x.tot;o.bek=Math.max(o.bek,x.bek);t.set(n,o);}});
  const l=[...t.values()].filter(x=>x.tot>0).sort((a,b)=>a.n-b.n);
  return{liste:l,n:(l.find(x=>x.tam>=0.9*x.tot)||{}).n||null};
}
export function donemOzet(gunler){
  const g=gunler.filter(x=>x.is_gunu&&x.kisi>0),top=k=>g.reduce((s,x)=>s+(Number(x[k])||0),0);
  const kap=top("kap"),is=top("is_dk"),rutin=top("rutin"),y=yeten(g),kg=top("kisi");
  return{gun:g.length,kisiGun:kg,kisiOrt:g.length?kg/g.length:0,isN:top("is_n"),isOrt:g.length?top("is_n")/g.length:0,kap,is,rutin,yuk:oran(is+rutin,kap),isGun:is/480,rutinGun:rutin/480,bosGun:Math.max(0,(kap-is-rutin)/480),
    gelen:top("gelen"),g30:top("g30"),ayni:top("ayni"),gec:top("gec"),g30y:oran(top("g30"),top("gelen")),ayniy:oran(top("ayni"),top("gelen")),olcu:oran(top("olcu"),top("is_n")),yeten:y.n,liste:y.liste};
}
// Güne tek cümle: "çok yoğundu" sözünün sayısal karşılığı
export function gunCumle(g){
  if(!g.kisi)return g.is_n?`${g.is_n} iş yapıldı, yoklamada kişi yok.`:"Kayıtlı vardiya ve iş yok.";
  const p=[`${g.kisi} kişi vardı`,`${g.is_n} iş yapıldı`];
  let s=p.join(", ")+".";
  if(g.gereken&&g.is_n)s+=g.gereken<g.kisi?` ${g.gereken} kişi yeterdi.`:g.gereken===g.kisi?" Kişi sayısı tam yetti.":` ${g.gereken} kişi gerekirdi.`;
  if(g.gelen)s+=` Gelen ${g.gelen} işin ${g.g30}'${ek(g.g30)} 30 dk içinde alındı.`;
  return s;
}
// Geç kalmanın sebebi yoğunluk mu? Sakin (yük <%25) ve yoğun (≥%25) günlerin 30 dakika oranı yan yana.
export function gecKalma(gunler){
  const g=gunler.filter(x=>x.is_gunu&&x.kisi>0&&x.gelen>0),grup=f=>{const l=g.filter(f),gelen=l.reduce((s,x)=>s+x.gelen,0),g30=l.reduce((s,x)=>s+x.g30,0);return{gun:l.length,gelen,g30,y:oran(g30,gelen)};};
  const az=grup(x=>gunYuk(x)<25),cok=grup(x=>gunYuk(x)>=25);
  return{az,cok,sonuc:az.gun<3||cok.gun<3||az.gelen<10||cok.gelen<10?"az":cok.y<az.y-10?"evet":"hayir"};
}
// 3'ü, 4'ü, 6'sı… (iyelik eki)
export function ek(n){const s=String(Math.abs(Math.trunc(n))),b=Number(s.slice(-1));if(n===0)return "ı";if(b===0){const o=Number(s.slice(-2,-1)),y={1:"u",2:"si",3:"u",4:"ı",5:"si",6:"ı",7:"i",8:"i",9:"ı"};return o?y[o]:"ü";}return{1:"i",2:"si",3:"ü",4:"ü",5:"i",6:"sı",7:"si",8:"i",9:"u"}[b];}
export function tepe(egri){let t=-1,v=0;(egri||[]).forEach((x,i)=>{if(x>v){v=x;t=i;}});return t<0?null:{i:t,v,saat:saat(t*15)};}
export function aralik(tur,bugun,bas){
  if(tur==="hafta"){const d=new Date(bugun+"T12:00:00"),g=(d.getDay()+6)%7;return[gunEkle(bugun,-g-7),gunEkle(bugun,-1)];}
  if(tur==="ay"){const a=bugun.slice(8)>"07"?bugun.slice(0,7):gunEkle(bugun.slice(0,7)+"-01",-1).slice(0,7);return[a+"-01",gunEkle(gunEkle(a+"-28",4).slice(0,7)+"-01",-1)];}
  return[bas||"2026-12-01",bugun];
}
