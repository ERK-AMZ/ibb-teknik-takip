// v5.48 · İş yükü ekranı: canlı gösterge, gün eğrisi, kaç kişi yeterdi, kim ne kadar doluydu, dönem.
// Yalnız app_meta.yuk_gorur listesindekiler görür; kural sunucuda (is_yuku, is_yuku_donem, is_yuku_anlik, is_yuku_rutin).
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { BOLGE, bolge, gunStr, gunEkle, saat, sureYaz, virgul, oran, gunYuk, donemOzet, gecKalma, gunCumle, tepe, aralik } from './yuk.js';

const P={zemin:"#0F1C2B",iz:"#22344A",yazi:"#F2F6FA",soluk:"#A9BACB",seri:"#338ced"}; // koyu gösterge paneli
const hataMetni=e=>/failed to fetch|networkerror|load failed/i.test(e?.message||"")?"İnternet yok. Bağlantı gelince yenilenir.":(e?.message||"Açılamadı");
const gunAd=s=>{try{return new Date(s+"T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"long",weekday:"long"});}catch(e){return s;}};
const ayGun=s=>{try{return new Date(s+"T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"short"});}catch(e){return s;}};
const SURELER=[[5,"5 dk"],[10,"10 dk"],[20,"20 dk"],[30,"30 dk"],[60,"1 saat"],[120,"2 saat"],[180,"3 saat"],[240,"4 saat"],[480,"Tüm gün"]];
const nokta=(cx,cy,r,a)=>{const t=(a-90)*Math.PI/180;return[cx+r*Math.cos(t),cy+r*Math.sin(t)];};
const yay=(cx,cy,r,a,b)=>{const[x1,y1]=nokta(cx,cy,r,a),[x2,y2]=nokta(cx,cy,r,b);return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${b-a>180?1:0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;};
const aci=y=>-120+2.4*Math.max(0,Math.min(100,y)); // 0..100 → -120°..+120°

// ═══ İbreli gösterge ═══
export function Gosterge({yuzde,tepeY,alt}){
  const b=bolge(yuzde),cx=160,cy=150,r=118;
  return(<svg viewBox="0 -4 320 240" role="img" aria-label={`Doluluk yüzde ${yuzde}, ${b.ad}`} style={{width:"100%",maxWidth:360,display:"block",margin:"0 auto"}}>
    {BOLGE.map(z=><path key={z.k} d={yay(cx,cy,r,aci(z.a)+(z.a?0.8:0),aci(Math.min(z.b,100))-(z.b<100?0.8:0))} fill="none" stroke={z.r} strokeWidth="13" opacity={z.k===b.k?1:0.42}/>)}
    {Array.from({length:11},(_,i)=>i*10).map(v=>{const[x1,y1]=nokta(cx,cy,r-13,aci(v)),[x2,y2]=nokta(cx,cy,r-(v%50?20:25),aci(v));return <line key={v} x1={x1} y1={y1} x2={x2} y2={y2} stroke={P.soluk} strokeWidth={v%50?1.2:2}/>;})}
    {[0,25,50,75,100].map(v=>{const[x,y]=nokta(cx,cy,r+20,aci(v));return <text key={v} x={x} y={y+4} textAnchor="middle" fontSize="12" fill={P.soluk}>{v}</text>;})}
    {tepeY!=null&&tepeY>0&&(()=>{const a=aci(tepeY),[x1,y1]=nokta(cx,cy,r-10,a),[x2,y2]=nokta(cx,cy,r+10,a);return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={P.yazi} strokeWidth="4" strokeLinecap="round"><title>{`En yoğun an %${tepeY}`}</title></line>;})()}
    <g style={{transform:`rotate(${aci(yuzde)}deg)`,transformOrigin:`${cx}px ${cy}px`,transition:"transform .9s cubic-bezier(.2,1.3,.4,1)"}}><path d={`M${cx-3.6} ${cy+12}L${cx-1.2} ${cy-r+22}L${cx+1.2} ${cy-r+22}L${cx+3.6} ${cy+12}Z`} fill={P.yazi}/></g>
    <circle cx={cx} cy={cy} r="9" fill={P.yazi}/><circle cx={cx} cy={cy} r="4" fill={P.zemin}/>
    <text x={cx} y="205" textAnchor="middle" fontSize="38" fontWeight="800" fill={P.yazi}>%{yuzde}</text>
    <text x={cx} y="226" textAnchor="middle" fontSize="14" fontWeight="600" fill={P.soluk}>{alt||b.ad}</text>
      </svg>);
}

// ═══ Gün eğrisi: saat saat kaç kişi işteydi ═══
export function GunEgrisi({egri,kisi,gecen,canli}){
  const kutu=useRef(null),[sec,setSec]=useState(null);
  const W=340,H=150,L=22,R=8,U=16,A=22,gx=dk=>L+(W-L-R)*dk/540,ust=Math.max(kisi||0,...(egri||[0]),1),gy=v=>U+(H-U-A)*(1-v/(ust+0.4));
  const d=egri||[];let cz=d.length?`M${gx(0)} ${gy(0)}`:"";d.forEach((v,i)=>{cz+=`L${gx(i*15)} ${gy(v)}L${gx(Math.min((i+1)*15,gecen||540))} ${gy(v)}`;});if(d.length)cz+=`L${gx(Math.min(d.length*15,gecen||540))} ${gy(0)}`;
  const t=tepe(d),bul=e=>{const k=kutu.current?.getBoundingClientRect();if(!k||!d.length)return;const x=(e.clientX-k.left)/k.width*W,i=Math.floor((x-L)/((W-L-R)/36));setSec(i>=0&&i<d.length?i:null);};
  const yaz=sec!=null?`${saat(sec*15)} · ${d[sec]} kişi işte · ${Math.max(0,kisi-d[sec])} kişi boşta`:t?`En yoğun an ${t.saat}: ${t.v} kişi işte`:"İş kaydı yok";
  return(<div>
    <div aria-live="polite" style={{fontSize:13,fontWeight:600,color:P.yazi,marginBottom:4,minHeight:18}}>{sec==null&&t&&<i aria-hidden="true" style={{display:"inline-block",width:4,height:13,borderRadius:2,background:P.yazi,marginRight:7,verticalAlign:"-1px"}}/>}{yaz}</div>
    <svg ref={kutu} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Saat saat işteki kişi sayısı. ${yaz}`} tabIndex={0} style={{width:"100%",display:"block",touchAction:"pan-y",outline:"none"}} onPointerMove={bul} onPointerDown={bul} onPointerLeave={()=>setSec(null)}
      onKeyDown={e=>{if(e.key==="ArrowRight")setSec(s=>Math.min(d.length-1,(s==null?-1:s)+1));if(e.key==="ArrowLeft")setSec(s=>Math.max(0,(s==null?d.length:s)-1));}}>
      {[0,120,240,360,480].map(x=><g key={x}><line x1={gx(x)} y1={U} x2={gx(x)} y2={H-A} stroke={P.iz} strokeWidth="1"/><text x={gx(x)} y={H-7} textAnchor="middle" fontSize="11" fill={P.soluk}>{saat(x)}</text></g>)}
      <line x1={L} y1={gy(0)} x2={W-R} y2={gy(0)} stroke={P.soluk} strokeWidth="1"/><text x={L-6} y={gy(0)+4} textAnchor="end" fontSize="11" fill={P.soluk}>0</text>
      {kisi>0&&<><line x1={L} y1={gy(kisi)} x2={W-R} y2={gy(kisi)} stroke={P.soluk} strokeWidth="1.5" strokeDasharray="6 4"/><text x={L-6} y={gy(kisi)+4} textAnchor="end" fontSize="11" fill={P.yazi}>{kisi}</text><text x={W-R} y={gy(kisi)-5} textAnchor="end" fontSize="11" fill={P.soluk}>binadaki {kisi} kişi</text></>}
      {d.length>0&&<><path d={cz+"Z"} fill={P.seri} opacity="0.28"/><path d={cz} fill="none" stroke={P.seri} strokeWidth="2" strokeLinejoin="round"/></>}
      {canli&&gecen>0&&gecen<540&&<g><line x1={gx(gecen)} y1={U-4} x2={gx(gecen)} y2={H-A} stroke={P.yazi} strokeWidth="1.5"/><text x={Math.min(gx(gecen),W-28)} y={U-6} textAnchor="middle" fontSize="11" fontWeight="700" fill={P.yazi}>şimdi</text></g>}
      {sec!=null&&<g><line x1={gx(sec*15+7.5)} y1={U} x2={gx(sec*15+7.5)} y2={H-A} stroke={P.yazi} strokeWidth="1"/><circle cx={gx(sec*15+7.5)} cy={gy(d[sec])} r="5" fill={P.seri} stroke={P.zemin} strokeWidth="2"/></g>}
    </svg>
  </div>);
}

// ═══ Kaç kişi yeterdi? ═══
function YetenGrafik({C,liste,yetenN,vardi}){
  const[sec,setSec]=useState(null),l=liste.filter(x=>x.n<=Math.max(8,Math.ceil(vardi||0))),W=340,H=150,L=30,U=18,A=24,bw=(W-L-6)/Math.max(l.length,1),gy=v=>U+(H-U-A)*(1-v/100),vr=Math.round(vardi||0),s=l.find(x=>x.n===(sec??yetenN))||l[l.length-1];
  if(!l.length)return <div style={{fontSize:13,color:C.dim}}>Bu günde hesaplanacak iş yok.</div>;
  return(<div>
    <div aria-live="polite" style={{fontSize:13,color:C.dim,marginBottom:6,minHeight:34}}>{s?<><b style={{color:C.text}}>{s.n} kişiyle</b> aynı gün gelip biten {s.tot} işin {s.tam} tanesi 30 dakika içinde başlardı (%{oran(s.tam,s.tot)}). En uzun bekleme {sureYaz(s.bek)}.</>:null}</div>
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",display:"block"}} role="group" aria-label="Kişi sayısına göre 30 dakika içinde başlayan işlerin yüzdesi">
      {[0,50,100].map(v=><g key={v}><line x1={L} y1={gy(v)} x2={W} y2={gy(v)} stroke={C.border} strokeWidth="1"/><text x={L-5} y={gy(v)+4} textAnchor="end" fontSize="11" fill={C.dim}>{v}</text></g>)}
      {l.map((x,i)=>{const y=oran(x.tam,x.tot),on=x.n===yetenN,cx=L+bw*i+bw/2,g=Math.min(24,bw-6),h=Math.max(2,gy(0)-gy(y)),r=Math.min(4,h);return(<g key={x.n} tabIndex={0} role="button" aria-label={`${x.n} kişi: yüzde ${y}`} style={{cursor:"pointer",outline:"none"}} onClick={()=>setSec(x.n)} onFocus={()=>setSec(x.n)}>
        <rect x={L+bw*i} y={U-14} width={bw} height={H-U+10} fill="transparent"/>
        <path d={`M${cx-g/2} ${gy(0)}V${gy(0)-h+r}Q${cx-g/2} ${gy(0)-h} ${cx-g/2+r} ${gy(0)-h}H${cx+g/2-r}Q${cx+g/2} ${gy(0)-h} ${cx+g/2} ${gy(0)-h+r}V${gy(0)}Z`} fill={on?C.accent:"#B9C4D0"} stroke={sec===x.n?C.text:"none"} strokeWidth="1.5"/>
        {(on||x.n===vr)&&<text x={cx} y={gy(y)-5} textAnchor="middle" fontSize="12" fontWeight="700" fill={C.text}>%{y}</text>}
        <text x={cx} y={H-10} textAnchor="middle" fontSize="12" fontWeight={on||x.n===vr?700:400} fill={C.text}>{x.n}</text></g>);})}
      <line x1={L} y1={gy(90)} x2={W} y2={gy(90)} stroke={C.dim} strokeWidth="1.5" strokeDasharray="6 4"/>
    </svg>
    <div style={{display:"flex",flexWrap:"wrap",gap:"4px 14px",fontSize:12,color:C.dim,marginTop:4}}><span><i style={{display:"inline-block",width:10,height:10,borderRadius:3,background:C.accent,marginRight:5}}/>yeten en az kişi{yetenN?`: ${yetenN}`:" yok"}</span>{vardi>0&&<span>vardiyada: {virgul(vardi)}</span>}<span>kesik çizgi: hedef %90</span></div>
  </div>);
}

// ═══ Dönem sütunları ═══
function DonemGrafik({C,gunler,onGun}){
  const[sec,setSec]=useState(null),g=gunler.filter(x=>x.is_gunu&&x.kisi>0),W=Math.max(340,g.length*15+34),H=150,L=30,U=12,A=24,bw=(W-L-4)/Math.max(g.length,1),ust=Math.max(60,...g.map(gunYuk)),gy=v=>U+(H-U-A)*(1-v/ust),s=sec!=null?g[sec]:null;
  if(!g.length)return <div style={{fontSize:13,color:C.dim}}>Bu aralıkta hesaplanmış gün yok.</div>;
  return(<div>
    <div aria-live="polite" style={{fontSize:13,color:C.dim,marginBottom:6,minHeight:36,display:"flex",alignItems:"center",gap:8}}>{s?<><span style={{flex:1}}><b style={{color:C.text}}>{gunAd(s.gun)}: %{gunYuk(s)} · {bolge(gunYuk(s)).ad}</b><br/>{s.kisi} kişi · {s.is_n} iş{s.gereken?` · ${s.gereken} kişi yeterdi`:""}</span><button onClick={()=>onGun(s.gun)} style={{minHeight:36,padding:"6px 12px",border:"none",borderRadius:10,background:C.accentD,color:C.accent,fontSize:13,fontWeight:700,fontFamily:"inherit",cursor:"pointer"}}>Günü aç</button></>:"Güne dokun, ayrıntısı çıksın."}</div>
    <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch"}}><svg viewBox={`0 0 ${W} ${H}`} style={{width:W>340?W:"100%",display:"block"}} role="group" aria-label="Gün gün doluluk yüzdesi">
      {[0,25,50].concat(ust>75?[75,100].filter(v=>v<=ust):[]).map(v=><g key={v}><line x1={L} y1={gy(v)} x2={W} y2={gy(v)} stroke={C.border}/><text x={L-5} y={gy(v)+4} textAnchor="end" fontSize="11" fill={C.dim}>%{v}</text></g>)}
      {g.map((x,i)=>{const y=gunYuk(x),w=Math.min(24,bw-2),cx=L+bw*i+bw/2,h=Math.max(2,gy(0)-gy(y)),r=Math.min(4,h,w/2);return(<g key={x.gun} tabIndex={0} role="button" aria-label={`${gunAd(x.gun)} yüzde ${y}`} style={{cursor:"pointer",outline:"none"}} onClick={()=>setSec(i)} onFocus={()=>setSec(i)}>
        <rect x={L+bw*i} y={0} width={bw} height={H} fill="transparent"/><path d={`M${cx-w/2} ${gy(0)}V${gy(0)-h+r}Q${cx-w/2} ${gy(0)-h} ${cx-w/2+r} ${gy(0)-h}H${cx+w/2-r}Q${cx+w/2} ${gy(0)-h} ${cx+w/2} ${gy(0)-h+r}V${gy(0)}Z`} fill={C.accent} opacity={sec==null||sec===i?1:0.45}/>
        {(i===0||i===g.length-1||(g.length<=31&&new Date(x.gun+"T12:00:00").getDay()===1&&i>1&&i<g.length-2))&&<text x={i===g.length-1&&i>0?W-1:Math.max(L+12,cx)} y={H-7} textAnchor={i===g.length-1&&i>0?"end":"middle"} fontSize="11" fill={C.dim}>{ayGun(x.gun)}</text>}</g>);})}
      <line x1={L} y1={gy(35)} x2={W} y2={gy(35)} stroke={C.dim} strokeWidth="1.5" strokeDasharray="6 4"/><text x={W-2} y={gy(35)-5} textAnchor="end" fontSize="11" fill={C.dim}>bakım ekiplerinde tipik %35</text>
    </svg></div>
  </div>);
}

function Rutin({T,rutin,onKaydet}){
  const{C,S}=T,[l,setL]=useState(rutin||[]),[k,setK]=useState(false),[h,setH]=useState("");
  const deg=(i,a,v)=>setL(o=>o.map((x,j)=>j===i?{...x,[a]:v}:x)),inp={...S.inp,marginBottom:0,padding:"10px 8px",minWidth:0};
  async function kaydet(){const y=l.filter(x=>String(x.ad||"").trim()).map(x=>({ad:String(x.ad).trim(),kisi:Number(x.kisi)||0,dk:Number(x.dk)||0,saat:x.saat||"08:30"}));setK(true);setH("");const e=await onKaydet(y);setK(false);if(e)setH(e);}
  return(<div>
    <div style={{fontSize:13,color:C.dim,marginBottom:10}}>Kartı açılmayan günlük işler: kontrol turu, form doldurma, firma refakati. Yazmazsan bu süre boş görünür ve ekibe haksızlık olur.</div>
    {l.map((x,i)=>(<div key={i} style={{border:`1px solid ${C.border}`,borderRadius:12,padding:10,marginBottom:8}}>
      <div style={{display:"flex",gap:8,marginBottom:8}}><input aria-label={`Rutin iş ${i+1} adı`} style={{...inp,flex:1}} value={x.ad} maxLength={60} placeholder="Günlük kontrol turu" onChange={e=>deg(i,"ad",e.target.value)}/><button aria-label="Rutin işi çıkar" onClick={()=>setL(o=>o.filter((_,j)=>j!==i))} style={{width:44,border:"none",borderRadius:10,background:C.bg,color:C.dim,fontSize:16,fontWeight:700,cursor:"pointer"}}>✕</button></div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1.2fr",gap:8}}>{[["kisi","kişi","numeric"],["dk","dakika","numeric"]].map(([a,t,m])=><label key={a} style={{fontSize:12,color:C.dim}}>{t}<input aria-label={`Rutin iş ${i+1} ${t}`} inputMode={m} style={inp} value={x[a]} onChange={e=>deg(i,a,e.target.value.replace(/\D/g,"").slice(0,3))}/></label>)}<label style={{fontSize:12,color:C.dim}}>saat<input aria-label={`Rutin iş ${i+1} saat`} type="time" style={inp} value={x.saat} onChange={e=>deg(i,"saat",e.target.value)}/></label></div></div>))}
    {l.length<12&&<button style={{...S.btnS(C.bg,C.accent),width:"100%",minHeight:44}} onClick={()=>setL(o=>[...o,{ad:"",kisi:1,dk:60,saat:"08:30"}])}>＋ Rutin iş ekle</button>}
    {h&&<div role="alert" style={{fontSize:13,fontWeight:600,color:C.red,marginTop:8}}>{h}</div>}
    {(l.length>0||(rutin||[]).length>0)&&<button style={{...S.btn(C.accent),opacity:k?0.6:1}} disabled={k} onClick={kaydet}>{k?"Hesaplanıyor…":"Rutin işleri kaydet"}</button>}
  </div>);
}

// ═══ Kayıt düzeni: Aldım / Bitti anında mı basılıyor? (v5.49) ═══
function KayitDuzeni({T}){
  const{C,S,supabase,bina}=T,[v,setV]=useState(null),[ac,setAc]=useState(false);
  useEffect(()=>{let dur=false;(async()=>{try{const{data}=await supabase.rpc("kayit_duzeni",{p_bina:bina});if(!dur&&data?.ok)setV(data);}catch(e){}})();return()=>{dur=true;};},[supabase,bina]);
  if(!v||!v.n)return null;const l=ac?v.kisiler:v.kisiler.slice(0,4);
  return(<div style={{...S.crd,cursor:"default"}}><div style={{fontSize:16,fontWeight:800,marginBottom:4}}>Kayıt düzeni</div>
    <div style={{fontSize:14,lineHeight:1.45,marginBottom:4}}>Son 14 günde <b>{v.n} işin %{oran(v.aninda,v.n)} kadarı</b> anında girildi.</div><div style={{fontSize:13,color:C.dim,marginBottom:12}}>Sonradan girilen {v.sonradan} · topluca kapatılan {v.toplu} · açık unutulan {v.uzun}. Hedef %80.</div>
    <div style={{display:"grid",gap:12}}>{l.map(k=>(<div key={k.id}><div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:14}}><span style={{fontWeight:600}}>{k.ad}</span><span style={{color:C.dim}}>{k.n} iş · <b style={{color:C.text}}>%{k.yuzde}</b> anında</span></div><div aria-hidden="true" style={{height:8,borderRadius:4,background:C.accentD,marginTop:4,overflow:"hidden"}}><div style={{height:"100%",width:`${Math.min(100,k.yuzde||0)}%`,background:C.accent,borderRadius:4}}/></div>
      <div style={{fontSize:12,color:C.dim,marginTop:4}}>{[k.atanan?`geç alınan ${k.gec}/${k.atanan}`:"",k.uzun?`açık unutulan ${k.uzun}`:"",k.toplu?`toplu ${k.toplu}`:"",k.firsat?`boştayken kendi aldığı ${k.gonullu}/${k.firsat}`:""].filter(Boolean).join(" · ")}{k.dm===false?<span style={{color:C.orange,fontWeight:600}}> · Telegram'ı kapalı, hatırlatma gitmez</span>:null}</div></div>))}</div>
    {v.kisiler.length>4&&<button style={{...S.btn(C.bg,C.text)}} onClick={()=>setAc(a=>!a)}>{ac?"Kısalt":`${v.kisiler.length-4} kişi daha`}</button>}
    <div style={{fontSize:12,color:C.dim,marginTop:10,lineHeight:1.5}}>Anında: işe giderken Aldım'a, bitince Bitti'ye basılmış. Geç alınan: atamadan 10 dakikadan sonra kabul edilen.{v.acik?"":" Hatırlatma mesajları şu an kapalı."}</div></div>);
}

// ═══ Özet ekranındaki küçük kart (yalnız yetkilide görünür) ═══
export function YukKarti({T,tik,onAc}){
  const{C,S,supabase,bina}=T,[a,setA]=useState(null);
  useEffect(()=>{let dur=false;const al=async()=>{try{const{data}=await supabase.rpc("is_yuku_anlik",{p_bina:bina});if(!dur)setA(data?.ok?data:null);}catch(e){}};if(bina)al();const z=setInterval(al,60000);return()=>{dur=true;clearInterval(z);};},[supabase,bina,tik]);
  if(!a)return null;const n=a.kisiler.length,is=a.kisiler.filter(k=>k.no&&!k.bekliyor).length,y=oran(is,n),b=bolge(y);
  return(<button onClick={onAc} style={{...S.crd,display:"flex",alignItems:"center",gap:12,width:"100%",textAlign:"left",background:P.zemin,border:"none",color:P.yazi,fontFamily:"inherit"}}>
    <svg viewBox="0 0 60 40" width="60" height="40" aria-hidden="true"><path d={yay(30,34,24,-90,90)} fill="none" stroke={P.iz} strokeWidth="7"/>{y>0&&<path d={yay(30,34,24,-90,-90+1.8*Math.min(100,y))} fill="none" stroke={b.r} strokeWidth="7"/>}</svg>
    <span style={{flex:1}}><span style={{display:"block",fontSize:16,fontWeight:700}}>İş yükü · şu an %{y}</span><span style={{display:"block",fontSize:13,color:P.soluk,marginTop:2}}>{n?`${n} kişiden ${is} tanesi işte`:"Vardiyada kayıtlı kişi yok"}{a.kuyruk.length?` · ${a.kuyruk.length} iş bekliyor`:""}</span></span><span aria-hidden="true" style={{fontSize:20,color:P.soluk}}>›</span></button>);
}

// ═══ Sayfa ═══
export default function Yuk({T,tik,onGeri}){
  const{C,S,supabase,bina,bildir}=T,bugun=gunStr(new Date());
  const[gun,setGun]=useState(bugun),[v,setV]=useState(null),[anlik,setAnlik]=useState(null),[hata,setHata]=useState(""),[yuk,setYuk]=useState(true),[tur,setTur]=useState("ay"),[don,setDon]=useState(null),[rutin,setRutin]=useState(null),[ac,setAc]=useState(""),[sureIs,setSureIs]=useState(null),[sureYz,setSureYz]=useState(false);
  const sira=useRef(0),canli=gun===bugun;
  const al=useCallback(async(sessiz)=>{if(!bina)return;const no=++sira.current;if(!sessiz)setYuk(true);
    try{const[a,b]=await Promise.all([supabase.rpc("is_yuku",{p_bina:bina,p_gun:gun}),gun===gunStr(new Date())?supabase.rpc("is_yuku_anlik",{p_bina:bina}):Promise.resolve({data:null})]);
      if(no!==sira.current)return;if(a.error)throw a.error;if(!a.data?.ok)throw new Error(a.data?.hata||"Açılamadı");setV(a.data);setAnlik(b.data?.ok?b.data:null);setHata("");}
    catch(e){if(no===sira.current)setHata(hataMetni(e));}
    if(no===sira.current)setYuk(false);},[supabase,bina,gun]);
  useEffect(()=>{al(false);},[al]);
  const simdi=useRef(null),ilkTik=useRef(true);simdi.current=()=>{if(canli)al(true);};
  useEffect(()=>{if(ilkTik.current){ilkTik.current=false;return;}const z=setTimeout(()=>simdi.current(),900);return()=>clearTimeout(z);},[tik]); // iş durumu değişince; o an seçili gün okunur
  useEffect(()=>{if(!canli)return;const z=setInterval(()=>{if(!document.hidden)al(true);},30000);return()=>clearInterval(z);},[canli,al]);
  const donAl=useCallback(async()=>{if(!bina)return;try{const[b,s]=aralik(tur,bugun,don?.bas);const{data,error}=await supabase.rpc("is_yuku_donem",{p_bina:bina,p_bas:b,p_bit:s});if(error)throw error;if(data?.ok)setDon(data);}catch(e){}},[supabase,bina,tur,bugun]);
  useEffect(()=>{donAl();},[donAl]);
  useEffect(()=>{(async()=>{try{const{data}=await supabase.rpc("is_yuku_rutin",{p_bina:bina});if(data?.ok)setRutin(data.rutin||[]);}catch(e){}})();},[supabase,bina]);
  async function sureKaydet(j,d){setSureYz(true);try{const{data,error}=await supabase.rpc("is_sure_yaz",{p_job:j.id,p_dk:d});if(error)throw error;if(!data?.ok)bildir("⚠ "+(data?.hata||"Kaydedilemedi"));else{bildir(`✓ #${j.no} süresi yazıldı`);setSureIs(null);await al(true);donAl();}}catch(e){bildir("⚠ "+hataMetni(e));}setSureYz(false);}
  async function rutinKaydet(y){try{const{data,error}=await supabase.rpc("is_yuku_rutin",{p_bina:bina,p:y});if(error)throw error;if(!data?.ok)return data?.hata||"Kaydedilemedi";setRutin(data.rutin||[]);bildir("✓ Rutin işler kaydedildi");setAc("");al(true);donAl();return "";}catch(e){return hataMetni(e);}}
  const o=useMemo(()=>donemOzet(don?.gunler||[]),[don]),gk=useMemo(()=>gecKalma(don?.gunler||[]),[don]),yG=v?gunYuk(v):0,b=bolge(yG),tp=v?tepe(v.egri):null;
  const simdiN=anlik?anlik.kisiler.length:0,simdiIs=anlik?anlik.kisiler.filter(k=>k.no&&!k.bekliyor).length:0,gosterY=anlik?oran(simdiIs,simdiN):yG;
  const kart={...S.crd,cursor:"default"},bas=t=><div style={{fontSize:16,fontWeight:800,marginBottom:8}}>{t}</div>;
  const kutu=(ad,d,alt,iyi)=>(<div style={{flex:"1 1 0",minWidth:0,background:C.bg,borderRadius:12,padding:"10px 8px"}}><div style={{fontSize:12,color:C.dim}}>{ad}</div><div style={{fontSize:20,fontWeight:800,marginTop:2}}>{d}</div>{alt&&<div style={{fontSize:12,color:iyi==null?C.dim:iyi?C.green:C.orange,fontWeight:iyi==null?400:600}}>{iyi==null?"":iyi?"✓ ":"! "}{alt}</div>}</div>);
  const benzet=v?.benzet||[];
  return(<div style={{opacity:yuk&&v?0.65:1,transition:"opacity .15s"}}>
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}><button aria-label="Geri" onClick={onGeri} style={{...S.btnS(C.card,C.text),width:44,minHeight:44,fontSize:20,padding:0}}>‹</button><div style={{fontSize:20,fontWeight:800,flex:1}}>İş yükü</div></div>
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}><button aria-label="Önceki gün" onClick={()=>setGun(g=>gunEkle(g,-1))} style={{...S.btnS(C.card,C.text),width:44,minHeight:44,fontSize:18,padding:0}}>‹</button>
      <label style={{flex:1,textAlign:"center",fontSize:15,fontWeight:700,position:"relative",minHeight:44,display:"flex",alignItems:"center",justifyContent:"center",background:C.card,borderRadius:10}}>{canli?"Bugün · ":""}{gunAd(gun)}<input aria-label="Gün seç" type="date" value={gun} max={bugun} onChange={e=>{if(e.target.value&&e.target.value<=bugun)setGun(e.target.value);}} style={{position:"absolute",inset:0,opacity:0,width:"100%",height:"100%"}}/></label>
      <button aria-label="Sonraki gün" disabled={canli} onClick={()=>setGun(g=>gunEkle(g,1))} style={{...S.btnS(C.card,C.text),width:44,minHeight:44,fontSize:18,padding:0,opacity:canli?0.35:1}}>›</button></div>
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600}}>{hata}</div>}
    {!v&&!hata&&<div style={S.emp}>Hesaplanıyor…</div>}
    {v&&<>
      <section aria-label="Gösterge" style={{background:P.zemin,borderRadius:20,padding:"14px 14px 12px",marginBottom:10,color:P.yazi}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:13,color:P.soluk}}><span>{anlik?<><i aria-hidden="true" style={{display:"inline-block",width:8,height:8,borderRadius:4,background:"#0aac23",marginRight:6}}/>Canlı · {anlik.saat}</>:"Günün doluluğu"}</span><span style={{fontWeight:700,color:P.yazi}}>{(anlik?"Bugün: ":"")+(v.kisi?`${b.ad} gün`:"Kayıt yok")}{anlik&&v.kisi?` · %${yG}`:""}</span></div>
        <Gosterge yuzde={gosterY} tepeY={tp&&v.kisi?oran(Math.min(tp.v,v.kisi),v.kisi):null} alt={anlik?`${simdiN} kişiden ${simdiIs} tanesi işte`:`${virgul((v.is_dk+v.rutin)/60)} / ${virgul(v.kap/60)} kişi-saat`}/>
        {anlik&&<div style={{display:"flex",flexWrap:"wrap",gap:6,margin:"8px 0 12px"}}>{anlik.kisiler.map(k=>{const d=k.no?(k.bekliyor?"bekliyor":"işte"):"boşta";return(<span key={k.id} style={{display:"inline-flex",alignItems:"center",gap:6,padding:"6px 10px",borderRadius:999,background:P.iz,fontSize:13}}><i aria-hidden="true" style={{width:9,height:9,borderRadius:5,background:d==="işte"?P.seri:"transparent",border:`2px solid ${d==="işte"?P.seri:d==="bekliyor"?"#fbb315":P.soluk}`,boxSizing:"border-box"}}/>{k.ad} · {d}{k.no?` #${k.no} (${sureYaz(k.dk)})`:""}</span>);})}
          {anlik.kuyruk.length>0&&<span style={{padding:"6px 10px",borderRadius:999,background:"#fbb315",color:"#191919",fontSize:13,fontWeight:700}}>{anlik.kuyruk.length} iş alan bekliyor{anlik.kisiler.some(k=>!k.no)?", boşta adam var":""}</span>}</div>}
        {v.kisi>0||v.is_n>0?<GunEgrisi egri={v.egri} kisi={v.kisi} gecen={v.gecen} canli={v.canli}/>:null}
      </section>
      <div style={{...kart,fontSize:15,lineHeight:1.45,fontWeight:600}}>{gunCumle(v)}{v.gece&&(v.gece.kisi>0||v.gece.is_n>0)?<span style={{display:"block",fontSize:13,fontWeight:400,color:C.dim,marginTop:4}}>Gece: {v.gece.kisi} kişi, {v.gece.is_n} iş{v.gece.is_n?` (${sureYaz(v.gece.dk)})`:""}.</span>:null}</div>
      <div style={kart}>{bas("Zamanında müdahale")}<div style={{display:"flex",gap:8}}>
        {kutu("30 dk'da alınan",v.gelen?`%${oran(v.g30,v.gelen)}`:"–",v.gelen?`${v.g30} / ${v.gelen} iş`:"iş gelmedi",v.gelen?oran(v.g30,v.gelen)>=90:null)}
        {kutu("Aynı gün biten",v.gelen?`%${oran(v.ayni,v.gelen)}`:"–",v.gelen?`${v.ayni} / ${v.gelen} iş`:null,v.gelen?oran(v.ayni,v.gelen)>=80:null)}
        {kutu("Tipik bekleme",v.gort==null?"–":sureYaz(v.gort),v.gbek?`${v.gbek} iş hâlâ alınmadı`:v.gec?`${v.gec} işin süresi geçti`:null,v.gbek||v.gec?false:null)}</div></div>
      <div style={kart}>{bas("Bu işlere kaç kişi yeterdi?")}<YetenGrafik key={v.gun} C={C} liste={benzet.map(x=>({n:x.n,tam:x.tam,tot:x.tot,bek:x.bek})).filter(x=>x.tot>0)} yetenN={v.gereken} vardi={v.kisi}/></div>
      {v.kisiler?.length>0&&<div style={kart}>{bas("Kim ne kadar doluydu?")}<div style={{display:"grid",gap:10}}>{v.kisiler.map(k=>{const y=oran(k.is,k.dk);return(<div key={k.id}><div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:14}}><span style={{fontWeight:600}}>{k.ad}</span><span style={{color:C.dim}}>{k.n?`${k.n} iş · ${sureYaz(k.is)}`:"iş kaydı yok"} · <b style={{color:C.text}}>%{y}</b></span></div><div aria-hidden="true" style={{height:8,borderRadius:4,background:C.accentD,marginTop:4,overflow:"hidden"}}><div style={{height:"100%",width:`${Math.min(100,y)}%`,background:C.accent,borderRadius:4}}/></div></div>);})}</div></div>}
      <div style={kart}><button aria-expanded={ac==="is"} onClick={()=>setAc(a=>a==="is"?"":"is")} style={{display:"flex",alignItems:"center",justifyContent:"space-between",width:"100%",minHeight:36,border:"none",background:"none",padding:0,fontSize:16,fontWeight:800,color:C.text,fontFamily:"inherit",cursor:"pointer"}}><span>Günün işleri ({v.is_n})</span><span aria-hidden="true">{ac==="is"?"▲":"▼"}</span></button>
        {ac==="is"&&<div style={{fontSize:12,color:C.dim,marginTop:4}}>"tahmini" yazan işte Aldım ile Bitti arka arkaya basılmış. Doğrusunu biliyorsan dokunup yaz.</div>}
        {ac==="is"&&(v.isler||[]).map(j=>(<div key={j.id||j.no} style={{borderTop:`1px solid ${C.border}`,padding:"8px 0",fontSize:13,marginTop:8}}><div style={{fontWeight:600}}>#{j.no} {j.ad}{j.acil?" · acil":""}</div><div style={{color:C.dim,marginTop:2}}>{j.kim}{j.kisi>1?` + ${j.kisi-1} kişi`:""} · {j.al||"?"} → {j.bit||"sürüyor"} · {sureYaz(j.dk)} {j.kay==="tahmin"?"(tahmini)":j.kay==="soru"?"(söylenen)":""}{j.bekle!=null?` · ${sureYaz(j.bekle)} sonra alındı`:" · önceki günden"}</div>
          {j.id&&j.bit&&j.kay!=="kayit"&&(sureIs===j.id?<div role="group" aria-label={`#${j.no} süresi`} style={{display:"flex",flexWrap:"wrap",gap:6,marginTop:8}}>{SURELER.map(([d,a])=><button key={d} disabled={sureYz} onClick={()=>sureKaydet(j,d)} style={{minHeight:40,padding:"8px 12px",borderRadius:20,border:`1px solid ${C.border}`,background:C.card,color:C.text,fontSize:13,fontFamily:"inherit",cursor:"pointer",opacity:sureYz?0.5:1}}>{a}</button>)}</div>
            :<button onClick={()=>setSureIs(j.id)} style={{minHeight:40,border:"none",background:"none",color:C.accent,fontSize:13,fontWeight:700,padding:"6px 0",fontFamily:"inherit",cursor:"pointer"}}>⏱ Süreyi yaz</button>)}</div>))}</div>
    </>}
    <KayitDuzeni T={T}/>
    <div style={kart}>{bas("Dönem")}<div role="tablist" style={{display:"flex",gap:6,marginBottom:12}}>{[["hafta","2 hafta"],["ay","Ay"],["proje","Baştan beri"]].map(([k,a])=><button key={k} role="tab" aria-selected={tur===k} onClick={()=>setTur(k)} style={{flex:1,minHeight:40,borderRadius:10,border:`1px solid ${tur===k?C.accent:C.border}`,background:tur===k?C.accentD:C.card,color:tur===k?C.accent:C.dim,fontSize:13,fontWeight:700,fontFamily:"inherit",cursor:"pointer"}}>{a}</button>)}</div>
      {o.gun>0?<><div style={{fontSize:15,fontWeight:600,lineHeight:1.45,marginBottom:10}}>{o.gun} iş gününde ortalama {virgul(o.kisiOrt)} kişi vardı. Günde {virgul(o.isOrt)} iş yapıldı, doluluk %{o.yuk}.{o.yeten?` İşlere ${o.yeten} kişi yeterdi.`:""}</div>
        <DonemGrafik C={C} gunler={don?.gunler||[]} onGun={g=>{setGun(g);try{window.scrollTo({top:0});document.querySelector("[data-yuk-ust]")?.scrollIntoView();}catch(e){}}}/>
        <div style={{fontSize:14,fontWeight:700,margin:"14px 0 6px"}}>{Math.round(o.kisiGun)} kişi-gün nereye gitti?</div>
        <div role="img" aria-label={`Kayıtlı iş ${Math.round(o.isGun)}, rutin ${Math.round(o.rutinGun)}, kaydı olmayan ${Math.round(o.bosGun)} kişi-gün`} style={{display:"flex",gap:2,height:28}}>{[[o.isGun,C.accent,"#fff"],[o.rutinGun,"#f47230","#191919"],[o.bosGun,"#CBD3DC","#191919"]].filter(x=>x[0]>=0.5).map(([d,r,y],i)=><div key={i} style={{flex:`${d} 1 0`,minWidth:4,background:r,borderRadius:4,color:y,fontSize:13,fontWeight:700,display:"flex",alignItems:"center",paddingLeft:d/o.kisiGun>0.08?8:0}}>{d/o.kisiGun>0.08?Math.round(d):""}</div>)}</div>
        <div style={{display:"flex",flexWrap:"wrap",gap:"4px 14px",fontSize:12,color:C.dim,marginTop:6}}>{[["kayıtlı iş",C.accent],...(o.rutinGun>=0.5?[["rutin iş","#f47230"]]:[]),["kaydı olmayan süre","#CBD3DC"]].map(([a,r])=><span key={a}><i style={{display:"inline-block",width:10,height:10,borderRadius:3,background:r,marginRight:5}}/>{a}</span>)}</div>
        <div style={{fontSize:12,color:C.dim,marginTop:4}}>Kaydı olmayan sürenin hepsi boş değil: kontrol turu gibi karta girmeyen işler de içinde.</div>
        <div style={{display:"flex",gap:8,marginTop:12}}>{kutu("30 dk'da alınan",`%${o.g30y}`,`${o.g30} / ${o.gelen} iş`,o.g30y>=90)}{kutu("Aynı gün biten",`%${o.ayniy}`,`${o.ayni} / ${o.gelen} iş`,o.ayniy>=80)}{kutu("Süresi ölçülen",`%${o.olcu}`,"kalanı tahmin",o.olcu>=80)}</div>
        {gk.sonuc!=="az"&&<><div style={{fontSize:14,fontWeight:700,margin:"16px 0 2px"}}>Geç kalmanın sebebi yoğunluk mu?</div><div style={{fontSize:13,color:C.dim,marginBottom:8}}>{gk.sonuc==="evet"?"Evet. Yoğun günlerde 30 dakika içinde alınan iş azalıyor.":gk.cok.y>gk.az.y+10?"Hayır. Sakin günlerde daha çok geç kalınıyor.":"Hayır. Sakin günlerde de aynı oranda geç alınıyor."}</div>
          <div style={{display:"grid",gap:8}}>{[["Sakin günler","yük %25'in altı",gk.az],["Yoğun günler","yük %25 ve üstü",gk.cok]].map(([a,n,x])=>(<div key={a}><div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:13}}><span><b>{a}</b> <span style={{color:C.dim}}>({n}, {x.gun} gün)</span></span><b>%{x.y}</b></div><div aria-hidden="true" style={{height:8,borderRadius:4,background:C.accentD,marginTop:4,overflow:"hidden"}}><div style={{height:"100%",width:`${x.y}%`,background:C.accent,borderRadius:4}}/></div></div>))}</div><div style={{fontSize:12,color:C.dim,marginTop:6}}>Çubuk: gelen işlerin 30 dakika içinde alınan kısmı.</div></>}
        <div style={{fontSize:14,fontWeight:700,margin:"16px 0 4px"}}>Dönemde kaç kişi yeterdi?</div><YetenGrafik key={tur} C={C} liste={o.liste} yetenN={o.yeten} vardi={o.kisiOrt}/></>:<div style={{fontSize:13,color:C.dim}}>Bu aralıkta hesaplanmış iş günü yok.</div>}</div>
    <div style={kart}><button aria-expanded={ac==="rutin"} onClick={()=>setAc(a=>a==="rutin"?"":"rutin")} style={{display:"flex",alignItems:"center",justifyContent:"space-between",width:"100%",minHeight:36,border:"none",background:"none",padding:0,fontSize:16,fontWeight:800,color:C.text,fontFamily:"inherit",cursor:"pointer"}}><span>Rutin işler {rutin&&rutin.length?`(${rutin.length})`:"(girilmedi)"}</span><span aria-hidden="true">{ac==="rutin"?"▲":"▼"}</span></button>{ac==="rutin"&&rutin&&<div style={{marginTop:8}}><Rutin T={T} rutin={rutin} onKaydet={rutinKaydet}/></div>}</div>
    <div style={kart}><button aria-expanded={ac==="nasil"} onClick={()=>setAc(a=>a==="nasil"?"":"nasil")} style={{display:"flex",alignItems:"center",justifyContent:"space-between",width:"100%",minHeight:36,border:"none",background:"none",padding:0,fontSize:16,fontWeight:800,color:C.text,fontFamily:"inherit",cursor:"pointer"}}><span>Nasıl hesaplanıyor?</span><span aria-hidden="true">{ac==="nasil"?"▲":"▼"}</span></button>
      {ac==="nasil"&&<div style={{fontSize:13,color:C.dim,lineHeight:1.55,marginTop:6}}>
        <p style={{margin:"0 0 8px"}}><b style={{color:C.text}}>Doluluk</b> = işlerin aldığı süre × kişi ÷ gündüz vardiyasındaki mekanik ekibin süresi (kişi başı 8 saat, saatlik izin düşülür).</p>
        <p style={{margin:"0 0 8px"}}><b style={{color:C.text}}>İşin süresi</b> Aldım ile Bitti arasıdır. İkisi arka arkaya basıldıysa aynı zorluktaki işlerin ortalaması yazılır{v?.std?` (Basit ${v.std["1"]} dk, Kolay ${v.std["2"]} dk, Orta ${v.std["3"]} dk)`:""}.</p>
        <p style={{margin:"0 0 8px"}}><b style={{color:C.text}}>Kaç kişi yeterdi</b>: o günün işleri geliş saatine göre daha az kişiye sırayla dağıtılır, acil öne geçer. İşlerin %90'ı 30 dakika içinde başlıyorsa yeter sayılır. Uzmanlık ve izin payı hesaba katılmaz; bu yüzden sonuca en az 1 kişi ekleyerek düşün.</p>
        <p style={{margin:0}}><b style={{color:C.text}}>Görmediği</b>: karta girilmeyen iş. %35 çizgisi bakım ekiplerinde sık verilen ortalamadır, resmi bir ölçü değildir.</p></div>}</div>
  </div>);
}
