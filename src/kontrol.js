// v5.49 · Günlük kontrol: saf işlevler (ekran Kontrol.jsx; kurallar ve sınırlar sunucuda: gk_*)
export const sayiYaz=x=>Number(x).toLocaleString("tr-TR",{maximumFractionDigits:2});
const ilkBuyuk=s=>{const k=String(s||"").toLocaleLowerCase("tr-TR");return k.charAt(0).toLocaleUpperCase("tr-TR")+k.slice(1);};
const birimli=(x,b)=>b==="%"?`%${sayiYaz(x)}`:`${sayiYaz(x)}${b?" "+b:""}`;
export const durumYaz=ilkBuyuk; // "KAPALI" → "Kapalı", "HATA YOK" → "Hata yok"
export const degerYaz=r=>r.tip==="durum"?(r.durum?durumYaz(r.durum):"–"):r.sayi==null?"–":birimli(r.sayi,r.birim);
export const aralikYaz=r=>r.tip!=="sayi"?"":r.alt!=null&&r.ust!=null?(r.birim==="%"?`%${sayiYaz(r.alt)} – %${sayiYaz(r.ust)}`:`${sayiYaz(r.alt)} – ${birimli(r.ust,r.birim)}`):r.alt!=null?`en az ${birimli(r.alt,r.birim)}`:r.ust!=null?`en çok ${birimli(r.ust,r.birim)}`:"";
export const SD={normal:{k:"normal",i:"✓",ad:"normal"},uyari:{k:"uyari",i:"!",ad:"sınır dışı"},kritik:{k:"kritik",i:"‼",ad:"tehlikeli"},yok:{k:"yok",i:"✕",ad:"atlandı"},okunmuyor:{k:"okunmuyor",i:"?",ad:"okunmuyor"}};
export const satirDurum=r=>r.eksik?SD[r.eksik]||SD.yok:SD[r.sonuc]||SD.normal;
export function turDurum(t){
  if(!t||!t.foto)return{k:"yok",yazi:"Yapılmadı"};
  if(!t.okundu)return{k:"bekliyor",yazi:`${t.foto} fotoğraf okunmayı bekliyor`};
  const d=(t.uy||0)+(t.kr||0),p=[];if(t.eks)p.push(`${t.eks} atlandı`);if(d)p.push(`${d} sınır dışı`);
  return p.length?{k:"sorun",yazi:p.join(", ")}:{k:"tam",yazi:`${t.ist} cihazın hepsi var`};
}
const ekle=(s,n)=>{const[y,m,g]=s.split("-").map(Number),d=new Date(Date.UTC(y,m-1,g+n));return d.toISOString().slice(0,10);};
// Bugünden geriye gün listesi. Grup açılmadan önceki günler listeye girmez; saati gelmemiş tur "yapılmadı" sayılmaz.
export function gunler(p,n,saat){
  if(!p?.grup)return[];const s=saat||new Date().toLocaleTimeString("tr-TR",{timeZone:"Europe/Istanbul",hour:"2-digit",minute:"2-digit"}),out=[];
  for(let i=0;i<n;i++){const g=ekle(p.bugun,-i);if(g<p.grup.acildi)break;
    const al=v=>{const t=(p.tur||[]).find(x=>x.gun===g&&x.v===v)||null,d=turDurum(t);
      if(d.k==="yok"){if(i===0&&v==="gunduz"&&s<"13:30")return{t,k:"bekleniyor",yazi:"Bekleniyor"};if(i===0&&v==="gece")return s<"17:00"?{t,k:"erken",yazi:"Akşam yapılacak"}:{t,k:"bekleniyor",yazi:"Bekleniyor"};if(g===p.grup.acildi&&v==="gunduz")return{t,k:"yoktu",yazi:"–"};}
      return{t,...d};};
    out.push({gun:g,gunduz:al("gunduz"),gece:al("gece")});}
  return out;
}
export const sonTur=p=>(p?.tur||[]).find(t=>t.foto>0)||null;
const AY=["Oca","Şub","Mar","Nis","May","Haz","Tem","Ağu","Eyl","Eki","Kas","Ara"],GN=["Paz","Pzt","Sal","Çar","Per","Cum","Cmt"];
export const gunAd=s=>{const[y,m,g]=String(s).split("-").map(Number);return `${g} ${AY[m-1]} ${GN[new Date(Date.UTC(y,m-1,g)).getUTCDay()]}`;};
export function csv(satir){
  const h=x=>{if(x==null)return"";if(typeof x==="number")return String(x).replace(".",",");let s=String(x);if(/^[=+\-@\t]/.test(s))s="'"+s;return/[";\r\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
  const tarih=s=>{const[y,m,g]=String(s).split("-");return `${g}.${m}.${y}`;};
  return "\ufeff"+[["Tarih","Tur","Yapan","Bölüm","Cihaz","Değer","Durum","Birim","Sonuç","Açıklama","Normal en az","Normal en çok"].join(";"),...satir.map(r=>[tarih(r[0]),...r.slice(1).map(h)].join(";")),""].join("\r\n");
}
export function olcek(d,alt,ust){const x=[...d,...(alt!=null?[alt]:[]),...(ust!=null?[ust]:[])].map(Number),a=Math.min(...x),b=Math.max(...x),p=(b-a)*0.1||1;return{a:a-p,b:b+p};}
