// v5.48 · Aylık işler ve sunum. Şef / yönetici ayın işlerini tamamlar, kartı açılmamış işi ekler, sunumu (.pptx) indirir.
// Kayıt sunucudadır: aylik_isler (liste), is_duzelt (düzeltme; önceki hali is_gecmis'te kalır), is_ekle (yapılmış iş).
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { planla, eksikler, tumFotolar, sunumFotolari, kategoriOf, dosyaAdi, sunumUret } from './sunum.js';

const AYLAR=["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];
const KATLAR=[["mekanik","Mekanik"],["elektrik","Elektrik"],["insaat","İnşaat"]];
const iki=n=>String(n).padStart(2,"0");
const ayEkle=(a,n)=>{const[y,m]=a.split("-").map(Number);const d=new Date(y,m-1+n,1);return `${d.getFullYear()}-${iki(d.getMonth()+1)}`;};
const ayAd=a=>`${AYLAR[Number(a.slice(5,7))-1]} ${a.slice(0,4)}`;
// Sunum ayın 5'inde istenir: ayın ilk 10 günü önceki ay açılır
export const varsayilanAy=(n=new Date())=>n.getDate()<=10?ayEkle(buAy(n),-1):buAy(n);
const buAy=(n=new Date())=>`${n.getFullYear()}-${iki(n.getMonth()+1)}`;
const ara=s=>String(s||"").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i");
const kisa=ad=>{const p=String(ad||"").trim().split(/\s+/);return p.length>1?`${p[0]} ${p[p.length-1][0]}.`:p[0]||"?";};
const yerelDT=iso=>{const d=iso?new Date(iso):new Date();return `${d.getFullYear()}-${iki(d.getMonth()+1)}-${iki(d.getDate())}T${iki(d.getHours())}:${iki(d.getMinutes())}`;};
const gunSaat=iso=>{try{return new Date(iso).toLocaleString("tr-TR",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}catch(e){return "";}};
const hataMetni=e=>/failed to fetch|networkerror|load failed/i.test(e?.message||"")?"İnternet yok, kaydedilmedi. Bağlantı gelince tekrar dene.":(e?.message||"İşlem yapılamadı");
const kimlik=()=>{try{return crypto.randomUUID();}catch(e){return Date.now().toString(36)+Math.random().toString(36).slice(2,10);}};
// pending_jobs satırını (iş kartı) düzeltme ekranının biçimine çevirir
export const isSatiri=j=>({id:j.id,is_no:j.is_no,baslik:j.title||"",aciklama:j.description||"",yer:j.location||"",durum:j.status==="done"?"bitti":"acik",acildi:j.created_at,bitti:j.completed_at,
  yapan:j.claimed_by||j.completed_by||j.assigned_to||null,ekip:(Array.isArray(j.team)?j.team:[]),not:j.completed_note==="Telegram'dan kapatıldı"?"":(j.completed_note||""),istek_foto:j.request_photo||null,
  fotolar:[...(Array.isArray(j.extra_photos)?j.extra_photos:[]),j.done_photo].filter(Boolean),kategori:j.kategori||null,sunum:j.sunumda,sunum_foto:j.sunum_foto,z:j.zorluk,puan:null,neden:j.zorluk_neden,cumle:j.sunum_metin||"",foto_not:j.foto_not||null});

function Foto({u,w,h}){const[bozuk,setBozuk]=useState(false);
  if(!u||bozuk)return <div aria-hidden="true" style={{width:w,height:h,borderRadius:8,background:"#EEF1F3",display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,color:"#667085"}}>{u?"?":"yok"}</div>;
  return <img src={u} alt="" loading="lazy" onError={()=>setBozuk(true)} style={{width:w,height:h,objectFit:"cover",borderRadius:8,background:"#EEF1F3",display:"block"}}/>;}

// ═══ Düzeltme ekranı: is=null → yapılmış iş ekle ═══
export function IsDuzelt({T,is,kisiler,onKapat,onKaydedildi}){
  const{C,S,supabase,bildir,uploadFoto,bina,ZR,zorAc}=T,yeni=!is,bitmis=yeni||is.durum==="bitti";
  const ilk=useMemo(()=>{const y=[...new Set([is?.yapan,...(is?.ekip||[])].filter(Boolean))],f=is?tumFotolar(is):[];
    return{baslik:is?.baslik||"",aciklama:is?.aciklama||"",yer:is?.yer||"",kategori:is?(is.kategori||(bitmis?kategoriOf(is):"")):"",not:is?.not||"",cumle:is?.cumle||"",yapanlar:y,bitti:bitmis?yerelDT(is?.bitti):"",sunum:!!is?.sunum,fotolar:f,sec:is?sunumFotolari(is):[]};},[]); // açılıştaki hal; ekran kapanınca biter
  const[f,setF]=useState(()=>({...ilk,fotolar:ilk.fotolar.map(u=>({k:u,url:u,durum:"tamam"}))}));
  const[kayit,setKayit]=useState(false),[hata,setHata]=useState(""),secDeg=useRef(false),istek=useRef(kimlik()),dosya=useRef(null);
  const al=(k,v)=>setF(o=>({...o,[k]:v}));
  const urller=f.fotolar.filter(x=>x.durum==="tamam"&&x.url).map(x=>x.url),yukleniyor=f.fotolar.some(x=>x.durum==="yukleniyor");
  const sec=f.sec.filter(u=>urller.includes(u)).slice(0,2);
  const fark=()=>{const p={};
    if(f.baslik.trim()!==ilk.baslik.trim())p.baslik=f.baslik.trim();
    if(f.yer.trim()!==ilk.yer.trim())p.yer=f.yer.trim();
    if(!bitmis&&f.aciklama.trim()!==ilk.aciklama.trim())p.aciklama=f.aciklama.trim();
    if(f.kategori&&f.kategori!==ilk.kategori)p.kategori=f.kategori;
    if(urller.join("|")!==ilk.fotolar.join("|"))p.fotolar=urller;
    if(bitmis){
      if(f.not.trim()!==ilk.not.trim())p.not=f.not.trim();
      if(f.cumle.trim()!==ilk.cumle.trim())p.cumle=f.cumle.trim();
      if(f.yapanlar.join("|")!==ilk.yapanlar.join("|"))p.yapanlar=f.yapanlar;
      if(yeni||f.bitti!==ilk.bitti)p.bitti=f.bitti?new Date(f.bitti).toISOString():"";
      if(f.sunum!==ilk.sunum)p.sunumda=f.sunum;
      if(secDeg.current&&sec.length)p.sunum_foto=sec;}
    return p;};
  const kirli=()=>{const p=fark();if(yeni)delete p.bitti;return Object.keys(p).length>0||f.fotolar.some(x=>x.durum!=="tamam");};
  const kapat=()=>{if(kayit)return;if(kirli()&&!window.confirm("Kaydetmeden çıkılsın mı?"))return;onKapat();};
  useEffect(()=>()=>{f.fotolar.forEach(x=>{if(x.onizleme)try{URL.revokeObjectURL(x.onizleme);}catch(e){}});},[]); // yalnız kapanışta
  function fotoSec(fl){const d=[...(fl||[])].slice(0,8);if(!d.length)return;
    const y=d.map(x=>({k:kimlik(),durum:"yukleniyor",url:null,onizleme:(()=>{try{return URL.createObjectURL(x);}catch(e){return null;}})()}));
    setF(o=>({...o,fotolar:[...o.fotolar,...y].slice(0,12)}));
    y.forEach((x,i)=>uploadFoto(d[i],is?.id||`yeni-${istek.current}`).then(url=>setF(o=>({...o,fotolar:o.fotolar.map(q=>q.k===x.k?{...q,durum:"tamam",url}:q),sec:o.sec.length<2?[...o.sec,url]:o.sec})),
      e=>{setF(o=>({...o,fotolar:o.fotolar.map(q=>q.k===x.k?{...q,durum:"hata"}:q)}));setHata("Fotoğraf yüklenemedi: "+hataMetni(e));}));}
  const secDokun=u=>{secDeg.current=true;setF(o=>{const s=o.sec.filter(x=>urller.includes(x));return{...o,sec:s.includes(u)?s.filter(x=>x!==u):[...s,u].slice(-2)};});};
  const kisiDokun=id=>al("yapanlar",f.yapanlar.includes(id)?f.yapanlar.filter(x=>x!==id):[...f.yapanlar,id].slice(0,6));
  async function kaydet(){
    setHata("");
    if(yukleniyor){setHata("Fotoğraf yükleniyor, birkaç saniye bekle.");return;}
    if(f.baslik.trim().length<3){setHata("İşin adını yaz.");return;}
    if(bitmis&&!f.yapanlar.length){setHata("İşi yapanı seç.");return;}
    if(bitmis&&!f.bitti){setHata("Bitiş tarihini gir.");return;}
    const p=fark();if(yeni){p.istek=istek.current;p.yapanlar=f.yapanlar;p.kategori=f.kategori||kategoriOf({baslik:f.baslik,not:f.not});}
    if(!yeni&&!Object.keys(p).length){onKapat();return;}
    if(!yeni&&!is.kategori&&f.kategori)p.kategori=f.kategori; // tahmin edilen bölüm de kayda geçer
    setKayit(true);
    try{const{data,error}=yeni?await supabase.rpc("is_ekle",{p_bina:bina,p}):await supabase.rpc("is_duzelt",{p_job:is.id,p});
      if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Kaydedilemedi");
      bildir(yeni?`✓ İş eklendi (#${data.is_no})`:"✓ Kaydedildi");onKaydedildi();
    }catch(e){setHata(hataMetni(e));setKayit(false);}
  }
  const secenek=useMemo(()=>[...kisiler].filter(k=>(k.active&&!["admin","amir"].includes(k.user_role))||ilk.yapanlar.includes(k.id)).sort((a,b)=>(a.full_name||"").localeCompare(b.full_name||"","tr")),[kisiler,ilk]);
  const L=t=><div style={{...S.lbl,marginTop:4}}>{t}</div>,cip=(on)=>({minHeight:40,padding:"8px 12px",borderRadius:999,border:`1.5px solid ${on?C.accent:"#D0D5DD"}`,background:on?C.accentD:C.card,color:on?C.accent:C.text,fontSize:14,fontWeight:on?700:500,fontFamily:"inherit",cursor:"pointer",WebkitAppearance:"none"});
  const zr=ZR[is?.z],uy={background:C.orangeD,color:C.orange,borderRadius:12,padding:"10px 12px",fontSize:13,fontWeight:600,marginBottom:12};
  const notYaz=v=>setF(o=>({...o,not:v,cumle:o.cumle===ilk.cumle?"":o.cumle})); // yazı değişince eski hazır cümle sunuma girmesin
  return(<div data-geri="1" style={S.mod} onClick={kapat}><div role="dialog" aria-label={yeni?"Yapılmış iş ekle":"İşi düzelt"} style={{...S.modC,maxHeight:"92vh"}} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
    <div style={{fontSize:18,fontWeight:800,marginBottom:12}}>{yeni?"Yapılmış iş ekle":<>{is.is_no?<span style={{color:C.muted}}>#{is.is_no} </span>:null}İşi düzelt</>}</div>
    {(is?.neden||"").includes("not başka işe ait")&&<div style={uy}>Yazılan not başka bir işe ait görünüyor. Ne yapıldığını düzelt.</div>}
    {is?.foto_not&&<div style={uy}>{/^Fotoğraf yok/.test(is.foto_not)?`${is.foto_not}. Varsa ekle.`:`Fotoğraf işi göstermiyor${/^fotoğraf işi göstermiyor$/i.test(is.foto_not)?"":`: ${is.foto_not}`}. Doğrusunu ekle, olmayanı ✕ ile çıkar.`}</div>}
    {L("İşin adı")}<textarea aria-label="İşin adı" rows={2} style={{...S.ta,minHeight:48}} value={f.baslik} maxLength={120} placeholder="4. kat bayan WC lavabo tıkalı" onChange={e=>al("baslik",e.target.value.replace(/\n/g," "))}/>
    {L("Yer")}<input aria-label="Yer" style={S.inp} value={f.yer} maxLength={80} placeholder="4. kat bayan WC" onChange={e=>al("yer",e.target.value)}/>
    {!bitmis&&<>{L("Açıklama")}<textarea aria-label="Açıklama" style={{...S.ta,minHeight:64}} value={f.aciklama} maxLength={1000} onChange={e=>al("aciklama",e.target.value)}/></>}
    {bitmis&&<>{L("Ne yapıldı?")}<textarea aria-label="Ne yapıldı?" style={{...S.ta,marginBottom:4}} value={f.not} maxLength={500} placeholder="Tıkalı gider açıldı, sifon temizlenip takıldı." onChange={e=>notYaz(e.target.value)}/>
      <div style={{height:8}}/>{L("Sunumda yazacak cümle")}<textarea aria-label="Sunumda yazacak cümle" style={{...S.ta,minHeight:64,marginBottom:4}} value={f.cumle} maxLength={200} placeholder={f.not.trim()||"Boş bırakırsan yukarıdaki yazı kullanılır"} onChange={e=>al("cumle",e.target.value)}/>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>Boş bırakırsan yukarıdaki yazı kullanılır. Kişi adı yazma.</div></>}
    {L("Bölüm")}<div style={{display:"flex",gap:8,marginBottom:14,flexWrap:"wrap"}}>{KATLAR.map(([k,a])=><button key={k} aria-pressed={f.kategori===k} style={cip(f.kategori===k)} onClick={()=>al("kategori",k)}>{a}</button>)}</div>
    {bitmis&&<>{L("Kim yaptı?")}<div style={{display:"flex",gap:8,marginBottom:14,flexWrap:"wrap"}}>{secenek.map(k=>{const n=f.yapanlar.indexOf(k.id);return<button key={k.id} aria-pressed={n>=0} style={cip(n>=0)} onClick={()=>kisiDokun(k.id)}>{n>=0?"✓ ":""}{kisa(k.full_name)}</button>;})}</div>
      {L("Ne zaman bitti?")}<input aria-label="Ne zaman bitti?" type="datetime-local" style={S.inp} value={f.bitti} max={yerelDT()} onChange={e=>al("bitti",e.target.value)}/></>}
    {L(bitmis?`Fotoğraflar (${urller.length})`:"Fotoğraflar")}
    {bitmis&&urller.length>2&&<div style={{fontSize:12,color:C.dim,marginBottom:8}}>Sunuma girecek 2 fotoğrafı seçmek için üzerine dokun.</div>}
    <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8,marginBottom:14}}>
      {f.fotolar.map(x=>{const on=x.url&&sec.includes(x.url);return(<div key={x.k} style={{position:"relative"}}>
        <button aria-label={on?"Sunumda, çıkar":"Sunuma seç"} disabled={!bitmis||x.durum!=="tamam"} onClick={()=>secDokun(x.url)} style={{display:"block",width:"100%",padding:0,border:`3px solid ${on&&bitmis?C.green:"transparent"}`,borderRadius:12,background:"none",cursor:bitmis?"pointer":"default",overflow:"hidden"}}><Foto u={x.onizleme||x.url} w="100%" h={104}/></button>
        {on&&bitmis&&<span style={{position:"absolute",left:7,bottom:7,background:C.green,color:"#fff",fontSize:11,fontWeight:700,borderRadius:999,padding:"2px 8px"}}>Sunumda</span>}
        {x.durum==="yukleniyor"&&<span style={{position:"absolute",left:7,bottom:7,background:C.text,color:"#fff",fontSize:11,fontWeight:700,borderRadius:999,padding:"2px 8px"}}>Yükleniyor…</span>}
        {x.durum==="hata"&&<span style={{position:"absolute",left:7,bottom:7,background:C.red,color:"#fff",fontSize:11,fontWeight:700,borderRadius:999,padding:"2px 8px"}}>Yüklenemedi</span>}
        <button aria-label="Fotoğrafı çıkar" onClick={()=>al("fotolar",f.fotolar.filter(q=>q.k!==x.k))} style={{position:"absolute",right:2,top:2,width:36,height:36,border:"none",borderRadius:18,background:"rgba(11,18,32,.72)",color:"#fff",fontSize:16,fontWeight:700,cursor:"pointer",lineHeight:1}}>✕</button></div>);})}
      {f.fotolar.length<12&&<button onClick={()=>dosya.current?.click()} style={{height:110,borderRadius:12,border:"1.5px dashed #98A2B3",background:C.bg,color:C.accent,fontSize:14,fontWeight:700,fontFamily:"inherit",cursor:"pointer"}}>＋ Fotoğraf</button>}
    </div>
    <input ref={dosya} type="file" accept="image/*" multiple style={{display:"none"}} aria-hidden="true" tabIndex={-1} onChange={e=>{fotoSec(e.target.files);e.target.value="";}}/>
    {bitmis&&<label style={{display:"flex",alignItems:"center",gap:10,minHeight:48,padding:"6px 12px",borderRadius:12,background:f.sunum?"#FFF8E1":C.bg,marginBottom:10,cursor:"pointer",fontSize:14,fontWeight:600}}><input type="checkbox" checked={f.sunum} onChange={e=>al("sunum",e.target.checked)} style={{width:20,height:20}}/><span>⭐ Sunumda örnek iş olsun<span style={{display:"block",fontSize:12,fontWeight:400,color:C.dim}}>Kendi slaytında büyük fotoğrafla görünür.</span></span></label>}
    {!yeni&&zr&&zorAc&&<button onClick={()=>zorAc(is)} style={{display:"flex",width:"100%",justifyContent:"space-between",alignItems:"center",minHeight:48,padding:"8px 12px",border:"none",borderRadius:12,background:zr.bg,color:zr.c,fontSize:14,fontWeight:700,fontFamily:"inherit",cursor:"pointer",marginBottom:6,textAlign:"left"}}><span>⚙️ {zr.ad} · {is.puan||zr.p} puan{is.neden?<span style={{display:"block",fontSize:12,fontWeight:500}}>{is.neden}</span>:null}</span><span>Değiştir</span></button>}
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600,marginTop:6}}>{hata}</div>}
    <button style={{...S.btn(C.accent),opacity:kayit?0.6:1}} disabled={kayit} onClick={kaydet}>{kayit?"Kaydediliyor…":yeni?"İşi ekle":"Kaydet"}</button>
    <button style={{...S.btn(C.bg,C.text),opacity:1}} disabled={kayit} onClick={kapat}>Vazgeç</button>
  </div></div>);
}

// ═══ Sunum penceresi ═══
function SunumPenceresi({T,veri,onKapat,onEksik}){
  const{C,S,bildir}=T,[mod,setMod]=useState("karma"),[is,setIs]=useState(null),[son,setSon]=useState(null),[hata,setHata]=useState("");
  const p=useMemo(()=>planla(veri,mod),[veri,mod]),eksik=(veri.isler||[]).length-p.hazir,dur=useRef(false);
  useEffect(()=>()=>{dur.current=true;},[]);
  useEffect(()=>()=>{if(son?.url)try{URL.revokeObjectURL(son.url);}catch(e){}},[son]);
  const kart=(k,ad,alt)=>{const q=planla(veri,k),on=mod===k;return(<button key={k} aria-pressed={on} disabled={!!is} onClick={()=>{setMod(k);setSon(null);}} style={{display:"block",width:"100%",textAlign:"left",padding:"12px 14px",marginBottom:8,borderRadius:14,border:`2px solid ${on?C.accent:C.border}`,background:on?C.accentD:C.card,fontFamily:"inherit",color:C.text,cursor:"pointer",WebkitAppearance:"none"}}>
    <span style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:15,fontWeight:700}}><span>{ad}</span><span style={{color:C.accent,whiteSpace:"nowrap"}}>{q.slayt} slayt</span></span><span style={{display:"block",fontSize:13,color:C.dim,marginTop:3}}>{alt(q)}</span></button>);};
  async function olustur(){
    setHata("");setSon(null);setIs({n:0,t:1});
    try{const r=await sunumUret({veri,plan:p,bina:veri.bina||"",personel:veri.personel,ilerle:(n,t)=>{if(!dur.current)setIs({n,t:Math.max(1,t)});}});
      if(dur.current)return;const ad=dosyaAdi(veri.ay,veri.bina),dosya=new File([r.blob],ad,{type:"application/vnd.openxmlformats-officedocument.presentationml.presentation"});
      let pay=false;try{pay=!!(navigator.canShare&&navigator.canShare({files:[dosya]}));}catch(e){}
      setSon({...r,ad,dosya,pay,url:URL.createObjectURL(r.blob),mb:(r.blob.size/1048576).toFixed(0)});
    }catch(e){if(!dur.current)setHata(/import|chunk|module/i.test(e?.message||"")?"Sunum aracı yüklenemedi. Uygulamayı kapatıp aç, tekrar dene.":"Sunum oluşturulamadı: "+hataMetni(e));}
    if(!dur.current)setIs(null);
  }
  return(<div data-geri="1" style={S.mod} onClick={()=>{if(!is)onKapat();}}><div role="dialog" aria-label="Sunumu hazırla" style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
    <div style={{fontSize:18,fontWeight:800}}>{ayAd(veri.ay)} sunumu</div>
    <div style={{fontSize:13,color:C.dim,marginTop:2,marginBottom:12}}>Firmanın düzeninde PowerPoint dosyası. {p.hazir} iş hazır.</div>
    {p.hazir===0?<div style={S.emp}>Bu ay sunuma hazır iş yok.</div>:<>
      {kart("karma","Örnekler + bütün işler",q=>`${q.ornek.length} örnek iş büyük fotoğrafla, sonra ${q.tumu.length} işin hepsi dörder dörder`)}
      {kart("ornek","Yalnız örnek işler",q=>`Kapak, sayılar ve ${q.ornek.length} örnek iş`)}
      {kart("tek","Her iş bir slayt",q=>`${q.tumu.length} işin hepsi büyük fotoğrafla`)}
      {mod!=="tek"&&<div style={{fontSize:13,color:C.dim,margin:"4px 2px 10px"}}>{p.oto?`⭐ işaretli iş yok, en yüksek puanlı ${p.ornek.length} iş örnek seçildi.`:`Örnek işler: ⭐ koyduğun ${p.ornek.length} iş.`}</div>}</>}
    {eksik>0&&<div style={{display:"flex",alignItems:"center",gap:10,background:C.orangeD,borderRadius:12,padding:"10px 12px",marginBottom:6}}><span style={{flex:1,fontSize:13,fontWeight:600,color:C.orange}}>{eksik} iş eksik olduğu için girmiyor.</span><button style={S.btnS(C.card,C.orange)} disabled={!!is} onClick={onEksik}>Tamamla</button></div>}
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600}}>{hata}</div>}
    {is&&<div aria-live="polite" style={{margin:"12px 0"}}><div style={{height:10,borderRadius:5,background:C.border,overflow:"hidden"}}><div style={{height:"100%",width:`${Math.round(is.n/is.t*100)}%`,background:C.green,transition:"width .2s"}}/></div><div style={{fontSize:13,color:C.dim,marginTop:6}}>{is.n>=is.t?"Slaytlar yazılıyor…":`Fotoğraflar hazırlanıyor: ${is.n} / ${is.t}`} · ekranı kapatma</div></div>}
    {son?<div style={{background:C.greenD,borderRadius:14,padding:14,marginTop:8}}>
      <div style={{fontSize:15,fontWeight:700,color:C.green}}>Sunum hazır · {son.slayt} slayt · {son.mb} MB</div>{son.acilmayan>0&&<div style={{fontSize:13,color:C.orange,marginTop:4}}>{son.acilmayan} fotoğraf açılamadı, slaytta boş görünür.</div>}
      {son.pay&&<button style={{...S.btn(C.green),opacity:1}} onClick={()=>{navigator.share({files:[son.dosya],title:son.ad}).catch(()=>{});}}>Paylaş ya da kaydet</button>}
      <a href={son.url} download={son.ad} onClick={()=>bildir("İndiriliyor")} style={{...S.btn(son.pay?C.card:C.green,son.pay?C.green:"#fff"),opacity:1,display:"block",textAlign:"center",textDecoration:"none"}}>Dosyayı indir</a></div>
      :p.hazir>0&&<button style={{...S.btn(C.accent),opacity:is?0.6:1}} disabled={!!is} onClick={olustur}>{is?"Hazırlanıyor…":"Sunumu oluştur"}</button>}
    <button style={{...S.btn(C.bg,C.text),opacity:1}} disabled={!!is} onClick={onKapat}>Kapat</button>
  </div></div>);
}

// ═══ Sayfa ═══
export default function Aylik({T,kisiler,onGeri,onDegisti,onArsiv,tik}){
  const{C,S,supabase,bina}=T,[ay,setAy]=useState(varsayilanAy),[veri,setVeri]=useState(null),[hata,setHata]=useState(""),[filtre,setFiltre]=useState(null),[q,setQ]=useState(""),[kac,setKac]=useState(30),[duz,setDuz]=useState(null),[sunum,setSunum]=useState(false),sira=useRef(0);
  const getir=useCallback(async()=>{const n=++sira.current;
    try{const{data,error}=await supabase.rpc("aylik_isler",{p_bina:bina,p_ay:`${ay}-01`});if(n!==sira.current)return;
      if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Liste alınamadı");setVeri(data);setHata("");
    }catch(e){if(n===sira.current)setHata(/failed to fetch|load failed/i.test(e?.message||"")?"İnternet yok, liste alınamadı.":(e?.message||"Liste alınamadı"));}},[supabase,bina,ay]);
  useEffect(()=>{setVeri(null);setKac(30);setFiltre(null);getir();},[getir]);
  useEffect(()=>{if(tik)getir();},[tik]); // puan ekranı kapanınca liste tazelenir
  const isler=veri?.isler||[],ad=useMemo(()=>{const m={};kisiler.forEach(k=>{m[k.id]=k.full_name;});return m;},[kisiler]);
  const say=useMemo(()=>{let foto=0,yazi=0,eks=0,yil=0;isler.forEach(j=>{const e=eksikler(j);if(e.length){eks++;if(e.some(x=>/fotoğraf/.test(x)))foto++;if(e.some(x=>/açıklama|yazı/.test(x)))yazi++;}if(j.sunum)yil++;});return{foto,yazi,eks,yil,hazir:isler.length-eks};},[isler]);
  const fl=filtre||(say.eks>0?"eksik":"hepsi");
  const liste=useMemo(()=>{const k=ara(q.trim());return isler.filter(j=>(k||fl==="hepsi"||(fl==="yildiz"?j.sunum:eksikler(j).length>0))&&(!k||ara(`#${j.is_no} ${j.baslik} ${j.yer||""} ${j.not||""} ${j.cumle||""} ${[j.yapan,...(j.ekip||[])].map(x=>ad[x]||"").join(" ")}`).includes(k)));},[isler,fl,q,ad]);
  const yz=isler.length?Math.round(say.hazir/isler.length*100):0,simdi=buAy();
  const ok=(yon,l,d)=><button aria-label={l} disabled={d} onClick={()=>setAy(a=>ayEkle(a,yon))} style={{width:48,height:48,border:`1px solid ${C.border}`,borderRadius:14,background:C.card,color:d?"#D0D5DD":C.accent,fontSize:22,fontWeight:700,cursor:d?"default":"pointer"}}>{yon<0?"‹":"›"}</button>;
  return(<div>
    <button style={{...S.back,minHeight:44}} onClick={onGeri}>‹ Geri</button>
    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}><div style={{fontSize:22,fontWeight:800,letterSpacing:"-0.01em",flex:"1 1 200px"}}>Aylık işler ve sunum</div>{onArsiv&&<button style={{...S.btnS(C.accentD,C.accent),minHeight:44}} onClick={onArsiv}>📷 Fotoğraf arşivi</button>}</div>
    <div style={{display:"flex",alignItems:"center",gap:10,margin:"12px 0"}}>{ok(-1,"Önceki ay",false)}<div style={{flex:1,textAlign:"center",fontSize:17,fontWeight:700}}>{ayAd(ay)}</div>{ok(1,"Sonraki ay",ay>=simdi)}</div>
    {hata&&<div role="alert" style={{...S.errBox,display:"flex",alignItems:"center",gap:10}}><span style={{flex:1,fontSize:14,fontWeight:600,color:C.red}}>{hata}</span><button style={S.btnS(C.card,C.red)} onClick={getir}>Tekrar dene</button></div>}
    {!veri&&!hata&&<div style={S.emp}>Yükleniyor…</div>}
    {veri&&<>
      <div style={{...S.crd,cursor:"default"}}>
        <div style={{display:"flex",alignItems:"baseline",gap:8}}><span style={{fontSize:30,fontWeight:800,color:C.green,fontVariantNumeric:"tabular-nums"}}>{say.hazir}</span><span style={{fontSize:15,color:C.dim}}>/ {isler.length} iş sunuma hazır</span></div>
        <div style={{height:8,borderRadius:4,background:C.border,overflow:"hidden",margin:"8px 0 10px"}}><div style={{height:"100%",width:`${yz}%`,background:C.green}}/></div>
        <div style={{fontSize:13,color:say.eks?C.orange:C.dim,fontWeight:say.eks?600:400}}>{say.eks?`${say.eks} işte eksik var${say.foto?` · ${say.foto} fotoğraf`:""}${say.yazi?` · ${say.yazi} yazı`:""}`:isler.length?"Eksik yok.":"Bu ay biten iş yok."}</div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:4}}>
          <button style={{...S.btn(C.accent),flex:"2 1 190px",width:"auto",opacity:1}} disabled={!isler.length} onClick={()=>setSunum(true)}>📊 Sunumu hazırla</button>
          <button style={{...S.btn(C.accentD,C.accent),flex:"1 1 150px",width:"auto",opacity:1}} onClick={()=>setDuz({yeni:true})}>＋ Yapılmış iş ekle</button></div>
      </div>
      <input aria-label="İş ara" style={{...S.inp,marginTop:2}} value={q} placeholder="Ara: kat, oda, arıza, kişi, iş no" onChange={e=>{setQ(e.target.value);setKac(30);}}/>
      {!q.trim()&&<div role="tablist" style={{display:"flex",gap:8,marginBottom:12}}>{[["eksik",`Eksik (${say.eks})`],["hepsi",`Hepsi (${isler.length})`],["yildiz",`⭐ Örnek (${say.yil})`]].map(([k,a])=><button key={k} role="tab" aria-selected={fl===k} onClick={()=>{setFiltre(k);setKac(30);}} style={{flex:1,minHeight:44,borderRadius:12,border:`1.5px solid ${fl===k?C.accent:C.border}`,background:fl===k?C.accentD:C.card,color:fl===k?C.accent:C.dim,fontSize:14,fontWeight:700,fontFamily:"inherit",cursor:"pointer"}}>{a}</button>)}</div>}
      {liste.length===0&&isler.length>0&&<div style={S.emp}>{q.trim()?"Bu aramaya uyan iş yok.":fl==="eksik"?"Eksik iş kalmadı.":"⭐ işaretli iş yok. Bir işi açıp “Sunumda örnek iş olsun” seçeneğini işaretle."}</div>}
      {liste.slice(0,kac).map(j=>{const e=eksikler(j),fo=sunumFotolari(j),zr=T.ZR[j.z];return(<button key={j.id} onClick={()=>setDuz(j)} style={{...S.crd,display:"flex",gap:12,width:"100%",textAlign:"left",fontFamily:"inherit",color:C.text,alignItems:"flex-start",WebkitAppearance:"none"}}>
        <span style={{flex:1,minWidth:0}}>
          <span style={{display:"block",fontSize:15,fontWeight:700,lineHeight:1.3,overflowWrap:"anywhere"}}>{j.sunum?"⭐ ":""}<span style={{color:C.muted}}>#{j.is_no}</span> {j.baslik}</span>
          <span style={{display:"block",fontSize:13,color:C.dim,marginTop:4}}>{[j.yer,gunSaat(j.bitti),[j.yapan,...(j.ekip||[])].filter(Boolean).map(x=>kisa(ad[x])).join(" + ")].filter(Boolean).join(" · ")}</span>
          {(j.cumle||j.not)&&<span style={{display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical",overflow:"hidden",fontSize:13,marginTop:4}}>{j.cumle||j.not}</span>}
          <span style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:8}}>{e.map(x=><span key={x} style={{...S.tag(C.orangeD,C.orange),fontSize:12}}>{x}</span>)}{zr&&<span style={{...S.tag(zr.bg,zr.c),fontSize:12}}>{zr.ad} · {Number(j.puan)||zr.p}p</span>}</span>
        </span>
        <span style={{display:"flex",gap:4,flexShrink:0}}>{(fo.length?fo:[null]).slice(0,2).map((u,i)=><Foto key={i} u={u} w={46} h={62}/>)}</span></button>);})}
      {liste.length>kac&&<button style={{...S.btn(C.bg,C.text),opacity:1}} onClick={()=>setKac(kac+30)}>{liste.length-kac} iş daha göster</button>}
    </>}
    {duz&&<IsDuzelt key={duz.id||"yeni"} T={T} is={duz.yeni?null:duz} kisiler={kisiler} onKapat={()=>setDuz(null)} onKaydedildi={()=>{setDuz(null);getir();onDegisti&&onDegisti();}}/>}
    {sunum&&veri&&<SunumPenceresi T={T} veri={veri} onKapat={()=>setSunum(false)} onEksik={()=>{setSunum(false);setQ("");setFiltre("eksik");}}/>}
  </div>);
}
