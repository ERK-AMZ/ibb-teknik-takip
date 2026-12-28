// v5.48 · Fotoğraf arşivi: tarih, kelime ve bölümle arama; büyütme; gün klasörlü ZIP (hakediş dosyası için).
// Kaynak ve yetki sunucuda: foto_arsiv_ara (şef / yönetici). İzin belgesi ve mesai kaydı fotoğrafı arşive girmez.
import { useState, useEffect, useRef, useCallback } from 'react';

const iki=n=>String(n).padStart(2,"0"),gs=d=>`${d.getFullYear()}-${iki(d.getMonth()+1)}-${iki(d.getDate())}`,EN_COK=400;
const gunBaslik=s=>{try{return new Date(s+"T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"long",year:"numeric",weekday:"long"});}catch(e){return s;}};
const gunKlasor=s=>{try{return `${s} ${new Date(s+"T12:00:00").toLocaleDateString("tr-TR",{weekday:"long"})}`;}catch(e){return s;}};
const temiz=s=>String(s||"").replace(/[\\/:*?"<>|\s\u0000-\u001f]+/g," ").trim();
const kisa=(s,n)=>{const t=temiz(s);return t.length>n?t.slice(0,n).trim():t;};
const uzanti=u=>{const m=/\.(png|webp|heic|jpeg)$/i.exec(u);return m?m[1].toLowerCase():"jpg";};
export const fotoAdi=(o,i,u)=>(o.tur==="is"?`${o.no} - ${kisa(o.baslik,80)}${o.yer?` (${kisa(o.yer,40)})`:""} - ${i+1}`:`İşe bağlanmamış - ${i+1}`)+"."+uzanti(u);
function aralik(k,n=new Date()){const y=n.getFullYear(),a=n.getMonth();
  if(k==="gecen")return[gs(new Date(y,a-1,1)),gs(new Date(y,a,0))];if(k==="hafta")return[gs(new Date(y,a,n.getDate()-6)),gs(n)];if(k==="tum")return["2026-01-01",gs(n)];return[gs(new Date(y,a,1)),gs(n)];}
const hataMetni=e=>/failed to fetch|networkerror|load failed/i.test(e?.message||"")?"İnternet yok. Bağlantı gelince tekrar dene.":(e?.message||"Açılamadı");

export function Buyuk({T,oge,ilk,onKapat}){
  const{C}=T,[i,setI]=useState(ilk),n=oge.fotolar.length,dok=useRef(null),kutu=useRef(null);
  const git=y=>setI(x=>Math.max(0,Math.min(n-1,x+y)));
  useEffect(()=>{kutu.current?.focus();const h=e=>{if(e.key==="Escape")onKapat();if(e.key==="ArrowRight")git(1);if(e.key==="ArrowLeft")git(-1);};window.addEventListener("keydown",h);return()=>window.removeEventListener("keydown",h);},[]);
  const dg={width:48,height:48,border:"none",borderRadius:24,background:"rgba(255,255,255,.16)",color:"#fff",fontSize:24,fontWeight:700,cursor:"pointer",fontFamily:"inherit"};
  return(<div data-geri="1" onClick={onKapat} style={{position:"fixed",inset:0,zIndex:1200,background:"rgba(8,14,22,.94)",display:"flex",flexDirection:"column",padding:"max(14px,env(safe-area-inset-top)) 14px max(14px,env(safe-area-inset-bottom))"}}>
    <div ref={kutu} tabIndex={-1} role="dialog" aria-modal="true" aria-label={oge.no?`#${oge.no} fotoğrafları`:"Fotoğraflar"} onClick={e=>e.stopPropagation()} style={{display:"flex",flexDirection:"column",flex:1,minHeight:0,outline:"none",color:"#fff"}}>
      <div style={{display:"flex",alignItems:"flex-start",gap:10}}><div style={{flex:1,minWidth:0}}><div style={{fontSize:15,fontWeight:700,overflowWrap:"anywhere"}}>{oge.no?`#${oge.no} `:""}{oge.baslik}</div><div style={{fontSize:13,color:"#C6D2DE",marginTop:2}}>{[oge.yer,gunBaslik(oge.gun)].filter(Boolean).join(" · ")}</div></div><button aria-label="Kapat" style={dg} onClick={onKapat}>✕</button></div>
      <div style={{flex:1,minHeight:0,display:"flex",alignItems:"center",justifyContent:"center",margin:"12px 0"}} onTouchStart={e=>{dok.current=e.touches[0].clientX;}} onTouchEnd={e=>{const d=e.changedTouches[0].clientX-(dok.current??e.changedTouches[0].clientX);if(Math.abs(d)>45)git(d<0?1:-1);}}><img key={oge.fotolar[i]} src={oge.fotolar[i]} alt={`${oge.baslik}, fotoğraf ${i+1}`} style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain",borderRadius:8}}/></div>
      {oge.not&&<div style={{fontSize:14,color:"#E4EBF2",marginBottom:10,overflowWrap:"anywhere"}}>{oge.not}</div>}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}><button aria-label="Önceki fotoğraf" disabled={i===0} style={{...dg,opacity:i===0?0.35:1}} onClick={()=>git(-1)}>‹</button><span aria-live="polite" style={{fontSize:14,fontWeight:700}}>{i+1} / {n}</span><button aria-label="Sonraki fotoğraf" disabled={i===n-1} style={{...dg,opacity:i===n-1?0.35:1}} onClick={()=>git(1)}>›</button></div>
      <a href={oge.fotolar[i]} target="_blank" rel="noreferrer" style={{color:"#8CC8FF",fontSize:14,fontWeight:700,textAlign:"center",padding:"14px 0 4px",textDecoration:"none"}}>Tam boy aç</a>
    </div></div>);
}

export default function Arsiv({T,onGeri}){
  const{C,S,supabase,bina,bildir}=T,[ar,setAr]=useState(()=>({k:"ay",t:aralik("ay")})),[soz,setSoz]=useState(""),[tur,setTur]=useState(null),[v,setV]=useState(null),[hata,setHata]=useState(""),[yuk,setYuk]=useState(true),[buyuk,setBuyuk]=useState(null),[zip,setZip]=useState(null),sira=useRef(0),kapandi=useRef(false),sonSoz=useRef("");
  const sor=useCallback(async(atla=0)=>{const{data,error}=await supabase.rpc("foto_arsiv_ara",{p_bina:bina,p_bas:ar.t[0],p_bit:ar.t[1],p_soz:soz.trim()||null,p_tur:tur,p_atla:atla});if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Arşiv açılamadı");return data;},[supabase,bina,ar,soz,tur]);
  useEffect(()=>{kapandi.current=false;return()=>{kapandi.current=true;};},[]);
  useEffect(()=>{const no=++sira.current;setYuk(true);setZip(null);const yazi=sonSoz.current!==soz;sonSoz.current=soz; // yalnız yazarken bekler
    const z=setTimeout(async()=>{try{const d=await sor();if(no===sira.current){setV(d);setHata("");}}catch(e){if(no===sira.current){setHata(hataMetni(e));setV(null);}}if(no===sira.current)setYuk(false);},yazi?350:0);return()=>clearTimeout(z);},[sor]);
  useEffect(()=>()=>{if(zip?.url)try{URL.revokeObjectURL(zip.url);}catch(e){}},[zip]);
  async function devam(){const no=sira.current;setYuk(true);try{const d=await sor(v.ogeler.length);if(no===sira.current)setV(o=>({...d,ogeler:[...o.ogeler,...d.ogeler]}));}catch(e){setHata(hataMetni(e));}setYuk(false);}
  async function indir(){
    const no=sira.current;setZip({n:0,t:v.foto_n});setHata("");
    try{
      let l=v.ogeler.slice();while(l.length<v.oge_n){const d=await sor(l.length);if(!d.ogeler.length)break;l=l.concat(d.ogeler);}
      const JSZip=(await import("jszip")).default,z=new JSZip(),is=[];l.forEach(o=>o.fotolar.forEach((u,i)=>is.push({u,yol:`${gunKlasor(o.gun)}/${fotoAdi(o,i,u)}`})));
      let n=0,bozuk=0,s=0;const isci=async()=>{while(s<is.length&&!kapandi.current&&no===sira.current){const x=is[s++];try{const r=await fetch(x.u);if(!r.ok)throw new Error(String(r.status));z.file(x.yol,await r.blob());}catch(e){bozuk++;}n++;setZip(q=>q&&!q.url?{...q,n}:q);}};
      await Promise.all([isci(),isci(),isci(),isci()]);if(kapandi.current||no!==sira.current)return;
      if(bozuk===is.length)throw new Error("Fotoğraflar indirilemedi. İnternet bağlantısını kontrol et.");
      const b=await z.generateAsync({type:"blob",compression:"STORE"}),ad=`Fotograflar ${ar.t[0]} - ${ar.t[1]}${soz.trim()?" "+kisa(soz,30):""}.zip`,dosya=new File([b],ad,{type:"application/zip"});let pay=false;try{pay=!!(navigator.canShare&&navigator.canShare({files:[dosya]}));}catch(e){}
      setZip({url:URL.createObjectURL(b),ad,dosya,pay,adet:is.length-bozuk,bozuk,mb:Math.max(1,Math.round(b.size/1048576))});
    }catch(e){if(!kapandi.current){setZip(null);setHata(hataMetni(e));}}
  }
  const cip=(on,ad,f,k)=><button key={k||ad} aria-pressed={on} onClick={f} style={{minHeight:40,padding:"8px 13px",borderRadius:20,border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentD:C.card,color:on?C.accent:C.dim,fontSize:13,fontWeight:on?700:500,fontFamily:"inherit",cursor:"pointer",whiteSpace:"nowrap",WebkitAppearance:"none"}}>{ad}</button>;
  const gunler=[];(v?.ogeler||[]).forEach(o=>{const s=gunler[gunler.length-1];if(s&&s.g===o.gun)s.l.push(o);else gunler.push({g:o.gun,l:[o]});});
  const cok=v&&v.foto_n>EN_COK,tarih=(i,ad)=><label style={{flex:1,minWidth:0,fontSize:12,color:C.dim}}>{ad}<input aria-label={ad} type="date" value={ar.t[i]} max={gs(new Date())} onChange={e=>{const x=e.target.value;if(x)setAr(o=>{const t=o.t.slice();t[i]=x;if(t[0]>t[1])t[1-i]=x;return{k:null,t};});}} style={{...S.inp,marginBottom:0,marginTop:3,padding:"10px 8px"}}/></label>;
  return(<div>
    <button style={{...S.back,minHeight:44}} onClick={onGeri}>‹ Geri</button>
    <div style={{fontSize:22,fontWeight:800,letterSpacing:"-0.01em",marginBottom:10}}>Fotoğraf arşivi</div>
    <input aria-label="Fotoğraf ara" type="search" style={{...S.inp,marginBottom:10}} value={soz} placeholder="Ara: lavabo, 4. kat, klima, #541" onChange={e=>setSoz(e.target.value)}/>
    <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:8}}>{[["ay","Bu ay"],["gecen","Geçen ay"],["hafta","Son 7 gün"],["tum","Tümü"]].map(([k,a])=>cip(ar.k===k,a,()=>setAr({k,t:aralik(k)})))}</div>
    <div style={{display:"flex",gap:8,marginBottom:8}}>{tarih(0,"Başlangıç")}{tarih(1,"Bitiş")}</div>
    <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>{[[null,"Her bölüm"],["mekanik","Mekanik"],["elektrik","Elektrik"],["insaat","İnşaat"],["bagsiz","İşe bağlanmamış"]].map(([k,a])=>cip(tur===k,a,()=>setTur(k)))}</div>
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600}}>{hata}</div>}
    {!v&&yuk&&!hata&&<div style={S.emp}>Aranıyor…</div>}
    {v&&<div style={{opacity:yuk?0.6:1,transition:"opacity .15s"}}>
      <div style={{...S.crd,cursor:"default"}}><div style={{fontSize:16,fontWeight:700}}>{v.is_n} iş, {v.foto_n} fotoğraf</div>
        {cok&&<div style={{fontSize:13,color:C.dim,marginTop:4}}>Tek seferde en çok 400 fotoğraf iner. Tarihi daralt ya da bir kelime yaz.</div>}
        {zip&&!zip.url&&<div aria-live="polite" style={{marginTop:10}}><div style={{height:10,borderRadius:5,background:C.border,overflow:"hidden"}}><div style={{height:"100%",width:`${Math.round(100*zip.n/Math.max(1,zip.t))}%`,background:C.green,transition:"width .2s"}}/></div><div style={{fontSize:13,color:C.dim,marginTop:6}}>{zip.n} / {zip.t} fotoğraf · ekranı kapatma</div></div>}
        {zip?.url?<div style={{background:C.greenD,borderRadius:14,padding:14,marginTop:10}}><div style={{fontSize:15,fontWeight:700,color:C.green}}>Dosya hazır · {zip.adet} fotoğraf · {zip.mb} MB</div>{zip.bozuk>0&&<div style={{fontSize:13,color:C.orange,marginTop:4}}>{zip.bozuk} fotoğraf açılamadı</div>}
          {zip.pay&&<button style={{...S.btn(C.green),opacity:1}} onClick={()=>{navigator.share({files:[zip.dosya],title:zip.ad}).catch(()=>{});}}>Paylaş ya da kaydet</button>}
          <a href={zip.url} download={zip.ad} onClick={()=>bildir("İndiriliyor")} style={{...S.btn(zip.pay?C.card:C.green,zip.pay?C.green:"#fff"),opacity:1,display:"block",textAlign:"center",textDecoration:"none"}}>Dosyayı indir</a></div>
          :v.foto_n>0&&<button style={{...S.btn(cok||zip?C.border:C.accent,cok||zip?C.dim:"#fff"),opacity:1}} disabled={cok||!!zip||yuk} onClick={indir}>{zip?"Hazırlanıyor…":"Hepsini indir (gün klasörleriyle ZIP)"}</button>}</div>
      {v.oge_n===0&&<div style={S.emp}>Bu aralıkta fotoğraf yok. Tarihi genişlet ya da kelimeyi değiştir.</div>}
      {gunler.map(({g,l})=>(<section key={g} style={{marginBottom:14}}><h2 style={{fontSize:14,fontWeight:700,color:C.dim,margin:"0 2px 8px"}}>{gunBaslik(g)}</h2>
        {l.map(o=>(<div key={o.id||`${o.tur}${o.gun}`} style={{...S.crd,cursor:"default"}}><div style={{fontSize:14,fontWeight:700,overflowWrap:"anywhere"}}>{o.no?<span style={{color:C.muted}}>#{o.no} </span>:null}{o.baslik}</div>{(o.yer||o.not)&&<div style={{fontSize:13,color:C.dim,marginTop:3,overflowWrap:"anywhere"}}>{[o.yer,o.not].filter(Boolean).join(" · ")}</div>}
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(76px,1fr))",gap:6,marginTop:10}}>{o.fotolar.map((u,i)=><button key={u} aria-label={`${o.no?`#${o.no} `:""}fotoğraf ${i+1}`} onClick={()=>setBuyuk({o,i})} style={{padding:0,border:"none",borderRadius:10,overflow:"hidden",background:"#EEF1F3",aspectRatio:"1",cursor:"pointer"}}><img src={u} alt="" loading="lazy" style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/></button>)}</div></div>))}</section>))}
      {v.ogeler.length<v.oge_n&&<button style={{...S.btn(C.bg,C.text),opacity:1}} disabled={yuk} onClick={devam}>{v.oge_n-v.ogeler.length} kayıt daha göster</button>}
    </div>}
    {buyuk&&<Buyuk T={T} oge={buyuk.o} ilk={buyuk.i} onKapat={()=>setBuyuk(null)}/>}
  </div>);
}
