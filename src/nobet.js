// v5.50 · Nöbet atama kuralları (saf işlevler; ekran Nobet.jsx, kayıt ve son kontrol sunucuda: nobet_ata / nobet_geri)
export const NEDEN=[["hasta","Raporlu / hasta","🏥"],["izinli","İzinli","🌴"],["tesis","Başka tesiste","🏢"],["degisim","Yer değiştirdi","🔁"],["diger","Diğer","✏️"]];
export const nedenAd=k=>(NEDEN.find(n=>n[0]===k)||[])[1]||"";
const GUN=["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"],AY=["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];
const DURUM={day:"o gün gündüz",night:"o gece nöbette",weekend_day:"o gün gündüz nöbetinde",rest:"o gün nöbet izinli",weekly_off:"o gün tatilde",holiday:"o gün tatilde",leave:"o gün izinli yazılı"};
const iki=n=>String(n).padStart(2,"0"),oku=s=>{const[y,m,g]=String(s).split("-").map(Number);return new Date(y,m-1,g);};
export const gunEkle=(s,n)=>{const d=oku(s);d.setDate(d.getDate()+n);return `${d.getFullYear()}-${iki(d.getMonth()+1)}-${iki(d.getDate())}`;};
export const gunAd=s=>{const d=oku(s);return `${d.getDate()} ${AY[d.getMonth()]} ${GUN[d.getDay()]}`;};
export const nobetAd=(g,tur)=>`${gunAd(g)} ${tur==="night"?"gecesi":tur==="weekend_day"?"gündüz nöbeti":"gündüz"}`;
export const birim=p=>p?.department||"mekanik";
// Kimler gelebilir: önce sorunsuzlar (nöbet tutanlar, o ay az tutan üstte; atamayı yapan kendisi en altta), sonra dikkat gerekenler, en sonda yazılamayanlar
export function adaylar({gun,tur,bolum,cikan,kisiler,gunler,izinler,ben}){
  const bul=(d,id)=>(gunler[d]||[]).find(s=>s.personnel_id===id),ay=gun.slice(0,7),say={},tutan=new Set(),listede=new Set();
  Object.keys(gunler).forEach(d=>(gunler[d]||[]).forEach(s=>{listede.add(s.personnel_id);if(s.shift_type===tur){tutan.add(s.personnel_id);if(d.slice(0,7)===ay)say[s.personnel_id]=(say[s.personnel_id]||0)+1;}}));
  return kisiler.filter(p=>p.id!==cikan&&!["admin","amir"].includes(p.user_role)&&(listede.has(p.id)||(p.active&&p.user_role!=="viewer"))).map(p=>{
    const o=bul(gun,p.id),y=bul(gunEkle(gun,1),p.id),d=bul(gunEkle(gun,-1),p.id),ayni=!bolum||birim(p)===bolum,dikkat=[];let olmaz="";
    const izinde=izinler.some(l=>l.status==="approved"&&l.personnel_id===p.id&&l.leave_type!=="hourly"&&(Array.isArray(l.dates)?l.dates:[]).includes(gun));
    // Onay bekleyen izin: kişi istediyse uyarı; yoklamada "sözlü izin" yazıldıysa atama kaydedilince o izin sunucuda kalkar (v568g)
    const istek=izinler.find(l=>["pending_chef","pending_manager"].includes(l.status)&&l.personnel_id===p.id&&l.leave_type!=="hourly"&&(Array.isArray(l.dates)?l.dates:[]).includes(gun)),sozlu=/\[Sözlü izin\]/.test(istek?.reason||"");
    if(o?.shift_type===tur)olmaz=tur==="day"?"zaten o gün gündüz":"zaten bu nöbette";
    else if(o?.shift_type==="night")olmaz="o gece nöbette";
    else if(o?.shift_type==="weekend_day"&&tur==="day")olmaz="o gün gündüz nöbetinde";
    else if(izinde)olmaz="o gün onaylı izinli";
    else if(!p.active&&!o)olmaz="pasif kayıtlı";
    else if(!ayni&&!cikan)olmaz=birim(p)==="elektrik"?"elektrik ekibinden":"mekanik ekibinden";
    else{
      if(o?.shift_type==="leave")dikkat.push("o gün izinli yazılı");
      if(istek&&!sozlu)dikkat.push("o gün izin istemiş, onay bekliyor");
      if(d?.shift_type==="night")dikkat.push(tur==="night"?"üst üste iki gece olur":"bir gece önce nöbetteydi");
      if(tur==="night"&&y?.shift_type==="night")dikkat.push("ertesi gece de nöbette");
      if(tur==="night"&&y?.shift_type==="weekend_day")dikkat.push("ertesi günkü gündüz nöbeti boşalır");
      if(tur==="night"&&o?.shift_type==="weekend_day")dikkat.push("o günkü gündüz nöbeti boşalır");
    }
    return{p,olmaz,dikkat,durum:!olmaz&&sozlu?"sözlü izinli yazılı, kaydedince o izin kalkar":o?(o.shift_type==="leave"?"":DURUM[o.shift_type]||""):"çizelgede yok",sayi:say[p.id]||0,tutan:tutan.has(p.id),ayni,sinif:olmaz?2:dikkat.length?1:0};
  }).sort((a,b)=>a.sinif-b.sinif||(a.p.id===ben)-(b.p.id===ben)||b.tutan-a.tutan||a.sayi-b.sayi||String(a.p.full_name).localeCompare(String(b.p.full_name),"tr"));
}
// Kaydedince ne olacağı, düz cümleyle
export function ozet({gun,tur,cikan,giren,neden,isGunu,bugun}){
  const e=gunEkle(gun,1),s=[],gece=tur==="night",gunduz=tur==="day",yazi=nedenAd(neden).toLocaleLowerCase("tr-TR");
  if(cikan)s.push(neden==="degisim"?`${cikan}: ${isGunu(gun)?"o gün gündüz çalışır":"o gün tatil yapar"}${gece?isGunu(e)?", ertesi gün de gelir":", ertesi gün tatil":""}.`:`${cikan}: ${gunduz?"o gün çalışmaz":"bu nöbetten düşer"}, ${yazi} yazılır.`);
  if(giren)s.push(`${giren}: ${nobetAd(gun,tur)} ${gunduz?"mesaide":"nöbette"}${gece?", ertesi gün nöbet izinli":""}.`);
  else s.push(gunduz?"Yerine kimse yazılmaz.":gun>bugun?"Yerine kimse yazılmaz. Sabah 08:30'da ve o gün 15:00'te hatırlatılır.":gun===bugun?`Yerine kimse yazılmaz, bu ${gece?"gece":"gün"} bu sıra boş kalır.`:"Yerine kimse yazılmaz, bu nöbet boş görünür.");
  return s;
}
// Nöbetçisi olmayan geceler ve tatil gündüzleri (sunucudaki nobet_bosluk ile aynı kural)
export function bosluklar(gunler,kisi,bas,n,isGunu){
  const out=[];
  for(let i=0;i<n;i++){const d=gunEkle(bas,i),l=gunler[d];if(!l||!l.length)continue;
    ["night",...(isGunu(d)?[]:["weekend_day"])].forEach(t=>["mekanik","elektrik"].forEach(b=>{if(!l.some(s=>s.shift_type===t&&birim(kisi.get(s.personnel_id))===b))out.push({gun:d,tur:t,bolum:b});}));}
  return out;
}
export const boslukYazi=x=>`${x.tur==="night"?"Gece":"Gündüz nöbeti"}: ${x.bolum} nöbetçi yok`;
