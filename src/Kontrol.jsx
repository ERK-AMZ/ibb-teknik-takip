// v5.49 · Günlük kontrol: gece ve gündüz turu, atlanan cihazlar, sınır dışı değerler, grafik, dışa aktarma.
// Fotoğraflar Telegram'daki kontrol grubundan gelir, yapay zekâ günde iki kez okur. Yetki ve kurallar sunucuda (gk_*); kişi dökümünü yalnız yuk_gorur görür.
import { useState, useEffect, useRef, useCallback } from 'react';
import { gunAd, degerYaz, durumYaz, aralikYaz, satirDurum, turDurum, gunler, sonTur, csv, olcek, sayiYaz } from './kontrol.js';
import { Buyuk } from './Arsiv.jsx';

const hataMetni=e=>/failed to fetch|networkerror|load failed/i.test(e?.message||"")?"İnternet yok. Bağlantı gelince yenilenir.":(e?.message||"Açılamadı");
const renk=(C,k)=>k==="tam"||k==="normal"?[C.green,C.greenD]:k==="uyari"||k==="sorun"||k==="okunmuyor"?[C.orange,C.orangeD]:k==="kritik"||k==="yok"?[C.red,C.redD]:[C.dim,C.bg];
const turAd=v=>v==="gece"?"🌙 Gece":"☀️ Gündüz";
const Etiket=({C,k,i,children})=>{const[r,z]=renk(C,k);return <span style={{display:"inline-flex",alignItems:"center",gap:5,padding:"4px 9px",borderRadius:999,background:z,color:r,fontSize:13,fontWeight:700,whiteSpace:"nowrap"}}>{i&&<span aria-hidden="true">{i}</span>}{children}</span>;};

// ═══ Cihaz grafiği ═══
function Grafik({T,kod,onKapat}){
  const{C,S,supabase,bina}=T,[v,setV]=useState(null),[hata,setHata]=useState(""),[sec,setSec]=useState(null),kutu=useRef(null);
  useEffect(()=>{let dur=false;(async()=>{try{const{data,error}=await supabase.rpc("gk_seri",{p_kod:kod,p_gun:60,p_bina:bina});if(error)throw error;if(!data?.ok)throw new Error(data?.hata);if(!dur)setV(data);}catch(e){if(!dur)setHata(hataMetni(e));}})();return()=>{dur=true;};},[supabase,bina,kod]);
  const W=340,H=170,L=34,R=10,U=12,A=22,l=v?v.seri.filter(x=>v.tip==="durum"?x.d:x.x!=null):[],n=l.length,gx=i=>n<2?(L+W-R)/2:L+(W-L-R)*i/(n-1);
  const o=v&&n&&v.tip==="sayi"?olcek(l.map(x=>x.x),v.alt,v.ust):{a:0,b:1},gy=x=>U+(H-U-A)*(1-(x-o.a)/(o.b-o.a)),s=sec!=null?l[sec]:l[n-1];
  const bul=e=>{const k=kutu.current?.getBoundingClientRect();if(!k||!n)return;const x=(e.clientX-k.left)/k.width*W;setSec(Math.max(0,Math.min(n-1,n<2?0:Math.round((x-L)/((W-L-R)/(n-1))))));};
  return(<div data-geri="1" style={S.mod} onClick={onKapat}><div style={S.modC} role="dialog" aria-modal="true" aria-label={v?.ad||"Grafik"} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
    <div style={{fontSize:18,fontWeight:800,marginBottom:2}}>{v?.ad||"Yükleniyor…"}</div>{hata&&<div role="alert" style={{fontSize:14,fontWeight:600,color:C.red}}>{hata}</div>}
    {v&&<><div style={{fontSize:13,color:C.dim,marginBottom:10}}>{aralikYaz(v)?`Normal: ${aralikYaz(v)}`:"Son 60 gün"}</div>
      {!n?<div style={S.emp}>Henüz okunmuş değer yok.</div>:<>
        <div aria-live="polite" style={{display:"flex",alignItems:"center",gap:8,fontSize:14,fontWeight:700,marginBottom:6,minHeight:28}}><span style={{flex:1}}>{gunAd(s.g)} {s.v==="gece"?"gece":"gündüz"}: {degerYaz({tip:v.tip,sayi:s.x,durum:s.d,birim:v.birim})}</span>{s.s&&s.s!=="normal"&&<Etiket C={C} k={s.s} i="!">{s.s==="kritik"?"tehlikeli":"sınır dışı"}</Etiket>}</div>
        {v.tip==="sayi"?<svg ref={kutu} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${v.ad}, son ${n} okuma`} tabIndex={0} style={{width:"100%",display:"block",touchAction:"pan-y",outline:"none"}} onPointerDown={bul} onPointerMove={bul} onKeyDown={e=>{if(e.key==="ArrowRight")setSec(x=>Math.min(n-1,(x??n-1)+1));if(e.key==="ArrowLeft")setSec(x=>Math.max(0,(x??n-1)-1));}}>
          {(v.alt!=null||v.ust!=null)&&<rect x={L} y={gy(Math.min(o.b,v.ust??o.b))} width={W-L-R} height={Math.max(0,gy(Math.max(o.a,v.alt??o.a))-gy(Math.min(o.b,v.ust??o.b)))} fill={C.greenD}/>}
          {[...new Set([v.alt,v.ust].filter(x=>x!=null))].map(x=><g key={x}><line x1={L} y1={gy(x)} x2={W-R} y2={gy(x)} stroke={C.green} strokeWidth="1" opacity="0.6"/><text x={L-5} y={gy(x)+4} textAnchor="end" fontSize="11" fill={C.dim}>{sayiYaz(x)}</text></g>)}
          {n>1&&<polyline points={l.map((x,i)=>`${gx(i)},${gy(x.x)}`).join(" ")} fill="none" stroke={C.accent} strokeWidth="2" strokeLinejoin="round"/>}
          {l.map((x,i)=>x.s&&x.s!=="normal"?<rect key={i} x={gx(i)-4.5} y={gy(x.x)-4.5} width="9" height="9" transform={`rotate(45 ${gx(i)} ${gy(x.x)})`} fill={C.red} stroke={C.card} strokeWidth="2"/>:n<=31?<circle key={i} cx={gx(i)} cy={gy(x.x)} r="3.5" fill={C.accent} stroke={C.card} strokeWidth="1.5"/>:null)}
          {sec!=null&&<line x1={gx(sec)} y1={U} x2={gx(sec)} y2={H-A} stroke={C.text} strokeWidth="1"/>}
          <text x={L} y={H-6} fontSize="11" fill={C.dim}>{gunAd(l[0].g)}</text>{n>1&&<text x={W-R} y={H-6} textAnchor="end" fontSize="11" fill={C.dim}>{gunAd(l[n-1].g)}</text>}
        </svg>:<div style={{display:"grid",gap:6,maxHeight:300,overflowY:"auto"}}>{l.slice().reverse().map((x,i)=><div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:14,padding:"6px 0",borderBottom:`1px solid ${C.border}`}}><span>{gunAd(x.g)} {x.v==="gece"?"gece":"gündüz"}</span><Etiket C={C} k={x.s||"normal"} i={x.s==="normal"?"✓":"!"}>{durumYaz(x.d)}</Etiket></div>)}</div>}
        {v.tip==="sayi"&&<div style={{display:"flex",flexWrap:"wrap",gap:"4px 14px",fontSize:12,color:C.dim,marginTop:6}}>{(v.alt!=null||v.ust!=null)&&<span><i style={{display:"inline-block",width:12,height:10,borderRadius:2,background:C.greenD,border:`1px solid ${C.green}`,marginRight:5}}/>normal aralık</span>}<span><i style={{display:"inline-block",width:8,height:8,background:C.red,transform:"rotate(45deg)",marginRight:7}}/>sınır dışı okuma</span></div>}</>}
      {v.dayanak&&<div style={{fontSize:12,color:C.dim,marginTop:10,lineHeight:1.5}}>Sınırın dayanağı: {v.dayanak}</div>}</>}
    <button style={{...S.btn(C.bg,C.text)}} onClick={onKapat}>Kapat</button></div></div>);
}

// ═══ Bir cihaz satırı: dokununca fotoğraf, grafik, düzeltme ═══
function Satir({T,r,turId,acik,onAc,onDegis,onFoto,onGrafik}){
  const{C,S,supabase,bildir}=T,d=satirDurum(r),[duz,setDuz]=useState(null),[yuk,setYuk]=useState(false),not=[r.neden&&r.sonuc!=="normal"?r.neden:aralikYaz(r)?`normal ${aralikYaz(r)}`:"",r.kay==="elle"?"elle düzeltildi":r.emin===false?"yapay zekâ emin değil":""].filter(Boolean).join(" · ");
  async function kaydet(p){setYuk(true);try{const{data,error}=await supabase.rpc("gk_elle",{p_tur:turId,p_kod:r.kod,p_sayi:p.sayi??null,p_durum:p.durum??null});if(error)throw error;if(!data?.ok)bildir("⚠ "+(data?.hata||"Kaydedilemedi"));else{bildir("✓ Kaydedildi");setDuz(null);onDegis(data);}}catch(e){bildir("⚠ "+hataMetni(e));}setYuk(false);}
  const kucuk={minHeight:40,padding:"8px 12px",borderRadius:10,border:`1px solid ${C.border}`,background:C.card,color:C.text,fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer"};
  return(<div style={{borderTop:`1px solid ${C.border}`}}>
    <button aria-expanded={acik} onClick={onAc} style={{display:"flex",alignItems:"center",gap:10,width:"100%",minHeight:52,padding:"8px 0",border:"none",background:"none",textAlign:"left",fontFamily:"inherit",color:C.text,cursor:"pointer"}}>
      <span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:14,fontWeight:600}}>{r.ad}</span>{not&&<span style={{display:"block",fontSize:12,color:C.dim,marginTop:1}}>{not}</span>}</span>
      {!r.eksik&&<b style={{fontSize:15,color:d.k==="normal"?C.text:renk(C,d.k)[0],whiteSpace:"nowrap"}}>{degerYaz(r)}</b>}
      {d.k==="normal"?<span role="img" aria-label="normal" style={{color:C.green,fontWeight:800,width:18,textAlign:"center"}}>✓</span>:<Etiket C={C} k={d.k} i={d.i}>{d.ad}</Etiket>}</button>
    {acik&&<div style={{paddingBottom:12}}>
      {r.url&&<button aria-label={`${r.ad} fotoğrafını büyüt`} onClick={()=>onFoto(r)} style={{display:"block",padding:0,border:"none",borderRadius:12,overflow:"hidden",background:C.bg,cursor:"pointer",marginBottom:10,width:"100%"}}><img src={r.url} alt={r.ad} loading="lazy" style={{width:"100%",maxHeight:260,objectFit:"cover",display:"block"}}/></button>}
      {r.eksik==="yok"&&<div style={{fontSize:13,color:C.dim,marginBottom:10}}>Bu turda bu cihazın fotoğrafı çekilmemiş.</div>}
      {duz==null?<div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button style={kucuk} onClick={()=>onGrafik(r.kod)}>📈 Grafik</button><button style={kucuk} onClick={()=>setDuz(r.tip==="sayi"?(r.sayi!=null?String(r.sayi).replace(".",","):""):"sec")}>✏️ {r.eksik?"Değeri yaz":"Düzelt"}</button></div>
        :r.tip==="sayi"?<form style={{display:"flex",gap:8,alignItems:"center"}} onSubmit={e=>{e.preventDefault();const x=Number(String(duz).replace(",","."));if(!String(duz).trim()||!Number.isFinite(x))return bildir("⚠ Sayı yaz");kaydet({sayi:x});}}><input autoFocus aria-label={`${r.ad} değeri`} inputMode="decimal" value={duz} onChange={e=>setDuz(e.target.value.replace(/[^\d.,-]/g,"").slice(0,8))} style={{...S.inp,marginBottom:0,flex:1,minWidth:0}}/><span style={{fontSize:14,color:C.dim}}>{r.birim}</span><button type="submit" disabled={yuk} style={{...kucuk,background:C.accent,color:"#fff",border:"none",minHeight:44}}>{yuk?"…":"Kaydet"}</button><button type="button" style={{...kucuk,minHeight:44}} onClick={()=>setDuz(null)}>Vazgeç</button></form>
        :<div role="group" aria-label={`${r.ad} durumu`} style={{display:"flex",gap:8,flexWrap:"wrap"}}>{(r.secenek||[]).map(x=><button key={x} disabled={yuk} style={{...kucuk,minHeight:44,borderColor:r.durum===x?C.accent:C.border,color:r.durum===x?C.accent:C.text}} onClick={()=>kaydet({durum:x})}>{durumYaz(x)}</button>)}<button style={{...kucuk,minHeight:44}} onClick={()=>setDuz(null)}>Vazgeç</button></div>}
    </div>}</div>);
}

// ═══ Tur ayrıntısı ═══
function Tur({T,id,onGeri,onDegisti}){
  const{C,S,supabase,bildir}=T,[v,setV]=useState(null),[hata,setHata]=useState(""),[acik,setAcik]=useState(null),[foto,setFoto]=useState(null),[grafik,setGrafik]=useState(null),[isYuk,setIsYuk]=useState("");
  const al=useCallback(async()=>{try{const{data,error}=await supabase.rpc("gk_tur_ekran",{p_tur:id});if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Açılamadı");setV(data);setHata("");}catch(e){setHata(hataMetni(e));}},[supabase,id]);
  useEffect(()=>{al();try{window.scrollTo({top:0});}catch(e){}},[al]);
  async function isAc(k){setIsYuk(k);try{const{data,error}=await supabase.rpc("gk_ekran_is",{p_tur:id,p_konu:k});if(error)throw error;if(!data?.ok)bildir("⚠ "+(data?.hata||"İş açılamadı"));else{bildir(`🔧 #${data.no} ${data.yeni?"açıldı":"zaten açık"}`);await al();}}catch(e){bildir("⚠ "+hataMetni(e));}setIsYuk("");}
  const t=v?.tur,d=t?turDurum(t):null,oge=(l,b)=>({no:null,baslik:b,yer:"",gun:t.gun,fotolar:l});
  return(<div>
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}><button aria-label="Geri" data-geri="1" onClick={onGeri} style={{...S.btnS(C.card,C.text),width:44,minHeight:44,fontSize:20,padding:0}}>‹</button><div style={{fontSize:20,fontWeight:800,flex:1}}>{t?`${turAd(t.v)} turu · ${gunAd(t.gun)}`:"Tur"}</div></div>
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600}}>{hata}</div>}{!v&&!hata&&<div style={S.emp}>Yükleniyor…</div>}
    {v&&<><div style={{...S.crd,cursor:"default"}}><Etiket C={C} k={d.k} i={d.k==="tam"?"✓":"!"}>{d.yazi}</Etiket><div style={{fontSize:14,color:C.dim,marginTop:8,lineHeight:1.5}}>{[t.kim||"Kim yaptı belli değil",t.ilk?`${t.ilk}${t.son&&t.son!==t.ilk?` – ${t.son}`:""}`:"",t.dk?`${t.dk} dakika`:"",`${t.foto} fotoğraf`].filter(Boolean).join(" · ")}</div>
        {v.fark&&<div style={{fontSize:14,fontWeight:600,color:C.orange,marginTop:4}}>🔄 {v.fark}</div>}{t.okundu&&t.bekleyen>0&&<div style={{fontSize:13,color:C.dim,marginTop:4}}>Sonradan gelen {t.bekleyen} fotoğraf bir sonraki okumada bakılacak.</div>}</div>
      {!t.okundu&&t.foto>0&&<div style={{...S.crd,cursor:"default",fontSize:14,color:C.dim}}>Fotoğraflar geldi. Yapay zekâ okuyunca değerler ve atlanan cihazlar burada çıkar.</div>}
      {(v.konu||[]).map(k=>{const kotu=k.satir.some(r=>!r.eksik&&r.sonuc&&r.sonuc!=="normal");return(<div key={k.kod} style={{...S.crd,cursor:"default",paddingBottom:4}}><div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}><div style={{fontSize:16,fontWeight:800,flex:1}}><span aria-hidden="true">{k.ikon} </span>{k.ad}</div>{k.is?.durum==="open"?<Etiket C={C} k="bilgi" i="🔧">#{k.is.no} açık</Etiket>:kotu?<button disabled={isYuk===k.kod} onClick={()=>isAc(k.kod)} style={{minHeight:40,padding:"8px 14px",borderRadius:10,border:"none",background:C.accent,color:"#fff",fontSize:13,fontWeight:700,fontFamily:"inherit",cursor:"pointer"}}>{isYuk===k.kod?"Açılıyor…":"🔧 İş aç"}</button>:null}</div>
        {kotu&&k.oneri&&<div style={{fontSize:13,color:C.dim,marginBottom:6,lineHeight:1.45}}>{k.oneri}</div>}
        {k.satir.map(r=><Satir key={r.kod} T={T} r={r} turId={id} acik={acik===r.kod} onAc={()=>setAcik(a=>a===r.kod?null:r.kod)} onDegis={x=>{setV(x);onDegisti&&onDegisti();}} onFoto={x=>setFoto({o:oge([x.url],x.ad),i:0})} onGrafik={setGrafik}/>)}</div>);})}
      {v.foto.length>0&&<div style={{...S.crd,cursor:"default"}}><div style={{fontSize:16,fontWeight:800,marginBottom:8}}>Turun fotoğrafları ({v.foto.length})</div><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(76px,1fr))",gap:6}}>{v.foto.map((f,i)=><button key={f.id} aria-label={`Fotoğraf ${i+1}, ${f.saat}`} onClick={()=>setFoto({o:oge(v.foto.map(x=>x.url),`${turAd(t.v)} turu`),i})} style={{padding:0,border:"none",borderRadius:10,overflow:"hidden",background:"#EEF1F3",aspectRatio:"1",cursor:"pointer"}}><img src={f.url} alt="" loading="lazy" style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/></button>)}</div></div>}</>}
    {foto&&<Buyuk T={T} oge={foto.o} ilk={foto.i} onKapat={()=>setFoto(null)}/>}{grafik&&<Grafik T={T} kod={grafik} onKapat={()=>setGrafik(null)}/>}
  </div>);
}

// ═══ En çok atlananlar ═══
function Atlama({T}){
  const{C,S,supabase,bina}=T,[v,setV]=useState(null),[gor,setGor]=useState("cihaz"),[hepsi,setHepsi]=useState(false);
  useEffect(()=>{let dur=false;(async()=>{try{const{data}=await supabase.rpc("gk_atlama",{p_bina:bina});if(!dur&&data?.ok)setV(data);}catch(e){}})();return()=>{dur=true;};},[supabase,bina]);
  if(!v||!v.tur)return null;const cz=v.cihaz.filter(x=>x.eks>0),l=hepsi?cz:cz.slice(0,6),cubuk=(p)=><div aria-hidden="true" style={{height:8,borderRadius:4,background:C.accentD,marginTop:4,overflow:"hidden"}}><div style={{height:"100%",width:`${Math.min(100,p)}%`,background:C.accent,borderRadius:4}}/></div>;
  return(<div style={{...S.crd,cursor:"default"}}><div style={{fontSize:16,fontWeight:800,marginBottom:4}}>En çok ne atlanıyor?</div><div style={{fontSize:13,color:C.dim,marginBottom:10}}>Son 30 gün: {v.tur} turun {v.tam} tanesinde hepsi var. Toplam {v.eks} cihaz atlandı.</div>
    {v.kisi&&<div role="tablist" style={{display:"flex",gap:6,marginBottom:12}}>{[["cihaz","Cihaz"],["kisi","Kişi"]].map(([k,a])=><button key={k} role="tab" aria-selected={gor===k} onClick={()=>setGor(k)} style={{flex:1,minHeight:40,borderRadius:10,border:`1px solid ${gor===k?C.accent:C.border}`,background:gor===k?C.accentD:C.card,color:gor===k?C.accent:C.dim,fontSize:13,fontWeight:700,fontFamily:"inherit",cursor:"pointer"}}>{a}</button>)}</div>}
    {gor==="cihaz"||!v.kisi?<>{!cz.length&&<div style={{fontSize:14,color:C.green,fontWeight:700}}>✓ Atlanan cihaz yok.</div>}<div style={{display:"grid",gap:10}}>{l.map(x=><div key={x.kod}><div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:14}}><span style={{fontWeight:600}}>{x.ad}</span><span style={{color:C.dim,whiteSpace:"nowrap"}}>{x.ist} turun <b style={{color:C.text}}>{x.eks}</b> tanesinde yok</span></div>{cubuk(100*x.eks/x.ist)}</div>)}</div>{cz.length>6&&<button style={{...S.btn(C.bg,C.text)}} onClick={()=>setHepsi(h=>!h)}>{hepsi?"Kısalt":`${cz.length-6} cihaz daha`}</button>}</>
      :<div style={{display:"grid",gap:12}}>{v.kisi.map(k=><div key={k.ad}><div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:14}}><span style={{fontWeight:600}}>{k.ad}</span><span style={{color:C.dim}}>{k.tur} tur · tur başına <b style={{color:C.text}}>{sayiYaz(Math.round(10*k.eks/k.tur)/10)}</b> eksik</span></div>{cubuk(100*k.eks/Math.max(1,k.ist))}{k.cok.length>0&&<div style={{fontSize:12,color:C.dim,marginTop:4}}>{k.cok.slice(0,3).map(c=>`${c.ad} ${c.n}/${c.tur}`).join(" · ")}</div>}</div>)}</div>}</div>);
}

// ═══ Dışa aktarma ═══
function Disari({T}){
  const{C,S,supabase,bina,bildir}=T,[k,setK]=useState(""),[f,setF]=useState(null),gs=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  useEffect(()=>()=>{if(f?.url)try{URL.revokeObjectURL(f.url);}catch(e){}},[f]);
  async function hazirla(a){const n=new Date(),[b,s]=a==="gecen"?[new Date(n.getFullYear(),n.getMonth()-1,1),new Date(n.getFullYear(),n.getMonth(),0)]:[new Date(n.getFullYear(),n.getMonth(),1),n];setK(a);setF(null);
    try{const{data,error}=await supabase.rpc("gk_disari",{p_bina:bina,p_bas:gs(b),p_bit:gs(s)});if(error)throw error;if(!data?.ok)throw new Error(data?.hata);if(!data.satir.length){bildir("Bu ayda okunmuş tur yok");setK("");return;}
      const ad=`Gunluk_Kontrol_${gs(b).slice(0,7)}.csv`,bl=new Blob([csv(data.satir)],{type:"text/csv;charset=utf-8"}),dosya=new File([bl],ad,{type:"text/csv"});let pay=false;try{pay=!!(navigator.canShare&&navigator.canShare({files:[dosya]}));}catch(e){}setF({url:URL.createObjectURL(bl),ad,dosya,pay,n:data.satir.length});}catch(e){bildir("⚠ "+hataMetni(e));}setK("");}
  return(<div style={{...S.crd,cursor:"default"}}><div style={{fontSize:16,fontWeight:800,marginBottom:4}}>Excel'e aktar</div><div style={{fontSize:13,color:C.dim,marginBottom:10}}>Her turun her cihazı bir satır: değer, sınır, atlandı mı.</div>
    <div style={{display:"flex",gap:8}}>{[["bu","Bu ay"],["gecen","Geçen ay"]].map(([a,t])=><button key={a} disabled={!!k} onClick={()=>hazirla(a)} style={{...S.btnS(C.bg,C.accent),flex:1,minHeight:44}}>{k===a?"Hazırlanıyor…":t}</button>)}</div>
    {f&&<div style={{background:C.greenD,borderRadius:14,padding:14,marginTop:10}}><div style={{fontSize:14,fontWeight:700,color:C.green}}>Dosya hazır · {f.n} satır</div>{f.pay&&<button style={S.btn(C.green)} onClick={()=>navigator.share({files:[f.dosya],title:f.ad}).catch(()=>{})}>Paylaş ya da kaydet</button>}<a href={f.url} download={f.ad} style={{...S.btn(f.pay?C.card:C.green,f.pay?C.green:"#fff"),display:"block",textAlign:"center",textDecoration:"none"}}>Dosyayı indir</a></div>}</div>);
}

// ═══ Sınır değerleri (yalnız yönetici değiştirir) ═══
function Sinirlar({T}){
  const{C,S,supabase,bildir}=T,[ac,setAc]=useState(false),[l,setL]=useState(null),[d,setD]=useState(null),[yuk,setYuk]=useState(false);
  const al=useCallback(async()=>{try{const{data}=await supabase.rpc("gk_sinirlar");if(data?.ok)setL(data.liste.filter(x=>x.foto));}catch(e){}},[supabase]);useEffect(()=>{if(ac&&!l)al();},[ac,l,al]);
  const alan=[["alt","En az"],["ust","En çok"],["kalt","Tehlike altı"],["kust","Tehlike üstü"],["yalt","Yazın en az"],["yust","Yazın en çok"]];
  async function kaydet(){const p={};for(const[a]of alan){const s=String(d.v[a]??"").trim().replace(",",".");if(s!==""&&!Number.isFinite(Number(s)))return bildir("⚠ Sayı yaz");p[a]=s===""?null:Number(s);}setYuk(true);try{const{data,error}=await supabase.rpc("gk_sinir_yaz",{p_kod:d.kod,p});if(error)throw error;if(!data?.ok)bildir("⚠ "+(data?.hata||"Kaydedilemedi"));else{bildir("✓ Sınır değişti, bir sonraki turda geçerli");setD(null);al();}}catch(e){bildir("⚠ "+hataMetni(e));}setYuk(false);}
  return(<div style={{...S.crd,cursor:"default"}}><button aria-expanded={ac} onClick={()=>setAc(a=>!a)} style={{display:"flex",alignItems:"center",justifyContent:"space-between",width:"100%",minHeight:36,border:"none",background:"none",padding:0,fontSize:16,fontWeight:800,color:C.text,fontFamily:"inherit",cursor:"pointer"}}><span>Sınır değerleri</span><span aria-hidden="true">{ac?"▲":"▼"}</span></button>
    {ac&&!l&&<div style={{fontSize:13,color:C.dim,marginTop:8}}>Yükleniyor…</div>}
    {ac&&l&&l.map(x=>(<div key={x.kod} style={{borderTop:`1px solid ${C.border}`,padding:"8px 0",marginTop:8}}>{d?.kod===x.kod?<div><div style={{fontSize:14,fontWeight:700,marginBottom:8}}>{x.ad} {x.birim?`(${x.birim})`:""}</div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>{alan.map(([a,t])=><label key={a} style={{fontSize:12,color:C.dim}}>{t}<input aria-label={`${x.ad} ${t}`} inputMode="decimal" style={{...S.inp,marginBottom:0,marginTop:3}} value={d.v[a]??""} onChange={e=>setD(o=>({...o,v:{...o.v,[a]:e.target.value.replace(/[^\d.,-]/g,"").slice(0,8)}}))}/></label>)}</div><div style={{display:"flex",gap:8,marginTop:10}}><button disabled={yuk} style={{...S.btnS(C.accent,"#fff"),flex:1,minHeight:44}} onClick={kaydet}>{yuk?"…":"Kaydet"}</button><button style={{...S.btnS(C.bg,C.text),flex:1,minHeight:44}} onClick={()=>setD(null)}>Vazgeç</button></div></div>
      :<button onClick={()=>setD({kod:x.kod,v:Object.fromEntries(alan.map(([a])=>[a,x[a]==null?"":String(x[a]).replace(".",",")]))})} style={{display:"flex",alignItems:"center",gap:10,width:"100%",minHeight:44,border:"none",background:"none",padding:0,textAlign:"left",fontFamily:"inherit",color:C.text,cursor:"pointer"}}><span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:14,fontWeight:600}}>{x.ad}</span><span style={{display:"block",fontSize:12,color:C.dim}}>{aralikYaz({tip:"sayi",alt:x.alt,ust:x.ust,birim:x.birim})||"sınır yok"}{x.degisti?` · ${x.degisti}${x.kim?` ${x.kim}`:""}`:""}</span></span><span style={{color:C.accent,fontSize:13,fontWeight:700}}>Değiştir</span></button>}</div>))}</div>);
}

const Kurulum=({C,S})=>(<div style={{...S.crd,cursor:"default"}}><div style={{fontSize:16,fontWeight:800,marginBottom:6}}>Kontrol grubu henüz bağlı değil</div><div style={{fontSize:14,color:C.dim,lineHeight:1.55}}>Turlar Telegram'daki ayrı bir gruptan gelir. Bir kez kurulur:</div>
  <ol style={{margin:"8px 0 0",paddingLeft:22,fontSize:14,lineHeight:1.7}}><li>Telegram'da <b>Kasımpaşa Günlük Kontrol</b> adıyla grup aç.</li><li>Ekibi ve <b>@ibb_teknik_takip_bot</b> botunu ekle.</li><li>Botu grupta yönetici yap. Grup kendiliğinden bağlanır.</li></ol></div>);

// ═══ Özet ekranındaki kart ═══
export function KontrolKarti({T,onAc}){
  const{C,S,supabase,bina}=T,[p,setP]=useState(null);
  useEffect(()=>{let dur=false;const al=async()=>{try{const{data}=await supabase.rpc("gk_pano",{p_bina:bina,p_gun:3});if(!dur)setP(data?.ok?data:null);}catch(e){}};if(bina)al();const z=setInterval(()=>{if(!document.hidden)al();},300000);return()=>{dur=true;clearInterval(z);};},[supabase,bina]);
  if(!p||(!p.grup&&!p.admin))return null;const t=sonTur(p),d=t?turDurum(t):null,yok=p.grup?gunler(p,3).flatMap(g=>[[g.gun,"gece",g.gece],[g.gun,"gunduz",g.gunduz]]).filter(x=>x[2].k==="yok")[0]:null,k=yok&&(!t||yok[0]>t.gun||(yok[0]===t.gun&&yok[1]==="gece"&&t.v==="gunduz"))?"yok":d?.k;
  const yazi=!p.grup?"Telegram grubu bağlanınca başlar":k==="yok"?`${gunAd(yok[0])} ${yok[1]==="gece"?"gece":"gündüz"} turu yapılmadı`:d?`${gunAd(t.gun)} ${t.v==="gece"?"gece":"gündüz"}: ${d.yazi}`:"Henüz tur gelmedi",[r]=renk(C,p.grup?k:"bilgi");
  return(<button onClick={onAc} style={{...S.crd,display:"flex",alignItems:"center",gap:12,width:"100%",textAlign:"left",fontFamily:"inherit",color:C.text,marginBottom:12,WebkitAppearance:"none"}}><span aria-hidden="true" style={{width:40,height:40,borderRadius:12,background:renk(C,p.grup?k:"bilgi")[1],color:r,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,fontWeight:800,flexShrink:0}}>{!p.grup?"📋":k==="tam"?"✓":k==="yok"?"✕":k==="sorun"?"!":"📷"}</span>
    <span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:15,fontWeight:700}}>Günlük kontrol</span><span style={{display:"block",fontSize:13,color:k==="sorun"||k==="yok"?r:C.dim,fontWeight:k==="sorun"||k==="yok"?600:400,marginTop:3}}>{yazi}</span></span><span aria-hidden="true" style={{fontSize:20,color:C.muted}}>›</span></button>);
}

// ═══ Sayfa ═══
export default function Kontrol({T,onGeri}){
  const{C,S,supabase,bina}=T,[p,setP]=useState(null),[hata,setHata]=useState(""),[tur,setTur]=useState(null),[son,setSon]=useState(null),[hepsi,setHepsi]=useState(false);
  const al=useCallback(async()=>{if(!bina)return;try{const{data,error}=await supabase.rpc("gk_pano",{p_bina:bina,p_gun:31});if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Açılamadı");setP(data);setHata("");const t=sonTur(data);if(t){const{data:d}=await supabase.rpc("gk_tur_ekran",{p_tur:t.id});setSon(d?.ok?d:null);}}catch(e){setHata(hataMetni(e));}},[supabase,bina]);
  useEffect(()=>{al();},[al]);useEffect(()=>{const z=setInterval(()=>{if(!document.hidden&&!tur)al();},120000);return()=>clearInterval(z);},[al,tur]);
  if(tur)return <Tur T={T} id={tur} onGeri={()=>{setTur(null);al();}} onDegisti={null}/>;
  const G=p?gunler(p,31):[],l=hepsi?G:G.slice(0,7),st=son?.tur,sd=st?turDurum(st):null,sat=(son?.konu||[]).flatMap(k=>k.satir.map(r=>({...r,konu:k}))),eks=sat.filter(r=>r.eksik),kotu=sat.filter(r=>!r.eksik&&r.sonuc&&r.sonuc!=="normal");
  const hucre=(g,v,x)=>{const[r,z]=renk(C,x.k),ac=!!x.t&&x.t.foto>0;return(<button disabled={!ac} aria-label={`${gunAd(g)} ${v==="gece"?"gece":"gündüz"}: ${x.yazi}`} onClick={()=>setTur(x.t.id)} style={{flex:"1 1 0",minWidth:0,minHeight:48,padding:"6px 8px",borderRadius:10,border:"none",background:z,color:r,fontSize:12.5,fontWeight:700,fontFamily:"inherit",textAlign:"left",cursor:ac?"pointer":"default",lineHeight:1.25}}><span aria-hidden="true">{v==="gece"?"🌙 ":"☀️ "}</span>{x.k==="tam"?"✓ Tam":x.k==="bekliyor"?"Okunacak":x.yazi}</button>);};
  return(<div>
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}><button aria-label="Geri" onClick={onGeri} style={{...S.btnS(C.card,C.text),width:44,minHeight:44,fontSize:20,padding:0}}>‹</button><div style={{fontSize:20,fontWeight:800,flex:1}}>Günlük kontrol</div></div>
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600}}>{hata}</div>}{!p&&!hata&&<div style={S.emp}>Yükleniyor…</div>}
    {p&&!p.grup&&<Kurulum C={C} S={S}/>}
    {st&&<div style={{...S.crd,cursor:"default"}}><div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:4}}><div style={{fontSize:16,fontWeight:800,flex:1,minWidth:160}}>{turAd(st.v)} turu · {gunAd(st.gun)}</div><Etiket C={C} k={sd.k} i={sd.k==="tam"?"✓":"!"}>{sd.yazi}</Etiket></div>
      <div style={{fontSize:13,color:C.dim}}>{[st.kim||"Kim yaptı belli değil",st.ilk,st.dk?`${st.dk} dakika`:"",`${st.foto} fotoğraf`].filter(Boolean).join(" · ")}{son.fark?` · 🔄 ${son.fark}`:""}</div>
      {eks.length>0&&<div style={{marginTop:10}}><div style={{fontSize:13,fontWeight:800,color:C.red,marginBottom:2}}>Atlanan</div><div style={{fontSize:14,lineHeight:1.5}}>{eks.map(r=>r.ad+(r.eksik==="okunmuyor"?" (okunmuyor)":"")).join(", ")}</div></div>}
      {kotu.length>0&&<div style={{marginTop:10}}><div style={{fontSize:13,fontWeight:800,color:C.orange,marginBottom:2}}>Sınır dışı</div>{kotu.map(r=><div key={r.kod} style={{fontSize:14,lineHeight:1.5}}><b>{r.ad}: {degerYaz(r)}</b>{r.neden?<span style={{color:C.dim}}> · {r.neden}</span>:null}</div>)}</div>}
      <button style={{...S.btn(C.accent)}} onClick={()=>setTur(st.id)}>{kotu.length?"Aç ve iş ver":"Turu aç"}</button></div>}
    {p?.grup&&!st&&<div style={{...S.crd,cursor:"default",fontSize:14,color:C.dim}}>Grup bağlı: {p.grup.ad}. İlk turun fotoğrafları gelince burada görünür.</div>}
    {G.length>0&&<div style={{...S.crd,cursor:"default"}}><div style={{fontSize:16,fontWeight:800,marginBottom:8}}>Gün gün</div><div style={{display:"grid",gap:8}}>{l.map(g=><div key={g.gun} style={{display:"flex",alignItems:"stretch",gap:6}}><div style={{width:54,flexShrink:0,fontSize:12.5,fontWeight:600,color:C.dim,display:"flex",alignItems:"center"}}>{gunAd(g.gun)}</div>{hucre(g.gun,"gunduz",g.gunduz)}{hucre(g.gun,"gece",g.gece)}</div>)}</div>{G.length>7&&<button style={{...S.btn(C.bg,C.text)}} onClick={()=>setHepsi(h=>!h)}>{hepsi?"Kısalt":"Son 31 günü göster"}</button>}</div>}
    {p?.grup&&<Atlama T={T}/>}{p?.grup&&<Disari T={T}/>}{p?.admin&&<Sinirlar T={T}/>}
  </div>);
}
