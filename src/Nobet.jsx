// v5.50 · Nöbet değiştirme: gelmeyen kişinin nedeni, yerine gelecek kişi, boş sıraya atama ve geri alma. Yetki sunucuda (şef / yönetici).
// Neden bilgisi (rapor, izin) yalnız şef ve yöneticiye görünür; çizelgede herkes yalnız "yerine …" yazısını görür.
import { useState, useEffect, useMemo, useCallback } from 'react';
import { NEDEN, nedenAd, nobetAd, birim, adaylar, ozet } from './nobet.js';

const hataMetni=e=>/failed to fetch|networkerror|load failed/i.test(e?.message||"")?"İnternet yok, kaydedilmedi. Bağlantı gelince yeniden dene.":(e?.message||"İşlem yapılamadı");
const birimAd=b=>b==="elektrik"?"⚡ Elektrik":"🔧 Mekanik";

// ═══ Kişi seçme penceresi ═══
export function NobetDegistir({T,hedef,kisiler,gunler,izinler,isGunu,bugun,ben,onKapat,onBitti}){
  const{C,S,supabase,bildir,bina}=T,{gun,tur,bolum,satir}=hedef,gecmis=gun<bugun,[neden,setNeden]=useState(""),[giren,setGiren]=useState(null),[not,setNot]=useState(""),[acik,setAcik]=useState(""),[yuk,setYuk]=useState(false),[haber,setHaber]=useState(null);
  const cikan=satir?kisiler.find(p=>p.id===satir.personnel_id):null,liste=useMemo(()=>adaylar({gun,tur,bolum,cikan:satir?.personnel_id,kisiler,gunler,izinler,ben}),[gun,tur,bolum,satir,kisiler,gunler,izinler,ben]);
  const uygun=liste.filter(a=>a.sinif<2&&a.ayni),diger=liste.filter(a=>a.sinif<2&&!a.ayni),olmaz=liste.filter(a=>a.sinif===2),secili=giren&&giren!=="bos"?kisiler.find(p=>p.id===giren):null,hazir=(!satir||neden)&&(secili||(giren==="bos"&&neden!=="degisim"));
  const baslik=tur==="day"?(satir?"Gündüz vardiyasını değiştir":"Gündüze kişi ekle"):satir?"Nöbeti değiştir":"Nöbete kişi ata",bosAd=gecmis?"Kimse gelmedi":tur==="day"?"Yerine kimse gelmeyecek":"Şimdilik boş bırak";
  const duyar=secili&&!gecmis&&secili.id!==ben?(haber?haber.has(secili.id):null):undefined;
  useEffect(()=>{if(neden==="degisim"&&giren==="bos")setGiren(null);},[neden,giren]);
  // Kime bildirim ulaşıyor? Kapalı olana şef kendisi haber verir
  useEffect(()=>{let dur=false;(async()=>{try{const{data}=await supabase.rpc("haber_alanlar",{p_bina:bina});if(!dur&&Array.isArray(data))setHaber(new Set(data));}catch(e){}})();return()=>{dur=true;};},[supabase,bina]);
  async function kaydet(){
    if(!hazir||yuk)return;setYuk(true);
    try{const{data,error}=await supabase.rpc("nobet_ata",{p_gun:gun,p_tur:tur,p_cikan:satir?.personnel_id||null,p_giren:secili?.id||null,p_neden:satir?neden:null,p_not:not.trim()||null});
      if(error)throw error;if(!data?.ok){bildir("⚠ "+(data?.hata||"Kaydedilemedi"));setYuk(false);return;}
      bildir(secili?`✓ ${nobetAd(gun,tur)}: ${secili.full_name}${duyar===false?" · sen haber ver":""}`:`✓ ${nobetAd(gun,tur)} boş bırakıldı`);onBitti(data);
    }catch(e){bildir("⚠ "+hataMetni(e));setYuk(false);}
  }
  const satirSt=sec=>({display:"flex",alignItems:"center",gap:10,width:"100%",minHeight:52,padding:"9px 12px",marginBottom:6,borderRadius:12,border:`${sec?2:1}px solid ${sec?C.accent:C.border}`,background:sec?C.accentD:C.card,color:C.text,textAlign:"left",fontFamily:"inherit",cursor:"pointer",boxSizing:"border-box",WebkitAppearance:"none"});
  const nokta=v=><span aria-hidden="true" style={{width:20,height:20,borderRadius:"50%",border:`2px solid ${v?C.accent:"#98A2B3"}`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,boxSizing:"border-box"}}>{v&&<span style={{width:10,height:10,borderRadius:"50%",background:C.accent}}/>}</span>;
  const kisiSatir=a=><button key={a.p.id} role="radio" aria-checked={giren===a.p.id} onClick={()=>setGiren(a.p.id)} style={satirSt(giren===a.p.id)}>{nokta(giren===a.p.id)}<span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:15,fontWeight:600}}>{a.p.full_name}</span>{a.durum&&<span style={{display:"block",fontSize:13,color:C.dim,marginTop:1}}>{a.durum}</span>}{a.dikkat.map(d=><span key={d} style={{display:"block",fontSize:13,fontWeight:600,color:C.orange,marginTop:1}}>⚠ {d}</span>)}</span>{tur!=="day"&&<span style={{fontSize:13,color:C.dim,whiteSpace:"nowrap"}}>bu ay {a.sayi} {tur==="night"?"gece":"nöbet"}</span>}</button>;
  const acilir=(k,ad)=><button aria-expanded={acik===k} onClick={()=>setAcik(x=>x===k?"":k)} style={{display:"block",minHeight:44,padding:"4px 0",border:"none",background:"none",color:C.accent,fontSize:14,fontWeight:600,fontFamily:"inherit",cursor:"pointer"}}>{acik===k?"▾":"▸"} {ad}</button>;
  return(<div data-geri="1" style={S.mod} onClick={onKapat}><div style={{...S.modC,maxHeight:"92%",padding:"20px 0 0",display:"flex",flexDirection:"column",overflowY:"hidden"}} role="dialog" aria-modal="true" aria-label={baslik} onClick={e=>e.stopPropagation()}>
    <div style={{padding:"0 16px",flexShrink:0}}><div style={S.modH}/>
      <div style={{fontSize:18,fontWeight:800}}>{baslik}</div>
      <div style={{fontSize:14,color:C.dim,margin:"3px 0 12px"}}>{nobetAd(gun,tur)}{bolum?` · ${birimAd(bolum)}`:""} · {tur==="night"?"17:00–08:00":"08:00–17:00"}</div></div>
    <div data-liste="1" style={{flex:1,minHeight:0,overflowY:"auto",WebkitOverflowScrolling:"touch",overscrollBehavior:"contain",padding:"0 16px 6px"}}>
      {satir&&<><div style={S.lbl} id="nb-neden">{cikan?.full_name||"Bu kişi"} neden {gecmis?"gelmedi":"gelmiyor"}?</div>
        <div role="radiogroup" aria-labelledby="nb-neden" style={{display:"flex",flexWrap:"wrap",gap:8,marginBottom:14}}>{NEDEN.map(([k,ad,i])=><button key={k} role="radio" aria-checked={neden===k} onClick={()=>setNeden(k)} style={{minHeight:44,padding:"8px 13px",borderRadius:12,border:`${neden===k?2:1}px solid ${neden===k?C.accent:C.border}`,background:neden===k?C.accentD:C.card,color:neden===k?C.accent:C.text,fontSize:14,fontWeight:600,fontFamily:"inherit",cursor:"pointer",WebkitAppearance:"none"}}>{i} {ad}</button>)}</div>
        {neden==="diger"&&<input aria-label="Açıklama" style={S.inp} placeholder="Kısaca yaz (şef ve yönetici görür)" maxLength={120} value={not} onChange={e=>setNot(e.target.value)}/>}</>}
      <div style={S.lbl} id="nb-kim">{satir?"Yerine kim ":"Kim "}{gecmis?"geldi?":"gelsin?"}</div>
      <div role="radiogroup" aria-labelledby="nb-kim">
        {uygun.map(kisiSatir)}
        {uygun.length===0&&<div style={{fontSize:14,color:C.dim,padding:"6px 0 10px"}}>Bu nöbete yazılabilecek kimse yok.</div>}
        {satir&&neden!=="degisim"&&<button role="radio" aria-checked={giren==="bos"} onClick={()=>setGiren("bos")} style={{...satirSt(giren==="bos"),borderStyle:giren==="bos"?"solid":"dashed"}}>{nokta(giren==="bos")}<span style={{fontSize:15,fontWeight:600}}>{bosAd}</span></button>}
        {diger.length>0&&<>{acilir("diger",`${bolum==="elektrik"?"Mekanik":"Elektrik"} ekibinden (${diger.length})`)}{acik==="diger"&&diger.map(kisiSatir)}</>}
      </div>
      {olmaz.length>0&&<>{acilir("olmaz",`Yazılamayanlar (${olmaz.length})`)}{acik==="olmaz"&&olmaz.map(a=><div key={a.p.id} style={{display:"flex",justifyContent:"space-between",gap:10,fontSize:14,padding:"7px 0",borderTop:`1px solid ${C.border}`}}><span>{a.p.full_name}</span><span style={{color:C.dim,textAlign:"right"}}>{a.olmaz}</span></div>)}</>}
    </div>
    <div style={{flexShrink:0,borderTop:`1px solid ${C.border}`,padding:"10px 16px calc(16px + env(safe-area-inset-bottom,0px))"}}>
      {hazir&&<div aria-live="polite" style={{fontSize:14,lineHeight:1.45,marginBottom:4}}>{ozet({gun,tur,cikan:cikan?.full_name||(satir?"Bu kişi":""),giren:secili?.full_name,neden,isGunu,bugun}).map(x=><div key={x}>{x}</div>)}
        {neden==="degisim"&&<div style={{color:C.dim}}>Karşılığında başka bir nöbet alacaksa o günü de ayrıca değiştir.</div>}
        {duyar===true&&<div style={{color:C.dim}}>Telefonuna bildirim gider.</div>}{duyar===false&&<div style={{color:C.orange,fontWeight:700}}>☎ {secili.full_name} bildirim almıyor, sen haber ver.</div>}</div>}
      <div style={{display:"flex",gap:8}}><button style={{...S.btn(C.bg,C.text),flex:1}} onClick={onKapat}>Vazgeç</button>
        <button disabled={!hazir||yuk} style={{...S.btn(C.accent),flex:2,opacity:!hazir||yuk?0.45:1}} onClick={kaydet}>{yuk?"Kaydediliyor…":satir&&!neden?"Önce nedenini seç":hazir?"Kaydet":"Kişiyi seç"}</button></div>
    </div>
  </div></div>);
}

// ═══ Son değişiklikler + geri al ═══
const zaman=t=>{try{const d=new Date(t),b=new Date(),s=d.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"});return d.toDateString()===b.toDateString()?`bugün ${s}`:`${d.toLocaleDateString("tr-TR",{day:"numeric",month:"short"})} ${s}`;}catch(e){return "";}};
export function NobetGecmis({T,isim,tik,onDegisti}){
  const{C,S,supabase,bildir,bina}=T,[l,setL]=useState([]),[sor,setSor]=useState(null),[yuk,setYuk]=useState(false),[tum,setTum]=useState(false);
  const al=useCallback(async()=>{if(!bina)return;try{const{data,error}=await supabase.from("nobet_degisim").select("id,gun,tur,cikan,giren,neden,aciklama,yapan,created_at,geri_at").eq("building_id",bina).order("id",{ascending:false}).limit(20);if(!error&&Array.isArray(data))setL(data);}catch(e){}},[supabase,bina]);
  useEffect(()=>{al();},[al,tik]);
  async function geri(id){setYuk(true);try{const{data,error}=await supabase.rpc("nobet_geri",{p_id:id});if(error)throw error;if(!data?.ok)bildir("⚠ "+(data?.hata||"Geri alınamadı"));else{bildir(`↩️ ${data.ad}: eski haline döndü`);setSor(null);await al();onDegisti();}}catch(e){bildir("⚠ "+hataMetni(e));}setYuk(false);}
  if(!l.length)return null;const g=tum?l:l.slice(0,4);
  return(<section aria-label="Son nöbet değişiklikleri" style={{...S.crd,cursor:"default",marginTop:14}}>
    <div style={{fontSize:15,fontWeight:700,marginBottom:4}}>Son değişiklikler</div>
    {g.map(x=><div key={x.id} style={{borderTop:`1px solid ${C.border}`,padding:"9px 0"}}>
      <div style={{display:"flex",alignItems:"center",gap:10}}><div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:14,fontWeight:600}}>{nobetAd(x.gun,x.tur)}</div>
        <div style={{fontSize:14,textDecoration:x.geri_at?"line-through":"none"}}>{x.cikan?isim(x.cikan):"boş sıra"} → {x.giren?isim(x.giren):"boş"}</div>
        <div style={{fontSize:13,color:C.dim,marginTop:1}}>{[x.neden&&nedenAd(x.neden),x.aciklama,`${isim(x.yapan)}, ${zaman(x.created_at)}`,x.geri_at&&"geri alındı"].filter(Boolean).join(" · ")}</div></div>
        {!x.geri_at&&sor!==x.id&&<button style={{...S.btnS(C.bg,C.text),minHeight:44,flexShrink:0}} aria-label={`${nobetAd(x.gun,x.tur)} değişikliğini geri al`} onClick={()=>setSor(x.id)}>↩ Geri al</button>}</div>
      {sor===x.id&&<div style={{display:"flex",gap:8,marginTop:8}}><button disabled={yuk} style={{...S.btnS(C.bg,C.text),minHeight:44,flex:1}} onClick={()=>setSor(null)}>Vazgeç</button><button disabled={yuk} style={{...S.btnS(C.accent),minHeight:44,flex:1}} onClick={()=>geri(x.id)}>{yuk?"Geri alınıyor…":"Evet, geri al"}</button></div>}
    </div>)}
    {l.length>4&&<button aria-expanded={tum} style={{minHeight:44,padding:"4px 0",border:"none",background:"none",color:C.accent,fontSize:14,fontWeight:600,fontFamily:"inherit",cursor:"pointer"}} onClick={()=>setTum(x=>!x)}>{tum?"Daha az göster":`Tümünü göster (${l.length})`}</button>}
  </section>);
}

// ═══ Günün nöbet kutusu: mekanik ve elektrik sırası hep görünür, boş sıra kırmızıdır ═══
export function NobetKutusu({T,gun,tur,baslik,saat,renk,satirlar,kisi,isim,duzenler,onSec}){
  const{C,S}=T,sira=["mekanik","elektrik"].map(b=>[b,satirlar.filter(s=>birim(kisi(s.personnel_id))===b)]);
  const dgm=(ad,aria,f,ana)=><button aria-label={aria} style={{...S.btnS(ana?C.accent:C.bg,ana?"#fff":C.text),minHeight:44,flexShrink:0}} onClick={f}>{ad}</button>;
  return(<section aria-label={baslik} style={{...S.crd,cursor:"default",padding:12,marginBottom:10,borderColor:renk+"44"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}><div style={{fontSize:15,fontWeight:800,color:renk}}>{baslik}</div><div style={{fontSize:13,color:C.dim}}>{saat}</div></div>
    {sira.map(([b,l])=>l.length===0?<div key={b} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 12px",margin:"6px 0",borderRadius:12,border:`1px dashed ${C.red}`,background:C.redD}}><div style={{flex:1,fontSize:14,fontWeight:700,color:C.red}}>{birimAd(b)} nöbetçi yok</div>{duzenler&&dgm("Kişi ata",`${baslik}, ${b}: kişi ata`,()=>onSec({gun,tur,bolum:b,satir:null}),true)}</div>
      :l.map(s=><div key={s.id} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",borderTop:`1px solid ${C.border}`}}><div style={{flex:1,minWidth:0}}><div style={{fontSize:15,fontWeight:600}}>{isim(s.personnel_id)}</div><div style={{fontSize:13,color:C.dim}}>{birimAd(b)}{s.source==="substitute"&&<span style={{color:C.orange,fontWeight:600}}> · {s.original_personnel_id?`${isim(s.original_personnel_id)} yerine`:"sonradan yazıldı"}</span>}</div></div>{duzenler&&dgm("Değiştir",`${isim(s.personnel_id)}: nöbeti değiştir`,()=>onSec({gun,tur,bolum:b,satir:s}))}</div>))}
  </section>);
}
