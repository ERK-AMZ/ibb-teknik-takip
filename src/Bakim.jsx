// v5.48 · Bakım: plan günü ve önemi, cihaz listesi, her cihazın doldurulmuş formu.
// Günü gelince iş emrini sunucu açar (bakim_is_ac, iş günü 08:10; süre aynı gün 17:00). Formu eksik bakım bitti sayılmaz (trg_bakim_log).
// Kayıt: bakim_plan_kaydet (şef / yönetici), bakim_form_yukle (ekip), bakim_form_sil (yükleyen ya da şef).
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';

const AYLAR=["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];
const DURUM={planned:["Planlı","#475467"],in_progress:["Sürüyor","#B54708"],done:["Bitti","#067647"],skipped:["Atlandı","#667085"]};
const iki=n=>String(n).padStart(2,"0");
const gunStr=d=>`${d.getFullYear()}-${iki(d.getMonth()+1)}-${iki(d.getDate())}`;
const buAy=()=>gunStr(new Date()).slice(0,7);
const ayEkle=(a,n)=>{const[y,m]=a.split("-").map(Number);return gunStr(new Date(y,m-1+n,1)).slice(0,7);};
const gunEkle=(s,n)=>{const[y,m,g]=s.split("-").map(Number);return gunStr(new Date(y,m-1,g+n));};
const ayAd=a=>`${AYLAR[Number(a.slice(5,7))-1]||"?"} ${a.slice(0,4)}`;
const gunAd=s=>{try{return new Date(s+"T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"long",weekday:"long"});}catch(e){return s;}};
const kisa=ad=>{const p=String(ad||"").trim().split(/\s+/);return p.length>1?`${p[0]} ${p[p.length-1][0]}.`:p[0]||"?";};
const kucuk=s=>String(s||"").trim().toLocaleLowerCase("tr-TR");
const hataMetni=e=>/failed to fetch|networkerror|load failed/i.test(e?.message||"")?"İnternet yok, kaydedilmedi. Bağlantı gelince tekrar dene.":(e?.message||"İşlem yapılamadı");
const aylar=p=>Array.isArray(p?.months)?p.months:[];

// "BOYLER BAKIMLARI (…)" → "Boyler bakımları" (sunucudaki bakim_ad ile aynı)
export function bakimAd(s){const x=kucuk(String(s||"").split("(")[0]);return(x.charAt(0).toLocaleUpperCase("tr-TR")+x.slice(1)).replace("Vrv","VRV").replace("Chıller","Chiller");}
// Planın o aydaki günü: tatile denk gelirse sonraki iş günü, ay taşarsa önceki (sunucudaki bakim_gunu ile aynı)
export function bakimGunu(gun,donem,isGunu){if(!gun)return null;const d=`${donem}-${iki(gun)}`;if(isGunu(d))return d;
  for(const yon of[1,-1]){let x=d;for(let i=0;i<20;i++){x=gunEkle(x,yon);if(isGunu(x))break;}if(x.slice(0,7)===donem)return x;}
  return d;}
// Metin kutusu ↔ cihaz listesi. Satır: "Boyler 1, -5. kat"
export const listeMetni=c=>(c||[]).map(x=>x.yer?`${x.ad}, ${x.yer}`:x.ad).join("\n");
export function listeCoz(metin,eski=[]){
  const s=String(metin||"").split("\n").map(x=>{const i=x.indexOf(",");return{ad:(i<0?x:x.slice(0,i)).trim(),yer:i<0?"":x.slice(i+1).trim()};}).filter(x=>x.ad.length>=2);
  const kalan=eski.slice(),sonuc=s.map(x=>{const i=kalan.findIndex(e=>kucuk(e.ad)===kucuk(x.ad));return i<0?{...x}:{...x,id:kalan.splice(i,1)[0].id};});
  if(sonuc.length===eski.length)sonuc.forEach((x,i)=>{if(!x.id&&kalan.some(k=>k.id===eski[i].id))x.id=eski[i].id;}); // aynı sırada adı değişen cihaz aynı cihazdır
  return sonuc;
}

// ═══ Cihaz formları ═══
export function CihazFormlari({T,plan,donem,ben,yonetir,kisiler,onKapat,onDegisti,onPlan}){
  const{C,S,supabase,bildir,uploadFoto,bina}=T;
  const[v,setV]=useState(null),[coklu,setCoklu]=useState(false),[sec,setSec]=useState([]),[is,setIs]=useState(""),[hata,setHata]=useState(""),dosya=useRef(null),hedef=useRef([]);
  const al=useCallback(async()=>{try{
    const[a,b]=await Promise.all([supabase.from("bakim_cihaz").select("*").eq("plan_id",plan.id).eq("building_id",bina).eq("aktif",true).order("sira").limit(400),
      supabase.from("bakim_form").select("*").eq("plan_id",plan.id).eq("building_id",bina).eq("donem",donem).is("silindi_at",null).order("created_at").limit(900)]);
    if(a.error)throw a.error;if(b.error)throw b.error;setV({cihaz:a.data||[],form:b.data||[]});
  }catch(e){setHata("Liste açılamadı: "+hataMetni(e));}},[supabase,plan.id,donem,bina]);
  useEffect(()=>{al();},[al]);
  const cihaz=v?.cihaz||[],formlar=id=>(v?.form||[]).filter(f=>f.cihaz_id===id),eksik=cihaz.filter(c=>!formlar(c.id).length),var_=cihaz.length-eksik.length;
  const ac=ids=>{if(is||!ids.length)return;hedef.current=ids;setHata("");dosya.current?.click();};
  async function yukle(fl){
    const d=[...(fl||[])].slice(0,10),ids=hedef.current;if(!d.length||!ids.length)return;
    let r=null;
    try{for(let i=0;i<d.length;i++){
      setIs(d.length>1?`Yükleniyor ${i+1} / ${d.length}`:"Yükleniyor…");
      if(d[i].size>25*1048576)throw new Error("Dosya 25 MB'tan büyük, daha küçüğünü seç");
      const url=await uploadFoto(d[i],`bakim-${plan.id}-${donem}`,2200);
      const{data,error}=await supabase.rpc("bakim_form_yukle",{p_cihazlar:ids,p_donem:donem,p_dosya:url,p_not:null});
      if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Kaydedilemedi");r=data;}
      bildir(r.bitti?"✅ Formlar tamam, bakım bitti":r.kalan===0?"✓ Bütün cihazların formu yüklendi":`✓ Form yüklendi, ${r.kalan} cihaz kaldı`);setSec([]);
    }catch(e){setHata(hataMetni(e));}
    setIs("");await al();if(r&&onDegisti)onDegisti();
  }
  async function sil(f){
    if(is||!window.confirm("Bu form kaldırılsın mı?"))return;setIs("Kaldırılıyor…");setHata("");
    try{const{data,error}=await supabase.rpc("bakim_form_sil",{p_id:f.id});if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Kaldırılamadı");bildir("Form kaldırıldı");await al();if(onDegisti)onDegisti();}
    catch(e){setHata(hataMetni(e));}
    setIs("");
  }
  const yukleyen=f=>{const k=(kisiler||[]).find(x=>x.id===f.yukleyen);return k?kisa(k.full_name):"";};
  return(<div data-geri="1" style={S.mod} onClick={()=>{if(!is)onKapat();}}><div role="dialog" aria-label="Cihaz formları" style={{...S.modC,maxHeight:"92vh"}} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
    <div style={{fontSize:18,fontWeight:800}}>{bakimAd(plan.system_name)}</div>
    <div style={{fontSize:13,color:C.dim,marginTop:2,marginBottom:12}}>{ayAd(donem)}{cihaz.length?` · ${var_} / ${cihaz.length} cihazın formu var`:""}</div>
    {cihaz.length>0&&<div aria-hidden="true" style={{height:8,borderRadius:4,background:C.border,overflow:"hidden",marginBottom:12}}><div style={{height:"100%",width:`${Math.round(var_/cihaz.length*100)}%`,background:eksik.length?C.orange:C.green}}/></div>}
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600}}>{hata}</div>}
    {!v&&!hata&&<div style={S.emp}>Yükleniyor…</div>}
    {v&&!cihaz.length&&<div style={{background:C.orangeD,borderRadius:14,padding:14,fontSize:14,color:C.orange,fontWeight:600}}>Cihaz listesi girilmemiş. {yonetir?"Önce cihazları yaz, sonra her birinin formunu yükle.":"Şef cihazları yazınca form yüklenebilir."}
      {yonetir&&onPlan&&<button style={{...S.btn(C.orange),opacity:1}} onClick={onPlan}>Cihaz listesini gir</button>}</div>}
    {cihaz.length>0&&<>
      <div style={{fontSize:13,color:C.dim,marginBottom:8}}>Doldurulan kâğıdın fotoğrafını ya da PDF'ini yükle. İki sayfaysa ikisini birden seç.</div>
      {cihaz.length>1&&<label style={{display:"flex",alignItems:"center",gap:10,minHeight:44,fontSize:14,cursor:"pointer",marginBottom:4}}><input type="checkbox" checked={coklu} style={{width:20,height:20}} onChange={e=>{setCoklu(e.target.checked);setSec(e.target.checked?eksik.map(c=>c.id):[]);}}/><span>Bir kâğıtta birden çok cihaz var</span></label>}
      {cihaz.map(c=>{const fl=formlar(c.id),on=sec.includes(c.id);return(<div key={c.id} style={{borderTop:`1px solid ${C.border}`,padding:"10px 0"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          {coklu&&<input type="checkbox" aria-label={`${c.ad} seç`} checked={on} style={{width:22,height:22,flexShrink:0}} onChange={()=>setSec(s=>on?s.filter(x=>x!==c.id):[...s,c.id])}/>}
          <div style={{flex:1,minWidth:0}}><div style={{fontSize:15,fontWeight:700,overflowWrap:"anywhere"}}>{c.ad}</div>
            <div style={{fontSize:12,color:fl.length?C.green:C.orange,fontWeight:600}}>{c.yer?<span style={{color:C.dim,fontWeight:400}}>{c.yer} · </span>:null}{fl.length?`✓ ${fl.length} form${yukleyen(fl[fl.length-1])?` · ${yukleyen(fl[fl.length-1])}`:""}`:"form yok"}</div></div>
          {!coklu&&<button aria-label={`${c.ad} formunu yükle`} disabled={!!is} style={{...S.btnS(fl.length?C.bg:C.accent,fl.length?C.text:"#fff"),minHeight:44,flexShrink:0,opacity:is?0.6:1}} onClick={()=>ac([c.id])}>{fl.length?"＋ Sayfa":"📷 Yükle"}</button>}
        </div>
        {fl.length>0&&<div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:8}}>{fl.map((f,i)=>(<span key={f.id} style={{display:"inline-flex",alignItems:"stretch",borderRadius:10,background:C.bg,overflow:"hidden"}}>
          <a href={f.dosya} target="_blank" rel="noreferrer" style={{display:"flex",alignItems:"center",minHeight:40,padding:"0 12px",fontSize:13,fontWeight:600,color:C.accent,textDecoration:"none"}}>{/\.pdf$/i.test(f.dosya)?"PDF":"Sayfa"} {i+1}</a>
          {(yonetir||f.yukleyen===ben)&&<button aria-label={`${c.ad} form ${i+1} kaldır`} disabled={!!is} onClick={()=>sil(f)} style={{width:40,border:"none",background:"transparent",color:C.dim,fontSize:15,fontWeight:700,cursor:"pointer"}}>✕</button>}</span>))}</div>}
      </div>);})}
      {coklu&&<button style={{...S.btn(C.accent),opacity:!sec.length||is?0.6:1}} disabled={!sec.length||!!is} onClick={()=>ac(sec)}>{sec.length?`📷 ${sec.length} cihaza aynı formu yükle`:"Cihaz seç"}</button>}
    </>}
    <input ref={dosya} type="file" accept="image/*,application/pdf" multiple style={{display:"none"}} aria-hidden="true" tabIndex={-1} onChange={e=>{const f=[...e.target.files];e.target.value="";yukle(f);}}/>
    {is&&<div aria-live="polite" style={{fontSize:14,fontWeight:700,color:C.accent,textAlign:"center",marginTop:10}}>{is}</div>}
    <button style={{...S.btn(C.bg,C.text),opacity:1}} disabled={!!is} onClick={onKapat}>Kapat</button>
  </div></div>);
}

// ═══ Plan düzenleme ═══
export function PlanDuzenle({T,plan,isGunu,onKapat,onKaydedildi}){
  const{C,S,supabase,bildir,bina}=T,cp=buAy();
  const ilk=useMemo(()=>({gun:plan.gun||"",onemli:!!plan.onemli,aylar:aylar(plan).slice().sort(),her_yil:plan.her_yil!==false,notes:plan.notes||"",active:plan.active!==false}),[]); // açılıştaki hal
  const[f,setF]=useState(ilk),[eski,setEski]=useState(null),[liste,setListe]=useState(""),[sira,setSira]=useState({ad:"",n:""}),[kayit,setKayit]=useState(false),[hata,setHata]=useState("");
  const al=(k,d)=>setF(o=>({...o,[k]:d}));
  useEffect(()=>{let dur=false;(async()=>{try{const{data,error}=await supabase.from("bakim_cihaz").select("*").eq("plan_id",plan.id).eq("building_id",bina).eq("aktif",true).order("sira").limit(400);
    if(error)throw error;if(!dur){setEski(data||[]);setListe(listeMetni(data));}}catch(e){if(!dur)setHata("Cihaz listesi açılamadı: "+hataMetni(e));}})();return()=>{dur=true;};},[supabase,plan.id,bina]);
  const cihazlar=listeCoz(liste,eski||[]),listeDegisti=eski&&liste.trim()!==listeMetni(eski).trim();
  const fark=()=>{const p={};if(String(f.gun)!==String(ilk.gun))p.gun=f.gun?Number(f.gun):"";if(f.onemli!==ilk.onemli)p.onemli=f.onemli;if(f.aylar.join()!==ilk.aylar.join())p.months=f.aylar;
    if(f.her_yil!==ilk.her_yil)p.her_yil=f.her_yil;if(f.notes.trim()!==ilk.notes.trim())p.notes=f.notes.trim();if(f.active!==ilk.active)p.active=f.active;if(listeDegisti)p.cihazlar=cihazlar;return p;};
  const kapat=()=>{if(kayit)return;if(Object.keys(fark()).length&&!window.confirm("Kaydetmeden çıkılsın mı?"))return;onKapat();};
  const ayDokun=a=>al("aylar",f.aylar.includes(a)?f.aylar.filter(x=>x!==a):[...f.aylar,a].sort());
  const sonraki=f.gun&&f.active?f.aylar.filter(a=>a>=cp).map(a=>bakimGunu(Number(f.gun),a,isGunu)).filter(g=>g&&g>=gunStr(new Date())).sort()[0]:null;
  function siraEkle(){const n=Math.min(200,Math.max(1,Number(sira.n)||0)),ad=sira.ad.trim();if(ad.length<2||!Number(sira.n))return;
    const mev=new Set(cihazlar.map(c=>kucuk(c.ad))),yeni=[];for(let i=1;i<=n;i++){const a=`${ad} ${i}`;if(!mev.has(kucuk(a)))yeni.push(a);}
    setListe(l=>[l.trim(),...yeni].filter(Boolean).join("\n"));setSira({ad:"",n:""});}
  async function kaydet(){
    const p=fark();if(!Object.keys(p).length){onKapat();return;}if(!f.aylar.length){setHata("En az bir bakım ayı seç.");return;}
    if(p.cihazlar&&eski.length&&cihazlar.length<eski.length&&!window.confirm(`Listede ${eski.length} cihaz vardı, ${cihazlar.length} kaldı. Çıkan cihazlar için form istenmez. Devam edilsin mi?`))return;
    setKayit(true);setHata("");
    try{const{data,error}=await supabase.rpc("bakim_plan_kaydet",{p_plan:plan.id,p_bina:bina,p});if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Kaydedilemedi");bildir("✓ Bakım planı kaydedildi");onKaydedildi();}
    catch(e){setHata(hataMetni(e));setKayit(false);}
  }
  const L=t=><div style={{...S.lbl,marginTop:4}}>{t}</div>,kutu=(k,b,a)=>(<label style={{display:"flex",alignItems:"flex-start",gap:10,padding:"10px 12px",borderRadius:12,background:f[k]&&k==="onemli"?"#FFF8E1":C.bg,marginBottom:12,cursor:"pointer",fontSize:14,fontWeight:600}}><input type="checkbox" checked={f[k]} onChange={e=>al(k,e.target.checked)} style={{width:20,height:20,marginTop:1}}/><span>{b}{a&&<span style={{display:"block",fontSize:12,fontWeight:400,color:C.dim}}>{a}</span>}</span></label>);
  const secenek=[];for(let i=0;i<18;i++)secenek.push(ayEkle(cp,i));f.aylar.filter(a=>a>secenek[17]).forEach(a=>secenek.push(a));
  return(<div data-geri="1" style={S.mod} onClick={kapat}><div role="dialog" aria-label="Bakım planı" style={{...S.modC,maxHeight:"92vh"}} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
    <div style={{fontSize:18,fontWeight:800}}>{bakimAd(plan.system_name)}</div>
    <div style={{fontSize:13,color:C.dim,marginTop:2,marginBottom:14}}>{plan.provider==="own"?"Kendi ekibimiz yapar":"Dış firma yapar, ekip refakat eder"}</div>
    {L("Ayın kaçında yapılsın?")}<select aria-label="Ayın kaçında yapılsın?" style={{...S.inp,marginBottom:4}} value={f.gun} onChange={e=>al("gun",e.target.value)}><option value="">Gün seçilmedi (iş emri açılmaz)</option>{Array.from({length:28},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select>
    <div style={{fontSize:12,color:C.dim,marginBottom:14}}>{sonraki?<><b style={{color:C.text}}>Sıradaki: {gunAd(sonraki)}.</b> Sabah iş emri kendiliğinden açılır, 17:00'ye kadar bitmesi istenir.</>:"Gün seçince o sabah iş emri kendiliğinden açılır."} Tatile denk gelirse sonraki iş günü yapılır.</div>
    {kutu("onemli","⭐ Önemli bakım","Bir gün önce de hatırlatılır. O gün bitmezse yöneticiye haber gider.")}
    {L("Hangi aylarda?")}<div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginBottom:8}}>{secenek.map(a=>{const on=f.aylar.includes(a);return<button key={a} aria-pressed={on} onClick={()=>ayDokun(a)} style={{minHeight:40,borderRadius:10,border:`1.5px solid ${on?C.accent:C.border}`,background:on?C.accentD:C.card,color:on?C.accent:C.text,fontSize:12,fontWeight:on?700:500,fontFamily:"inherit",cursor:"pointer",WebkitAppearance:"none"}}>{ayAd(a)}</button>;})}</div>
    {kutu("her_yil","Her yıl aynı aylarda tekrarla")}
    {L(`Cihazlar (${cihazlar.length})`)}
    <textarea aria-label="Cihaz listesi" style={{...S.ta,minHeight:120,marginBottom:4}} value={liste} disabled={!eski} placeholder={"Boyler 1, -5. kat\nBoyler 2, -5. kat"} onChange={e=>setListe(e.target.value)}/>
    <div style={{fontSize:12,color:C.dim,marginBottom:8}}>Her satıra bir cihaz. Yerini virgülden sonra yaz. Bakım, buradaki her cihazın formu yüklenince biter.</div>
    <div style={{display:"flex",gap:8,marginBottom:12}}><input aria-label="Cihaz adı" style={{...S.inp,marginBottom:0,flex:2,minWidth:0}} placeholder="Rooftop" value={sira.ad} maxLength={60} onChange={e=>setSira(s=>({...s,ad:e.target.value}))}/><input aria-label="Kaç tane" inputMode="numeric" style={{...S.inp,marginBottom:0,flex:1,minWidth:0}} placeholder="13" value={sira.n} onChange={e=>setSira(s=>({...s,n:e.target.value.replace(/\D/g,"").slice(0,3)}))}/><button style={{...S.btnS(C.bg,C.accent),minHeight:48,flexShrink:0}} disabled={!eski} onClick={siraEkle}>Sırayla ekle</button></div>
    {L("Not")}<textarea aria-label="Not" style={{...S.ta,minHeight:56}} value={f.notes} maxLength={500} placeholder="Firma, telefon, sözleşme, özel talimat" onChange={e=>al("notes",e.target.value)}/>
    {kutu("active","Plan açık","Kapatırsan bu bakım için iş açılmaz, hatırlatma gitmez.")}
    {hata&&<div role="alert" style={{...S.errBox,color:C.red,fontSize:14,fontWeight:600}}>{hata}</div>}
    <button style={{...S.btn(C.accent),opacity:kayit?0.6:1}} disabled={kayit} onClick={kaydet}>{kayit?"Kaydediliyor…":"Kaydet"}</button>
    <button style={{...S.btn(C.bg,C.text),opacity:1}} disabled={kayit} onClick={kapat}>Vazgeç</button>
  </div></div>);
}

// ═══ Bakım sekmesi ═══
export default function Bakim({T,planlar,loglar,isler,kisiler,yonetir,isGunu,gorunum,setGorunum,mesgul,tik,onForm,onPlan,onTamam,onAtla}){
  const{C,S,supabase,bina}=T,cp=buAy();
  const[v,setV]=useState({cihaz:[],form:[]});
  const al=useCallback(async()=>{if(!bina)return;try{
    const[a,b]=await Promise.all([supabase.from("bakim_cihaz").select("id,plan_id").eq("building_id",bina).eq("aktif",true).limit(1000),supabase.from("bakim_form").select("cihaz_id,plan_id,donem").eq("building_id",bina).gte("donem",ayEkle(buAy(),-11)).is("silindi_at",null).limit(1000)]);
    setV({cihaz:a.data||[],form:b.data||[]});}catch(e){}},[supabase,bina]);
  useEffect(()=>{al();},[al,tik]);
  const logOf=useCallback((p,a)=>loglar.find(l=>l.plan_id===p.id&&l.building_id===bina&&l.period===a)||null,[loglar,bina]);
  const satirlar=useMemo(()=>{const o=[];planlar.forEach(p=>aylar(p).forEach(a=>{const lg=logOf(p,a),st=lg?.status||"planned";o.push({plan:p,donem:a,lg,st,gun:lg?.gun||bakimGunu(p.gun,a,isGunu)||null,kapali:st==="done"||st==="skipped"});}));
    return o.sort((x,y)=>(x.gun||x.donem+"-99").localeCompare(y.gun||y.donem+"-99"));},[planlar,logOf,isGunu]);
  const bugun=gunStr(new Date()),gec=x=>!x.kapali&&(x.donem<cp||(x.gun&&x.gun<bugun&&x.donem===cp));
  const grup={month:satirlar.filter(x=>x.donem===cp),next:satirlar.filter(x=>x.donem>cp&&x.donem<=ayEkle(cp,12)&&!x.kapali),overdue:satirlar.filter(gec)};
  const kart=x=>{const p=x.plan,m=DURUM[x.st]||DURUM.planned,g=gec(x),n=v.cihaz.filter(c=>c.plan_id===p.id),dolu=n.filter(c=>v.form.some(f=>f.cihaz_id===c.id&&f.donem===x.donem)).length;
    const j=(isler||[]).find(q=>q.bakim_plan===p.id&&q.bakim_donem===x.donem&&q.status==="open"&&!q.deleted_at),yt=yonetir(p),yapan=(kisiler||[]).find(k=>k.id===x.lg?.done_by),formAc=x.donem<=cp||dolu>0||x.st==="in_progress";
    return(<div key={p.id+"-"+x.donem} style={{...S.crd,cursor:"default",borderLeft:`4px solid ${g?C.red:p.onemli&&!x.kapali?"#F2B705":m[1]}`}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
        <div style={{flex:1,minWidth:0}}><div style={{fontSize:15,fontWeight:700,lineHeight:1.3}}>{p.onemli?"⭐ ":""}{bakimAd(p.system_name)}</div>
          <div style={{fontSize:13,color:g?C.red:C.text,fontWeight:600,marginTop:3}}>{x.gun?gunAd(x.gun):`${ayAd(x.donem)} · günü seçilmedi`}</div></div>
        <div style={S.tag((g?C.red:m[1])+"22",g?C.red:m[1])}>{g?"Gecikti":m[0]}</div></div>
      <div style={{fontSize:12,color:C.dim,marginTop:6}}>{p.provider==="own"?"Kendi ekip":"Dış firma"}{n.length?` · ${n.length} cihaz`:""}{j?` · iş #${j.is_no} açık`:""}{p.notes?` · ${p.notes}`:""}</div>
      {!n.length&&!x.kapali&&<div style={{fontSize:12,color:C.orange,fontWeight:600,marginTop:4}}>Cihaz listesi girilmemiş</div>}
      {n.length>0&&formAc&&x.st!=="skipped"&&<div style={{marginTop:8}}><div style={{height:6,borderRadius:3,background:C.border,overflow:"hidden"}}><div style={{height:"100%",width:`${Math.round(dolu/n.length*100)}%`,background:dolu===n.length?C.green:C.orange}}/></div><div style={{fontSize:12,color:C.dim,marginTop:4}}>{dolu} / {n.length} cihazın formu yüklendi</div></div>}
      {x.st==="done"&&<div style={{fontSize:12,color:C.green,marginTop:8}}>✓ {x.lg.done_date?gunAd(x.lg.done_date):"Bitti"}{yapan?` · ${yapan.full_name}`:""}{x.lg.company?` · ${x.lg.company}`:""}{x.lg.notes?` · ${x.lg.notes}`:""}</div>}
      {x.st==="skipped"&&<div style={{fontSize:12,color:C.dim,marginTop:8}}>Atlandı: {x.lg.notes||"neden yazılmadı"}</div>}
      <div style={{display:"flex",gap:8,marginTop:10,flexWrap:"wrap"}}>
        {n.length>0&&formAc&&x.st!=="skipped"&&<button style={{...S.btnS(dolu<n.length?C.accent:C.bg,dolu<n.length?"#fff":C.text),flex:"1 1 130px",minHeight:44}} onClick={()=>onForm(p,x.donem)}>📋 Cihaz formları</button>}
        {yt&&<button style={{...S.btnS(n.length?C.bg:C.orangeD,n.length?C.text:C.orange),flex:"1 1 90px",minHeight:44}} onClick={()=>onPlan(p)}>{n.length?"⚙️ Plan":"⚙️ Cihazları gir"}</button>}
        {yt&&!x.kapali&&x.donem<=cp&&n.length>0&&dolu===n.length&&!j&&<button style={{...S.btnS(C.greenD,C.green),flex:"1 1 110px",minHeight:44}} disabled={mesgul} onClick={()=>onTamam(p,x.donem)}>✓ Bitti yaz</button>}
        {yt&&!x.kapali&&x.donem<=cp&&<button style={{...S.btnS(C.bg,C.dim),flex:"0 1 70px",minHeight:44}} disabled={mesgul} onClick={()=>onAtla(p,x.donem)}>Atla</button>}
        {yt&&x.st==="done"&&<button style={{...S.btnS(C.bg,C.dim),flex:"0 1 90px",minHeight:44}} onClick={()=>onTamam(p,x.donem)}>✏️ Düzelt</button>}
      </div></div>);};
  const takvim=useMemo(()=>{const h=[...new Set(planlar.flatMap(aylar))].sort();if(!h.length)return[];const o=[];const bas=ayEkle(cp,-3);let a=h[0]>cp?cp:h[0]<bas?bas:h[0];const son=h[h.length-1];while(o.length<36){o.push(a);if(o.length>=12&&a>=son)break;a=ayEkle(a,1);}return o;},[planlar,cp]);
  const L=grup[gorunum]||[],bos={month:"Bu ay bakım yok.",next:"Önümüzdeki 12 ayda planlı bakım yok.",overdue:"Gecikmiş bakım yok ✓"};
  let sonAy="";
  return(<div>
    <div role="tablist" style={{display:"flex",gap:6,marginBottom:12}}>{[["month","Bu ay",grup.month.filter(x=>!x.kapali).length],["next","Sıradaki",0],["overdue","Geciken",grup.overdue.length],["calendar","Takvim",0]].map(([k,l,n])=>(
      <button key={k} role="tab" aria-selected={gorunum===k} onClick={()=>setGorunum(k)} style={{flex:1,minHeight:44,padding:"6px 4px",borderRadius:10,border:`1px solid ${gorunum===k?C.accent:C.border}`,background:gorunum===k?C.accentD:"transparent",color:gorunum===k?C.accent:C.dim,fontWeight:700,fontSize:13,fontFamily:"inherit",cursor:"pointer"}}>{l}{n>0?` (${n})`:""}</button>))}</div>
    {planlar.length===0?<div style={S.emp}>Bakım planı yok.</div>:gorunum==="calendar"?(<div>
      <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch",paddingBottom:8}}><div style={{minWidth:150+takvim.length*42}}>
        <div style={{display:"flex",alignItems:"flex-end",paddingBottom:4,borderBottom:`1px solid ${C.border}`}}><div style={{width:150,minWidth:150}}/>{takvim.map(a=><div key={a} style={{width:42,minWidth:42,textAlign:"center",fontSize:11,fontWeight:700,color:a===cp?C.accent:C.dim,lineHeight:1.2}}>{ayAd(a).slice(0,3)}<br/>{a.slice(2,4)}</div>)}</div>
        {planlar.map(p=>(<div key={p.id} style={{display:"flex",alignItems:"center",borderBottom:`1px solid ${C.border}`,minHeight:40}}><div style={{width:150,minWidth:150,fontSize:12,paddingRight:6,lineHeight:1.25}}>{p.onemli?"⭐ ":""}{bakimAd(p.system_name)}</div>
          {takvim.map(a=>{const x=satirlar.find(q=>q.plan.id===p.id&&q.donem===a);if(!x)return<div key={a} style={{width:42,minWidth:42}}/>;const g=gec(x),r=g?C.red:(DURUM[x.st]||DURUM.planned)[1];
            return(<div key={a} style={{width:42,minWidth:42,display:"flex",justifyContent:"center"}}><button aria-label={`${bakimAd(p.system_name)} ${ayAd(a)} ${g?"gecikti":DURUM[x.st]?.[0]||""}`} onClick={()=>setGorunum(g?"overdue":a>cp?"next":"month")} style={{width:32,height:28,border:"none",borderRadius:7,background:r,opacity:x.st==="planned"&&!g?0.55:1,color:"#fff",fontSize:12,fontWeight:700,cursor:"pointer",padding:0}}>{x.st==="done"?"✓":x.st==="skipped"?"–":x.gun?Number(x.gun.slice(8)):""}</button></div>);})}</div>))}
      </div></div>
      <div style={{fontSize:12,color:C.dim,marginTop:8}}>Kutudaki sayı bakım günü. ✓ bitti, – atlandı, kırmızı gecikti.</div></div>)
    :L.length===0?<div style={S.emp}>{bos[gorunum]}{gorunum==="month"&&grup.next.length>0?<><br/>Sıradaki: {bakimAd(grup.next[0].plan.system_name)}, {grup.next[0].gun?gunAd(grup.next[0].gun):ayAd(grup.next[0].donem)}</>:null}</div>
    :L.map(x=>{const b=gorunum==="next"&&x.donem!==sonAy?ayAd(x.donem):null;sonAy=x.donem;return b?<div key={"a"+x.donem+x.plan.id}><div style={{fontSize:13,fontWeight:800,color:C.dim,margin:"6px 2px 8px"}}>{b}</div>{kart(x)}</div>:kart(x);})}
  </div>);
}
