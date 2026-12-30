import { useState, useEffect, useRef, useCallback, useMemo, Component } from 'react';
import { supabase, signIn, signOut, getProfiles, createOvertime, updateOvertime, createLeave, updateLeave, subscribeToChanges } from './lib/supabase';
import Aylik, { IsDuzelt, isSatiri } from './Aylik.jsx';
import Bakim, { CihazFormlari, PlanDuzenle, bakimGunu } from './Bakim.jsx';
import Yuk, { YukKarti } from './Yuk.jsx';
import Arsiv from './Arsiv.jsx';
import Kontrol, { KontrolKarti } from './Kontrol.jsx';
import { NobetDegistir, NobetGecmis, NobetKutusu } from './Nobet.jsx';
import { bosluklar, boslukYazi } from './nobet.js';

// Safe array extractor - handles {data:[...]} objects AND raw arrays
const toArr=(v)=>{if(Array.isArray(v))return v;if(v&&typeof v==='object'&&Array.isArray(v.data))return v.data;return[];};
// === Önbellek (stale-while-revalidate): açılışta anında veri, arkada tazeleme ===
const CACHE_KEY='ibb_cache_v1';
const APP_VERSION='5.52';
// v5.46: kapanış açıklaması anlamlı mı — sunucudaki tg_not_gecerli ile aynı kural ("yapıldı", "tamam" gibi boş sözler sayılmaz)
// v5.48: kayıtlı süre güvenilir mi? Al-bitir art arda, çok uzun ya da toplu kapanışta süre sorulur (sunucudaki is_suresi ile aynı fikir)
const sureSorulur=(j,isler,ben)=>{if(!j.claimed_at)return true;const g=(Date.now()-new Date(j.claimed_at).getTime())/60000-(Number(j.bekle_dk)||0);if(g<5||g>240)return true;return isler.some(x=>x.id!==j.id&&x.status==="done"&&(x.claimed_by||x.completed_by)===(j.claimed_by||ben)&&x.completed_at&&Date.now()-new Date(x.completed_at).getTime()<150000);};
const SURE_CIP=[[5,"5 dk"],[10,"10 dk"],[20,"20 dk"],[30,"30 dk"],[60,"1 saat"],[120,"2 saat"],[180,"3 saat"],[240,"4 saat"],[480,"Tüm gün"]];
const kapNotGecerli=s=>{const t=String(s||"").trim();if([...t].length<6)return false;
  return !/^(iş |işlem |arıza |sorun |problem )?(yapıldı|yapılmıştır|bitti|bitmiştir|bitirildi|tamam|tamamdır|tamamlandı|tamamlanmıştır|halledildi|halloldu|hallettim|hallettik|oldu|olmuştur|ok|okey|çözüldü|giderildi|giderilmiştir|kapatıldı|kapandı|telegram'dan kapatıldı)[ .!]*$/.test(t.toLocaleLowerCase("tr-TR"));};
// v5.43: iPhone Safari / Android Chrome adres çubuğu: 100vh ekranı taşırır → destekleniyorsa dvh
const VH=(()=>{try{return typeof CSS!=="undefined"&&CSS.supports&&CSS.supports("height","100dvh")?"dvh":"vh";}catch(e){return "vh";}})();
const VAPID_PUB='BN2YP7MOPhouxNjYjzbuOJznU5xocT3gQW3JeHUnHn3hvRCDdlIvRUDifICb_S0rc_-DqUtWRim0ehxn7UdaV3M';
const verCmp=(a,b)=>{const pa=String(a).split(".").map(n=>Number(n)||0),pb=String(b).split(".").map(n=>Number(n)||0);
  for(let i=0;i<Math.max(pa.length,pb.length);i++){const x=pa[i]||0,y=pb[i]||0;if(x!==y)return x>y?1:-1;}return 0;};
const b64ToU8=(b)=>{const p='='.repeat((4-b.length%4)%4);const r=(b+p).replace(/-/g,'+').replace(/_/g,'/');const d=atob(r);return Uint8Array.from([...d].map(c=>c.charCodeAt(0)));};
const cacheGet=()=>{try{const r=localStorage.getItem(CACHE_KEY);if(!r)return null;const o=JSON.parse(r);return(o&&o.profiles)?o:null;}catch(e){return null;}};
const cacheSave=(patch)=>{try{const cur=cacheGet()||{};const nx={...cur,...patch,ts:Date.now()};if(Array.isArray(nx.faults))nx.faults=nx.faults.map(f=>({...f,photos:[]}));localStorage.setItem(CACHE_KEY,JSON.stringify(nx));}catch(e){try{localStorage.removeItem(CACHE_KEY);}catch(_e){}}};
const cacheClear=()=>{try{localStorage.removeItem(CACHE_KEY);}catch(e){}};

class ErrorBoundary extends Component {
  constructor(props){super(props);this.state={hasError:false,error:null,info:null};}
  static getDerivedStateFromError(error){return{hasError:true,error};}
  componentDidCatch(error,info){this.setState({info});console.error("CRASH:",error,info?.componentStack);}
  render(){
    if(this.state.hasError){
      const errMsg=String(this.state.error?.message||this.state.error||"?");
      const stack=this.state.info?.componentStack||"";
      const diag=typeof window!=='undefined'?window.__DIAG||"yok":"yok";
      return(<div style={{minHeight:"100"+VH,background:"#F4F6F8",color:"#0B1220",padding:20,fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"}}>
        <div style={{textAlign:"center",marginTop:60}}>
          <div style={{fontSize:48,marginBottom:16}}>⚠️</div>
          <div style={{fontSize:18,fontWeight:700,marginBottom:8}}>Uygulama hatası · v{APP_VERSION}</div>
          <div style={{fontSize:12,color:"#475467",marginBottom:16,maxWidth:340,margin:"0 auto 16px",wordBreak:"break-word"}}>{errMsg}</div>
          <button style={{padding:"12px 24px",background:"#0B6E99",color:"white",border:"none",borderRadius:10,fontSize:14,fontWeight:600,cursor:"pointer",marginBottom:8,display:"block",margin:"0 auto 8px"}} onClick={()=>{
            if('caches' in window)caches.keys().then(n=>n.forEach(k=>caches.delete(k)));
            if('serviceWorker' in navigator)navigator.serviceWorker.getRegistrations().then(r=>r.forEach(x=>x.unregister()));
            localStorage.clear();sessionStorage.clear();
            window.location.href=window.location.origin+"?v="+Date.now();
          }}>🔄 Temizle ve Yeniden Yükle</button>
          <button style={{padding:"10px 20px",background:"#C0262D",color:"white",border:"none",borderRadius:10,fontSize:13,cursor:"pointer",display:"block",margin:"0 auto 16px"}} onClick={()=>{
            supabase.auth.signOut().finally(()=>{localStorage.clear();sessionStorage.clear();if('caches' in window)caches.keys().then(n=>n.forEach(k=>caches.delete(k)));window.location.href=window.location.origin+"?v="+Date.now();});
          }}>🚪 Çıkış Yap + Temizle</button>
        </div>
        <details style={{maxWidth:360,margin:"0 auto",textAlign:"left",fontSize:10,color:"#667085"}}>
          <summary style={{cursor:"pointer",fontWeight:700,marginBottom:8}}>🔍 Teşhis (screenshot at)</summary>
          <pre style={{whiteSpace:"pre-wrap",background:"#FFFFFF",border:"1px solid #E4E7EC",padding:10,borderRadius:8,maxHeight:400,overflow:"auto",fontSize:9,lineHeight:1.4,userSelect:"text"}}>{errMsg+"\n\n--- STATE ---\n"+diag+"\n\n--- STACK ---\n"+stack}</pre>
        </details>
      </div>);
    }
    return this.props.children;
  }
}

const OT_MULT=1.5,WORK_END=17;
function calcOT(st,et,type){if(!st||!et)return 0;const[sh,sm]=st.split(":").map(Number),[eh,em]=et.split(":").map(Number);let s=sh*60+sm,e=eh*60+em;if(e<=s)e+=1440;if(type==="daytime"){return Math.round(((e-s)/60)*10)/10;}const eff=Math.max(s,WORK_END*60);return eff>=e?0:Math.round(((e-eff)/60)*10)/10;}
function calcLH(h){return Math.round(h*OT_MULT*10)/10;}
function fD(d){if(!d)return"";try{return new Date(d+'T00:00:00').toLocaleDateString("tr-TR",{day:"numeric",month:"long",year:"numeric"});}catch{return d;}}
function fDS(d){if(!d)return"";try{return new Date(d+'T00:00:00').toLocaleDateString("tr-TR",{day:"numeric",month:"short"});}catch{return d;}}
function sColor(s){return s==="approved"?"#067647":s==="pending_chef"?"#B54708":s==="pending_manager"?"#175CD3":s==="rejected"?"#C0262D":"#667085";}
function sText(s){return s==="approved"?"Onaylandı":s==="pending_chef"?"Şef Onayı Bekliyor":s==="pending_manager"?"Müh. Onayı Bekliyor":s==="rejected"?"Reddedildi":s;}
function daysAgoTs(ts){if(!ts)return null;try{return Math.floor((Date.now()-new Date(ts).getTime())/86400000);}catch{return null;}}
const SH_LBL={day:["Gündüz","08:00–17:00","G","#175CD3"],night:["Gece Vardiyası","17:00–08:00","GV","#6941C6"],weekend_day:["Hafta Sonu Gündüz","08:00–17:00","HV","#0E7490"],rest:["Nöbet İzni","","Nİ","#B54708"],weekly_off:["Hafta Tatili","","H","#667085"],holiday:["Resmî Tatil","","RT","#C0262D"],leave:["İzinli","","İZ","#C0262D"]};
const ABS_RSN={izinli:["🌴","İzin talebi var"],sozlu_izin:["🗣","Sözlü izin"],raporlu:["🏥","Raporlu"],kendisi:["⏳","Kendisi girecek"],habersiz:["❓","Habersiz"]};
const SH_WORK=["day","night","weekend_day"];
function shAddDays(ds,n){const[y,m,d]=String(ds).split("-").map(Number);const t=new Date(y,m-1,d+n);return`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,"0")}-${String(t.getDate()).padStart(2,"0")}`;}
const REV_LBL={continues:["devam ediyor","#C0262D"],resolved:["çözüldü","#067647"],waiting_service:["servis bekliyor","#175CD3"]};
const REV_GUN=7; // bu kadar gun gecince yeniden degerlendirilmeli
function daysSince(d){if(!d)return 0;const t=new Date(),s=new Date(d+'T00:00:00');return Math.max(0,Math.floor((t-s)/(1000*60*60*24)));}
function sIcon(s){return s==="approved"?"\u2713":s==="rejected"?"\u2717":"\u23F3";}
function ini(n){if(!n)return"?";try{return n.split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase();}catch{return"?";}}

// v5.35 tasarım dili: açık zemin, tek vurgu (petrol mavisi); kırmızı/turuncu/yeşil yalnızca durum anlatır
const C={bg:"#F4F6F8",card:"#FFFFFF",border:"#E4E7EC",accent:"#0B6E99",accentL:"#3A8DB5",accentD:"#E6F2F7",text:"#0B1220",dim:"#475467",muted:"#667085",green:"#067647",greenD:"#E7F6EE",orange:"#B54708",orangeD:"#FEF3E2",red:"#C0262D",redD:"#FDECEC",blue:"#175CD3",blueD:"#EAF1FD",purple:"#6941C6",purpleD:"#F1ECFB",teal:"#0E7490",tealD:"#E3F4F7"};
// v5.43: iş zorluğu — 5 seviye (sunucu job_puan: 1/3/6/12/24; Proje'ye şef 24-200 özel puan verebilir)
const ZR={
  1:{ad:"Basit",p:1,sure:"~10 dk",c:"#475467",bg:"#F2F4F7",ornek:"koltuk/masa vidası, ampul, kumanda ayarı"},
  2:{ad:"Kolay",p:3,sure:"~30 dk",c:C.blue,bg:C.blueD,ornek:"musluk contası, priz/anahtar, kilit, basit tıkanıklık"},
  3:{ad:"Orta",p:6,sure:"~1 sa",c:C.teal,bg:C.tealD,ornek:"batarya/sifon değişimi, drenaj hattı, klima arızası"},
  4:{ad:"Zor",p:12,sure:"~3 sa",c:C.orange,bg:C.orangeD,ornek:"VRF drenaj pompası, pompa/kombi arızası, boru patlağı"},
  5:{ad:"Proje",p:24,sure:"1 gün+",c:C.red,bg:C.redD,ornek:"yeni sıhhi tesisat/elektrik hattı, WC komple yenileme"}};
const jPuan=j=>{const r=j&&ZR[j.zorluk];if(!r)return 0;return j.zorluk===5&&j.puan_ozel?Number(j.puan_ozel):r.p;};
const gunAy=x=>{try{return new Date(String(x).slice(0,10)+"T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"short"});}catch(e){return String(x||"");}};
// v5.45 yardımcıları
const sayi=x=>{const n=Number(x);return Number.isFinite(n)?(Math.round(n*100)/100).toLocaleString("tr-TR"):"—";};
const trAra=x=>String(x||"").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i");
const BEKLE_AD={parca:"Parça bekleniyor",servis:"Servis firması bekleniyor",erisim:"Erişim bekleniyor",onay:"Onay bekleniyor",diger:"Bekliyor"};
const sureKisa=bas=>{const dk=Math.max(0,Math.round((Date.now()-new Date(bas).getTime())/60000));return dk<60?`${dk} dk`:dk<1440?`${Math.round(dk/60)} sa`:`${Math.floor(dk/1440)} gün`;};
const tlFmt=x=>x==null||x===""||isNaN(Number(x))?"—":Number(x).toLocaleString("tr-TR",{maximumFractionDigits:0})+" ₺";
const fiyatOku=v=>{let t=String(v??"").trim().replace(/\s|₺|TL/gi,"");if(t==="")return null;if(t.includes(","))t=t.replace(/\./g,"").replace(",",".");else if(/^\d{1,3}(\.\d{3})+$/.test(t))t=t.replace(/\./g,"");const n=Number(t);return Number.isFinite(n)&&n>=0&&n<1e7?n:NaN;};
const nf1=x=>x==null||x===""||isNaN(Number(x))?"—":Number(x).toLocaleString("tr-TR",{maximumFractionDigits:1});
// Birim yazımı: büyük rakamın yanında küçük "sa" / "gün"
const UN={fontSize:"0.75em",fontWeight:600,marginLeft:2};
// Tek tip çizgi ikon seti (24x24, stroke). Emoji yerine.
const ICO={
  home:"M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  alert:"M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01",
  box:"M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  cal:"M4 6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 10h16M8 3v4M16 3v4",
  check:"M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  eye:"M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff:"M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17.3 17.3 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2",
  sliders:"M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  bell:"M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  wrench:"M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z",
  logout:"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  phone:"M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2",
  chev:"M9 6l6 6-6 6",
};
function Ico({n,s=22,w=1.8}){return(<svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={{display:"block",flexShrink:0}}><path d={ICO[n]||""}/></svg>);}
const NAV_ICO={dashboard:"home",faults:"alert",depo:"box",calendar:"cal",approvals:"check",admin:"sliders"};
// iOS ana ekran uygulamasında (black-translucent) içerik durum çubuğunun altına giriyor:
// üst boşluğu ölç; env() 0 dönerse ekran boyundan tahmin et (çentik/ada: 47/59, eski: 20)
function iosTopInset(){
  try{
    if(typeof window==="undefined"||window.navigator.standalone!==true)return 0;
    const pr=document.createElement("div");pr.style.cssText="position:fixed;top:0;left:0;width:1px;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none";
    document.body.appendChild(pr);const h=pr.offsetHeight;pr.remove();
    if(h>0)return h;
    if(Math.abs(window.innerHeight-window.screen.height)>2)return 0; // içerik durum çubuğunun altına girmiyor
    const sh=Math.max(window.screen.height,window.screen.width);
    if(sh>=1000)return 24; // iPad
    return sh>=956?62:sh>=932?59:sh>=926?47:sh>=896?48:sh>=874?62:sh>=852?59:sh>=844?47:sh>=812?50:20;
  }catch(e){return 0;}
}
// Servis çalışanı hiç etkinleşmezse navigator.serviceWorker.ready sonsuza kadar bekler
function swReady(ms=4000){if(typeof navigator==="undefined"||!("serviceWorker" in navigator))return Promise.resolve(null);return Promise.race([navigator.serviceWorker.ready,new Promise(r=>setTimeout(()=>r(null),ms))]);}
const avC=[C.accentD,C.greenD,C.orangeD,C.blueD,C.redD,C.purpleD,"#FCE7F3",C.tealD];
function getAv(i){return avC[i%avC.length];}
const MONTHS=["Ocak","\u015Eubat","Mart","Nisan","May\u0131s","Haziran","Temmuz","A\u011Fustos","Eyl\u00FCl","Ekim","Kas\u0131m","Aral\u0131k"];
const DAYS_TR=["Pzt","Sal","\u00C7ar","Per","Cum","Cmt","Paz"];
// Türkiye resmi tatilleri 2026
const HOLIDAYS={
  "2026-01-01":"Yılbaşı","2026-03-20":"Ramazan Bayramı","2026-03-21":"Ramazan Bayramı","2026-03-22":"Ramazan Bayramı",
  "2026-04-23":"Ulusal Egemenlik","2026-05-01":"İşçi Bayramı","2026-05-19":"Gençlik Bayramı",
  "2026-05-27":"Kurban Bayramı","2026-05-28":"Kurban Bayramı","2026-05-29":"Kurban Bayramı","2026-05-30":"Kurban Bayramı",
  "2026-07-15":"Demokrasi Günü","2026-08-30":"Zafer Bayramı","2026-10-29":"Cumhuriyet Bayramı",
  "2027-01-01":"Yılbaşı","2027-03-09":"Ramazan Bayramı","2027-03-10":"Ramazan Bayramı","2027-03-11":"Ramazan Bayramı",
  "2027-04-23":"Ulusal Egemenlik","2027-05-01":"İşçi Bayramı","2027-05-16":"Kurban Bayramı","2027-05-17":"Kurban Bayramı",
  "2027-05-18":"Kurban Bayramı","2027-05-19":"Kurban B. / Gençlik Bayramı","2027-07-15":"Demokrasi Günü",
  "2027-08-30":"Zafer Bayramı","2027-10-29":"Cumhuriyet Bayramı"
};
function isHoliday(d){return HOLIDAYS[d]||null;}
// ═══ İş emri: son süre önizlemesi (sunucudaki job_due ile aynı kural; kesin değer sunucuda hesaplanır) ═══
//  acil  : açık vardiyanın sonu (gündüz 17:00 / gece ertesi 08:00); 2 saatten az kaldıysa sonraki vardiya
//  normal: 5 iş günü; açıldığı gün iş günü ve 17:00 öncesiyse 1. gün sayılır; son gün 17:00
// Mesai girişi kontrolü. errs: kaydedilmez. long: 12 saati aşıyor, ayrıca onay ister.
// Başlangıç = bitiş eskiden sessizce 24 saat sayılıyordu (calcOT ertesi güne sarıyor).
const OT_LONG=12;
// nextFree: kişinin ertesi günü çalışma günü değil (izin, nöbet sonrası, vardiya dışı) → 08:00 kuralı uygulanmaz
const OT_LATE_MSG="Ertesi gün iş günün: mesai en geç sabah 08:00'de biter, sonrası normal mesai saatidir.";
function otCheck(date,st,et,type,nextFree){
  const out={hours:calcOT(st,et,type),errs:[],late:false,long:false};
  if(!st||!et)return out;
  if(st===et){out.errs.push("Başlangıç ve bitiş saati aynı olamaz. Gerçek çıkış saatini seç.");out.hours=0;return out;}
  const[sh,sm]=st.split(":").map(Number),[eh,em]=et.split(":").map(Number);
  const crosses=(eh*60+em)<(sh*60+sm);
  out.late=!!(date&&crosses&&(eh*60+em)>480&&isWorkday(shAddDays(date,1))&&!nextFree);
  out.long=out.hours>OT_LONG;
  return out;
}
// İzin gerekçesinde zaten gösterilen önekleri ve eski "(8s)" yazımını temizle (sadece görünüm)
function lvReasonTxt(r){return String(r||"").replace(/^\[Saatlik İzin\]\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*\(\d+(?:[.,]\d+)?s\)\s*-?\s*/,"").replace(/^\[Yıllık İzin\]\s*/,"").replace(/\((\d+(?:[.,]\d+)?)s\)/g,"($1 sa)").trim();}
function fNum(x){return(Math.round(Number(x||0)*10)/10).toLocaleString("tr-TR",{maximumFractionDigits:1});}
function isWorkday(ds){const[y,m,d]=String(ds).split("-").map(Number);const w=new Date(y,m-1,d).getDay();return w!==0&&w!==6&&!HOLIDAYS[ds];}
function ymdOf(x){return`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,"0")}-${String(x.getDate()).padStart(2,"0")}`;}
// Gece vardiyası 17:00-08:00: 08:00'den önce dün akşam başlayan gece geçerli
// Mesai kaydının bakiyeye katkısı: ücreti ödenen kısmın izin karşılığı düşülür
function effLH(o){return Math.max(0,Number(o.leave_hours||0)-Number(o.paid_leave_hours||0));}
function nightDateStr(){const x=new Date();if(x.getHours()<8)x.setDate(x.getDate()-1);return ymdOf(x);}
// Gündüz vardiyası 08:00-17:00: 17:00'den sonra sıradaki gündüz yarındır
function dayDateStr(){const x=new Date();if(x.getHours()>=17)x.setDate(x.getDate()+1);return ymdOf(x);}
function jobDuePreview(pr,now){
  const d=new Date(now||Date.now());const h=d.getHours()+d.getMinutes()/60;
  const at=(b,hh)=>new Date(b.getFullYear(),b.getMonth(),b.getDate(),hh,0,0,0);
  const plus=(b,n)=>new Date(b.getFullYear(),b.getMonth(),b.getDate()+n);
  if(pr==="acil"){
    let e=(h>=8&&h<17)?at(d,17):h>=17?at(plus(d,1),8):at(d,8);
    if(e-d<2*3600000)e=e.getHours()===17?at(plus(e,1),8):at(e,17);
    return e;
  }
  let cur=new Date(d.getFullYear(),d.getMonth(),d.getDate());
  if(!(isWorkday(ymdOf(cur))&&h<17)){do{cur=plus(cur,1);}while(!isWorkday(ymdOf(cur)));}
  let n=1;while(n<5){cur=plus(cur,1);if(isWorkday(ymdOf(cur)))n++;}
  return at(cur,17);
}
const GUN_ADI=["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"];
function fDue(ts){if(!ts)return"—";const x=new Date(ts);const k=ymdOf(x);
  const sa=`${String(x.getHours()).padStart(2,"0")}:${String(x.getMinutes()).padStart(2,"0")}`;
  if(k===ymdOf(new Date()))return"Bugün "+sa;
  if(k===ymdOf(new Date(Date.now()+86400000)))return"Yarın "+sa;
  return`${GUN_ADI[x.getDay()]} ${x.getDate()} ${MONTHS[x.getMonth()].slice(0,3)} ${sa}`;}
function kalanTxt(ts,now){if(!ts)return"";const ms=new Date(ts).getTime()-(now||Date.now());const a=Math.abs(ms);
  const g=Math.floor(a/86400000),s=Math.floor((a%86400000)/3600000),dk=Math.floor((a%3600000)/60000);
  const t=g>0?`${g} gün ${s} sa`:s>0?`${s} sa ${dk} dk`:`${dk} dk`;return ms>=0?`${t} kaldı`:`${t} gecikti`;}
const PRI={acil:["🔴","ACİL","#C0262D"],normal:["🟡","Normal","#B54708"]};
function jobSort(a,b){return((a.priority==="acil"?0:1)-(b.priority==="acil"?0:1))||String(a.due_at||"").localeCompare(String(b.due_at||""));}
// Turkce arama: 'IZOLE' ile 'izole', 'İZOLE' ile 'izole' eslesmeli.
// Duz toLowerCase 'I'yi 'i' yapar (İ kacar), tr locale 'I'yi 'ı' yapar (i kacar) — ikisini de kats.
function trNorm(s){return String(s||"").replace(/İ/g,"i").replace(/I/g,"i").replace(/ı/g,"i").toLowerCase();}
// === Bakim Takip yardimcilari ===
function perStr(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");}
function curPer(){return perStr(new Date());}
function fPer(p){const s=String(p||"").split("-");const mi=Number(s[1])-1;return (MONTHS[mi]||"?")+" "+s[0];}
function perAdd(p,n){const s=String(p).split("-");const d=new Date(Number(s[0]),Number(s[1])-1+n,1);return perStr(d);}
const YEARLY_OT_LIMIT=270; // Yıllık yasal mesai sınırı (saat)
function daysInMonth(y,m){return new Date(y,m+1,0).getDate();}
function firstDay(y,m){const d=new Date(y,m,1).getDay();return d===0?6:d-1;}
function dateStr(y,m,d){return`${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;}
function todayStr(){const n=new Date();return`${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,"0")}-${String(n.getDate()).padStart(2,"0")}`;}

/* iOS-STYLE WHEEL PICKER */
const ITEM_H=44,VISIBLE=5,PICKER_H=ITEM_H*VISIBLE;
function WheelColumn({items,selected,onChange,width}){
  const ref=useRef(null);const t=useRef({sy:0,ss:0,vel:0,ly:0,lt:0});
  const idx=items.findIndex(x=>typeof x==="object"?x.value===selected:x===selected);
  const off=idx>=0?idx:0;
  useEffect(()=>{if(ref.current){ref.current.style.transition='none';ref.current.style.transform=`translateY(${(VISIBLE*.5-.5)*ITEM_H-off*ITEM_H}px)`;}},[]);
  useEffect(()=>{if(ref.current){ref.current.style.transition='transform 0.3s cubic-bezier(0.23,1,0.32,1)';ref.current.style.transform=`translateY(${(VISIBLE*.5-.5)*ITEM_H-off*ITEM_H}px)`;}},[off]);
  function snap(i){const c=Math.max(0,Math.min(items.length-1,i));const val=typeof items[c]==="object"?items[c].value:items[c];if(val!==selected)onChange(val);}
  function getY(){if(!ref.current)return 0;const m=getComputedStyle(ref.current).transform;if(m&&m!=='none'){const v=m.match(/matrix.*\((.+)\)/);if(v)return parseFloat(v[1].split(', ').pop())||0;}return(VISIBLE*.5-.5)*ITEM_H-off*ITEM_H;}
  function idxFromY(y){return Math.round(((VISIBLE*.5-.5)*ITEM_H-y)/ITEM_H);}
  function onTS(e){const tc=t.current;tc.sy=e.touches[0].clientY;tc.ss=getY();tc.ly=e.touches[0].clientY;tc.lt=Date.now();tc.vel=0;if(ref.current)ref.current.style.transition='none';}
  function onTM(e){e.preventDefault();const tc=t.current;const cy=e.touches[0].clientY;const now=Date.now();const dt=now-tc.lt;if(dt>0)tc.vel=(cy-tc.ly)/dt;tc.ly=cy;tc.lt=now;if(ref.current)ref.current.style.transform=`translateY(${tc.ss+(cy-tc.sy)}px)`;}
  function onTE(){const tc=t.current;let cy=getY()+tc.vel*120;const i=Math.max(0,Math.min(items.length-1,idxFromY(cy)));if(ref.current){ref.current.style.transition='transform 0.4s cubic-bezier(0.23,1,0.32,1)';ref.current.style.transform=`translateY(${(VISIBLE*.5-.5)*ITEM_H-i*ITEM_H}px)`;}setTimeout(()=>snap(i),50);}
  return(
    <div style={{width:width||80,height:PICKER_H,overflow:"hidden",position:"relative",touchAction:"none"}} onTouchStart={onTS} onTouchMove={onTM} onTouchEnd={onTE}>
      <div ref={ref} style={{willChange:"transform"}}>{items.map((item,i)=>{const dist=Math.abs(i-off);const label=typeof item==="object"?item.label:String(item).padStart(2,"0");return(<div key={`${label}-${i}`} onClick={()=>snap(i)} style={{height:ITEM_H,display:"flex",alignItems:"center",justifyContent:"center",fontSize:dist===0?20:16,fontWeight:dist===0?700:400,color:dist===0?C.text:C.muted,opacity:dist===0?1:dist===1?0.5:0.25,cursor:"pointer",transform:`scale(${dist===0?1:dist===1?0.9:0.8})`,transition:"all 0.2s",userSelect:"none",WebkitUserSelect:"none"}}>{label}</div>);})}</div>
      <div style={{position:"absolute",top:"50%",left:0,right:0,height:ITEM_H,transform:"translateY(-50%)",borderTop:`2px solid ${C.accent}44`,borderBottom:`2px solid ${C.accent}44`,pointerEvents:"none"}}/>
      <div style={{position:"absolute",top:0,left:0,right:0,height:ITEM_H*1.5,background:`linear-gradient(${C.card},${C.card}00)`,pointerEvents:"none"}}/>
      <div style={{position:"absolute",bottom:0,left:0,right:0,height:ITEM_H*1.5,background:`linear-gradient(to top,${C.card},${C.card}00)`,pointerEvents:"none"}}/>
    </div>);
}

function CustomDatePicker({value,onChange,onClose}){
  const p=value?value.split("-").map(Number):[new Date().getFullYear(),new Date().getMonth()+1,new Date().getDate()];
  const[yr,setYr]=useState(p[0]);const[mo,setMo]=useState(p[1]);const[dy,setDy]=useState(p[2]);
  const years=[];for(let y=2024;y<=2030;y++)years.push(y);
  const months=MONTHS.map((m,i)=>({value:i+1,label:m}));
  const maxD=daysInMonth(yr,mo-1);const days=[];for(let d=1;d<=maxD;d++)days.push(d);
  const adjDay=Math.min(dy,maxD);
  function confirm(){onChange(`${yr}-${String(mo).padStart(2,"0")}-${String(adjDay).padStart(2,"0")}`);onClose();}
  return(
    <div style={{position:"fixed",top:0,left:0,right:0,bottom:0,background:"rgba(16,24,40,0.45)",zIndex:300,display:"flex",alignItems:"flex-end",justifyContent:"center"}} onClick={onClose} data-geri="1">
      <div style={{background:C.card,borderRadius:"20px 20px 0 0",padding:"16px 16px calc(20px + env(safe-area-inset-bottom,0px))",width:"100%",maxWidth:480}} onClick={e=>e.stopPropagation()}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
          <button onClick={onClose} style={{background:"none",border:"none",color:C.muted,fontSize:15,cursor:"pointer",padding:8}}>İptal</button>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Tarih Seçin</div>
          <button onClick={confirm} style={{background:"none",border:"none",color:C.accent,fontSize:15,fontWeight:700,cursor:"pointer",padding:8}}>Tamam</button>
        </div>
        <div style={{display:"flex",justifyContent:"center",gap:4}}>
          <WheelColumn items={days} selected={adjDay} onChange={setDy} width={60}/>
          <WheelColumn items={months} selected={mo} onChange={setMo} width={120}/>
          <WheelColumn items={years} selected={yr} onChange={setYr} width={80}/>
        </div>
        <div style={{textAlign:"center",marginTop:8,fontSize:14,color:C.accent,fontWeight:600}}>{adjDay} {MONTHS[mo-1]} {yr}</div>
      </div></div>);
}

function CustomTimePicker({value,onChange,onClose,label}){
  const pts=value?value.split(":").map(Number):[17,0];
  const[hr,setHr]=useState(pts[0]);const[mn,setMn]=useState(pts[1]);
  const hours=[];for(let h=0;h<=23;h++)hours.push(h);
  const minutes=[];for(let m=0;m<=55;m+=5)minutes.push(m);
  const nearMn=minutes.reduce((prev,curr)=>Math.abs(curr-mn)<Math.abs(prev-mn)?curr:prev,0);
  function confirm(){onChange(`${String(hr).padStart(2,"0")}:${String(nearMn).padStart(2,"0")}`);onClose();}
  return(
    <div style={{position:"fixed",top:0,left:0,right:0,bottom:0,background:"rgba(16,24,40,0.45)",zIndex:300,display:"flex",alignItems:"flex-end",justifyContent:"center"}} onClick={onClose} data-geri="1">
      <div style={{background:C.card,borderRadius:"20px 20px 0 0",padding:"16px 16px calc(20px + env(safe-area-inset-bottom,0px))",width:"100%",maxWidth:480}} onClick={e=>e.stopPropagation()}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
          <button onClick={onClose} style={{background:"none",border:"none",color:C.muted,fontSize:15,cursor:"pointer",padding:8}}>İptal</button>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>{label||"Saat Seçin"}</div>
          <button onClick={confirm} style={{background:"none",border:"none",color:C.accent,fontSize:15,fontWeight:700,cursor:"pointer",padding:8}}>Tamam</button>
        </div>
        <div style={{display:"flex",justifyContent:"center",alignItems:"center",gap:0}}>
          <WheelColumn items={hours} selected={hr} onChange={setHr} width={80}/>
          <div style={{fontSize:28,fontWeight:800,color:C.text,padding:"0 4px"}}>:</div>
          <WheelColumn items={minutes} selected={nearMn} onChange={setMn} width={80}/>
        </div>
        <div style={{textAlign:"center",marginTop:8,fontSize:18,fontWeight:700,color:C.accent}}>{String(hr).padStart(2,"0")}:{String(nearMn).padStart(2,"0")}</div>
      </div></div>);
}

function PWAInstallGuide({onClose}){
  const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const isAndroid=/Android/.test(navigator.userAgent);
  return(
    <div style={{position:"fixed",top:0,left:0,right:0,bottom:0,background:"rgba(16,24,40,0.45)",zIndex:300,display:"flex",alignItems:"flex-end",justifyContent:"center"}} onClick={onClose} data-geri="1">
      <div style={{background:C.card,borderRadius:"20px 20px 0 0",padding:"20px 16px calc(28px + env(safe-area-inset-bottom,0px))",width:"100%",maxWidth:480}} onClick={e=>e.stopPropagation()}>
        <div style={{width:40,height:4,borderRadius:2,background:C.border,margin:"0 auto 16px"}}/>
        <div style={{textAlign:"center",marginBottom:16}}><div style={{width:52,height:52,borderRadius:16,background:C.accentD,color:C.accent,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 10px"}}><Ico n="phone" s={26}/></div><div style={{fontSize:18,fontWeight:700}}>Ana ekrana ekle</div><div style={{fontSize:13,color:C.dim,marginTop:4}}>Uygulama gibi kullanın</div></div>
        {isIOS&&<div style={{background:C.bg,borderRadius:12,padding:16,marginBottom:12}}>
          <div style={{fontSize:14,fontWeight:700,marginBottom:12,color:C.accent}}>iPhone / iPad</div>
          <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}><div style={{width:28,height:28,borderRadius:7,background:C.accentD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,flexShrink:0,fontWeight:700,color:C.accent}}>1</div><div style={{fontSize:13,color:C.text}}>Safari'de alt kısmında Paylaş (📤) butonuna tıklayın</div></div>
          <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}><div style={{width:28,height:28,borderRadius:7,background:C.accentD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,flexShrink:0,fontWeight:700,color:C.accent}}>2</div><div style={{fontSize:13,color:C.text}}>Asagi kaydırıp Ana Ekrana Ekle'ye tıklayın</div></div>
          <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}><div style={{width:28,height:28,borderRadius:7,background:C.accentD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,flexShrink:0,fontWeight:700,color:C.accent}}>3</div><div style={{fontSize:13,color:C.text}}>Sag üstten Ekle'ye tıklayın</div></div>
          <div style={{marginTop:8,padding:"6px 10px",background:C.orangeD,borderRadius:8,fontSize:12,color:C.orange,fontWeight:600}}>Sadece Safari'de çalışır</div>
        </div>}
        {isAndroid&&<div style={{background:C.bg,borderRadius:12,padding:16,marginBottom:12}}>
          <div style={{fontSize:14,fontWeight:700,marginBottom:12,color:C.green}}>Android</div>
          <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}><div style={{width:28,height:28,borderRadius:7,background:C.greenD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,flexShrink:0,fontWeight:700,color:C.green}}>1</div><div style={{fontSize:13,color:C.text}}>Chrome'da sag ust menüye tıklayın</div></div>
          <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}><div style={{width:28,height:28,borderRadius:7,background:C.greenD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,flexShrink:0,fontWeight:700,color:C.green}}>2</div><div style={{fontSize:13,color:C.text}}>Ana ekrana ekle veya Uygulamayi yükle seçin</div></div>
          <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}><div style={{width:28,height:28,borderRadius:7,background:C.greenD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,flexShrink:0,fontWeight:700,color:C.green}}>3</div><div style={{fontSize:13,color:C.text}}>Yükle'ye tıklayın</div></div>
        </div>}
        {!isIOS&&!isAndroid&&<div style={{background:C.bg,borderRadius:12,padding:16,marginBottom:12}}><div style={{fontSize:13,color:C.text}}>Tarayıcı menüsünden “Ana ekrana ekle” seçeneğini kullanın.</div></div>}
        <button onClick={onClose} style={{width:"100%",padding:"12px 20px",border:"none",borderRadius:10,background:C.accent,color:"#fff",fontSize:14,fontWeight:600,cursor:"pointer",marginTop:8,WebkitAppearance:"none"}}>Anladım</button>
      </div></div>);
}

// ═══ v5.39: WhatsApp metninden iş çıkarma ═══
const trLow=s=>String(s||"").replace(/İ/g,"i").replace(/I/g,"ı").toLowerCase();
const RX_ELEK=/(elektrik|priz|lamba|ampul|aydınlatma|aydinlatma|armatür|armatur|floresan|spot|sigorta|şalter|salter|kablo|pano|jeneratör|jenerator|ups|kısa devre|kıvılcım|kivilcim|enerji yok|ışık yanmıyor|isik yanmiyor|led)/;
const RX_ACIL=/(acil|su bas|su akıyor|su fışkır|taşıyor|tasiyor|yangın|yangin|duman|kıvılcım|kivilcim|mahsur|patladı|patladi|elektrik yok|elektrikler gitti|kesinti|gaz kokusu|tehlike)/;
const RX_KAPAT=/^(tamam|ok\b|okey|tşk|tsk|teşekkür|tesekkur|sağol|sagol|eyvallah|geliyorum|geliyoruz|bakıyoruz|bakiyoruz|bakılıyor|hallettik|halledildi|yapıldı|yapildi|tamamlandı|👍|🙏)/;
function deptGuess(t){return RX_ELEK.test(trLow(t))?"elektrik":"mekanik";}
function priGuess(t){return RX_ACIL.test(trLow(t))?"acil":"normal";}
function locGuess(t){const s=String(t||"");
  const m=s.match(/((?:zemin|bodrum|çatı|cati|giriş|giris|asma|\d{1,2}\s*\.?)\s*kat(?:\s+[^\s,.;!?]+){0,2})/i)
    ||s.match(/((?:[A-Z]\s*blok|oda\s*\d+|\d+\s*(?:no'?lu|nolu|numaralı)\s*oda|toplantı salon|yemekhane|mutfak|otopark|kazan dairesi|çay ocağı|lobi)[a-zçğıöşü]*)/i);
  return m?m[1].trim().replace(/\s+/g," ").slice(0,60):"";}
function titleOf(t){const s=String(t||"").replace(/\s+/g," ").trim();const i=s.search(/[.!?]\s/);const f=i>=4?s.slice(0,i+1):s;return f.length>90?f.slice(0,87)+"…":f;}
// iPhone: "[12.11.2026 09:14:22] Ahmet: mesaj" · Android: "12.11.2026 09:14 - Ahmet: mesaj" · tek mesaj kopyası başlıksız gelir
const RX_WA=/^‎?\[?(\d{1,2}[./]\d{1,2}[./]\d{2,4})[,\s]+(\d{1,2}[:.]\d{2})(?:[:.]\d{2})?\]?\s*(?:-\s*)?([^:\n]{1,40}?):\s?(.*)$/;
// Android çoklu kopya: "[09:14, 12.11.2026] Ahmet: mesaj"
const RX_WA2=/^‎?\[(\d{1,2}[:.]\d{2})(?:[:.]\d{2})?,\s*(\d{1,2}[./]\d{1,2}[./]\d{2,4})\]\s*([^:\n]{1,40}?):\s?(.*)$/;
function parseWa(text){const out=[];let cur=null;
  String(text||"").replace(/\r/g,"").split("\n").forEach(line=>{let m=line.match(RX_WA);
    if(!m){const m2=line.match(RX_WA2);if(m2)m=[m2[0],m2[2],m2[1],m2[3],m2[4]];}
    if(m){cur={tarih:m[1],saat:m[2].replace(".",":"),kim:m[3].replace(/^[~‎\s]+/,"").trim(),metin:m[4].trim()};out.push(cur);}
    else if(line.trim()){if(cur)cur.metin+=(cur.metin?"\n":"")+line.trim();else{cur={tarih:"",saat:"",kim:"",metin:line.trim()};out.push(cur);}}});
  return out.filter(x=>x.metin&&!/^<?(medya|media)\b/i.test(x.metin)&&!/(bu mesaj silindi|this message was deleted)/i.test(x.metin));}

// ═══ v5.39: girişsiz sayfalar — ?talep=<bina> (iş talebi formu) ve ?takip=<kod> (talep durumu) ═══
const RX_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function publicRoute(){try{const q=new URLSearchParams(window.location.search);const k=q.get("takip"),t=q.get("talep");
  if(k&&RX_UUID.test(k))return{tip:"takip",id:k};if(t&&RX_UUID.test(t))return{tip:"talep",id:t};}catch(e){}return null;}
const TALEP_LS="ibb_taleplerim_v1",TALEP_KISI_LS="ibb_talep_kisi_v1";
const lsGet=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k)||"null");return v==null?d:v;}catch(e){return d;}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}};
const pubHm=x=>x?new Date(x).toLocaleString("tr-TR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"";
function PublicPage({r}){
  const s={
    box:{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,padding:16,marginBottom:12},
    inp:{width:"100%",padding:"12px 14px",borderRadius:12,border:"1px solid #D0D5DD",background:C.card,color:C.text,fontSize:16,outline:"none",boxSizing:"border-box",marginBottom:10,WebkitAppearance:"none",fontFamily:"inherit"},
    lbl:{fontSize:13,color:"#344054",marginBottom:6,display:"block",fontWeight:600},
    btn:(bg,cl)=>({display:"block",boxSizing:"border-box",textAlign:"center",textDecoration:"none",minHeight:48,padding:"13px 20px",border:"none",borderRadius:14,background:bg,color:cl||"#fff",fontSize:15,fontWeight:700,cursor:"pointer",width:"100%",marginTop:8,WebkitAppearance:"none",fontFamily:"inherit"})};
  return(<div style={{fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,Helvetica,Arial,sans-serif",background:C.bg,color:C.text,minHeight:"100"+VH,maxWidth:480,margin:"0 auto",padding:"20px 16px calc(32px + env(safe-area-inset-bottom,0px))",boxSizing:"border-box"}}>
    {r.tip==="talep"?<TalepForm bina={r.id} s={s}/>:<TakipView token={r.id} s={s}/>}
  </div>);
}
function TalepForm({bina,s}){
  const[f,setF]=useState(()=>{const k=lsGet(TALEP_KISI_LS,{});return{ad:k.ad||"",birim:k.birim||"",tel:k.tel||"",konum:"",acik:"",tur:"",acil:false};});
  const[bAd,setBAd]=useState("");const[hata,setHata]=useState("");const[gonder,setGonder]=useState(false);const[ok,setOk]=useState(null);
  const[liste,setListe]=useState(()=>{const l=lsGet(TALEP_LS,[]);return Array.isArray(l)?l.filter(x=>x&&RX_UUID.test(String(x.t||""))).slice(0,10):[];});
  useEffect(()=>{let m=true;document.title="İş Talebi · Teknik Takip";
    supabase.rpc("talep_bina",{p_bina:bina}).then(({data})=>{if(m&&data?.ok)setBAd(data.ad);},()=>{});return()=>{m=false;};},[bina]);
  const takipUrl=t=>`${window.location.origin}/?takip=${t}`;
  async function yolla(){setHata("");
    if(f.acik.trim().length<5){setHata("Sorunu kısaca yazın");return;}
    if(f.konum.trim().length<2){setHata("Yeri yazın (kat, oda, birim)");return;}
    if(f.ad.trim().length<2){setHata("Adınızı yazın");return;}
    setGonder(true);
    try{const{data,error}=await supabase.rpc("talep_ac",{p_bina:bina,p_ad:f.ad,p_birim:f.birim,p_tel:f.tel,p_konum:f.konum,p_aciklama:f.acik,p_acil:!!f.acil,p_tur:f.tur||null});
      if(error)throw error;
      if(!data?.ok){setHata(data?.hata||"Gönderilemedi");setGonder(false);return;}
      lsSet(TALEP_KISI_LS,{ad:f.ad.trim(),birim:f.birim.trim(),tel:f.tel.trim()});
      const yeni=[{t:data.token,b:titleOf(f.acik),z:Date.now(),bina},...liste.filter(x=>x.t!==data.token)].slice(0,10);
      lsSet(TALEP_LS,yeni);setListe(yeni);setOk({token:data.token,tekrar:!!data.tekrar});
      setF(x=>({...x,konum:"",acik:"",tur:"",acil:false}));
    }catch(e){const m=String(e?.message||"");setHata(/fetch|load failed|network/i.test(m)?"Bağlantı hatası — internetinizi kontrol edip tekrar deneyin":"Hata: "+m);}
    setGonder(false);}
  const chip=on=>({padding:"8px 12px",borderRadius:14,border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentD:"transparent",color:on?C.accent:C.dim,fontSize:13,fontWeight:600,cursor:"pointer",WebkitAppearance:"none",fontFamily:"inherit",textAlign:"left"});
  if(ok)return(<div style={{...s.box,textAlign:"center",marginTop:30}}>
    <div style={{fontSize:44}}>✅</div>
    <div style={{fontSize:19,fontWeight:800,marginTop:6}}>{ok.tekrar?"Bu talep zaten alınmıştı":"Talebiniz alındı"}</div>
    <div style={{fontSize:13,color:C.dim,marginTop:8,lineHeight:1.5}}>Vardiyadaki uygun teknik personele otomatik iletildi. Kim geldi, ne zaman bitti — aşağıdaki linkten takip edebilirsiniz.</div>
    <a href={takipUrl(ok.token)} style={s.btn(C.accent)}>📍 Durumu takip et</a>
    <button style={{...s.btn(C.card,C.text),border:`1px solid ${C.border}`}} onClick={()=>setOk(null)}>➕ Yeni talep</button>
  </div>);
  return(<div>
    <div style={{marginBottom:14}}>
      <div style={{fontSize:22,fontWeight:800}}>🔧 Teknik İş Talebi</div>
      <div style={{fontSize:13,color:C.dim,marginTop:4}}>{bAd||"İBB"} · Teknik Ekip</div>
    </div>
    <div style={s.box}>
      <label style={s.lbl}>Sorun nedir? *</label>
      <textarea style={{...s.inp,minHeight:90}} placeholder="Örn: Erkek WC'de lavabo tıkandı, su taşıyor" value={f.acik} maxLength={600} onChange={e=>setF({...f,acik:e.target.value})}/>
      <label style={s.lbl}>Nerede? *</label>
      <input style={s.inp} placeholder="Örn: 3. kat, oda 305" value={f.konum} maxLength={120} onChange={e=>setF({...f,konum:e.target.value})}/>
      <label style={s.lbl}>Tür</label>
      <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:10}}>
        {[["mekanik","⚙️ Mekanik","su, tesisat, klima, kapı"],["elektrik","⚡ Elektrik","priz, aydınlatma, sigorta"],["","❔ Bilmiyorum",""]].map(([k,l,a])=>(
          <button key={k||"x"} onClick={()=>setF({...f,tur:k})} style={chip(f.tur===k)}>{l}{a?<span style={{fontWeight:400,fontSize:11}}> · {a}</span>:null}</button>))}
      </div>
      <label style={{display:"flex",alignItems:"center",gap:10,padding:"10px 12px",borderRadius:12,border:`1px solid ${f.acil?C.red:C.border}`,background:f.acil?C.redD:"transparent",cursor:"pointer"}}>
        <input type="checkbox" checked={f.acil} onChange={e=>setF({...f,acil:e.target.checked})} style={{width:20,height:20,flexShrink:0}}/>
        <span><b style={{color:f.acil?C.red:C.text}}>🔴 Acil</b><span style={{fontSize:12,color:C.dim}}> — su basması, elektrik kesintisi, güvenlik riski</span></span>
      </label>
    </div>
    <div style={s.box}>
      <label style={s.lbl}>Adınız Soyadınız *</label>
      <input style={s.inp} value={f.ad} maxLength={60} autoComplete="name" onChange={e=>setF({...f,ad:e.target.value})}/>
      <label style={s.lbl}>Birim / Müdürlük</label>
      <input style={s.inp} value={f.birim} maxLength={80} onChange={e=>setF({...f,birim:e.target.value})}/>
      <label style={s.lbl}>Telefon (isteğe bağlı)</label>
      <input style={s.inp} type="tel" inputMode="tel" autoComplete="tel" placeholder="Ekip gerekirse arar" value={f.tel} maxLength={20} onChange={e=>setF({...f,tel:e.target.value})}/>
      <div style={{fontSize:11,color:C.muted}}>Bilgileriniz yalnızca bu talebin takibi için teknik ekip tarafından görülür.</div>
    </div>
    {hata&&<div style={{color:C.red,fontSize:13,fontWeight:700,margin:"4px 0 6px",textAlign:"center"}}>{hata}</div>}
    <button style={{...s.btn(f.acil?C.red:C.accent),opacity:gonder?0.6:1}} disabled={gonder} onClick={yolla}>{gonder?"Gönderiliyor…":"📨 Talebi gönder"}</button>
    {liste.length>0&&<div style={{...s.box,marginTop:16}}>
      <div style={{fontSize:13,fontWeight:700,marginBottom:4}}>Taleplerim (bu telefonda)</div>
      {liste.map(x=>(<a key={x.t} href={takipUrl(x.t)} style={{display:"block",padding:"9px 0",borderTop:`1px solid ${C.border}`,color:C.text,textDecoration:"none",fontSize:13}}>📍 {x.b||"Talep"} <span style={{color:C.muted,fontSize:11}}>· {pubHm(x.z)}</span></a>))}
    </div>}
  </div>);
}
function TakipView({token,s}){
  const[d,setD]=useState(null);const[hata,setHata]=useState("");const[mn,setMn]=useState({acik:false,yuk:false,hata:null,son:null});
  const yukle=useCallback(async()=>{try{const{data,error}=await supabase.rpc("talep_durum",{p_token:token});if(error)throw error;
    if(data?.ok){setD(data);setHata("");}else setHata(data?.hata||"Talep bulunamadı");}catch(e){setHata("Bağlantı hatası — tekrar deneniyor…");}},[token]);
  const cevap=async(deger,neden)=>{setMn(m=>({...m,yuk:true,hata:null}));
    try{const{data,error}=await supabase.rpc("talep_memnun",{p_token:token,p_deger:deger,p_neden:neden||null});if(error)throw error;
      if(data?.ok){setMn({acik:false,yuk:false,hata:null,son:deger===1?"evet":"hayir"});await yukle();}
      else setMn(m=>({...m,yuk:false,hata:data?.hata||"Kaydedilemedi"}));}
    catch(e){setMn(m=>({...m,yuk:false,hata:"Bağlantı hatası — tekrar dene"}));}};
  useEffect(()=>{document.title="Talep Takibi · Teknik Takip";yukle();const iv=setInterval(()=>{if(!document.hidden)yukle();},30000);return()=>clearInterval(iv);},[yukle]);
  const kayit=(()=>{const l=lsGet(TALEP_LS,[]);return Array.isArray(l)?l.find(x=>x&&x.t===token):null;})();
  const binaId=kayit&&RX_UUID.test(String(kayit.bina||""))?kayit.bina:null;
  const st=d?.durum;
  const son=st==="not_done"?["✗","Yapılamadı"+(d?.yapilamadi?` — ${d.yapilamadi}`:""),null,true,C.redD]
    :st==="iptal"?["🗑","İptal edildi",null,true,C.bg]
    :["✅","Tamamlandı"+(d?.not?` — ${d.not}`:""),d?.bitti,st==="done",C.greenD];
  const adimlar=d?[["📨","Talep alındı",d.acildi,true,C.accentD],
    ["👤",d.atanan?`Atandı: ${d.atanan}`:"Uygun personel bekleniyor",null,!!d.atanan,C.accentD],
    ["🚶","Ekip yolda",d.ustlendi,!!d.ustlendi,C.accentD],
    ["📍","Ekip sahada",d.vardi,!!d.vardi,C.accentD],son]:[];
  return(<div>
    <div style={{marginBottom:14}}><div style={{fontSize:22,fontWeight:800}}>📍 Talep Takibi</div>
      <div style={{fontSize:13,color:C.dim,marginTop:4}}>{d?.bina||"İBB"} · Teknik Ekip</div></div>
    {hata&&!d&&<div style={{...s.box,color:C.red,fontWeight:700,textAlign:"center"}}>{hata}</div>}
    {!d&&!hata&&<div style={{...s.box,textAlign:"center",color:C.muted}}>Yükleniyor…</div>}
    {d&&<div style={s.box}>
      <div style={{fontSize:16,fontWeight:800,lineHeight:1.3}}>{d.acil?"🔴 ":""}{d.baslik}</div>
      {d.konum&&<div style={{fontSize:13,color:C.dim,marginTop:4}}>📍 {d.konum}</div>}
      <div style={{marginTop:12}}>{adimlar.map(([ic,t,z,on,bg],i)=>(<div key={i} style={{display:"flex",gap:10,alignItems:"flex-start",padding:"8px 0",opacity:on?1:0.38}}>
        <div style={{width:32,height:32,borderRadius:16,background:on?bg:C.bg,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:15}}>{ic}</div>
        <div style={{paddingTop:2}}><div style={{fontSize:14,fontWeight:on?700:500}}>{t}</div>{z&&<div style={{fontSize:11,color:C.muted}}>{pubHm(z)}</div>}</div></div>))}</div>
      {st==="open"&&<div style={{fontSize:11,color:C.muted,marginTop:6}}>{d.son?`Hedef bitiş: ${pubHm(d.son)} · `:""}Sayfa kendini yeniler</div>}
    </div>}
    {d&&st==="open"&&d.bekliyor&&<div style={{...s.box,background:C.orangeD,color:C.orange,fontSize:13,fontWeight:600}}>⏸️ İş beklemede ({d.bekliyor}). Gelince ekip devam edecek.</div>}
    {d&&st==="open"&&!d.bekliyor&&(d.geri>0||mn.son==="hayir")&&<div style={{...s.box,fontSize:13,color:C.orange,fontWeight:600}}>🔁 Talebiniz yeniden açıldı — aynı ekip tekrar ilgileniyor.</div>}
    {d&&d.soru&&<div style={s.box}>
      <div style={{fontSize:16,fontWeight:800,marginBottom:4}}>Sorun çözüldü mü?</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:6}}>Cevabınız ekibin işini iyileştirir. 48 saat içinde yanıtlayabilirsiniz.</div>
      {!mn.acik?<div style={{display:"flex",gap:8}}>
        <button disabled={mn.yuk} onClick={()=>cevap(1)} style={{...s.btn(C.green,"#fff"),flex:1,marginTop:0,padding:"13px 8px"}}>👍 Evet, çözüldü</button>
        <button disabled={mn.yuk} onClick={()=>setMn(m=>({...m,acik:true}))} style={{...s.btn(C.redD,C.red),flex:1,marginTop:0,padding:"13px 8px"}}>👎 Hâlâ sorun var</button>
      </div>:<div>
        <div style={{fontSize:13,fontWeight:700,marginBottom:2}}>Ne oldu?</div>
        {[["hic","Hiç yapılmamış"],["kismen","Kısmen yapılmış"],["yine","Yine bozuldu"]].map(([k,t])=>(<button key={k} disabled={mn.yuk} onClick={()=>cevap(-1,k)} style={{...s.btn(C.card,C.text),border:`1px solid ${C.border}`}}>{t}</button>))}
        <button disabled={mn.yuk} onClick={()=>setMn(m=>({...m,acik:false}))} style={s.btn("transparent",C.muted)}>↩️ Vazgeç</button>
      </div>}
      {mn.hata&&<div style={{fontSize:12,color:C.red,marginTop:6}}>{mn.hata}</div>}
    </div>}
    {d&&st==="done"&&!d.soru&&(d.memnun===1||mn.son==="evet")&&<div style={{...s.box,textAlign:"center",fontSize:13,color:C.green,fontWeight:700}}>👍 Geri bildiriminiz alındı — teşekkürler!</div>}
    {binaId&&<a href={`${window.location.origin}/?talep=${binaId}`} style={{...s.btn(C.card,C.text),border:`1px solid ${C.border}`}}>➕ Yeni talep</a>}
  </div>);
}

export default function App(){const pr=publicRoute();return <ErrorBoundary>{pr?<PublicPage r={pr}/>:<AppInner/>}</ErrorBoundary>;}
function AppInner(){
  const[session,setSession]=useState(null);
  const[profile,setProfile]=useState(null);
  const[profiles,setProfilesState]=useState([]);
  const[overtimes,setOvertimesState]=useState([]);
  const[leavesState,setLeavesState]=useState([]);
  const[loading,setLoading]=useState(true);
  const[loadError,setLoadError]=useState(null);
  const[page,setPage]=useState("dashboard");
  // Buildings
  const[buildings,setBuildings]=useState([]);
  const[selBuilding,setSelBuilding]=useState(null);
  const[login,setLogin]=useState({email:"",password:""});
  const[loginErr,setLoginErr]=useState("");
  const[showPwd,setShowPwd]=useState(false);
  const[selPerson,setSelPerson]=useState(null);
  const[selOT,setSelOT]=useState(null);
  // Mesai ücreti (admin): ay, seçim (id -> ödenen saat), not, onay adımı, tek kayıt formu
  const[otPayMonth,setOtPayMonth]=useState(()=>{const x=new Date();x.setDate(1);x.setMonth(x.getMonth()-1);return ymdOf(x).slice(0,7);});
  const[otPaySel,setOtPaySel]=useState({});
  const[otPayNote,setOtPayNote]=useState("");
  const[otPayConfirm,setOtPayConfirm]=useState(false);
  const[otPayOne,setOtPayOne]=useState({id:null,h:"",note:""});
  const[otUnpayAsk,setOtUnpayAsk]=useState(null);
  // v5.47: elle mesai düzeltmesi. adjs null = henüz okunamadı (boş liste ile karışmasın)
  const[adjs,setAdjs]=useState(null);
  const[adjErr,setAdjErr]=useState(false);
  const[adjKim,setAdjKim]=useState(null);   // açık pencere: personel id
  const[adjF,setAdjF]=useState(null);       // {yon,tur,birim,saat,not,istek}
  const[adjAsk,setAdjAsk]=useState(null);   // geri alma ikinci dokunuş
  const[selLV,setSelLV]=useState(null);
  const[nobetState,setNobetState]=useState([]); // nöbet devir kayıtları
  const[selDay,setSelDay]=useState(null); // gün detay modalı (kim izinde/nöbette)
  const[modNewOT,setModNewOT]=useState(false);
  const[modAddUser,setModAddUser]=useState(false);
  const[modEditUser,setModEditUser]=useState(null);
  const[deptTab,setDeptTab]=useState("mekanik");
  const[sumDept,setSumDept]=useState("mekanik");
  const[toast,setToast]=useState(null);
  const[modDuz,setModDuz]=useState(null),[zorTik,setZorTik]=useState(0); // v5.48: iş düzeltme ekranı, puan değişince aylık liste tazelenir
  const[submitting,setSubmitting]=useState(false);
  const[otForm,setOtForm]=useState({date:"",startTime:"17:00",endTime:"",otType:"evening",desc:""});
  const[otErrors,setOtErrors]=useState([]);
  const[nUser,setNUser]=useState({name:"",email:"",password:"",role:"",night:false,userRole:"personnel",buildingId:"",department:"mekanik"});
  const descRef=useRef(null);
  const[showDatePicker,setShowDatePicker]=useState(false);
  const[showStartTP,setShowStartTP]=useState(false);
  const[showEndTP,setShowEndTP]=useState(false);
  const[showPWA,setShowPWA]=useState(false);
  const[showNotifs,setShowNotifs]=useState(false);
  const[showMe,setShowMe]=useState(false); // profil paneli: bildirim, ana ekrana ekle, çıkış
  const[tgDurum,setTgDurum]=useState(null);  // v5.40: Telegram bağlantı durumu (tg_durum)
  const[tgPanel,setTgPanel]=useState(false); // v5.40: şef paneli
  const[tgGizle,setTgGizle]=useState(()=>{try{return Number(localStorage.getItem("tg_banner_gizle")||0)>Date.now();}catch(e){return false;}});
  const[topInset,setTopInset]=useState(0);
  const hdrRef=useRef(null);
  // Görünüm: açık zemin, tema rengi, sistem yazı tipi, iOS güvenli alan
  useEffect(()=>{
    try{
      document.documentElement.style.background=C.bg;document.body.style.background=C.bg;
      let tm=document.querySelector('meta[name="theme-color"]');if(!tm){tm=document.createElement("meta");tm.name="theme-color";document.head.appendChild(tm);}tm.setAttribute("content",C.card);
      const vp=document.querySelector('meta[name="viewport"]');if(vp){const c=vp.getAttribute("content")||"";if(!/viewport-fit/.test(c))vp.setAttribute("content",c+", viewport-fit=cover");}
      if(!document.getElementById("ibb-base-css")){const st=document.createElement("style");st.id="ibb-base-css";st.textContent="input,textarea,select,button{font-family:inherit}::placeholder{color:#667085}";document.head.appendChild(st);}
    }catch(e){}
    const upd=()=>setTopInset(iosTopInset());
    const t=setTimeout(upd,60);
    window.addEventListener("resize",upd);window.addEventListener("orientationchange",upd);
    return()=>{clearTimeout(t);window.removeEventListener("resize",upd);window.removeEventListener("orientationchange",upd);};
  },[]);
  // Faults
  const[faults,setFaults]=useState([]);
  const[faultServices,setFaultServices]=useState([]);
  const[selFault,setSelFault]=useState(null);
  const[modNewFault,setModNewFault]=useState(false);
  const[faultForm,setFaultForm]=useState({title:"",location:"",description:"",detected_date:"",photos:[],services:[],fault_type:"service",material_needed:""});
  const[faultPhotoFiles,setFaultPhotoFiles]=useState([]);
  const[modAddService,setModAddService]=useState(false);
  const[serviceForm,setServiceForm]=useState({service_name:"",visit_date:"",notes:""});
  const[modEditFault,setModEditFault]=useState(null);
  const[showFaultDatePicker,setShowFaultDatePicker]=useState(false);
  const[showServiceDatePicker,setShowServiceDatePicker]=useState(false);
  const[inlineSvcIdx,setInlineSvcIdx]=useState(-1);
  const[showInlineSvcDatePicker,setShowInlineSvcDatePicker]=useState(false);
  const[faultTabSec,setFaultTab]=useState("jobs"),[pjAc,setPjAc]=useState(false); // v5.48: "İşler" günlük iş listesiyle açılır; iş açma formu kapalı durur
  const[shifts,setShifts]=useState([]);
  const[calTab,setCalTab]=useState("leave");
  const[shScope,setShScope]=useState("me");
  const[shDay,setShDay]=useState("");
  const[nbHedef,setNbHedef]=useState(null); // v5.50: nöbet atama penceresi {gun,tur,bolum,satir}
  const[nbTik,setNbTik]=useState(0);
  const[bugun,setBugun]=useState(todayStr());
  const[absFlags,setAbsFlags]=useState([]);
  const[devMeta,setDevMeta]=useState({bas:null,dus:null,sor:null});
  const[shMonths,setShMonths]=useState([]);   // v5.37: aylık çizelge durumu (taslak/onaylı)
  const[absSheet,setAbsSheet]=useState(null);
  const[absSrc,setAbsSrc]=useState(false);
  const[absCloseFor,setAbsCloseFor]=useState(null);
  const[absCloseNote,setAbsCloseNote]=useState("");
  const[nowTs,setNowTs]=useState(Date.now());
  // Stock/Inventory
  const[materials,setMaterials]=useState([]);
  const[stockMovements,setStockMovements]=useState([]);
  const[depoTab,setDepoTab]=useState("stock");
  const[matSearch,setMatSearch]=useState("");
  const[matCategory,setMatCategory]=useState("all");
  const[selMaterial,setSelMaterial]=useState(null);
  const[modNewMat,setModNewMat]=useState(false);
  const[matForm,setMatForm]=useState({name:"",category:"Sarf & Hırdavat",unit:"Adet",current_stock:0,min_stock:0,notes:""});
  const[modStockOut,setModStockOut]=useState(null);
  const[stockOutForm,setStockOutForm]=useState({quantity:"",purpose:"",location:""});
  const[modStockIn,setModStockIn]=useState(null);
  const[stockInForm,setStockInForm]=useState({quantity:"",notes:""});
  const[modBulkUpload,setModBulkUpload]=useState(false);
  const[bulkData,setBulkData]=useState([]);
  const[bulkParsed,setBulkParsed]=useState(false);
  const csvRef=useRef(null);
  // Depo envanteriyle birebir ayni olmali — filtre butonlari bu listeden uretiliyor,
  // burada olmayan bir kategori Depo ekraninda filtrelenemez.
  const MAT_CATS=["Metal Tesisat","PPRC Tesisat","Pimaş/Atık Su","Klima/Havalandırma","Sıhhi Tesisat","Sarf & Hırdavat","Boya/İnşaat","Diğer"];
  const MAT_UNITS=["Adet","Boy","Metre","Kg","Litre","Kutu","Kova","Torba","Tüp","Set","Rulo","Paket","Çift","Takım","Bidon"];
  const[deleteConfirm,setDeleteConfirm]=useState(null);
  const[editOT,setEditOT]=useState(null);
  const[showEditStartTP,setShowEditStartTP]=useState(false);
  const[showEditEndTP,setShowEditEndTP]=useState(false);
  const[leaveReason,setLeaveReason]=useState("");
  // Hourly leave
  const[hourlyMode,setHourlyMode]=useState(false);
  const[hourlyForm,setHourlyForm]=useState({date:"",startTime:"",endTime:"",reason:""});
  const[showHourlyDatePicker,setShowHourlyDatePicker]=useState(false);
  const[showHourlyStartTP,setShowHourlyStartTP]=useState(false);
  const[showHourlyEndTP,setShowHourlyEndTP]=useState(false);
  // Leave document photo
  const now=new Date();
  const[calY,setCalY]=useState(now.getFullYear());
  const[calM,setCalM]=useState(now.getMonth());
  const[calSel,setCalSel]=useState([]);
  const[calMode,setCalMode]=useState("view");
  const[leaveSource,setLeaveSource]=useState("overtime"); // 'overtime' or 'annual'
  const[calModId,setCalModId]=useState(null);
  const[expandedPast,setExpandedPast]=useState(null);
  const[leaveDocFile,setLeaveDocFile]=useState(null);
  const[pendingJobs,setPendingJobs]=useState([]);
  const[attendance,setAttendance]=useState([]);
  const[attPrev,setAttPrev]=useState([]);     // v5.37: dün gece nöbeti satırları (08:30 teyidi)
  const[gnSheet,setGnSheet]=useState(null);
  const PJ_BOS={title:"",desc:"",loc:"",pri:"normal",asgs:[],dept:"",mode:"auto",src:"app",req:""};
  const[pjForm,setPjForm]=useState(PJ_BOS);
  const[modDone,setModDone]=useState(null);
  const[modBekle,setModBekle]=useState(null);   // v5.45: ⏸️ beklemeye alma {j,asama,oneri,firmalar,ara,not,uyari}
  const[sayim,setSayim]=useState({yuk:false,veri:null,giris:{},ekstra:[],ekle:"",sonuc:null,fiyat:null,fiyatGiris:{}}); // v5.45: depo sayımı + fiyat
  const[memnunAcik,setMemnunAcik]=useState(null); // v5.45: 👎 nedeni açık olan iş
  const[memnunGizli,setMemnunGizli]=useState(()=>{const l=lsGet("ibb_memnun_gizli",[]);return Array.isArray(l)?l:[];});   // v5.39: işi kapatma (not + fotoğraf)
  const[modPaste,setModPaste]=useState(null); // v5.39: WhatsApp'tan yapıştır {txt, items}
  const[rapor,setRapor]=useState({acik:false,donem:"bu",veri:null,verim:null,yuk:false,bas:null,bit:null}); // v5.43: performans + verim
  const[vSec,setVSec]=useState(null);           // v5.43: verim listesinde açılan kişi
  const[modZorluk,setModZorluk]=useState(null); // v5.43: zorluk seçimi {j,z,tip,puan}
  const[zorOnay,setZorOnay]=useState(false);    // v5.43: şef zorluk onay listesi
  const[zorIsl,setZorIsl]=useState({});         // v5.43: hızlı onayda işlenen işler
  const[jobTypes,setJobTypes]=useState([]);     // v5.43: iş tipi kataloğu (job_types)
  const[benVerim,setBenVerim]=useState(null);   // v5.43: personelin kendi haftası {v,ts}
  const[otoDk,setOtoDk]=useState({acil:10,normal:60}); // v5.39: otomatik devir süreleri (app_meta)
  const[kapKural,setKapKural]=useState({foto:2,not:true}); // v5.46: kapanış kuralı (app_meta: kapanis_foto_min, kapanis_not_zorunlu)
  const[talepLink,setTalepLink]=useState(false);
  const[asgSel,setAsgSel]=useState([]);      // v5.38: Ata ekranında seçilenler (ilk = sorumlu)
  const[nightSel,setNightSel]=useState([]);  // v5.38: Geceye devirde seçilenler
  const[pushIds,setPushIds]=useState(null);  // v5.38: bildirimi açık olanlar (şef/yönetici görür)
  const[modAssign,setModAssign]=useState(null);
  const[jobTick,setJobTick]=useState(0);
  const[pjShowDone,setPjShowDone]=useState(false);
  const[elevators,setElevators]=useState([]);
  const[elevatorFaults,setElevatorFaults]=useState([]);
  const[evForm,setEvForm]=useState({elevator_id:"",desc:"",reset:true});
  // Ariza <-> depo baglantisi
  const[faultMaterials,setFaultMaterials]=useState([]);
  const[modAddFMat,setModAddFMat]=useState(null); // hangi ariza icin malzeme ekleniyor
  const[fmSearch,setFmSearch]=useState("");
  const[fmSel,setFmSel]=useState(null);
  const[fmQty,setFmQty]=useState("");
  // Bakim Takip
  const[maintPlans,setMaintPlans]=useState([]);
  const[maintLogs,setMaintLogs]=useState([]);
  const[mtView,setMtView]=useState("month"); // month | next | overdue | calendar
  const[modForm,setModForm]=useState(null),[bakimTik,setBakimTik]=useState(0); // v5.48: {plan,donem} cihaz formları
  const[mtAct,setMtAct]=useState(null); // {plan,period,mode:"done"|"skip"}
  const[mtForm,setMtForm]=useState({done_date:"",done_by:"",company:"",notes:""});
  const[showMtDP,setShowMtDP]=useState(false);
  const[modEditPlan,setModEditPlan]=useState(null);
  const[modNewPlan,setModNewPlan]=useState(false);
  const[nPlan,setNPlan]=useState({system_name:"",discipline:"mekanik",provider:"own",device_count:"",months:[],notes:""});
  // Gunduz/Gece is devri
  const[pjTab,setPjTab]=useState("day");
  const[modNightPick,setModNightPick]=useState(null); // devredilecek is

  useEffect(()=>{if(toast){const t=setTimeout(()=>setToast(null),3500);return()=>clearTimeout(t);}},[toast]);

  const fetchProfiles=useCallback(async()=>{try{const{data}=await supabase.from('profiles').select('*');if(Array.isArray(data))setProfilesState(data);}catch(e){console.error(e);}},[]);
  const fetchOvertimes=useCallback(async()=>{try{const{data}=await supabase.from('overtimes').select('*').order('work_date',{ascending:false});if(Array.isArray(data))setOvertimesState(data);}catch(e){console.error(e);}},[]);
  const fetchAdjs=useCallback(async()=>{try{const{data,error}=await supabase.from('mesai_duzeltme').select('*').order('created_at',{ascending:false});if(error||!Array.isArray(data))throw error||new Error("boş");setAdjs(data);setAdjErr(false);cacheSave({adjs:data});return data;}catch(e){console.error(e);setAdjErr(true);return null;}},[]);
  const fetchLeaves=useCallback(async()=>{try{const{data}=await supabase.from('leaves').select('*').order('created_at',{ascending:false});if(Array.isArray(data))setLeavesState(data);}catch(e){console.error(e);}},[]);
  const fetchFaults=useCallback(async()=>{try{const{data}=await supabase.from('faults').select('id,title,location,description,detected_date,fault_type,material_needed,status,building_id,created_by,resolved_date,created_at').order('detected_date',{ascending:false});if(Array.isArray(data))setFaults(data);}catch(e){console.error(e);}},[]);
  const fetchFaultServices=useCallback(async()=>{try{const{data}=await supabase.from('fault_services').select('*').order('visit_date',{ascending:false});if(Array.isArray(data))setFaultServices(data);}catch(e){console.error(e);}},[]);
  const fetchMaterials=useCallback(async()=>{try{const{data}=await supabase.from('materials').select('*').order('name');if(Array.isArray(data))setMaterials(data);}catch(e){console.error(e);}},[]);
  const fetchStockMovements=useCallback(async()=>{try{const{data}=await supabase.from('stock_movements').select('*').order('movement_date',{ascending:false});if(Array.isArray(data))setStockMovements(data);}catch(e){console.error(e);}},[]);
  const fetchBuildings=useCallback(async()=>{try{const{data}=await supabase.from('buildings').select('*').order('name');if(Array.isArray(data))setBuildings(data);}catch(e){console.error(e);}},[]);
  const fetchPendingJobs=useCallback(async()=>{try{
    let r=await supabase.from('pending_jobs').select('*').is('deleted_at',null).order('created_at',{ascending:false}).limit(300);
    if(r.error)r=await supabase.from('pending_jobs').select('*').order('created_at',{ascending:false}).limit(300);
    const data=r.data;if(Array.isArray(data)){setPendingJobs(data);cacheSave({pendingJobs:data});}}catch(e){console.error(e);}},[]);
  const fetchPushIds=useCallback(async()=>{try{const{data,error}=await supabase.rpc('push_durum');if(!error&&Array.isArray(data))setPushIds(data);}catch(e){}},[]);
  const fetchAttendance=useCallback(async()=>{try{const x=new Date();const ds=x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0");const{data}=await supabase.from('attendance').select('*').eq('att_date',ds);if(Array.isArray(data))setAttendance(data);
    const y=new Date(x.getFullYear(),x.getMonth(),x.getDate()-1);const dy=y.getFullYear()+"-"+String(y.getMonth()+1).padStart(2,"0")+"-"+String(y.getDate()).padStart(2,"0");
    const r2=await supabase.from('attendance').select('*').eq('att_date',dy).eq('shift','night');if(Array.isArray(r2.data))setAttPrev(r2.data);}catch(e){console.error(e);}},[]);
  const fetchElevators=useCallback(async()=>{try{const{data}=await supabase.from('elevators').select('*').order('sort');if(Array.isArray(data)){setElevators(data);cacheSave({elevators:data});}}catch(e){console.error(e);}},[]);
  const fetchElevatorFaults=useCallback(async()=>{try{const{data}=await supabase.from('elevator_faults').select('*').order('created_at',{ascending:false}).limit(200);if(Array.isArray(data)){setElevatorFaults(data);cacheSave({elevatorFaults:data});}}catch(e){console.error(e);}},[]);
  const fetchMaintPlans=useCallback(async()=>{try{const{data}=await supabase.from('maintenance_plans').select('*').order('provider').order('system_name');if(Array.isArray(data)){setMaintPlans(data);cacheSave({maintPlans:data});}}catch(e){console.error(e);}},[]);
  const fetchMaintLogs=useCallback(async()=>{try{const{data}=await supabase.from('maintenance_logs').select('*').order('period',{ascending:false}).limit(2000);if(Array.isArray(data)){setMaintLogs(data);cacheSave({maintLogs:data});}}catch(e){console.error(e);}},[]);
  // Cizelge: gecen ayin 1'inden itibaren — gecmis sisip onbellegi doldurmasin
  // Kayit disi devamsizlik kayitlari + sistem ayarlari (bos = kapali)
  const fetchAbsFlags=useCallback(async()=>{try{const{data}=await supabase.from('absence_flags').select('*').order('flag_date',{ascending:false}).limit(300);if(Array.isArray(data)){setAbsFlags(data);cacheSave({absFlags:data});}}catch(e){console.error(e);}},[]);
  const fetchDevMeta=useCallback(async()=>{try{const{data}=await supabase.from('app_meta').select('key,value').in('key',['devamsizlik_baslangic','devamsizlik_dusum_baslangic','yoklama_sorumlusu']);if(Array.isArray(data)){const g=k=>(data.find(r=>r.key===k)?.value)||null;setDevMeta({bas:g('devamsizlik_baslangic'),dus:g('devamsizlik_dusum_baslangic'),sor:g('yoklama_sorumlusu')});}}catch(e){}},[]);
  useEffect(()=>{if(session)fetchAttendance();},[bugun,session,fetchAttendance]);
  const fetchShiftMonths=useCallback(async()=>{try{const{data,error}=await supabase.from('shift_months').select('*');if(!error&&Array.isArray(data))setShMonths(data);}catch(e){}},[]);
  // Gece yarisini gecen oturumlarda "bugun" donup kalmasin
  useEffect(()=>{const c=()=>{const t=todayStr();setBugun(p=>p===t?p:t);};
    const iv=setInterval(c,60000);document.addEventListener("visibilitychange",c);
    return()=>{clearInterval(iv);document.removeEventListener("visibilitychange",c);};},[]);
  const fetchShifts=useCallback(async()=>{try{
    const n=new Date(),d0=new Date(n.getFullYear(),n.getMonth()-1,1);
    const fs=`${d0.getFullYear()}-${String(d0.getMonth()+1).padStart(2,"0")}-01`;
    const t0=todayStr(),son=shAddDays(t0,120);
    // PostgREST'in max_rows ayari 1000 olabilir — bu tablo 2800+ satir, o yuzden
    // limit'e guvenmeyip acikca sayfaliyoruz.
    const SAYFA=1000;let off=0,hepsi=[],p;
    for(let i=0;i<8;i++){
      const{data,error}=await supabase.from('shift_schedule')
        .select('id,personnel_id,shift_date,shift_type,source,original_personnel_id,note')
        .gte('shift_date',fs).lte('shift_date',son).order('shift_date').order('id').range(off,off+SAYFA-1);
      if(error)throw error;
      p=Array.isArray(data)?data:[];hepsi=hepsi.concat(p);
      if(p.length<SAYFA)break;
      off+=SAYFA;
    }
    setShifts(hepsi);
    // Onbellege sadece dar pencere — tum liste ~570 KB, localStorage kotasini patlatir
    const a=shAddDays(t0,-3),b=shAddDays(t0,10);
    cacheSave({shifts:hepsi.filter(s=>s.shift_date>=a&&s.shift_date<=b)});
  }catch(e){console.error(e);}},[]);
  const fetchFaultMaterials=useCallback(async()=>{try{const{data}=await supabase.from('fault_materials').select('*').order('created_at',{ascending:false}).limit(1000);if(Array.isArray(data)){setFaultMaterials(data);cacheSave({faultMaterials:data});}}catch(e){console.error(e);}},[]);

  // Silent refresh (no loading screen) for TOKEN_REFRESHED events
  const silentRefresh=useCallback(async(uid)=>{
    fetchAdjs();
    try{
      const r=await Promise.allSettled([
        supabase.from('profiles').select('*'),supabase.from('overtimes').select('*').order('work_date',{ascending:false}),
        supabase.from('leaves').select('*').order('created_at',{ascending:false}),supabase.from('buildings').select('*').order('name'),
        supabase.from('faults').select('id,title,location,description,detected_date,fault_type,material_needed,status,building_id,created_by,resolved_date,created_at').order('detected_date',{ascending:false}),supabase.from('fault_services').select('*').order('visit_date',{ascending:false}),
        supabase.from('materials').select('*').order('name'),
        supabase.from('stock_movements').select('*').order('movement_date',{ascending:false}).limit(200)
      ]);
      const profs=toArr(r[0].status==="fulfilled"?r[0].value:null);
      if(profs.length>0){
        setProfilesState(profs);setOvertimesState(toArr(r[1].status==="fulfilled"?r[1].value:null));
        setLeavesState(toArr(r[2].status==="fulfilled"?r[2].value:null));setBuildings(toArr(r[3].status==="fulfilled"?r[3].value:null));
        const fp=profs.find(p=>p.id===uid);if(fp){setProfile(fp);}
      }
      if(r[4].status==="fulfilled"){const d=toArr(r[4].value);if(d.length>0)setFaults(d);}
      if(r[5].status==="fulfilled"){const d=toArr(r[5].value);if(d.length>0)setFaultServices(d);}
      if(r[6].status==="fulfilled"){const d=toArr(r[6].value);if(d.length>0)setMaterials(d);}
      if(r[7].status==="fulfilled"){const d=toArr(r[7].value);if(d.length>0)setStockMovements(d);}
    }catch(e){console.error("silentRefresh err:",e);}
  },[]);

  const loadingRef=useRef(false);
  const loadData=useCallback(async(uid)=>{
    if(loadingRef.current)return;
    loadingRef.current=true;
    setLoading(true);setLoadError(null);
    // Önbellek varsa ekranı ANINDA doldur (arıza/depo/onay sayaçları dahil), ağ arkada tazeler
    const cc=cacheGet();
    if(cc&&Array.isArray(cc.profiles)&&cc.profiles.length>0){
      const cfp=cc.profiles.find(p=>p.id===uid);
      if(cfp){
        setProfilesState(cc.profiles);
        if(Array.isArray(cc.overtimes))setOvertimesState(cc.overtimes);
        if(Array.isArray(cc.adjs))setAdjs(cc.adjs);
        if(Array.isArray(cc.leaves))setLeavesState(cc.leaves);
        if(Array.isArray(cc.buildings))setBuildings(cc.buildings);
        if(Array.isArray(cc.faults))setFaults(cc.faults);
        if(Array.isArray(cc.faultServices))setFaultServices(cc.faultServices);
        if(Array.isArray(cc.materials))setMaterials(cc.materials);
        if(Array.isArray(cc.stockMovements))setStockMovements(cc.stockMovements);
        if(Array.isArray(cc.nobet))setNobetState(cc.nobet);
        if(Array.isArray(cc.pendingJobs))setPendingJobs(cc.pendingJobs);
        if(Array.isArray(cc.elevators))setElevators(cc.elevators);
        if(Array.isArray(cc.elevatorFaults))setElevatorFaults(cc.elevatorFaults);
        if(Array.isArray(cc.maintPlans))setMaintPlans(cc.maintPlans);
        if(Array.isArray(cc.maintLogs))setMaintLogs(cc.maintLogs);
        if(Array.isArray(cc.faultMaterials))setFaultMaterials(cc.faultMaterials);
        if(Array.isArray(cc.shifts))setShifts(cc.shifts);
        if(Array.isArray(cc.absFlags))setAbsFlags(cc.absFlags);
        setProfile(cfp);
        if(!selBuilding)setSelBuilding(cfp.building_id||cc.buildings?.[0]?.id||null);
        setLoading(false); // yükleme ekranı yok, taze veri arkada gelecek
      }
    }
    const safetyTimer=setTimeout(()=>{setLoading(false);loadingRef.current=false;},15000);
    const adjP=fetchAdjs(); // bakiye bununla tamamlanır: ekran açılmadan beklenir
    // Start BOTH groups simultaneously (before try block for correct scoping)
    const criticalP=Promise.allSettled([
      supabase.from('profiles').select('*'),
      supabase.from('overtimes').select('*').order('work_date',{ascending:false}),
      supabase.from('leaves').select('*').order('created_at',{ascending:false}),
      supabase.from('buildings').select('*').order('name')
    ]);
    const secondaryP=Promise.allSettled([
      supabase.from('faults').select('id,title,location,description,detected_date,fault_type,material_needed,status,building_id,created_by,resolved_date,created_at').order('detected_date',{ascending:false}),
      supabase.from('fault_services').select('*').order('visit_date',{ascending:false}),
      supabase.from('materials').select('*').order('name'),
      supabase.from('stock_movements').select('*').order('movement_date',{ascending:false}).limit(200),
      supabase.from('nobet_devir').select('*')
    ]);
    try{
      const r1=await criticalP;await adjP;
      const profs=toArr(r1[0].status==="fulfilled"?r1[0].value:null);
      setProfilesState(profs);
      setOvertimesState(toArr(r1[1].status==="fulfilled"?r1[1].value:null));
      setLeavesState(toArr(r1[2].status==="fulfilled"?r1[2].value:null));
      const blds=toArr(r1[3].status==="fulfilled"?r1[3].value:null);
      setBuildings(blds);
      const fp=profs.find(p=>p.id===uid);setProfile(fp||null);
      if(fp&&blds.length>0&&!selBuilding){setSelBuilding(fp.building_id||blds[0]?.id||null);}
      if(profs.length>0)cacheSave({profiles:profs,overtimes:toArr(r1[1].status==="fulfilled"?r1[1].value:null),leaves:toArr(r1[2].status==="fulfilled"?r1[2].value:null),buildings:blds});
      if(!fp&&!window.__RETRIED){
        window.__RETRIED=true;loadingRef.current=false;
        setTimeout(async()=>{try{await supabase.auth.refreshSession();}catch(e){}setTimeout(()=>{loadData(uid);},500);},1500);
      }
    }catch(err){setLoadError("Bağlantı hatası");}finally{clearTimeout(safetyTimer);setLoading(false);loadingRef.current=false;}
    // Secondary already running - just await results (no loading screen)
    try{
      const r2=await secondaryP;
      if(r2[0].status==="fulfilled"){const d=toArr(r2[0].value);if(d.length>0)setFaults(d);}
      if(r2[1].status==="fulfilled"){const d=toArr(r2[1].value);if(d.length>0)setFaultServices(d);}
      if(r2[2].status==="fulfilled"){const d=toArr(r2[2].value);if(d.length>0)setMaterials(d);}
      if(r2[3].status==="fulfilled"){const d=toArr(r2[3].value);if(d.length>0)setStockMovements(d);}
      if(r2[4].status==="fulfilled"){const d=toArr(r2[4].value);if(d.length>0)setNobetState(d);}
      cacheSave({faults:toArr(r2[0].status==="fulfilled"?r2[0].value:null),faultServices:toArr(r2[1].status==="fulfilled"?r2[1].value:null),materials:toArr(r2[2].status==="fulfilled"?r2[2].value:null),stockMovements:toArr(r2[3].status==="fulfilled"?r2[3].value:null),nobet:toArr(r2[4].status==="fulfilled"?r2[4].value:null)});
    }catch(e){}
  },[]);

  useEffect(()=>{
    let m=true,sub=null,initDone=false;
    window.__RETRIED=false;
    // 1) Explicit session check
    const init=async()=>{
      try{
        const{data,error}=await supabase.auth.getSession();
        if(!m)return;
        if(error){setLoading(false);return;}
        const s=data?.session||null;
        setSession(s);
        if(s?.user?.id){await loadData(s.user.id);initDone=true;}
        else{setLoading(false);}
      }catch(e){if(m){setLoading(false);}}
    };
    // 2) Auth state listener
    try{
      const{data}=supabase.auth.onAuthStateChange((event,s)=>{
        if(!m)return;
        setSession(s);
        if(event==='SIGNED_IN'&&s?.user?.id&&!initDone){loadData(s.user.id);}
        else if(event==='TOKEN_REFRESHED'&&s?.user?.id){silentRefresh(s.user.id);}
        else if(event==='SIGNED_OUT'){setProfile(null);setLoading(false);cacheClear();}
      });
      sub=data?.subscription;
    }catch(e){}
    init();
    return()=>{m=false;try{sub?.unsubscribe();}catch(e){}};
  },[loadData,silentRefresh]);

  const debRef=useRef({});
  const deb=(k,fn,ms=1500)=>{clearTimeout(debRef.current[k]);debRef.current[k]=setTimeout(fn,ms);};
  useEffect(()=>{
    if(!session)return;let subs=[],m=true;
    const s=async()=>{
      try{const c=await subscribeToChanges('overtimes',()=>{if(m)fetchOvertimes();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('leaves',()=>{if(m)fetchLeaves();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('profiles',()=>{if(m)fetchProfiles();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('faults',()=>{if(m)fetchFaults();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('fault_services',()=>{if(m)fetchFaultServices();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('materials',()=>{if(m)fetchMaterials();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('stock_movements',()=>{if(m){fetchStockMovements();fetchMaterials();}});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('pending_jobs',()=>{if(m)fetchPendingJobs();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('attendance',()=>{if(m)deb('att',()=>{if(m)fetchAttendance();},600);});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('elevators',()=>{if(m)fetchElevators();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('elevator_faults',()=>{if(m)fetchElevatorFaults();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('maintenance_plans',()=>{if(m)fetchMaintPlans();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('maintenance_logs',()=>{if(m)fetchMaintLogs();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('fault_materials',()=>{if(m)fetchFaultMaterials();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('shift_schedule',()=>{if(m)deb('sh',()=>{if(m)fetchShifts();});});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('absence_flags',()=>{if(m)fetchAbsFlags();});if(c)subs.push(c);}catch(e){}
      try{const c=await subscribeToChanges('shift_months',()=>{if(m)fetchShiftMonths();});if(c)subs.push(c);}catch(e){}
    };s();return()=>{m=false;Object.values(debRef.current).forEach(clearTimeout);debRef.current={};subs.forEach(s=>{try{s?.unsubscribe();}catch(e){}});};
  },[session,fetchOvertimes,fetchLeaves,fetchProfiles,fetchFaults,fetchFaultServices,fetchMaterials,fetchStockMovements,fetchPendingJobs,fetchAttendance]);

  useEffect(()=>{if(session){fetchPendingJobs();fetchAttendance();fetchElevators();fetchElevatorFaults();fetchMaintPlans();fetchMaintLogs();fetchFaultMaterials();fetchShifts();fetchAbsFlags();fetchDevMeta();fetchShiftMonths();}},[session,fetchPendingJobs,fetchAttendance,fetchElevators,fetchElevatorFaults,fetchMaintPlans,fetchMaintLogs,fetchFaultMaterials,fetchShifts,fetchAbsFlags,fetchDevMeta,fetchShiftMonths]);

  const isAdmin=profile?.user_role==="admin";
  const isChef=profile?.user_role==="chef";
  const isViewer=profile?.user_role==="viewer";
  const isPerso=profile?.user_role==="personnel";
  const isAmir=profile?.user_role==="amir";
  const faultTab=isAmir&&faultTabSec!=="asansor"?"active":faultTabSec;
  useEffect(()=>{if(isAmir&&page!=="faults")setPage("faults");},[isAmir,page]);
  const canSeeBothDepts=isAdmin||isViewer; // sef kendi departmanina kilitli; sadece admin/izleyici iki departmani gorur
  const deptOf=(pid)=>profiles.find(p=>p.id===pid)?.department||"mekanik";
  const canApprove=isAdmin||isChef;
  const canSwitchBuilding=isAdmin||isChef||isViewer;
  // O(1) profile lookup map
  const profileMap=useMemo(()=>{const m=new Map();profiles.forEach(p=>m.set(p.id,p));return m;},[profiles]);
  // Building-scoped data (memoized)
  const bProfiles=useMemo(()=>profiles.filter(p=>!selBuilding||p.building_id===selBuilding),[profiles,selBuilding]);
  const bOvertimes=useMemo(()=>overtimes.filter(o=>{const p=profileMap.get(o.personnel_id);return !selBuilding||p?.building_id===selBuilding;}),[overtimes,profileMap,selBuilding]);
  const bLeaves=useMemo(()=>leavesState.filter(l=>{const p=profileMap.get(l.personnel_id);return !selBuilding||p?.building_id===selBuilding;}),[leavesState,profileMap,selBuilding]);
  const bFaults=useMemo(()=>faults.filter(f=>!selBuilding||f.building_id===selBuilding),[faults,selBuilding]);
  const bPJobs=useMemo(()=>pendingJobs.filter(j=>!selBuilding||j.building_id===selBuilding),[pendingJobs,selBuilding]);
  // Süresi geçen iş emirleri (son süre sunucuda hesaplanır)
  const pjOverdue=useMemo(()=>bPJobs.filter(j=>j.status==="open"&&j.due_at&&new Date(j.due_at).getTime()<Date.now()),[bPJobs,jobTick]);
  // v5.38: işte yer alan = sorumlu, üstlenen ya da ekip üyesi
  const inJob=(j,id)=>!!id&&(j.assigned_to===id||j.claimed_by===id||(Array.isArray(j.team)&&j.team.includes(id)));
  const jobNames=j=>[j.assigned_to,...(Array.isArray(j.team)?j.team:[])].filter(Boolean).map(id=>getU(id)?.full_name||"?");
  // Bana atanan / üstlendiğim açık işler
  const jobMine=useMemo(()=>bPJobs.filter(j=>j.status==="open"&&profile&&inJob(j,profile.id)).sort(jobSort),[bPJobs,profile]);
  // Üstlenilmeyi bekleyen aciller: bana atanmış ya da birimime "ekip" olarak açılmış
  const jobAcilBekleyen=useMemo(()=>bPJobs.filter(j=>j.status==="open"&&j.priority==="acil"&&!j.claimed_by&&profile&&!isAmir
    &&(inJob(j,profile.id)||(!j.assigned_to&&(j.department||"mekanik")===(profile.department||"mekanik")
      &&(!j.claim_from||new Date(j.claim_from).getTime()<=Date.now())))),[bPJobs,profile,isAmir,jobTick]);
  // Son 7 gün ölçümü: zamanında kapanan / açılan
  const jobKpi=useMemo(()=>{const s=Date.now()-7*86400000,nw=Date.now();
    // Ölçülen: kapanmış ya da süresi dolmuş işler. Geceden aktarılan işte zincir tek iş sayılır (ilk kayıt hariç).
    const aktarilan=new Set(bPJobs.map(j=>j.carried_from).filter(Boolean));
    const son=bPJobs.filter(j=>j.due_at&&new Date(j.created_at).getTime()>=s&&!aktarilan.has(j.id)&&(j.status!=="open"||new Date(j.due_at).getTime()<nw));
    const k=p=>{const a=son.filter(j=>(j.priority||"normal")===p);const zam=a.filter(j=>j.status==="done"&&j.completed_at&&new Date(j.completed_at)<=new Date(j.due_at));return{n:a.length,zam:zam.length};};
    return{acil:k("acil"),normal:k("normal")};},[bPJobs,jobTick]);
  const evOpen=useMemo(()=>elevatorFaults.filter(f=>f.status!=="resolved"),[elevatorFaults]);
  const bMaterials=useMemo(()=>materials.filter(m=>!selBuilding||m.building_id===selBuilding),[materials,selBuilding]);
  const materialMap=useMemo(()=>{const m=new Map();materials.forEach(mt=>m.set(mt.id,mt));return m;},[materials]);
  const bStockMovements=useMemo(()=>stockMovements.filter(mv=>{const mat=materialMap.get(mv.material_id);return !selBuilding||mat?.building_id===selBuilding;}),[stockMovements,materialMap,selBuilding]);
  const curBuildingName=useMemo(()=>buildings.find(b=>b.id===selBuilding)?.short_name||"",[buildings,selBuilding]);

  // v5.47: kişi başına elle düzeltme toplamı (geri alınan sayılmaz). lh: izin etkisi, ot: çalışılan etkisi, pOT/pLH: ücreti ödenen
  const adjMap=useMemo(()=>{const m=new Map();const yr=String(new Date().getFullYear());(adjs||[]).forEach(a=>{if(a.geri_at)return;
    const x=m.get(a.personnel_id)||{lh:0,ot:0,otYil:0,pOT:0,pLH:0};const ms=Number(a.mesai_saat||0),iz=Number(a.izin_saat||0);x.lh+=iz;
    if(a.tur==="odendi"){x.pOT-=ms;x.pLH-=iz;}else{x.ot+=ms;if(String(a.created_at||"").startsWith(yr))x.otYil+=ms;}
    m.set(a.personnel_id,x);});return m;},[adjs]);
  const adjOf=pid=>adjMap.get(pid)||{lh:0,ot:0,otYil:0,pOT:0,pLH:0};
  const yuv1=x=>Math.round(x*10)/10;
  function getU(id){return profileMap.get(id);}
  // Building-scoped helpers (for dashboard/approvals - shows selected building's data)
  const isOTLeave=(l)=>!l.leave_source||l.leave_source==="overtime";
  const isAnnualLeave=(l)=>l.leave_source==="annual";
  function totLH(pid){return yuv1(bOvertimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+effLH(o),0)+adjOf(pid).lh);}
  function paidLH(pid){return yuv1(bOvertimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+Number(o.paid_leave_hours||0),0)+adjOf(pid).pLH);}
  function paidOTH(pid){return yuv1(bOvertimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+Number(o.paid_hours||0),0)+adjOf(pid).pOT);}
  function totUsedLV(pid){return bLeaves.filter(l=>l.personnel_id===pid&&isOTLeave(l)&&["approved","pending_chef","pending_manager"].includes(l.status)).reduce((s,l)=>s+(l.total_hours||0),0);}
  function remHours(pid){return Math.round((totLH(pid)-totUsedLV(pid))*10)/10;}
  function totOTH(pid){return yuv1(bOvertimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+Number(o.hours||0),0)+adjOf(pid).ot);}
  function remDays(pid){return Math.round((remHours(pid)/8)*10)/10;}
  function debtDays(pid){const r=remDays(pid);return r<0?Math.abs(r):0;}
  function pendCount(pid){return bOvertimes.filter(o=>o.personnel_id===pid&&["pending_chef","pending_manager"].includes(o.status)).length+bLeaves.filter(l=>l.personnel_id===pid&&["pending_chef","pending_manager"].includes(l.status)).length;}
  // Annual leave helpers
  function annualDays(pid){const p=getU(pid);return p?.annual_leave_days||14;}
  function annualUsed(pid){return bLeaves.filter(l=>l.personnel_id===pid&&isAnnualLeave(l)&&["approved","pending_chef","pending_manager"].includes(l.status)).reduce((s,l)=>{const d=Array.isArray(l.dates)?l.dates.length:0;return s+d;},0);}
  function annualRemaining(pid){return annualDays(pid)-annualUsed(pid);}
  // Global helpers (for user's own summary - always shows own data regardless of building)
  function myTotLH(pid){return yuv1(overtimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+effLH(o),0)+adjOf(pid).lh);}
  function myPaidLH(pid){return yuv1(overtimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+Number(o.paid_leave_hours||0),0)+adjOf(pid).pLH);}
  function myPaidOTH(pid){return yuv1(overtimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+Number(o.paid_hours||0),0)+adjOf(pid).pOT);}
  function myTotUsedLV(pid){return leavesState.filter(l=>l.personnel_id===pid&&isOTLeave(l)&&["approved","pending_chef","pending_manager"].includes(l.status)).reduce((s,l)=>s+(l.total_hours||0),0);}
  function myRemHours(pid){return Math.round((myTotLH(pid)-myTotUsedLV(pid))*10)/10;}
  function myTotOTH(pid){return yuv1(overtimes.filter(o=>o.personnel_id===pid&&o.status==="approved").reduce((s,o)=>s+Number(o.hours||0),0)+adjOf(pid).ot);}
  function yearlyOTH(pid){const yr=String(new Date().getFullYear());return yuv1(overtimes.filter(o=>o.personnel_id===pid&&o.status==="approved"&&(o.work_date||"").startsWith(yr)).reduce((s,o)=>s+Number(o.hours||0),0)+adjOf(pid).otYil);}
  function yearlyOTPct(pid){return Math.round((yearlyOTH(pid)/YEARLY_OT_LIMIT)*100);}
  function myRemDays(pid){return Math.round((myRemHours(pid)/8)*10)/10;}
  function myDebtDays(pid){const r=myRemDays(pid);return r<0?Math.abs(r):0;}
  function myAnnualDays(){return profile?.annual_leave_days||14;}
  function myAnnualUsed(){return leavesState.filter(l=>l.personnel_id===profile?.id&&isAnnualLeave(l)&&["approved","pending_chef","pending_manager"].includes(l.status)).reduce((s,l)=>{const d=Array.isArray(l.dates)?l.dates.length:0;return s+d;},0);}
  function myAnnualRemaining(){return myAnnualDays()-myAnnualUsed();}

  async function doLogin(){setLoginErr("");try{const{error}=await signIn(login.email,login.password);if(error)setLoginErr("Giriş başarısız: "+error.message);}catch(e){setLoginErr("Bağlantı hatası");}}
  async function doLogout(){try{await signOut();}catch(e){}setProfile(null);setPage("dashboard");setSelPerson(null);}
  async function doApproveOT(id,lvl){try{const up=lvl==="chef"?{approved_by_chef:true,status:"pending_manager"}:{approved_by_chef:true,approved_by_manager:true,status:"approved"};const{error}=await updateOvertime(id,lvl==="chef"?up:{...up,reviewed_at:isAdmin?new Date().toISOString():undefined});if(error)throw error;await fetchOvertimes();setToast("✓ Mesai onaylandı");}catch(e){setToast("Hata: "+e?.message);}}
  async function doRejectOT(id){try{const{error}=await updateOvertime(id,{status:"rejected"});if(error)throw error;await fetchOvertimes();setToast("Reddedildi");}catch(e){setToast("Hata: "+e?.message);}}
  async function doApproveLV(id,lvl){try{const up=lvl==="chef"?{approved_by_chef:true,status:"pending_manager"}:{approved_by_chef:true,approved_by_manager:true,status:"approved"};const{error}=await updateLeave(id,up);if(error)throw error;await fetchLeaves();fetchAbsFlags();setToast("✓ İzin onaylandı");}catch(e){setToast("Hata: "+e?.message);}}
  async function doRejectLV(id){try{const{error}=await updateLeave(id,{status:"rejected"});if(error)throw error;await fetchLeaves();fetchAbsFlags();setToast("Reddedildi");}catch(e){setToast("Hata: "+e?.message);}}

  async function doDeleteOT(id){
    setSubmitting(true);
    try{const{error}=await supabase.from('overtimes').delete().eq('id',id);if(error)throw error;await fetchOvertimes();setDeleteConfirm(null);setSelOT(null);setToast("Mesai kaydı silindi");}
    catch(e){setToast("Silinemedi: "+(e?.message||"Hata"));}
    setSubmitting(false);
  }

  async function doDeleteLV(id){
    setSubmitting(true);
    try{const{error}=await supabase.from('leaves').delete().eq('id',id);if(error)throw error;await fetchLeaves();fetchAbsFlags();setDeleteConfirm(null);setSelLV(null);setToast("🗑 İzin talebi silindi");}
    catch(e){setToast("Silinemedi: "+(e?.message||"Hata"));}
    setSubmitting(false);
  }

  async function doEditOT(){
    if(!editOT)return;
    const chk=otCheck(selOT?.work_date,editOT.start_time,editOT.end_time,editOT.ot_type);
    if(chk.errs.length){setToast("⚠ "+chk.errs[0]);return;}
    const hours=chk.hours;
    if(hours<=0){setToast("⚠ Geçerli saat girin");return;}
    setSubmitting(true);
    try{
      const{error}=await updateOvertime(editOT.id,{start_time:editOT.start_time,end_time:editOT.end_time,hours,leave_hours:calcLH(hours),reviewed_at:new Date().toISOString()});
      if(error)throw error;
      await fetchOvertimes();
      setSelOT({...selOT,start_time:editOT.start_time,end_time:editOT.end_time,hours,leave_hours:calcLH(hours)});
      setEditOT(null);
      setToast(`✓ Mesai düzeltildi: ${hours} sa → ${calcLH(hours)} sa izin`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function submitOT(){
    const currentDesc=descRef.current?descRef.current.value:otForm.desc;
    const errors=[];
    if(!otForm.date)errors.push("Tarih seçilmedi");
    if(!otForm.startTime||!otForm.endTime)errors.push("Saat bilgisi eksik");
    const chk=otCheck(otForm.date,otForm.startTime,otForm.endTime,otForm.otType,otNextFree(profile?.id,otForm.date));
    const hours=chk.hours;
    chk.errs.forEach(e=>errors.push(e));
    if(chk.late)errors.push(OT_LATE_MSG);
    if(!chk.errs.length&&otForm.startTime&&otForm.endTime&&hours<=0)errors.push(otForm.otType==="daytime"?"Geçerli saat aralığı girin":"Mesai 17:00 sonrası olmalı");
    if(!chk.errs.length&&!chk.late&&chk.long&&!otForm.longOk)errors.push(`${fNum(hours)} saatlik mesai: 12 saati aştığı için saatlerin doğru olduğunu onayla`);
    if(!currentDesc||currentDesc.trim().length<20)errors.push("Açıklama zorunlu (min 20 karakter)");
    if(errors.length){setOtErrors(errors);return;}
    setSubmitting(true);
    try{
      await supabase.from('overtimes').insert({personnel_id:profile.id,work_date:otForm.date,start_time:otForm.startTime,end_time:otForm.endTime,hours,leave_hours:calcLH(hours),overtime_type:otForm.otType||"evening",description:currentDesc.trim(),status:isChef?"pending_manager":"pending_chef",approved_by_chef:isChef}).throwOnError();
      await fetchOvertimes();
      setOtForm({date:"",startTime:"17:00",endTime:"",otType:"evening",desc:"",longOk:false});
      setOtErrors([]);setModNewOT(false);
      setToast(`${hours} sa mesai, ${calcLH(hours)} sa izin hakkı onaya gönderildi`);
    }catch(e){setToast("Gönderim hatası: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function uploadLeaveDoc(file){
    const ext=((file.name||"").split(".").pop()||"jpg").toLowerCase();
    const rawUpload=async()=>{
      const safeExt=/^[a-z0-9]{2,5}$/.test(ext)?ext:"jpg";
      const path=`${profile.id}/${Date.now()}.${safeExt}`;
      const{error}=await supabase.storage.from("leave-docs").upload(path,file,{contentType:file.type||"application/octet-stream"});
      if(error)throw new Error("Yükleme reddedildi: "+(error.message||error));
      return supabase.storage.from("leave-docs").getPublicUrl(path).data.publicUrl;
    };
    let url;
    try{
      url=URL.createObjectURL(file);
      const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error("decode"));i.src=url;setTimeout(()=>rej(new Error("timeout")),9000);});
      const iw=img.naturalWidth||img.width||1,ih=img.naturalHeight||img.height||1;
      const max=1400,sc=Math.min(1,max/Math.max(iw,ih));
      const w=Math.max(1,Math.round(iw*sc)),h=Math.max(1,Math.round(ih*sc));
      const cv=document.createElement("canvas");cv.width=w;cv.height=h;
      cv.getContext("2d").drawImage(img,0,0,w,h);
      const blob=await new Promise(r=>cv.toBlob(r,"image/jpeg",0.75));
      try{URL.revokeObjectURL(url);}catch(_){}
      if(!blob||blob.size<1024)return await rawUpload();
      const path=`${profile.id}/${Date.now()}.jpg`;
      const{error}=await supabase.storage.from("leave-docs").upload(path,blob,{contentType:"image/jpeg"});
      if(error)return await rawUpload();
      return supabase.storage.from("leave-docs").getPublicUrl(path).data.publicUrl;
    }catch(e){
      if(url){try{URL.revokeObjectURL(url);}catch(_){}}
      return await rawUpload();
    }
  }
  const docUploadRow=()=>(
    <div style={{background:C.card,border:`1px dashed ${leaveDocFile?C.green:C.orange}`,borderRadius:10,padding:10,marginBottom:10}}>
      <div style={{fontSize:12,fontWeight:700,color:leaveDocFile?C.green:C.orange,marginBottom:6}}>{leaveDocFile?"📄 İzin formu yüklendi ✓":"📄 İzin Formu (ZORUNLU)"}</div>
      {!leaveDocFile&&<div style={{fontSize:11,color:C.dim,marginBottom:8}}>Kağıt izin formunu doldurup imzalayın, fotoğrafını çekip buraya yükleyin. Formsuz talep gönderilemez.</div>}
      <div style={{display:"flex",gap:8,alignItems:"center"}}>
        <label style={{...S.btnS(C.blueD,C.blue),cursor:"pointer"}}>{leaveDocFile?"Değiştir":"📷 Fotoğraf Yükle / Çek"}<input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{const f=e.target.files&&e.target.files[0];if(f)setLeaveDocFile(f);e.target.value="";}}/></label>
        {leaveDocFile&&<span style={{fontSize:11,color:C.dim,flex:1,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{leaveDocFile.name}</span>}
        {leaveDocFile&&<button style={S.btnS(C.redD,C.red)} onClick={()=>setLeaveDocFile(null)}>✕</button>}
      </div>
    </div>);
  // ═══ Bakim Takip aksiyonlari ═══
  async function mtUpsert(plan,period,patch){
    if(!selBuilding){setToast("⚠ Bina seçili değil");return false;}
    setSubmitting(true);
    try{
      const{error}=await supabase.from("maintenance_logs").upsert(Object.assign({
        plan_id:plan.id,building_id:selBuilding,period,created_by:profile.id,updated_at:new Date().toISOString()
      },patch),{onConflict:"plan_id,building_id,period"});
      if(error)throw error;
      await fetchMaintLogs();setSubmitting(false);return true;
    }catch(e){setToast("Hata: "+(e?.message||""));setSubmitting(false);return false;}
  }
  function mtOpenDone(plan,period){
    const lg=maintLogs.find(l=>l.plan_id===plan.id&&l.building_id===selBuilding&&l.period===period);
    const keepNote=lg&&lg.status!=="skipped"?(lg.notes||""):"";
    setMtForm({done_date:lg?.done_date||todayStr(),done_by:lg?.done_by||(plan.provider==="own"?profile.id:""),company:lg?.company||"",notes:keepNote});
    setMtAct({plan,period});
  }
  async function mtSubmitDone(){
    if(!mtAct)return;
    const plan=mtAct.plan,period=mtAct.period;
    if(!mtForm.done_date){setToast("⚠ Tarih zorunlu");return;}
    if(plan.provider==="own"&&!mtForm.done_by){setToast("⚠ Yapan kişiyi seçin");return;}
    if(plan.provider==="external"&&!String(mtForm.company).trim()){setToast("⚠ Firma adı zorunlu");return;}
    const ok=await mtUpsert(plan,period,{status:"done",done_date:mtForm.done_date,
      done_by:plan.provider==="own"?mtForm.done_by:null,
      company:plan.provider==="external"?String(mtForm.company).trim():null,
      notes:String(mtForm.notes||"").trim()||null});
    if(ok){setMtAct(null);setToast("✓ Bakım tamamlandı");}
  }
  async function mtSkip(plan,period){
    const r=window.prompt("Bu bakım neden atlanıyor? (zorunlu, min 5 karakter)");
    if(r===null)return;
    if(String(r).trim().length<5){setToast("⚠ Sebep en az 5 karakter olmalı");return;}
    if(await mtUpsert(plan,period,{status:"skipped",notes:String(r).trim(),done_date:null,done_by:null,company:null})){
      const j=pendingJobs.find(x=>x.bakim_plan===plan.id&&x.bakim_donem===period&&x.status==="open"&&!x.deleted_at);
      if(j){try{await supabase.rpc("job_delete",{p_id:j.id,p_reason:"Bakım atlandı: "+String(r).trim()});await fetchPendingJobs();}catch(e){}}
      setToast("⏭ Atlandı"+(j?", iş emri de kaldırıldı":""));}
  }
  async function addPlan(){
    const nm=String(nPlan.system_name||"").trim();
    if(nm.length<3){setToast("⚠ Sistem adı en az 3 karakter");return;}
    if(nPlan.months.length===0){setToast("⚠ En az bir ay seçin");return;}
    setSubmitting(true);
    try{
      const dc=nPlan.device_count===""?null:Number(nPlan.device_count);
      const{data:yeniPlan,error}=await supabase.from("maintenance_plans").insert({
        system_name:nm,discipline:nPlan.discipline,provider:nPlan.provider,
        yearly_count:nPlan.months.length,device_count:Number.isFinite(dc)?dc:null,
        months:nPlan.months.slice().sort(),notes:String(nPlan.notes||"").trim()||null,active:true
      }).select().single();
      if(error)throw error;
      await fetchMaintPlans();setModNewPlan(false);if(yeniPlan)setModEditPlan(yeniPlan); // gün ve cihaz listesi hemen girilsin
      setNPlan({system_name:"",discipline:"mekanik",provider:"own",device_count:"",months:[],notes:""});
      setToast("✓ Plan eklendi, şimdi günü ve cihazları gir");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  // ═══ Gunduz/Gece is devri aksiyonlari ═══
  function pjOpenNightPick(job){
    if(nightCrew.length===0){setToast("⚠ Bu gece nöbetçi yazılmamış. Takvim → Vardiya → Tüm ekip'ten kişi ata");return;}
    setNightSel([]);setModNightPick(job);
  }
  async function pjToNight(job,sel){
    if(!Array.isArray(sel)||sel.length===0){setToast("⚠ En az bir kişi seç");return;}
    setSubmitting(true);
    try{
      const up={shift:"night",assigned_to:sel[0],team:sel.slice(1),job_date:nightDateStr()};
      if(job.claimed_by&&!sel.includes(job.claimed_by)){up.claimed_by=null;up.claimed_at=null;}
      const{data,error}=await supabase.from("pending_jobs").update(up).eq("id",job.id).select().maybeSingle();
      if(error)throw error;
      await fetchPendingJobs();setModNightPick(null);setPjTab("night");setToast("🌙 Geceye devredildi"+(data?.due_at?` — son: ${fDue(data.due_at)}`:""));
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function pjNotDone(j){
    const r=window.prompt("Neden yapılamadı? (zorunlu, min 10 karakter)");
    if(r===null)return;
    if(String(r).trim().length<10){setToast("⚠ Sebep en az 10 karakter olmalı");return;}
    setSubmitting(true);
    try{
      const{error}=await supabase.from("pending_jobs").update({status:"not_done",not_done_reason:String(r).trim()}).eq("id",j.id);
      if(error)throw error;
      await fetchPendingJobs();setToast("✗ Yapılamadı — sabah 08:00'den sonra gündüz listesine aktarılır");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  // ═══ Yoklama: yok + sebep (sef/yonetici) ═══
  async function markAbsent(u,reason,src){
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("attendance_absent",{p_pid:u.id,p_reason:reason,p_leave_source:src||null});
      if(error)throw error;
      if(!data?.ok){setToast("⚠ "+(data?.hata||"İşlem yapılamadı"));setSubmitting(false);return;}
      setAbsSheet(null);setAbsSrc(false);
      await Promise.all([fetchAttendance(),fetchAbsFlags(),data.leave_id?fetchLeaves():null]);
      setToast(reason==="sozlu_izin"?`🗣 ${u.full_name} için izin kaydı oluşturuldu`
        :data.flag?`⏳ ${u.full_name} bilgilendirildi — 48 saat süresi başladı`
        :`❌ ${u.full_name} yok olarak işaretlendi`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function closeAbsFlag(f){
    if(absCloseNote.trim().length<5){setToast("⚠ Kısa bir açıklama yaz (en az 5 karakter)");return;}
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("absence_flag_close",{p_id:f.id,p_note:absCloseNote.trim()});
      if(error)throw error;
      if(!data?.ok){setToast("⚠ "+(data?.hata||"İşlem yapılamadı"));setSubmitting(false);return;}
      setAbsCloseFor(null);setAbsCloseNote("");
      await Promise.all([fetchAbsFlags(),fetchLeaves()]);
      setToast(data.islem==="geri_alindi"?"🟢 Düşüm geri alındı, 8 saat iade edildi":"✓ Kayıt kapatıldı");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // Kayit disi gun icin izin ekranini o tarih secili acar
  function openLeaveFor(ds){
    const[y,m]=String(ds).split("-").map(Number);
    setShowNotifs(false);setPage("calendar");setCalTab("leave");setLeaveSource("overtime");setHourlyMode(false);
    setCalModId(null);setCalY(y);setCalM(m-1);setCalMode("select");setCalSel([ds]);setLeaveReason("");
  }

  // ═══ Haftalik degerlendirme aksiyonu ═══
  async function submitReview(f,durum){
    if(!canReview){setToast("⚠ Değerlendirme yetkiniz yok");return;}
    setSubmitting(true);
    try{
      const upd={review_status:durum,reviewed_at:new Date().toISOString(),reviewed_by:profile.id};
      // "Çözüldü" ayni zamanda arizayi kapatir
      if(durum==="resolved"){upd.status="resolved";upd.resolved_date=todayStr();}
      const{error}=await supabase.from("faults").update(upd).eq("id",f.id);
      if(error)throw error;
      await fetchFaults();
      setToast(durum==="resolved"?"✅ Arıza çözüldü olarak kapatıldı":
               durum==="waiting_service"?"🔧 Servis bekliyor olarak işaretlendi":"📋 Devam ediyor olarak işaretlendi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  // ═══ Ariza malzeme aksiyonlari ═══
  // Amir salt-gorur; viewer olsa bile is yoneticisi isaretliyse saha personelidir, cikis yapabilir
  const canIssueStock=(isAdmin||isChef||!!profile?.job_manager)&&!isAmir;

  async function addFaultMaterial(){
    if(!modAddFMat){return;}
    const q=Number(String(fmQty).trim().replace(/\s/g,"").replace(/,/g,"."));
    if(!fmSel){setToast("⚠ Depodan malzeme seçin");return;}
    if(!Number.isFinite(q)||q<=0){setToast("⚠ Geçerli miktar girin");return;}
    const zaten=faultMaterials.find(x=>x.fault_id===modAddFMat.id&&x.material_id===fmSel.id&&x.status!=="cancelled");
    if(zaten){setToast("⚠ Bu malzeme bu arızaya zaten eklenmiş");return;}
    setSubmitting(true);
    try{
      const{error}=await supabase.from("fault_materials").insert({
        fault_id:modAddFMat.id, material_id:fmSel.id, material_name:fmSel.name,
        unit:fmSel.unit||"Adet", quantity:q, status:"needed", created_by:profile.id});
      if(error)throw error;
      await fetchFaultMaterials();
      setModAddFMat(null);setFmSel(null);setFmQty("");setFmSearch("");
      setToast("🧰 Malzeme ihtiyacı eklendi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function issueFaultMaterial(fm){
    if(!canIssueStock){setToast("⚠ Stok çıkışı için yetkiniz yok");return;}
    setSubmitting(true);
    try{
      // Stok dusurme + hareket yazma + isaretleme tek islemde (fm_issue), yaris kosulu olmasin
      const{data,error}=await supabase.rpc("fm_issue",{p_fm:fm.id,p_user:profile.id});
      if(error)throw error;
      if(data&&data.ok===false){setToast("⚠ "+(data.hata||"Çıkış yapılamadı"));}
      else{setToast("📤 Depodan çıkış yapıldı — kalan "+(data?.kalan??"?"));}
      await Promise.all([fetchFaultMaterials(),fetchMaterials(),fetchStockMovements()]);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function requestFaultMaterial(fm){
    setSubmitting(true);
    try{
      const{error}=await supabase.from("fault_materials").update({status:"requested"}).eq("id",fm.id);
      if(error)throw error;
      await fetchFaultMaterials();setToast("🛒 Talep listesine eklendi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function cancelFaultMaterial(fm){
    setSubmitting(true);
    try{
      const{error}=await supabase.from("fault_materials").update({status:"cancelled"}).eq("id",fm.id);
      if(error)throw error;
      await fetchFaultMaterials();setToast("Kaldırıldı");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function addPendingJob(){
    const t=pjForm.title.trim();
    if(t.length<5){setToast("⚠ İş başlığı yazın (min 5 karakter)");return;}
    const pri=pjForm.pri==="acil"?"acil":"normal";
    const dept=isAdmin?(pjForm.dept||profile.department||"mekanik"):(profile.department||"mekanik");
    const gece=pri==="acil"&&jobDuePreview(pri).getHours()===8;
    const asgs=Array.isArray(pjForm.asgs)?pjForm.asgs:[];
    if(asgs.some(id=>!(gece?nightCrew:dayCrew).some(u=>u.id===id))){
      setPjForm({...pjForm,asgs:[]});setToast(`⚠ Seçtiğin kişilerden biri bu vardiyada değil (iş ${gece?"geceye":"gündüze"} düştü) — tekrar seç`);return;}
    setSubmitting(true);
    try{
      const{data,error}=await supabase.from("pending_jobs").insert({building_id:selBuilding||profile.building_id,title:t,
        description:pjForm.desc.trim(),location:pjForm.loc.trim()||null,priority:pri,department:dept,
        assigned_to:asgs[0]||null,team:asgs.slice(1),created_by:profile.id,shift:"day",job_date:todayStr(),
        assign_mode:asgs.length>0?"manual":(pjForm.mode==="team"?"team":"auto"),source:pjForm.src==="paste"?"paste":"app",
        requester:(pjForm.req||"").trim()||null}).select().single();
      if(error)throw error;
      setPjForm(PJ_BOS);setPjAc(false);await fetchPendingJobs();
      setPjTab(data?.shift==="night"?"night":"day");
      setToast(`${pri==="acil"?"🔴 Acil iş emri":"🟡 İş emri"} açıldı${asgs.length>1?` (${asgs.length} kişi)`:""}${data?.assign_mode==="auto"&&data?.assigned_to?` — 🤖 ${getU(data.assigned_to)?.full_name||""} atandı`:data?.assign_mode==="team"&&asgs.length===0&&pjForm.mode!=="team"?" — vardiyada uygun kimse yok, ekip işi oldu":""} · son: ${fDue(data?.due_at)}`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // v5.46: kapanış kuralı sunucudaki ayardan okunur (meta_int ile aynı okuma); ayar değişirse ekran da değişir
  function kapKuralYukle(){
    supabase.from('app_meta').select('key,value').in('key',['kapanis_foto_min','kapanis_not_zorunlu']).then(({data})=>{
      if(!Array.isArray(data))return;
      const say=(k,d)=>{const s=(data.find(x=>x.key===k)||{}).value;return typeof s==="string"&&/^\d{1,4}$/.test(s)?parseInt(s,10):d;};
      setKapKural({foto:Math.max(1,say('kapanis_foto_min',2)),not:say('kapanis_not_zorunlu',1)===1});},()=>{});
  }
  function completePendingJob(j){
    if(j.is_tipi==="stok_sayim"){setPage("depo");setDepoTab("sayim");setToast("📦 Sayımı buradan gir — kaydedince iş kendiliğinden kapanır");return;}
    setModDone({j,note:"",fotolar:[],secim:{},oneri:null,ara:"",sure:null,sureSor:sureSorulur(j,pendingJobs,profile?.id),fotosuz:null});
    kapKuralYukle();
    (async()=>{try{const{data}=await supabase.rpc("app_kapanis_onerileri",{p_job:j.id});
      const sec={};(data?.secili||[]).forEach(x=>{sec[x.id]=x.sarf?{sarf:true}:{adet:Math.max(1,Number(x.adet)||1)};});
      // v5.52: Telegram grubunda bu işe atılan fotoğraflar ve ustanın yazısı hazır gelir; kapatan yeniden yüklemez
      const gf=(Array.isArray(data?.fotolar)?data.fotolar:[]).filter(x=>x&&/^https:\/\//.test(x.url||"")).map((x,i)=>({id:"g"+i,durum:"tamam",url:x.url,onizleme:x.url,grup:x.kim||"grup"}));
      const yazi=typeof data?.yazi==="string"?data.yazi.trim():"";
      setModDone(m=>m&&m.j.id===j.id?{...m,oneri:data?.ok?(data.oneriler||[]):[],secim:Object.keys(m.secim||{}).length?m.secim:sec,fotolar:[...gf,...m.fotolar].slice(0,8),grupYazi:yazi,note:m.note||yazi}:m);
    }catch(e){setModDone(m=>m&&m.j.id===j.id?{...m,oneri:[]}:m);}})();
  }
  // v5.45: fotoğraflar seçilir seçilmez arka planda yüklenir; kapat'a basınca beklenmez
  function kapanisFotoEkle(fl){
    const j=modDone?.j;if(!j||!fl||!fl.length)return;
    const dosyalar=[...fl].slice(0,8);
    const yeni=dosyalar.map(f=>({id:Math.random().toString(36).slice(2),durum:"yukleniyor",url:null,onizleme:(()=>{try{return URL.createObjectURL(f);}catch(e){return null;}})()}));
    setModDone(m=>m?{...m,fotolar:[...m.fotolar,...yeni].slice(0,8)}:m);
    yeni.forEach((y,i)=>{uploadJobPhoto(dosyalar[i],j.id).then(
      url=>setModDone(m=>m?{...m,fotolar:m.fotolar.map(x=>x.id===y.id?{...x,durum:"tamam",url}:x)}:m),
      e=>setModDone(m=>m?{...m,fotolar:m.fotolar.map(x=>x.id===y.id?{...x,durum:"hata",hata:e?.message||"Yüklenemedi"}:x)}:m));});
  }
  // v5.39: bitiş fotoğrafı (küçültülür; çözülemeyen biçimde dosya olduğu gibi yüklenir)
  async function uploadJobPhoto(file,jobId,maks=1400){
    let body=file,url;
    try{url=URL.createObjectURL(file);
      const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error("decode"));i.src=url;setTimeout(()=>rej(new Error("timeout")),9000);});
      const iw=img.naturalWidth||img.width||1,ih=img.naturalHeight||img.height||1,sc=Math.min(1,maks/Math.max(iw,ih));
      const cv=document.createElement("canvas");cv.width=Math.max(1,Math.round(iw*sc));cv.height=Math.max(1,Math.round(ih*sc));
      cv.getContext("2d").drawImage(img,0,0,cv.width,cv.height);
      const blob=await new Promise(r=>cv.toBlob(r,"image/jpeg",0.75));
      if(blob&&blob.size>1024)body=blob;
    }catch(e){}finally{if(url){try{URL.revokeObjectURL(url);}catch(_){}}}
    const ext=body===file?(((file.name||"").split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,5)||"jpg"):"jpg";
    const path=`jobs/${jobId}/${Date.now()}.${ext}`;
    const{error}=await supabase.storage.from("photos").upload(path,body,{contentType:body.type||"image/jpeg"});
    if(error)throw new Error("Fotoğraf yüklenemedi: "+(error.message||error));
    return supabase.storage.from("photos").getPublicUrl(path).data.publicUrl;
  }
  async function submitDone(){
    const md=modDone;if(!md?.j)return;const j=md.j;
    if(md.fotolar.some(f=>f.durum==="yukleniyor")){setToast("📷 Fotoğraf yükleniyor, birkaç saniye…");return;}
    const urls=md.fotolar.filter(f=>f.durum==="tamam"&&f.url).map(f=>f.url);
    const fotosuz=urls.length===0&&(isAdmin||isChef)&&String(md.fotosuz||"").trim().length>=5; // v5.48: eski işe uydurma fotoğraf konmasın
    if(urls.length===0&&!fotosuz){setToast("📷 En az 1 fotoğraf çek");return;}
    if(!(isAdmin||isChef)){ // v5.46: rapor şartı (2 fotoğraf + açıklama) — sunucu da aynısını denetler; arıza fotoğrafı sayılır
      const gerek=Math.max(1,Math.max(1,kapKural.foto)-(/^https:\/\//.test(j.request_photo||"")?1:0));
      if(urls.length<gerek){setToast(`📷 ${gerek-urls.length} fotoğraf daha çek — rapora işin önceki ve bitmiş hali giriyor`);return;}
      if(kapKural.not&&!kapNotGecerli(md.note)){setToast("✍️ Ne yapıldığını yaz — örn. \"Sifon contası değiştirildi\". Rapora girecek.");return;}
    }
    const malz=Object.entries(md.secim||{}).filter(([,v])=>v&&(v.sarf||Number(v.adet)>0)).map(([id,v])=>v.sarf?{id}:{id,adet:Number(v.adet)||1});
    setSubmitting(true);
    try{
      const p_sure=md.sureSor&&md.sure?md.sure:null,p_not=(md.note||"").trim();
      const{data,error}=fotosuz?await supabase.rpc("app_kapat_fotosuz",{p_job:j.id,p_malzeme:malz,p_not,p_sure,p_neden:md.fotosuz.trim()}):await supabase.rpc("app_kapat_sure",{p_job:j.id,p_fotolar:urls,p_malzeme:malz,p_not,p_sure});
      if(error)throw error;
      if(!data?.ok){setToast("⚠ "+(data?.hata||"Kapatılamadı"));}
      else{
        md.fotolar.forEach(f=>{if(f.onizleme){try{URL.revokeObjectURL(f.onizleme);}catch(e){}}});
        setModDone(null);
        await Promise.all([fetchPendingJobs(),malz.length?fetchMaterials():null,malz.length?fetchStockMovements():null]);
        const dusen=(Array.isArray(data.stok)?data.stok:[]).filter(x=>!x.sarf).map(x=>`${x.ad} ×${sayi(x.adet)} (kalan ${sayi(x.kalan)})`).join(", ");
        const gec=j.due_at&&Date.now()>new Date(j.due_at).getTime();
        setToast(`✅ ${data.is_no?"#"+data.is_no+" ":""}kapandı${gec?" (süre aşımıyla)":""}${dusen?" · stoktan düştü: "+dusen:""}`);
      }
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // v5.45: ⏸️ Bekliyor / ▶️ Devam (Telegram'daki akışın aynısı)
  function openBekle(j){
    setModBekle({j,asama:"neden",oneri:null,firmalar:null,ara:"",not:"",uyari:null});
    (async()=>{try{const{data}=await supabase.rpc("app_bekle_onerileri",{p_job:j.id});
      setModBekle(m=>m&&m.j.id===j.id?{...m,oneri:data?.ok?(data.parcalar||[]):[],firmalar:data?.ok?(data.firmalar||[]):[]}:m);
    }catch(e){setModBekle(m=>m&&m.j.id===j.id?{...m,oneri:[],firmalar:[]}:m);}})();
  }
  async function bekleGonder(neden,ek={}){
    const mb=modBekle;if(!mb)return;
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("app_bekle",{p_job:mb.j.id,p_neden:neden,p_mat:ek.mat||null,p_firma:ek.firma||null,
        p_erisim:ek.erisim||null,p_aciklama:(ek.aciklama||"").trim()||null,p_zorla:!!ek.zorla});
      if(error)throw error;
      if(!data?.ok){
        if(data?.stokta!=null)setModBekle(m=>m?{...m,uyari:{mat:ek.mat,metin:data.hata}}:m);
        else setToast("⚠ "+(data?.hata||data?.toast||"Kaydedilemedi"));
      }else{setModBekle(null);setToast(data.toast||"⏸️ Beklemeye alındı");await fetchPendingJobs();}
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function devamEt(j){
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc("app_devam",{p_job:j.id});if(error)throw error;
      setToast(data?.ok?(data.toast||"▶️ Devam"):"⚠ "+(data?.hata||data?.toast||"Kaydedilemedi"));await fetchPendingJobs();}
    catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // v5.45: işi açan (şef/yönetici) için 👍/👎 — 48 saat
  async function memnunCevap(j,deger,neden){
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc("app_memnun",{p_job:j.id,p_deger:deger,p_neden:neden||null});if(error)throw error;
      setToast(data?.ok?(data.toast||"Kaydedildi"):"⚠ "+(data?.hata||"Kaydedilemedi"));setMemnunAcik(null);
      if(!data?.ok)memnunGizle(j.id);await fetchPendingJobs();}
    catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  function memnunGizle(id){setMemnunGizli(l=>{const n=[...l.filter(x=>x!==id),id].slice(-60);lsSet("ibb_memnun_gizli",n);return n;});}
  // v5.45: depo sayımı ve fiyat listesi
  async function fetchSayim(){
    const bid=selBuilding||profile?.building_id;if(!bid)return;
    setSayim(x=>({...x,yuk:true}));
    try{const{data,error}=await supabase.rpc("sayim_listesi",{p_bina:bid});if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Sayım listesi alınamadı"));
      setSayim(x=>({...x,yuk:false,veri:data?.ok?data:null}));}
    catch(e){setSayim(x=>({...x,yuk:false}));setToast("Hata: "+(e?.message||""));}
  }
  async function sayimKaydet(){
    const v=sayim.veri;const g=sayim.giris||{};
    const items=Object.keys(g).filter(id=>String(g[id]).trim()!=="").map(id=>({material_id:id,sayilan:Number(String(g[id]).replace(",","."))}))
      .filter(x=>Number.isFinite(x.sayilan)&&x.sayilan>=0);
    if(items.length===0){setToast("Rafta saydığın miktarı yaz");return;}
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc("stok_sayim_kaydet",{p_items:items,p_job:v?.is?.id||null});if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Kaydedilemedi"));
      else{
        setSayim(x=>({...x,giris:{},ekstra:[],ekle:"",sonuc:data}));
        setToast(data.kapandi?`✅ Sayım tamam — #${data.is_no} kapandı`:`💾 ${data.kalem} kalem kaydedildi${data.fark_kalem?` · ${data.fark_kalem} kalemde fark`:" · fark yok"}`);
        await Promise.all([fetchSayim(),fetchMaterials(),fetchStockMovements(),data.kapandi?fetchPendingJobs():null]);
      }}
    catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function fetchFiyat(){
    const bid=selBuilding||profile?.building_id;if(!bid)return;
    try{const{data,error}=await supabase.rpc("malzeme_fiyat_listesi",{p_bina:bid,p_adet:50});if(error)throw error;
      setSayim(x=>({...x,fiyat:data?.ok?data:{kalemler:[],hata:data?.hata}}));}
    catch(e){setToast("Hata: "+(e?.message||""));}
  }
  async function malzemeAyar(m,patch,sessiz){
    try{const{error}=await supabase.from("materials").update(patch).eq("id",m.id);if(error)throw error;
      setMaterials(L=>L.map(x=>x.id===m.id?{...x,...patch}:x));
      setSelMaterial(x=>x&&x.id===m.id?{...x,...patch}:x);
      setSayim(x=>x.fiyat?{...x,fiyat:{...x.fiyat,kalemler:(x.fiyat.kalemler||[]).map(k=>k.id===m.id?{...k,fiyat:"birim_fiyat" in patch?patch.birim_fiyat:k.fiyat,tur:patch.tur||k.tur}:k)}}:x);
      if(!sessiz)setToast("✓ Kaydedildi");return true;}
    catch(e){setToast("Hata: "+(e?.message||""));return false;}
  }
  async function fiyatKaydet(m,deger){
    const n=fiyatOku(deger);
    if(Number.isNaN(n)){setToast("Geçerli fiyat yaz (örn. 125,50)");return;}
    const eski=m.fiyat!=null?Number(m.fiyat):(m.birim_fiyat!=null?Number(m.birim_fiyat):null);
    if(n===eski)return;
    const ok=await malzemeAyar(m,{birim_fiyat:n,fiyat_tarih:n==null?null:new Date().toISOString()},true);
    if(ok){setSayim(x=>{const fg={...(x.fiyatGiris||{})};delete fg[m.id];return{...x,fiyatGiris:fg};});setToast(n==null?"Fiyat silindi":`💰 ${tlFmt(n)} kaydedildi`);}
  }
  // ═══ Mesai ücreti ödendi (admin): izin hakkı bakiyeden düşülür ═══
  async function otRefresh(ids){
    await fetchOvertimes();
    try{const{data:fr}=await supabase.from('overtimes').select('*').in('id',ids);
      if(Array.isArray(fr))setSelOT(s=>s?(fr.find(x=>x.id===s.id)||s):s);}catch(e){}
  }
  async function otPay(items,note){
    if(!isAdmin||!items.length)return;
    if(items.some(it=>!(Number(it.hours)>0))){setToast("⚠ Ödenen saat 0'dan büyük olmalı");return;}
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("overtime_mark_paid",{p_items:items.map(it=>({id:it.id,hours:Number(it.hours)})),p_note:(note||"").trim()||null});
      if(error)throw error;
      setOtPaySel({});setOtPayConfirm(false);setOtPayOne({id:null,h:"",note:""});
      await otRefresh(items.map(it=>it.id));
      setToast(`💵 ${data?.n||items.length} kayıt işaretlendi — izin hakkından ${data?.izin_saat??"?"} sa düşüldü, bildirim gitti`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function otUnpay(o){
    if(!isAdmin)return;
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("overtime_unmark_paid",{p_id:o.id});
      if(error)throw error;
      setOtUnpayAsk(null);
      await otRefresh([o.id]);
      setToast(data?.degisen===0?"Bu kayıt zaten geri alınmış — liste yenilendi":`↩ Ödeme geri alındı — ${data?.izin_saat} sa izin hakkı bakiyeye döndü`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // ═══ v5.47 Mesai artır / düşür (admin): kişi bazında tek hareket, geri alınabilir ═══
  const yeniIstek=()=>{try{if(crypto.randomUUID)return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;const h=[...b].map(x=>x.toString(16).padStart(2,"0")).join("");return`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;}catch(e){return null;}};
  const adjBos=()=>({yon:"dus",tur:"",birim:"mesai",saat:"",not:"",notAc:false,istek:yeniIstek()}); // tur boş: "ücretiniz ödendi" haberi seçilmeden gitmez
  function adjAc(pid){if(!isAdmin)return;setAdjF(adjBos());setAdjAsk(null);setAdjKim(pid);if(adjs===null||adjErr)fetchAdjs();}
  // Girilen saat → mesai ve izin karşılığı (sunucudaki kuralla aynı: 1 sa mesai = 1,5 sa izin)
  function adjHesap(f){const t=String(f?.saat??"").trim().replace(",",".");const h=/^\d+(\.\d+)?$/.test(t)?yuv1(Number(t)):NaN;
    const iz=f?.birim==="izin"?h:Math.round(Math.round(h*10)*1.5)/10; // ondalık kayması olmasın: 12,7 → 19,1
    return{h,ok:h>0&&h<=400,izin:iz,fark:(f?.yon==="art"?1:-1)*iz};}
  async function adjKaydet(){
    const k=getU(adjKim),x=adjHesap(adjF);if(!isAdmin||!k||!x.ok||(adjF.yon!=="art"&&!adjF.tur)||submitting)return;
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("mesai_duzelt",{p_kisi:adjKim,p_saat:(adjF.yon==="art"?1:-1)*x.h,p_birim:adjF.birim,p_tur:adjF.yon==="art"?"duzeltme":adjF.tur,p_neden:adjF.not.trim()||null,p_istek:adjF.istek});
      if(error)throw error;
      await fetchAdjs();
      setAdjF(f=>({...adjBos(),yon:f.yon}));
      setToast(`✓ ${k.full_name}: ${fNum(Math.abs(data?.izin_saat??x.izin))} sa izin ${adjF.yon==="art"?"eklendi":"düştü"}. Kalan ${fNum(data?.sonra)} sa`);
    }catch(e){setToast("Kaydedilmedi: "+(e?.message||"bağlantı hatası"));} // saat ve istek no durur: tekrar basılırsa iki kez yazılmaz
    setSubmitting(false);
  }
  async function adjGeri(a){
    if(!isAdmin||submitting)return;
    if(adjAsk!==a.id){setAdjAsk(a.id);return;}
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc("mesai_duzeltme_geri",{p_id:a.id});if(error)throw error;
      setAdjAsk(null);await fetchAdjs();setToast(`↩ Geri alındı. Kalan ${fNum(data?.sonra)} sa`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // "Gördüm, gidiyorum": atanan kişi ya da ekip işinde birimdeki herhangi biri
  async function claimJob(j){
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("job_claim",{p_id:j.id});
      if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Üstlenilemedi"));
      else setToast(`👷 Üstlendin — son: ${fDue(j.due_at)}`);
      await fetchPendingJobs();
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // v5.39: "Vardım, başladım" — sahaya varış saati (üstlenmemişse aynı anda üstlenir)
  async function arriveJob(j){
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc("job_step",{p_id:j.id,p_step:"vardim"});if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Kaydedilemedi"));else setToast("📍 Varış kaydedildi — kolay gelsin");
      await fetchPendingJobs();}catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // v5.39: şef/yönetici — işi en az işi olana otomatik ata
  async function autoAssignJob(j){
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc("job_autoassign",{p_id:j.id});if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Atanamadı"));else{setModAssign(null);setToast(`🤖 ${data.ad||""} otomatik atandı — bildirim gitti`);}
      await fetchPendingJobs();}catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // v5.39: WhatsApp'tan kopyalanan mesaj(lar)dan iş
  function openPaste(){
    setModPaste({txt:"",items:null});
    try{if(navigator.clipboard&&navigator.clipboard.readText)navigator.clipboard.readText().then(t=>{if(t&&t.trim())setModPaste(m=>m&&!m.txt&&!m.items?{...m,txt:t}:m);},()=>{});}catch(e){}
  }
  function pasteParse(txt){
    const ilkAd=n=>trLow(n).split(" ")[0];
    const ekip=new Set(bProfiles.map(u=>ilkAd(u.full_name)).filter(Boolean));
    const acikB=new Set(pjOpen.map(j=>trLow(j.title)));
    const dSabit=isAdmin||isChef||isJobMgr?null:(profile?.department||"mekanik");
    const items=parseWa(txt).map((m,i)=>{const metin=m.metin.replace(/[ 	]+/g," ").trim();const title=titleOf(metin);
      const ekipten=!!(m.kim&&ekip.has(ilkAd(m.kim)));const benzer=acikB.has(trLow(title));
      return{k:i,kim:m.kim,saat:m.saat,metin,title,loc:locGuess(metin),dept:dSabit||deptGuess(metin),pri:priGuess(metin),
        ekipten,benzer,sec:metin.length>=10&&!RX_KAPAT.test(trLow(metin))&&!ekipten&&!benzer};});
    if(items.length===0){setToast("⚠ Metinde mesaj bulunamadı");return;}
    if(items.length===1){const x=items[0];
      setPjForm({...PJ_BOS,title:x.title,desc:x.metin!==x.title?x.metin:"",loc:x.loc,pri:x.pri,dept:x.dept,src:"paste",req:x.kim||""});
      setModPaste(null);setToast("📋 Mesaj forma aktarıldı — kontrol edip iş emrini aç");return;}
    setModPaste({txt,items});
  }
  async function createPasted(){
    const items=(modPaste?.items||[]).filter(x=>x.sec);if(items.length===0)return;
    setSubmitting(true);let n=0,hata="";const adlar=[];
    for(const x of items){
      try{const{data,error}=await supabase.from("pending_jobs").insert({building_id:selBuilding||profile.building_id,
          title:x.title.length>=5?x.title:x.metin.slice(0,90),description:x.metin!==x.title?x.metin:"",location:x.loc||null,
          priority:x.pri==="acil"?"acil":"normal",department:x.dept,assigned_to:null,team:[],created_by:profile.id,shift:"day",
          job_date:todayStr(),assign_mode:"auto",source:"paste",requester:x.kim||null}).select().single();
        if(error)throw error;n++;
        if(data?.assigned_to)adlar.push((getU(data.assigned_to)?.full_name||"").split(" ")[0]);
      }catch(e){hata=e?.message||"hata";}
    }
    await fetchPendingJobs();setSubmitting(false);
    if(n>0)setModPaste(null);
    setToast(n>0?`🤖 ${n} iş açıldı${adlar.length?" → "+[...new Set(adlar)].join(", "):""}${n<items.length?` · ${items.length-n} tanesi açılamadı: ${hata}`:""}`:"Hata: "+hata);
  }
  // v5.43: dönem (yerel gün): Bu hafta = Pzt→bugün, Geçen hafta = Pzt→Paz, Son 30 gün
  function donemAralik(d){const t=new Date();t.setHours(12,0,0,0);const pzt=new Date(t);pzt.setDate(t.getDate()-((t.getDay()+6)%7));
    if(d==="gecen"){const b=new Date(pzt);b.setDate(pzt.getDate()-7);const e=new Date(pzt);e.setDate(pzt.getDate()-1);return[ymdOf(b),ymdOf(e)];}
    if(d==="30"){const b=new Date(t);b.setDate(t.getDate()-29);return[ymdOf(b),ymdOf(t)];}
    return[ymdOf(pzt),ymdOf(t)];}
  async function fetchRapor(donem){
    const bid=selBuilding||profile?.building_id;if(!bid)return;
    const[bas,bit]=donemAralik(donem);
    setRapor(r=>({...r,yuk:true}));
    try{
      const[a,b]=await Promise.all([supabase.rpc("job_rapor",{p_bina:bid,p_bas:bas,p_bit:bit}),
        canJobAct?supabase.rpc("personel_verim",{p_bina:bid,p_bas:bas,p_bit:bit}):Promise.resolve({data:null})]);
      const fb=canJobAct?await Promise.resolve(supabase.rpc("faz_b_rapor",{p_bina:bid,p_bas:bas,p_bit:bit})).catch(()=>({data:null})):{data:null};
      if(a.error)throw a.error;
      if(!a.data?.ok)setToast("⚠ "+(a.data?.hata||"Rapor alınamadı"));
      setRapor(r=>({...r,veri:a.data?.ok?a.data:null,verim:b&&b.data&&b.data.ok?b.data:null,fazB:fb&&fb.data&&fb.data.ok?fb.data:null,yuk:false,bas,bit}));
    }catch(e){setToast("Hata: "+(e?.message||""));setRapor(r=>({...r,yuk:false}));}
  }
  // v5.43: iş zorluğu — şef/yönetici değiştirir (job_zorluk_ata), herkes görür
  async function openZor(j){
    setModZorluk({j,z:j.zorluk||2,tip:j.is_tipi||null,puan:j.zorluk===5&&j.puan_ozel?String(j.puan_ozel):""});
    if(jobTypes.length===0){try{const{data}=await supabase.from("job_types").select("kod,ad,zorluk,std_dk").eq("aktif",true).order("zorluk").order("ad");if(Array.isArray(data))setJobTypes(data);}catch(e){}}
  }
  function zorYerel(id,z,tip,puan){setPendingJobs(L=>L.map(x=>x.id===id?{...x,zorluk:z,is_tipi:tip,puan_ozel:z===5?puan:null,zorluk_kaynak:"sef"}:x));}
  async function zorlukKaydet(){
    const m=modZorluk;if(!m)return;
    let pz=null;if(m.z===5&&String(m.puan||"").trim()!==""){pz=Number(String(m.puan).replace(",","."));if(!(pz>=24&&pz<=200)){setToast("Proje puanı 24-200 arası olmalı");return;}}
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc("job_zorluk_ata",{p_job:m.j.id,p_zorluk:m.z,p_tip:m.tip||null,p_puan:pz});
      if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Kaydedilemedi");
      zorYerel(m.j.id,m.z,m.tip||(m.z===m.j.zorluk?m.j.is_tipi:null),pz);
      setZorTik(t=>t+1);setModZorluk(null);setToast(`⚙️ ${ZR[m.z].ad} · ${data.puan??jPuan({zorluk:m.z,puan_ozel:pz})} puan — kaydedildi`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function zorlukHizli(j,z){
    if(zorIsl[j.id])return;
    const pz=z===5&&j.zorluk===5&&j.puan_ozel?Number(j.puan_ozel):null;
    setZorIsl(x=>({...x,[j.id]:true}));
    try{const{data,error}=await supabase.rpc("job_zorluk_ata",{p_job:j.id,p_zorluk:z,p_tip:null,p_puan:pz});
      if(error)throw error;if(!data?.ok)throw new Error(data?.hata||"Kaydedilemedi");
      zorYerel(j.id,z,z===j.zorluk?(j.is_tipi||null):null,pz);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setZorIsl(x=>{const n={...x};delete n[j.id];return n;});
  }
  // Atama / yeniden atama (şef/yönetici). İlk seçilen sorumlu, diğerleri ekip. Seçilmeyen üstlenen düşer.
  async function saveAssign(j,sel){
    setSubmitting(true);
    try{
      const up={assigned_to:sel[0]||null,team:sel.slice(1)};
      if(j.claimed_by&&!sel.includes(j.claimed_by)){up.claimed_by=null;up.claimed_at=null;}
      const{error}=await supabase.from("pending_jobs").update(up).eq("id",j.id);
      if(error)throw error;
      await fetchPendingJobs();setModAssign(null);
      setToast(sel.length===0?"👥 Ekip işine çevrildi — ilk üstlenen alır":sel.length===1?`👤 ${getU(sel[0])?.full_name||""} atandı — bildirim gitti`:`👥 ${sel.length} kişi atandı — hepsine bildirim gitti`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // v5.38: iş emrini sil (kayıt tutulur, listelerden kalkar; atananlara iptal bildirimi gider)
  async function deleteJob(j){
    const r=window.prompt(`"${j.title}" iş emri silinsin mi?\nSebep (opsiyonel):`,"");
    if(r===null)return;
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("job_delete",{p_id:j.id,p_reason:(r||"").trim()||null});
      if(error)throw error;
      if(!data?.ok){setToast("⚠ "+(data?.hata||"Silinemedi"));setSubmitting(false);return;}
      await fetchPendingJobs();setToast("🗑 İş emri silindi"+(j.assigned_to?" — atananlara iptal bildirimi gitti":""));
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function addPjReason(j){
    const r=window.prompt("Neden yapılamadı? (zorunlu, şef görecek)","");
    if(r===null)return;
    if(r.trim().length<5){setToast("⚠ Sebep en az 5 karakter olmalı");return;}
    const arr=Array.isArray(j.reasons)?j.reasons:[];
    try{
      const{error}=await supabase.from("pending_jobs").update({reasons:[...arr,{by:profile.full_name,at:new Date().toISOString(),text:r.trim()}]}).eq("id",j.id);
      if(error)throw error;
      await fetchPendingJobs();setToast("📝 Sebep kaydedildi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
  }
  async function markAttendance(pid,st,sh){
    const x=new Date();const td=x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0");
    try{
      const{error}=await supabase.from("attendance").upsert({att_date:td,personnel_id:pid,status:st,...(st==="present"?{absence_reason:null}:{}),...(sh?{shift:sh}:{}),building_id:selBuilding||profile.building_id,marked_by:profile.id,marked_at:new Date().toISOString()},{onConflict:"att_date,personnel_id"});
      if(error)throw error;
      await fetchAttendance();
    }catch(e){setToast("Hata: "+(e?.message||""));}
  }
  // v5.37: 08:30'da çizelgeden dolan yoklamayı teknik şef tek dokunuşla teyit eder
  async function confirmAttendance(){
    setSubmitting(true);
    try{
      const{data,error}=await supabase.rpc("attendance_confirm",{p_date:todayStr(),p_building:selBuilding||profile.building_id});
      if(error)throw error;
      await fetchAttendance();
      setToast(`✅ Yoklama teyit edildi${data?.teyit?` (${data.teyit} kişi)`:""}`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  // Dün gecenin nöbetçisi: 08:30 listesinde "nöbeti tuttu" varsayılır; tutmadıysa şef buradan düzeltir
  async function markNightPrev(pid,st,reason){
    setSubmitting(true);
    try{
      const{error}=await supabase.from("attendance").upsert({att_date:shAddDays(todayStr(),-1),personnel_id:pid,status:st,absence_reason:st==="present"?null:reason,shift:"night",building_id:selBuilding||profile.building_id,marked_by:profile.id,marked_at:new Date().toISOString()},{onConflict:"att_date,personnel_id"});
      if(error)throw error;
      setGnSheet(null);await fetchAttendance();
      setToast(st==="present"?"✅ Nöbet tutuldu olarak işaretlendi":"❌ Dün gece nöbeti: gelmedi olarak işaretlendi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function setShiftMonth(ay,durum){
    setSubmitting(true);
    try{
      const{error}=await supabase.rpc("shift_month_set",{p_month:ay,p_status:durum,p_building:selBuilding||profile.building_id});
      if(error)throw error;
      await fetchShiftMonths();
      setToast(durum==="onayli"?"✅ Ay çizelgesi onaylandı":"📝 Ay çizelgesi taslağa alındı");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function toggleShift(pid,newShift){
    const x=new Date();const td=x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0");
    try{
      const{error}=await supabase.from("attendance").upsert({att_date:td,personnel_id:pid,shift:newShift,building_id:selBuilding||profile.building_id,marked_by:profile.id,marked_at:new Date().toISOString()},{onConflict:"att_date,personnel_id"});
      if(error)throw error;
      await fetchAttendance();
    }catch(e){setToast("Hata: "+(e?.message||""));}
  }


  // Yapılamayan gece işleri sunucuda (job_escalate, sabah 08:00 sonrası) gündüz listesine aktarılır

  const[pushReady,setPushReady]=useState(false);   // bu cihaz bildirim alıyor
  const[pushChecked,setPushChecked]=useState(false); // kontrol bitti (şerit titremesin)
  const[pushOther,setPushOther]=useState(false);     // kişinin kaydı başka bir cihazı gösteriyor
  const pushBusy=useRef(null);                       // eşitleme ile "Aç" aynı anda çalışmasın
  // Çıkışta bildirim durumu sıfırlansın (aynı telefonda başka kullanıcı girerse yeniden doğrulanır)
  useEffect(()=>{if(!profile){setPushReady(false);setPushChecked(false);setPushOther(false);setShowMe(false);}},[profile]);
  // Bildirim aboneliğini sunucuyla eşitle. Kişi başına tek kayıt var (UNIQUE personnel_id).
  // - Kayıt bu cihazın uç noktasıysa: hazır.
  // - Kayıt başka cihazdaysa ve bu cihazın da kendi aboneliği varsa: şerit "bu telefona gelmiyor" der, dokununca bu cihaza alınır.
  // - Bu cihazda abonelik hiç yoksa ve izin verilmişse: sessizce yeniden abone olunur.
  // - Kayıt yoksa (push servisi "Gone" dönünce sunucu siliyor) ve izin verilmişse: sessizce yeniden abone olunur.
  useEffect(()=>{
    const pid=profile?.id;if(!pid)return;
    let live=true;
    const run=async()=>{
      const granted=typeof Notification!=="undefined"&&Notification.permission==="granted";
      const sup=typeof window!=="undefined"&&("serviceWorker" in navigator)&&("PushManager" in window);
      try{
        const{data,error}=await supabase.from("push_subscriptions").select("subscription").eq("personnel_id",pid).maybeSingle();
        if(!live)return;
        if(error){setPushReady(granted);return;}
        const reg=sup?await swReady():null;
        if(!live)return;
        const local=reg?await reg.pushManager.getSubscription():null;
        if(!live)return;
        if(data){
          const mine=!!local&&local.endpoint===(data.subscription?.endpoint||"");
          // v5.52: bu telefonda abonelik kaybolmuş ama izin duruyor (eski "Güncelle" düğmesi siliyordu) → aşağıda sessizce geri gelir
          if(mine||local||!granted||!reg){setPushReady(mine);setPushOther(!mine);return;}
        }
        setPushOther(false);
        if(!granted||!reg){setPushReady(false);return;}
        if(local){try{await local.unsubscribe();}catch(e){}}
        if(!live)return;
        const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(VAPID_PUB)});
        if(!live)return;
        const{error:e2}=await supabase.from("push_subscriptions").upsert({personnel_id:pid,subscription:sub.toJSON()},{onConflict:"personnel_id"});
        if(live)setPushReady(!e2);
      }catch(e){if(live)setPushReady(false);}
      finally{if(live)setPushChecked(true);}
    };
    const pr=(pushBusy.current||Promise.resolve()).catch(()=>{}).then(run);
    pushBusy.current=pr;
    pr.finally(()=>{if(pushBusy.current===pr)pushBusy.current=null;});
    return()=>{live=false;};
  },[profile?.id]);
  const[updateAvailable,setUpdateAvailable]=useState(false);
  useEffect(()=>{
    let live=true;
    const check=async()=>{try{const{data}=await supabase.from("app_meta").select("value").eq("key","app_version").maybeSingle();if(live&&data&&data.value&&verCmp(data.value,APP_VERSION)>0)setUpdateAvailable(true);}catch(e){}};
    check();
    const id=setInterval(check,120000);
    return()=>{live=false;clearInterval(id);};
  },[]);
  async function forceUpdate(){
    try{
      // v5.52: kayıt SİLİNMEZ, yalnız güncellenir. Silinince telefonun bildirim aboneliği ölüyordu (her "Güncelle"den sonra bildirim kesiliyordu)
      if("serviceWorker" in navigator){const rs=await navigator.serviceWorker.getRegistrations();await Promise.race([Promise.all(rs.map(r=>r.update().catch(()=>{}))),new Promise(z=>setTimeout(z,2500))]);}
      if(window.caches){const ks=await caches.keys();await Promise.all(ks.map(k=>caches.delete(k)));}
    }catch(e){}
    try{
      // iOS'ta standalone PWA index.html'i kendi onbelleginden verebiliyor; duz reload
      // eski asset hash'ini tekrar yukluyor. Sorgu parametresi taze dokuman getirtiyor.
      const u=new URL(window.location.href);
      u.searchParams.set("v",String(Date.now()));
      window.location.replace(u.toString());
    }catch(e){window.location.reload();}
  }
  async function enablePush(){
    if(typeof window==="undefined"||!("serviceWorker" in navigator)||!("PushManager" in window)||typeof Notification==="undefined"){setToast("Bu cihaz bildirim desteklemiyor. iPhone'da önce ana ekrana ekleyin.");return;}
    // İzin isteği dokunuşun hemen ardından gelmeli (iOS), bekleme bundan sonra
    let perm;try{perm=await Notification.requestPermission();}catch(e){perm=Notification.permission;}
    if(perm!=="granted"){setToast("Bildirim izni verilmedi. Telefon ayarlarından açabilirsiniz.");return;}
    if(pushBusy.current){try{await pushBusy.current;}catch(e){}}
    const run=async()=>{
      try{
        const reg=await swReady(8000);
        if(!reg)throw new Error("uygulama hazır değil, sayfayı yenileyip tekrar deneyin");
        const old=await reg.pushManager.getSubscription();
        if(old){try{await old.unsubscribe();}catch(e){}}
        const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(VAPID_PUB)});
        const{error}=await supabase.from("push_subscriptions").upsert({personnel_id:profile.id,subscription:sub.toJSON()},{onConflict:"personnel_id"});
        if(error)throw error;
        setPushReady(true);setPushOther(false);setPushChecked(true);setToast("Bildirimler bu telefonda açık");
      }catch(e){setToast("Bildirim hatası: "+(e?.message||""));}
    };
    const pr=run();pushBusy.current=pr;
    try{await pr;}finally{if(pushBusy.current===pr)pushBusy.current=null;}
  }

  async function reportElevatorFault(){
    if(!evForm.elevator_id){setToast("⚠ Asansör seçin");return;}
    if(evForm.desc.trim().length<5){setToast("⚠ Arıza belirtisini yazın (min 5 karakter)");return;}
    setSubmitting(true);
    try{
      await supabase.from("elevator_faults").insert({elevator_id:evForm.elevator_id,description:evForm.desc.trim(),reset_tried:evForm.reset,created_by:profile.id});
      setEvForm({elevator_id:"",desc:"",reset:true});await fetchElevatorFaults();
      setToast("🛗 Asansör arızası kaydedildi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function ev1234(f){
    const no=window.prompt("1234 kayıt numarası (varsa, yoksa boş geç):","");
    if(no===null)return;
    try{
      await supabase.from("elevator_faults").update({status:"kayit_1234",kayit_no:(no||"").trim(),kayit_at:new Date().toISOString()}).eq("id",f.id);
      await fetchElevatorFaults();setToast("📞 1234 kaydı işlendi — servis bekleniyor");
    }catch(e){setToast("Hata: "+(e?.message||""));}
  }
  async function evServis(f){
    const co=window.prompt("Gelen / gelecek firma adı:",f.company||"");
    if(co===null)return;
    const sn=window.prompt("Yetkili firmanın arıza tanımı:",f.service_note||"");
    if(sn===null)return;
    if(sn.trim().length<3){setToast("⚠ Arıza tanımı gerekli");return;}
    const pl=window.prompt("Planlanan işlem / tarih notu (örn: 05.07 parça takılacak):",f.planned_info||"");
    if(pl===null)return;
    try{
      await supabase.from("elevator_faults").update({status:"servis_planlandi",company:(co||"").trim(),service_note:sn.trim(),planned_info:(pl||"").trim()}).eq("id",f.id);
      await fetchElevatorFaults();setToast("🔧 Servis bilgisi kaydedildi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
  }
  async function evResolve(f){
    if(!window.confirm("Asansör çalışır duruma geçti mi?"))return;
    try{
      await supabase.from("elevator_faults").update({status:"resolved",resolved_by:profile.id,resolved_at:new Date().toISOString()}).eq("id",f.id);
      await fetchElevatorFaults();setToast("✅ Asansör çalışır duruma alındı");
    }catch(e){setToast("Hata: "+(e?.message||""));}
  }

  async function submitLeaveReq(){
    if(calSel.length===0){setToast("⚠ Gün seçin");return;}
    if(!leaveDocFile){setToast("⚠ Önce izin formunu doldurup fotoğrafını yükleyin");return;}
    
    if(leaveSource==="annual"){
      // Annual leave
      const remaining=myAnnualRemaining();
      if(calSel.length>remaining){setToast(`⚠ Yıllık izin hakkınız ${remaining} gün, ${calSel.length} gün seçtiniz`);return;}
      setSubmitting(true);
      try{
        const docUrl=await uploadLeaveDoc(leaveDocFile);
        await createLeave({personnel_id:profile.id,dates:calSel.sort(),total_hours:calSel.length*8,reason:`[Yıllık İzin] ${leaveReason.trim()||"Yıllık izin"}`,leave_type:"daily",leave_source:"annual",leave_doc_url:docUrl,status:isChef?"pending_manager":"pending_chef",approved_by_chef:isChef});
        await fetchLeaves();fetchAbsFlags();setCalSel([]);setCalMode("view");setLeaveReason("");setLeaveDocFile(null);
        setToast(`🌴 ${calSel.length} günlük yıllık izin onaya gönderildi`);
      }catch(e){setToast("Hata: "+(e?.message||""));}
      setSubmitting(false);
      return;
    }
    
    // Overtime leave (existing logic)
    const needH=calSel.length*8,rH=myRemHours(profile.id),willDebt=rH<needH;
    if(willDebt&&(!leaveReason||leaveReason.trim().length<10)){setToast("⚠ Borçlanma durumu var - izin sebebini yazın (min 10 karakter)");return;}
    setSubmitting(true);
    try{
      const reason=willDebt?`${leaveReason.trim()} (${Math.round((needH-rH)/8*10)/10} gün borçlanma)`:(leaveReason.trim()||"Fazla mesai karşılığı izin");
      const docUrl=await uploadLeaveDoc(leaveDocFile);
      await createLeave({personnel_id:profile.id,dates:calSel.sort(),total_hours:needH,reason,leave_type:"daily",leave_source:"overtime",leave_doc_url:docUrl,status:isChef?"pending_manager":"pending_chef",approved_by_chef:isChef});
      await fetchLeaves();fetchAbsFlags();setCalSel([]);setCalMode("view");setLeaveReason("");setLeaveDocFile(null);
      setToast(willDebt?`${calSel.length} gün izin gönderildi (borçlanma dahil)`:`${calSel.length} günlük izin onaya gönderildi`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function submitHourlyLeave(){
    const errors=[];
    if(!hourlyForm.date)errors.push("Tarih seçilmedi");
    if(!hourlyForm.startTime)errors.push("Çıkış saati seçilmedi");
    if(!hourlyForm.endTime)errors.push("Dönüş saati seçilmedi");
    if(!hourlyForm.reason||hourlyForm.reason.trim().length<10)errors.push("Sebep zorunlu (min 10 karakter)");
    if(!leaveDocFile)errors.push("İzin formu fotoğrafı zorunlu");
    // Calc hours
    const[sh,sm]=(hourlyForm.startTime||"0:0").split(":").map(Number);
    const[eh,em]=(hourlyForm.endTime||"0:0").split(":").map(Number);
    let totalMin=(eh*60+em)-(sh*60+sm);
    if(totalMin<=0){errors.push("Bitiş saati başlangıçtan sonra olmalı");}
    if(errors.length){setToast("⚠ "+errors[0]);return;}
    const totalH=Math.round(totalMin/60*10)/10;
    setSubmitting(true);
    try{
      const docUrl=await uploadLeaveDoc(leaveDocFile);
      await createLeave({personnel_id:profile.id,dates:[hourlyForm.date],total_hours:totalH,reason:`[Saatlik İzin] ${hourlyForm.startTime}-${hourlyForm.endTime} (${totalH}s) - ${hourlyForm.reason.trim()}`,leave_type:"hourly",leave_start_time:hourlyForm.startTime,leave_end_time:hourlyForm.endTime,leave_doc_url:docUrl,status:isChef?"pending_manager":"pending_chef",approved_by_chef:isChef});
      await fetchLeaves();fetchAbsFlags();
      setHourlyForm({date:"",startTime:"",endTime:"",reason:""});setLeaveDocFile(null);
      setHourlyMode(false);
      setToast(`✓ ${totalH} saatlik izin talebi onaya gönderildi`);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function modifyLeave(){
    if(calSel.length===0){setToast("Yeni tarihleri seçin");return;}
    const lv=leavesState.find(l=>l.id===calModId);if(!lv)return;
    setSubmitting(true);
    try{await updateLeave(calModId,{previous_dates:lv.dates,dates:calSel.sort(),total_hours:calSel.length*8,status:isChef?"pending_manager":"pending_chef",approved_by_chef:isChef,approved_by_manager:false});await fetchLeaves();fetchAbsFlags();setCalSel([]);setCalMode("view");setCalModId(null);setToast("Tarihler değiştirildi");}catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  function startModLV(lv){setCalModId(lv.id);setCalSel(Array.isArray(lv.dates)?[...lv.dates]:[]);setCalMode("modify");setSelLV(null);try{const f=new Date(lv.dates[0]+'T00:00:00');setCalY(f.getFullYear());setCalM(f.getMonth());}catch(e){}setPage("calendar");}

  async function doAddUser(){
    if(!nUser.name||!nUser.email||!nUser.password||!nUser.role){setToast("Tüm alanları doldurun");return;}
    setSubmitting(true);
    try{const{data,error}=await supabase.auth.signUp({email:nUser.email,password:nUser.password});if(error)throw error;if(data?.user)await supabase.from('profiles').insert({id:data.user.id,username:nUser.email.split('@')[0],full_name:nUser.name,role:nUser.role,user_role:nUser.userRole,night_shift:nUser.night,active:true,building_id:nUser.buildingId||selBuilding,department:nUser.department||"mekanik"});await fetchProfiles();setNUser({name:"",email:"",password:"",role:"",night:false,userRole:"personnel",buildingId:"",department:"mekanik"});setModAddUser(false);setToast("Personel eklendi");}catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function doDeactivateU(uid){try{await supabase.from('profiles').update({active:false}).eq('id',uid);await fetchProfiles();setToast("Pasif");setModEditUser(null);}catch(e){setToast("Hata: "+e?.message);}}
  async function doDeleteUser(uid){try{await supabase.from('profiles').delete().eq('id',uid);try{await supabase.auth.admin.deleteUser(uid);}catch(e){}await fetchProfiles();setToast("🗑 Personel silindi (kayıtlar arşivde)");setModEditUser(null);setDeleteConfirm(null);}catch(e){setToast("Hata: "+e?.message);}}
  async function doReactivateU(uid){try{await supabase.from('profiles').update({active:true}).eq('id',uid);await fetchProfiles();setToast("Aktif");}catch(e){setToast("Hata: "+e?.message);}}

  const S={
    app:{fontFamily:"-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',Roboto,Inter,Helvetica,Arial,sans-serif",background:C.bg,color:C.text,minHeight:"100"+VH,maxWidth:480,margin:"0 auto",position:"relative",paddingTop:topInset,paddingBottom:"calc(84px + env(safe-area-inset-bottom,0px))",boxSizing:"border-box",WebkitTapHighlightColor:"transparent",WebkitTextSizeAdjust:"100%",WebkitFontSmoothing:"antialiased"},
    hdr:{background:C.card,padding:"12px 16px",borderBottom:`1px solid ${C.border}`},
    // translateZ(0)+willChange: iOS Safari atalet kaydirmasinda fixed elementi her karede yeniden
    // konumlandirmiyor; kendi GPU katmanina alinca alt menu kaydirma boyunca yerinde kaliyor.
    nav:{position:"fixed",bottom:0,left:"50%",transform:"translateX(-50%) translateZ(0)",WebkitTransform:"translateX(-50%) translateZ(0)",willChange:"transform",backfaceVisibility:"hidden",WebkitBackfaceVisibility:"hidden",width:"100%",maxWidth:480,display:"flex",background:C.card,borderTop:`1px solid ${C.border}`,zIndex:100,paddingBottom:"env(safe-area-inset-bottom,0px)"},
    navB:(a)=>({flex:1,minHeight:56,padding:"8px 0 6px",border:"none",background:"none",color:a?C.accent:C.muted,cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:3,fontSize:11,fontWeight:a?600:500,fontFamily:"inherit",position:"relative",WebkitTapHighlightColor:"transparent"}),
    dot:{position:"absolute",top:7,right:"50%",transform:"translateX(15px)",width:8,height:8,borderRadius:"50%",background:C.red,border:`2px solid ${C.card}`},
    cnt:{padding:16},
    crd:{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,padding:14,marginBottom:10,cursor:"pointer",WebkitTapHighlightColor:"transparent"},
    av:(bg,sz)=>({width:sz||40,height:sz||40,minWidth:sz||40,borderRadius:10,background:bg||C.accentD,display:"flex",alignItems:"center",justifyContent:"center",fontSize:sz?Math.round(sz*0.38):15,fontWeight:700,flexShrink:0}),
    btn:(bg,clr)=>({minHeight:48,padding:"12px 20px",border:"none",borderRadius:14,background:bg,color:clr||"#fff",fontSize:15,fontWeight:600,fontFamily:"inherit",cursor:"pointer",width:"100%",marginTop:8,boxSizing:"border-box",opacity:submitting?0.6:1,WebkitAppearance:"none"}),
    btnS:(bg,clr)=>({minHeight:36,padding:"8px 14px",border:"none",borderRadius:10,background:bg,color:clr||"#fff",fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer",WebkitAppearance:"none"}),
    inp:{width:"100%",padding:"12px 14px",borderRadius:12,border:"1px solid #D0D5DD",background:C.card,color:C.text,fontSize:16,outline:"none",boxSizing:"border-box",marginBottom:10,WebkitAppearance:"none"},
    ta:{width:"100%",padding:"12px 14px",borderRadius:12,border:"1px solid #D0D5DD",background:C.card,color:C.text,fontSize:16,outline:"none",minHeight:80,resize:"vertical",boxSizing:"border-box",marginBottom:10,fontFamily:"inherit",WebkitAppearance:"none"},
    lbl:{fontSize:13,color:"#344054",marginBottom:6,display:"block",fontWeight:600},
    mod:{position:"fixed",top:0,left:0,right:0,bottom:0,background:"rgba(16,24,40,0.45)",zIndex:200,display:"flex",alignItems:"flex-end",justifyContent:"center"},
    modC:{background:C.card,borderRadius:"20px 20px 0 0",padding:"20px 16px calc(32px + env(safe-area-inset-bottom,0px))",width:"100%",maxWidth:480,maxHeight:"85"+VH,overflowY:"auto",WebkitOverflowScrolling:"touch",overscrollBehavior:"contain"},
    modH:{width:40,height:4,borderRadius:2,background:C.border,margin:"0 auto 16px"},
    tag:(bg,clr)=>({display:"inline-flex",alignItems:"center",gap:4,fontSize:11,padding:"3px 8px",borderRadius:999,background:bg,color:clr,fontWeight:700,letterSpacing:"0.02em"}),
    dv:{height:1,background:C.border,margin:"12px 0"},
    tst:{position:"fixed",top:20+topInset,left:"50%",transform:"translateX(-50%)",background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 20px",fontSize:13,fontWeight:600,zIndex:400,boxShadow:"0 8px 24px rgba(16,24,40,0.12)",maxWidth:340,textAlign:"center"},
    row:{display:"flex",alignItems:"center",gap:12},
    stB:{display:"flex",gap:6,marginTop:10},
    st:(bg)=>({flex:1,background:bg,borderRadius:12,padding:"8px 6px",textAlign:"center",fontVariantNumeric:"tabular-nums"}),
    sec:{fontSize:17,fontWeight:700,marginBottom:12,display:"flex",alignItems:"center",gap:8,letterSpacing:"-0.01em"},

    lawBox:{background:C.accentD,border:`1px solid ${C.accent}33`,borderRadius:14,padding:14,marginBottom:12},
    errBox:{background:C.redD,border:`1px solid ${C.red}44`,borderRadius:10,padding:12,marginBottom:12},
    back:{display:"flex",alignItems:"center",gap:6,fontSize:13,color:C.accent,background:"none",border:"none",cursor:"pointer",padding:"0 0 12px",fontWeight:600},
    emp:{textAlign:"center",padding:"40px 20px",color:C.muted},
    sel:{width:"100%",padding:"12px 14px",borderRadius:12,border:"1px solid #D0D5DD",background:C.card,color:C.text,fontSize:14,outline:"none",boxSizing:"border-box",marginBottom:10},
    fInp:{width:"100%",padding:"12px 14px",borderRadius:12,border:"1px solid #D0D5DD",background:C.card,color:C.text,fontSize:16,boxSizing:"border-box",marginBottom:10,cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center"},
  };

  // iOS ana ekran (black-translucent): durum çubuğu yazısı beyaz, açık zeminde görünsün diye koyu bant
  const band=topInset>0?<div aria-hidden="true" style={{position:"fixed",top:0,left:0,right:0,height:topInset,background:C.text,zIndex:150}}/>:null;

  // Departmanda aktif sef kalmadiysa sef adimini admin onaylar (aksi halde talep sonsuza kadar takilir)
  const deptHasChef=useCallback((d,bid)=>profiles.some(p=>p.active&&p.user_role==="chef"&&(p.department||"mekanik")===(d||"mekanik")&&(!bid||p.building_id===bid)),[profiles]);
  const canApproveRec=useCallback((r)=>{const d=deptOf(r.personnel_id);const bid=profiles.find(p=>p.id===r.personnel_id)?.building_id;
    if(isChef&&r.status==="pending_chef"&&d===profile?.department)return true;
    if(isAdmin&&r.status==="pending_manager")return true;
    if(isAdmin&&r.status==="pending_chef"&&!deptHasChef(d,bid))return true;
    return false;},[isChef,isAdmin,profile,profiles,deptHasChef]);
  const pendOTs=useMemo(()=>bOvertimes.filter(canApproveRec),[bOvertimes,canApproveRec]);
  const pendLVs=useMemo(()=>bLeaves.filter(canApproveRec),[bLeaves,canApproveRec]);
  const totPend=pendOTs.length+pendLVs.length;
  const allPendOTs=useMemo(()=>bOvertimes.filter(o=>["pending_chef","pending_manager"].includes(o.status)),[bOvertimes]);
  const allPendLVs=useMemo(()=>bLeaves.filter(l=>["pending_chef","pending_manager"].includes(l.status)),[bLeaves]);
  const allPendCount=allPendOTs.length+allPendLVs.length;
  const otNextFree=(pid,date)=>{
    if(!pid||!date)return false;const nd=shAddDays(date,1);
    const sh=shifts.find(x=>x.personnel_id===pid&&x.shift_date===nd);
    if(sh&&!["day","weekend_day"].includes(sh.shift_type))return true;
    return leavesState.some(l=>l.personnel_id===pid&&l.status!=="rejected"&&l.leave_type!=="hourly"&&Array.isArray(l.dates)&&l.dates.includes(nd));
  };
  const liveChk=otCheck(otForm.date,otForm.startTime,otForm.endTime,otForm.otType,otNextFree(profile?.id,otForm.date));
  const liveOTH=liveChk.hours,liveLH=calcLH(liveOTH);

  // ═══ Vardiya cizelgesi turetilmis veriler ═══
  const bShifts=useMemo(()=>{const ok=new Set(bProfiles.map(p=>p.id));return shifts.filter(s=>ok.has(s.personnel_id));},[shifts,bProfiles]);
  const shByDate=useMemo(()=>{const m={};bShifts.forEach(s=>{(m[s.shift_date]=m[s.shift_date]||[]).push(s);});return m;},[bShifts]);
  const shMine=useMemo(()=>{const m={};if(profile)bShifts.forEach(s=>{if(s.personnel_id===profile.id)m[s.shift_date]=s;});return m;},[bShifts,profile]);
  const shHas=bShifts.length>0;
  const shToday=useMemo(()=>shMine[bugun]||null,[shMine,bugun]);
  const shTomorrow=useMemo(()=>shMine[shAddDays(bugun,1)]||null,[shMine,bugun]);
  const shTonight=useMemo(()=>(shByDate[bugun]||[]).filter(s=>s.shift_type==="night"),[shByDate,bugun]);
  const shMineVar=useMemo(()=>Object.keys(shMine).length>0,[shMine]);
  const ayAnahtar=(y,m)=>`${y}-${String(m+1).padStart(2,"0")}-01`;
  const ayDurum=k=>{const b=selBuilding||profile?.building_id;return shMonths.find(r=>r.month===k&&(!b||r.building_id===b))||null;};
  const sonrakiAy=useMemo(()=>{const[y,m]=bugun.split("-").map(Number);return m===12?ayAnahtar(y+1,0):ayAnahtar(y,m);},[bugun]);
  const canShiftEdit=isAdmin||isChef;
  useEffect(()=>{setShDay("");setNbHedef(null);},[bugun]); // gün dönünce seçili gün bugüne gelir: uygulama açık kaldıysa dünün nöbeti yanlışlıkla değişmesin
  // v5.50: nöbetçisi olmayan sıralar (30 gün) ve o güne götüren kısayol
  const nbBos=useMemo(()=>canShiftEdit&&shHas?bosluklar(shByDate,profileMap,bugun,31,isWorkday):[],[canShiftEdit,shHas,shByDate,profileMap,bugun]);
  const nbYakin=useMemo(()=>nbBos.filter(x=>x.gun<=shAddDays(bugun,3)),[nbBos,bugun]);
  const nobeteGit=(gun,hedef)=>{setPage("calendar");setCalTab("shift");setShScope("team");setShDay(gun);setNbHedef(hedef||null);};
  // Cizelge tutarlilik kontrolleri — bugunden itibaren 30 gun
  const shIssues=useMemo(()=>{
    if(!shHas)return[];
    const t0=bugun,out=[];
    // Plan nerede bitiyor? Bitisten sonrasi icin "gun yok" uyarisi uretmeyelim,
    // onun yerine tek bir "cizelge bitiyor" uyarisi verelim.
    let sonPlan="";bShifts.forEach(s=>{if(s.shift_date>sonPlan)sonPlan=s.shift_date;});
    const t1=shAddDays(t0,30);
    if(sonPlan&&sonPlan<t1)out.push({d:sonPlan,tip:"bitis",mesaj:`Çizelge ${fDS(sonPlan)} tarihinde bitiyor — sonraki ayın puantajı yüklenmeli`});
    const ust=sonPlan&&sonPlan<t1?sonPlan:t1;
    const gunler=[];for(let d=t0;d<=ust;d=shAddDays(d,1))gunler.push(d);
    const lvSet=new Set();
    bLeaves.forEach(l=>{if(l.status==="approved")(Array.isArray(l.dates)?l.dates:[]).forEach(d=>lvSet.add(l.personnel_id+"|"+d));});
    gunler.forEach(d=>{
      const gun=shByDate[d]||[];
      if(gun.length===0){out.push({d,tip:"bos",mesaj:"Bu gün için hiç çizelge kaydı yok"});return;}
      const gece=gun.filter(s=>s.shift_type==="night");
      if(gece.length>2)out.push({d,tip:"gece",mesaj:`Gecede ${gece.length} kişi yazılı (normalde 1 mekanik + 1 elektrik)`});
      bosluklar(shByDate,profileMap,d,1,isWorkday).forEach(x=>out.push({d,tip:"gece",mesaj:boslukYazi(x)}));
      gun.forEach(s=>{
        if(!SH_WORK.includes(s.shift_type))return;
        if(lvSet.has(s.personnel_id+"|"+d))
          out.push({d,tip:"izin",mesaj:`${profileMap.get(s.personnel_id)?.full_name||"?"} hem vardiyada hem onaylı izinli`});
        if(s.shift_type==="night"){
          const y=(shByDate[shAddDays(d,1)]||[]).find(x=>x.personnel_id===s.personnel_id);
          if(y&&SH_WORK.includes(y.shift_type))
            out.push({d,tip:"dinlenme",mesaj:`${profileMap.get(s.personnel_id)?.full_name||"?"} gece nöbetinin ertesi günü de vardiyada`});
        }
      });
    });
    return out;
  },[shHas,shByDate,bShifts,bLeaves,profileMap,bugun]);

  // ═══ Kayit disi devamsizlik ═══
  const myOpenFlags=useMemo(()=>profile?absFlags.filter(f=>f.personnel_id===profile.id&&f.status==="open").sort((a,b)=>String(a.due_at).localeCompare(String(b.due_at))):[],[absFlags,profile]);
  const myClosedFlags=useMemo(()=>{if(!profile)return[];const s=Date.now()-14*86400000;
    return absFlags.filter(f=>f.personnel_id===profile.id&&(f.status==="deducted"||f.status==="warned")&&new Date(f.resolved_at||f.created_at).getTime()>=s);},[absFlags,profile]);
  // Sef: kendi birimi; yonetici: binadaki herkes + son 14 gunde dusulenler (geri alma icin)
  const mgrFlags=useMemo(()=>{
    if(!(isAdmin||isChef))return[];
    const dep=profile?.department||"mekanik";
    const ok=new Set(bProfiles.filter(p=>isAdmin||(p.department||"mekanik")===dep).map(p=>p.id));
    const s=Date.now()-14*86400000;
    return absFlags.filter(f=>ok.has(f.personnel_id)&&(f.status==="open"||(isAdmin&&f.status==="deducted"&&new Date(f.resolved_at||f.created_at).getTime()>=s)))
      .sort((a,b)=>(a.status==="open"?0:1)-(b.status==="open"?0:1)||String(a.due_at).localeCompare(String(b.due_at)));
  },[absFlags,bProfiles,isAdmin,isChef,profile]);
  const mgrOpenCount=useMemo(()=>mgrFlags.filter(f=>f.status==="open").length,[mgrFlags]);
  const devAktif=!!devMeta.bas&&bugun>=devMeta.bas;
  // Geri sayim icin dakikada bir yeniden cizim — sadece acik kayit varken
  useEffect(()=>{if(myOpenFlags.length===0&&mgrOpenCount===0)return;setNowTs(Date.now());
    const iv=setInterval(()=>setNowTs(Date.now()),60000);return()=>clearInterval(iv);},[myOpenFlags.length,mgrOpenCount]);

  // ═══ Haftalik ariza degerlendirmesi ═══
  const revNeeds=useCallback((f)=>{const d=daysAgoTs(f.reviewed_at);return d===null||d>=REV_GUN;},[]);
  // Degerlendirme bekleyen aktif arizalar — en eskiden baslayarak
  const revDueAll=useMemo(()=>bFaults.filter(f=>f.status==="active"&&revNeeds(f))
    .sort((a,b)=>String(a.detected_date||"").localeCompare(String(b.detected_date||""))),[bFaults,revNeeds]);
  const revDue=useMemo(()=>revDueAll.slice(0,5),[revDueAll]);
  const canReview=isAdmin||isChef;

  // ═══ Ariza malzeme turetilmis veriler ═══
  const fmOf=useCallback((fid)=>faultMaterials.filter(x=>x.fault_id===fid&&x.status!=="cancelled"),[faultMaterials]);
  // Malzeme bekleyen aktif ariza sayisi (Ozet karti + sekme rozeti)
  const fmWaitingFaults=useMemo(()=>{
    const s=new Set();faultMaterials.forEach(x=>{if(x.status==="needed"||x.status==="requested")s.add(x.fault_id);});
    return bFaults.filter(f=>f.status==="active"&&s.has(f.id));},[faultMaterials,bFaults]);
  // Talep edilecekler: stokta olmayan / yetersiz kalemler
  const fmRequested=useMemo(()=>{const ids=new Set(bFaults.map(f=>f.id));
    return faultMaterials.filter(x=>x.status==="requested"&&ids.has(x.fault_id));},[faultMaterials,bFaults]);

  // ═══ Bakim Takip turetilmis veriler ═══
  const isJobMgr=!!profile?.job_manager;
  const canJobAct=isAdmin||isChef||isJobMgr;
  // v5.43: zorluk: şef/yönetici (kendi binası) değiştirir; onay bekleyen = son 14 gün, şef onaylamamış
  const canZor=j=>isAdmin||((isChef||isJobMgr)&&(!profile?.building_id||j?.building_id===profile.building_id));
  const zorBek=useMemo(()=>{if(!canJobAct)return[];const bid=selBuilding||profile?.building_id;const sinir=Date.now()-14*864e5;const dp=profile?.department||"mekanik";
    return pendingJobs.filter(j=>!j.deleted_at&&j.status!=="not_done"&&j.zorluk_kaynak!=="sef"&&j.zorluk_kaynak!=="ai"&&(!bid||j.building_id===bid)&&(canSeeBothDepts||(j.department||"mekanik")===dp)&&new Date(j.completed_at||j.created_at).getTime()>=sinir)
      .sort((a,b)=>((a.status==="done"?0:1)-(b.status==="done"?0:1))||(new Date(b.completed_at||b.created_at)-new Date(a.completed_at||a.created_at)));
  },[canJobAct,selBuilding,profile,pendingJobs,canSeeBothDepts]);
  const zChip=(j)=>{const r=ZR[j?.zorluk];if(!r)return null;const ed=canZor(j);
    return(<span role={ed?"button":undefined} aria-label={ed?"Zorluğu değiştir":undefined} onClick={ed?(e)=>{e.stopPropagation();openZor(j);}:undefined}
      style={{...S.tag(r.bg,r.c),cursor:ed?"pointer":"default",padding:ed?"5px 10px":"3px 8px"}}>⚙️ {r.ad} · {jPuan(j)}p{ed&&j.zorluk_kaynak!=="sef"&&j.zorluk_kaynak!=="ai"?" ?":""}</span>);};
  // v5.48: aylık işler sayfası ve iş düzeltme ekranı (Aylik.jsx) için ortak araçlar
  const aylikT={C,S,supabase,bildir:setToast,uploadFoto:uploadJobPhoto,bina:selBuilding||profile?.building_id,ZR,
    zorAc:is=>openZor(pendingJobs.find(x=>x.id===is.id)||{id:is.id,is_no:is.is_no,title:is.baslik,zorluk:is.z,is_tipi:null,puan_ozel:is.z===5?is.puan:null,zorluk_kaynak:is.neden?"ai":"oto",zorluk_neden:is.neden})};
  const yukTik=useMemo(()=>pendingJobs.map(j=>`${j.id}${j.status}${j.claimed_by||""}${j.bekle_bas?1:0}`).join("|"),[pendingJobs]); // iş durumu değişince iş yükü tazelenir
  useEffect(()=>{if(session&&canJobAct)fetchPushIds();},[session,canJobAct,fetchPushIds]);
  // v5.49: "Günlük kontrol" bildirimine dokununca o sayfa açılır (uygulama kapalıyken adresten, açıkken servis çalışanından)
  useEffect(()=>{if(!session||!profile)return;const git=x=>{if(x==="kontrol"&&canJobAct)setPage("kontrol");};
    try{const q=new URLSearchParams(window.location.search),x=q.get("sayfa");if(x){q.delete("sayfa");window.history.replaceState(window.history.state,"",window.location.pathname+(q.toString()?"?"+q:"")+window.location.hash);git(x);}}catch(e){}
    const f=e=>git(e.data?.sayfa);try{navigator.serviceWorker?.addEventListener("message",f);}catch(e){}return()=>{try{navigator.serviceWorker?.removeEventListener("message",f);}catch(e){}};},[session,profile,canJobAct]);
  // v5.40: Telegram
  const fetchTg=useCallback(async()=>{try{const{data,error}=await supabase.rpc('tg_durum',{p_bina:selBuilding||null});if(!error&&data&&data.ok)setTgDurum(data);}catch(e){}},[selBuilding]);
  useEffect(()=>{if(!session)return;fetchTg();
    const f=()=>{if(!document.hidden){fetchTg();if(canJobAct)fetchPushIds();}};
    document.addEventListener("visibilitychange",f);return()=>document.removeEventListener("visibilitychange",f);},[session,fetchTg,canJobAct,fetchPushIds]);
  const acTg=url=>{let w=null;try{w=window.open(url,"_blank");}catch(e){}if(!w)window.location.href=url;};
  async function linkTelegram(){
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc('tg_link_code');if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Bağlantı linki alınamadı"));
      else{setToast("📲 Telegram açılıyor — botta \"Başlat\"a dokun");acTg(data.url);}
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function unlinkTelegram(){
    if(!window.confirm("Telegram bağlantısı kaldırılsın mı? İş bildirimleri artık Telegram'a gelmez."))return;
    try{await supabase.rpc('tg_cikar');await fetchTg();setToast("Telegram bağlantısı kaldırıldı");}catch(e){setToast("Hata: "+(e?.message||""));}
  }
  async function tgEsle(tgId,val){ // v5.41: gruptaki Telegram kişisini personele / talep sahibine eşle
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc('tg_user_esle',{p_tg:Number(tgId),p_pid:val&&val!=="talep"?val:null,p_rol:val==="talep"?"talep":null});
      if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Eşleştirilemedi"));
      else{setToast(val?"✅ Eşleştirildi":"Eşleştirme kaldırıldı");await fetchTg();}
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function linkTgGroup(){
    setSubmitting(true);
    try{const{data,error}=await supabase.rpc('tg_group_code',{p_bina:selBuilding||null});if(error)throw error;
      if(!data?.ok)setToast("⚠ "+(data?.hata||"Grup linki alınamadı"));
      else{setToast("👥 Telegram'da ekip grubunu seç — bot gruba eklenip bağlanır");acTg(data.url);}
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  useEffect(()=>{if(!session)return;let m=true;
    supabase.from('app_meta').select('key,value').in('key',['oto_atama_acil_dk','oto_atama_normal_dk']).then(({data})=>{
      if(!m||!Array.isArray(data))return;const g=k=>{const n=parseInt((data.find(x=>x.key===k)||{}).value,10);return n>0?n:null;};
      setOtoDk({acil:g('oto_atama_acil_dk')||10,normal:g('oto_atama_normal_dk')||60});},()=>{});
    return()=>{m=false;};},[session]);
  const pushOff=id=>Array.isArray(pushIds)&&!pushIds.includes(id);
  const deptLock=canSeeBothDepts?null:(profile?.department||"mekanik"); // sef kendi departmanina kilitli
  const bMaintPlans=useMemo(()=>maintPlans.filter(p=>p.active!==false
    &&(!p.building_id||p.building_id===selBuilding)
    &&(!deptLock||(p.discipline||"mekanik")===deptLock)),[maintPlans,selBuilding,deptLock]);
  const mtLogOf=useCallback((planId,period)=>maintLogs.find(l=>l.plan_id===planId&&l.building_id===selBuilding&&l.period===period)||null,[maintLogs,selBuilding]);
  const mtStatusOf=useCallback((planId,period)=>mtLogOf(planId,period)?.status||"planned",[mtLogOf]);
  // Bu ay vadesi gelen plan-ay ciftleri
  const mtThisMonth=useMemo(()=>{const cp=curPer();
    return bMaintPlans.filter(p=>(Array.isArray(p.months)?p.months:[]).includes(cp)).map(p=>({plan:p,period:cp}));},[bMaintPlans]);
  // Geciken: geçmiş ay ya da bu ay günü geçmiş, kapanmamış bakım
  const mtOverdue=useMemo(()=>{const cp=curPer(),bg=todayStr(),out=[];
    bMaintPlans.forEach(p=>{(Array.isArray(p.months)?p.months:[]).forEach(m=>{if(m>cp)return;const lg=mtLogOf(p.id,m),st=lg?.status||"planned";if(st==="done"||st==="skipped")return;
      const g=lg?.gun||bakimGunu(p.gun,m,isWorkday);if(m<cp||(g&&g<bg))out.push({plan:p,period:m});});});
    return out.sort((a,b)=>a.period.localeCompare(b.period));},[bMaintPlans,mtLogOf]);
  const mtOpenThisMonth=useMemo(()=>mtThisMonth.filter(x=>{const st=mtStatusOf(x.plan.id,x.period);return st!=="done"&&st!=="skipped"&&!mtOverdue.some(o=>o.plan.id===x.plan.id&&o.period===x.period);}),[mtThisMonth,mtStatusOf,mtOverdue]);
  const canMtAct=useCallback((plan)=>isAdmin||(isChef&&(profile?.department||"mekanik")===(plan?.discipline||"mekanik")),[isAdmin,isChef,profile]);
  // ═══ Gunduz/Gece is devri turetilmis veriler ═══
  const pjToday=todayStr();
  const pjNotDoneToday=useMemo(()=>bPJobs.filter(j=>j.status==="not_done"&&String(j.job_date||"")===pjToday),[bPJobs,pjToday]);
  const pjOpen=useMemo(()=>bPJobs.filter(j=>j.status==="open"),[bPJobs]);
  const pjDay=useMemo(()=>pjOpen.filter(j=>(j.shift||"day")==="day").sort(jobSort),[pjOpen]);
  const pjNight=useMemo(()=>pjOpen.filter(j=>(j.shift||"day")==="night").sort(jobSort),[pjOpen]);
  const pjMine=useMemo(()=>pjNight.filter(j=>inJob(j,profile?.id)),[pjNight,profile]);
  useEffect(()=>{if(pjOpen.length===0)return;const iv=setInterval(()=>setJobTick(t=>t+1),60000);return()=>clearInterval(iv);},[pjOpen.length]);
  // Gece ekibi: 08:00'den önce dün akşam başlayan gece, sonrası bu akşamki gece (çizelge; yoksa bugünkü yoklama)
  const nightKey=nightDateStr(),dayKey=dayDateStr();
  const nightCrew=useMemo(()=>{
    const plan=(shByDate[nightKey]||[]).filter(s=>s.shift_type==="night").map(s=>s.personnel_id);
    const ids=plan.length>0?plan:(nightKey===todayStr()?attendance.filter(a=>a.shift==="night").map(a=>a.personnel_id):[]);
    return bProfiles.filter(u=>ids.includes(u.id)&&(u.active||plan.length>0)&&(!deptLock||(u.department||"mekanik")===deptLock));},[attendance,bProfiles,deptLock,shByDate,nightKey]);
  // Gündüz ekibi: sıradaki gündüz vardiyası (17:00 sonrası yarın); çizelge yoksa birimdeki aktif personel
  const dayCrew=useMemo(()=>{
    const plan=(shByDate[dayKey]||[]).filter(s=>s.shift_type==="day"||s.shift_type==="weekend_day").map(s=>s.personnel_id);
    return bProfiles.filter(u=>(plan.length>0?plan.includes(u.id):u.active)&&(u.user_role==="personnel"||u.user_role==="viewer"||u.job_manager)
      &&(!deptLock||(u.department||"mekanik")===deptLock));},[bProfiles,deptLock,shByDate,dayKey]);

  // v5.39: "Otomatik" seçiliyken sıradaki kişi tahmini (kesin seçimi sunucu yapar: job_pick)
  const otoAday=(crew,gece)=>{
    const bugun=todayStr();
    const uygun=crew.filter(u=>u.active&&u.user_role!=="admin"&&u.user_role!=="amir"&&(gece||u.user_role!=="chef"||!!u.job_manager)
      &&!attendance.some(a=>a.personnel_id===u.id&&a.status==="absent"&&String(a.att_date)===bugun&&(a.shift||"day")===(gece?"night":"day"))
      &&!leavesState.some(l=>l.personnel_id===u.id&&l.status==="approved"&&l.leave_type!=="hourly"&&Array.isArray(l.dates)&&l.dates.includes(bugun)));
    if(uygun.length===0)return null;
    const son=id=>{let m=0;bPJobs.forEach(j=>{if(j.assigned_to===id){const t=new Date(j.claim_from||j.created_at).getTime();if(t>m)m=t;}});return m;};
    return uygun.map(u=>({u,n:pjOpen.filter(j=>inJob(j,u.id)).length,p:pushOff(u.id)?1:0,s:son(u.id)}))
      .sort((a,b)=>a.n-b.n||a.p-b.p||a.s-b.s)[0];
  };

  // Notification system
  const notifTimes=useRef({});
  const notifications=useMemo(()=>{
    if(!profile)return[];
    const notifs=[];
    const now=Date.now();
    const sevenDaysAgo=new Date(now-7*24*60*60*1000).toISOString();
    // My recently approved/rejected leaves
    leavesState.filter(l=>l.personnel_id===profile.id&&l.status==="approved"&&!String(l.reason||"").startsWith("[Otomatik]")&&(l.updated_at||l.created_at)>sevenDaysAgo).forEach(l=>{
      const isAnn=l.leave_source==="annual";
      const days=Array.isArray(l.dates)?l.dates.length:0;
      notifs.push({id:"la-"+l.id,type:"success",icon:"✅",text:`${isAnn?"Yıllık":"Mesai"} izniniz onaylandı (${days} gün)`,time:l.updated_at||l.created_at});
    });
    leavesState.filter(l=>l.personnel_id===profile.id&&l.status==="rejected"&&(l.updated_at||l.created_at)>sevenDaysAgo).forEach(l=>{
      notifs.push({id:"lr-"+l.id,type:"error",icon:"❌",text:"İzin talebiniz reddedildi",time:l.updated_at||l.created_at});
    });
    // My recently approved/rejected overtimes
    overtimes.filter(o=>o.personnel_id===profile.id&&o.status==="approved"&&(o.updated_at||o.created_at)>sevenDaysAgo).forEach(o=>{
      notifs.push({id:"oa-"+o.id,type:"success",icon:"✅",text:`Mesai onaylandı (${o.hours} sa → ${o.leave_hours} sa izin)`,time:o.updated_at||o.created_at});
    });
    overtimes.filter(o=>o.personnel_id===profile.id&&o.status==="rejected"&&(o.updated_at||o.created_at)>sevenDaysAgo).forEach(o=>{
      notifs.push({id:"or-"+o.id,type:"error",icon:"❌",text:"Mesai talebiniz reddedildi",time:o.updated_at||o.created_at});
    });
    // Ücreti ödenen mesailerim (son 7 gün)
    {const od=overtimes.filter(o=>o.personnel_id===profile.id&&Number(o.paid_hours)>0&&o.paid_at&&o.paid_at>sevenDaysAgo);
      if(od.length>0){const lh=Math.round(od.reduce((t,o)=>t+Number(o.paid_leave_hours||0),0)*10)/10;
        notifs.push({id:"otpaid",type:"info",icon:"💵",text:`${od.length} mesainin ücreti ödendi — izin hakkından ${lh} sa düşüldü`,time:od.reduce((m,o)=>o.paid_at>m?o.paid_at:m,"")});}}
    // Elle düzeltilen mesaim (son 7 gün)
    (adjs||[]).filter(a=>a.personnel_id===profile.id&&!a.geri_at&&new Date(a.created_at).toISOString()>sevenDaysAgo).forEach(a=>{const iz=Number(a.izin_saat||0);
      notifs.push({id:"adj-"+a.id,type:iz<0?"warning":"success",icon:"⚖️",text:`${a.neden}: ${fNum(Math.abs(iz))} sa mesai izni ${iz<0?"düşüldü":"eklendi"}`,time:new Date(a.created_at).toISOString()});});
    // Pending approvals (chef/admin)
    if(isChef||isAdmin){
      const pc=pendOTs.length+pendLVs.length;
      if(pc>0)notifs.push({id:"pend",type:"warning",icon:"⏳",text:`${pc} onay bekleyen talep var`,time:new Date().toISOString()});
    }
    // Vote reminder
    // Low stock (chef/admin)
    if((isChef||isAdmin)&&bMaterials.filter(m=>m.current_stock<=m.min_stock&&m.min_stock>0).length>0)notifs.push({id:"stock",type:"error",icon:"📦",text:`${bMaterials.filter(m=>m.current_stock<=m.min_stock&&m.min_stock>0).length} malzeme kritik seviyede`,time:new Date().toISOString()});
    if(shToday&&shToday.shift_type==="night")notifs.push({id:"shnight",type:"info",icon:"🌙",text:"Bu gece nöbetçisiniz — 17:00\u201308:00",time:new Date().toISOString()});
    if(shToday&&shToday.source==="substitute")notifs.push({id:"shsub",type:"warning",icon:"🔄",text:shToday.original_personnel_id?`Bugün ${getU(shToday.original_personnel_id)?.full_name||"bir arkadaşınız"} yerine vardiyadasınız`:"Bugünkü vardiyanız sonradan yazıldı",time:new Date().toISOString()});
    if(nbYakin.length>0)notifs.push({id:"nbbos",type:"error",icon:"🌙",text:`${fDS(nbYakin[0].gun)} · ${boslukYazi(nbYakin[0])}${nbYakin.length>1?` (+${nbYakin.length-1})`:""}`,time:new Date().toISOString()});
    if((isChef||isAdmin)&&revDue.length>0)notifs.push({id:"review",type:"warning",icon:"📋",text:`${revDueAll.length} arıza değerlendirme bekliyor`,time:new Date().toISOString()});
    if(fmWaitingFaults.length>0)notifs.push({id:"fmwait",type:"warning",icon:"🧰",text:`${fmWaitingFaults.length} arıza malzeme bekliyor`,time:new Date().toISOString()});
    if((isChef||isAdmin)&&mtOverdue.length>0)notifs.push({id:"mtlate",type:"error",icon:"🛠",text:`${mtOverdue.length} bakım gecikmiş`,time:new Date().toISOString()});
    if((isChef||isAdmin)&&mtOpenThisMonth.length>0)notifs.push({id:"mtnow",type:"warning",icon:"🛠",text:`${mtOpenThisMonth.length} bakımın vadesi bu ay`,time:new Date().toISOString()});
    if(myOpenFlags.length>0)notifs.push({id:"absflag",type:"error",icon:"⚠",text:`${myOpenFlags.length} kayıt dışı devamsızlık — 48 saat içinde izin talebi gir`,time:myOpenFlags[0].created_at});
    myClosedFlags.filter(f=>f.status==="deducted").forEach(f=>notifs.push({id:"absded-"+f.id,type:"error",icon:"🔴",text:`${fDS(f.flag_date)}: 8 saat mesai izninden düşüldü`,time:f.resolved_at||f.created_at}));
    const iso=x=>{const t=new Date(x);return isNaN(t)?"":t.toISOString();};
    const enGec=a=>a.reduce((m,x)=>{const t=iso(x);return t>m?t:m;},"")||new Date().toISOString();
    // İşin bana düştüğü an: son atama/vardiya başı (claim_from); ileri tarihliyse şimdi
    const isTime=j=>j.claim_from?new Date(Math.min(new Date(j.claim_from).getTime(),now)).toISOString():j.created_at;
    if(mgrOpenCount>0)notifs.push({id:"absmgr",type:"warning",icon:"⏳",text:`${mgrOpenCount} açık kayıt dışı devamsızlık`,time:enGec(mgrFlags.filter(f=>f.status==="open").map(f=>f.created_at))});
    if(jobAcilBekleyen.length>0)notifs.push({id:"jobacil",type:"error",icon:"🔴",text:`${jobAcilBekleyen.length} acil iş üstlenilmeyi bekliyor`,time:enGec(jobAcilBekleyen.map(isTime))});
    if((isChef||isAdmin||!!profile?.job_manager)&&pjOverdue.length>0)notifs.push({id:"joblate",type:"error",icon:"⏰",text:`${pjOverdue.length} iş emrinin süresi geçti`,time:enGec(pjOverdue.map(j=>j.due_at))});
    if(pjMine.length>0)notifs.push({id:"pjnight",type:"warning",icon:"🌙",text:`${pjMine.length} gece işi size atandı`,time:enGec(pjMine.map(isTime))});
    // Metni değişmeyen bildirimin zamanı korunur: yeniden hesaplamada rozet tekrar yanmaz
    const once=notifTimes.current,yeni={};
    notifs.forEach(n=>{const o=once[n.id];if(o&&o.text===n.text)n.time=o.time;yeni[n.id]={text:n.text,time:n.time};});
    notifTimes.current=yeni;
    // Sort by time desc
    return notifs.sort((a,b)=>(b.time||"").localeCompare(a.time||""));
  },[profile,leavesState,overtimes,adjs,pendOTs,pendLVs,bMaterials,isChef,isAdmin,mtOverdue,mtOpenThisMonth,pjMine,fmWaitingFaults,fmRequested,revDue,revDueAll,shToday,profileMap,myOpenFlags,myClosedFlags,mgrOpenCount,mgrFlags,jobAcilBekleyen,pjOverdue,nbYakin]);

  const unreadNotifs=useMemo(()=>{
    try{const lastSeen=localStorage.getItem("notif_seen")||"";return notifications.filter(n=>n.time>lastSeen).length;}catch(e){return notifications.length;}
  },[notifications]);

  // v5.43: Android geri tuşu / iPhone kenardan kaydırma: önce en üstteki pencereyi kapatır, sonra ana sayfaya döner.
  // Açık pencere = [data-geri] işaretli arka plan (tıklanınca pencere kapanır). Ana sayfada geri = uygulamadan çıkış.
  const[geriTik,setGeriTik]=useState(0);
  const geriYut=useRef(0);
  const anaSayfa=isAmir?"faults":"dashboard";
  useEffect(()=>{
    try{const ac=!!document.querySelector("[data-geri]")||(!!session&&!!profile&&page!==anaSayfa);
      const bizde=!!(window.history.state&&window.history.state.ibbGeri);
      if(ac&&!bizde)window.history.pushState({ibbGeri:1},"");
      else if(!ac&&bizde&&geriYut.current===0){geriYut.current++;window.history.back();} // v5.47: geri dönüş sürerken ikinci kez çağrılırsa uygulamadan çıkıyordu
    }catch(e){}
  });
  useEffect(()=>{
    const h=()=>{
      if(geriYut.current>0){geriYut.current--;setGeriTik(t=>t+1);return;}
      try{const els=[...document.querySelectorAll("[data-geri]")];
        if(els.length){let ust=els[0],uz=-1;els.forEach(el=>{const z=Number(window.getComputedStyle(el).zIndex)||0;if(z>=uz){uz=z;ust=el;}});ust.click();}
        else if(page!==anaSayfa)setPage(page==="otpay"?"otadj":page==="otadj"?"admin":page==="arsiv"?"aylik":anaSayfa);
      }catch(e){}
      setGeriTik(t=>t+1);
    };
    window.addEventListener("popstate",h);return()=>window.removeEventListener("popstate",h);
  },[page,anaSayfa]);
  // v5.45: depo sayımı / fiyat sekmesi açılınca listeyi getir
  useEffect(()=>{if(!session||page!=="depo")return;if(depoTab==="sayim")fetchSayim();else if(depoTab==="fiyat"&&!sayim.fiyat)fetchFiyat();},[session,page,depoTab,selBuilding]);
  // v5.43: personelin kendi haftası (ana sayfa kartı) — 5 dk önbellek
  useEffect(()=>{
    if(!session||!(isPerso||isViewer)||page!=="dashboard")return;
    if(benVerim&&Date.now()-benVerim.ts<5*60000)return;
    let canli=true;const[bas,bit]=donemAralik("bu");
    (async()=>{try{const[r1,r2]=await Promise.all([supabase.rpc("personel_verim",{p_bas:bas,p_bit:bit}),Promise.resolve(supabase.rpc("karnem_ek",{p_bas:bas,p_bit:bit})).catch(()=>({data:null}))]);
      if(canli&&r1.data?.ok)setBenVerim({v:r1.data,ts:Date.now(),ek:r2&&r2.data&&r2.data.ok?r2.data:null});}catch(e){}})();
    return()=>{canli=false;};
  },[session,isPerso,isViewer,page]);

  // Diagnostic: log state types so ErrorBoundary can display them
  useEffect(()=>{
    try{
      const d=[];
      d.push("profiles: "+(Array.isArray(profiles)?"Array("+profiles.length+")":typeof profiles+" "+String(profiles).slice(0,50)));
      d.push("overtimes: "+(Array.isArray(overtimes)?"Array("+overtimes.length+")":typeof overtimes+" "+String(overtimes).slice(0,50)));
      d.push("leavesState: "+(Array.isArray(leavesState)?"Array("+leavesState.length+")":typeof leavesState+" "+String(leavesState).slice(0,50)));
      d.push("buildings: "+(Array.isArray(buildings)?"Array("+buildings.length+")":typeof buildings+" "+String(buildings).slice(0,50)));
      d.push("faults: "+(Array.isArray(faults)?"Array("+faults.length+")":typeof faults+" "+String(faults).slice(0,50)));
      d.push("materials: "+(Array.isArray(materials)?"Array("+materials.length+")":typeof materials+" "+String(materials).slice(0,50)));
      d.push("profile: "+(profile?"id:"+String(profile.id).slice(0,8)+".. name:"+String(profile.full_name):"null"));
      window.__DIAG=d.join("\n");
    }catch(e){window.__DIAG="diag error: "+String(e);}
  });

  if(loading)return(<div style={{...S.app,display:"flex",alignItems:"center",justifyContent:"center",minHeight:"100"+VH}}>{band}<div style={{textAlign:"center"}}><div style={{width:56,height:56,borderRadius:16,background:C.accent,color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px"}}><Ico n="wrench" s={28} w={2}/></div><div style={{color:C.dim,fontSize:14}}>Yükleniyor…</div><div style={{fontSize:12,color:C.muted,marginTop:20}}>Sürüm {APP_VERSION}</div></div></div>);
  if(loadError&&!session)return(<div style={{...S.app,display:"flex",alignItems:"center",justifyContent:"center",minHeight:"100"+VH}}>{band}<div style={{textAlign:"center",padding:24}}><div style={{fontSize:40,marginBottom:16}}>⚠️</div><div style={{color:C.dim,marginBottom:16}}>{loadError}</div><button style={S.btn(C.accent)} onClick={()=>window.location.reload()}>Yenile</button></div></div>);

  if(!session)return(
    <div style={S.app}>{band}<div style={{minHeight:"100"+VH,display:"flex",flexDirection:"column",justifyContent:"center",padding:24}}>
      <div style={{textAlign:"center",marginBottom:32}}>
        <div style={{width:64,height:64,borderRadius:18,background:C.accent,color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px"}}><Ico n="wrench" s={30} w={2}/></div>
        <div style={{fontSize:26,fontWeight:700,letterSpacing:"-0.02em"}}>İBB Teknik Takip</div>
        <div style={{fontSize:14,color:C.dim,marginTop:4}}>Arıza, bakım, mesai ve izin tek yerde</div>
      </div>
      <div style={{background:C.card,borderRadius:20,border:`1px solid ${C.border}`,padding:20}}>
        <div style={{fontSize:17,fontWeight:700,marginBottom:16}}>Giriş yap</div>
        <div style={S.lbl}>E-posta</div>
        <input style={S.inp} type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" placeholder="ornek@ibb.gov.tr" value={login.email} onChange={e=>setLogin(p=>({...p,email:e.target.value}))} onKeyDown={e=>e.key==="Enter"&&doLogin()} autoComplete="email"/>
        <div style={S.lbl}>Şifre</div>
        <div style={{position:"relative"}}>
          <input style={{...S.inp,paddingRight:48}} type={showPwd?"text":"password"} placeholder="Şifreniz" value={login.password} onChange={e=>setLogin(p=>({...p,password:e.target.value}))} onKeyDown={e=>e.key==="Enter"&&doLogin()} autoComplete="current-password"/>
          <button aria-label={showPwd?"Şifreyi gizle":"Şifreyi göster"} onClick={()=>setShowPwd(!showPwd)} style={{position:"absolute",right:2,top:2,width:44,height:44,background:"none",border:"none",color:C.dim,cursor:"pointer",padding:0,display:"flex",alignItems:"center",justifyContent:"center"}}><Ico n={showPwd?"eyeOff":"eye"} s={20}/></button>
        </div>
        {loginErr&&<div style={{color:C.red,fontSize:13,marginBottom:10,textAlign:"center"}}>{loginErr}</div>}
        <button style={{...S.btn(C.accent),minHeight:52,fontSize:16}} onClick={doLogin}>Giriş yap</button>
      </div>
      <div style={{fontSize:12,color:C.muted,textAlign:"center",marginTop:20}}>Sürüm {APP_VERSION}</div>
    </div>{toast&&<div style={S.tst}>{toast}</div>}</div>
  );

  if(!profile){
    // Auto-retry after 2s - token might still be refreshing
    if(session?.user?.id&&!window.__autoRetried){
      window.__autoRetried=true;
      setTimeout(()=>{if(session?.user?.id)loadData(session.user.id);},2500);
    }
    return(<div style={{...S.app,display:"flex",alignItems:"center",justifyContent:"center",minHeight:"100"+VH}}>{band}<div style={{textAlign:"center",padding:24}}>
    <div style={{fontSize:40,marginBottom:16}}>⏳</div>
    <div style={{color:C.dim,marginBottom:8}}>Profil yükleniyor... Tekrar deneniyor.</div>
    <button style={S.btn(C.accent)} onClick={()=>{window.__autoRetried=false;if(session?.user?.id)loadData(session.user.id);else window.location.reload();}}>Tekrar Dene</button>
    <button style={S.btn(C.red)} onClick={doLogout}>Çıkış Yap + Tekrar Giriş</button>
    <div style={{fontSize:12,color:C.muted,marginTop:20}}>Sürüm {APP_VERSION}</div>
    <details style={{marginTop:8,textAlign:"left",fontSize:10,color:C.muted}}>
      <summary style={{cursor:"pointer"}}>🔍 Teşhis</summary>
      <pre style={{whiteSpace:"pre-wrap",background:C.card,border:`1px solid ${C.border}`,padding:8,borderRadius:6,marginTop:6,maxHeight:250,overflow:"auto",fontSize:9}}>{(typeof window!=='undefined'&&window.__LOAD_DEBUG)||"yok"}</pre>
    </details>
  </div></div>);
  }

  const renderPersonDetail=()=>{
    const p=getU(selPerson);if(!p)return<div style={S.emp}>Personel bulunamadi</div>;
    const pOTs=overtimes.filter(o=>o.personnel_id===p.id).sort((a,b)=>(b.work_date||"").localeCompare(a.work_date||""));
    const pLVs=leavesState.filter(l=>l.personnel_id===p.id&&l.status!=="rejected");
    const tOT=totOTH(p.id),tLHV=totLH(p.id),uH=totUsedLV(p.id),rH=remHours(p.id),debt=debtDays(p.id);
    return(<div>
      <button style={S.back} onClick={()=>{setSelPerson(null);setPage("dashboard");}}>&#8592; Geri</button>
      <div style={{...S.crd,cursor:"default"}}>
        <div style={S.row}><div style={S.av(C.accentD,50)}>{ini(p.full_name)}</div><div><div style={{fontSize:16,fontWeight:700}}>{p.full_name}</div><div style={{fontSize:12,color:C.dim}}>{p.role}{p.night_shift?" 🌙":""}</div></div></div>
        <div style={S.stB}>
          <div style={S.st(C.accentD)}><div style={{fontSize:16,fontWeight:800,color:C.accent}}>{fNum(tOT)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Çalışılan</div></div>
          <div style={S.st(C.purpleD)}><div style={{fontSize:16,fontWeight:800,color:C.purple}}>{fNum(tLHV)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>İzin Hakkı</div></div>
          <div style={S.st(C.greenD)}><div style={{fontSize:16,fontWeight:800,color:C.green}}>{uH}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Kullanılan</div></div>
          <div style={S.st(rH<0?C.redD:C.bg)}><div style={{fontSize:16,fontWeight:800,color:rH<0?C.red:C.text}}>{fNum(rH)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>{rH<0?"BORÇ":"Kalan"}</div></div>
        </div>
        {debt>0&&<div style={{marginTop:8,background:C.redD,borderRadius:8,padding:"6px 10px",textAlign:"center"}}><span style={{fontSize:12,color:C.red,fontWeight:700}}>⚠ {debt} gün mesai borcu var</span></div>}
        {paidLH(p.id)>0&&<div style={{marginTop:8,fontSize:12,color:C.dim,textAlign:"center"}}>💵 Ücreti ödenen mesai: {fNum(paidOTH(p.id))} sa → izin hakkından {fNum(paidLH(p.id))} sa düşüldü</div>}
        {isAdmin&&<button style={{...S.btn(C.accentD,C.accent),marginTop:10}} onClick={()=>adjAc(p.id)}>⚖️ Mesaiyi artır / düşür</button>}
        <div style={{marginTop:10,background:"rgba(14,116,144,0.08)",borderRadius:10,padding:12}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
            <div style={{fontSize:13,fontWeight:700,color:C.teal}}>🌴 Yıllık İzin</div>
            <div style={{fontSize:15,fontWeight:800,color:annualRemaining(p.id)>0?C.teal:C.red}}>{annualRemaining(p.id)} gün kalan</div>
          </div>
          <div style={{display:"flex",gap:8,marginBottom:6}}>
            <div style={{flex:1,background:C.tealD,borderRadius:6,padding:"6px 8px",textAlign:"center"}}><div style={{fontSize:16,fontWeight:800,color:C.teal}}>{annualDays(p.id)}</div><div style={{fontSize:9,color:C.dim}}>Toplam</div></div>
            <div style={{flex:1,background:C.greenD,borderRadius:6,padding:"6px 8px",textAlign:"center"}}><div style={{fontSize:16,fontWeight:800,color:C.green}}>{annualUsed(p.id)}</div><div style={{fontSize:9,color:C.dim}}>Kullanılan</div></div>
            <div style={{flex:1,background:annualRemaining(p.id)<=2?C.redD:C.bg,borderRadius:6,padding:"6px 8px",textAlign:"center"}}><div style={{fontSize:16,fontWeight:800,color:annualRemaining(p.id)<=2?C.red:C.text}}>{annualRemaining(p.id)}</div><div style={{fontSize:9,color:C.dim}}>Kalan</div></div>
          </div>
          <div style={{height:5,borderRadius:3,background:C.bg,overflow:"hidden"}}><div style={{height:"100%",borderRadius:3,width:Math.min(100,Math.round((annualUsed(p.id)/Math.max(annualDays(p.id),1))*100))+"%",background:annualRemaining(p.id)<=2?C.red:C.teal}}/></div>
          {(()=>{
            const annualLvs=leavesState.filter(l=>l.personnel_id===p.id&&isAnnualLeave(l)&&l.status!=="rejected");
            if(annualLvs.length===0)return <div style={{fontSize:11,color:C.dim,marginTop:8}}>Henüz yıllık izin kullanılmamış</div>;
            return(<div style={{marginTop:8}}>{annualLvs.sort((a,b)=>{const da=(Array.isArray(a.dates)?a.dates:["-"])[0];const db=(Array.isArray(b.dates)?b.dates:["-"])[0];return db.localeCompare(da);}).map(l=>{const dates=Array.isArray(l.dates)?l.dates:[];return(<div key={l.id} style={{background:C.bg,borderRadius:8,padding:"8px 10px",marginTop:6,border:"1px solid "+C.border,cursor:"pointer"}} onClick={()=>setSelLV(l)}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div style={{display:"flex",flexWrap:"wrap",gap:4}}>{dates.map(d=><span key={d} style={{...S.tag(l.status==="approved"?C.tealD:C.orangeD,l.status==="approved"?C.teal:C.orange),fontSize:10}}>{fDS(d)}</span>)}</div>
                <div style={{display:"flex",alignItems:"center",gap:6}}><span style={{fontSize:13,fontWeight:700}}>{dates.length} gün</span><span style={S.tag(sColor(l.status)+"22",sColor(l.status))}>{sIcon(l.status)}</span></div>
              </div>
              {l.reason&&<div style={{fontSize:10,color:C.dim,marginTop:4}}>{l.reason.replace("[Yıllık İzin] ","")}</div>}
            </div>);})}</div>);
          })()}
        </div>
      </div>
      {(()=>{const l=(adjs||[]).filter(a=>a.personnel_id===p.id);return l.length>0&&<><div style={{...S.sec,marginTop:16}}>⚖️ Elle düzeltmeler</div><div style={{...S.crd,cursor:"default",paddingTop:4,paddingBottom:4}}>{l.map(a=>adjSatir(a,false))}</div></>;})()}
      <div style={{...S.sec,marginTop:16}}><span>⏱</span> Mesai ({pOTs.length})</div>
      {pOTs.length===0&&<div style={{...S.emp,padding:20}}>Kayıt yok</div>}
      {pOTs.map(o=>(<div key={o.id} style={S.crd} onClick={()=>setSelOT(o)}><div style={{display:"flex",justifyContent:"space-between"}}><div><div style={{fontSize:13,fontWeight:600}}>{fD(o.work_date)}</div><div style={{fontSize:11,color:C.dim}}>{o.start_time?.slice(0,5)}→{o.end_time?.slice(0,5)}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:16,fontWeight:800,color:C.accent}}>{o.hours} sa<span style={{color:C.purple,fontSize:12}}> → {o.leave_hours} sa</span></div>{Number(o.paid_hours)>0&&<div style={{...S.tag(C.greenD,C.green),marginBottom:4}}>💵 {o.paid_hours} sa ödendi</div>}<div style={S.tag(sColor(o.status)+"22",sColor(o.status))}>{sIcon(o.status)} {sText(o.status)}</div></div></div>{o.description&&<div style={{fontSize:12,color:C.dim,marginTop:6,borderTop:`1px solid ${C.border}`,paddingTop:6}}>{o.description}</div>}</div>))}
      <div style={{...S.sec,marginTop:16}}><span>🏖</span> Mesai İzni ({pLVs.filter(l=>isOTLeave(l)).length})</div>
      {pLVs.filter(l=>isOTLeave(l)).length===0&&<div style={{...S.emp,padding:20}}>Talep yok</div>}
      {pLVs.filter(l=>isOTLeave(l)).map(l=>{const isHourly=l.leave_type==="hourly";return(<div key={l.id} style={S.crd} onClick={()=>setSelLV(l)}><div style={{display:"flex",justifyContent:"space-between",alignItems:"start"}}><div>{isHourly?<div><div style={{...S.tag(C.blueD,C.blue),marginBottom:4}}>🕐 Saatlik</div><div style={{fontSize:12}}>{fDS(l.dates?.[0])} {l.leave_start_time?.slice(0,5)}-{l.leave_end_time?.slice(0,5)}</div></div>:<div style={{display:"flex",flexWrap:"wrap",gap:4}}>{(Array.isArray(l.dates)?l.dates:[]).map(d=><span key={d} style={S.tag(l.status==="approved"?C.greenD:C.orangeD,l.status==="approved"?C.green:C.orange)}>{fDS(d)}</span>)}</div>}</div><div style={{textAlign:"right"}}><div style={{fontSize:16,fontWeight:700}}>{isHourly?l.total_hours+" sa":(Array.isArray(l.dates)?l.dates.length:0)+" gün"}</div><div style={S.tag(sColor(l.status)+"22",sColor(l.status))}>{sIcon(l.status)}</div>{l.leave_doc_url&&<div style={{fontSize:10,color:C.green,marginTop:2}}>📄</div>}</div></div>{l.reason&&<div style={{fontSize:11,color:/borç|borc/.test(l.reason)?C.red:C.dim,marginTop:4}}>{l.reason}</div>}</div>);})}
    </div>);
  };

  // ===== FAULT SYSTEM =====
  const canEditFault=isAdmin||isChef||isViewer;
  const canAddFault=!isAmir; // amir salt-görür, diğer herkes arıza ekleyebilir
  const isOwnFault=(f)=>f?.created_by===profile?.id;

  async function submitFault(){
    if(!faultForm.title||!faultForm.location){setToast("⚠ Başlık ve konum zorunlu");return;}
    if(!faultForm.detected_date){setToast("⚠ Tespit tarihi seçin");return;}
    setSubmitting(true);
    try{
      let photoUrls=[...(faultForm.photos||[])];
      if(faultForm.editId){
        // Edit mode
        await supabase.from('faults').update({title:faultForm.title,location:faultForm.location,description:faultForm.description||"",photos:photoUrls,detected_date:faultForm.detected_date,fault_type:faultForm.fault_type,material_needed:faultForm.material_needed||""}).eq('id',faultForm.editId);
        await fetchFaults();
        setToast("✓ Arıza güncellendi");
      } else {
        // New fault
        const{data:inserted}=await supabase.from('faults').insert({title:faultForm.title,location:faultForm.location,description:faultForm.description||"",photos:photoUrls,detected_date:faultForm.detected_date,fault_type:faultForm.fault_type,material_needed:faultForm.material_needed||"",building_id:selBuilding,created_by:profile.id}).select().single();
        if(inserted&&faultForm.services.length>0){
          const svcRows=faultForm.services.map(s=>({fault_id:inserted.id,service_name:s.service_name,visit_date:s.visit_date,notes:s.notes||"",created_by:profile.id}));
          await supabase.from('fault_services').insert(svcRows);
          await fetchFaultServices();
        }
        await fetchFaults();
        setToast("✓ Arıza kaydedildi");
      }
      setFaultForm({title:"",location:"",description:"",detected_date:"",photos:[],services:[],fault_type:"service",material_needed:""});
      setFaultPhotoFiles([]);setModNewFault(false);
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function updateFaultData(id,updates){
    setSubmitting(true);
    try{await supabase.from('faults').update(updates).eq('id',id);await fetchFaults();setToast("✓ Güncellendi");}
    catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  // v5.45: arıza silme (yalnız yönetici düğmesi; önceden tanımsızdı, basınca uygulama hata veriyordu)
  async function deleteFault(id){
    setSubmitting(true);
    try{const{error}=await supabase.from('faults').delete().eq('id',id);if(error)throw error;
      setDeleteConfirm(null);setSelFault(null);await fetchFaults();setToast("🗑 Arıza silindi");}
    catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  async function submitService(faultId){
    if(!serviceForm.service_name){setToast("⚠ Servis adı zorunlu");return;}
    if(!serviceForm.visit_date){setToast("⚠ Ziyaret tarihi seçin");return;}
    setSubmitting(true);
    try{
      await supabase.from('fault_services').insert({fault_id:faultId,service_name:serviceForm.service_name,visit_date:serviceForm.visit_date,notes:serviceForm.notes||"",created_by:profile.id});
      await fetchFaultServices();
      setServiceForm({service_name:"",visit_date:"",notes:""});setModAddService(false);
      setToast("✓ Servis kaydı eklendi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  const renderFaults=()=>{
    const activeFaults=bFaults.filter(f=>f.status==="active");
    const resolvedFaults=bFaults.filter(f=>f.status==="resolved");
    const canSeeResolved=isAdmin||isViewer||isChef||isAmir;
    const list=(faultTab==="jobs"||faultTab==="asansor"||faultTab==="bakim")?[]:(canSeeResolved?(faultTab==="active"?activeFaults:resolvedFaults):activeFaults);
    const openJobs=bPJobs.filter(j=>j.status==="open");
    const doneJobs=bPJobs.filter(j=>j.status==="done").slice(0,15);
    const tsTxt=x=>new Date(x).toLocaleString("tr-TR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
    const hmTxt=x=>new Date(x).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"});
    const jobCard=(j)=>{
      const pr=PRI[j.priority||"normal"]||PRI.normal;
      const now=Date.now()+jobTick*0;
      const due=j.due_at?new Date(j.due_at).getTime():null;
      const over=due!==null&&due<now;
      const cb=getU(j.created_by),asg=getU(j.assigned_to),clm=getU(j.claimed_by);
      const rs=Array.isArray(j.reasons)?j.reasons:[];
      const isNight=(j.shift||"day")==="night";
      const mine=inJob(j,profile?.id);
      const canClose=canJobAct||mine;
      const canDel=isAdmin||((isChef||isJobMgr)&&(!profile?.building_id||j.building_id===profile.building_id))||j.created_by===profile?.id;
      const adlar=jobNames(j);
      const canClaim=!j.claimed_by&&!isAmir&&(mine
        ||(!j.assigned_to&&(canJobAct||j.priority==="acil"||(j.department||"mekanik")===(profile?.department||"mekanik"))));
      // 30 dk saati: vardiya başından / son atamadan (sunucu: claim_from)
      const bekleDk=Math.floor((now-new Date(j.claim_from||j.created_at).getTime())/60000);
      // v5.39: otomatik işte devire kalan süre; adım saatleri
      const otoKalan=j.assign_mode==="auto"&&!j.claimed_at&&j.assigned_to&&(j.reassigns||0)<2?(j.priority==="acil"?otoDk.acil:otoDk.normal)-bekleDk:null;
      const pas=Array.isArray(j.passed_over)?j.passed_over:[];
      const dkA=(a,b)=>Math.max(0,Math.round((new Date(b).getTime()-new Date(a).getTime())/60000));
      return(<div key={j.id} style={{...S.crd,cursor:"default",border:over?`2px solid ${C.red}`:`1px solid ${C.border}`,borderLeft:`4px solid ${pr[2]}`}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:14,fontWeight:700}}>{j.is_no?<span style={{color:C.muted,fontWeight:600,marginRight:6}}>#{j.is_no}</span>:null}{j.title}</div>
            {j.location&&<div style={{fontSize:11,color:C.text,marginTop:2}}>📍 {j.location}</div>}
            {j.description&&<div style={{fontSize:12,color:C.dim,marginTop:2,whiteSpace:"pre-wrap"}}>{j.description}</div>}
            {(j.request_photo||(Array.isArray(j.extra_photos)&&j.extra_photos.length>0))&&<div style={{fontSize:11,marginTop:4,display:"flex",gap:10,flexWrap:"wrap"}}>
              {j.request_photo&&<a href={j.request_photo} target="_blank" rel="noreferrer" style={{color:C.accent}}>📷 Talep fotoğrafı</a>}
              {(Array.isArray(j.extra_photos)?j.extra_photos:[]).map((u,i)=><a key={i} href={u} target="_blank" rel="noreferrer" style={{color:C.accent}}>📷 Ek {i+1}</a>)}
            </div>}
            {j.requester&&<div style={{fontSize:11,color:C.text,marginTop:4}}>🙋 {j.requester}{j.requester_unit?` · ${j.requester_unit}`:""}{j.requester_phone?<> · <a href={`tel:${j.requester_phone}`} style={{color:C.accent,textDecoration:"none"}}>📞 {j.requester_phone}</a></>:null}</div>}
            <div style={{fontSize:10,color:C.muted,marginTop:4}}>{j.source==="form"?"🧾 Talep formu":j.source==="paste"?`📲 WhatsApp · ${cb?.full_name||"—"}`:j.source==="telegram"?`✈️ Telegram · ${cb?.full_name||j.requester||"—"}`:(cb?.full_name||"—")} • {tsTxt(j.created_at)}</div>
          </div>
          <div style={{textAlign:"right",flexShrink:0}}>
            <div style={S.tag(pr[2]+"22",pr[2])}>{pr[0]} {pr[1]}</div>
            {j.zorluk&&canJobAct&&<div style={{marginTop:5}}>{zChip(j)}</div>}
            {due!==null&&<div style={{fontSize:11,fontWeight:700,color:over?C.red:(due-now<3600000?C.orange:C.dim),marginTop:4}}>{over?"⏰ ":"⏳ "}{kalanTxt(j.due_at,now)}</div>}
            {due!==null&&<div style={{fontSize:9,color:C.muted}}>son: {fDue(j.due_at)}</div>}
          </div>
        </div>
        <div style={{display:"flex",gap:6,marginTop:8,flexWrap:"wrap"}}>
          {isNight&&<div style={S.tag(C.blueD,C.blue)}>🌙 Gece</div>}
          <div style={S.tag(C.bg,asg?C.text:C.muted)}>{adlar.length>1?"👥":"👤"} {adlar.length>0?adlar.join(" + "):"Ekip — ilk üstlenen"}</div>
          {j.assign_mode==="auto"&&<div style={S.tag(C.purpleD,C.purple)}>🤖 Otomatik</div>}
          {pas.length>0&&<div style={S.tag(C.orangeD,C.orange)}>↪ {pas.length} kez devredildi{canJobAct?`: ${pas.map(id=>(getU(id)?.full_name||"?").split(" ")[0]).join(", ")}`:""}</div>}
          {j.arrived_at&&<div style={S.tag(C.tealD,C.teal)}>📍 Sahada {hmTxt(j.arrived_at)}</div>}
          {j.bekle_bas&&<div style={S.tag(C.orangeD,C.orange)}>⏸️ {BEKLE_AD[j.bekle_neden]||"Bekliyor"} · {sureKisa(j.bekle_bas)}</div>}
          {(j.geri_sayisi||0)>0&&<div style={S.tag(C.redD,C.red)}>🔁 Talep sahibi geri açtı{j.geri_sayisi>1?` ×${j.geri_sayisi}`:""}</div>}
          {j.is_tipi==="stok_sayim"&&<div style={S.tag(C.purpleD,C.purple)}>📦 Depo → Sayım ekranından girilir</div>}
          {clm?<div style={S.tag(C.greenD,C.green)}>👷 {clm.full_name} üstlendi {j.claimed_at?hmTxt(j.claimed_at):""}</div>
            :otoKalan!==null&&bekleDk>=0?<div style={S.tag(otoKalan<=3||mine?C.redD:C.orangeD,otoKalan<=3||mine?C.red:C.orange)}>⏱ {otoKalan>0?`${otoKalan} dk içinde üstlenilmezse sıradakine geçer`:"sıradakine geçiyor"}</div>
            :j.priority==="acil"&&(bekleDk<0
              ?<div style={S.tag(C.blueD,C.blue)}>🕔 {hmTxt(j.claim_from)}'de vardiyaya düşer</div>
              :<div style={S.tag(bekleDk>=30?C.redD:C.orangeD,bekleDk>=30?C.red:C.orange)}>⚠ {bekleDk} dk'dır üstlenilmedi</div>)}
        </div>
        {j.claimed_at&&<div style={{fontSize:10,color:C.muted,marginTop:6}}>🕒 Açıldı {hmTxt(j.created_at)} → Üstlendi {hmTxt(j.claimed_at)} ({dkA(j.claim_from&&new Date(j.claim_from)>new Date(j.created_at)?j.claim_from:j.created_at,j.claimed_at)} dk){j.arrived_at?` → Vardı ${hmTxt(j.arrived_at)} (${dkA(j.claimed_at,j.arrived_at)} dk)`:""}</div>}
        {j.carried_from&&<div style={{background:C.bg,borderRadius:8,padding:"6px 9px",marginTop:8,fontSize:11,color:C.orange,border:`1px solid ${C.orange}33`}}>↩ Geceden aktarıldı: {j.not_done_reason||"—"}</div>}
        {rs.length>0&&<div style={{background:C.bg,borderRadius:8,padding:8,marginTop:8}}>
          <div style={{fontSize:10,fontWeight:700,color:C.orange,marginBottom:4}}>📝 YAPILAMAMA SEBEPLERİ</div>
          {rs.map((r,i)=><div key={i} style={{fontSize:11,color:C.dim,marginTop:2}}>• <b style={{color:C.text}}>{r.by}</b> ({tsTxt(r.at)}): {r.text}</div>)}
        </div>}
        <div style={{display:"flex",gap:8,marginTop:10,flexWrap:"wrap"}}>
          {canClaim&&<button style={{...S.btnS(j.priority==="acil"?C.red:C.accent,"#fff"),flex:"1 1 170px",padding:"10px 12px"}} disabled={submitting} onClick={()=>claimJob(j)}>👷 Üstlendim, gidiyorum</button>}
          {mine&&!isAmir&&j.claimed_by&&!j.arrived_at&&<button style={{...S.btnS(C.teal,"#fff"),flex:"1 1 150px",padding:"10px 12px"}} disabled={submitting} onClick={()=>arriveJob(j)}>📍 Vardım, başladım</button>}
          {j.bakim_plan&&!isAmir&&maintPlans.some(p=>p.id===j.bakim_plan)&&<button style={{...S.btnS(C.accentD,C.accent),flex:"1 1 130px",padding:"10px 12px"}} onClick={()=>setModForm({plan:maintPlans.find(p=>p.id===j.bakim_plan),donem:j.bakim_donem})}>📋 Cihaz formları</button>}
          {canJobAct&&<button style={{...S.btnS(C.bg,C.text),flex:"1 1 70px"}} disabled={submitting} onClick={()=>{setAsgSel([j.assigned_to,...(Array.isArray(j.team)?j.team:[])].filter(Boolean));setModAssign(j);}}>👤 Ata</button>}
          {canJobAct&&j.is_tipi!=="stok_sayim"&&<button style={{...S.btnS(C.bg,C.text),flex:"1 1 80px"}} disabled={submitting} onClick={()=>setModDuz(isSatiri(j))}>✏️ Düzelt</button>}
          {!isNight&&canJobAct&&<button style={{...S.btnS(C.blueD,C.blue),flex:"1 1 120px"}} disabled={submitting} onClick={()=>pjOpenNightPick(j)}>🌙 Geceye Devret</button>}
          {j.bekle_bas&&(mine||canJobAct)&&!isAmir&&<button style={{...S.btnS(C.orange,"#fff"),flex:"1 1 150px",padding:"10px 12px"}} disabled={submitting} onClick={()=>devamEt(j)}>▶️ Devam ediyorum</button>}
          {canClose&&<button style={{...S.btnS(C.greenD,C.green),flex:"1 1 100px"}} disabled={submitting} onClick={()=>completePendingJob(j)}>{j.is_tipi==="stok_sayim"?"📦 Sayımı yap":"✅ Yapıldı"}</button>}
          {!j.bekle_bas&&j.claimed_by&&(mine||canJobAct)&&!isAmir&&j.is_tipi!=="stok_sayim"&&<button style={{...S.btnS(C.orangeD,C.orange),flex:"1 1 100px"}} disabled={submitting} onClick={()=>openBekle(j)}>⏸️ Bekliyor</button>}
          {isNight&&canClose&&<button style={{...S.btnS(C.redD,C.red),flex:"1 1 110px"}} disabled={submitting} onClick={()=>pjNotDone(j)}>✗ Yapılamadı</button>}
          {!isNight&&<button style={{...S.btnS(C.orangeD,C.orange),flex:"1 1 90px"}} onClick={()=>addPjReason(j)}>📝 Sebep</button>}
          {canDel&&<button style={{...S.btnS(C.bg,C.muted),flex:"0 0 auto",padding:"10px 12px"}} disabled={submitting} onClick={()=>deleteJob(j)} title="İş emrini sil">🗑 Sil</button>}
        </div>
      </div>);
    };
    return(<div>
      {faultTab==="active"&&canReview&&revDueAll.length>0&&(()=>{
        return(<div style={{...S.lawBox,marginBottom:14,borderColor:`${C.purple}66`,background:"rgba(105,65,198,0.06)"}}>
          <div style={{fontSize:14,fontWeight:800,color:C.purple}}>📋 Bu hafta değerlendirilecek: {revDueAll.length} arıza</div>
          <div style={{fontSize:11,color:C.dim,marginTop:3,marginBottom:10}}>
            En eski {revDue.length} tanesi aşağıda. Her arıza için durumu işaretle — {REV_GUN} gün sonra tekrar sorulur.
          </div>
          {revDue.map(f=>{
            const gun=daysSince(f.detected_date);
            const son=daysAgoTs(f.reviewed_at);
            return(<div key={f.id} style={{background:C.bg,borderRadius:9,padding:"10px 11px",marginBottom:8,border:`1px solid ${C.border}`}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
                <div style={{flex:1,cursor:"pointer"}} onClick={()=>setSelFault(f)}>
                  <div style={{fontSize:13,fontWeight:700}}>{f.title}</div>
                  <div style={{fontSize:10,color:C.muted,marginTop:2}}>📍 {f.location}</div>
                </div>
                <div style={{textAlign:"right",minWidth:52}}>
                  <div style={{fontSize:17,fontWeight:800,color:gun>90?C.red:gun>30?C.orange:C.text}}>{gun}</div>
                  <div style={{fontSize:9,color:C.dim}}>gün</div>
                </div>
              </div>
              <div style={{fontSize:10,color:C.muted,marginTop:4}}>
                {son===null?"Hiç değerlendirilmemiş":`Son değerlendirme ${son} gün önce`}
              </div>
              <div style={{display:"flex",gap:6,marginTop:9,flexWrap:"wrap"}}>
                <button style={{...S.btnS(C.redD,C.red),flex:"1 1 96px"}} disabled={submitting}
                  onClick={()=>submitReview(f,"continues")}>Devam ediyor</button>
                <button style={{...S.btnS(C.greenD,C.green),flex:"1 1 88px"}} disabled={submitting}
                  onClick={()=>submitReview(f,"resolved")}>Çözüldü</button>
                <button style={{...S.btnS(C.blueD,C.blue),flex:"1 1 106px"}} disabled={submitting}
                  onClick={()=>submitReview(f,"waiting_service")}>Servis bekliyor</button>
              </div>
            </div>);
          })}
          {revDueAll.length>revDue.length&&<div style={{fontSize:10,color:C.muted,textAlign:"center"}}>
            +{revDueAll.length-revDue.length} arıza daha bekliyor — bunları bitirince gelecekler
          </div>}
        </div>);
      })()}
      <div style={S.sec}><span>{{jobs:"📋",bakim:"🛠",asansor:"🛗"}[faultTab]||"🔧"}</span> {{jobs:"İş emirleri",bakim:"Bakım",asansor:"Asansör",resolved:"Çözülen arızalar"}[faultTab]||"Arızalı envanter"}</div>
      <div style={{display:"flex",flexWrap:"wrap",gap:8,marginBottom:12}}>
        {!isAmir&&<button style={{flex:"1 1 84px",minWidth:84,padding:"10px 6px",borderRadius:10,border:`2px solid ${faultTab==="jobs"?(pjOverdue.length>0?C.red:C.orange):C.border}`,background:faultTab==="jobs"?(pjOverdue.length>0?C.redD:C.orangeD):"transparent",color:faultTab==="jobs"?(pjOverdue.length>0?C.red:C.orange):C.muted,fontWeight:700,fontSize:12,cursor:"pointer"}} onClick={()=>setFaultTab("jobs")}>📋 İş Emri ({openJobs.length}){pjOverdue.length>0?" ⏰":""}</button>}
        {!isAmir&&<button style={{flex:"1 1 84px",minWidth:84,padding:"10px 6px",borderRadius:10,border:`2px solid ${faultTab==="bakim"?(mtOverdue.length>0?C.red:C.teal):C.border}`,background:faultTab==="bakim"?(mtOverdue.length>0?C.redD:C.tealD):"transparent",color:faultTab==="bakim"?(mtOverdue.length>0?C.red:C.teal):C.muted,fontWeight:700,fontSize:12,cursor:"pointer"}} onClick={()=>setFaultTab("bakim")}>🛠 Bakım{mtOverdue.length>0?` ${mtOverdue.length}`:(mtOpenThisMonth.length>0?` ${mtOpenThisMonth.length}`:"")}</button>}
        <button style={{flex:"1 1 84px",minWidth:84,padding:"10px 6px",borderRadius:10,border:`2px solid ${faultTab==="active"?C.red:C.border}`,background:faultTab==="active"?C.redD:"transparent",color:faultTab==="active"?C.red:C.muted,fontWeight:700,fontSize:12,cursor:"pointer"}} onClick={()=>setFaultTab("active")}>🔴 {isAmir?"Aktif":"Arıza"} ({activeFaults.length}){canReview&&revDueAll.length>0?" 📋":""}</button>
        {canSeeResolved&&<button style={{flex:"1 1 84px",minWidth:84,padding:"10px 6px",borderRadius:10,border:`2px solid ${faultTab==="resolved"?C.green:C.border}`,background:faultTab==="resolved"?C.greenD:"transparent",color:faultTab==="resolved"?C.green:C.muted,fontWeight:700,fontSize:12,cursor:"pointer"}} onClick={()=>setFaultTab("resolved")}>✅ Çözülen ({resolvedFaults.length})</button>}
        <button style={{flex:"1 1 84px",minWidth:84,padding:"10px 6px",borderRadius:10,border:`2px solid ${faultTab==="asansor"?(evOpen.length>0?C.red:C.blue):C.border}`,background:faultTab==="asansor"?(evOpen.length>0?C.redD:C.blueD):"transparent",color:faultTab==="asansor"?(evOpen.length>0?C.red:C.blue):C.muted,fontWeight:700,fontSize:12,cursor:"pointer"}} onClick={()=>setFaultTab("asansor")}>🛗 Asansör{evOpen.length>0?` ${evOpen.length}`:""}</button>
      </div>
      {faultTab==="jobs"&&(<div>
        {canJobAct&&!(pjAc||pjForm.src==="paste")&&<div style={{display:"flex",gap:8,marginBottom:12}}>
          <button style={{...S.btnS(C.accent,"#fff"),flex:"1 1 150px",minHeight:46,fontSize:14}} onClick={()=>setPjAc(true)}>＋ İş emri aç</button>
          {zorBek.length>0&&<button style={{...S.btnS(C.orangeD,C.orange),flex:"1 1 120px",minHeight:46}} onClick={()=>setZorOnay(true)}>⚙️ Zorluk onayı ({zorBek.length})</button>}
        </div>}
        {canJobAct&&(pjAc||pjForm.src==="paste")&&(()=>{
          const pri=pjForm.pri==="acil"?"acil":"normal";const prev=jobDuePreview(pri);
          const gece=pri==="acil"&&prev.getHours()===8;
          const dept=isAdmin?(pjForm.dept||profile?.department||"mekanik"):(profile?.department||"mekanik");
          const crew=(gece?nightCrew:dayCrew).filter(u=>(u.department||"mekanik")===dept);
          const oto=(pjForm.asgs||[]).length===0&&pjForm.mode!=="team";
          const aday=oto?otoAday(crew,gece):null;
          const chip=on=>({padding:"6px 10px",borderRadius:14,border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentD:"transparent",color:on?C.accent:C.muted,fontSize:11,fontWeight:600,cursor:"pointer",WebkitAppearance:"none"});
          return(<div style={S.crd}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,marginBottom:8}}>
              <div style={{fontSize:13,fontWeight:700,flex:1}}>➕ İş Emri Aç</div>
              <button style={{...S.btnS(C.greenD,C.green),minHeight:32,padding:"6px 10px",fontSize:12}} disabled={submitting} onClick={openPaste}>📋 WhatsApp'tan yapıştır</button>
              <button aria-label="Formu kapat" style={{...S.btnS(C.bg,C.muted),minHeight:32,padding:"6px 10px",fontSize:12}} onClick={()=>{setPjForm(PJ_BOS);setPjAc(false);}}>✕</button>
            </div>
            {pjForm.src==="paste"&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:11,color:C.green,background:C.greenD,borderRadius:8,padding:"6px 9px",marginBottom:8}}>
              <span>📲 WhatsApp'tan{pjForm.req?` · talep eden: ${pjForm.req}`:""}</span>
              <button style={{background:"none",border:"none",color:C.muted,fontSize:14,cursor:"pointer"}} onClick={()=>setPjForm({...pjForm,src:"app",req:""})}>✕</button></div>}
            <div style={{display:"flex",gap:6,marginBottom:10}}>
              {[["acil","🔴 Acil",C.red],["normal","🟡 Normal",C.orange]].map(([k,l,cl])=>(
                <button key={k} onClick={()=>setPjForm({...pjForm,pri:k,asgs:[]})} style={{flex:1,padding:"10px 6px",borderRadius:10,border:`2px solid ${pri===k?cl:C.border}`,background:pri===k?cl+"22":"transparent",color:pri===k?cl:C.muted,cursor:"pointer",WebkitAppearance:"none"}}>
                  <div style={{fontSize:13,fontWeight:800}}>{l}</div>
                  <div style={{fontSize:10,marginTop:2}}>{k==="acil"?"aynı gün":"5 iş günü"} · son: {fDue(jobDuePreview(k))}</div>
                </button>))}
            </div>
            {gece&&<div style={{fontSize:11,color:C.blue,marginBottom:8}}>🌙 Mesai bitimine 2 saatten az kaldı ya da mesai dışı — iş gece vardiyasına düşer, son: {fDue(prev)}</div>}
            <input style={S.inp} placeholder="İş başlığı (örn: 3. kat klima su akıtıyor)" value={pjForm.title} onChange={e=>setPjForm({...pjForm,title:e.target.value})}/>
            <input style={S.inp} placeholder="Yer (örn: B Blok 3. kat, WC yanı)" value={pjForm.loc} onChange={e=>setPjForm({...pjForm,loc:e.target.value})}/>
            <textarea style={{...S.inp,minHeight:50}} placeholder="Detay / not (opsiyonel)" value={pjForm.desc} onChange={e=>setPjForm({...pjForm,desc:e.target.value})}/>
            {isAdmin&&<div style={{display:"flex",gap:6,marginBottom:8}}>{[["mekanik","⚙️ Mekanik"],["elektrik","⚡ Elektrik"]].map(([k,l])=>(
              <button key={k} onClick={()=>setPjForm({...pjForm,dept:k,asgs:[]})} style={{flex:1,...S.btnS(dept===k?C.accentD:C.bg,dept===k?C.accent:C.muted)}}>{l}</button>))}</div>}
            <div style={S.lbl}>Kime? {gece?"(bu gece nöbetçi olanlar)":(dayKey!==todayStr()?"(yarın gündüz vardiyası)":"(bugün vardiyada olanlar)")} — birden fazla seçebilirsin</div>
            <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:4}}>
              <button onClick={()=>setPjForm({...pjForm,asgs:[],mode:"auto"})} style={chip(oto)}>🤖 Otomatik — en az işi olan</button>
              <button onClick={()=>setPjForm({...pjForm,asgs:[],mode:"team"})} style={chip((pjForm.asgs||[]).length===0&&pjForm.mode==="team")}>👥 Ekip — ilk üstlenen</button>
              {crew.map(u=>{const sel=pjForm.asgs||[];const k=sel.indexOf(u.id);return(<button key={u.id}
                onClick={()=>setPjForm({...pjForm,asgs:k>=0?sel.filter(x=>x!==u.id):[...sel,u.id]})} style={chip(k>=0)}>
                {k===0&&sel.length>1?"★ ":k>0?"+ ":""}{u.full_name}{pushOff(u.id)?" 🔕":""}</button>);})}
            </div>
            {(pjForm.asgs||[]).length>1&&<div style={{fontSize:10,color:C.dim,marginBottom:4}}>★ {getU(pjForm.asgs[0])?.full_name} sorumlu, diğerleri ekip. Hepsine bildirim gider; ekipten biri üstlenip kapatabilir.</div>}
            {oto&&<div style={{fontSize:11,color:C.purple,marginBottom:4}}>{aday?<>🤖 Sıradaki: <b>{aday.u.full_name}</b> · açık işi {aday.n}{pushOff(aday.u.id)?" · 🔕 bildirimi kapalı":""}</>:"🤖 Vardiyada bu birimden uygun kimse görünmüyor — iş ekip işi olarak açılır"}</div>}
            {crew.length===0&&<div style={{fontSize:10,color:C.orange}}>Çizelgede bu vardiyada {dept==="elektrik"?"elektrik":"mekanik"} personeli görünmüyor — "Ekip" seçilirse {pri==="acil"?"bildirim vardiyadaki diğer personele gider, ilk üstlenen alır.":"iş listede bekler; birimdeki herkes görür."}</div>}
            <button style={S.btn(pri==="acil"?C.red:C.orange)} disabled={submitting} onClick={addPendingJob}>{pri==="acil"?"🔴 Acil iş emri aç":"🟡 İş emri aç"}</button>
            <div style={{fontSize:10,color:C.dim,marginTop:6}}>{oto?`En az açık işi olana atanır ve ona bildirim gider. ${pri==="acil"?otoDk.acil:otoDk.normal} dk içinde üstlenmezse sıradakine geçer (en fazla 2 kez), sonra şefe haber gider.`
              :pri==="acil"
              ?((pjForm.asgs||[]).length>0?"Atananların hepsine anında bildirim gider. 30 dk içinde üstlenilmezse şefe, süre dolunca şefe ve sana bildirim gider."
                          :"Vardiyadaki herkese bildirim gider; ilk üstlenen alır. 30 dk içinde kimse üstlenmezse şefe bildirim gider.")
              :((pjForm.asgs||[]).length>0?"Atananların hepsine anında bildirim gider; son günün sabahı hatırlatma, süre dolunca şefe ve sana bildirim gider.":"Vardiyadaki birime bildirim gider; ilk üstlenen alır. Süre dolunca şefe ve sana bildirim gider.")}
              {crew.some(u=>pushOff(u.id))&&<span style={{color:C.orange}}> 🔕 işaretlilerin telefonunda bildirim kapalı, onlara bildirim ulaşmaz.</span>}</div>
          </div>);})()}
        <div style={{display:"flex",gap:8,marginBottom:12}}>
          {[["day","☀️ Gündüz",pjDay.length,C.orange],["night","🌙 Gece",pjNight.length,C.blue]].map(([k,lbl,n,cl])=>(
            <button key={k} onClick={()=>setPjTab(k)} style={{flex:1,padding:"10px",borderRadius:10,border:`2px solid ${pjTab===k?cl:C.border}`,background:pjTab===k?cl+"22":"transparent",color:pjTab===k?cl:C.muted,fontWeight:700,fontSize:12,cursor:"pointer"}}>{lbl} ({n})</button>))}
        </div>
        {pjTab==="day"&&(<div>
          {pjDay.length===0&&<div style={S.emp}>Gündüz bekleyen iş yok ✓</div>}
          {pjDay.map(jobCard)}
        </div>)}
        {pjTab==="night"&&(<div>
          {nightCrew.length>0&&<div style={{fontSize:11,color:C.dim,marginBottom:10}}>🌙 Bu gece nöbetçi: <b style={{color:C.blue}}>{nightCrew.map(u=>u.full_name).join(", ")}</b></div>}
          {nightCrew.length===0&&<div style={{fontSize:13,color:C.orange,marginBottom:10}}>⚠ Bu gece nöbetçi yazılmamış{canShiftEdit?". Takvim → Vardiya → Tüm ekip'ten kişi ata":""}</div>}
          {pjMine.length>0&&<>
            <div style={{...S.sec,fontSize:13,color:C.blue,marginBottom:8}}><span>🌙</span> Gece İşlerim ({pjMine.length})</div>
            {pjMine.map(jobCard)}
          </>}
          {pjNight.filter(j=>!inJob(j,profile?.id)).length>0&&<>
            <div style={{...S.sec,fontSize:13,marginTop:14,marginBottom:8}}><span>🌙</span> Diğer Gece İşleri</div>
            {pjNight.filter(j=>!inJob(j,profile?.id)).map(jobCard)}
          </>}
          {pjNight.length===0&&pjNotDoneToday.length===0&&<div style={S.emp}>Geceye devredilen iş yok</div>}
          {pjNotDoneToday.length>0&&<>
            <div style={{...S.sec,fontSize:13,marginTop:14,marginBottom:8,color:C.red}}><span>✗</span> Bu Gece Yapılamayanlar ({pjNotDoneToday.length})</div>
            <div style={{fontSize:11,color:C.dim,marginBottom:8}}>Yarın sabah otomatik olarak gündüz listesine aktarılacak.</div>
            {pjNotDoneToday.map(j=>(<div key={j.id} style={{...S.crd,cursor:"default",opacity:0.75,borderLeft:`3px solid ${C.red}`}}>
              <div style={{fontSize:13,fontWeight:600}}>{j.is_no?<span style={{color:C.muted,fontWeight:600,marginRight:6}}>#{j.is_no}</span>:null}{j.title}</div>
              <div style={{fontSize:11,color:C.red,marginTop:4}}>✗ {j.not_done_reason||"—"}</div>
            </div>))}
          </>}
        </div>)}
        {doneJobs.length>0&&<div style={{marginTop:8}}>
          <button style={{...S.btnS(C.bg,C.dim),width:"100%"}} onClick={()=>setPjShowDone(!pjShowDone)}>{pjShowDone?"▲ Tamamlananları gizle":`▼ Tamamlananlar (${doneJobs.length})`}</button>
          {pjShowDone&&doneJobs.map(j=>{const cp=getU(j.completed_by);return(<div key={j.id} style={{...S.crd,opacity:.75,marginTop:8,cursor:"default"}}>
            <div style={{fontSize:13,fontWeight:600,textDecoration:"line-through",color:C.dim}}>{j.is_no?<span style={{color:C.muted,fontWeight:600,marginRight:6}}>#{j.is_no}</span>:null}{j.title}</div>
            <div style={{fontSize:10,color:C.green,marginTop:4}}>✅ {cp?.full_name||"—"} • {j.completed_at?new Date(j.completed_at).toLocaleString("tr-TR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):""}{j.completed_note?` — ${j.completed_note}`:""}{j.done_photo?<> · <a href={j.done_photo} target="_blank" rel="noreferrer" style={{color:C.accent}}>📷 Fotoğraf</a></>:null}{j.request_photo?<> · <a href={j.request_photo} target="_blank" rel="noreferrer" style={{color:C.accent}}>🙋 Talep fotoğrafı</a></>:null}{(Array.isArray(j.extra_photos)?j.extra_photos:[]).map((u,i)=><span key={i}> · <a href={u} target="_blank" rel="noreferrer" style={{color:C.accent}}>📷 Ek {i+1}</a></span>)}</div>
            {j.requester&&<div style={{fontSize:10,color:C.muted,marginTop:2}}>🙋 {j.requester}{j.requester_unit?` · ${j.requester_unit}`:""}</div>}
            {canJobAct&&<div style={{marginTop:7,display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>{j.zorluk?zChip(j):null}<button style={{...S.btnS(C.bg,C.text),minHeight:40}} onClick={()=>setModDuz(isSatiri(j))}>✏️ Düzelt</button></div>}
          </div>);})}
        </div>}
        <div style={{height:14}}/>
        {canJobAct&&Array.isArray(pushIds)&&(()=>{const bugunEkip=new Set((shByDate[bugun]||[]).map(s=>s.personnel_id));
          const kapali=bProfiles.filter(u=>(u.active||bugunEkip.has(u.id))&&(u.user_role==="personnel"||u.user_role==="viewer"||u.job_manager)&&pushOff(u.id));
          if(kapali.length===0)return null;
          return(<div style={{...S.lawBox,marginBottom:12,borderColor:C.orange+"55",background:C.orangeD}}>
            <div style={{fontSize:12,fontWeight:800,color:C.orange}}>{"🔕 Bildirimi kapalı: "+kapali.length+" kişi — iş emri bildirimi bu kişilere ulaşmaz"}</div>
            <div style={{fontSize:11,color:C.dim,marginTop:4}}>{kapali.map(u=>u.full_name).join(", ")}</div>
            <div style={{fontSize:10,color:C.muted,marginTop:6}}>Her biri ya uygulamadaki "📲 Telegram'ı bağla"ya basmalı (en kolayı) ya da ana ekrandaki ikondan açıp "Bildirimleri aç"a basmalı. iPhone'da bildirim için önce "Ana Ekrana Ekle" gerekir.</div>
          </div>);})()}
        {(canJobAct||isAmir)&&(()=>{const bid=selBuilding||profile?.building_id;const link=bid?`${window.location.origin}/?talep=${bid}`:"";
          const R=rapor.veri,T=R?.toplam;const sure=m=>m==null?"—":m>=120?`${Math.round(m/60)} sa`:`${m} dk`;
          const td={padding:"5px 3px",whiteSpace:"nowrap"};
          return(<div style={{...S.crd,cursor:"default"}}>
            <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
              <button style={{...S.btnS(rapor.acik?C.accent:C.bg,rapor.acik?"#fff":C.text),flex:"1 1 130px"}} onClick={()=>{const ac=!rapor.acik;setRapor(r=>({...r,acik:ac}));if(ac)fetchRapor(rapor.donem);}}>📊 Performans</button>
              {canJobAct&&<button style={{...S.btnS(talepLink?C.accent:C.bg,talepLink?"#fff":C.text),flex:"1 1 130px"}} onClick={()=>setTalepLink(!talepLink)}>🧾 Talep formu linki</button>}
              {canJobAct&&<button style={{...S.btnS(C.bg,C.text),flex:"1 1 130px"}} onClick={()=>setPage("aylik")}>📽 Aylık sunum</button>}
              {canJobAct&&<button style={{...S.btnS(tgPanel?"#229ED9":C.bg,tgPanel?"#fff":C.text),flex:"1 1 130px"}} onClick={()=>{setTgPanel(!tgPanel);if(!tgPanel)fetchTg();}}>📲 Telegram</button>}
            </div>
            {tgPanel&&canJobAct&&(()=>{
              const bagli=new Set(Array.isArray(tgDurum?.bagli_ids)?tgDurum.bagli_ids:[]);
              const ekip=bProfiles.filter(u=>u.active&&u.user_role!=="admin"&&u.user_role!=="amir");
              const yok=ekip.filter(u=>!bagli.has(u.id));
              const gruplar=Array.isArray(tgDurum?.gruplar)?tgDurum.gruplar:[];
              const kisiler=Array.isArray(tgDurum?.kisiler)?tgDurum.kisiler:[];
              const esli=new Set(kisiler.map(k=>k.pid).filter(Boolean));
              const secenek=[...bProfiles].sort((a,b)=>(a.full_name||"").localeCompare(b.full_name||"","tr"));
              const trN=x=>(x||"").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i");
              const oneri=k=>{const w=new Set(trN(k.ad).split(/[^a-z0-9]+/).filter(x=>x.length>=3));if(!w.size)return null;
                let en=null,es=0,esit=false;
                for(const u of ekip){if(esli.has(u.id))continue;const sk=trN(u.full_name).split(/[^a-z0-9]+/).filter(x=>x.length>=3&&w.has(x)).length;
                  if(sk>es){en=u;es=sk;esit=false;}else if(sk>0&&sk===es)esit=true;}
                return es>0&&!esit?en:null;};
              const eslesmemis=kisiler.filter(k=>!k.pid&&k.rol!=="talep").length;
              if(!tgDurum?.bot)return(<div style={{marginTop:10,fontSize:12,color:C.orange}}>Telegram botu henüz kurulmadı (yönetici kurulumu bekleniyor).</div>);
              return(<div style={{marginTop:10}}>
                <div style={{fontSize:12,fontWeight:700}}>Ekip grubu {gruplar.length>0?`✅ ${gruplar.join(", ")}`:"— bağlı değil"}</div>
                <div style={{fontSize:11,color:C.muted,marginTop:2}}>Gruba yazılan her arıza #numaralı iş olur ve vardiyada en az işi olana atanır. 👷 Ben alıyorum (ya da "Bakıyorum") = üstlendi, 📍 Sahadayım = vardı, ✅ Bitti + 📷 fotoğraf = kapandı; kapanınca işi yazan kişiye haber gider. Atanan kişi, süreler ve fotoğraflar hem grupta hem burada görünür; 17:05'te günün özeti gelir.</div>
                <button style={{...S.btnS("#229ED9","#fff"),width:"100%",marginTop:8}} disabled={submitting} onClick={linkTgGroup}>👥 {gruplar.length>0?"Başka grup bağla":"Ekip grubunu bağla"}</button>
                {gruplar.length===0&&<div style={{fontSize:10,color:C.muted,marginTop:4}}>Telegram açılınca grubu seç, botun yönetici olarak eklenmesini onayla. Yönetici olmazsa yazılanları okuyamaz.</div>}
                {gruplar.length>0&&<div style={{marginTop:12}}>
                  <div style={{fontSize:12,fontWeight:700}}>Gruptaki kişiler ({kisiler.length}){eslesmemis>0?<span style={{color:C.orange}}> · {eslesmemis} eşleşmedi</span>:null}</div>
                  <div style={{fontSize:11,color:C.muted,marginTop:2}}>Grupta yazan ya da /ben yazan herkes burada çıkar. Ustaları kendi adına, Hasan Bey / Ferhat Bey / telefon görevlisi gibi iş yazanları "🙋 Talep sahibi"ne eşle. Eşleşmeyen ustanın "bakıyorum / yapıldı" cevabı işe işlenmez.</div>
                  {kisiler.length===0&&<div style={{fontSize:11,color:C.orange,marginTop:6}}>Henüz kimse görünmüyor — gruba herkes bir kez /ben yazsın.</div>}
                  {kisiler.map(k=>{const o=!k.pid&&k.rol!=="talep"?oneri(k):null;const v=k.pid||(k.rol==="talep"?"talep":"");
                    return(<div key={k.id} style={{display:"flex",alignItems:"center",gap:8,marginTop:6,background:C.bg,borderRadius:10,padding:"6px 8px"}}>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontSize:12,fontWeight:600,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{k.ad||"?"}{k.kullanici?` · @${k.kullanici}`:""}</div>
                        {o?<div style={{fontSize:10,color:C.orange}}>Öneri: {o.full_name}</div>:!v?<div style={{fontSize:10,color:C.orange}}>Eşleşmedi</div>:null}
                      </div>
                      <select aria-label={`${k.ad||"Kişi"} eşleştir`} style={{...S.sel,width:150,flexShrink:0,marginBottom:0,padding:"8px",fontSize:12}} value={v} disabled={submitting} onChange={e=>tgEsle(k.id,e.target.value)}>
                        <option value="">— Eşleşmedi —</option>
                        <option value="talep">🙋 Talep sahibi</option>
                        {secenek.map(u=><option key={u.id} value={u.id}>{u.full_name}{u.active?"":" (pasif)"}</option>)}
                      </select>
                      {o&&<button aria-label={`${o.full_name} olarak eşleştir`} disabled={submitting} onClick={()=>tgEsle(k.id,o.id)} style={{...S.btnS(C.green,"#fff"),padding:"8px 10px",flexShrink:0}}>✓</button>}
                    </div>);})}
                </div>}
                <div style={{fontSize:11,color:C.dim,marginTop:12}}>Özel bildirim (isteğe bağlı): Telegram'da tanınan {ekip.length-yok.length}/{ekip.length} kişi{yok.length>0?` · tanınmayan: ${yok.map(u=>u.full_name).join(", ")}`:""}. Atanan işin özelden de gelmesini isteyen uygulamada "📲 Bağla"ya basar.</div>
              </div>);})()}
            {talepLink&&link&&<div style={{marginTop:10}}>
              <div style={{fontSize:11,color:C.dim,marginBottom:6}}>Bina personeli bu linkten girişsiz iş bildirir. İş en az işi olana otomatik gider; talep eden kim geldiğini ve ne zaman bittiğini linkten izler. WhatsApp grubunun açıklamasına sabitle, QR afişini panolara as.</div>
              <div style={{fontSize:11,background:C.bg,borderRadius:8,padding:8,wordBreak:"break-all",userSelect:"all",WebkitUserSelect:"all"}}>{link}</div>
              <button style={{...S.btnS(C.green,"#fff"),width:"100%",marginTop:6}} onClick={()=>{try{navigator.clipboard.writeText(link).then(()=>setToast("🔗 Link kopyalandı"),()=>setToast("Linke basılı tutup kopyala"));}catch(e){setToast("Linke basılı tutup kopyala");}}}>🔗 Linki kopyala</button>
            </div>}
            {rapor.acik&&<div style={{marginTop:10}}>
              <div style={{display:"flex",gap:6,marginBottom:4}}>{[["bu","Bu hafta"],["gecen","Geçen hafta"],["30","Son 30 gün"]].map(([k,ad])=>(<button key={k} style={{...S.btnS(rapor.donem===k?C.accentD:C.bg,rapor.donem===k?C.accent:C.muted),flex:1,padding:"8px 4px"}} onClick={()=>{setRapor(r=>({...r,donem:k}));setVSec(null);fetchRapor(k);}}>{ad}</button>))}</div>
              {rapor.bas&&<div style={{fontSize:10,color:C.muted,textAlign:"center",marginBottom:8}}>{gunAy(rapor.bas)} – {gunAy(rapor.bit)}</div>}
              {rapor.yuk&&<div style={{fontSize:12,color:C.muted,marginBottom:6}}>Yükleniyor…</div>}
              {rapor.verim&&renderVerim(rapor.verim)}
              {rapor.fazB&&renderFazB(rapor.fazB)}
              {T&&<>
                <div style={{fontSize:13,fontWeight:800,margin:"4px 0 6px"}}>⏱ İş akışı <span style={{fontSize:11,fontWeight:500,color:C.muted}}>· bu dönemde açılan işler</span></div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginBottom:8}}>
                  {[["İş",T.is],["Biten",T.biten],["Açık",T.acik],["Ort. üstlenme",sure(T.ust_dk)],["Ort. varış",sure(T.var_dk)],["Ort. kapanış",sure(T.bit_dk)]].map(([k,v])=>(
                    <div key={k} style={{background:C.bg,borderRadius:10,padding:"8px 4px",textAlign:"center"}}><div style={{fontSize:16,fontWeight:800}}>{v??"—"}</div><div style={{fontSize:10,color:C.muted}}>{k}</div></div>))}
                </div>
                <div style={{fontSize:10,color:C.dim,marginBottom:8}}>Kaynak: ✈️ Telegram {T.telegram??0} · 🧾 form {T.form} · 📲 WhatsApp {T.paste} · 📱 uygulama {T.app} · 🤖 otomatik {T.oto} · ↪ devir {T.devir} · ⏰ süresi geçen {T.gec}</div>
                <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}>
                  <thead><tr style={{color:C.muted,textAlign:"left"}}>{["Kişi","İş","Biten","Açık","Üstl.","Varış","Kapanış","Geç","Pas"].map(h=><th key={h} style={{...td,fontWeight:600}}>{h}</th>)}</tr></thead>
                  <tbody>{(R.kisiler||[]).map(k=>(<tr key={k.id} style={{borderTop:`1px solid ${C.border}`}}>
                    <td style={{...td,fontWeight:600}}>{k.full_name}</td><td style={td}>{k.is_sayisi}</td><td style={td}>{k.biten}</td><td style={td}>{k.acik}</td>
                    <td style={{...td,color:k.ust_dk>30?C.red:C.text}}>{sure(k.ust_dk)}</td><td style={td}>{sure(k.var_dk)}</td><td style={td}>{sure(k.bit_dk)}</td>
                    <td style={{...td,color:k.gec>0?C.red:C.text}}>{k.gec}</td><td style={{...td,color:k.pas>0?C.orange:C.text}}>{k.pas}</td></tr>))}</tbody>
                </table></div>
                {(R.kisiler||[]).length===0&&<div style={{fontSize:12,color:C.muted,marginTop:6}}>Bu dönemde iş yok</div>}
                <div style={{fontSize:10,color:C.muted,marginTop:6}}>Üstlenme: atamadan "Üstlendim"e · Varış: üstlenmeden "Vardım"a · Kapanış: açılıştan bitişe · Pas: süresinde üstlenmediği için başkasına geçen iş</div>
              </>}
            </div>}
          </div>);})()}
      </div>)}
      {faultTab==="bakim"&&<Bakim T={aylikT} planlar={bMaintPlans} loglar={maintLogs} isler={pendingJobs} kisiler={profiles} yonetir={canMtAct} isGunu={isWorkday} gorunum={mtView} setGorunum={setMtView} mesgul={submitting} tik={bakimTik}
        onForm={(plan,donem)=>setModForm({plan,donem})} onPlan={setModEditPlan} onTamam={mtOpenDone} onAtla={mtSkip}/>}
      {faultTab==="asansor"&&(()=>{
        const faultByEv=id=>evOpen.find(f=>f.elevator_id===id);
        const ASANSOR_YETKILI=["5372cbf9-823a-47fd-8bf5-a78565c31ce3","47f4e76b-3a89-4805-816f-b2e1f6e260a1","042a97db-b8eb-4b65-ae92-df00301d78d0"]; // Eyub + Arif + Yilmaz
        const canEv=ASANSOR_YETKILI.includes(profile?.id);
        const stL={active:["🔴 Arızalı",C.red,C.redD],kayit_1234:["📞 1234 Kayıtlı",C.orange,C.orangeD],servis_planlandi:["🔧 Servis / Plan",C.blue,C.blueD]};
        return(<div>
          <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:12}}>
            {elevators.map(ev=>{const f=faultByEv(ev.id);const cl=f?stL[f.status][1]:C.green;const bg=f?stL[f.status][2]:C.greenD;return(<div key={ev.id} style={{padding:"7px 10px",borderRadius:10,background:bg,color:cl,fontWeight:700,fontSize:12,border:`1px solid ${cl}44`}}>{ev.code} {f?stL[f.status][0].split(" ")[0]:"✅"}</div>);})}
          </div>
          {canEv&&(<div style={S.crd}>
            <div style={{fontSize:13,fontWeight:700,marginBottom:6}}>🛗 Asansör Arızası Bildir</div>
            <div style={{fontSize:11,color:C.dim,marginBottom:8}}>Akış: Reset dene → düzelmezse buraya kaydet → 1234'e kayıt bırak → servis gelince firmadan arıza + plan bilgisini gir.</div>
            <select style={S.inp} value={evForm.elevator_id} onChange={e=>setEvForm({...evForm,elevator_id:e.target.value})}>
              <option value="">Asansör seç...</option>
              {elevators.filter(ev=>!faultByEv(ev.id)).map(ev=><option key={ev.id} value={ev.id}>{ev.code} — {ev.name}</option>)}
            </select>
            <textarea style={{...S.inp,minHeight:56}} placeholder="Arıza belirtisi (örn: 2. katta kapı açılmıyor)" value={evForm.desc} onChange={e=>setEvForm({...evForm,desc:e.target.value})}/>
            <label style={{display:"flex",alignItems:"center",gap:8,fontSize:12,color:C.text,marginBottom:10,cursor:"pointer"}}><input type="checkbox" checked={evForm.reset} onChange={e=>setEvForm({...evForm,reset:e.target.checked})}/>🔁 Reset denendi, düzelmedi</label>
            <button style={S.btn(C.red)} disabled={submitting} onClick={reportElevatorFault}>🛗 Arıza Kaydet</button>
          </div>)}
          {evOpen.length===0&&<div style={S.emp}>Tüm asansörler çalışıyor ✓ ({elevators.length}/{elevators.length})</div>}
          {evOpen.map(f=>{
            const ev=elevators.find(e=>e.id===f.elevator_id);
            const[lbl,cl]=stL[f.status]||["?",C.dim];
            const cb=getU(f.created_by);
            return(<div key={f.id} style={{...S.crd,border:`1px solid ${cl}66`}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
                <div style={{fontSize:16,fontWeight:800}}>🛗 {ev?.code||"?"} <span style={{fontSize:11,fontWeight:400,color:C.dim}}>{ev?.name}</span></div>
                <div style={S.tag(cl+"22",cl)}>{lbl}</div>
              </div>
              <div style={{fontSize:12,color:C.text,marginTop:6}}>{f.description}</div>
              <div style={{fontSize:10,color:C.muted,marginTop:4}}>{f.reset_tried?"🔁 Reset denendi • ":""}{cb?.full_name||"—"} • {new Date(f.created_at).toLocaleString("tr-TR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</div>
              {f.kayit_at&&<div style={{fontSize:11,color:C.orange,marginTop:6}}>📞 1234 kaydı: {new Date(f.kayit_at).toLocaleString("tr-TR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}{f.kayit_no?` • Kayıt No: ${f.kayit_no}`:""}</div>}
              {f.company&&<div style={{fontSize:11,color:C.text,marginTop:4}}>🏢 Firma: <b>{f.company}</b></div>}
              {f.service_note&&<div style={{fontSize:11,color:C.blue,marginTop:4}}>🔧 Firma arıza tanımı: {f.service_note}</div>}
              {f.planned_info&&<div style={{fontSize:11,color:C.teal,marginTop:4}}>📅 Plan: {f.planned_info}</div>}
              {canEv&&<div style={{display:"flex",gap:8,marginTop:10,flexWrap:"wrap"}}>
                {f.status==="active"&&<button style={{...S.btnS(C.orangeD,C.orange),flex:1}} onClick={()=>ev1234(f)}>📞 1234'e Kayıt Bırakıldı</button>}
                {f.status==="kayit_1234"&&<button style={{...S.btnS(C.blueD,C.blue),flex:1}} onClick={()=>evServis(f)}>🔧 Servis Geldi — Bilgi Gir</button>}
                {f.status==="servis_planlandi"&&<button style={{...S.btnS(C.blueD,C.blue),flex:1}} onClick={()=>evServis(f)}>✏️ Bilgiyi Güncelle</button>}
                <button style={{...S.btnS(C.greenD,C.green),flex:1}} onClick={()=>evResolve(f)}>✅ Düzeldi</button>
              </div>}
            </div>);
          })}
        </div>);
      })()}
      {(faultTab==="active"||faultTab==="resolved")&&canAddFault&&<button style={S.btn(C.accent)} onClick={()=>{setFaultForm({title:"",location:"",description:"",detected_date:todayStr(),photos:[],services:[],fault_type:"service",material_needed:""});setFaultPhotoFiles([]);setModNewFault(true);}}>+ Yeni Arıza Ekle</button>}
      {(faultTab==="active"||faultTab==="resolved")&&list.length===0&&<div style={S.emp}>{faultTab==="active"?"Aktif arıza yok ✓":"Çözülen arıza yok"}</div>}
      {list.map(f=>{
        const days=daysSince(f.detected_date);
        const svcCount=faultServices.filter(s=>s.fault_id===f.id).length;
        return(<div key={f.id} style={{...S.crd,borderLeft:`4px solid ${f.status==="active"?C.red:C.green}`}} onClick={()=>setSelFault(f)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"start"}}>
            <div style={{flex:1}}>
              <div style={{fontSize:14,fontWeight:700}}>{f.title}</div>
              <div style={{fontSize:12,color:C.dim,marginTop:2}}>📍 {f.location}</div>
            </div>
            {f.status==="active"&&<div style={{textAlign:"right",minWidth:60}}>
              <div style={{fontSize:20,fontWeight:800,color:days>30?C.red:days>7?C.orange:C.text}}>{days}</div>
              <div style={{fontSize:9,color:C.dim}}>gün</div>
            </div>}
          </div>
          <div style={{display:"flex",gap:6,marginTop:8,flexWrap:"wrap"}}>
            {f.fault_type==="material"?<div style={S.tag("rgba(181,71,8,0.15)",C.orange)}>📦 Malzeme</div>:<div style={S.tag(C.blueD,C.blue)}>🔧 Servis</div>}
            {f.status==="active"&&(()=>{const d=daysAgoTs(f.reviewed_at);
              if(d===null)return<div style={S.tag(C.bg,C.muted)}>⏳ hiç değerlendirilmedi</div>;
              const m=REV_LBL[f.review_status]||["—",C.muted];
              return d>=REV_GUN?<div style={S.tag(C.orangeD,C.orange)}>⏳ {d} gündür değerlendirilmedi</div>
                              :<div style={S.tag(m[1]+"22",m[1])}>✓ {d===0?"bugün":d+" gün önce"}: {m[0]}</div>;})()}
            {(()=>{const fl=fmOf(f.id);if(fl.length===0)return null;
              const acik=fl.filter(x=>x.status==="needed"||x.status==="requested").length;
              return (acik>0&&f.status==="active")?<div style={S.tag(C.orangeD,C.orange)}>🧰 {acik} malzeme bekliyor</div>
                          :<div style={S.tag(C.greenD,C.green)}>🧰 {fl.filter(x=>x.status==="issued").length}/{fl.length} çıkıldı</div>;})()}
            {svcCount>0&&<div style={S.tag(C.blueD,C.blue)}>🔧 {svcCount} servis</div>}
            
          </div>
        </div>);
      })}
    </div>);
  };

  const renderFaultDetail=()=>{
    if(!selFault)return null;
    const f=selFault;
    const days=daysSince(f.detected_date);
    const services=faultServices.filter(s=>s.fault_id===f.id).sort((a,b)=>(b.visit_date||"").localeCompare(a.visit_date||""));
    const creator=profiles.find(p=>p.id===f.created_by);

    return(<div data-geri="1" style={S.mod} onClick={()=>{setSelFault(null);setModAddService(false);setModEditFault(null);setDeleteConfirm(null);}}><div style={{...S.modC,maxHeight:"90"+VH,overflowY:"auto"}} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:4}}>{f.title}</div>
      <div style={{fontSize:13,color:C.dim,marginBottom:4}}>📍 {f.location}</div>
      {f.status==="active"&&<div style={{display:"inline-flex",alignItems:"center",gap:6,background:days>30?C.redD:days>7?C.orangeD:C.bg,borderRadius:8,padding:"6px 12px",marginBottom:12}}>
        <span style={{fontSize:20,fontWeight:800,color:days>30?C.red:days>7?C.orange:C.text}}>{days} gün</span>
        <span style={{fontSize:11,color:C.dim}}>arızalı</span>
      </div>}
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>Tespit: {fD(f.detected_date)} {creator&&`• ${creator.full_name}`}</div>
      <div style={{marginBottom:12}}>{f.fault_type==="material"?<div style={S.tag("rgba(181,71,8,0.15)",C.orange)}>📦 Malzeme Eksikliği</div>:<div style={S.tag(C.blueD,C.blue)}>🔧 Servis Gerektiren</div>}</div>

      {f.material_needed&&<div style={{...S.lawBox,marginBottom:12,borderColor:`${C.orange}44`}}><div style={{fontSize:10,color:C.orange,fontWeight:600,marginBottom:4}}>📦 İhtiyaç Duyulan Malzeme</div><div style={{fontSize:13}}>{f.material_needed}</div></div>}


      {/* ═══ Gereken Malzeme — depo bağlantısı ═══ */}
      {(()=>{
        const list=fmOf(f.id);
        const acik=list.filter(x=>x.status==="needed"||x.status==="requested").length;
        return(<div style={{...S.lawBox,marginBottom:12,borderColor:acik>0?`${C.orange}66`:`${C.green}44`,
          background:acik>0?"rgba(181,71,8,0.06)":"rgba(6,118,71,0.05)"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:list.length?8:0}}>
            <div style={{fontSize:12,fontWeight:700,color:acik>0?C.orange:C.green}}>
              🧰 Gereken Malzeme {list.length>0&&`(${list.length})`}
            </div>
            {f.status==="active"&&!isAmir&&<button style={S.btnS(C.accentD,C.accent)} onClick={(e)=>{
              e.stopPropagation();setModAddFMat(f);setFmSel(null);setFmQty("");setFmSearch("");
            }}>+ Ekle</button>}
          </div>
          {list.length===0&&<div style={{fontSize:11,color:C.muted,marginTop:6}}>
            Depodan malzeme bağlanmamış. "+ Ekle" ile bağlarsan stok durumu burada görünür.
          </div>}
          {list.map(x=>{
            const mat=materials.find(m=>m.id===x.material_id);
            const stokHam=mat?Number(mat.current_stock):null;
            const stok=(stokHam===null||!Number.isFinite(stokHam))?null:stokHam;
            const yeter=stok!==null&&stok>=Number(x.quantity);
            const rozet=x.status==="issued"?["✅ Çıkış yapıldı",C.green]
                       :x.status==="requested"?["🛒 Talep edildi",C.purple]
                       :yeter?["📦 Depoda var",C.blue]:["🔴 Stok yetersiz",C.red];
            const iss=getU(x.issued_by);
            return(<div key={x.id} style={{background:C.bg,borderRadius:8,padding:"9px 10px",marginTop:6,
              border:`1px solid ${rozet[1]}33`}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
                <div style={{flex:1}}>
                  <div style={{fontSize:12,fontWeight:600}}>{x.material_name}</div>
                  <div style={{fontSize:10,color:C.muted,marginTop:2}}>
                    {Number(x.quantity)} {x.unit||""} gerekiyor
                    {stok!==null&&x.status!=="issued"&&` • depoda ${stok} ${mat?.unit||""}`}
                    {!mat&&" • depo kaydı bulunamadı"}
                  </div>
                  {x.status==="issued"&&<div style={{fontSize:10,color:C.green,marginTop:3}}>
                    {iss?iss.full_name:"—"} • {x.issued_at?new Date(x.issued_at).toLocaleString("tr-TR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):""}
                  </div>}
                </div>
                <div style={S.tag(rozet[1]+"22",rozet[1])}>{rozet[0]}</div>
              </div>
              {(x.status==="needed"||x.status==="requested")&&<div style={{display:"flex",gap:6,marginTop:8,flexWrap:"wrap"}}>
                {yeter&&canIssueStock&&<button style={{...S.btnS(C.greenD,C.green),flex:"1 1 130px"}} disabled={submitting}
                  onClick={(e)=>{e.stopPropagation();issueFaultMaterial(x);}}>📤 Depodan Çıkış Yap</button>}
                {yeter&&!canIssueStock&&<div style={{fontSize:10,color:C.dim,flex:"1 1 130px",alignSelf:"center"}}>Depoda var — çıkışı şef veya iş yöneticisi yapar</div>}
                {!yeter&&x.status==="needed"&&!isAmir&&<button style={{...S.btnS(C.purpleD,C.purple),flex:"1 1 130px"}} disabled={submitting}
                  onClick={(e)=>{e.stopPropagation();requestFaultMaterial(x);}}>🛒 Talep Listesine Ekle</button>}
                {!isAmir&&<button style={{...S.btnS(C.bg,C.muted),flex:"0 1 90px"}} disabled={submitting}
                  onClick={(e)=>{e.stopPropagation();cancelFaultMaterial(x);}}>Kaldır</button>}
              </div>}
            </div>);
          })}
        </div>);
      })()}
      {f.reviewed_at&&(()=>{const m=REV_LBL[f.review_status]||["—",C.muted];const rb=getU(f.reviewed_by);const d=daysAgoTs(f.reviewed_at);
        return(<div style={{background:C.bg,borderRadius:9,padding:"8px 10px",marginBottom:12,border:`1px solid ${m[1]}33`}}>
          <div style={{fontSize:10,color:C.muted,fontWeight:700,marginBottom:3}}>SON DEĞERLENDİRME</div>
          <div style={{fontSize:12,color:m[1],fontWeight:700}}>{m[0]}</div>
          <div style={{fontSize:10,color:C.muted,marginTop:2}}>{rb?rb.full_name:"—"} • {d===0?"bugün":d+" gün önce"}</div>
        </div>);})()}
      {f.description&&<div style={{...S.lawBox,marginBottom:12}}><div style={{fontSize:10,color:C.muted,fontWeight:600,marginBottom:4}}>Açıklama</div><div style={{fontSize:13}}>{f.description}</div></div>}

      

      {services.length>0&&<div style={{marginBottom:12}}><div style={{fontSize:10,color:C.muted,fontWeight:600,marginBottom:6}}>🔧 Servis Geçmişi ({services.length})</div>{services.map(s=>{const sp=profiles.find(p=>p.id===s.created_by);const daysAfter=f.detected_date&&s.visit_date?daysSince(f.detected_date)-daysSince(s.visit_date):null;return(<div key={s.id} style={{background:C.bg,borderRadius:10,padding:10,marginBottom:6,border:`1px solid ${C.border}`}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"start"}}><div><div style={{fontSize:10,color:C.muted}}>Servis Veren Firma</div><div style={{fontWeight:700,fontSize:13}}>{s.service_name}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:12,color:C.dim}}>{fD(s.visit_date)}</div>{daysAfter!==null&&daysAfter>=0&&<div style={{fontSize:10,color:C.orange}}>tespitden {daysAfter} gün sonra</div>}</div></div>
        {s.notes&&<div style={{fontSize:12,color:C.text,marginTop:4}}>{s.notes}</div>}
        {sp&&<div style={{fontSize:10,color:C.muted,marginTop:4}}>Ekleyen: {sp.full_name}</div>}
      </div>);})}</div>}

      {(canEditFault||isOwnFault(f))&&!modAddService&&<button style={S.btn(C.blueD,C.blue)} onClick={()=>{setServiceForm({service_name:"",visit_date:todayStr(),notes:""});setModAddService(true);}}>+ Servis Kaydı Ekle</button>}
      {modAddService&&<div style={{background:C.bg,borderRadius:12,padding:14,marginBottom:12,border:`1px solid ${C.border}`}}>
        <div style={{fontSize:14,fontWeight:700,marginBottom:10,color:C.blue}}>🔧 Yeni Servis Kaydı</div>
        <div style={S.lbl}>Servis Veren Firma</div>
        <input style={S.inp} placeholder="Örn: ABC Klima Servisi" value={serviceForm.service_name} onChange={e=>setServiceForm(p=>({...p,service_name:e.target.value}))}/>
        <div style={S.lbl}>Ziyaret Tarihi</div>
        <div style={S.fInp} onClick={()=>setShowServiceDatePicker(true)}><span style={{color:serviceForm.visit_date?C.text:C.muted}}>{serviceForm.visit_date?fD(serviceForm.visit_date):"Tarih seçin..."}</span><span>📅</span></div>
        <div style={S.lbl}>Notlar / Yapılan İşlem</div>
        <textarea style={S.ta} placeholder="Servisin yaptığı işlem veya tespitler..." value={serviceForm.notes} onChange={e=>setServiceForm(p=>({...p,notes:e.target.value}))}/>
        <div style={{display:"flex",gap:8}}><button style={{...S.btn(C.blue),flex:1}} onClick={()=>submitService(f.id)} disabled={submitting}>{submitting?"...":"Kaydet"}</button><button style={{...S.btn(C.border,C.text),flex:1}} onClick={()=>setModAddService(false)}>İptal</button></div>
      </div>}

      {/* Edit / Admin actions */}
      {isOwnFault(f)&&f.status==="active"&&<button style={S.btn(C.accentD,C.accent)} onClick={()=>{setFaultForm({title:f.title,location:f.location,description:f.description||"",detected_date:f.detected_date,photos:f.photos||[],services:[],fault_type:f.fault_type||"service",material_needed:f.material_needed||"",editId:f.id});setFaultPhotoFiles([]);setSelFault(null);setModNewFault(true);}}>✏️ Arızayı Düzenle</button>}
      {canEditFault&&f.status==="active"&&<button style={S.btn(C.greenD,C.green)} onClick={async()=>{await updateFaultData(f.id,{status:"resolved",resolved_date:todayStr()});setSelFault({...f,status:"resolved"});}}>✅ Arıza Çözüldü Olarak İşaretle</button>}
      {canEditFault&&f.status==="resolved"&&<button style={S.btn(C.orangeD,C.orange)} onClick={async()=>{await updateFaultData(f.id,{status:"active",resolved_date:null});setSelFault({...f,status:"active"});}}>🔄 Tekrar Aktif Yap</button>}
      {isAdmin&&<>{deleteConfirm===f.id?<div style={{background:C.redD,borderRadius:10,padding:14,marginTop:8}}><div style={{fontSize:13,fontWeight:700,color:C.red,marginBottom:8,textAlign:"center"}}>⚠ Bu arızayı silmek istediğinize emin misiniz?</div><div style={{display:"flex",gap:8}}><button style={{...S.btn(C.red),flex:1}} onClick={()=>deleteFault(f.id)} disabled={submitting}>🗑 Evet, Sil</button><button style={{...S.btn(C.border,C.text),flex:1}} onClick={()=>setDeleteConfirm(null)}>İptal</button></div></div>:<button style={S.btn(C.redD,C.red)} onClick={()=>setDeleteConfirm(f.id)}>🗑 Arızayı Sil</button>}</>}
      <button style={S.btn(C.border,C.text)} onClick={()=>{setSelFault(null);setModAddService(false);setDeleteConfirm(null);}}>Kapat</button>
    </div></div>);
  };

  const renderNewFault=()=>{
    if(!modNewFault)return null;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModNewFault(false)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:4}}>{faultForm.editId?"✏️ Arıza Düzenle":"Yeni Arıza Kaydı"}</div><div style={{fontSize:12,color:C.dim,marginBottom:16}}>{faultForm.editId?"Arıza bilgilerini güncelleyin":"Arızalı envanter bilgilerini girin"}</div>
      <div style={S.lbl}>Arıza Başlığı</div>
      <input style={S.inp} placeholder="Örn: Bayan WC kabin camı kırık" value={faultForm.title} onChange={e=>setFaultForm(p=>({...p,title:e.target.value}))}/>
      <div style={S.lbl}>Konum</div>
      <input style={S.inp} placeholder="Örn: 7. Kat B Blok" value={faultForm.location} onChange={e=>setFaultForm(p=>({...p,location:e.target.value}))}/>
      <div style={S.lbl}>Tespit Tarihi</div>
      <div style={S.fInp} onClick={()=>setShowFaultDatePicker(true)}><span style={{color:faultForm.detected_date?C.text:C.muted}}>{faultForm.detected_date?fD(faultForm.detected_date):"Tarih seçin..."}</span><span>📅</span></div>
      <div style={S.lbl}>Açıklama</div>
      <textarea style={S.ta} placeholder="Arızanın detaylı açıklaması..." value={faultForm.description} onChange={e=>setFaultForm(p=>({...p,description:e.target.value}))}/>

      <div style={S.lbl}>Arıza Türü</div>
      <div style={{display:"flex",gap:8,marginBottom:12}}>
        {["service","material"].map(t=>{
          const isSvc=t==="service",active=faultForm.fault_type===t;
          const ac=isSvc?C.blue:C.orange,bg=isSvc?C.blueD:"rgba(181,71,8,0.1)";
          return(<button key={t} style={{flex:1,padding:"12px",borderRadius:10,border:"2px solid "+(active?ac:C.border),background:active?bg:"transparent",color:active?ac:C.muted,fontWeight:700,fontSize:12,cursor:"pointer"}} onClick={()=>setFaultForm(p=>({...p,fault_type:t,...(t==="material"?{services:[]}:{})}))}>{isSvc?"🔧 Servis Gerektiren":"📦 Malzeme Eksikliği"}</button>);
        })}
      </div>

      {faultForm.fault_type==="material"&&<>
        <div style={S.lbl}>İhtiyaç Duyulan Malzeme</div>
        <textarea style={S.ta} placeholder="Örn: 500 lt genleşme tankı, 1 adet..." value={faultForm.material_needed} onChange={e=>setFaultForm(p=>({...p,material_needed:e.target.value}))}/>
      </>}


      {/* Inline Services - only for service type */}
      {faultForm.fault_type==="service"&&<div style={{marginBottom:12}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
          <div style={S.lbl}>🔧 Servis Kayıtları</div>
          <button style={{fontSize:11,padding:"4px 12px",borderRadius:8,background:C.blueD,color:C.blue,border:"none",fontWeight:700,cursor:"pointer"}} onClick={()=>setFaultForm(p=>({...p,services:[...p.services,{service_name:"",visit_date:todayStr(),notes:""}]}))}>+ Servis Ekle</button>
        </div>
        {faultForm.services.length===0&&<div style={{fontSize:12,color:C.muted,padding:10,textAlign:"center",background:C.bg,borderRadius:8,border:`1px dashed ${C.border}`}}>Henüz servis kaydı yok. Servis geldiyse ekleyin.</div>}
        {faultForm.services.map((svc,idx)=><div key={idx} style={{background:C.bg,borderRadius:10,padding:12,marginBottom:8,border:`1px solid ${C.border}`}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
            <div style={{fontSize:12,fontWeight:700,color:C.blue}}>Servis #{idx+1}</div>
            <button onClick={()=>setFaultForm(p=>({...p,services:p.services.filter((_,j)=>j!==idx)}))} style={{fontSize:16,color:C.red,background:"none",border:"none",cursor:"pointer",fontWeight:700}}>×</button>
          </div>
          <div style={S.lbl}>Servis Veren Firma</div>
          <input style={S.inp} placeholder="Örn: ABC Klima Servisi" value={svc.service_name} onChange={e=>{const v=e.target.value;setFaultForm(p=>({...p,services:p.services.map((s,j)=>j===idx?{...s,service_name:v}:s)}));}}/>
          <div style={S.lbl}>Ziyaret Tarihi</div>
          <div style={S.fInp} onClick={()=>{setInlineSvcIdx(idx);setShowInlineSvcDatePicker(true);}}><span style={{color:svc.visit_date?C.text:C.muted}}>{svc.visit_date?fD(svc.visit_date):"Tarih seçin..."}</span><span>📅</span></div>
          <div style={S.lbl}>Notlar / Yapılan İşlem</div>
          <textarea style={{...S.ta,minHeight:50}} placeholder="Servisin tespiti veya yaptığı işlem..." value={svc.notes} onChange={e=>{const v=e.target.value;setFaultForm(p=>({...p,services:p.services.map((s,j)=>j===idx?{...s,notes:v}:s)}));}}/>
          {svc.visit_date&&faultForm.detected_date&&<div style={{fontSize:11,color:C.orange,marginTop:-4,marginBottom:4}}>⏱ Arıza tespitinden {daysSince(faultForm.detected_date)-daysSince(svc.visit_date)} gün sonra geldi</div>}
        </div>)}
      </div>}

      <button style={S.btn(C.accent)} onClick={submitFault} disabled={submitting}>{submitting?"Kaydediliyor...":faultForm.editId?"Güncelle":"Arıza Kaydet"}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>setModNewFault(false)}>İptal</button>
    </div></div>);
  };

  // ===== STOCK MANAGEMENT SYSTEM =====
  async function addMaterial(){
    if(!matForm.name){setToast("⚠ Malzeme adı zorunlu");return;}
    setSubmitting(true);
    try{
      await supabase.from('materials').insert({name:matForm.name,category:matForm.category,unit:matForm.unit,current_stock:Number(matForm.current_stock)||0,min_stock:Number(matForm.min_stock)||0,notes:matForm.notes||"",building_id:selBuilding,created_by:profile.id});
      await fetchMaterials();setModNewMat(false);setMatForm({name:"",category:"Sarf & Hırdavat",unit:"Adet",current_stock:0,min_stock:0,notes:""});setToast("✓ Malzeme eklendi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function doStockOut(){
    const qty=Number(stockOutForm.quantity);
    if(!qty||qty<=0){setToast("⚠ Geçerli miktar girin");return;}
    if(!stockOutForm.purpose){setToast("⚠ Hangi iş için aldığınızı yazın");return;}
    setSubmitting(true);
    try{
      const mat=modStockOut;
      await supabase.from('stock_movements').insert({material_id:mat.id,personnel_id:profile.id,quantity:qty,movement_type:'out',purpose:stockOutForm.purpose,location:stockOutForm.location||"",movement_date:new Date().toISOString(),job_id:stockOutForm.job_id||null});
      const newStock=Math.max(0,(mat.current_stock||0)-qty);
      await supabase.from('materials').update({current_stock:newStock}).eq('id',mat.id);
      await fetchMaterials();await fetchStockMovements();
      setModStockOut(null);setStockOutForm({quantity:"",purpose:"",location:"",job_id:""});
      if(newStock<=mat.min_stock)setToast("⚠ "+mat.name+" kritik seviyenin altında! ("+newStock+" "+mat.unit+")");
      else setToast("✓ "+qty+" "+mat.unit+" "+mat.name+" çıkışı yapıldı");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  async function doStockIn(){
    const qty=Number(stockInForm.quantity);
    if(!qty||qty<=0){setToast("⚠ Geçerli miktar girin");return;}
    setSubmitting(true);
    try{
      const mat=modStockIn;
      await supabase.from('stock_movements').insert({material_id:mat.id,personnel_id:profile.id,quantity:qty,movement_type:'in',notes:stockInForm.notes||"",movement_date:new Date().toISOString()});
      await supabase.from('materials').update({current_stock:(mat.current_stock||0)+qty}).eq('id',mat.id);
      await fetchMaterials();await fetchStockMovements();
      setModStockIn(null);setStockInForm({quantity:"",notes:""});setToast("✓ "+qty+" "+mat.unit+" "+mat.name+" girişi yapıldı");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  function handleCSV(e){
    const file=e.target.files?.[0];if(!file)return;
    const reader=new FileReader();
    reader.onload=(ev)=>{
      const text=ev.target.result;
      const lines=text.split('\n').filter(l=>l.trim());
      if(lines.length<2){setToast("⚠ CSV dosyası boş veya hatalı");return;}
      const headers=lines[0].split(/[,;\t]/).map(h=>h.trim().toLowerCase().replace(/['"]/g,''));
      const nameIdx=headers.findIndex(h=>h.includes('malzeme')||h.includes('ad')||h.includes('name')||h.includes('ürün'));
      const catIdx=headers.findIndex(h=>h.includes('kategori')||h.includes('category'));
      const unitIdx=headers.findIndex(h=>h.includes('birim')||h.includes('unit'));
      const stockIdx=headers.findIndex(h=>h.includes('stok')||h.includes('stock')||h.includes('miktar'));
      const minIdx=headers.findIndex(h=>h.includes('min')||h.includes('minimum'));
      if(nameIdx===-1){setToast("⚠ 'Malzeme Adı' kolonu bulunamadı");return;}
      const rows=[];
      for(let i=1;i<lines.length;i++){
        const cols=lines[i].split(/[,;\t]/).map(c=>c.trim().replace(/^['"]|['"]$/g,''));
        const name=cols[nameIdx];if(!name)continue;
        rows.push({name,category:catIdx>=0?cols[catIdx]||"Sarf & Hırdavat":"Sarf & Hırdavat",unit:unitIdx>=0?cols[unitIdx]||"Adet":"Adet",current_stock:stockIdx>=0?Number(cols[stockIdx])||0:0,min_stock:minIdx>=0?Number(cols[minIdx])||0:0});
      }
      setBulkData(rows);setBulkParsed(true);
      setToast("✓ "+rows.length+" malzeme okundu — kontrol edip yükleyin");
    };
    reader.readAsText(file,'UTF-8');
    if(e.target)e.target.value="";
  }

  async function doBulkUpload(){
    if(!bulkData.length)return;
    setSubmitting(true);
    try{
      const rows=bulkData.map(r=>({...r,building_id:selBuilding,created_by:profile.id}));
      const batchSize=50;
      for(let i=0;i<rows.length;i+=batchSize){
        await supabase.from('materials').insert(rows.slice(i,i+batchSize));
      }
      await fetchMaterials();setBulkData([]);setBulkParsed(false);setModBulkUpload(false);
      setToast("✓ "+rows.length+" malzeme yüklendi");
    }catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }

  const lowStockMats=bMaterials.filter(m=>m.current_stock<=m.min_stock&&m.min_stock>0);
  const criticalCount=lowStockMats.length;

  const renderDepo=()=>{
    const filtered=bMaterials.filter(m=>{
      if(matCategory!=="all"&&m.category!==matCategory)return false;
      if(matSearch&&!m.name.toLowerCase().includes(matSearch.toLowerCase()))return false;
      return true;
    });
    const purchaseList=lowStockMats.sort((a,b)=>(a.current_stock/Math.max(a.min_stock,1))-(b.current_stock/Math.max(b.min_stock,1)));

    return(<div>
      <div style={S.sec}><span>📦</span> Depo & Stok</div>
      {/* Tabs */}
      <div style={{display:"flex",gap:6,marginBottom:12,overflowX:"auto"}}>
        {[{k:"stock",l:"📦 Stok",c:bMaterials.length},{k:"sayim",l:"🧮 Sayım",c:null},{k:"purchase",l:"🛒 Satın Alma",c:purchaseList.length},{k:"history",l:"📋 Hareketler",c:null},...(canEditFault?[{k:"fiyat",l:"💰 Fiyat",c:null}]:[])].map(t=>(
          <button key={t.k} style={{padding:"8px 14px",borderRadius:10,border:"2px solid "+(depoTab===t.k?C.accent:C.border),background:depoTab===t.k?C.accentD:"transparent",color:depoTab===t.k?C.accent:C.muted,fontWeight:700,fontSize:12,cursor:"pointer",whiteSpace:"nowrap"}} onClick={()=>setDepoTab(t.k)}>{t.l}{t.c!==null&&t.c>0?" ("+t.c+")":""}</button>
        ))}
      </div>

      {/* Critical alert */}
      {criticalCount>0&&depoTab==="stock"&&<div style={{background:C.redD,borderRadius:10,padding:12,marginBottom:12,border:"1px solid "+C.red+"44"}}><div style={{fontSize:13,fontWeight:700,color:C.red}}>🔴 {criticalCount} malzeme kritik seviyede!</div><div style={{fontSize:11,color:C.dim,marginTop:4}}>Satın alma listesini kontrol edin</div></div>}

      {/* STOCK TAB */}
      {depoTab==="stock"&&<>
        <div style={{display:"flex",gap:8,marginBottom:10}}>
          <input style={{...S.inp,flex:1,marginBottom:0}} placeholder="🔍 Malzeme ara..." value={matSearch} onChange={e=>setMatSearch(e.target.value)}/>
        </div>
        <div style={{display:"flex",gap:6,marginBottom:12,overflowX:"auto",paddingBottom:4}}>
          <button style={{padding:"6px 12px",borderRadius:8,border:"none",background:matCategory==="all"?C.accent:C.bg,color:matCategory==="all"?"#fff":C.muted,fontSize:11,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap"}} onClick={()=>setMatCategory("all")}>Tümü</button>
          {MAT_CATS.map(c=><button key={c} style={{padding:"6px 12px",borderRadius:8,border:"none",background:matCategory===c?C.accent:C.bg,color:matCategory===c?"#fff":C.muted,fontSize:11,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap"}} onClick={()=>setMatCategory(c)}>{c}</button>)}
        </div>
        {canEditFault&&<div style={{display:"flex",gap:8,marginBottom:12}}>
          <button style={{...S.btn(C.accent),flex:1}} onClick={()=>{setMatForm({name:"",category:"Sarf & Hırdavat",unit:"Adet",current_stock:0,min_stock:0,notes:""});setModNewMat(true);}}>+ Malzeme Ekle</button>
          <button style={{...S.btn(C.accentD,C.accent),flex:1}} onClick={()=>{setBulkData([]);setBulkParsed(false);setModBulkUpload(true);}}>📄 Toplu Yükle</button>
        </div>}
        {filtered.length===0&&<div style={S.emp}>Malzeme bulunamadı</div>}
        {filtered.map(m=>{const isLow=m.current_stock<=m.min_stock&&m.min_stock>0;const pct=m.min_stock>0?Math.min(100,Math.round((m.current_stock/m.min_stock)*100)):100;return(
          <div key={m.id} style={{...S.crd,borderLeft:"4px solid "+(isLow?C.red:pct<150?C.orange:C.green)}} onClick={()=>setSelMaterial(m)}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{flex:1}}><div style={{fontSize:14,fontWeight:700}}>{m.name}</div><div style={{fontSize:11,color:C.dim}}>{m.category} • {m.unit}</div></div>
              <div style={{textAlign:"right"}}><div style={{fontSize:20,fontWeight:800,color:isLow?C.red:C.text}}>{m.current_stock}</div><div style={{fontSize:9,color:C.dim}}>{m.unit}</div></div>
            </div>
            {m.min_stock>0&&<div style={{marginTop:8}}><div style={{height:6,borderRadius:3,background:C.bg,overflow:"hidden"}}><div style={{height:"100%",borderRadius:3,width:Math.min(100,pct)+"%",background:isLow?C.red:pct<150?C.orange:C.green,transition:"width 0.3s"}}/></div><div style={{display:"flex",justifyContent:"space-between",marginTop:3}}><div style={{fontSize:9,color:C.dim}}>Min: {m.min_stock}</div>{isLow&&<div style={{fontSize:9,color:C.red,fontWeight:700}}>⚠ Kritik</div>}</div></div>}
            <button style={{marginTop:8,padding:"8px",borderRadius:8,border:"1px solid "+C.accent+"44",background:C.accentD,color:C.accent,fontSize:12,fontWeight:700,cursor:"pointer",width:"100%"}} onClick={e=>{e.stopPropagation();setModStockOut(m);setStockOutForm({quantity:"",purpose:"",location:""});}}>📤 Malzeme Al</button>
          </div>
        );})}
      </>}

      {/* PURCHASE LIST TAB */}
      {depoTab==="purchase"&&(()=>{
        // Arizalardan gelen talepler: stogu yetmedigi icin 'requested' isaretlenen kalemler.
        // Kritik stok listesinden bagimsiz — min_stock 0 olsa bile buraya duser.
        const talepler=fmRequested.map(x=>({fm:x,f:bFaults.find(ff=>ff.id===x.fault_id),
          mat:materials.find(m=>m.id===x.material_id)}));
        // Split into zero stock (tükenmiş) and low stock (azalan)
        const zeroStock=purchaseList.filter(m=>m.current_stock===0);
        const lowStock=purchaseList.filter(m=>m.current_stock>0);
        // Group by category
        const groupByCategory=(list)=>{
          const groups={};
          list.forEach(m=>{const cat=m.category||"Diğer";if(!groups[cat])groups[cat]=[];groups[cat].push(m);});
          return Object.entries(groups).sort((a,b)=>a[0].localeCompare(b[0]));
        };
        const zeroGroups=groupByCategory(zeroStock);
        const lowGroups=groupByCategory(lowStock);
        const totalNeed=purchaseList.reduce((s,m)=>s+Math.max(0,(m.min_stock||1)*2-m.current_stock),0);
        
        // Build shareable text
        const buildShareText=()=>{
          let txt="📋 SATIN ALMA LİSTESİ\n"+curBuildingName+" — "+new Date().toLocaleDateString("tr-TR")+"\n\n";
          if(talepler.length>0){
            txt+="🧰 ARIZALAR İÇİN TALEP EDİLEN ("+talepler.length+" kalem)\n";
            talepler.forEach(t=>{txt+="    • "+t.fm.material_name+" → "+Number(t.fm.quantity)+" "+(t.fm.unit||"")+
              (t.f?"  [arıza: "+t.f.title+"]":"")+"\n";});
            txt+="\n";
          }
          if(zeroStock.length>0){
            txt+="🔴 STOK TÜKENMİŞ ("+zeroStock.length+" kalem)\n";
            zeroGroups.forEach(([cat,items])=>{
              txt+="  "+cat+":\n";
              items.forEach(m=>{txt+="    • "+m.name+" → "+Math.max(1,(m.min_stock||1)*2)+" "+m.unit+" alınmalı\n";});
            });
            txt+="\n";
          }
          if(lowStock.length>0){
            txt+="🟡 STOK AZALIYOR ("+lowStock.length+" kalem)\n";
            lowGroups.forEach(([cat,items])=>{
              txt+="  "+cat+":\n";
              items.forEach(m=>{const need=Math.max(0,(m.min_stock||1)*2-m.current_stock);txt+="    • "+m.name+" — Mevcut: "+m.current_stock+", "+need+" "+m.unit+" alınmalı\n";});
            });
          }
          txt+="\nToplam "+purchaseList.length+" kalem";
          return txt;
        };

        return(<>
          {talepler.length>0&&<div style={{marginBottom:16}}>
            <div style={{...S.sec,color:C.purple}}><span>🧰</span> Arızalar İçin Talep Edilen ({talepler.length})</div>
            <div style={{fontSize:11,color:C.dim,marginBottom:8}}>Stok yetmediği için arıza kaydından talep edilen kalemler. Malzeme geldikten sonra Depo {'>'} Stok Girişi yapıp arıza kartından çıkışını verin.</div>
            {talepler.map(t=>(<div key={t.fm.id} style={{...S.crd,borderLeft:`4px solid ${C.purple}`,cursor:t.f?"pointer":"default"}}
              onClick={()=>{if(t.f){setSelFault(t.f);setPage("faults");}}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
                <div style={{flex:1}}>
                  <div style={{fontSize:13,fontWeight:700}}>{t.fm.material_name}</div>
                  {t.f&&<div style={{fontSize:11,color:C.dim,marginTop:2}}>🔧 {t.f.title} · 📍 {t.f.location}</div>}
                  <div style={{fontSize:10,color:C.muted,marginTop:3}}>Depoda {t.mat?Number(t.mat.current_stock):0} {t.mat?.unit||t.fm.unit||""} var</div>
                </div>
                <div style={{textAlign:"right"}}>
                  <div style={{fontSize:18,fontWeight:800,color:C.purple}}>{Number(t.fm.quantity)}</div>
                  <div style={{fontSize:9,color:C.dim}}>{t.fm.unit||""} gerekli</div>
                </div>
              </div>
            </div>))}
          </div>}
          {/* Summary banner */}
          <div style={{...S.lawBox,marginBottom:12,borderColor:purchaseList.length>0?C.red+"66":C.green+"44",background:purchaseList.length>0?"rgba(192,38,45,0.06)":"rgba(6,118,71,0.06)"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:15,fontWeight:800,color:purchaseList.length>0?C.red:C.green}}>🛒 Satın Alma Listesi</div>
                <div style={{fontSize:11,color:C.dim,marginTop:2}}>Minimum stok altındaki malzemeler</div>
              </div>
              <div style={{textAlign:"right"}}>
                <div style={{fontSize:24,fontWeight:800,color:purchaseList.length>0?C.red:C.green}}>{purchaseList.length}</div>
                <div style={{fontSize:9,color:C.dim}}>kalem</div>
              </div>
            </div>
            {purchaseList.length>0&&<div style={{display:"flex",gap:8,marginTop:10}}>
              <div style={{flex:1,background:C.redD,borderRadius:8,padding:"6px 10px",textAlign:"center"}}>
                <div style={{fontSize:16,fontWeight:800,color:C.red}}>{zeroStock.length}</div>
                <div style={{fontSize:9,color:C.dim}}>Tükenmiş</div>
              </div>
              <div style={{flex:1,background:C.orangeD,borderRadius:8,padding:"6px 10px",textAlign:"center"}}>
                <div style={{fontSize:16,fontWeight:800,color:C.orange}}>{lowStock.length}</div>
                <div style={{fontSize:9,color:C.dim}}>Azalan</div>
              </div>
            </div>}
          </div>

          {purchaseList.length===0&&<div style={S.emp}>Tüm malzemeler yeterli seviyede ✓</div>}

          {/* Zero stock section */}
          {zeroStock.length>0&&<>
            <div style={{...S.sec,color:C.red}}><span>🔴</span> Stok Tükenmiş ({zeroStock.length})</div>
            {zeroGroups.map(([cat,items])=><div key={"z-"+cat}>
              <div style={{fontSize:11,fontWeight:700,color:C.muted,padding:"6px 0",borderBottom:"1px solid "+C.border}}>{cat} ({items.length})</div>
              {items.map(m=>{const need=Math.max(1,(m.min_stock||1)*2);return(
                <div key={m.id} style={{...S.crd,borderLeft:"4px solid "+C.red,background:"rgba(192,38,45,0.04)"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                    <div style={{flex:1}}><div style={{fontSize:13,fontWeight:700}}>{m.name}</div>{m.notes&&<div style={{fontSize:10,color:C.dim}}>{m.notes}</div>}</div>
                    <div style={{textAlign:"right",flexShrink:0}}>
                      <div style={{fontSize:12,fontWeight:800,color:C.red}}>STOK YOK</div>
                      <div style={{fontSize:13,fontWeight:800,color:C.accent,marginTop:2}}>{need} {m.unit} al</div>
                    </div>
                  </div>
                </div>
              );})}
            </div>)}
          </>}

          {/* Low stock section */}
          {lowStock.length>0&&<>
            <div style={{...S.sec,color:C.orange,marginTop:zeroStock.length>0?16:0}}><span>🟡</span> Stok Azalıyor ({lowStock.length})</div>
            {lowGroups.map(([cat,items])=><div key={"l-"+cat}>
              <div style={{fontSize:11,fontWeight:700,color:C.muted,padding:"6px 0",borderBottom:"1px solid "+C.border}}>{cat} ({items.length})</div>
              {items.map(m=>{const need=Math.max(0,(m.min_stock||1)*2-m.current_stock);const pct=m.min_stock>0?Math.round((m.current_stock/m.min_stock)*100):0;return(
                <div key={m.id} style={{...S.crd,borderLeft:"4px solid "+C.orange}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                    <div style={{flex:1}}>
                      <div style={{fontSize:13,fontWeight:700}}>{m.name}</div>
                      <div style={{fontSize:11,color:C.dim}}>Mevcut: <span style={{color:C.orange,fontWeight:700}}>{m.current_stock}</span> / Min: {m.min_stock} {m.unit}</div>
                      <div style={{height:4,borderRadius:2,background:C.bg,overflow:"hidden",marginTop:4,maxWidth:120}}><div style={{height:"100%",borderRadius:2,width:pct+"%",background:C.orange}}/></div>
                    </div>
                    <div style={{textAlign:"right",flexShrink:0}}>
                      <div style={{fontSize:15,fontWeight:800,color:C.accent}}>{need}</div>
                      <div style={{fontSize:10,color:C.dim}}>{m.unit} al</div>
                    </div>
                  </div>
                </div>
              );})}
            </div>)}
          </>}

          {/* Action buttons */}
          {purchaseList.length>0&&canEditFault&&<div style={{marginTop:16,display:"flex",flexDirection:"column",gap:8}}>
            <button style={S.btn(C.accent)} onClick={()=>{const txt=buildShareText();navigator.clipboard?.writeText(txt).then(()=>setToast("📋 Liste panoya kopyalandı")).catch(()=>setToast("Kopyalanamadı"));}}>📋 Listeyi Kopyala</button>
            <button style={S.btn(C.greenD,C.green)} onClick={()=>{const txt=buildShareText();const encoded=encodeURIComponent(txt);window.open("https://wa.me/?text="+encoded,"_blank");}}>💬 WhatsApp ile Paylaş</button>
          </div>}
        </>);
      })()}

      {depoTab==="sayim"&&renderSayim()}
      {depoTab==="fiyat"&&canEditFault&&renderFiyat()}

      {/* HISTORY TAB */}
      {depoTab==="history"&&<>
        {bStockMovements.slice(0,50).map(mv=>{const mat=materials.find(m=>m.id===mv.material_id);const pers=profiles.find(p=>p.id===mv.personnel_id);const isOut=mv.movement_type==="out";return(
          <div key={mv.id} style={{...S.crd,borderLeft:"4px solid "+(isOut?C.orange:C.green)}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"start"}}>
              <div><div style={{fontSize:13,fontWeight:700}}>{mat?.name||"?"}</div><div style={{fontSize:11,color:C.dim}}>{pers?.full_name||"?"} • {new Date(mv.movement_date).toLocaleDateString("tr-TR",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</div></div>
              <div style={S.tag(isOut?C.orangeD:C.greenD,isOut?C.orange:C.green)}>{isOut?"📤 -":"📥 +"}{mv.quantity} {mat?.unit||""}</div>
            </div>
            {mv.purpose&&<div style={{fontSize:11,color:C.text,marginTop:4}}>📋 {mv.purpose}</div>}
            {mv.location&&<div style={{fontSize:11,color:C.dim}}>📍 {mv.location}</div>}
          </div>
        );})}
        {bStockMovements.length===0&&<div style={S.emp}>Henüz stok hareketi yok</div>}
      </>}
    </div>);
  };

  const renderMaterialDetail=()=>{
    if(!selMaterial)return null;const m=selMaterial;
    const mvs=stockMovements.filter(mv=>mv.material_id===m.id).slice(0,20);
    const isLow=m.current_stock<=m.min_stock&&m.min_stock>0;
    return(<div data-geri="1" style={S.mod} onClick={()=>setSelMaterial(null)}><div style={{...S.modC,maxHeight:"90"+VH,overflowY:"auto"}} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:4}}>{m.name}</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>{m.category} • {m.unit}</div>
      <div style={{display:"flex",gap:10,marginBottom:12}}>
        <div style={{flex:1,background:isLow?C.redD:C.greenD,borderRadius:10,padding:12,textAlign:"center"}}><div style={{fontSize:28,fontWeight:800,color:isLow?C.red:C.green}}>{m.current_stock}</div><div style={{fontSize:10,color:C.dim}}>Mevcut Stok</div></div>
        <div style={{flex:1,background:C.bg,borderRadius:10,padding:12,textAlign:"center",border:"1px solid "+C.border}}><div style={{fontSize:28,fontWeight:800,color:C.text}}>{m.min_stock}</div><div style={{fontSize:10,color:C.dim}}>Minimum</div></div>
      </div>
      {isLow&&<div style={{background:C.redD,borderRadius:10,padding:10,marginBottom:12,textAlign:"center"}}><span style={{color:C.red,fontWeight:700,fontSize:13}}>⚠ Kritik — Satın alma gerekli!</span></div>}
      {m.notes&&<div style={{fontSize:12,color:C.dim,marginBottom:12}}>📝 {m.notes}</div>}
      <div style={{display:"flex",gap:8,marginBottom:12}}>
        <button style={{...S.btn(C.accentD,C.accent),flex:1}} onClick={()=>{setSelMaterial(null);setModStockOut(m);setStockOutForm({quantity:"",purpose:"",location:""});}}>📤 Çıkış</button>
        {canEditFault&&<button style={{...S.btn(C.greenD,C.green),flex:1}} onClick={()=>{setSelMaterial(null);setModStockIn(m);setStockInForm({quantity:"",notes:""});}}>📥 Giriş</button>}
      </div>
      {mvs.length>0&&<div><div style={{fontSize:11,color:C.muted,fontWeight:600,marginBottom:6}}>Son Hareketler</div>{mvs.map(mv=>{const pers=profiles.find(p=>p.id===mv.personnel_id);const isOut=mv.movement_type==="out";return(
        <div key={mv.id} style={{padding:"8px 0",borderBottom:"1px solid "+C.border,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div><div style={{fontSize:12}}>{pers?.full_name||"?"}</div><div style={{fontSize:10,color:C.dim}}>{new Date(mv.movement_date).toLocaleDateString("tr-TR",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</div>{mv.purpose&&<div style={{fontSize:10,color:C.dim}}>📋 {mv.purpose}</div>}</div>
          <div style={{fontSize:13,fontWeight:700,color:isOut?C.orange:C.green}}>{isOut?"-":"+"}{mv.quantity}</div>
        </div>
      );})}</div>}
      {canEditFault&&<><div style={S.dv}/>
        <div style={S.lbl}>Tür</div>
        <div style={{display:"flex",gap:6,marginBottom:6}}>{[["parca","🔩 Parça"],["sarf","🧴 Sarf"],["alet","🧰 Alet"]].map(([k,l])=>(
          <button key={k} style={{...S.btnS((m.tur||"parca")===k?C.accentD:C.bg,(m.tur||"parca")===k?C.accent:C.muted),flex:1,border:`1px solid ${(m.tur||"parca")===k?C.accent:C.border}`}} disabled={submitting} onClick={()=>{if((m.tur||"parca")!==k)malzemeAyar(m,{tur:k});}}>{l}</button>))}</div>
        <div style={{fontSize:10,color:C.dim,marginBottom:10}}>Parça: kapanışta adetle stoktan düşer. Sarf (silikon, 502…): "kullanıldı" işaretlenir, stok sayımla düzelir. Alet: kapanışta listelenmez.</div>
        <div style={S.lbl}>Birim fiyat (₺){m.fiyat_tarih?<span style={{fontWeight:400,color:C.muted}}> · {new Date(m.fiyat_tarih).toLocaleDateString("tr-TR")}</span>:null}</div>
        <div style={{display:"flex",gap:6,alignItems:"stretch"}}>
          <input key={"bf"+m.id+String(m.birim_fiyat)} aria-label="Birim fiyat" style={{...S.inp,flex:1,marginBottom:0}} inputMode="decimal" placeholder="Örn. 125,50" defaultValue={m.birim_fiyat!=null?String(m.birim_fiyat).replace(".",","):""}
            onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}} onBlur={e=>fiyatKaydet(m,e.target.value)}/>
        </div>
        <div style={{fontSize:10,color:C.dim,margin:"4px 0 6px"}}>Yazıp dışarı dokununca kaydolur. Maliyet raporu bu fiyatla hesaplanır.</div>
        <button style={S.btn(C.border,C.text)} onClick={()=>{const newMin=prompt("Yeni minimum stok değeri:",m.min_stock);if(newMin!==null){const v=Number(newMin);if(!isNaN(v)){supabase.from('materials').update({min_stock:v}).eq('id',m.id).then(()=>{fetchMaterials();setSelMaterial({...m,min_stock:v});setToast("✓ Min stok güncellendi");});}}}}> Minimum Stok Düzenle</button></>}
      {isAdmin&&<button style={S.btn(C.redD,C.red)} onClick={async()=>{await supabase.from('materials').delete().eq('id',m.id);await fetchMaterials();setSelMaterial(null);setToast("🗑 Malzeme silindi");}}>🗑 Malzemeyi Sil</button>}
      <button style={S.btn(C.border,C.text)} onClick={()=>setSelMaterial(null)}>Kapat</button>
    </div></div>);
  };

  const renderAbsSheet=()=>{
    if(!absSheet)return null;const u=absSheet;const td=todayStr();
    const plan=(shByDate[td]||[]).find(s=>s.personnel_id===u.id);const L=plan?SH_LBL[plan.shift_type]:null;
    const bekleyen=leavesState.find(l=>l.personnel_id===u.id&&["pending_chef","pending_manager"].includes(l.status)
      &&Array.isArray(l.dates)&&l.dates.includes(td)&&l.leave_type!=="hourly");
    const uyari=!devMeta.dus||td<devMeta.dus;
    const saatlik=leavesState.find(l=>l.personnel_id===u.id&&l.status!=="rejected"&&l.leave_type==="hourly"&&Array.isArray(l.dates)&&l.dates.includes(td));
    const kapat=()=>{setAbsSheet(null);setAbsSrc(false);};
    // Gece nobeti 17:00'de baslar: oncesinde kayit acan sebepler secilemez; sozlu izin / rapor serbest
    const geceKilit=plan?.shift_type==="night"&&new Date().getHours()<17;
    const opt=(ic,t,d,on,col,kilit)=>(<button key={t} disabled={submitting||kilit} onClick={on}
      style={{display:"flex",alignItems:"center",gap:10,width:"100%",textAlign:"left",padding:"11px 12px",marginBottom:7,
        borderRadius:10,border:`1px solid ${col}55`,background:col+"14",color:C.text,cursor:kilit?"not-allowed":"pointer",WebkitAppearance:"none",opacity:(submitting||kilit)?0.45:1}}>
      <span style={{fontSize:20}}>{ic}</span>
      <span style={{flex:1}}><span style={{display:"block",fontSize:13,fontWeight:700}}>{t}</span>
        <span style={{display:"block",fontSize:10,color:C.dim,marginTop:1}}>{d}</span></span>
    </button>);
    return(<div data-geri="1" style={S.mod} onClick={kapat}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:2}}>❌ {u.full_name} — bugün yok</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>{L?`Çizelgeye göre: ${L[0]}${L[1]?" ("+L[1]+")":""}`:"Çizelgede bugün için kayıt yok"}</div>
      {saatlik&&<div style={{background:C.orangeD,border:`1px solid ${C.orange}55`,borderRadius:9,padding:"8px 10px",marginBottom:10,fontSize:12,color:C.orange}}>
        ⏰ Bugün saatlik izni var ({saatlik.total_hours} saat). İzin bitince gelecekse <b>yok işaretleme</b> — Vazgeç'e bas, geldiğinde ✅ yap.</div>}
      {geceKilit&&<div style={{background:C.blueD,border:`1px solid ${C.blue}55`,borderRadius:9,padding:"8px 10px",marginBottom:10,fontSize:12,color:C.blue}}>
        🌙 Gece vardiyası 17:00'de başlıyor. Şimdi sadece <b>sözlü izin</b> ya da <b>rapor</b> kaydedilebilir; gelmezse 17:00'den sonra işaretle.</div>}
      {canShiftEdit&&["night","weekend_day"].includes(plan?.shift_type)&&opt("🔁","Yerine başkası gelecek","Nedenini ve gelecek kişiyi seç, çizelge ile yoklama birlikte düzelir",()=>{kapat();setNbHedef({gun:td,tur:plan.shift_type,bolum:u.department||"mekanik",satir:plan});},C.accent)}
      {bekleyen&&opt("🌴","İzin talebi var — izinli işaretle","Bekleyen talebi onay sürecinde",()=>markAbsent(u,"izinli"),C.teal,geceKilit)}
      {!absSrc
        ?opt("🗣","Sözlü izin verdim","Kişi adına izin kaydı oluşur, yöneticiye onaya gider",()=>setAbsSrc(true),C.accent)
        :<div style={{border:`1px solid ${C.accent}55`,borderRadius:10,padding:10,marginBottom:7}}>
          <div style={{fontSize:12,fontWeight:700,marginBottom:8}}>🗣 Hangi bakiyeden düşülsün?</div>
          <div style={{display:"flex",gap:6}}>
            <button style={{...S.btnS(C.accentD,C.accent),flex:1,padding:"10px 6px"}} disabled={submitting} onClick={()=>markAbsent(u,"sozlu_izin","overtime")}>
              ⏱ Mesai izni<br/><span style={{fontSize:10,fontWeight:500}}>kalan {remDays(u.id)} gün</span></button>
            <button style={{...S.btnS(C.tealD,C.teal),flex:1,padding:"10px 6px"}} disabled={submitting} onClick={()=>markAbsent(u,"sozlu_izin","annual")}>
              🌴 Yıllık izin<br/><span style={{fontSize:10,fontWeight:500}}>kalan {annualRemaining(u.id)} gün</span></button>
          </div>
        </div>}
      {opt("🏥","Raporlu","Bakiyeden düşülmez — rapor belgesi İK'ya",()=>markAbsent(u,"raporlu"),C.blue)}
      {opt("⏳","İzin talebi yok — kendisi girecek",devAktif?"Kişiye bildirim gider, 48 saat süresi başlar":"Sebep kaydedilir",()=>markAbsent(u,"kendisi"),C.orange,geceKilit)}
      {opt("❓","Habersiz gelmedi",devAktif?"Kişiye bildirim gider, 48 saat süresi başlar":"Sebep kaydedilir",()=>markAbsent(u,"habersiz"),C.red,geceKilit)}
      <div style={{fontSize:10,color:C.dim,margin:"6px 0 4px"}}>
        {!devAktif?"Sistem henüz açılmadı: sebep kaydedilir, süre ve düşüm işlemez."
          :uyari?"Uyarı dönemi: 48 saatte izin girilmezse kişi uyarılır, bakiye düşülmez."
          :"48 saatte izin girilmezse 8 saat mesai izni otomatik düşülür."}
      </div>
      <button style={S.btn(C.bg,C.muted)} onClick={kapat}>Vazgeç</button>
    </div></div>);
  };

  const renderStockOutModal=()=>{
    if(!modStockOut)return null;const m=modStockOut;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModStockOut(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:4}}>📤 Malzeme Çıkışı</div>
      <div style={{fontSize:13,color:C.dim,marginBottom:12}}>{m.name} • Mevcut: <b style={{color:C.accent}}>{m.current_stock} {m.unit}</b></div>
      <div style={S.lbl}>Miktar ({m.unit})</div>
      <input style={S.inp} type="number" inputMode="decimal" placeholder={"Kaç "+m.unit+"?"} value={stockOutForm.quantity} onChange={e=>setStockOutForm(p=>({...p,quantity:e.target.value}))}/>
      {stockOutForm.quantity&&Number(stockOutForm.quantity)>m.current_stock&&<div style={{fontSize:12,color:C.red,marginBottom:8}}>⚠ Stokta yeterli yok! ({m.current_stock} {m.unit} mevcut)</div>}
      <div style={S.lbl}>Hangi iş için? (zorunlu)</div>
      <input style={S.inp} placeholder="Örn: 5. kat klima bakımı" value={stockOutForm.purpose} onChange={e=>setStockOutForm(p=>({...p,purpose:e.target.value}))}/>
      <div style={S.lbl}>Lokasyon</div>
      <input style={S.inp} placeholder="Örn: 7. Kat B Blok" value={stockOutForm.location} onChange={e=>setStockOutForm(p=>({...p,location:e.target.value}))}/>
      {(()=>{const sinir=Date.now()-36*3600000;
        const isler=bPJobs.filter(x=>x.status==="open"||(x.status==="done"&&x.completed_at&&new Date(x.completed_at).getTime()>sinir))
          .sort((a,b)=>(a.status==="open"?0:1)-(b.status==="open"?0:1)||String(b.created_at).localeCompare(String(a.created_at))).slice(0,40);
        const sec=stockOutForm.job_id||"";
        const zaten=sec&&stockMovements.some(mv=>mv.job_id===sec&&mv.material_id===m.id&&mv.kaynak==="kapanis");
        return(<>
          <div style={S.lbl}>İş emri (isteğe bağlı)</div>
          <select aria-label="İş emri" style={S.sel} value={sec} onChange={e=>{const id=e.target.value;const jj=bPJobs.find(x=>x.id===id);
            setStockOutForm(p=>({...p,job_id:id,purpose:p.purpose||(jj?`#${jj.is_no||""} ${jj.title}`.trim().slice(0,90):""),location:p.location||(jj?.location||"")}));}}>
            <option value="">— İşe bağlı değil (proje, teslim…) —</option>
            {isler.map(x=><option key={x.id} value={x.id}>{x.status==="done"?"✅ ":""}#{x.is_no||"?"} {String(x.title||"").slice(0,48)}</option>)}
          </select>
          {zaten&&<div style={{fontSize:12,color:C.orange,marginBottom:8}}>⚠ Bu malzeme bu işin kapanışında zaten stoktan düştü. Tekrar çıkış girersen çift düşer.</div>}
        </>);})()}
      <button style={S.btn(C.accent)} onClick={doStockOut} disabled={submitting}>{submitting?"...":"Çıkış Yap"}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>setModStockOut(null)}>İptal</button>
    </div></div>);
  };

  const renderStockInModal=()=>{
    if(!modStockIn)return null;const m=modStockIn;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModStockIn(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:4}}>📥 Malzeme Girişi</div>
      <div style={{fontSize:13,color:C.dim,marginBottom:12}}>{m.name} • Mevcut: <b style={{color:C.accent}}>{m.current_stock} {m.unit}</b></div>
      <div style={S.lbl}>Miktar ({m.unit})</div>
      <input style={S.inp} type="number" inputMode="decimal" placeholder={"Kaç "+m.unit+" geldi?"} value={stockInForm.quantity} onChange={e=>setStockInForm(p=>({...p,quantity:e.target.value}))}/>
      <div style={S.lbl}>Not (opsiyonel)</div>
      <input style={S.inp} placeholder="Örn: Satın alma ile geldi" value={stockInForm.notes} onChange={e=>setStockInForm(p=>({...p,notes:e.target.value}))}/>
      <button style={S.btn(C.green)} onClick={doStockIn} disabled={submitting}>{submitting?"...":"Giriş Yap"}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>setModStockIn(null)}>İptal</button>
    </div></div>);
  };

  const renderNewMatModal=()=>{
    if(!modNewMat)return null;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModNewMat(false)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:16}}>+ Yeni Malzeme</div>
      <div style={S.lbl}>Malzeme Adı</div>
      <input style={S.inp} placeholder="Örn: 500 lt Genleşme Tankı" value={matForm.name} onChange={e=>setMatForm(p=>({...p,name:e.target.value}))}/>
      <div style={{display:"flex",gap:10}}>
        <div style={{flex:1}}><div style={S.lbl}>Kategori</div><select style={S.sel} value={matForm.category} onChange={e=>setMatForm(p=>({...p,category:e.target.value}))}>{MAT_CATS.map(c=><option key={c} value={c}>{c}</option>)}</select></div>
        <div style={{flex:1}}><div style={S.lbl}>Birim</div><select style={S.sel} value={matForm.unit} onChange={e=>setMatForm(p=>({...p,unit:e.target.value}))}>{MAT_UNITS.map(u=><option key={u} value={u}>{u}</option>)}</select></div>
      </div>
      <div style={{display:"flex",gap:10}}>
        <div style={{flex:1}}><div style={S.lbl}>Mevcut Stok</div><input style={S.inp} type="number" inputMode="decimal" value={matForm.current_stock} onChange={e=>setMatForm(p=>({...p,current_stock:e.target.value}))}/></div>
        <div style={{flex:1}}><div style={S.lbl}>Minimum Stok</div><input style={S.inp} type="number" inputMode="decimal" value={matForm.min_stock} onChange={e=>setMatForm(p=>({...p,min_stock:e.target.value}))}/></div>
      </div>
      <div style={S.lbl}>Not</div>
      <input style={S.inp} placeholder="Opsiyonel not..." value={matForm.notes} onChange={e=>setMatForm(p=>({...p,notes:e.target.value}))}/>
      <button style={S.btn(C.accent)} onClick={addMaterial} disabled={submitting}>{submitting?"...":"Kaydet"}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>setModNewMat(false)}>İptal</button>
    </div></div>);
  };

  const renderBulkUploadModal=()=>{
    if(!modBulkUpload)return null;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModBulkUpload(false)}><div style={{...S.modC,maxHeight:"90"+VH,overflowY:"auto"}} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:4}}>📄 CSV Toplu Yükleme</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:16}}>Excel dosyanızı CSV olarak kaydedin ve yükleyin</div>
      <div style={{...S.lawBox,marginBottom:12}}><div style={{fontSize:11,color:C.muted,fontWeight:600,marginBottom:4}}>CSV Format Örneği:</div><div style={{fontSize:11,color:C.text,fontFamily:"monospace",lineHeight:1.6}}>Malzeme Adı,Kategori,Birim,Stok,Minimum<br/>Genleşme Tankı 500lt,Tesisat,Adet,2,3<br/>Bakır Boru 15mm,Tesisat,Metre,50,20<br/>Kompresör Yağı,Klima/Havalandırma,Litre,10,5</div></div>
      {!bulkParsed?<>
        <button style={S.btn(C.accent)} onClick={()=>csvRef.current?.click()}>📁 CSV Dosyası Seç</button>
        <input ref={csvRef} type="file" accept=".csv,.txt,.tsv" style={{display:"none"}} onChange={handleCSV}/>
      </>:<>
        <div style={{fontSize:13,fontWeight:700,color:C.green,marginBottom:8}}>✓ {bulkData.length} malzeme okundu</div>
        <div style={{maxHeight:200,overflowY:"auto",marginBottom:12}}>{bulkData.slice(0,20).map((r,i)=>(
          <div key={i} style={{fontSize:11,padding:"6px 0",borderBottom:"1px solid "+C.border,display:"flex",justifyContent:"space-between"}}>
            <span>{r.name}</span><span style={{color:C.dim}}>{r.category} • {r.current_stock} {r.unit}</span>
          </div>
        ))}{bulkData.length>20&&<div style={{fontSize:11,color:C.dim,padding:6}}>...ve {bulkData.length-20} malzeme daha</div>}</div>
        <button style={S.btn(C.accent)} onClick={doBulkUpload} disabled={submitting}>{submitting?"Yükleniyor...":"✓ "+bulkData.length+" Malzeme Yükle"}</button>
        <button style={S.btn(C.border,C.text)} onClick={()=>{setBulkData([]);setBulkParsed(false);}}>Farklı Dosya Seç</button>
      </>}
      <button style={S.btn(C.border,C.text)} onClick={()=>setModBulkUpload(false)}>Kapat</button>
    </div></div>);
  };

  // ═══ İş emirlerim (personel / izleyici) ═══
  // ═══ v5.43: Personel verimi (şef/yönetici) — zorluk puanı, vardiya gününe göre ═══
  const renderVerim=(V)=>{
    const K=Array.isArray(V.kisiler)?V.kisiler:[];const E=V.ekip||{};const T=V.toplam||{};const dg=T.dagilim||{};
    const topIs=[1,2,3,4,5].reduce((a,n)=>a+(Number(dg[n])||0),0);
    const dikkat=K.filter(k=>!k.pasif&&Array.isArray(k.isaretler)&&k.isaretler.length>0);
    const pasif=K.filter(k=>k.pasif&&(k.is>0||k.gun>0));
    const birimler=[...new Set(K.filter(k=>!k.pasif).map(k=>k.birim||"mekanik"))];
    const azB=birimler.filter(b=>E[b]&&!E[b].yeterli);const azVeri=azB.length>0;
    return(<div style={{marginBottom:14}}>
      <div style={{fontSize:13,fontWeight:800,marginBottom:6}}>🏆 Personel verimi <span style={{fontSize:11,fontWeight:500,color:C.muted}}>· zorluk puanıyla</span></div>
      <div style={{background:C.bg,borderRadius:10,padding:"8px 10px",marginBottom:8}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,color:C.dim,marginBottom:5}}><span>Biten {T.is||0} iş · <b style={{color:C.text}}>{nf1(T.puan)} puan</b></span>{T.dogrulanmamis>0&&<span role="button" style={{color:C.orange,cursor:"pointer",fontWeight:700}} onClick={()=>setZorOnay(true)}>⚙️ {T.dogrulanmamis} onaysız</span>}</div>
        {topIs>0&&<div style={{display:"flex",height:8,borderRadius:4,overflow:"hidden",background:C.border}}>{[1,2,3,4,5].map(n=>Number(dg[n])>0?<div key={n} style={{width:`${100*dg[n]/topIs}%`,background:ZR[n].c}}/>:null)}</div>}
        <div style={{display:"flex",flexWrap:"wrap",gap:"2px 10px",fontSize:10,color:C.muted,marginTop:5}}>{[1,2,3,4,5].map(n=><span key={n}><span style={{color:ZR[n].c,fontWeight:800}}>●</span> {ZR[n].ad} {dg[n]||0}</span>)}</div>
      </div>
      {azVeri&&<div style={{...S.lawBox,padding:10,marginBottom:8,borderColor:C.blue+"44",background:C.blueD}}>
        <div style={{fontSize:11,color:C.blue,fontWeight:700}}>📉 {azB.length<birimler.length?azB.map(b=>b==="elektrik"?"Elektrik":"Mekanik").join(", ")+": k":"K"}arşılaştırma için veri henüz az</div>
        <div style={{fontSize:10,color:C.dim,marginTop:2}}>"Ekibe göre %" bölümde en az 3 aktif kişi iş kapatınca ve günlük ortalama 0,3 puanı geçince açılır. Ekip ~2 hafta işleri Telegram/uygulamadan kapatınca anlamlı olur; o zamana kadar ham sayılara bak.</div>
      </div>}
      {dikkat.length>0&&<div style={{...S.lawBox,padding:10,marginBottom:8,borderColor:C.red+"55",background:C.redD}}>
        <div style={{fontSize:12,fontWeight:800,color:C.red,marginBottom:2}}>⚠ Dikkat: {dikkat.length} kişi</div>
        {dikkat.map(k=>(<div key={k.id} style={{fontSize:11,color:C.text,marginTop:5}}><b>{k.ad}</b>{k.isaretler.map((x,i)=><div key={i} style={{color:C.dim,paddingLeft:8}}>• {x}</div>)}</div>))}
      </div>}
      {birimler.map(b=>{const e=E[b]||{};const L=K.filter(k=>(k.birim||"mekanik")===b&&!k.pasif);const mx=Math.max(1,...L.map(k=>Number(k.puan_gun)||0));
        return(<div key={b} style={{marginBottom:4}}>
          <div style={{fontSize:10,fontWeight:700,color:C.muted,margin:"6px 0 5px",letterSpacing:0.3}}>{b==="elektrik"?"⚡ ELEKTRİK":"🔧 MEKANİK"} · ekip ortası {nf1(e.puan_gun)} puan/gün{e.ust_dk!=null?` · üstlenme ${e.ust_dk} dk`:""}</div>
          {L.map((k,i)=>{const o=k.oran;const ac=vSec===k.id;const nis=Array.isArray(k.isaretler)?k.isaretler.length:0;
            const renk=o==null?C.accentL:o>=80?C.green:o>=50?C.orange:C.red;
            const w=o!=null?Math.min(100,o/1.5):Math.round(100*(Number(k.puan_gun)||0)/mx);
            return(<div key={k.id} role="button" onClick={()=>setVSec(ac?null:k.id)} style={{background:C.card,border:`1px solid ${nis>0?C.red+"55":C.border}`,borderRadius:12,padding:"9px 10px",marginBottom:6,cursor:"pointer"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:8}}>
                <div style={{fontSize:13,fontWeight:700,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{i+1}. {k.ad}{nis>0?<span style={{color:C.red}}> ⚠{nis}</span>:null}</div>
                <div style={{fontSize:15,fontWeight:800,color:renk,whiteSpace:"nowrap"}}>{nf1(k.puan_gun)}<span style={{fontSize:10,fontWeight:600,color:C.muted}}> puan/gün{o!=null?` · %${o}`:""}</span></div>
              </div>
              <div style={{position:"relative",height:6,background:C.bg,borderRadius:3,marginTop:6}}>
                <div style={{width:`${w}%`,height:"100%",background:renk,borderRadius:3}}/>
                {o!=null&&<div style={{position:"absolute",left:`${100/1.5}%`,top:-3,width:2,height:12,background:C.text,opacity:.35}}/>}
              </div>
              <div style={{fontSize:10,color:C.muted,marginTop:5}}>{k.gun} gün · {k.is} iş{k.zor_is?` (${k.zor_is} zor)`:""} · {nf1(k.puan)} puan{k.ust_dk!=null?` · üstl. ${k.ust_dk} dk`:""}{k.foto_yuzde!=null?` · 📷 %${k.foto_yuzde}`:""}{k.pas?` · ↪ ${k.pas} pas`:""}</div>
              {ac&&<div style={{fontSize:11,color:C.dim,marginTop:6,paddingTop:6,borderTop:`1px solid ${C.border}`,lineHeight:1.55}}>
                {k.gece>0&&<div>🌙 Gece: {k.gece} nöbet · {nf1(k.puan_gece)} puan (puan/gün'e katılmaz)</div>}
                <div>⏱ İş süresi: standart sürenin {k.sure_orani!=null?nf1(k.sure_orani)+" katı":"—"}</div>
                <div>⏰ Süresi geçen: {k.gec||0} · ⚡ Şüpheli hızlı kapanış: {k.hizli||0}</div>
                <div>🔁 7 günde tekrar arıza: {k.tekrar_ariza||0} · 📷 Başka işte kullanılmış foto: {k.tekrar_foto||0}</div>
                <div>📌 1 günden uzun üzerinde bekleyen: {k.bekleyen||0}</div>
                {nis>0&&<div style={{color:C.red,marginTop:4}}>{k.isaretler.map((x,q)=><div key={q}>⚠ {x}</div>)}</div>}
              </div>}
            </div>);})}
          {L.length===0&&<div style={{fontSize:11,color:C.muted}}>Bu bölümde kayıt yok</div>}
        </div>);})}
      {pasif.length>0&&<div style={{fontSize:10,color:C.muted,marginTop:4}}>Pasif hesap: {pasif.map(k=>`${k.ad} (${k.is} iş)`).join(", ")} — iş kaydı tutulamıyor; hesabı açın ya da iş vermeyin.</div>}
      <div style={{fontSize:10,color:C.muted,marginTop:6,lineHeight:1.45}}>Puan = işin zorluğu: Basit 1 · Kolay 3 · Orta 6 · Zor 12 · Proje 24+ (ekip işinde ekibe bölünür). <b>Puan/gün</b> = gündüz puanı ÷ çalıştığı gündüz vardiyası; izin ve devamsızlık günleri sayılmaz. Çizgi = ekip ortası (medyan): %80 altı turuncu, %50 altı kırmızı. Kişiye dokun → ayrıntı.</div>
    </div>);
  };
  // ═══ v5.43: Zorluk seçimi (şef/yönetici) ═══
  const renderZorluk=()=>{
    if(!modZorluk)return null;const m=modZorluk,j=m.j;
    const tipler=jobTypes.filter(t=>t.zorluk===m.z);
    const kay=j.zorluk_kaynak==="sef"?"şef onaylı":j.zorluk_kaynak==="ai"?`yapay zekâ verdi${j.zorluk_neden?`: ${j.zorluk_neden}`:""}`:j.zorluk_kaynak==="varsayilan"?"metinden çıkarılamadı (varsayılan)":"sistem tahmini";
    const tipAd=(jobTypes.find(t=>t.kod===j.is_tipi)||{}).ad;
    return(<div data-geri="1" style={S.mod} onClick={()=>{if(!submitting)setModZorluk(null);}}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:16,fontWeight:800}}>⚙️ İş zorluğu</div>
      <div style={{fontSize:12,color:C.dim,marginTop:2}}>{j.is_no?`#${j.is_no} `:""}{j.title}</div>
      <div style={{fontSize:11,color:C.muted,marginTop:4,marginBottom:10}}>Şu an: {ZR[j.zorluk]?`${ZR[j.zorluk].ad} · ${jPuan(j)} puan`:"—"} · {kay}{tipAd?` · ${tipAd}`:""}</div>
      {[1,2,3,4,5].map(n=>{const r=ZR[n],on=m.z===n;
        return(<button key={n} onClick={()=>setModZorluk(x=>({...x,z:n,tip:(jobTypes.find(t=>t.kod===x.tip)||{}).zorluk===n?x.tip:null}))}
          style={{display:"flex",alignItems:"center",gap:10,width:"100%",textAlign:"left",padding:"9px 12px",marginBottom:6,borderRadius:12,border:`2px solid ${on?r.c:C.border}`,background:on?r.bg:C.card,cursor:"pointer",fontFamily:"inherit",WebkitAppearance:"none",color:C.text}}>
          <div style={{minWidth:40,textAlign:"center"}}><div style={{fontSize:18,fontWeight:800,color:r.c,lineHeight:1.1}}>{n===5&&on&&Number(m.puan)>=24?Number(m.puan):r.p}</div><div style={{fontSize:9,color:C.muted}}>puan</div></div>
          <div style={{flex:1,minWidth:0}}><div style={{fontSize:14,fontWeight:700}}>{r.ad} <span style={{fontSize:11,fontWeight:500,color:C.muted}}>· {r.sure}</span></div><div style={{fontSize:11,color:C.dim,marginTop:1}}>{r.ornek}</div></div>
          {on&&<div style={{fontSize:16,color:r.c,fontWeight:800}}>✓</div>}
        </button>);})}
      {tipler.length>0&&<><label style={{...S.lbl,marginTop:6}}>İş tipi <span style={{fontWeight:500,color:C.muted}}>(isteğe bağlı — süre kıyası için)</span></label>
        <select style={S.inp} value={m.tip||""} onChange={e=>{const v=e.target.value||null;setModZorluk(x=>({...x,tip:v}));}}>
          <option value="">— seçilmedi —</option>{tipler.map(t=><option key={t.kod} value={t.kod}>{t.ad}</option>)}</select></>}
      {m.z===5&&<><label style={{...S.lbl,marginTop:6}}>Proje puanı <span style={{fontWeight:500,color:C.muted}}>(24-200, boş = 24)</span></label>
        <input type="number" inputMode="decimal" min={24} max={200} style={S.inp} value={m.puan} placeholder="24" onChange={e=>{const v=e.target.value;setModZorluk(x=>({...x,puan:v}));}}/>
        <div style={{fontSize:10,color:C.muted,marginTop:-4,marginBottom:6}}>Ölçü: 1 iş günü ≈ 24 puan · 2 gün ≈ 48 · 1 hafta ≈ 120</div></>}
      <button style={S.btn(C.accent)} disabled={submitting} onClick={zorlukKaydet}>{submitting?"Kaydediliyor…":"Kaydet"}</button>
      <button style={S.btn(C.bg,C.text)} disabled={submitting} onClick={()=>setModZorluk(null)}>Vazgeç</button>
    </div></div>);
  };
  // ═══ v5.43: Zorluk onayı — sistemin puanladığı işler, tek dokunuşla onay/düzeltme ═══
  const renderZorOnay=()=>{
    if(!zorOnay)return null;const L=zorBek.slice(0,40);
    return(<div data-geri="1" style={S.mod} onClick={()=>setZorOnay(false)}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:16,fontWeight:800}}>⚙️ Zorluk onayı <span style={{fontSize:12,color:C.muted,fontWeight:600}}>({zorBek.length})</span></div>
      <div style={{fontSize:11,color:C.dim,marginTop:3,marginBottom:8}}>Sistem işi metinden puanladı. Doğruysa ✓ olana, değilse doğru seviyeye dokun — iş listeden düşer, verim puanı buna göre hesaplanır. Proje puanı için işin adına dokun.</div>
      {L.length===0&&<div style={S.emp}>Onay bekleyen iş yok 👍</div>}
      {L.map(j=>{const r=ZR[j.zorluk];const isl=!!zorIsl[j.id];const cp=getU(j.completed_by);
        return(<div key={j.id} style={{borderTop:`1px solid ${C.border}`,padding:"10px 0",opacity:isl?0.5:1}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"start"}}>
            <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>openZor(j)}>
              <div style={{fontSize:13,fontWeight:700}}>{j.is_no?<span style={{color:C.muted,marginRight:5}}>#{j.is_no}</span>:null}{j.title}</div>
              <div style={{fontSize:10,color:C.muted,marginTop:2}}>{j.status==="done"?`✅ ${cp?.full_name||"—"}`:"⏳ açık"}{j.location?` · 📍 ${j.location}`:""}</div>
            </div>
            {r&&<span style={{...S.tag(r.bg,r.c),flexShrink:0}}>{j.zorluk_kaynak==="varsayilan"?"tahmin yok":"oto"} · {r.ad}</span>}
          </div>
          <div style={{display:"flex",gap:5,marginTop:7}}>{[1,2,3,4,5].map(n=>{const q=ZR[n],on=j.zorluk===n;
            return(<button key={n} disabled={isl} aria-label={`${q.ad} ${q.p} puan`} onClick={()=>zorlukHizli(j,n)} style={{flex:1,minWidth:0,minHeight:44,borderRadius:10,border:`2px solid ${on?q.c:C.border}`,background:on?q.bg:C.card,color:on?q.c:C.dim,fontWeight:700,fontSize:12,cursor:"pointer",fontFamily:"inherit",WebkitAppearance:"none",padding:"4px 2px",lineHeight:1.15}}>
              {on?"✓ ":""}{q.ad}<br/><span style={{fontSize:10,fontWeight:600,opacity:.8}}>{q.p}p</span></button>);})}</div>
        </div>);})}
      {zorBek.length>40&&<div style={{fontSize:11,color:C.muted,marginTop:8}}>+{zorBek.length-40} iş daha — bunları onaylayınca görünür</div>}
      <button style={S.btn(C.bg,C.text)} onClick={()=>setZorOnay(false)}>Kapat</button>
    </div></div>);
  };
  // ═══ v5.43: Personelin kendi haftası (yalnız kendi satırı; işaretler şef ekranında) ═══
  // v5.44: puan yalnız şef / iş yöneticisi / yöneticide. Personel davranış karnesini görür (iş seçmeyi etkilemesin diye).
  const renderMyVerim=()=>{
    const V=benVerim?.v;if(!V)return null;
    const k=(Array.isArray(V.kisiler)?V.kisiler:[]).find(x=>x.id===profile?.id);if(!k)return null;
    if(!V.yon){
      const e=(V.ekip||{})[profile?.department||"mekanik"]||{};
      const ust=k.ust_dk,fo=k.foto_yuzde,pas=Number(k.pas)||0,tek=Number(k.tekrar_ariza)||0,bek=Number(k.bekleyen)||0;
      const az=(v,iyi,orta)=>v==null?[C.bg,C.text]:v<=iyi?[C.greenD,C.green]:v<=orta?[C.orangeD,C.orange]:[C.redD,C.red];
      const cok=(v,iyi,orta)=>v==null?[C.bg,C.text]:v>=iyi?[C.greenD,C.green]:v>=orta?[C.orangeD,C.orange]:[C.redD,C.red];
      const t1=az(ust,15,30),t2=cok(fo,90,50),t3=az(pas,0,2);
      return(<div style={{...S.crd,cursor:"default",marginBottom:12}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}><div style={{fontSize:10,color:C.muted,fontWeight:700,letterSpacing:0.3}}>📋 BU HAFTAKİ KARNEM</div><div style={{fontSize:10,color:C.muted}}>{gunAy(V.bas)} – {gunAy(V.bit)}</div></div>
        <div style={S.stB}>
          <div style={S.st(C.accentD)}><div style={{fontSize:16,fontWeight:800,color:C.accent}}>{k.is||0}</div><div style={{fontSize:9,color:C.dim}}>Kapattığın iş</div></div>
          <div style={S.st(t1[0])}><div style={{fontSize:16,fontWeight:800,color:t1[1]}}>{ust!=null?`${ust} dk`:"—"}</div><div style={{fontSize:9,color:C.dim}}>Üstlenme</div></div>
          <div style={S.st(t2[0])}><div style={{fontSize:16,fontWeight:800,color:t2[1]}}>{fo!=null?`%${fo}`:"—"}</div><div style={{fontSize:9,color:C.dim}}>Fotoğraflı</div></div>
          <div style={S.st(t3[0])}><div style={{fontSize:16,fontWeight:800,color:t3[1]}}>{pas}</div><div style={{fontSize:9,color:C.dim}}>Devredilen</div></div>
        </div>
        <div style={{fontSize:11,color:C.dim,marginTop:8}}>Hedef: üstlenme ≤15 dk · fotoğraflı ≥%90 · devredilen 0{e.ust_dk!=null?` · ekip ortası ${e.ust_dk} dk`:""}</div>
        <div style={{fontSize:11,color:tek||bek?C.orange:C.dim,marginTop:4}}>{tek?`🔁 ${tek} işin 7 gün içinde yeniden arızalandı. `:"🔁 Tekrar arıza yok. "}{bek?`⏳ ${bek} iş 1 günden uzun üzerinde bekliyor.`:""}</div>
        {benVerim?.ek&&<div style={{fontSize:11,color:C.dim,marginTop:4}}>👍 {benVerim.ek.tesekkur||0} teşekkür{benVerim.ek.geri?<span style={{color:C.red}}> · 🔁 {benVerim.ek.geri} iş talep sahibince geri açıldı</span>:null}{benVerim.ek.bekleyen?` · ⏸️ ${benVerim.ek.bekleyen} işin beklemede`:""}{benVerim.ek.malzemeli?` · 🔩 ${benVerim.ek.malzemeli} işte malzeme işaretledin`:""}</div>}
        <div style={{fontSize:10,color:C.muted,marginTop:4}}>İşler sırayla ve adil dağıtılır. Hızlı üstlen, bitince fotoğrafını at — karnen bununla yükselir.</div>
      </div>);
    }
    const e=(V.ekip||{})[profile?.department||"mekanik"]||{};const o=k.oran;
    const renk=o==null?C.text:o>=80?C.green:o>=50?C.orange:C.red;
    return(<div style={{...S.crd,cursor:"default",marginBottom:12}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}><div style={{fontSize:10,color:C.muted,fontWeight:700,letterSpacing:0.3}}>📈 BU HAFTAM</div><div style={{fontSize:10,color:C.muted}}>{gunAy(V.bas)} – {gunAy(V.bit)}</div></div>
      <div style={S.stB}>
        <div style={S.st(C.accentD)}><div style={{fontSize:16,fontWeight:800,color:C.accent}}>{nf1(k.puan)}</div><div style={{fontSize:9,color:C.dim}}>Puan</div></div>
        <div style={S.st(C.bg)}><div style={{fontSize:16,fontWeight:800}}>{k.is}</div><div style={{fontSize:9,color:C.dim}}>İş{k.zor_is?` · ${k.zor_is} zor`:""}</div></div>
        <div style={S.st(C.bg)}><div style={{fontSize:16,fontWeight:800}}>{nf1(k.puan_gun)}</div><div style={{fontSize:9,color:C.dim}}>Puan/gün</div></div>
        <div style={S.st(o==null?C.bg:o>=80?C.greenD:o>=50?C.orangeD:C.redD)}><div style={{fontSize:16,fontWeight:800,color:renk}}>{o!=null?`%${o}`:"—"}</div><div style={{fontSize:9,color:C.dim}}>Ekibe göre</div></div>
      </div>
      <div style={{fontSize:11,color:C.dim,marginTop:8}}>{e.yeterli&&e.puan_gun!=null?`Ekip ortası ${nf1(e.puan_gun)} puan/gün. `:"Ekip karşılaştırması veri biriktikçe açılır. "}{k.ust_dk!=null?`Ort. üstlenme ${k.ust_dk} dk. `:""}{k.foto_yuzde!=null?`Fotoğraflı kapanış %${k.foto_yuzde}.`:""}</div>
      {benVerim?.ek&&<div style={{fontSize:11,color:C.dim,marginTop:4}}>👍 {benVerim.ek.tesekkur||0} teşekkür{benVerim.ek.geri?<span style={{color:C.red}}> · 🔁 {benVerim.ek.geri} geri açılan iş</span>:null}{benVerim.ek.bekleyen?` · ⏸️ ${benVerim.ek.bekleyen} beklemede`:""}</div>}
      <div style={{fontSize:10,color:C.muted,marginTop:4}}>Zor iş daha çok puan: koltuk vidası 1 · musluk contası 3 · drenaj hattı 6 · VRF drenaj pompası 12 · yeni tesisat 24+</div>
    </div>);
  };
  const renderMyJobs=()=>{
    // Şef/yönetici ekip acillerini kendi kartında görür; burada sadece sahadaki personele
    const ekip=canJobAct?[]:jobAcilBekleyen.filter(j=>!j.assigned_to&&!jobMine.some(m=>m.id===j.id));
    if(jobMine.length===0&&ekip.length===0)return null;
    const liste=[...jobMine,...ekip].sort(jobSort).slice(0,5);
    const acilBos=liste.some(j=>j.priority==="acil"&&!j.claimed_by);
    return(<div style={{...S.crd,marginBottom:12,borderColor:acilBos?C.red+"99":C.orange+"55",background:acilBos?C.redD:C.card,cursor:"default"}}>
      <div style={{fontSize:13,fontWeight:800,marginBottom:4}}>📋 İş emirlerim ({jobMine.length}){ekip.length>0?` · 🔴 ${ekip.length} ekip acili`:""}</div>
      {liste.map(j=>{const pr=PRI[j.priority||"normal"]||PRI.normal;const over=j.due_at&&new Date(j.due_at).getTime()<Date.now();
        return(<div key={j.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,padding:"7px 0",borderTop:`1px solid ${C.border}`}}>
          <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>{if(j.is_tipi==="stok_sayim"){setPage("depo");setDepoTab("sayim");return;}setPage("faults");setFaultTab("jobs");setPjTab((j.shift||"day")==="night"?"night":"day");}}>
            <div style={{fontSize:13,fontWeight:600}}>{pr[0]} {j.is_no?`#${j.is_no} `:""}{j.title}</div>
            <div style={{fontSize:10,color:over?C.red:C.muted}}>{j.bekle_bas?<span style={{color:C.orange,fontWeight:700}}>⏸️ {BEKLE_AD[j.bekle_neden]||"Bekliyor"} · </span>:null}{j.location?`📍 ${j.location} · `:""}{kalanTxt(j.due_at)}{!j.assigned_to?" · ekip işi":""}{canJobAct&&ZR[j.zorluk]?` · ⚙️ ${ZR[j.zorluk].ad} ${jPuan(j)}p`:""}</div>
          </div>
          {!j.claimed_by
            ?<button style={S.btnS(j.priority==="acil"?C.red:C.accent,"#fff")} disabled={submitting} onClick={()=>claimJob(j)}>👷 Üstlen</button>
            :j.claimed_by===profile?.id?<div style={S.tag(C.greenD,C.green)}>👷 sende</div>
            :<div style={S.tag(C.bg,C.muted)}>👷 {getU(j.claimed_by)?.full_name||"üstlenildi"}</div>}
        </div>);})}
    </div>);
  };

  // ═══ Kayit disi devamsizlik: calisanin kendi karti ═══
  const renderMyAbs=()=>{
    if(myOpenFlags.length===0&&myClosedFlags.length===0)return null;
    return(<>
      {myOpenFlags.map(f=>{
        const kalan=Math.max(0,new Date(f.due_at).getTime()-Math.max(nowTs,Date.now()));
        const sa=Math.floor(kalan/3600000),dk=Math.floor((kalan%3600000)/60000);
        const uyari=!devMeta.dus||f.flag_date<devMeta.dus;
        return(<div key={f.id} style={{...S.crd,marginBottom:12,borderColor:C.red+"88",background:C.redD,cursor:"default"}}>
          <div style={{fontSize:14,fontWeight:800,color:C.red}}>⚠ Kayıt dışı devamsızlık — {fDS(f.flag_date)}</div>
          <div style={{fontSize:12,color:C.text,marginTop:4}}>Yoklamada <b>yok</b> yazıldın ama bu gün için izin kaydın yok.</div>
          <div style={{fontSize:14,fontWeight:800,color:kalan<6*3600000?C.red:C.orange,marginTop:8}}>⏳ {sa} saat {dk} dk kaldı</div>
          <div style={{fontSize:11,color:C.dim,marginTop:2}}>{uyari
            ?"Uyarı dönemi: bu sefer bakiyeden düşülmeyecek, ama izin talebini yine de gir."
            :"Süre dolarsa 8 saat mesai izni bakiyenden otomatik düşülür. Kendin girersen hangi bakiyeden (mesai / yıllık) düşüleceğini sen seçersin."}</div>
          <button style={S.btn(C.red)} onClick={()=>openLeaveFor(f.flag_date)}>📝 İzin talebi gir</button>
          <div style={{fontSize:10,color:C.dim,marginTop:6}}>Vardiya değişimi ya da görevlendirme varsa şefine söyle — kaydı o kapatır.</div>
        </div>);})}
      {myClosedFlags.length>0&&<div style={{...S.crd,marginBottom:12,cursor:"default"}}>
        <div style={{fontSize:10,color:C.muted,fontWeight:700,marginBottom:4}}>SON 14 GÜN — KAYIT DIŞI DEVAMSIZLIK</div>
        {myClosedFlags.map(f=><div key={f.id} style={{fontSize:12,color:f.status==="deducted"?C.red:C.orange,padding:"2px 0"}}>
          {fDS(f.flag_date)} — {f.status==="deducted"?"8 saat mesai izninden düşüldü":"uyarı dönemi, düşülmedi"}</div>)}
      </div>}
    </>);
  };

  // ═══ Kayit disi devamsizlik: sef / yonetici listesi ═══
  const renderMgrAbs=()=>{
    if(!(isAdmin||isChef)||mgrFlags.length===0)return null;
    return(<div style={{...S.crd,marginBottom:12,borderColor:C.orange+"66",cursor:"default"}}>
      <div style={{fontSize:13,fontWeight:800,color:C.orange}}>⏳ Kayıt dışı devamsızlık ({mgrOpenCount} açık)</div>
      <div style={{fontSize:10,color:C.dim,marginTop:2,marginBottom:6}}>
        {!devAktif?"Sistem kapalı — düşüm işlemez.":(!devMeta.dus||bugun<devMeta.dus)?`Uyarı dönemi${devMeta.dus?" ("+fDS(devMeta.dus)+"'e kadar)":""}: süre dolunca kişi uyarılır, bakiye düşülmez.`:"48 saat içinde izin girilmezse 8 saat mesai izninden düşülür."} Yanlış tespitse açıklamayla kapat.
      </div>
      {mgrFlags.map(f=>{
        const u=getU(f.personnel_id);
        const kalan=Math.max(0,new Date(f.due_at).getTime()-Math.max(nowTs,Date.now()));
        const acik=f.status==="open";
        return(<div key={f.id} style={{padding:"8px 0",borderTop:`1px solid ${C.border}`}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:13,fontWeight:600}}>{u?u.full_name:"—"}</div>
              <div style={{fontSize:10,color:acik?C.muted:C.red}}>
                {fDS(f.flag_date)} · {acik?`${Math.floor(kalan/3600000)} saat kaldı`:"8 saat düşüldü"}{f.note?` · ${f.note}`:""}
              </div>
            </div>
            {absCloseFor!==f.id&&(acik||isAdmin)&&<button style={S.btnS(C.bg,C.muted)} disabled={submitting}
              onClick={()=>{setAbsCloseFor(f.id);setAbsCloseNote("");}}>{acik?"Kapat":"Geri al"}</button>}
          </div>
          {absCloseFor===f.id&&<div style={{marginTop:6}}>
            <input style={S.inp} placeholder={acik?"Neden? (vardiya değişimi, görevlendirme…)":"Neden geri alınıyor?"} value={absCloseNote} onChange={e=>setAbsCloseNote(e.target.value)}/>
            <div style={{display:"flex",gap:6,marginTop:6}}>
              <button style={{...S.btnS(C.greenD,C.green),flex:1}} disabled={submitting} onClick={()=>closeAbsFlag(f)}>{acik?"Kaydı kapat":"Düşümü geri al"}</button>
              <button style={{...S.btnS(C.bg,C.muted),flex:1}} onClick={()=>setAbsCloseFor(null)}>Vazgeç</button>
            </div>
          </div>}
        </div>);})}
    </div>);
  };

  const renderDashboard=()=>{
    if(isPerso){
      const myOTs=overtimes.filter(o=>o.personnel_id===profile.id).sort((a,b)=>(b.work_date||"").localeCompare(a.work_date||""));
      const tOT=myTotOTH(profile.id),tLHV=myTotLH(profile.id),uH=myTotUsedLV(profile.id),rH=myRemHours(profile.id),debt=myDebtDays(profile.id);
      return(<div>
        <div style={{...S.crd,cursor:"default"}}>
          <div style={S.row}><div style={S.av(C.accentD,50)}>{ini(profile.full_name)}</div><div><div style={{fontSize:16,fontWeight:700}}>{profile.full_name}</div><div style={{fontSize:12,color:C.dim}}>{profile.role}</div></div></div>
          <div style={S.stB}>
            <div style={S.st(C.accentD)}><div style={{fontSize:16,fontWeight:800,color:C.accent}}>{fNum(tOT)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Çalışılan</div></div>
            <div style={S.st(C.purpleD)}><div style={{fontSize:16,fontWeight:800,color:C.purple}}>{fNum(tLHV)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Hak (x1.5)</div></div>
            <div style={S.st(C.greenD)}><div style={{fontSize:16,fontWeight:800,color:C.green}}>{uH}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Kullanılan</div></div>
            <div style={S.st(rH<0?C.redD:C.bg)}><div style={{fontSize:16,fontWeight:800,color:rH<0?C.red:C.text}}>{fNum(rH)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>{rH<0?"BORÇ":"Kalan"}</div></div>
          </div>
          {debt>0&&<div style={{marginTop:8,background:C.redD,borderRadius:8,padding:"6px 10px",textAlign:"center"}}><span style={{fontSize:12,color:C.red,fontWeight:700}}>⚠ {debt} gün mesai borcu</span></div>}
          {myPaidLH(profile.id)>0&&<div style={{marginTop:8,fontSize:12,color:C.dim,textAlign:"center"}}>💵 Ücreti ödenen mesai: {fNum(myPaidOTH(profile.id))} sa → izin hakkından {fNum(myPaidLH(profile.id))} sa düşüldü</div>}
          {(()=>{if(adjs===null&&adjErr)return<div style={{marginTop:8,fontSize:12,color:C.red,textAlign:"center"}}>Mesai düzeltmelerin yüklenemedi; kalan izin eksik olabilir. Sayfayı yenile.</div>;const l=(adjs||[]).filter(a=>a.personnel_id===profile.id&&!a.geri_at).slice(0,3);return l.length>0&&<div style={{marginTop:8}}><div style={{fontSize:12,fontWeight:700,color:C.dim}}>⚖️ Mesai düzeltmelerin</div>{l.map(a=>adjSatir(a,false))}</div>;})()}
        </div>
        {renderMyJobs()}
        {renderMemnun()}
        {renderMyVerim()}
        {renderMyAbs()}
        <button style={S.btn(C.accent)} onClick={()=>{setOtForm({date:todayStr(),startTime:"17:00",endTime:"",otType:"evening",desc:""});setOtErrors([]);setModNewOT(true);}}>+ Fazla Mesai Bildir</button>
        {(()=>{
          if(!shHas)return null;
          const L=shToday?SH_LBL[shToday.shift_type]:null;
          const T=shTomorrow?SH_LBL[shTomorrow.shift_type]:null;
          const calisiyor=shToday&&SH_WORK.includes(shToday.shift_type);
          return(<div style={{...S.crd,marginBottom:12,cursor:"pointer",
            borderColor:L?L[3]+"55":C.border,background:calisiyor?L[3]+"14":C.card}}
            onClick={()=>{setPage("calendar");setCalTab("shift");setShScope("me");}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:10,color:C.muted,fontWeight:700,letterSpacing:0.3}}>BUGÜNKÜ VARDİYAM</div>
                <div style={{fontSize:16,fontWeight:800,color:L?L[3]:C.dim,marginTop:2}}>
                    {L?L[0]:"Çizelgede kayıt yok"}</div>
                  {L&&L[1]&&<div style={{fontSize:11,color:C.dim,marginTop:1}}>{L[1]}</div>}
                  {shToday?.source==="substitute"&&<div style={{fontSize:10,color:C.orange,marginTop:2}}>
                  🔄 {shToday.original_personnel_id?`${getU(shToday.original_personnel_id)?.full_name||"?"} yerine`:"sonradan yazıldı"}</div>}
              </div>
              <div style={{textAlign:"right",minWidth:78}}>
                <div style={{fontSize:9,color:C.muted,fontWeight:700}}>YARIN</div>
                <div style={{fontSize:12,fontWeight:700,color:T?T[3]:C.dim,marginTop:2}}>{T?T[2]+" "+T[0]:"—"}</div>
              </div>
            </div>
              {shTonight.length>0&&<div style={{marginTop:9,paddingTop:8,borderTop:`1px solid ${C.border}`,fontSize:11,color:C.dim}}>
              🌙 Bu gece nöbetçi: <b style={{color:C.purple}}>{shTonight.map(s=>getU(s.personnel_id)?.full_name||"—").join(" + ")}</b>
            </div>}
          </div>);})()}
        <div style={{height:12}}/>
        <div style={S.sec}><span>⏱</span> Son Mesailer</div>
        {myOTs.length===0&&<div style={S.emp}>Henüz mesai kaydi yok</div>}
        {myOTs.slice(0,10).map(o=>(<div key={o.id} style={S.crd} onClick={()=>setSelOT(o)}><div style={{display:"flex",justifyContent:"space-between"}}><div><div style={{fontSize:13,fontWeight:600}}>{fD(o.work_date)}</div><div style={{fontSize:11,color:C.dim}}>{o.start_time?.slice(0,5)}→{o.end_time?.slice(0,5)}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:16,fontWeight:800,color:C.accent}}>{o.hours} sa<span style={{color:C.purple,fontSize:12}}> → {o.leave_hours} sa</span></div>{Number(o.paid_hours)>0&&<div style={{...S.tag(C.greenD,C.green),marginBottom:4}}>💵 {o.paid_hours} sa ödendi</div>}<div style={S.tag(sColor(o.status)+"22",sColor(o.status))}>{sIcon(o.status)}</div></div></div>{o.description&&<div style={{fontSize:11,color:C.muted,marginTop:4}}>{o.description.slice(0,60)}{o.description.length>60?"...":""}</div>}</div>))}
      </div>);
    }
    const myDept=profile?.department||"mekanik";
    const allActive=bProfiles.filter(u=>u.active&&u.id!==profile?.id);
    const visibleActive=canSeeBothDepts?allActive:allActive.filter(u=>(u.department||"mekanik")===myDept);
    const effDept=canSeeBothDepts?sumDept:myDept;
    const list=visibleActive.filter(u=>(u.department||"mekanik")===effDept);
    const debtors=visibleActive.filter(u=>debtDays(u.id)>0);
    const vPC=isViewer?allPendCount:totPend;
    const myOTs=overtimes.filter(o=>o.personnel_id===profile.id).sort((a,b)=>(b.work_date||"").localeCompare(a.work_date||""));
    const myTOT=myTotOTH(profile.id),myLH=myTotLH(profile.id),myUH=myTotUsedLV(profile.id),myRH=myRemHours(profile.id),myDB=myDebtDays(profile.id);
    return(<div>
      {/* v5.51: boş nöbet en üstte, aşağı kaydırmadan görünsün */}
      {nbYakin.length>0&&<button onClick={()=>nobeteGit(nbYakin[0].gun,{...nbYakin[0],satir:null})} style={{...S.crd,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,width:"100%",textAlign:"left",fontFamily:"inherit",color:C.text,marginBottom:12,border:`2px solid ${C.red}`,WebkitAppearance:"none"}}>
        <span><span style={{display:"block",fontSize:15,fontWeight:700,color:C.red}}>🌙 {nbYakin[0].gun===bugun?"Bugün":nbYakin[0].gun===shAddDays(bugun,1)?"Yarın":fDS(nbYakin[0].gun)} · {boslukYazi(nbYakin[0])}</span><span style={{display:"block",fontSize:13,color:C.dim,marginTop:3}}>{nbYakin.length>1?`3 gün içinde ${nbYakin.length} boş nöbet var. `:""}Dokun, kişi ata</span></span>
        <span aria-hidden="true" style={{color:C.red}}><Ico n="chev" s={20}/></span></button>}
      {/* Kendi özet kartım */}
      <div style={{...S.crd,cursor:"default",marginBottom:12}}>
        <div style={S.row}><div style={S.av(C.accentD,40)}>{ini(profile.full_name)}</div><div><div style={{fontSize:15,fontWeight:700}}>{profile.full_name}</div><div style={{fontSize:11,color:C.dim}}>{profile.role}</div></div></div>
        <div style={S.stB}>
          <div style={S.st(C.accentD)}><div style={{fontSize:14,fontWeight:800,color:C.accent}}>{fNum(myTOT)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Mesai</div></div>
          <div style={S.st(C.purpleD)}><div style={{fontSize:14,fontWeight:800,color:C.purple}}>{fNum(myLH)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Hak</div></div>
          <div style={S.st(C.greenD)}><div style={{fontSize:14,fontWeight:800,color:C.green}}>{myUH}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>Kullanılan</div></div>
          <div style={S.st(myRH<0?C.redD:C.bg)}><div style={{fontSize:14,fontWeight:800,color:myRH<0?C.red:C.text}}>{fNum(myRH)}<span style={UN}>sa</span></div><div style={{fontSize:9,color:C.dim}}>{myRH<0?"BORÇ":"Kalan"}</div></div>
        </div>
        {(()=>{if(adjs===null&&adjErr)return<div style={{marginTop:8,fontSize:12,color:C.red,textAlign:"center"}}>Mesai düzeltmelerin yüklenemedi; kalan izin eksik olabilir. Sayfayı yenile.</div>;const l=(adjs||[]).filter(a=>a.personnel_id===profile.id&&!a.geri_at).slice(0,3);return l.length>0&&<div style={{marginTop:8}}><div style={{fontSize:12,fontWeight:700,color:C.dim}}>⚖️ Mesai düzeltmelerin</div>{l.map(a=>adjSatir(a,false))}</div>;})()}
        <button style={{...S.btn(C.accent),marginTop:8}} onClick={()=>{setOtForm({date:todayStr(),startTime:"17:00",endTime:"",otType:"evening",desc:""});setOtErrors([]);setModNewOT(true);}}>+ Fazla Mesai Bildir</button>
        <div style={{marginTop:8,background:"rgba(14,116,144,0.08)",borderRadius:8,padding:"8px 12px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div style={{fontSize:12,fontWeight:600,color:C.teal}}>🌴 Yıllık İzin</div>
          <div style={{fontSize:13,fontWeight:800,color:myAnnualRemaining()>0?C.teal:C.red}}>{myAnnualRemaining()}/{myAnnualDays()} gün kalan</div>
        </div>
        {(()=>{const yOT=yearlyOTH(profile.id),pct=yearlyOTPct(profile.id);return yOT>0?<div style={{marginTop:8,background:pct>=90?"rgba(192,38,45,0.08)":pct>=70?"rgba(181,71,8,0.08)":"rgba(11,110,153,0.06)",borderRadius:8,padding:"8px 12px"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div style={{fontSize:11,fontWeight:600,color:pct>=90?C.red:pct>=70?C.orange:C.dim}}>⚖️ Yıllık Mesai ({new Date().getFullYear()})</div>
            <div style={{fontSize:12,fontWeight:800,color:pct>=90?C.red:pct>=70?C.orange:C.text}}>{yOT}/{YEARLY_OT_LIMIT}<span style={UN}>sa</span></div>
          </div>
          <div style={{height:4,borderRadius:2,background:C.bg,overflow:"hidden",marginTop:4}}><div style={{height:"100%",borderRadius:2,width:Math.min(100,pct)+"%",background:pct>=90?C.red:pct>=70?C.orange:C.accent}}/></div>
          {pct>=90&&<div style={{fontSize:10,color:C.red,fontWeight:700,marginTop:4}}>⚠ Yasal mesai sınırına yaklaşıldı!</div>}
        </div>:null;})()}
      </div>
      <div style={{...S.crd,background:vPC>0?C.orangeD:C.card,cursor:vPC>0?"pointer":"default",textAlign:"center"}} onClick={()=>vPC>0&&setPage("approvals")}>
        <div style={{fontSize:28,fontWeight:800,color:vPC>0?C.orange:C.green}}>{vPC>0?vPC:"✓"}</div>
        <div style={{fontSize:12,color:C.dim}}>{vPC>0?"Onay Bekleyen Talep":"Bekleyen talep yok"}</div>
        {isViewer&&vPC>0&&<div style={{fontSize:10,color:C.muted,marginTop:4}}>Sadece görüntüleme</div>}
      </div>
      {renderMyJobs()}
        {renderMemnun()}
      {renderMyVerim()}
      {renderMyAbs()}
      {(()=>{
        if(!shHas)return null;
        const L=shToday?SH_LBL[shToday.shift_type]:null;
        const T=shTomorrow?SH_LBL[shTomorrow.shift_type]:null;
        const calisiyor=shToday&&SH_WORK.includes(shToday.shift_type);
        return(<div style={{...S.crd,marginBottom:12,cursor:"pointer",
          borderColor:L?L[3]+"55":C.border,background:calisiyor?L[3]+"14":C.card}}
          onClick={()=>{setPage("calendar");setCalTab("shift");setShScope("me");}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:10,color:C.muted,fontWeight:700,letterSpacing:0.3}}>BUGÜNKÜ VARDİYAM</div>
              <div style={{fontSize:16,fontWeight:800,color:L?L[3]:C.dim,marginTop:2}}>
                {L?L[0]:"Çizelgede kayıt yok"}</div>
              {L&&L[1]&&<div style={{fontSize:11,color:C.dim,marginTop:1}}>{L[1]}</div>}
              {shToday?.source==="substitute"&&<div style={{fontSize:10,color:C.orange,marginTop:2}}>
                🔄 {shToday.original_personnel_id?`${getU(shToday.original_personnel_id)?.full_name||"?"} yerine`:"sonradan yazıldı"}</div>}
            </div>
            <div style={{textAlign:"right",minWidth:78}}>
              <div style={{fontSize:9,color:C.muted,fontWeight:700}}>YARIN</div>
              <div style={{fontSize:12,fontWeight:700,color:T?T[3]:C.dim,marginTop:2}}>{T?T[2]+" "+T[0]:"—"}</div>
            </div>
          </div>
          {shTonight.length>0&&<div style={{marginTop:9,paddingTop:8,borderTop:`1px solid ${C.border}`,fontSize:11,color:C.dim}}>
            🌙 Bu gece nöbetçi: <b style={{color:C.purple}}>{shTonight.map(s=>getU(s.personnel_id)?.full_name||"—").join(" + ")}</b>
          </div>}
        </div>);})()}
      {debtors.length>0&&<div style={{marginBottom:16}}><div style={{...S.sec,color:C.red}}><span>⚠</span> Borçlu Personel</div>{debtors.map(u=>(<div key={u.id} style={{...S.crd,borderColor:`${C.red}44`}} onClick={()=>{setSelPerson(u.id);setPage("person");}}><div style={S.row}><div style={S.av(C.redD)}>{ini(u.full_name)}</div><div style={{flex:1}}><div style={{fontSize:14,fontWeight:600}}>{u.full_name}</div><div style={{fontSize:11,color:C.dim}}>{u.role}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:18,fontWeight:800,color:C.red}}>{debtDays(u.id)}</div><div style={{fontSize:10,color:C.red}}>gün borç</div></div></div></div>))}</div>}
      {criticalCount>0&&<div style={{...S.crd,background:"rgba(192,38,45,0.06)",borderColor:C.red+"44",cursor:"pointer"}} onClick={()=>{setPage("depo");setDepoTab("purchase");}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div><div style={{fontSize:14,fontWeight:700,color:C.red}}>🛒 {criticalCount} malzeme eksik</div><div style={{fontSize:10,color:C.muted,marginTop:2}}>{lowStockMats.filter(m=>m.current_stock===0).length>0?lowStockMats.filter(m=>m.current_stock===0).length+" tükenmiş, ":""}Satın alma listesini kontrol et</div></div>
          <div style={{fontSize:24}}>📦</div>
        </div>
      </div>}
      {evOpen.length>0&&<div onClick={()=>{setPage("faults");setFaultTab("asansor");}} style={{...S.crd,border:`2px solid ${C.red}`,marginBottom:12,cursor:"pointer"}}><div style={{fontSize:13,fontWeight:700,color:C.red}}>🛗 {evOpen.length} asansör arızalı ({elevators.length-evOpen.length}/{elevators.length} çalışıyor)</div><div style={{fontSize:11,color:C.dim,marginTop:4}}>{evOpen.map(f=>elevators.find(e=>e.id===f.elevator_id)?.code).filter(Boolean).join(", ")} — dokun → durum ve planları gör</div></div>}
      {(isChef||isAdmin||isJobMgr)&&(pjOpen.length>0||jobKpi.acil.n+jobKpi.normal.n>0)&&(()=>{
        const acil=pjOpen.filter(j=>j.priority==="acil"),acilBos=acil.filter(j=>!j.claimed_by);
        const geck=pjOverdue.length;
        return(<div onClick={()=>{setPage("faults");setFaultTab("jobs");setPjTab(pjDay.length>0||pjNight.length===0?"day":"night");}}
          style={{...S.crd,border:`2px solid ${geck>0||acilBos.length>0?C.red:C.orange}`,marginBottom:12,cursor:"pointer"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div>
              <div style={{fontSize:13,fontWeight:700,color:geck>0?C.red:C.orange}}>{geck>0?`⏰ ${geck} iş emrinin süresi geçti`:`📋 ${pjOpen.length} açık iş emri`}</div>
              <div style={{fontSize:11,color:C.dim,marginTop:4}}>🔴 {acil.length} acil{acilBos.length>0?` (${acilBos.length} üstlenilmedi)`:""} · 🟡 {pjOpen.length-acil.length} normal · 🌙 {pjNight.length} gece</div>
              {(jobKpi.acil.n+jobKpi.normal.n)>0&&<div style={{fontSize:10,color:C.muted,marginTop:4}}>
                Son 7 gün zamanında kapanan: 🔴 {jobKpi.acil.zam}/{jobKpi.acil.n} · 🟡 {jobKpi.normal.zam}/{jobKpi.normal.n}</div>}
            </div>
            <div style={{fontSize:24}}>📋</div>
          </div>
        </div>);})()}
      {canJobAct&&<YukKarti T={aylikT} tik={yukTik} onAc={()=>setPage("yuk")}/>}
      {canJobAct&&<KontrolKarti T={aylikT} onAc={()=>setPage("kontrol")}/>}
      {canJobAct&&<button onClick={()=>setPage("aylik")} style={{...S.crd,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,width:"100%",textAlign:"left",fontFamily:"inherit",color:C.text,marginBottom:12,WebkitAppearance:"none"}}>
        <span><span style={{display:"block",fontSize:15,fontWeight:700}}>Aylık işler ve sunum</span><span style={{display:"block",fontSize:13,color:C.dim,marginTop:3}}>Eksik fotoğraf ve yazıları tamamla, yapılmış iş ekle, sunumu indir</span></span>
        <span aria-hidden="true" style={{color:C.accent}}><Ico n="chev" s={20}/></span></button>}
      {fmWaitingFaults.length>0&&<div onClick={()=>{setPage("faults");setFaultTab("active");}} style={{...S.crd,border:`2px solid ${C.orange}`,marginBottom:12,cursor:"pointer"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div>
            <div style={{fontSize:13,fontWeight:700,color:C.orange}}>🧰 {fmWaitingFaults.length} arıza malzeme bekliyor</div>
            <div style={{fontSize:11,color:C.dim,marginTop:4}}>{fmRequested.length>0?`${fmRequested.length} kalem talep listesinde — `:""}Dokun → arızaları gör</div>
          </div>
          <div style={{fontSize:24}}>🧰</div>
        </div>
      </div>}
      {(isChef||isAdmin)&&(mtOverdue.length>0||mtOpenThisMonth.length>0)&&<div onClick={()=>{setPage("faults");setFaultTab("bakim");setMtView(mtOverdue.length>0?"overdue":"month");}} style={{...S.crd,border:`2px solid ${mtOverdue.length>0?C.red:C.teal}`,marginBottom:12,cursor:"pointer"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div>
            <div style={{fontSize:13,fontWeight:700,color:mtOverdue.length>0?C.red:C.teal}}>🛠 {mtOverdue.length>0?`${mtOverdue.length} bakım gecikmiş`:`${mtOpenThisMonth.length} bakımın vadesi bu ay`}</div>
            <div style={{fontSize:11,color:C.dim,marginTop:4}}>{mtOverdue.length>0&&mtOpenThisMonth.length>0?`Ayrıca ${mtOpenThisMonth.length} bakım bu ay — `:""}Dokun → Bakım sekmesi</div>
          </div>
          <div style={{fontSize:24}}>🛠</div>
        </div>
      </div>}
      {(isChef||isAdmin)&&Number(bugun.slice(8,10))>=20&&ayDurum(sonrakiAy)?.status==="taslak"&&<div onClick={()=>{setPage("calendar");setCalTab("shift");setShScope("team");setShDay(sonrakiAy);}} style={{...S.crd,border:`2px solid ${C.orange}`,marginBottom:12,cursor:"pointer"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div>
            <div style={{fontSize:13,fontWeight:700,color:C.orange}}>📝 {MONTHS[Number(sonrakiAy.slice(5,7))-1]} çizelgesi taslak</div>
            <div style={{fontSize:11,color:C.dim,marginTop:4}}>Gece nöbetleri ve izinleri kontrol edip onayla. Dokun → Vardiya</div>
          </div>
          <div style={{fontSize:24}}>📝</div>
        </div>
      </div>}
      {canSeeBothDepts&&<div style={{display:"flex",gap:8,marginBottom:10}}>{[["mekanik","⚙️ Mekanik"],["elektrik","⚡ Elektrik"]].map(([k,lbl])=>(<button key={k} onClick={()=>setSumDept(k)} style={{flex:1,padding:"11px",borderRadius:10,border:"1px solid "+(sumDept===k?C.accent:C.border),background:sumDept===k?C.accent:"transparent",color:sumDept===k?"#fff":C.text,fontWeight:700,fontSize:13,cursor:"pointer"}}>{lbl}</button>))}</div>}
      {(isChef||isAdmin||isViewer)&&(()=>{
        const td=bugun,dun=shAddDays(bugun,-1);
        // Teyit eden kişi (yoklama sorumlusu) ve yönetici tüm binayı tek listede görür; izleyici/diğer şef departman sekmesine göre
        const isYokSor=!!devMeta.sor&&String(devMeta.sor).split(",").some(x=>x.trim()===profile?.id); // v5.47: birden çok sorumlu (Kadir, Eylem)
        const yokDept=(isYokSor||isAdmin)?null:effDept;
        const deptOK=u=>!yokDept||(u.department||"mekanik")===yokDept;
        const gunSh=shByDate[td]||[],dunSh=shByDate[dun]||[];
        const planOf=id=>gunSh.find(s=>s.personnel_id===id)?.shift_type;
        const schedIds=new Set(gunSh.map(s=>s.personnel_id));
        const onLeave=new Set(leavesState.filter(l=>l.status==="approved"&&Array.isArray(l.dates)&&l.dates.includes(td)&&l.leave_type!=="hourly").map(l=>l.personnel_id));
        const recRaw=id=>attendance.find(a=>a.personnel_id===id&&(!a.att_date||a.att_date===td));
        // Çizelgeyle artık çelişen (gün içinde vardiyası devredilen / izni sonradan onaylanan) teyitsiz otomatik satır yok sayılır
        const rec=id=>{const r=recRaw(id);if(!r||r.status==null)return null;
          if(r.source==="auto"&&!r.confirmed_at&&(onLeave.has(id)||(planOf(id)&&!["day","weekend_day"].includes(planOf(id)))))return null;return r;};
        const isPers=u=>u.user_role==="personnel"||u.user_role==="viewer"||(u.user_role==="chef"&&!!u.job_manager); // v5.47: sahada çalışan şefler (Kadir, Eylem) gündüz listesinde de var
        // Çizelge varsa liste çizelgeden gelir (kadrosu pasif görünen elektrikçiler dahil)
        const attList=bProfiles.filter(u=>(isPers(u)||(u.user_role==="chef"&&planOf(u.id)==="night"))&&deptOK(u)&&(schedIds.size>0?(schedIds.has(u.id)||!!rec(u.id)):u.active));
        // Çizelge dışında kalan aktif personel (yeni başlayan, başka binaya geçmiş ama kaydı duran) ayrıca görünsün
        const disi=schedIds.size>0?bProfiles.filter(u=>isPers(u)&&deptOK(u)&&u.active&&!schedIds.has(u.id)&&!rec(u.id)):[];
        // Cizelge varsa vardiya cizelgeden (attendance.shift varsayilani "day" oldugu icin sefin
        // secimiyle ayirt edilemiyor); cizelgesi olmayan kiside sefin ☀️/🌙 secimi gecerli
        const hasPlan=id=>!!planOf(id);
        const shiftOf=id=>{const p=planOf(id);if(p)return p==="night"?"night":"day";return rec(id)?.shift||"day";};
        const working0=attList.filter(u=>!onLeave.has(u.id));
        // Cizelgeye gore bugun calismayanlar (Ni/H/RT/devredildi) beklenen listesinden cikar
        const offPlan=working0.filter(u=>!rec(u.id)&&["rest","weekly_off","holiday","leave"].includes(planOf(u.id)));
        const working=working0.filter(u=>!offPlan.includes(u));
        const dayL=working.filter(u=>shiftOf(u.id)==="day");
        const nightL=working.filter(u=>shiftOf(u.id)==="night");
        const leaveL=attList.filter(u=>onLeave.has(u.id));
        // Dün gecenin nöbetçileri: sabah 08:00'de nöbeti devreden ikili, 08:30 listesinde teyit edilir
        const prevRec=id=>attPrev.find(a=>a.personnel_id===id&&a.att_date===dun&&a.status!=null);
        const prevL=bProfiles.filter(u=>(isPers(u)||u.user_role==="chef")&&deptOK(u)&&dunSh.some(s=>s.personnel_id===u.id&&s.shift_type==="night"));
        const pres=working.filter(u=>rec(u.id)?.status==="present").length;
        const abs=working.filter(u=>rec(u.id)?.status==="absent").length;
        const unm=dayL.filter(u=>!rec(u.id)).length;
        const dPres=dayL.filter(u=>rec(u.id)?.status==="present").length;
        const nPres=nightL.filter(u=>rec(u.id)?.status==="present").length;
        const YOKLAMA_YETKILI={
          mekanik:["5372cbf9-823a-47fd-8bf5-a78565c31ce3"], // Eyub (şefler app_meta yoklama_sorumlusu listesinden)
          elektrik:["47f4e76b-3a89-4805-816f-b2e1f6e260a1","d0b43af5-cdbe-4ebe-a1f7-6cc6692e8391"]  // Arif + Muhammed
        };
        const canMarkU=u=>isYokSor||(YOKLAMA_YETKILI[u.department||"mekanik"]||[]).includes(profile?.id);
        const canMark=isYokSor||(YOKLAMA_YETKILI[yokDept||"mekanik"]||[]).includes(profile?.id);
        // Teyit: bugünün gündüz listesi + dün gece nöbeti (sunucudaki attendance_confirm ile aynı kapsam)
        const otoGun=dayL.map(u=>rec(u.id)).filter(r=>r&&r.source==="auto");
        const otoGece=prevL.map(u=>prevRec(u.id)).filter(r=>r&&r.source==="auto");
        const otoHepsi=[...otoGun,...otoGece];
        const bekleyen=otoHepsi.filter(r=>!r.confirmed_at);
        const sonTeyit=otoHepsi.filter(r=>r.confirmed_at&&r.confirmed_by).sort((a,b)=>String(b.confirmed_at).localeCompare(String(a.confirmed_at)))[0];
        const canConfirm=!isViewer&&(isAdmin||isYokSor||(isChef&&canMark));
        const saatNow=new Date().getHours()*60+new Date().getMinutes();
        const geceAcik=saatNow>=17*60;
        const elk=u=>!yokDept&&(u.department||"mekanik")==="elektrik"?" ⚡":"";
        const chip=u=>{
          const r=rec(u.id);const st=r?r.status:null;const isN=shiftOf(u.id)==="night";const cm=canMarkU(u)&&(!isN||geceAcik);
          const oto=r&&r.source==="auto"&&!r.confirmed_at;
          const bg=st==="present"?C.greenD:st==="absent"?C.redD:C.bg;
          const cl=st==="present"?C.green:st==="absent"?C.red:C.dim;
          const ic=st==="present"?"✅":st==="absent"?((ABS_RSN[r?.absence_reason]||["❌"])[0]):(isN&&!geceAcik?"🕔":"⬜");
          return(<div key={u.id} style={{display:"flex",alignItems:"center",gap:0,borderRadius:16,overflow:"hidden",border:`1px ${oto?"dashed":"solid"} ${cl}${oto?"88":"44"}`}}>
            {canMarkU(u)&&!hasPlan(u.id)&&<span onClick={(e)=>{e.stopPropagation();toggleShift(u.id,isN?"day":"night");}} title="Gündüz/Gece" style={{padding:"6px 8px",background:isN?C.blueD:C.orangeD,color:isN?C.blue:C.orange,fontSize:13,cursor:"pointer",borderRight:`1px solid ${cl}44`}}>{isN?"🌙":"☀️"}</span>}
            <span onClick={()=>{if(!cm)return;if(st==="present"){setAbsSrc(false);setAbsSheet(u);}else markAttendance(u.id,"present",shiftOf(u.id));}} style={{padding:"6px 10px",background:bg,color:cl,fontSize:12,fontWeight:600,cursor:cm?"pointer":"default"}}>{ic} {u.full_name}{elk(u)}</span>
          </div>);
        };
        const chipDun=u=>{
          const r=prevRec(u.id);const st=r?r.status:null;const cm=canMarkU(u);const oto=r&&r.source==="auto"&&!r.confirmed_at;
          const bg=st==="present"?C.greenD:st==="absent"?C.redD:C.bg;
          const cl=st==="present"?C.green:st==="absent"?C.red:C.dim;
          const ic=st==="present"?"✅":st==="absent"?((ABS_RSN[r?.absence_reason]||["❌"])[0]):"⬜";
          return(<span key={u.id} onClick={()=>{if(cm)setGnSheet(u);}} style={{padding:"6px 10px",borderRadius:16,background:bg,color:cl,fontSize:12,fontWeight:600,border:`1px ${oto?"dashed":"solid"} ${cl}${oto?"88":"44"}`,cursor:cm?"pointer":"default"}}>{ic} {u.full_name}{elk(u)}</span>);
        };
        return(<div style={{...S.crd,marginBottom:12}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
            <div style={{fontSize:13,fontWeight:700}}>📋 Günlük Yoklama</div>
            <div style={{fontSize:12,fontWeight:700}}><span style={{color:C.green}}>✅{pres}</span> <span style={{color:C.red}}>❌{abs}</span> <span style={{color:C.orange}}>🌴{leaveL.length}</span>{unm>0&&<span style={{color:C.dim}}> ⬜{unm}</span>}</div>
          </div>
          {bekleyen.length>0?<div style={{background:C.orangeD,border:`1px solid ${C.orange}44`,borderRadius:12,padding:"10px 12px",marginBottom:10}}>
            <div style={{fontSize:12,fontWeight:800,color:C.orange}}>{"🤖 Liste 08:30'da çizelgeden dolduruldu · "+bekleyen.length+" kişi teyit bekliyor"}</div>
            <div style={{fontSize:11,color:C.dim,marginTop:3}}>Servisi kaçıran, hasta olan ya da gelmeyen varsa ismine dokunup sebebini seç. Dün gece nöbetini tutmayan varsa onu da işaretle. Sonra listeyi teyit et.</div>
            {canConfirm&&<button disabled={submitting} onClick={confirmAttendance} style={{...S.btnS(C.green,"#fff"),width:"100%",marginTop:8,padding:"11px"}}>✓ Listeyi teyit et</button>}
          </div>
          :sonTeyit?<div style={{fontSize:11,color:C.green,fontWeight:700,marginBottom:8}}>✅ Teyit edildi · {getU(sonTeyit.confirmed_by)?.full_name||"—"} · {new Date(sonTeyit.confirmed_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})}</div>
          :otoHepsi.length===0&&schedIds.size>0&&saatNow<8*60+35?<div style={{fontSize:11,color:C.dim,marginBottom:8}}>{"🤖 Liste 08:30'da çizelgeden otomatik dolacak, teyit bildirimi teknik şefe gidecek."}</div>:null}
          {canMark&&<div style={{fontSize:12,color:C.dim,marginBottom:8}}>✅ olana dokun → gelmediyse sebebini seç. ⬜ olana dokun → geldi. Nöbeti başkası tutacaksa aşağıdaki “Nöbeti değiştir”e bas.</div>}
          <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:6}}>
            <span style={{fontSize:11,fontWeight:700,color:C.orange}}>☀️ Gündüz</span>
            <span style={{fontSize:10,color:C.dim}}>{dayL.length} kişi · {dPres} mesaide</span>
          </div>
          <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{dayL.length>0?dayL.map(chip):<span style={{fontSize:11,color:C.muted}}>—</span>}</div>
          {prevL.length>0&&<div style={{borderTop:`1px solid ${C.border}`,marginTop:10,paddingTop:8}}>
            <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:6}}>
              <span style={{fontSize:11,fontWeight:700,color:C.purple}}>🌙 Dün gece nöbeti</span>
              <span style={{fontSize:10,color:C.dim}}>{fDS(dun)} 17:00 → bugün 08:00</span>
            </div>
            <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{prevL.map(chipDun)}</div>
          </div>}
          <div style={{borderTop:`1px solid ${C.border}`,marginTop:10,paddingTop:8}}>
            <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:6}}>
              <span style={{fontSize:11,fontWeight:700,color:C.blue}}>🌙 Bu gece</span>
              <span style={{fontSize:12,color:C.dim,flex:1}}>{nightL.length>0?(!geceAcik?`${nightL.length} kişi · 17:00'de başlar`:`${nPres}/${nightL.length} geldi`):schedIds.size>0?"nöbetçi yazılmamış":(canMark?"☀️'e basıp gece ata":"atanmadı")}</span>
              {canShiftEdit&&schedIds.size>0&&<button onClick={()=>nobeteGit(td)} style={{...S.btnS(C.bg,C.text),minHeight:44,flexShrink:0}}>Nöbeti değiştir</button>}
            </div>
            {nightL.length>0&&<div style={{display:"flex",flexWrap:"wrap",gap:6}}>{nightL.map(chip)}</div>}
          </div>
          {leaveL.length>0&&<div style={{fontSize:11,color:C.orange,marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:8}}>🌴 İzinli ({leaveL.length}): {leaveL.map(u=>u.full_name).join(", ")}</div>}
          {offPlan.length>0&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:8}}>
            <div style={{fontSize:11,color:C.muted,marginBottom:6}}>💤 Çizelgeye göre bugün çalışmıyor ({offPlan.length}){canMark?" — geldiyse dokun":""}</div>
            <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{offPlan.map(u=>(<span key={u.id} onClick={()=>{if(canMarkU(u))markAttendance(u.id,"present","day");}}
              style={{padding:"5px 9px",borderRadius:14,fontSize:11,color:C.muted,border:`1px dashed ${C.border}`,cursor:canMarkU(u)?"pointer":"default"}}>
              {(SH_LBL[planOf(u.id)]||["","","—"])[2]} {u.full_name}</span>))}</div>
          </div>}
          {disi.length>0&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:8}}>
            <div style={{fontSize:11,color:C.muted,marginBottom:6}}>📋 Çizelgede yok ({disi.length}){canMark?" — geldiyse dokun":""}</div>
            <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{disi.map(u=>(<span key={u.id} onClick={()=>{if(canMarkU(u))markAttendance(u.id,"present","day");}}
              style={{padding:"5px 9px",borderRadius:14,fontSize:11,color:C.muted,border:`1px dashed ${C.border}`,cursor:canMarkU(u)?"pointer":"default"}}>{u.full_name}{elk(u)}</span>))}</div>
          </div>}
          {(isAdmin||canMark)&&working.length>0&&pres+abs===0&&otoHepsi.length===0&&saatNow>=9*60&&<div style={{fontSize:12,fontWeight:700,color:C.red,marginTop:8}}>⚠ Bugün yoklama henüz alınmadı{devAktif?" — kayıt dışı devamsızlık tespiti yoklamaya bağlı":""}</div>}
          {gnSheet&&<div data-geri="1" onClick={()=>setGnSheet(null)} style={{position:"fixed",inset:0,background:"rgba(11,18,32,0.45)",zIndex:300,display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
            <div onClick={e=>e.stopPropagation()} style={{background:C.card,width:"100%",maxWidth:480,borderRadius:"18px 18px 0 0",padding:"18px 16px calc(18px + env(safe-area-inset-bottom))"}}>
              <div style={{fontSize:15,fontWeight:800}}>{gnSheet.full_name}</div>
              <div style={{fontSize:12,color:C.dim,marginTop:2,marginBottom:12}}>Dün gece nöbeti · {fDS(dun)} 17:00 → bugün 08:00</div>
              {[["present",null,"✅ Nöbeti tuttu",C.green],["absent","raporlu","🏥 Raporlu",C.orange],["absent","habersiz","❓ Gelmedi / erken ayrıldı",C.red]].map(([st,rs,lbl,col])=>(
                <button key={lbl} disabled={submitting} onClick={()=>markNightPrev(gnSheet.id,st,rs)} style={{...S.btnS(col+"1a",col),width:"100%",padding:"12px",marginBottom:8,fontSize:14}}>{lbl}</button>))}
              {canShiftEdit&&(()=>{const st=dunSh.find(s=>s.personnel_id===gnSheet.id&&s.shift_type==="night");return st?<button disabled={submitting} onClick={()=>{setGnSheet(null);setNbHedef({gun:dun,tur:"night",bolum:gnSheet.department||"mekanik",satir:st});}} style={{...S.btnS(C.accentD,C.accent),width:"100%",padding:"12px",marginBottom:8,fontSize:14}}>🔁 Yerine başkası geldi</button>:null;})()}
              <div style={{fontSize:12,color:C.dim,marginTop:2}}>Nöbeti başkası tuttuysa “Yerine başkası geldi”yi seç: çizelge, yoklama ve puantaj birlikte düzelir.</div>
              <button onClick={()=>setGnSheet(null)} style={{...S.btnS(C.bg,C.dim),width:"100%",padding:"11px",marginTop:8}}>Vazgeç</button>
            </div>
          </div>}
        </div>);
      })()}
      {renderMgrAbs()}
      <div style={S.sec}><span>👥</span> {canSeeBothDepts?"Personel":(myDept==="elektrik"?"⚡ Elektrik Ekibi":"⚙️ Mekanik Ekibi")} ({list.length})</div>
      {list.map((p,i)=>{const rD=remDays(p.id),debt=debtDays(p.id),pend=pendCount(p.id),aR=annualRemaining(p.id),aT=annualDays(p.id);return(<div key={p.id} style={S.crd} onClick={()=>{setSelPerson(p.id);setPage("person");}}><div style={S.row}><div style={S.av(getAv(i))}>{ini(p.full_name)}</div><div style={{flex:1}}><div style={{fontSize:14,fontWeight:600}}>{p.full_name}</div><div style={{fontSize:11,color:C.dim}}>{p.role}{p.night_shift?" 🌙":""}</div>{pend>0&&<div style={{...S.tag(C.orangeD,C.orange),marginTop:4,display:"inline-block"}}>⏳ {pend}</div>}</div><div style={{textAlign:"right"}}>{debt>0?<div style={{fontSize:16,fontWeight:800,color:C.red}}>-{debt} gün <span style={{fontSize:10,fontWeight:600}}>borç</span></div>:<div style={{fontSize:16,fontWeight:800,color:rD>0?C.green:C.muted}}>{rD} gün <span style={{fontSize:10,fontWeight:600,color:C.dim}}>mesai</span></div>}<div style={{fontSize:12,fontWeight:700,color:aR>3?C.teal:aR>0?C.orange:C.red,marginTop:2}}>🌴 {aR}/{aT}<span style={UN}>gün</span></div></div></div></div>);})}
    </div>);
  };

  const renderApprovals=()=>{
    if(isPerso)return<div style={S.emp}>Erişim yok</div>;
    const vOTs=isViewer?allPendOTs:pendOTs,vLVs=isViewer?allPendLVs:pendLVs;
    return(<div>
      {isViewer&&<div style={{background:C.blueD,borderRadius:10,padding:"10px 14px",marginBottom:16,textAlign:"center"}}><div style={{fontSize:12,color:C.blue,fontWeight:600}}>👁 Sadece Görüntüleme</div></div>}
      <div style={S.sec}><span>⏱</span> Mesai {vOTs.length>0&&<span style={S.tag(C.orangeD,C.orange)}>{vOTs.length}</span>}</div>
      {vOTs.length===0&&<div style={S.emp}>Yok ✓</div>}
      {vOTs.map(o=>{const p=getU(o.personnel_id);const debt=debtDays(o.personnel_id);return(<div key={o.id} style={S.crd} onClick={()=>setSelOT(o)}>
        <div style={S.row}><div style={S.av(C.orangeD)}>{ini(p?.full_name)}</div><div style={{flex:1}}><div style={{fontSize:14,fontWeight:600}}>{p?.full_name}</div><div style={{fontSize:11,color:C.dim}}>{fD(o.work_date)} {o.start_time?.slice(0,5)}→{o.end_time?.slice(0,5)}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:18,fontWeight:800,color:C.accent}}>{o.hours}<span style={UN}>sa</span></div><div style={{fontSize:11,color:C.purple}}>→{o.leave_hours}<span style={UN}>sa</span></div></div></div>
        <div style={{fontSize:12,color:C.dim,margin:"8px 0"}}>{o.description}</div>
        
        {otWarnBox(o)}
        {debt>0&&<div style={{fontSize:11,color:C.red,fontWeight:600,marginBottom:8}}>⚠ {debt} gün mesai borcu var</div>}
        <div style={{fontSize:11,color:o.status==="pending_chef"?C.orange:C.blue,fontWeight:600,marginBottom:4}}>{o.status==="pending_chef"?"⏳ Şef Onayı Bekliyor":"⏳ Mühendis Onayı Bekliyor"}</div>
        {canApprove&&!isViewer&&<div style={{display:"flex",gap:8}} onClick={e=>e.stopPropagation()}><button style={S.btnS(C.green)} onClick={()=>doApproveOT(o.id,isChef?"chef":"manager")}>✓ Onayla</button><button style={S.btnS(C.redD,C.red)} onClick={()=>doRejectOT(o.id)}>✗ Reddet</button></div>}
      </div>);})}
      {isAdmin&&(()=>{const sinir=shAddDays(todayStr(),-60);const sup=bOvertimes.filter(o=>o.status==="approved"&&!o.reviewed_at&&(o.work_date||"")>=sinir&&otWarn(o).length>0).sort((a,b)=>String(b.work_date).localeCompare(String(a.work_date)));if(!sup.length)return null;return(<>
        <div style={{...S.sec,marginTop:20}}><span>🔎</span> Kontrol edilecek onaylı mesailer <span style={S.tag(C.redD,C.red)}>{sup.length}</span></div>
        <div style={{fontSize:12,color:C.dim,marginTop:-6,marginBottom:10}}>Son 60 gün, henüz kontrol edilmemiş. Kayda dokun: saat yanlışsa “Saatleri Düzelt” ile gerçek saati gir (izin hakkı kendiliğinden düzelir), doğruysa “Kontrol ettim” de.</div>
        {sup.map(o=>{const p=getU(o.personnel_id);return(<div key={o.id} style={S.crd} onClick={()=>setSelOT(o)}>
          <div style={S.row}><div style={S.av(C.redD)}>{ini(p?.full_name)}</div><div style={{flex:1,minWidth:0}}><div style={{fontSize:14,fontWeight:600}}>{p?.full_name}</div><div style={{fontSize:12,color:C.dim}}>{fD(o.work_date)} · {o.start_time?.slice(0,5)}→{o.end_time?.slice(0,5)}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:18,fontWeight:800,color:C.red}}>{fNum(o.hours)}<span style={UN}>sa</span></div><div style={{fontSize:11,color:C.purple}}>→{fNum(o.leave_hours)}<span style={UN}>sa</span> izin</div></div></div>
          <div style={{marginTop:8}}>{otWarnBox(o,0)}</div>
        </div>);})}
      </>);})()}
      <div style={{...S.sec,marginTop:20}}><span>🏖</span> İzin {vLVs.length>0&&<span style={S.tag(C.blueD,C.blue)}>{vLVs.length}</span>}</div>
      {vLVs.length===0&&<div style={S.emp}>Yok ✓</div>}
      {vLVs.map(l=>{const p=getU(l.personnel_id);const rH=remHours(l.personnel_id);const willDebt=rH<l.total_hours;return(<div key={l.id} style={S.crd} onClick={()=>setSelLV(l)}>
        <div style={S.row}><div style={S.av(C.blueD)}>{ini(p?.full_name)}</div><div style={{flex:1}}><div style={{fontSize:14,fontWeight:600}}>{p?.full_name}</div>{l.leave_type==="hourly"?<div style={{fontSize:12,color:C.blue,fontWeight:600,marginTop:2}}>🕐 {l.leave_start_time?.slice(0,5)}-{l.leave_end_time?.slice(0,5)} ({l.total_hours} sa)</div>:<div style={{display:"flex",flexWrap:"wrap",gap:4,marginTop:4}}>{(Array.isArray(l.dates)?l.dates:[]).map(d=><span key={d} style={S.tag(C.blueD,C.blue)}>{fDS(d)}</span>)}</div>}</div><div style={{fontSize:18,fontWeight:800}}>{l.leave_type==="hourly"?l.total_hours+" sa":(Array.isArray(l.dates)?l.dates.length:0)+" gün"}</div></div>
        {l.leave_type==="hourly"&&<div style={{...S.tag(C.blueD,C.blue),marginTop:6}}>🕐 Saatlik İzin - {fD(l.dates?.[0])}</div>}
        {l.reason&&<div style={{fontSize:12,color:C.dim,margin:"8px 0",background:C.bg,borderRadius:8,padding:"8px 10px",border:`1px solid ${C.border}`}}><div style={{fontSize:10,color:C.muted,fontWeight:600,marginBottom:4}}>📝 Sebep:</div>{l.reason}</div>}
        
        {willDebt&&<div style={{fontSize:11,color:C.red,fontWeight:700,margin:"8px 0",background:C.redD,borderRadius:6,padding:"4px 8px"}}>⚠ Onaylanırsa {Math.round((l.total_hours-rH)/8*10)/10} gün borçlanacak</div>}
        {l.previous_dates&&<div style={{fontSize:11,color:C.orange,margin:"8px 0"}}>🔄 Eski: {(Array.isArray(l.previous_dates)?l.previous_dates:[]).map(d=>fDS(d)).join(", ")}</div>}
        <div style={{fontSize:11,color:l.status==="pending_chef"?C.orange:C.blue,fontWeight:600,marginBottom:4}}>{l.status==="pending_chef"?"⏳ Şef Onayı Bekliyor":"⏳ Mühendis Onayı Bekliyor"}</div>
        {canApprove&&!isViewer&&<div style={{display:"flex",gap:8,marginTop:8}} onClick={e=>e.stopPropagation()}><button style={S.btnS(C.green)} onClick={()=>doApproveLV(l.id,isChef?"chef":"manager")}>✓ Onayla</button><button style={S.btnS(C.redD,C.red)} onClick={()=>doRejectLV(l.id)}>✗ Reddet</button></div>}
      </div>);})}
    </div>);
  };

  const renderAdmin=()=>{
    if(!isAdmin)return<div style={S.emp}>Erişim yok</div>;
    const activeAll=bProfiles.filter(u=>u.active&&u.id!==profile?.id&&(u.department||"mekanik")===deptTab);
    return(<div>
      <div style={S.sec}><span>⚙️</span> Yönetim</div>
      {(()=>{const ay=(()=>{const x=new Date();x.setDate(1);x.setMonth(x.getMonth()-1);return ymdOf(x).slice(0,7);})();
        return(<button style={{...S.crd,marginBottom:12,width:"100%",fontFamily:"inherit",textAlign:"left",color:C.text}} data-mesai-kart="1" onClick={()=>{setOtPayMonth(ay);if(adjErr||adjs===null)fetchAdjs();setPage("otadj");}}>
          <span style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
            <span style={{flex:1}}><span style={{display:"block",fontSize:15,fontWeight:700}}>⚖️ Mesai artır / düşür</span>
              <span style={{display:"block",fontSize:12,color:C.dim,marginTop:2}}>Kişiyi seç, saati yaz. Firma mesai ücreti ödediyse izinden buradan düş.</span></span>
            <span aria-hidden="true" style={{color:C.accent}}><Ico n="chev" s={20}/></span>
          </span>
        </button>);})()}
      {shHas&&<div style={{...S.crd,marginBottom:12,cursor:"pointer",
        borderColor:shIssues.length>0?C.orange+"66":C.green+"44",
        background:shIssues.length>0?"rgba(181,71,8,0.06)":"transparent"}}
        onClick={()=>{setPage("calendar");setCalTab("shift");setShScope("team");setShDay(shIssues[0]?.d||todayStr());}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
          <div style={{flex:1}}>
            <div style={{fontSize:13,fontWeight:800,color:shIssues.length>0?C.orange:C.green}}>
              {shIssues.length>0?`⚠ Çizelgede ${shIssues.length} uyarı`:"✓ Çizelge tutarlı"}</div>
            <div style={{fontSize:10,color:C.dim,marginTop:2}}>Önümüzdeki 30 gün · gece kapsaması, birim dengesi, izin çakışması</div>
          </div>
          <div style={{color:C.accent,fontSize:18}}>&#8250;</div>
        </div>
        {shIssues.slice(0,4).map((x,i)=>(<div key={i} style={{marginTop:7,paddingTop:7,borderTop:`1px solid ${C.border}`,fontSize:11,color:C.dim}}>
          <b style={{color:C.orange}}>{fDS(x.d)}</b> — {x.mesaj}</div>))}
        {shIssues.length>4&&<div style={{fontSize:10,color:C.muted,marginTop:6}}>+{shIssues.length-4} uyarı daha</div>}
      </div>}
      <button style={S.btn(C.accent)} onClick={()=>setModAddUser(true)}>+ Yeni Personel</button>
      <div style={{height:8}}/>
      <button style={S.btn(C.tealD,C.teal)} onClick={()=>setShowPWA(true)}>📲 Ana Ekrana Ekleme Rehberi</button>
      <div style={{height:8}}/>
      <button style={S.btn(C.purpleD,C.purple)} onClick={()=>{
        const yr=new Date().getFullYear(),mo=new Date().getMonth();
        const moName=MONTHS[mo]+" "+yr;
        const rows=bProfiles.filter(p=>p.active).map(p=>{
          const ayOT=overtimes.filter(o=>o.personnel_id===p.id&&o.status==="approved"&&(o.work_date||"").startsWith(yr+"-"+String(mo+1).padStart(2,"0")));
          const ot=Math.round(ayOT.reduce((s,o)=>s+Number(o.hours||0),0)*10)/10;
          const lh=Math.round(ayOT.reduce((s,o)=>s+effLH(o),0)*10)/10;
          const paidH=Math.round(ayOT.reduce((s,o)=>s+Number(o.paid_hours||0),0)*10)/10;
          const duz=yuv1((adjs||[]).filter(a=>a.personnel_id===p.id&&!a.geri_at&&ymdOf(new Date(a.created_at)).startsWith(yr+"-"+String(mo+1).padStart(2,"0"))).reduce((s,a)=>s+Number(a.izin_saat||0),0));
          const usedLv=leavesState.filter(l=>l.personnel_id===p.id&&isOTLeave(l)&&l.status==="approved"&&(Array.isArray(l.dates)?l.dates:[]).some(d=>d.startsWith(yr+"-"+String(mo+1).padStart(2,"0")))).reduce((s,l)=>{const ds=(Array.isArray(l.dates)?l.dates:[]).filter(d=>d.startsWith(yr+"-"+String(mo+1).padStart(2,"0")));return s+ds.length;},0);
          const annUsed=leavesState.filter(l=>l.personnel_id===p.id&&isAnnualLeave(l)&&l.status==="approved"&&(Array.isArray(l.dates)?l.dates:[]).some(d=>d.startsWith(yr+"-"+String(mo+1).padStart(2,"0")))).reduce((s,l)=>{const ds=(Array.isArray(l.dates)?l.dates:[]).filter(d=>d.startsWith(yr+"-"+String(mo+1).padStart(2,"0")));return s+ds.length;},0);
          const yOT=yearlyOTH(p.id);
          return{name:p.full_name,role:p.role,ot,lh,paidH,duz,usedLv,annUsed,annTotal:p.annual_leave_days||14,yOT};
        });
        const activeFaultCount=bFaults.filter(f=>f.status==="active").length;
        const resolvedThisMonth=bFaults.filter(f=>f.status==="resolved"&&(f.resolved_date||"").startsWith(yr+"-"+String(mo+1).padStart(2,"0"))).length;
        const w=window.open("","_blank");
        w.document.write(`<html><head><title>Rapor - ${moName}</title><style>body{font-family:Arial;padding:20px;color:#222}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid #ccc;padding:6px 10px;text-align:left;font-size:12px}th{background:#f0f0f0;font-weight:700}.warn{color:red;font-weight:700}h1{font-size:18px}h2{font-size:14px;margin-top:20px;border-bottom:1px solid #ccc;padding-bottom:4px}@media print{body{padding:10px}}</style></head><body>`);
        w.document.write(`<h1>📊 ${curBuildingName} — ${moName} Raporu</h1><p>Oluşturma: ${new Date().toLocaleString("tr-TR")}</p>`);
        w.document.write(`<h2>👥 Personel Mesai & İzin Özeti</h2><table><tr><th>Personel</th><th>Görev</th><th>Mesai (s)</th><th>Ücreti Ödenen (s)</th><th>İzin Hakkı (s)</th><th>Bu Ay Elle Düzeltme (izin s)</th><th>Mesai İzni (g)</th><th>Yıllık İzin (g)</th><th>Yıllık Mesai</th></tr>`);
        rows.forEach(r=>{w.document.write(`<tr><td>${r.name}</td><td>${r.role}</td><td>${r.ot}</td><td>${r.paidH}</td><td>${r.lh}</td><td>${r.duz>0?"+":""}${r.duz}</td><td>${r.usedLv}</td><td>${r.annUsed}/${r.annTotal}</td><td ${r.yOT>YEARLY_OT_LIMIT*0.9?"class=warn":""}>${r.yOT}/${YEARLY_OT_LIMIT} sa</td></tr>`);});
        w.document.write(`</table>`);
        w.document.write(`<h2>🔧 Arıza Durumu</h2><p>Aktif: <strong>${activeFaultCount}</strong> | Bu ay çözülen: <strong>${resolvedThisMonth}</strong></p>`);
        if(lowStockMats.length>0){w.document.write(`<h2>📦 Eksik Malzemeler (${lowStockMats.length})</h2><table><tr><th>Malzeme</th><th>Kategori</th><th>Mevcut</th><th>Minimum</th></tr>`);lowStockMats.forEach(m=>{w.document.write(`<tr><td>${m.name}</td><td>${m.category}</td><td>${m.current_stock} ${m.unit}</td><td>${m.min_stock}</td></tr>`);});w.document.write(`</table>`);}
        w.document.write(`</body></html>`);w.document.close();setTimeout(()=>w.print(),500);
      }}>📊 Aylık PDF Rapor</button>
      <div style={{height:16}}/>
      <div style={{height:16}}/>
      <div style={S.sec}><span>🛠</span> Bakım Planları ({maintPlans.length})</div>
      <button style={S.btn(C.tealD,C.teal)} onClick={()=>setModNewPlan(true)}>+ Yeni Bakım Planı</button>
      <div style={{height:8}}/>
      {maintPlans.length===0&&<div style={S.emp}>Plan yok</div>}
      {maintPlans.map(p=>(<div key={p.id} style={{...S.crd,opacity:p.active===false?0.5:1}} onClick={()=>setModEditPlan({...p})}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
          <div style={{flex:1}}>
            <div style={{fontSize:12,fontWeight:600,lineHeight:1.3}}>{p.system_name}</div>
            <div style={{fontSize:10,color:C.dim,marginTop:3}}>{(p.discipline||"mekanik")==="mekanik"?"⚙️":"⚡"} {p.provider==="own"?"👷 Kendi Ekip":"🏢 Dış Firma"} • yılda {p.yearly_count||(Array.isArray(p.months)?p.months.length:0)} • {p.device_count?`${p.device_count} cihaz`:"⚠ cihaz adedi girilmedi"}</div>
          </div>
          {p.active===false&&<div style={S.tag(C.bg,C.muted)}>Pasif</div>}
        </div>
        <div style={{display:"flex",gap:4,flexWrap:"wrap",marginTop:6}}>{(Array.isArray(p.months)?p.months:[]).map(m=><span key={m} style={S.tag(C.accentD,C.accent)}>{fPer(m)}</span>)}</div>
        {p.notes&&<div style={{fontSize:10,color:C.muted,marginTop:6}}>📝 {p.notes}</div>}
      </div>))}
      <div style={{height:20}}/>
      <div style={S.sec}><span>👥</span> Ekip Grubu</div><div style={{display:"flex",gap:8,marginBottom:14}}>{[["mekanik","⚙️ Mekanik"],["elektrik","⚡ Elektrik"]].map(([k,lbl])=>(<button key={k} onClick={()=>setDeptTab(k)} style={{flex:1,padding:"11px",borderRadius:10,border:"1px solid "+(deptTab===k?C.accent:C.border),background:deptTab===k?C.accent:"transparent",color:deptTab===k?"#fff":C.text,fontWeight:700,fontSize:13,cursor:"pointer"}}>{lbl}</button>))}</div><div style={S.sec}><span>🔄</span> Vardiya Durumu</div>
      <div style={{display:"flex",gap:8,marginBottom:12}}>
        <div style={{flex:1,...S.lawBox,borderColor:C.accent+"44",textAlign:"center"}}>
          <div style={{fontSize:11,color:C.accent,fontWeight:600}}>☀️ Gündüz</div>
          <div style={{fontSize:20,fontWeight:800,color:C.accent}}>{activeAll.filter(u=>!u.night_shift).length}</div>
          <div style={{marginTop:6}}>{activeAll.filter(u=>!u.night_shift).map(u=><div key={u.id} style={{fontSize:10,color:C.dim,padding:"1px 0"}}>{u.full_name}</div>)}</div>
        </div>
        <div style={{flex:1,...S.lawBox,borderColor:C.orange+"44",textAlign:"center"}}>
          <div style={{fontSize:11,color:C.orange,fontWeight:600}}>🌙 Gece</div>
          <div style={{fontSize:20,fontWeight:800,color:C.orange}}>{activeAll.filter(u=>u.night_shift).length}</div>
          <div style={{marginTop:6}}>{activeAll.filter(u=>u.night_shift).map(u=><div key={u.id} style={{fontSize:10,color:C.dim,padding:"1px 0"}}>{u.full_name}</div>)}</div>
        </div>
      </div>
      <div style={S.sec}><span>👥</span> Aktif ({activeAll.length})</div>
      {activeAll.map((u,i)=>{const rl=u.user_role==="chef"?"Şef":u.user_role==="viewer"?"İzleyici":u.user_role==="admin"?"Yönetici":"Personel";const rc=u.user_role==="chef"?C.orange:u.user_role==="viewer"?C.blue:u.user_role==="admin"?C.purple:C.green;const rb=u.user_role==="chef"?C.orangeD:u.user_role==="viewer"?C.blueD:u.user_role==="admin"?C.purpleD:C.greenD;return(<div key={u.id} style={S.crd} onClick={()=>setModEditUser(u)}><div style={S.row}><div style={S.av(getAv(i))}>{ini(u.full_name)}</div><div style={{flex:1}}><div style={{fontSize:14,fontWeight:600}}>{u.full_name}</div><div style={{fontSize:11,color:C.dim}}>{u.role}</div></div><div style={S.tag(rb,rc)}>{rl}</div></div></div>);})}
      {bProfiles.filter(u=>!u.active).length>0&&<><div style={{...S.sec,marginTop:20}}><span>🚫</span> Pasif</div>{bProfiles.filter(u=>!u.active).map(u=><div key={u.id} style={{...S.crd,opacity:0.6}}><div style={S.row}><div style={S.av(C.bg)}>{ini(u.full_name)}</div><div style={{flex:1}}><div style={{fontSize:14}}>{u.full_name}</div></div><button style={S.btnS(C.greenD,C.green)} onClick={e=>{e.stopPropagation();doReactivateU(u.id);}}>Aktif Et</button></div></div>)}</>}
    </div>);
  };

  const renderDayDetail=()=>{
    if(!selDay||page!=="calendar")return null;
    const ds=selDay,hol=isHoliday(ds);
    const lvs=leavesState.filter(l=>l.status!=="rejected"&&(Array.isArray(l.dates)?l.dates:[]).includes(ds)&&(!selBuilding||profileMap.get(l.personnel_id)?.building_id===selBuilding));
    const nbs=nobetState.filter(n=>(n.nobet_date||"").slice(0,10)===ds);
    return(<div data-geri="1" style={S.mod} onClick={()=>setSelDay(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:2}}>{fDS(ds)}</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>{DAYS_TR[(new Date(ds+"T00:00:00").getDay()+6)%7]}</div>
      {hol&&<div style={{...S.tag(C.redD,C.red),marginBottom:12}}>🔴 {hol}</div>}
      <div style={{fontSize:13,fontWeight:700,color:C.teal,marginBottom:6}}>🌴 İzinde ({lvs.length})</div>
      {lvs.length===0?<div style={{fontSize:12,color:C.dim,marginBottom:12}}>İzinli personel yok</div>
        :<div style={{marginBottom:12}}>{lvs.map(l=>{const pp=getU(l.personnel_id);const ann=l.leave_source==="annual";return(<div key={l.id} onClick={()=>{setSelLV(l);setSelDay(null);}} style={{display:"flex",justifyContent:"space-between",alignItems:"center",background:C.bg,borderRadius:8,padding:"8px 10px",marginTop:6,border:"1px solid "+C.border,cursor:"pointer"}}><div style={{fontSize:13,fontWeight:600}}>{pp?.full_name||"—"}</div><div style={S.tag(ann?C.tealD:C.accentD,ann?C.teal:C.accent)}>{ann?"🌴 Yıllık":"⏱ Mesai"}</div></div>);})}</div>}
      <div style={{fontSize:13,fontWeight:700,color:C.blue,marginBottom:6}}>🔵 Nöbetçi ({nbs.length})</div>
      {nbs.length===0?<div style={{fontSize:12,color:C.dim}}>Nöbet kaydı yok</div>
        :<div>{nbs.map(n=>{const dv=getU(n.devralan_id),asl=getU(n.asil_id);return(<div key={n.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",background:C.bg,borderRadius:8,padding:"8px 10px",marginTop:6,border:"1px solid "+C.border}}><div style={{fontSize:13,fontWeight:600,color:C.blue}}>{dv?.full_name||"—"}</div>{asl&&<div style={{fontSize:10,color:C.dim}}>{asl.full_name} yerine</div>}</div>);})}</div>}
      <div style={{height:12}}/>
      <button style={S.btn(C.border,C.text)} onClick={()=>setSelDay(null)}>Kapat</button>
    </div></div>);
  };

  // ═══ Vardiya cizelgesi gorunumu ═══
  const shTabBar=()=>(<div style={{display:"flex",gap:6,marginBottom:12}}>
    {[["leave","🌴 İzin",C.teal],["shift","🔄 Vardiya",C.purple]].map(([k,lbl,col])=>(
      <button key={k} style={{flex:1,padding:"10px",borderRadius:10,border:`2px solid ${calTab===k?col:C.border}`,
        background:calTab===k?col+"1f":"transparent",color:calTab===k?col:C.muted,fontWeight:700,fontSize:13,cursor:"pointer",WebkitAppearance:"none"}}
        onClick={()=>{setCalTab(k);setCalMode("view");setCalSel([]);}}>{lbl}</button>))}
  </div>);

  const renderShift=()=>{
    const today=bugun;
    if(!shHas)return(<div style={{...S.crd,padding:20,textAlign:"center"}}>
      <div style={{fontSize:30,marginBottom:8}}>🗓</div>
      <div style={{fontSize:14,fontWeight:700,marginBottom:4}}>Vardiya çizelgesi yüklenmemiş</div>
      <div style={{fontSize:12,color:C.dim}}>Bu bina için henüz puantaj aktarılmadı.</div>
    </div>);
    const dim=daysInMonth(calY,calM),fd=firstDay(calY,calM);
    function prev(){calM===0?(setCalY(calY-1),setCalM(11)):setCalM(calM-1);}
    function next(){calM===11?(setCalY(calY+1),setCalM(0)):setCalM(calM+1);}
    const gun=shDay||today;
    // v5.37: ayın durumu — taslak aylar onaylanana kadar "değişebilir" diye işaretlenir
    const ayBandi=(k)=>{const d=ayDurum(k);if(!d)return null;const adi=MONTHS[Number(k.slice(5,7))-1];
      if(d.status==="taslak")return(<div style={{background:C.orangeD,border:`1px solid ${C.orange}44`,borderRadius:12,padding:"10px 12px",marginBottom:12}}>
        <div style={{fontSize:12,fontWeight:800,color:C.orange}}>📝 {adi} çizelgesi TASLAK</div>
        <div style={{fontSize:11,color:C.dim,marginTop:3}}>{canShiftEdit?(d.note?d.note+". ":"")+"Gece nöbetlerini ve izinleri kontrol et, gerekirse \"Değiştir\" ile düzelt, sonra onayla.":"Şef onaylayana kadar değişebilir."}</div>
        {canShiftEdit&&<button disabled={submitting} onClick={()=>setShiftMonth(k,"onayli")} style={{...S.btnS(C.green,"#fff"),width:"100%",marginTop:8,padding:"10px"}}>✓ {adi} çizelgesini onayla</button>}
      </div>);
      return(<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,fontSize:11,color:C.green,fontWeight:700,marginBottom:10}}>
        <span>✅ {adi} onaylı{d.approved_by?` · ${getU(d.approved_by)?.full_name||"—"} · ${fDS(String(d.approved_at||"").slice(0,10))}`:d.note?` · ${d.note}`:""}</span>
        {isAdmin&&<span onClick={()=>{if(!submitting)setShiftMonth(k,"taslak");}} style={{color:C.muted,fontWeight:600,cursor:"pointer",textDecoration:"underline"}}>taslağa al</span>}
      </div>);};

    const kapsam=(<div style={{display:"flex",gap:6,marginBottom:12}}>
      <button style={{flex:1,...S.btnS(shScope==="me"?C.purple:C.bg,shScope==="me"?"#fff":C.muted),padding:"9px"}}
        onClick={()=>setShScope("me")}>Benim</button>
      <button style={{flex:1,...S.btnS(shScope==="team"?C.purple:C.bg,shScope==="team"?"#fff":C.muted),padding:"9px"}}
        onClick={()=>{setShScope("team");if(!shDay)setShDay(today);}}>Tüm ekip</button>
    </div>);

    // ── Ay basligi + gezinme
    const nav=(<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
      <button onClick={prev} style={{background:C.accentD,border:"none",color:C.accent,width:40,height:40,borderRadius:10,cursor:"pointer",fontSize:18,fontWeight:700,WebkitAppearance:"none"}}>&#8249;</button>
      <div style={{fontSize:17,fontWeight:700}}>{MONTHS[calM]} {calY}</div>
      <button onClick={next} style={{background:C.accentD,border:"none",color:C.accent,width:40,height:40,borderRadius:10,cursor:"pointer",fontSize:18,fontWeight:700,WebkitAppearance:"none"}}>&#8250;</button>
    </div>);

    // ── KISISEL AY GORUNUMU
    if(shScope==="me"){
      const cells=[];for(let i=0;i<fd;i++)cells.push(<div key={`e${i}`}/>);
      const say={};
      for(let d=1;d<=dim;d++){
        const ds=dateStr(calY,calM,d),s=shMine[ds],isT=ds===today;
        const L=s?SH_LBL[s.shift_type]:null;
        if(s)say[s.shift_type]=(say[s.shift_type]||0)+1;
        const calisma=s&&SH_WORK.includes(s.shift_type);
        cells.push(<div key={d} style={{width:"100%",paddingTop:"100%",borderRadius:10,position:"relative",
          background:L?(calisma?L[3]+"26":C.bg):"transparent",border:isT?`2px solid ${C.accent}`:`1px solid ${L?L[3]+"33":"transparent"}`}}>
          <div style={{position:"absolute",top:0,left:0,width:"100%",height:"100%",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center"}}>
            <div style={{fontSize:13,fontWeight:isT?800:600,color:L?L[3]:C.dim,lineHeight:1}}>{d}</div>
            {L&&<div style={{fontSize:9,fontWeight:800,color:L[3],lineHeight:1,marginTop:2}}>{L[2]}</div>}
          </div></div>);
      }
      const calGun=(say.day||0)+(say.night||0)+(say.weekend_day||0);
      return(<div>
        {kapsam}
        {!shMineVar?<div style={{...S.crd,padding:18,textAlign:"center"}}>
          <div style={{fontSize:26,marginBottom:6}}>🗓</div>
          <div style={{fontSize:13,fontWeight:700,marginBottom:3}}>Vardiya çizelgesinde kaydınız yok</div>
          <div style={{fontSize:11,color:C.dim,marginBottom:12}}>Puantaja dahil değilsiniz. Ekibin çizelgesini görebilirsiniz.</div>
          <button style={S.btnS(C.purple,"#fff")} onClick={()=>{setShScope("team");setShDay(today);}}>Tüm ekibi göster</button>
        </div>:<>{nav}{ayBandi(ayAnahtar(calY,calM))}
        <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:4,marginBottom:4}}>{DAYS_TR.map(d=><div key={d} style={{textAlign:"center",fontSize:11,color:C.muted,fontWeight:600,padding:"4px 0"}}>{d}</div>)}</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:4}}>{cells}</div>
        <div style={{...S.lawBox,marginTop:14}}>
          <div style={{fontSize:12,fontWeight:800,marginBottom:8}}>{MONTHS[calM]} özeti — <span style={{color:C.accent}}>{calGun} çalışma günü</span></div>
          <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
            {Object.keys(SH_LBL).filter(k=>say[k]).map(k=>{const L=SH_LBL[k];
              return<div key={k} style={S.tag(L[3]+"1f",L[3])}>{L[2]} {L[0]}: <b>{say[k]}</b></div>;})}
          </div>
          <div style={{fontSize:10,color:C.dim,marginTop:8}}>G/HV 08:00–17:00 · GV 17:00–08:00 · Nİ gece nöbeti sonrası izin</div>
        </div></>}
      </div>);
    }

    // ── TUM EKIP: GUN GORUNUMU
    const liste=(shByDate[gun]||[]);
    const grup=(t)=>liste.filter(s=>s.shift_type===t);
    const gunAdi=DAYS_TR[(new Date(Number(gun.slice(0,4)),Number(gun.slice(5,7))-1,Number(gun.slice(8,10))).getDay()+6)%7];
    const blok=(t)=>{const rows=grup(t);if(rows.length===0)return null;const L=SH_LBL[t];
      return(<div key={t} style={{...S.crd,padding:12,marginBottom:10,borderColor:L[3]+"44"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
          <div style={{fontSize:15,fontWeight:800,color:L[3]}}>☀️ {L[0]} · {rows.length} kişi</div>
          <div style={{fontSize:13,color:C.dim}}>{L[1]}</div>
        </div>
        {rows.map(s=>{const u=getU(s.personnel_id);
          return(<div key={s.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,padding:"7px 0",borderTop:`1px solid ${C.border}`}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:15,fontWeight:600}}>{u?u.full_name:"—"}</div>
              <div style={{fontSize:13,color:C.dim}}>
                {(u?.department||"mekanik")==="elektrik"?"⚡ Elektrik":"🔧 Mekanik"}
                {s.source==="substitute"&&<span style={{color:C.orange,fontWeight:600}}> · {s.original_personnel_id?`${getU(s.original_personnel_id)?.full_name||"?"} yerine`:"sonradan yazıldı"}</span>}
              </div>
            </div>
            {canShiftEdit&&SH_WORK.includes(s.shift_type)&&
              <button style={{...S.btnS(C.bg,C.text),minHeight:44}} onClick={()=>setNbHedef({gun,tur:t,bolum:u?.department||"mekanik",satir:s})}>Değiştir</button>}
          </div>);})}
        {canShiftEdit&&t==="day"&&<button style={{...S.btnS("transparent",C.accent),minHeight:44,width:"100%",marginTop:6,border:`1px dashed ${C.accent}66`}} onClick={()=>setNbHedef({gun,tur:"day",bolum:"",satir:null})}>+ Gündüze kişi ekle</button>}
      </div>);};
    const nobet=(t)=>(t==="night"||!isWorkday(gun)||grup(t).length>0)&&<NobetKutusu key={t} T={aylikT} gun={gun} tur={t} baslik={t==="night"?"🌙 Gece nöbeti":"☀️ Gündüz nöbeti (tatil)"} saat={SH_LBL[t][1]} renk={SH_LBL[t][3]} satirlar={grup(t)} kisi={id=>profileMap.get(id)} isim={id=>getU(id)?.full_name||"—"} duzenler={canShiftEdit} onSec={setNbHedef}/>;
    const izinli=liste.filter(s=>s.shift_type==="leave");
    return(<div>
      {kapsam}
      {canShiftEdit&&shIssues.length>0&&<div style={{...S.lawBox,marginBottom:12,borderColor:C.orange+"55",background:"rgba(181,71,8,0.06)"}}>
        <div style={{fontSize:14,fontWeight:800,color:C.orange,marginBottom:2}}>⚠ Çizelgede {shIssues.length} uyarı (30 gün)</div>
        {shIssues.slice(0,3).map((x,i)=>(<button key={i} style={{display:"block",width:"100%",textAlign:"left",border:"none",background:"none",fontFamily:"inherit",fontSize:14,color:C.text,padding:"8px 0",minHeight:40,cursor:"pointer"}}
          onClick={()=>setShDay(x.d)}><b style={{color:C.orange}}>{fDS(x.d)}</b> · {x.mesaj}</button>))}
        {shIssues.length>3&&<div style={{fontSize:13,color:C.dim,marginTop:2}}>+{shIssues.length-3} uyarı daha</div>}
      </div>}
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
        <button onClick={()=>setShDay(shAddDays(gun,-1))} style={{background:C.accentD,border:"none",color:C.accent,width:40,height:40,borderRadius:10,cursor:"pointer",fontSize:18,fontWeight:700,WebkitAppearance:"none"}}>&#8249;</button>
        <div style={{textAlign:"center",cursor:"pointer"}} onClick={()=>setShDay(today)}>
          <div style={{fontSize:16,fontWeight:700}}>{fDS(gun)} · {gunAdi}</div>
          <div style={{fontSize:10,color:gun===today?C.accent:C.dim,marginTop:2}}>{gun===today?"bugün":"bugüne dön"}</div>
        </div>
        <button onClick={()=>setShDay(shAddDays(gun,1))} style={{background:C.accentD,border:"none",color:C.accent,width:40,height:40,borderRadius:10,cursor:"pointer",fontSize:18,fontWeight:700,WebkitAppearance:"none"}}>&#8250;</button>
      </div>
      {ayBandi(gun.slice(0,7)+"-01")}
      {liste.length===0?<div style={{...S.crd,padding:18,textAlign:"center",fontSize:13,color:C.dim}}>Bu tarih için çizelge yok</div>
        :<>{["night","weekend_day"].map(nobet)}{blok("day")}
          {izinli.length>0&&<div style={{...S.lawBox,borderColor:C.red+"33"}}>
            <div style={{fontSize:14,fontWeight:700,color:C.red,marginBottom:4}}>🌴 İzinli / vardiyası devredilen</div>
            {izinli.map(s=><div key={s.id} style={{fontSize:13,color:C.dim,padding:"2px 0"}}>{getU(s.personnel_id)?.full_name||"—"}: {s.source==="manual"?(s.note||"vardiyası devredildi"):"yıllık izin"+(s.note?" · "+s.note:"")}</div>)}
          </div>}
          {canShiftEdit&&<NobetGecmis T={aylikT} isim={id=>getU(id)?.full_name||"—"} tik={nbTik} onDegisti={()=>{fetchShifts();fetchAttendance();}}/>}
          <div style={{fontSize:12,color:C.dim,textAlign:"center",marginTop:10}}>
            Nöbet izni, tatil ve resmî tatildekiler burada görünmez.
          </div></>}
    </div>);
  };

  const renderCalendar=()=>{
    if(calTab==="shift")return(<div><div style={S.sec}><span>📅</span> Takvim</div>{shTabBar()}{renderShift()}</div>);
    const dim=daysInMonth(calY,calM),fd=firstDay(calY,calM),isSel=calMode!=="view";
    const myLvs=leavesState.filter(l=>l.personnel_id===profile.id&&l.status!=="rejected");
    const allLvs=isPerso?myLvs:bLeaves.filter(l=>l.status!=="rejected");
    const myLvDates={};myLvs.forEach(l=>(Array.isArray(l.dates)?l.dates:[]).forEach(d=>{myLvDates[d]={status:l.status,id:l.id};}));
    const lvDates={};allLvs.forEach(l=>(Array.isArray(l.dates)?l.dates:[]).forEach(d=>{lvDates[d]={status:l.status,id:l.id};}));
    const dayLeaves={};allLvs.forEach(l=>(Array.isArray(l.dates)?l.dates:[]).forEach(d=>{(dayLeaves[d]=dayLeaves[d]||[]).push(l);}));
    const dayNobet={};nobetState.forEach(n=>{const k=(n.nobet_date||"").slice(0,10);(dayNobet[k]=dayNobet[k]||[]).push(n);});
    const avD=myRemDays(profile.id),today=todayStr();
    function tog(d){if(!isSel)return;const ds=dateStr(calY,calM,d);if(myLvDates[ds]&&(!calModId||myLvDates[ds].id!==calModId)){setToast("Bu tarihte zaten izniniz var");return;}setCalSel(p=>p.includes(ds)?p.filter(x=>x!==ds):[...p,ds].sort());}
    function prev(){calM===0?(setCalY(calY-1),setCalM(11)):setCalM(calM-1);}
    function next(){calM===11?(setCalY(calY+1),setCalM(0)):setCalM(calM+1);}
    const cells=[];for(let i=0;i<fd;i++)cells.push(<div key={`e${i}`}/>);
    for(let d=1;d<=dim;d++){
      const ds=dateStr(calY,calM,d),isSeld=calSel.includes(ds),lv=lvDates[ds],isToday=ds===today,hol=isHoliday(ds);
      const cnt=(dayLeaves[ds]||[]).length,nbCnt=(dayNobet[ds]||[]).length;
      let bg="transparent",clr=C.text,brd="2px solid transparent";
      if(isSeld){bg=C.accent;clr="#fff";brd=`2px solid ${C.accentL}`;}
      else if(hol&&!lv){bg="rgba(192,38,45,0.08)";clr=C.red;}
      else if(lv){bg=lv.status==="approved"?C.greenD:C.orangeD;clr=lv.status==="approved"?C.green:C.orange;}
      else if(isToday)brd=`2px solid ${C.accent}`;
      const canOpen=!isPerso&&(cnt>0||nbCnt>0);
      cells.push(<div key={d} onClick={()=>{if(isSel){tog(d);}else if(canOpen){setSelDay(ds);}}} style={{width:"100%",paddingTop:"100%",borderRadius:10,background:bg,border:brd,position:"relative",cursor:(isSel||canOpen)?"pointer":"default"}}><div style={{position:"absolute",top:0,left:0,width:"100%",height:"100%",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center"}}><div style={{fontSize:14,fontWeight:isToday||isSeld?700:500,color:clr}}>{d}</div>{!isPerso&&!isSeld&&cnt>0?<div style={{fontSize:9,fontWeight:800,color:C.teal,lineHeight:1,marginTop:1}}>🌴{cnt}</div>:hol&&!isSeld?<div style={{width:5,height:5,borderRadius:"50%",background:C.red,marginTop:1}}/>:lv&&!isSeld?<div style={{width:4,height:4,borderRadius:"50%",background:lv.status==="approved"?C.green:C.orange,marginTop:2}}/>:null}{!isPerso&&!isSeld&&nbCnt>0?<div style={{position:"absolute",top:2,right:3,fontSize:8,fontWeight:800,color:C.blue}}>N</div>:null}</div></div>);
    }
    const needH=calSel.length*8,currentRH=myRemHours(profile.id),willDebt=needH>0&&currentRH<needH,debtAmt=willDebt?Math.round((needH-currentRH)/8*10)/10:0;
    return(<div>
      <div style={S.sec}><span>📅</span> Takvim</div>
      {shTabBar()}
      {/* Leave source toggle */}
      <div style={{display:"flex",gap:6,marginBottom:12}}>
        <button style={{flex:1,padding:"10px",borderRadius:10,border:"2px solid "+(leaveSource==="overtime"?C.accent:C.border),background:leaveSource==="overtime"?C.accentD:"transparent",color:leaveSource==="overtime"?C.accent:C.muted,fontWeight:700,fontSize:13,cursor:"pointer"}} onClick={()=>{setLeaveSource("overtime");setCalMode("view");setCalSel([]);setHourlyMode(false);}}>⏱ Mesai İzni</button>
        <button style={{flex:1,padding:"10px",borderRadius:10,border:"2px solid "+(leaveSource==="annual"?C.teal:C.border),background:leaveSource==="annual"?C.tealD:"transparent",color:leaveSource==="annual"?C.teal:C.muted,fontWeight:700,fontSize:13,cursor:"pointer"}} onClick={()=>{setLeaveSource("annual");setCalMode("view");setCalSel([]);setHourlyMode(false);}}>🌴 Yıllık İzin</button>
      </div>
      {/* Balance display */}
      {leaveSource==="overtime"?
        <div style={{...S.lawBox,marginBottom:12,borderColor:C.accent+"44"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div><div style={{fontSize:12,fontWeight:700,color:C.accent}}>⏱ Mesai İzin Hakkı</div><div style={{fontSize:10,color:C.dim}}>Fazla mesaiden kazanılan</div></div>
            <div style={{textAlign:"right"}}><div style={{fontSize:20,fontWeight:800,color:avD>=0?C.green:C.red}}>{avD}<span style={UN}>gün</span></div><div style={{fontSize:9,color:C.dim}}>{myRemHours(profile.id)} sa kalan</div></div>
          </div>
        </div>
      :<div style={{...S.lawBox,marginBottom:12,borderColor:C.teal+"44"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div><div style={{fontSize:12,fontWeight:700,color:C.teal}}>🌴 Yıllık İzin Hakkı</div><div style={{fontSize:10,color:C.dim}}>Toplam: {myAnnualDays()} gün</div></div>
            <div style={{textAlign:"right"}}>
              <div style={{fontSize:20,fontWeight:800,color:myAnnualRemaining()>0?C.green:C.red}}>{myAnnualRemaining()}<span style={UN}>gün</span></div>
              <div style={{fontSize:9,color:C.dim}}>{myAnnualUsed()} gün kullanıldı</div>
            </div>
          </div>
          <div style={{height:6,borderRadius:3,background:C.bg,overflow:"hidden",marginTop:8}}>
            <div style={{height:"100%",borderRadius:3,width:Math.min(100,Math.round((myAnnualUsed()/Math.max(myAnnualDays(),1))*100))+"%",background:myAnnualRemaining()<=2?C.red:myAnnualRemaining()<=5?C.orange:C.teal}}/>
          </div>
        </div>
      }
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
        <button onClick={prev} style={{background:C.accentD,border:"none",color:C.accent,width:40,height:40,borderRadius:10,cursor:"pointer",fontSize:18,fontWeight:700,WebkitAppearance:"none"}}>&#8249;</button>
        <div style={{textAlign:"center"}}><div style={{fontSize:17,fontWeight:700}}>{MONTHS[calM]} {calY}</div>{isPerso&&<div style={{fontSize:11,color:avD>0?C.green:avD<0?C.red:C.muted,marginTop:2}}>{avD<0?`Borc: ${Math.abs(avD)} gun`:`Kalan: ${avD} gun`}</div>}</div>
        <button onClick={next} style={{background:C.accentD,border:"none",color:C.accent,width:40,height:40,borderRadius:10,cursor:"pointer",fontSize:18,fontWeight:700,WebkitAppearance:"none"}}>&#8250;</button>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:4,marginBottom:4}}>{DAYS_TR.map(d=><div key={d} style={{textAlign:"center",fontSize:11,color:C.muted,fontWeight:600,padding:"4px 0"}}>{d}</div>)}</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:4}}>{cells}</div>
      {!isPerso&&<div style={{fontSize:10,color:C.dim,marginTop:8,textAlign:"center"}}>🌴 sayı = o gün izinli · <span style={{color:C.blue,fontWeight:700}}>N</span> = nöbet · güne dokun → kim izinde/nöbette</div>}
      {(()=>{const monthHols=Object.entries(HOLIDAYS).filter(([d])=>{const[y,m]=d.split("-");return Number(y)===calY&&Number(m)===calM+1;});return monthHols.length>0?<div style={{marginTop:10,padding:"8px 10px",background:"rgba(192,38,45,0.06)",borderRadius:8,border:`1px solid ${C.red}22`}}><div style={{fontSize:11,fontWeight:700,color:C.red,marginBottom:4}}>🔴 Resmi Tatiller</div>{monthHols.map(([d,name])=><div key={d} style={{fontSize:11,color:C.dim,padding:"2px 0"}}>{fDS(d)} — <span style={{color:C.red}}>{name}</span></div>)}</div>:null;})()}
      {isSel&&calSel.length>0&&<div style={{...S.lawBox,marginTop:12}}>
        <div style={{fontSize:13,fontWeight:700,marginBottom:8}}>{leaveSource==="annual"?"🌴":"📅"} Seçilen ({calSel.length} gun)</div>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{calSel.sort().map(d=><div key={d} onClick={()=>setCalSel(p=>p.filter(x=>x!==d))} style={{...S.tag(leaveSource==="annual"?C.tealD:C.accentD,leaveSource==="annual"?C.teal:C.accent),cursor:"pointer",padding:"4px 10px"}}>{fDS(d)} ✕</div>)}</div>
        <div style={S.dv}/>
        {leaveSource==="annual"?
          <div style={{display:"flex",justifyContent:"space-between"}}>
            <div><div style={{fontSize:11,color:C.dim}}>Kullanılacak</div><div style={{fontSize:18,fontWeight:800,color:C.teal}}>{calSel.length}<span style={UN}>gün</span></div></div>
            <div style={{textAlign:"right"}}><div style={{fontSize:11,color:C.dim}}>Kalan Yıllık İzin</div><div style={{fontSize:18,fontWeight:800,color:myAnnualRemaining()-calSel.length>=0?C.green:C.red}}>{myAnnualRemaining()-calSel.length}<span style={UN}>gün</span></div></div>
          </div>
        :<>
          <div style={{display:"flex",justifyContent:"space-between"}}><div><div style={{fontSize:11,color:C.dim}}>Kullanılacak</div><div style={{fontSize:18,fontWeight:800,color:C.purple}}>{needH}<span style={UN}>sa</span></div></div><div style={{textAlign:"right"}}><div style={{fontSize:11,color:C.dim}}>Kalan Hak</div><div style={{fontSize:18,fontWeight:800,color:avD>=0?C.green:C.red}}>{avD}<span style={UN}>gün</span></div></div></div>
          {willDebt&&<><div style={{marginTop:8,background:C.redD,borderRadius:8,padding:"6px 10px",textAlign:"center"}}><span style={{fontSize:12,color:C.red,fontWeight:700}}>⚠ {debtAmt} gün borçlanma olacak</span></div><div style={{marginTop:10}}><div style={{...S.lbl,color:C.red}}>📝 Fazla izin sebebi (zorunlu)</div><textarea style={{...S.ta,borderColor:`${C.red}66`,minHeight:60}} placeholder="Neden fazla izin istiyorsunuz?" value={leaveReason} onChange={e=>setLeaveReason(e.target.value)}/></div></>}
        </>}
        {!willDebt&&calMode==="select"&&<div style={{marginTop:10}}><div style={S.lbl}>📝 İzin sebebi (isteğe bağlı)</div><textarea style={{...S.ta,minHeight:50}} placeholder={leaveSource==="annual"?"Yıllık izin sebebiniz...":"İzin sebebiniz..."} value={leaveReason} onChange={e=>setLeaveReason(e.target.value)}/></div>}

      </div>}
      {isSel&&<div>
        {calMode==="select"&&docUploadRow()}
        {calMode==="select"&&leaveSource==="annual"&&<button style={S.btn(C.teal)} onClick={submitLeaveReq} disabled={submitting}>{submitting?"Gönderiliyor...":`🌴 Yıllık İzin Gönder (${calSel.length} gün)`}</button>}
        {calMode==="select"&&leaveSource==="overtime"&&<button style={S.btn(willDebt?C.orange:C.teal)} onClick={submitLeaveReq} disabled={submitting}>{submitting?"Gönderiliyor...":willDebt?`⚠ Borçlanarak İzin Gönder (${calSel.length} gun)`:`📅 Onaya Gönder (${calSel.length} gun)`}</button>}
        {calMode==="modify"&&<button style={S.btn(C.orange)} onClick={modifyLeave} disabled={submitting}>{submitting?"...":"📅 Tarihleri Değiştir"}</button>}
        <button style={S.btn(C.border,C.text)} onClick={()=>{setCalMode("view");setCalSel([]);setCalModId(null);setLeaveReason("");}}>İptal</button>
      </div>}
      {!isSel&&!hourlyMode&&leaveSource==="overtime"&&<div style={{display:"flex",gap:8}}>
        <button style={{...S.btn(C.teal),flex:1}} onClick={()=>{setCalMode("select");setCalSel([]);setLeaveReason("");}}>📅 Günlük İzin</button>
        <button style={{...S.btn(C.blueD,C.blue),flex:1}} onClick={()=>{setHourlyMode(true);setHourlyForm({date:todayStr(),startTime:"",endTime:"",reason:""});}}>🕐 Saatlik İzin</button>
      </div>}
      {!isSel&&!hourlyMode&&leaveSource==="annual"&&<div>
        <button style={S.btn(C.teal)} onClick={()=>{setCalMode("select");setCalSel([]);setLeaveReason("");}}>🌴 Yıllık İzin Talep Et</button>
      </div>}
      {hourlyMode&&<div style={{...S.lawBox,marginTop:12}}>
        <div style={{fontSize:15,fontWeight:700,marginBottom:12,display:"flex",alignItems:"center",gap:8}}>🕐 Saatlik İzin Talebi</div>
        <div style={S.lbl}>Tarih</div>
        <div style={S.fInp} onClick={()=>setShowHourlyDatePicker(true)}><span style={{color:hourlyForm.date?C.text:C.muted}}>{hourlyForm.date?fD(hourlyForm.date):"Tarih seçin..."}</span><span style={{fontSize:18}}>📅</span></div>
        <div style={{display:"flex",gap:10}}>
          <div style={{flex:1}}><div style={S.lbl}>Çıkış Saati</div><div style={S.fInp} onClick={()=>setShowHourlyStartTP(true)}><span style={{color:hourlyForm.startTime?C.text:C.muted}}>{hourlyForm.startTime||"Saat"}</span><span>🕐</span></div></div>
          <div style={{flex:1}}><div style={S.lbl}>Dönüş Saati</div><div style={S.fInp} onClick={()=>setShowHourlyEndTP(true)}><span style={{color:hourlyForm.endTime?C.text:C.muted}}>{hourlyForm.endTime||"Saat"}</span><span>🕐</span></div></div>
        </div>
        {hourlyForm.startTime&&hourlyForm.endTime&&(()=>{const[sh,sm]=hourlyForm.startTime.split(":").map(Number);const[eh,em]=hourlyForm.endTime.split(":").map(Number);const mins=(eh*60+em)-(sh*60+sm);const hrs=mins>0?Math.round(mins/60*10)/10:0;return hrs>0?<div style={{background:C.accentD,borderRadius:8,padding:"8px 12px",marginBottom:10,textAlign:"center"}}><span style={{fontSize:16,fontWeight:800,color:C.accent}}>{hrs} saat</span><span style={{color:C.dim,fontSize:12}}> izin kullanılacak</span></div>:null;})()}
        <div style={S.lbl}>📝 Sebep (zorunlu, min 10 karakter)</div>
        <textarea style={S.ta} placeholder="İzin sebebinizi yazın..." value={hourlyForm.reason} onChange={e=>setHourlyForm(p=>({...p,reason:e.target.value}))}/>
        <div style={{fontSize:11,color:hourlyForm.reason.length>=10?C.green:C.muted,marginTop:-6,marginBottom:10,textAlign:"right"}}>{hourlyForm.reason.length}/10</div>

        {docUploadRow()}
        <button style={S.btn(C.blue)} onClick={submitHourlyLeave} disabled={submitting}>{submitting?"Gönderiliyor...":"🕐 Saatlik İzin Gönder"}</button>
        <button style={S.btn(C.border,C.text)} onClick={()=>{setHourlyMode(false);}}>İptal</button>
      </div>}
      {!isSel&&<div style={{marginTop:16}}>
        {(()=>{
          const today=todayStr();
          const allLeaves=(isPerso?leavesState.filter(l=>l.personnel_id===profile.id):bLeaves).filter(l=>l.status!=="rejected");
          // Future: at least one date >= today OR status is pending
          const future=allLeaves.filter(l=>{
            const dates=Array.isArray(l.dates)?l.dates:[];
            const isPending=["pending_chef","pending_manager"].includes(l.status);
            const hasFuture=dates.some(d=>d>=today);
            const isHourly=l.leave_type==="hourly";
            if(isHourly){return (dates[0]||"")>=today||isPending;}
            return hasFuture||isPending;
          });
          // Past: all dates < today AND approved/used
          const past=allLeaves.filter(l=>{
            const dates=Array.isArray(l.dates)?l.dates:[];
            const isPending=["pending_chef","pending_manager"].includes(l.status);
            const isHourly=l.leave_type==="hourly";
            if(isPending)return false;
            if(isHourly)return (dates[0]||"")<today;
            return dates.length>0&&dates.every(d=>d<today);
          });
          // Group past by person
          const pastByPerson={};
          past.forEach(l=>{const pid=l.personnel_id;if(!pastByPerson[pid])pastByPerson[pid]=[];pastByPerson[pid].push(l);});
          return(<>
            <div style={S.sec}><span>🏖</span> İzin Talepleri {future.length>0&&<span style={{color:C.orange,fontSize:12}}>({future.length})</span>}</div>
            {future.length===0&&<div style={S.emp}>Bekleyen veya gelecek izin yok</div>}
            {future.map(l=>{const p=getU(l.personnel_id);const dates=Array.isArray(l.dates)?l.dates:[];const isHourly=l.leave_type==="hourly";return(<div key={l.id} style={S.crd} onClick={()=>setSelLV(l)}><div style={{display:"flex",justifyContent:"space-between",alignItems:"start"}}><div>{!isPerso&&<div style={{fontSize:13,fontWeight:600,marginBottom:4}}>{p?.full_name}</div>}{isHourly?<div><div style={{...S.tag(C.blueD,C.blue),marginBottom:4}}>🕐 Saatlik İzin</div><div style={{fontSize:12,color:C.text}}>{fDS(dates[0])} • {l.leave_start_time?.slice(0,5)}-{l.leave_end_time?.slice(0,5)}</div></div>:<div style={{display:"flex",flexWrap:"wrap",gap:4}}>{dates.map(d=><span key={d} style={S.tag(l.status==="approved"?C.greenD:C.orangeD,l.status==="approved"?C.green:C.orange)}>{fDS(d)}</span>)}</div>}{l.reason&&<div style={{fontSize:10,color:/borç|borc/.test(l.reason)?C.red:C.dim,marginTop:4}}>{l.reason.length>50?l.reason.slice(0,50)+"...":l.reason}</div>}</div><div style={{textAlign:"right"}}><div style={{fontSize:16,fontWeight:700}}>{isHourly?l.total_hours+" sa":dates.length+" gün"}</div><div style={S.tag(sColor(l.status)+"22",sColor(l.status))}>{sIcon(l.status)}</div>{l.leave_doc_url&&<div style={{fontSize:10,color:C.green,marginTop:2}}>📄</div>}</div></div>{!isHourly&&(isPerso||isAdmin)&&l.status!=="approved"&&(isAdmin||(l.status!=="rejected"&&!String(l.reason||"").includes("[Sözlü izin]")))&&<button style={{...S.btnS(C.orangeD,C.orange),marginTop:8,fontSize:11}} onClick={e=>{e.stopPropagation();startModLV(l);}}>🔄 Tarihleri Değiştir</button>}</div>);})}

            {past.length>0&&(()=>{
              const yil=String(new Date().getFullYear());
              const pastY=past.filter(l=>{const d=Array.isArray(l.dates)?l.dates:[];return d.some(x=>String(x).startsWith(yil));});
              const byP={};pastY.forEach(l=>{(byP[l.personnel_id]=byP[l.personnel_id]||[]).push(l);});
              const ids=Object.keys(byP).sort((x,y)=>(getU(x)?.full_name||"").localeCompare(getU(y)?.full_name||"","tr"));
              if(!ids.length)return null;
              const dOf=l=>(Array.isArray(l.dates)?l.dates:[]).filter(x=>String(x).startsWith(yil)).sort();
              const dTxt=d=>{if(d.length<2)return fDS(d[0]);const ardisik=d.every((x,i)=>i===0||shAddDays(d[i-1],1)===x);return ardisik?`${fDS(d[0])} – ${fDS(d[d.length-1])}`:d.map(fDS).join(", ");};
              const firstD=l=>dOf(l)[0]||"";
              const cell={fontSize:12,color:C.dim,padding:"6px 0"};
              const val={fontSize:14,fontWeight:700,padding:"6px 0",textAlign:"right",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"};
              const grp=(title,list,clr)=>list.length?<div style={{marginBottom:10}}>
                <div style={{fontSize:12,fontWeight:700,color:clr,letterSpacing:"0.02em",marginBottom:6}}>{title}</div>
                {list.sort((x,y)=>firstD(y).localeCompare(firstD(x))).map(l=>{const d=dOf(l);const hr=l.leave_type==="hourly";const rs=lvReasonTxt(l.reason);return(
                  <div key={l.id} onClick={()=>setSelLV(l)} style={{background:C.bg,borderRadius:10,padding:"8px 10px",marginBottom:6,border:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",gap:8,cursor:"pointer"}}>
                    <div style={{minWidth:0}}>
                      <div style={{fontSize:13,fontWeight:600}}>{hr?`${fDS(d[0])} · ${l.leave_start_time?.slice(0,5)||""}–${l.leave_end_time?.slice(0,5)||""}`:dTxt(d)}</div>
                      {rs&&<div style={{fontSize:12,color:/borç|borc/.test(l.reason||"")?C.red:C.dim,marginTop:2}}>{rs.length>70?rs.slice(0,70)+"…":rs}</div>}
                    </div>
                    <div style={{fontSize:14,fontWeight:700,whiteSpace:"nowrap"}}>{hr?`${fNum(l.total_hours)} sa`:`${d.length} gün`}</div>
                  </div>);})}
              </div>:null;
              return(<>
                <div style={{...S.sec,marginTop:20}}><span>✅</span> Kullanılan izinler ({yil}) <span style={{color:C.muted,fontSize:12,fontWeight:600}}>{ids.length} kişi</span></div>
                <div style={{fontSize:12,color:C.dim,marginTop:-6,marginBottom:10}}>Kullanılan: bu yıl geçmiş tarihli onaylı izinler. Kalan: bekleyen ve ileri tarihli izinler de düşülmüş bakiye; eksi değer borçtur.</div>
                {ids.map(pid=>{
                  const p=getU(pid);const ls=byP[pid];
                  const ann=ls.filter(isAnnualLeave),otD=ls.filter(l=>isOTLeave(l)&&l.leave_type!=="hourly"),otH=ls.filter(l=>isOTLeave(l)&&l.leave_type==="hourly");
                  const annD=ann.reduce((t,l)=>t+dOf(l).length,0),otDays=otD.reduce((t,l)=>t+dOf(l).length,0),otHrs=otH.reduce((t,l)=>t+Number(l.total_hours||0),0);
                  const annRem=isPerso?myAnnualRemaining():annualRemaining(pid);
                  const remH=isPerso?myRemHours(pid):remHours(pid);
                  const isExpanded=expandedPast===pid;
                  const otUsedTxt=[otDays>0?`${otDays} gün`:null,otHrs>0?`${fNum(otHrs)} sa`:null].filter(Boolean).join(" + ")||"—";
                  return(<div key={pid} style={{...S.crd,cursor:"pointer"}} onClick={()=>setExpandedPast(isExpanded?null:pid)}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
                      <div style={{display:"flex",alignItems:"center",gap:10,minWidth:0}}>
                        <div style={S.av(C.greenD,36)}>{ini(p?.full_name||"?")}</div>
                        <div style={{minWidth:0}}><div style={{fontSize:15,fontWeight:600}}>{p?.full_name||"—"}</div><div style={{fontSize:12,color:C.dim}}>{p?.role||""}</div></div>
                      </div>
                      <div aria-hidden="true" style={{color:C.muted,transition:"transform 0.2s",transform:isExpanded?"rotate(90deg)":"none"}}><Ico n="chev" s={20}/></div>
                    </div>
                    <div style={{display:"grid",gridTemplateColumns:"1fr auto auto",columnGap:16,marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:4}}>
                      <div style={{...cell,fontWeight:600,fontSize:11,color:C.muted}}></div><div style={{...cell,fontWeight:600,fontSize:11,color:C.muted,textAlign:"right"}}>KULLANILAN</div><div style={{...cell,fontWeight:600,fontSize:11,color:C.muted,textAlign:"right"}}>KALAN</div>
                      <div style={cell}>Yıllık izin</div><div style={val}>{annD} gün</div><div style={{...val,color:annRem<0?C.red:C.text}}>{annRem} gün</div>
                      <div style={cell}>Mesai izni</div><div style={val}>{otUsedTxt}</div><div style={{...val,color:remH<0?C.red:C.green}}>{fNum(remH/8)} gün<span style={{display:"block",fontSize:11,fontWeight:600,color:C.muted}}>{fNum(remH)} sa</span></div>
                    </div>
                    {isExpanded&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:10}} onClick={e=>e.stopPropagation()}>
                      {grp("YILLIK İZİN",ann,C.teal)}
                      {grp("MESAİ İZNİ · GÜNLÜK",otD,C.accent)}
                      {grp("MESAİ İZNİ · SAATLİK",otH,C.blue)}
                    </div>}
                  </div>);
                })}
              </>);
            })()}
          </>);
        })()}
      </div>}
    </div>);
  };

  // Mesai detayında ücret kutusu: ödenmişse bilgi (+ admin geri alır), değilse admin işaretler
  const renderOTPayBox=(o)=>{
    const paid=Number(o.paid_hours)>0;
    if(!paid&&!(isAdmin&&o.status==="approved"))return null;
    const ben=otPayOne.id===o.id;const h=ben?otPayOne.h:String(o.hours);const nt=ben?otPayOne.note:"";
    const hv=Number(String(h).replace(",","."));const ok=hv>0&&hv<=Number(o.hours);
    return(<div style={{background:paid?C.greenD:C.bg,border:`1px solid ${paid?C.green+"55":C.border}`,borderRadius:10,padding:12,marginBottom:12}}>
      <div style={{fontSize:13,fontWeight:700,color:paid?C.green:C.text,marginBottom:6}}>💵 Mesai ücreti</div>
      {paid?<>
        <div style={{fontSize:12,color:C.text}}>{o.paid_hours} sa ücret olarak ödendi → izin hakkından {o.paid_leave_hours} sa düşüldü</div>
        <div style={{fontSize:11,color:C.dim,marginTop:2}}>{o.paid_at?new Date(o.paid_at).toLocaleDateString("tr-TR"):""}{o.paid_note?` · ${o.paid_note}`:""}{getU(o.paid_by)?` · ${getU(o.paid_by).full_name}`:""}</div>
        {isAdmin&&<button style={{...S.btnS(C.card,C.orange),marginTop:8}} disabled={submitting} onClick={()=>otUnpayAsk===o.id?otUnpay(o):setOtUnpayAsk(o.id)}>{otUnpayAsk===o.id?"Emin misin? Personele bildirim gider — geri al":"↩ Ödemeyi geri al"}</button>}
      </>:<>
        <div style={{fontSize:11,color:C.dim,marginBottom:8}}>Bordroda ücreti ödendiyse işaretle: ödenen saatin izin karşılığı bakiyeden düşülür, personele bildirim gider.</div>
        <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8}}>
          <input type="number" inputMode="decimal" step="0.1" min="0.1" max={o.hours} value={h} onChange={e=>setOtPayOne({id:o.id,h:e.target.value,note:nt})} style={{...S.inp,marginBottom:0,width:90,textAlign:"center",borderColor:ok?C.border:C.red}}/>
          <span style={{fontSize:12,color:C.dim}}>/ {o.hours} sa ödendi{ok&&hv<Number(o.hours)?" (kısmi)":""}</span>
        </div>
        <input style={S.inp} placeholder="Not (örn: Ağustos 2026 bordrosu)" value={nt} onChange={e=>setOtPayOne({id:o.id,h,note:e.target.value})}/>
        <button style={{...S.btn(C.green),marginTop:0}} disabled={submitting||!ok} onClick={()=>otPay([{id:o.id,hours:hv}],nt)}>💵 Ücreti ödendi</button>
      </>}
    </div>);
  };

  // ═══ Mesai Ücreti ekranı (admin): ay seç, ödenenleri toplu işaretle ═══
  const renderOtPay=()=>{
    if(!isAdmin)return<div style={S.emp}>Erişim yok</div>;
    const[yy,mm]=otPayMonth.split("-").map(Number);
    const ayAd=`${MONTHS[mm-1]} ${yy}`;
    const kaydir=d=>{setOtPayMonth(ymdOf(new Date(yy,mm-1+d,1)).slice(0,7));setOtPaySel({});setOtPayConfirm(false);};
    const list=bOvertimes.filter(o=>o.status==="approved"&&String(o.work_date||"").startsWith(otPayMonth));
    const byP=new Map();list.forEach(o=>{if(!byP.has(o.personnel_id))byP.set(o.personnel_id,[]);byP.get(o.personnel_id).push(o);});
    const groups=[...byP.entries()].map(([pid,os])=>({pid,u:getU(pid),os:os.slice().sort((a,b)=>String(a.work_date).localeCompare(String(b.work_date)))}))
      .sort((a,b)=>(a.u?.full_name||"").localeCompare(b.u?.full_name||"","tr"));
    const hOf=o=>Number(String(otPaySel[o.id]??"").replace(",","."));
    const lhOf=o=>Math.min(Number(o.leave_hours||0),Math.round(Number(o.leave_hours||0)*hOf(o)/Number(o.hours||1)*10)/10);
    const secOn=o=>otPaySel[o.id]!==undefined&&!(Number(o.paid_hours)>0);
    const secili=list.filter(secOn);
    const hatali=secili.filter(o=>!(hOf(o)>0&&hOf(o)<=Number(o.hours)));
    const topH=Math.round(secili.reduce((t,o)=>t+(hOf(o)||0),0)*10)/10;
    const topLH=Math.round(secili.reduce((t,o)=>t+(lhOf(o)||0),0)*10)/10;
    const odenmis=list.filter(o=>Number(o.paid_hours)>0).length;
    const sec=o=>{setOtPayConfirm(false);setOtPaySel(st=>{const n={...st};if(n[o.id]!==undefined)delete n[o.id];else n[o.id]=String(o.hours);return n;});};
    const secTum=(os,on)=>{setOtPayConfirm(false);setOtPaySel(st=>{const n={...st};os.forEach(o=>{if(on){if(n[o.id]===undefined)n[o.id]=String(o.hours);}else delete n[o.id];});return n;});};
    const etki=groups.map(g=>({...g,d:Math.round(g.os.filter(secOn).reduce((t,o)=>t+(lhOf(o)||0),0)*10)/10,once:remHours(g.pid)})).filter(g=>g.d>0);
    return(<div style={{paddingBottom:secili.length>0?(otPayConfirm?`calc(150px + min(40vh, ${etki.length*22}px))`:180):0}}>
      <button style={S.back} onClick={()=>setPage("otadj")}>&#8592; Mesai artır / düşür</button>
      <div style={S.sec}><span>💵</span> Mesai Ücreti</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:10}}>Bordroda ücreti ödenen mesaileri seç. Ödenen saatin izin karşılığı (×1,5) bakiyeden düşülür, personele bildirim gider. Kısmi ödemede saati düzelt.</div>
      <div style={{...S.crd,cursor:"default",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}>
        <button style={S.btnS(C.bg,C.text)} onClick={()=>kaydir(-1)}>‹</button>
        <div style={{textAlign:"center"}}><div style={{fontSize:15,fontWeight:800}}>{ayAd}</div>
          <div style={{fontSize:11,color:C.dim}}>{curBuildingName} · {list.length} onaylı mesai · {odenmis} ödendi</div></div>
        <button style={S.btnS(C.bg,C.text)} onClick={()=>kaydir(1)}>›</button>
      </div>
      {groups.length===0&&<div style={S.emp}>Bu ay onaylı mesai yok</div>}
      {groups.map(g=>{const acik=g.os.filter(o=>!(Number(o.paid_hours)>0));const hepsi=acik.length>0&&acik.every(secOn);const rH=remHours(g.pid);
        return(<div key={g.pid} style={{...S.crd,cursor:"default"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,marginBottom:4}}>
            <div><div style={{fontSize:14,fontWeight:700}}>{g.u?.full_name||"—"}</div>
              <div style={{fontSize:11,color:rH<0?C.red:C.dim}}>Mesai izni bakiyesi: {rH} sa{rH<0?" (borçlu)":""}</div></div>
            {acik.length>0&&<button style={S.btnS(hepsi?C.accentD:C.bg,hepsi?C.accent:C.dim)} onClick={()=>secTum(acik,!hepsi)}>{hepsi?"Seçimi kaldır":"Tümünü seç"}</button>}
          </div>
          {g.os.map(o=>{const paid=Number(o.paid_hours)>0;const on=otPaySel[o.id]!==undefined;const iyi=hOf(o)>0&&hOf(o)<=Number(o.hours);
            return(<div key={o.id} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 0",borderTop:`1px solid ${C.border}`}}>
              {paid?<div style={{width:22,textAlign:"center"}}>💵</div>
                :<input type="checkbox" checked={on&&!paid} onChange={()=>sec(o)} style={{width:22,height:22,accentColor:C.accent,flexShrink:0}}/>}
              <div style={{flex:1,minWidth:0,cursor:paid?"default":"pointer"}} onClick={()=>{if(!paid)sec(o);}}>
                <div style={{fontSize:13,fontWeight:600}}>{fD(o.work_date)} <span style={{fontSize:11,color:C.dim,fontWeight:400}}>{o.start_time?.slice(0,5)}→{o.end_time?.slice(0,5)}</span></div>
                <div style={{fontSize:11,color:paid?C.green:C.dim}}>{paid?`${o.paid_hours}/${o.hours} sa ödendi · izinden ${o.paid_leave_hours} sa düştü${o.paid_note?" · "+o.paid_note:""}`:`${o.hours} sa mesai → ${o.leave_hours} sa izin`}</div>
              </div>
              {paid?<button style={S.btnS(C.bg,C.orange)} disabled={submitting} onClick={()=>otUnpayAsk===o.id?otUnpay(o):setOtUnpayAsk(o.id)}>{otUnpayAsk===o.id?"Emin misin? Geri al":"Geri al"}</button>
                :on&&<input type="number" inputMode="decimal" step="0.1" min="0.1" max={o.hours} value={otPaySel[o.id]} onChange={e=>{const v=e.target.value;setOtPaySel(st=>({...st,[o.id]:v}));setOtPayConfirm(false);}}
                  style={{...S.inp,marginBottom:0,width:72,padding:"8px 6px",textAlign:"center",borderColor:iyi?C.border:C.red}}/>}
            </div>);})}
        </div>);})}
      {secili.length>0&&<div style={{position:"fixed",left:0,right:0,bottom:"calc(64px + env(safe-area-inset-bottom,0px))",zIndex:90,display:"flex",justifyContent:"center",pointerEvents:"none"}}>
        <div style={{width:"100%",maxWidth:480,padding:"0 10px",boxSizing:"border-box",pointerEvents:"auto"}}>
          <div style={{background:C.card,border:`1px solid ${C.accent}66`,borderRadius:14,padding:12,boxShadow:"0 -8px 24px rgba(16,24,40,0.12)"}}>
            {!otPayConfirm?<>
              <div style={{fontSize:13,fontWeight:700}}>{secili.length} kayıt · {topH} sa mesai → izin hakkından {topLH} sa düşülecek</div>
              <input style={{...S.inp,marginTop:8,marginBottom:8}} placeholder={`Not (boş kalırsa: ${ayAd} bordrosu)`} value={otPayNote} onChange={e=>setOtPayNote(e.target.value)}/>
              <div style={{display:"flex",gap:8}}>
                <button style={{...S.btn(C.border,C.text),flex:1,marginTop:0}} onClick={()=>{setOtPaySel({});setOtPayConfirm(false);}}>Temizle</button>
                <button style={{...S.btn(hatali.length>0?C.redD:C.green,hatali.length>0?C.red:"#fff"),flex:2,marginTop:0}} disabled={hatali.length>0} onClick={()=>setOtPayConfirm(true)}>{hatali.length>0?"⚠ Saatleri düzelt":"Devam →"}</button>
              </div>
            </>:<>
              <div style={{fontSize:13,fontWeight:800,marginBottom:6}}>Bakiyelere etkisi · {secili.length} kayıt, {topH} sa</div>
              <div style={{maxHeight:"40"+VH,overflowY:"auto"}}>{etki.map(g=>{const sonra=Math.round((g.once-g.d)*10)/10;return(<div key={g.pid} style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:12,padding:"3px 0"}}>
                <span>{g.u?.full_name||"—"}</span><span style={{color:sonra<0?C.red:C.text,fontWeight:600}}>{g.once} → {sonra} sa{sonra<0?" (borçlu)":""}</span></div>);})}</div>
              <div style={{display:"flex",gap:8,marginTop:10}}>
                <button style={{...S.btn(C.border,C.text),flex:1,marginTop:0}} onClick={()=>setOtPayConfirm(false)}>Geri</button>
                <button style={{...S.btn(C.green),flex:2,marginTop:0}} disabled={submitting} onClick={()=>otPay(secili.map(o=>({id:o.id,hours:hOf(o)})),otPayNote.trim()||`${ayAd} bordrosu`)}>{submitting?"İşleniyor...":"💵 Ücreti ödendi olarak işaretle"}</button>
              </div>
            </>}
          </div>
        </div>
      </div>}
    </div>);
  };

  // Düzeltme satırı: tarih, neden, saat; yönetici geri alabilir
  const adjSatir=(a,geri)=>{const ms=Number(a.mesai_saat||0),iz=Number(a.izin_saat||0),im=x=>(x<0?"−":"+")+fNum(Math.abs(x));const by=getU(a.created_by);
    return(<div key={a.id} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",borderTop:`1px solid ${C.border}`,opacity:a.geri_at?0.6:1}}>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:13,fontWeight:600,textDecoration:a.geri_at?"line-through":"none"}}>{a.tur==="odendi"?"💵 ":""}{a.neden}</div>
        <div style={{fontSize:11,color:C.dim}}>{fDS(ymdOf(new Date(a.created_at)))}{by?` · ${by.full_name}`:""}{a.geri_at?` · geri alındı ${fDS(ymdOf(new Date(a.geri_at)))}`:""}</div>
      </div>
      <div style={{textAlign:"right",whiteSpace:"nowrap",textDecoration:a.geri_at?"line-through":"none"}}>
        {ms!==0&&<div style={{fontSize:14,fontWeight:800,color:ms<0?C.red:C.green}}>{im(ms)} sa mesai</div>}
        <div style={{fontSize:ms!==0?11:14,fontWeight:ms!==0?600:800,color:ms!==0?C.dim:iz<0?C.red:C.green}}>{im(iz)} sa izin</div>
      </div>
      {geri&&!a.geri_at&&<button style={{...S.btnS(adjAsk===a.id?C.orange:C.bg,adjAsk===a.id?"#fff":C.orange),minHeight:44}} disabled={submitting} onClick={()=>adjGeri(a)}>{adjAsk===a.id?"Emin misin?":"Geri al"}</button>}
    </div>);};

  // Mesai artır / düşür: kişi listesi (admin)
  const renderAdj=()=>{
    if(!isAdmin)return<div style={S.emp}>Erişim yok</div>;
    const list=bProfiles.filter(u=>u.active&&!["admin","amir"].includes(u.user_role)).sort((a,b)=>(a.full_name||"").localeCompare(b.full_name||"","tr"));
    return(<div>
      <button style={S.back} onClick={()=>setPage("admin")}>&#8592; Yönetim</button>
      <div style={S.sec}>⚖️ Mesai artır / düşür</div>
      <div style={{fontSize:13,color:C.dim,marginTop:-6,marginBottom:12}}>Kişiye dokun, saati yaz, kaydet. Sağdaki sayı kalan mesai izni.</div>
      {(adjErr||adjs===null)&&<div style={{...S.errBox,fontSize:13,color:C.red}}>Düzeltmeler yüklenemedi; bakiyeler eksik olabilir. <button style={{...S.btnS(C.card,C.red),marginLeft:6}} onClick={()=>fetchAdjs()}>Tekrar dene</button></div>}
      {list.map((u,i)=>{const r=remHours(u.id);return(
        <button key={u.id} onClick={()=>adjAc(u.id)} style={{...S.crd,width:"100%",fontFamily:"inherit",textAlign:"left",color:C.text,display:"flex",alignItems:"center",gap:12,minHeight:64}}>
          <span style={S.av(getAv(i))}>{ini(u.full_name)}</span>
          <span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:15,fontWeight:600}}>{u.full_name}</span><span style={{display:"block",fontSize:12,color:C.dim}}>{u.role}</span></span>
          <span style={{textAlign:"right",whiteSpace:"nowrap"}}><span style={{display:"block",fontSize:16,fontWeight:800,color:r<0?C.red:C.text}}>{fNum(r)} sa</span><span style={{display:"block",fontSize:11,color:r<0?C.red:C.dim}}>{r<0?"borç":`${fNum(r/8)} gün`}</span></span>
          <span aria-hidden="true" style={{color:C.muted}}><Ico n="chev" s={18}/></span>
        </button>);})}
      {list.length===0&&<div style={S.emp}>Personel yok</div>}
      <button style={{...S.btn(C.card,C.dim),border:`1px solid ${C.border}`,fontSize:13}} onClick={()=>{setOtPaySel({});setOtPayConfirm(false);setPage("otpay");}}>Tek tek kayıt işaretle (💵 Mesai Ücreti)</button>
    </div>);
  };

  const renderAdjSheet=()=>{
    const u=adjKim&&isAdmin?getU(adjKim):null;if(!u||!adjF)return null;
    const once=remHours(u.id),x=adjHesap(adjF),sonra=yuv1(once+(x.ok?x.fark:0)),art=adjF.yon==="art",mesai=adjF.birim==="mesai";
    const hazir=adjs!==null&&!adjErr;
    const mine=(adjs||[]).filter(a=>a.personnel_id===u.id).slice(0,6);
    const sec=(on,renk,bg)=>({flex:1,minHeight:48,borderRadius:12,border:`2px solid ${on?renk:C.border}`,background:on?bg:C.card,color:on?renk:C.dim,fontSize:15,fontWeight:700,fontFamily:"inherit",cursor:"pointer",WebkitAppearance:"none"});
    const cip=on=>({minHeight:40,padding:"0 14px",borderRadius:999,border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentD:C.card,color:on?C.accent:C.dim,fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer",WebkitAppearance:"none"});
    const aylar=[2,1,0].map(k=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-k);return MONTHS[d.getMonth()];});
    const adim=d=>{const h=x.h>0?x.h:0;setAdjF(f=>({...f,saat:fNum(Math.min(400,Math.max(0,h+d))).replace(/\./g,"")}));};
    const kapat=()=>{if(!submitting){setAdjKim(null);setAdjF(null);setAdjAsk(null);}};
    const hataliSaat=String(adjF.saat).trim()!==""&&!x.ok;
    const kayit=x.ok&&hazir&&(art||!!adjF.tur);
    const bag={minHeight:44,padding:"0 2px",background:"none",border:"none",color:C.accent,fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer",textDecoration:"underline",textUnderlineOffset:3,WebkitAppearance:"none"};
    return(<div data-geri="1" style={S.mod} onClick={kapat}><div role="dialog" aria-label={`${u.full_name} mesai düzeltme`} style={{...S.modC,maxHeight:"92"+VH}} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:12,marginBottom:12}}>
        <div style={{minWidth:0}}><div style={{fontSize:17,fontWeight:700}}>{u.full_name}</div>
          {paidOTH(u.id)>0&&<div style={{fontSize:12,color:C.dim,marginTop:2}}>💵 Ödenmiş sayılan: {fNum(paidOTH(u.id))} sa mesai ({fNum(paidLH(u.id))} sa izin düşüldü)</div>}</div>
        <div style={{textAlign:"right",whiteSpace:"nowrap"}}><div style={{fontSize:20,fontWeight:800,color:once<0?C.red:C.text}}>{fNum(once)} sa</div><div style={{fontSize:11,color:C.dim}}>{once<0?"borç":"kalan izin"}</div></div>
      </div>
      {!hazir&&<div style={{...S.errBox,fontSize:13,color:C.red}}>Düzeltmeler yüklenemedi, bakiye eksik olabilir. <button style={{...S.btnS(C.card,C.red),marginLeft:6}} onClick={()=>fetchAdjs()}>Tekrar dene</button></div>}
      <div style={{display:"flex",gap:8,marginBottom:12}}>
        <button aria-pressed={!art} style={sec(!art,C.red,C.redD)} onClick={()=>setAdjF(f=>({...f,yon:"dus"}))}>− Düşür</button>
        <button aria-pressed={art} style={sec(art,C.green,C.greenD)} onClick={()=>setAdjF(f=>({...f,yon:"art",not:/ bordrosu$/.test(f.not)?"":f.not}))}>+ Artır</button>
      </div>
      {!art&&<><div style={S.lbl}>Neden?</div><div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>
        <button aria-pressed={adjF.tur==="odendi"} style={cip(adjF.tur==="odendi")} onClick={()=>setAdjF(f=>({...f,tur:"odendi"}))}>💵 Firma ücretini ödedi</button>
        <button aria-pressed={adjF.tur==="duzeltme"} style={cip(adjF.tur==="duzeltme")} onClick={()=>setAdjF(f=>({...f,tur:"duzeltme",not:/ bordrosu$/.test(f.not)?"":f.not}))}>✏️ Fazla yazılmış</button>
        {adjF.tur==="odendi"&&<div style={{display:"flex",gap:6,alignItems:"center",width:"100%"}}><span style={{fontSize:12,color:C.dim}}>Hangi bordro?</span>{aylar.map(a=>{const t=`${a} bordrosu`;return<button key={a} aria-pressed={adjF.not===t} style={cip(adjF.not===t)} onClick={()=>setAdjF(f=>({...f,not:f.not===t?"":t}))}>{a}</button>;})}</div>}
      </div></>}
      <label htmlFor="adj-saat" style={S.lbl}>Kaç saat {mesai?"mesai":"izin"}?</label>
      <div style={{display:"flex",gap:8,alignItems:"center"}}>
        <button aria-label="Bir saat azalt" style={{...S.btnS(C.bg,C.text),width:48,minHeight:48,fontSize:22}} onClick={()=>adim(-1)}>−</button>
        <input id="adj-saat" type="text" inputMode="decimal" autoComplete="off" value={adjF.saat} onChange={e=>setAdjF({...adjF,saat:e.target.value})} placeholder="0" style={{...S.inp,flex:1,minWidth:0,marginBottom:0,textAlign:"center",fontSize:24,fontWeight:800,borderColor:hataliSaat?C.red:"#D0D5DD"}}/>
        <button aria-label="Bir saat artır" style={{...S.btnS(C.bg,C.text),width:48,minHeight:48,fontSize:22}} onClick={()=>adim(1)}>+</button>
      </div>
      {hataliSaat&&<div role="alert" style={{fontSize:12,color:C.red,marginTop:6}}>{x.h>400?"Tek seferde en çok 400 saat.":"Saati sayıyla yaz, örneğin 28 ya da 12,5."}</div>}
      <div style={{display:"flex",justifyContent:"space-between",gap:8,marginBottom:4}}>
        <button style={bag} onClick={()=>setAdjF(f=>({...f,birim:mesai?"izin":"mesai"}))}>{mesai?"İzin saatiyle gir":"Mesai saatiyle gir (×1,5)"}</button>
        {!adjF.notAc&&<button style={bag} onClick={()=>setAdjF(f=>({...f,notAc:true}))}>Not ekle</button>}
      </div>
      {adjF.notAc&&<input aria-label="Not" style={S.inp} maxLength={160} placeholder="Kişinin de göreceği kısa not" value={adjF.not} onChange={e=>setAdjF({...adjF,not:e.target.value})}/>}
      <div style={{background:x.ok&&sonra<0?C.redD:C.bg,borderRadius:12,padding:"10px 12px",marginBottom:4}} aria-live="polite">
        {x.ok?<><div style={{fontSize:13,color:C.dim}}>{mesai?`${fNum(x.h)} sa mesai = ${fNum(x.izin)} sa izin ${art?"eklenir":"düşer"}`:`${fNum(x.h)} sa izin ${art?"eklenir":"düşer"}`}</div>
          <div style={{fontSize:16,fontWeight:800,color:sonra<0?C.red:C.text,marginTop:2}}>Kalan izin: {fNum(once)} sa → {fNum(sonra)} sa{sonra<0?` (${fNum(Math.abs(sonra)/8)} gün borç)`:` (${fNum(sonra/8)} gün)`}</div></>
          :<div style={{fontSize:13,color:C.dim}}>Saati yazınca yeni bakiye burada görünür.</div>}
      </div>
      <button data-kaydet="1" style={{...S.btn(kayit?(art?C.green:C.red):C.border,kayit?"#fff":C.dim),opacity:submitting?0.6:1}} disabled={!kayit||submitting} onClick={adjKaydet}>{submitting?"Kaydediliyor...":!x.ok?"Saati yaz":!art&&!adjF.tur?"Nedenini seç":`${fNum(x.h)} saat ${mesai?"mesai":"izin"} ${art?"ekle":"düş"}`}</button>
      <div style={{fontSize:12,color:C.dim,textAlign:"center",marginTop:6}}>Kişiye bildirim gider. Yanlışsa aşağıdan geri alırsın.</div>
      {mine.length>0&&<div style={{marginTop:16}}><div style={{fontSize:13,fontWeight:700,marginBottom:4}}>Önceki düzeltmeler</div>{mine.map(a=>adjSatir(a,true))}</div>}
      <button style={S.btn(C.border,C.text)} onClick={kapat}>Kapat</button>
    </div></div>);
  };

  const renderOTDetail=()=>{
    if(!selOT)return null;const o=selOT,p=getU(o.personnel_id);
    return(<div data-geri="1" style={S.mod} onClick={()=>{setSelOT(null);setDeleteConfirm(null);setEditOT(null);}}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:4}}>Mesai Detayı</div>
      {p&&<div style={{fontSize:13,color:C.dim,marginBottom:8}}>{p.full_name}</div>}
      {o.overtime_type==="daytime"&&<div style={{...S.tag("rgba(181,71,8,0.15)",C.orange),marginBottom:12}}>☀️ Gündüz Mesai (İstirahat/Haftasonu)</div>}
      <div style={S.lawBox}>
        <div style={{display:"flex",justifyContent:"space-between"}}><div><div style={{fontSize:11,color:C.dim}}>Tarih</div><div style={{fontSize:15,fontWeight:700}}>{fD(o.work_date)}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:11,color:C.dim}}>Saat</div><div style={{fontSize:15,fontWeight:700}}>{o.start_time?.slice(0,5)} → {o.end_time?.slice(0,5)}</div></div></div>
        <div style={S.dv}/>
        <div style={{display:"flex",justifyContent:"space-between"}}><div><div style={{fontSize:11,color:C.dim}}>Çalışılan</div><div style={{fontSize:22,fontWeight:800,color:C.accent}}>{o.hours}<span style={UN}>sa</span></div></div><div><div style={{fontSize:11,color:C.dim}}>→ İzin (x1.5)</div><div style={{fontSize:22,fontWeight:800,color:C.purple}}>{o.leave_hours}<span style={UN}>sa</span></div></div></div>
      </div>
      {!isPerso&&otWarnBox(o,o.reviewed_at||!(isAdmin&&o.status==="approved")?12:6)}
      {!isPerso&&otWarn(o).length>0&&o.status==="approved"&&(o.reviewed_at?<div style={{fontSize:12,color:C.green,fontWeight:600,marginTop:-6,marginBottom:12}}>✓ Yönetici kontrol etti · {new Date(o.reviewed_at).toLocaleDateString("tr-TR")}{getU(o.reviewed_by)?` · ${getU(o.reviewed_by).full_name}`:""}</div>
        :isAdmin&&<button style={{...S.btnS(C.card,C.text),border:`1px solid ${C.border}`,marginBottom:12}} disabled={submitting} onClick={()=>doReviewOT(o)}>Kontrol ettim, saatler doğru</button>)}
      <div style={{marginBottom:12}}><div style={S.lbl}>Durum</div><div style={S.tag(sColor(o.status)+"22",sColor(o.status))}>{sIcon(o.status)} {sText(o.status)}</div></div>
      {renderOTPayBox(o)}
      <div style={{marginBottom:12}}><div style={S.lbl}>Açıklama</div><div style={{fontSize:13,color:C.text,background:C.bg,borderRadius:8,padding:10,border:`1px solid ${C.border}`}}>{o.description||"—"}</div></div>
      
      {isAdmin&&editOT&&editOT.id===o.id?<div style={{background:C.accentD,borderRadius:12,padding:14,marginTop:12}}>
        <div style={{fontSize:14,fontWeight:700,marginBottom:10,color:C.accent}}>✏️ Saatleri Düzelt</div>
        <div style={{display:"flex",gap:10}}>
          <div style={{flex:1}}><div style={S.lbl}>Başlangıç</div><div style={S.fInp} onClick={()=>setShowEditStartTP(true)}><span>{editOT.start_time||"Saat"}</span><span>🕐</span></div></div>
          <div style={{flex:1}}><div style={S.lbl}>Bitiş</div><div style={S.fInp} onClick={()=>setShowEditEndTP(true)}><span>{editOT.end_time||"Saat"}</span><span>🕐</span></div></div>
        </div>
        {editOT.start_time&&editOT.end_time&&(()=>{const ck=otCheck(o.work_date,editOT.start_time,editOT.end_time,editOT.ot_type,otNextFree(o.personnel_id,o.work_date));if(ck.errs.length)return <div style={{...S.errBox,marginTop:8,marginBottom:0}}><div style={{fontSize:12,color:C.red,fontWeight:600}}>{ck.errs[0]}</div></div>;const h=ck.hours;return h>0?<>{ck.late&&<div style={{fontSize:12,color:C.orange,fontWeight:600,marginTop:8}}>{OT_LATE_MSG} Yine de kaydedebilirsin.</div>}<div style={{...S.lawBox,marginTop:8,marginBottom:0}}><div style={{display:"flex",justifyContent:"space-between"}}><div><div style={{fontSize:10,color:C.dim}}>Yeni Mesai</div><div style={{fontSize:20,fontWeight:800,color:C.accent}}>{h}<span style={UN}>sa</span></div></div><div><div style={{fontSize:10,color:C.dim}}>Yeni İzin</div><div style={{fontSize:20,fontWeight:800,color:C.purple}}>{calcLH(h)}<span style={UN}>sa</span></div></div></div>{(h!==o.hours)&&<div style={{fontSize:11,color:C.orange,marginTop:6}}>Önceki: {o.hours} sa mesai → {o.leave_hours} sa izin</div>}</div></>:null;})()}
        <div style={{display:"flex",gap:8,marginTop:10}}><button style={{...S.btn(C.accent),flex:1}} onClick={doEditOT} disabled={submitting}>{submitting?"Kaydediliyor...":"💾 Kaydet"}</button><button style={{...S.btn(C.border,C.text),flex:1}} onClick={()=>setEditOT(null)}>İptal</button></div>
      </div>:isAdmin&&!(Number(o.paid_hours)>0)&&<button style={{...S.btn(C.accentD,C.accent),marginTop:8}} onClick={()=>setEditOT({id:o.id,start_time:o.start_time?.slice(0,5)||"17:00",end_time:o.end_time?.slice(0,5)||"18:00",ot_type:o.overtime_type||"evening"})}>✏️ Saatleri Düzelt</button>}
      {canApprove&&canApproveRec(o)&&<><div style={S.dv}/><div style={{display:"flex",gap:8}}><button style={{...S.btn(C.green),flex:1}} onClick={()=>{doApproveOT(o.id,isChef?"chef":"manager");setSelOT(null);}}>✓ Onayla</button><button style={{...S.btn(C.redD,C.red),flex:1}} onClick={()=>{doRejectOT(o.id);setSelOT(null);}}>✗ Reddet</button></div></>}
      {isAdmin&&!(Number(o.paid_hours)>0)&&<><div style={S.dv}/>{deleteConfirm===o.id?<div style={{background:C.redD,borderRadius:10,padding:14}}><div style={{fontSize:13,fontWeight:700,color:C.red,marginBottom:8,textAlign:"center"}}>⚠ Bu mesaiyi silmek istediğinize emin misiniz?</div><div style={{fontSize:11,color:C.dim,textAlign:"center",marginBottom:12}}>Geri alınamaz. İzin hakkı da silinir.</div><div style={{display:"flex",gap:8}}><button style={{...S.btn(C.red),flex:1}} onClick={()=>doDeleteOT(o.id)} disabled={submitting}>{submitting?"Siliniyor...":"🗑 Evet, Sil"}</button><button style={{...S.btn(C.border,C.text),flex:1}} onClick={()=>setDeleteConfirm(null)}>İptal</button></div></div>:<button style={S.btn(C.redD,C.red)} onClick={()=>setDeleteConfirm(o.id)}>🗑 Bu Mesaiyi Sil</button>}</>}
      <button style={S.btn(C.border,C.text)} onClick={()=>{setSelOT(null);setDeleteConfirm(null);setEditOT(null);}}>Kapat</button>
    </div></div>);
  };

  const renderLVDetail=()=>{
    if(!selLV)return null;const l=selLV,p=getU(l.personnel_id);const dates=Array.isArray(l.dates)?l.dates:[];const prevDates=Array.isArray(l.previous_dates)?l.previous_dates:[];
    return(<div data-geri="1" style={S.mod} onClick={()=>setSelLV(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:4}}>İzin detayı</div>
      {l.leave_source==="annual"&&<div style={{...S.tag(C.tealD,C.teal),marginBottom:8}}>🌴 Yıllık İzin</div>}
      {(!l.leave_source||l.leave_source==="overtime")&&l.leave_type!=="hourly"&&<div style={{...S.tag(C.accentD,C.accent),marginBottom:8}}>⏱ Mesai İzni</div>}
      {p&&<div style={{fontSize:13,color:C.dim,marginBottom:12}}>{p.full_name}</div>}
      {l.leave_type==="hourly"?<div style={{marginBottom:12}}>
        <div style={{...S.tag(C.blueD,C.blue),marginBottom:8}}>🕐 Saatlik İzin</div>
        <div style={{fontSize:14}}>Tarih: <strong>{fD(l.dates?.[0])}</strong></div>
        <div style={{fontSize:14,marginTop:4}}>Saat: <strong>{l.leave_start_time?.slice(0,5)} - {l.leave_end_time?.slice(0,5)}</strong></div>
        <div style={{fontSize:14,marginTop:4}}>Süre: <strong>{l.total_hours} saat</strong></div>
      </div>:<>
        <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:12}}>{dates.map(d=><span key={d} style={S.tag(l.status==="approved"?C.greenD:C.orangeD,l.status==="approved"?C.green:C.orange)}>{fD(d)}</span>)}</div>
        <div style={{fontSize:14,marginBottom:8}}>Toplam: <strong>{dates.length} gün</strong> ({l.total_hours} saat)</div>
      </>}
      <div style={S.tag(sColor(l.status)+"22",sColor(l.status))}>{sIcon(l.status)} {sText(l.status)}</div>
      {l.reason&&<div style={{marginTop:12,background:C.bg,borderRadius:8,padding:10,border:`1px solid ${C.border}`}}><div style={{fontSize:10,color:C.muted,fontWeight:600,marginBottom:4}}>📝 Sebep</div><div style={{fontSize:13,color:/borç|borc/.test(l.reason)?C.red:C.text}}>{l.reason}</div></div>}
      
      {prevDates.length>0&&<div style={{fontSize:12,color:C.orange,marginTop:12}}>🔄 Önceki: {prevDates.map(d=>fD(d)).join(", ")}</div>}
      {canApprove&&canApproveRec(l)&&<><div style={S.dv}/><div style={{display:"flex",gap:8}}><button style={{...S.btn(C.green),flex:1}} onClick={()=>{doApproveLV(l.id,isChef?"chef":"manager");setSelLV(null);}}>✓ Onayla</button><button style={{...S.btn(C.redD,C.red),flex:1}} onClick={()=>{doRejectLV(l.id);setSelLV(null);}}>✗ Reddet</button></div></>}
      {isAdmin&&<><div style={S.dv}/>{deleteConfirm===l.id?<div style={{background:C.redD,borderRadius:10,padding:14}}><div style={{fontSize:13,fontWeight:700,color:C.red,marginBottom:8,textAlign:"center"}}>⚠ Bu izin talebini silmek istediğinize emin misiniz?</div><div style={{display:"flex",gap:8}}><button style={{...S.btn(C.red),flex:1}} onClick={()=>doDeleteLV(l.id)} disabled={submitting}>{submitting?"Siliniyor...":"🗑 Evet, Sil"}</button><button style={{...S.btn(C.border,C.text),flex:1}} onClick={()=>setDeleteConfirm(null)}>İptal</button></div></div>:<button style={S.btn(C.redD,C.red)} onClick={()=>setDeleteConfirm(l.id)}>🗑 Bu İzni Sil</button>}</>}
      <button style={S.btn(C.border,C.text)} onClick={()=>{setSelLV(null);setDeleteConfirm(null);}}>Kapat</button>
    </div></div>);
  };

  const renderNewOT=()=>{
    if(!modNewOT)return null;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModNewOT(false)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:4}}>Fazla Mesai Bildir</div><div style={{fontSize:12,color:C.dim,marginBottom:16}}>Tüm alanlar zorunlu</div>
      <div style={S.lbl}>Mesai Türü</div>
      <div style={{display:"flex",gap:8,marginBottom:12}}>
        <button style={{flex:1,padding:"12px",borderRadius:10,border:`2px solid ${otForm.otType==="evening"?C.accent:C.border}`,background:otForm.otType==="evening"?C.accentD:C.bg,color:otForm.otType==="evening"?C.accent:C.muted,fontWeight:700,fontSize:13,cursor:"pointer"}} onClick={()=>setOtForm(p=>({...p,otType:"evening",startTime:"17:00",endTime:""}))}>🌙 Akşam/Gece<div style={{fontSize:10,fontWeight:500,marginTop:2}}>17:00 sonrası</div></button>
        <button style={{flex:1,padding:"12px",borderRadius:10,border:`2px solid ${otForm.otType==="daytime"?C.orange:C.border}`,background:otForm.otType==="daytime"?"rgba(181,71,8,0.1)":C.bg,color:otForm.otType==="daytime"?C.orange:C.muted,fontWeight:700,fontSize:13,cursor:"pointer"}} onClick={()=>setOtForm(p=>({...p,otType:"daytime",startTime:"08:00",endTime:""}))}>☀️ Gündüz<div style={{fontSize:10,fontWeight:500,marginTop:2}}>İstirahat/Haftasonu</div></button>
      </div>
      <div style={S.lbl}>Tarih</div>
      <div style={S.fInp} onClick={()=>setShowDatePicker(true)}><span style={{color:otForm.date?C.text:C.muted}}>{otForm.date?fD(otForm.date):"Tarih seçin..."}</span><span style={{fontSize:18}}>📅</span></div>
      <div style={{display:"flex",gap:10}}>
        <div style={{flex:1}}><div style={S.lbl}>Başlangıç</div><div style={S.fInp} onClick={()=>setShowStartTP(true)}><span style={{color:otForm.startTime?C.text:C.muted}}>{otForm.startTime||"Saat"}</span><span>🕐</span></div></div>
        <div style={{flex:1}}><div style={S.lbl}>Bitiş</div><div style={S.fInp} onClick={()=>setShowEndTP(true)}><span style={{color:otForm.endTime?C.text:C.muted}}>{otForm.endTime||"Saat"}</span><span>🕐</span></div></div>
      </div>
      {otForm.endTime&&<div style={S.lawBox}><div style={{display:"flex",justifyContent:"space-between"}}><div><div style={{fontSize:11,color:C.dim}}>Mesai</div><div style={{fontSize:24,fontWeight:800,color:liveOTH>0?C.accent:C.red}}>{liveOTH}<span style={UN}>sa</span></div></div><div style={{fontSize:20,color:C.dim,display:"flex",alignItems:"center"}}>→</div><div style={{textAlign:"right"}}><div style={{fontSize:11,color:C.dim}}>İzin (x1.5)</div><div style={{fontSize:24,fontWeight:800,color:C.purple}}>{liveLH}<span style={UN}>sa</span></div></div></div></div>}
      {otForm.endTime&&(liveChk.errs.length>0||liveChk.late)&&<div style={S.errBox}>{[...liveChk.errs,...(liveChk.late?[OT_LATE_MSG]:[])].map((e,i)=><div key={i} style={{fontSize:13,color:C.red,fontWeight:600}}>{e}</div>)}</div>}
      {otForm.endTime&&!liveChk.errs.length&&!liveChk.late&&liveChk.long&&<label style={{display:"flex",gap:10,alignItems:"flex-start",background:C.orangeD,border:`1px solid ${C.orange}33`,borderRadius:12,padding:12,marginBottom:12,cursor:"pointer"}}>
        <input type="checkbox" checked={!!otForm.longOk} onChange={e=>setOtForm(p=>({...p,longOk:e.target.checked}))} style={{width:22,height:22,marginTop:1,accentColor:C.orange,flexShrink:0}}/>
        <span style={{fontSize:13,color:C.text}}><b>{fNum(liveOTH)} saat</b> 12 saati aşıyor. Saatlerin doğru olduğunu onaylıyorum.<span style={{display:"block",fontSize:12,color:C.dim,marginTop:2}}>Onaylayan şef ve mühendis bu kaydı uyarıyla görür.</span></span>
      </label>}

      <div style={{display:"flex",gap:10,marginBottom:12,justifyContent:"space-between"}}>


      </div>
      <div style={S.lbl}>Açıklama (min 20 karakter)</div>
      <textarea ref={descRef} style={S.ta} placeholder="Yapılan işi detaylı açıklayın..." defaultValue={otForm.desc} onChange={e=>setOtForm(prev=>({...prev,desc:e.target.value}))}/>
      <div style={{fontSize:11,color:(otForm.desc||"").length>=20?C.green:C.muted,marginTop:-6,marginBottom:10,textAlign:"right"}}>{(otForm.desc||"").length}/20</div>
      {otErrors.length>0&&<div style={S.errBox}>{otErrors.map((e,i)=><div key={i} style={{fontSize:12,color:C.red}}>• {e}</div>)}</div>}
      <button style={S.btn(C.accent)} onClick={submitOT} disabled={submitting}>{submitting?"Gönderiliyor...":"Onaya Gönder"}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>{setModNewOT(false);setOtErrors([]);}}>İptal</button>
    </div></div>);
  };

  const renderAddUser=()=>{if(!modAddUser)return null;return(<div data-geri="1" style={S.mod} onClick={()=>setModAddUser(false)}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:16}}>+ Personel</div><div style={S.lbl}>Ad Soyad</div><input style={S.inp} value={nUser.name} onChange={e=>setNUser(p=>({...p,name:e.target.value}))}/><div style={S.lbl}>E-posta</div><input style={S.inp} type="email" inputMode="email" autoCapitalize="none" value={nUser.email} onChange={e=>setNUser(p=>({...p,email:e.target.value}))}/><div style={S.lbl}>Şifre</div><input style={S.inp} type="text" value={nUser.password} onChange={e=>setNUser(p=>({...p,password:e.target.value}))}/><div style={S.lbl}>Görev</div><input style={S.inp} value={nUser.role} onChange={e=>setNUser(p=>({...p,role:e.target.value}))}/><div style={S.lbl}>Bina</div><select style={S.sel} value={nUser.buildingId||selBuilding||""} onChange={e=>setNUser(p=>({...p,buildingId:e.target.value}))}>{buildings.map(b=><option key={b.id} value={b.id}>{b.short_name||b.name}</option>)}</select><div style={S.lbl}>Yetki</div><select style={S.sel} value={nUser.userRole} onChange={e=>setNUser(p=>({...p,userRole:e.target.value}))}><option value="personnel">Personel</option><option value="chef">Teknik Şef (Onay Yetkili)</option><option value="viewer">İzleyici (Tam Görüntüleme)</option></select><div style={S.lbl}>Departman</div><select style={S.sel} value={nUser.department} onChange={e=>setNUser(p=>({...p,department:e.target.value}))}><option value="mekanik">⚙️ Mekanik</option><option value="elektrik">⚡ Elektrik</option></select><button style={S.btn(C.accent)} onClick={doAddUser} disabled={submitting}>{submitting?"...":"Ekle"}</button><button style={S.btn(C.border,C.text)} onClick={()=>setModAddUser(false)}>İptal</button></div></div>);};

  const renderEditUser=()=>{if(!modEditUser)return null;const u=modEditUser;return(<div data-geri="1" style={S.mod} onClick={()=>{setModEditUser(null);setDeleteConfirm(null);}}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/><div style={{fontSize:17,fontWeight:700,marginBottom:16}}>Düzenle: {u.full_name}</div><div style={S.lbl}>Görev</div><input style={S.inp} value={u.role||""} onChange={e=>setModEditUser({...u,role:e.target.value})}/><div style={S.lbl}>Bina</div><select style={S.sel} value={u.building_id||""} onChange={e=>setModEditUser({...u,building_id:e.target.value})}>{buildings.map(b=><option key={b.id} value={b.id}>{b.short_name||b.name}</option>)}</select><div style={S.lbl}>Yetki</div><select style={S.sel} value={u.user_role||"personnel"} onChange={e=>setModEditUser({...u,user_role:e.target.value})}><option value="personnel">Personel</option><option value="chef">Teknik Şef (Onay Yetkili)</option><option value="viewer">İzleyici (Tam Görüntüleme)</option></select><div style={S.lbl}>Departman</div><select style={S.sel} value={u.department||"mekanik"} onChange={e=>setModEditUser({...u,department:e.target.value})}><option value="mekanik">⚙️ Mekanik</option><option value="elektrik">⚡ Elektrik</option></select><div style={S.lbl}>İş Yöneticisi (bekleyen iş oluşturma / geceye devretme)</div><label style={{display:"flex",alignItems:"center",gap:8,fontSize:13,color:C.text,marginBottom:12,cursor:"pointer",background:C.bg,borderRadius:10,padding:"10px 12px",border:`1px solid ${C.border}`}}><input type="checkbox" checked={!!u.job_manager} onChange={e=>setModEditUser({...u,job_manager:e.target.checked})}/><span>📋 Bekleyen iş yönetebilir</span></label><div style={S.lbl}>🌴 Yıllık İzin Hakkı (gün)</div><input style={S.inp} type="number" min="0" max="30" value={u.annual_leave_days||14} onChange={e=>setModEditUser({...u,annual_leave_days:Number(e.target.value)||0})}/><div style={{fontSize:10,color:C.dim,marginTop:-8,marginBottom:12}}>Kullanılan: {annualUsed(u.id)} gün / Kalan: {annualRemaining(u.id)} gün</div><button style={S.btn(C.accent)} onClick={async()=>{try{await supabase.from('profiles').update({role:u.role,user_role:u.user_role,building_id:u.building_id,annual_leave_days:u.annual_leave_days||14,department:u.department||"mekanik",job_manager:!!u.job_manager}).eq('id',u.id);await fetchProfiles();setModEditUser(null);setToast("Kaydedildi");}catch(e){setToast("Hata: "+e?.message);}}}>Kaydet</button><div style={S.dv}/><button style={S.btn(C.orangeD,C.orange)} onClick={()=>doDeactivateU(u.id)}>🚫 Pasif Yap</button>{deleteConfirm===u.id?<div style={{background:C.redD,borderRadius:10,padding:14,marginTop:8}}><div style={{fontSize:13,fontWeight:700,color:C.red,marginBottom:8,textAlign:"center"}}>⚠ {u.full_name} silinecek. Mesai ve izin kayıtları arşivde kalır.</div><div style={{display:"flex",gap:8}}><button style={{...S.btn(C.red),flex:1}} onClick={()=>doDeleteUser(u.id)}>🗑 Evet, Sil</button><button style={{...S.btn(C.border,C.text),flex:1}} onClick={()=>setDeleteConfirm(null)}>İptal</button></div></div>:<button style={S.btn(C.redD,C.red)} onClick={()=>setDeleteConfirm(u.id)}>🗑 Personeli Sil</button>}<button style={S.btn(C.border,C.text)} onClick={()=>{setModEditUser(null);setDeleteConfirm(null);}}>Kapat</button></div></div>);};

  const renderAddFMat=()=>{
    if(!modAddFMat)return null;
    const q=trNorm(fmSearch.trim());
    const liste=q.length<2?[]:bMaterials.filter(m=>trNorm(m.name).includes(q)).slice(0,25);
    // Modal acikken baskasi cikis yapabilir — stogu her render'da canli listeden oku
    const secCanli=fmSel?materials.find(m=>m.id===fmSel.id):null;
    const secStokHam=secCanli?Number(secCanli.current_stock):NaN;
    const secStok=Number.isFinite(secStokHam)?secStokHam:0;
    const istenen=Number(String(fmQty).trim().replace(/\s/g,"").replace(/,/g,"."));
    const yeter=fmSel&&Number.isFinite(istenen)&&istenen>0&&secStok>=istenen;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModAddFMat(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{fontSize:16,fontWeight:700,marginBottom:4}}>🧰 Gereken Malzeme Ekle</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:14}}>{modAddFMat.title}</div>
      {modAddFMat.material_needed&&<div style={{background:C.bg,borderRadius:8,padding:"8px 10px",marginBottom:12,border:`1px solid ${C.orange}33`}}>
        <div style={{fontSize:10,color:C.orange,fontWeight:700,marginBottom:3}}>ARIZA KAYDINDAKİ NOT</div>
        <div style={{fontSize:12,color:C.text}}>{modAddFMat.material_needed}</div>
      </div>}
      {!fmSel&&<>
        <div style={S.lbl}>Depodan ara (en az 2 harf)</div>
        <input style={S.inp} value={fmSearch} onChange={e=>setFmSearch(e.target.value)} placeholder="örn: teflon, pprc dirsek, silikon" autoFocus/>
        {q.length>=2&&liste.length===0&&<div style={{fontSize:12,color:C.muted,padding:"8px 0"}}>Eşleşen malzeme yok. Depoda kayıtlı değilse önce Depo {">"} + Yeni Malzeme ile ekle.</div>}
        {liste.map(m=>{const s=Number(m.current_stock);return(
          <div key={m.id} onClick={()=>{setFmSel(m);setFmQty("1");}} style={{background:C.bg,borderRadius:8,padding:"9px 10px",marginBottom:6,cursor:"pointer",border:`1px solid ${C.border}`}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
              <div style={{flex:1}}>
                <div style={{fontSize:12,fontWeight:600}}>{m.name}</div>
                <div style={{fontSize:10,color:C.muted,marginTop:2}}>{m.category}</div>
              </div>
              <div style={{textAlign:"right"}}>
                <div style={{fontSize:14,fontWeight:800,color:s>0?C.green:C.red}}>{s}</div>
                <div style={{fontSize:9,color:C.dim}}>{m.unit}</div>
              </div>
            </div>
          </div>);})}
      </>}
      {fmSel&&<>
        <div style={{background:C.bg,borderRadius:10,padding:"10px 12px",marginBottom:12,border:`1px solid ${C.accent}44`}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:8}}>
            <div style={{flex:1}}>
              <div style={{fontSize:13,fontWeight:700}}>{fmSel.name}</div>
              <div style={{fontSize:10,color:C.muted,marginTop:2}}>{fmSel.category}{fmSel.notes?` • ${fmSel.notes}`:""}</div>
            </div>
            <button style={S.btnS(C.bg,C.dim)} onClick={()=>{setFmSel(null);setFmQty("");}}>Değiştir</button>
          </div>
          <div style={{fontSize:12,marginTop:8,color:secStok>0?C.green:C.red,fontWeight:700}}>
            Depoda {secStok} {fmSel.unit} var
          </div>
        </div>
        <div style={S.lbl}>Gereken Miktar ({fmSel.unit})</div>
        <input style={S.inp} type="text" inputMode="decimal" value={fmQty}
               onChange={e=>setFmQty(e.target.value.replace(/[^0-9.,]/g,""))} placeholder="örn: 2 veya 1,5"/>
        {Number.isFinite(istenen)&&istenen>0&&<div style={{fontSize:12,fontWeight:600,marginBottom:10,
          color:yeter?C.green:C.red}}>
          {yeter?`✅ Depoda yeterli — çıkış yapılabilir (kalan ${Math.round((secStok-istenen)*100)/100} ${fmSel.unit})`
                :`🔴 Stok yetersiz — ${Math.round((istenen-secStok)*100)/100} ${fmSel.unit} eksik, talep listesine düşecek`}
        </div>}
        <button style={S.btn(C.accent)} disabled={submitting} onClick={addFaultMaterial}>{submitting?"...":"Ekle"}</button>
      </>}
      <button style={S.btn(C.border,C.text)} onClick={()=>setModAddFMat(null)}>İptal</button>
    </div></div>);
  };

  const renderMtDone=()=>{
    if(!mtAct)return null;
    const p=mtAct.plan;
    const crew=bProfiles.filter(u=>u.active);
    return(<div data-geri="1" style={S.mod} onClick={()=>setMtAct(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:16,fontWeight:700,marginBottom:4}}>✓ Bakım Tamamlandı</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:14}}>{p.system_name} — {fPer(mtAct.period)}</div>
      <div style={S.lbl}>Yapıldığı Tarih *</div>
      <div style={S.fInp} onClick={()=>setShowMtDP(true)}><span>{mtForm.done_date?fD(mtForm.done_date):"Tarih seç"}</span><span>📅</span></div>
      {p.provider==="own"?<><div style={S.lbl}>Yapan Kişi *</div>
        <select style={S.sel} value={mtForm.done_by||""} onChange={e=>setMtForm({...mtForm,done_by:e.target.value})}>
          <option value="">Seçin...</option>
          {crew.map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}
        </select></>:<><div style={S.lbl}>Firma Adı *</div>
        <input style={S.inp} value={mtForm.company} onChange={e=>setMtForm({...mtForm,company:e.target.value})} placeholder="Bakımı yapan firma"/></>}
      <div style={S.lbl}>Not (opsiyonel)</div>
      <textarea style={{...S.inp,minHeight:60}} value={mtForm.notes} onChange={e=>setMtForm({...mtForm,notes:e.target.value})} placeholder="Yapılan işlem, değişen parça, tespit..."/>
      <button style={S.btn(C.green)} disabled={submitting} onClick={mtSubmitDone}>{submitting?"...":"✓ Kaydet"}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>setMtAct(null)}>İptal</button>
    </div></div>);
  };

  const renderPlanNew=()=>{
    if(!modNewPlan)return null;
    const opts=[];{const base=curPer();for(let i=0;i<18;i++)opts.push(perAdd(base,i));}
    const tog=(m)=>setNPlan(s=>({...s,months:s.months.includes(m)?s.months.filter(x=>x!==m):s.months.concat([m])}));
    return(<div data-geri="1" style={S.mod} onClick={()=>setModNewPlan(false)}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:16}}>+ Yeni Bakım Planı</div>
      <div style={S.lbl}>Sistem Adı *</div>
      <input style={S.inp} value={nPlan.system_name} onChange={e=>setNPlan({...nPlan,system_name:e.target.value})} placeholder="örn: JENERATÖR BAKIMI"/>
      <div style={S.lbl}>Departman</div>
      <select style={S.sel} value={nPlan.discipline} onChange={e=>setNPlan({...nPlan,discipline:e.target.value})}>
        <option value="mekanik">⚙️ Mekanik</option><option value="elektrik">⚡ Elektrik</option>
      </select>
      <div style={S.lbl}>Kim Yapıyor</div>
      <select style={S.sel} value={nPlan.provider} onChange={e=>setNPlan({...nPlan,provider:e.target.value})}>
        <option value="own">👷 Kendi Ekip</option><option value="external">🏢 Dış Firma</option>
      </select>
      <div style={S.lbl}>Cihaz Adedi</div>
      <input style={S.inp} type="number" inputMode="numeric" min="0" value={nPlan.device_count} onChange={e=>setNPlan({...nPlan,device_count:e.target.value})} placeholder="opsiyonel"/>
      <div style={S.lbl}>Bakım Ayları * ({nPlan.months.length} seçili)</div>
      <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:12}}>
        {opts.map(m=>{const on=nPlan.months.includes(m);return(<button key={m} onClick={()=>tog(m)} style={{padding:"7px 10px",borderRadius:8,border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentD:"transparent",color:on?C.accent:C.muted,fontSize:11,fontWeight:600,cursor:"pointer"}}>{fPer(m)}</button>);})}
      </div>
      <div style={S.lbl}>Not</div>
      <textarea style={{...S.inp,minHeight:56}} value={nPlan.notes} onChange={e=>setNPlan({...nPlan,notes:e.target.value})}/>
      <button style={S.btn(C.teal)} disabled={submitting} onClick={addPlan}>{submitting?"...":"Ekle"}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>setModNewPlan(false)}>İptal</button>
    </div></div>);
  };

  const renderAssignPick=()=>{
    if(!modAssign)return null;const j=modAssign;const gece=(j.shift||"day")==="night";const dep=j.department||"mekanik";
    const crew=(gece?nightCrew:dayCrew).filter(u=>(u.department||"mekanik")===dep);
    const diger=bProfiles.filter(u=>u.active&&(u.department||"mekanik")===dep&&(u.user_role==="personnel"||u.user_role==="viewer"||u.job_manager)&&!crew.some(c=>c.id===u.id));
    const kisi=(u,soluk)=>{const k=asgSel.indexOf(u.id);return(<button key={u.id} style={{...S.btn(k>=0?C.accentD:C.bg,k>=0?C.accent:(soluk?C.muted:C.text)),textAlign:"left"}}
      disabled={submitting} onClick={()=>setAsgSel(k>=0?asgSel.filter(x=>x!==u.id):[...asgSel,u.id])}>{k>=0?(k===0?"★ ":"✓ "):"○ "}{u.full_name}{k===0&&asgSel.length>1?" (sorumlu)":""}{pushOff(u.id)?" 🔕":""}</button>);};
    return(<div data-geri="1" style={S.mod} onClick={()=>setModAssign(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:4}}>👤 Kime atansın? <span style={{fontSize:11,fontWeight:500,color:C.dim}}>birden fazla seçebilirsin</span></div>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>{(PRI[j.priority||"normal"]||PRI.normal)[0]} {j.title}</div>
      <div style={S.lbl}>{gece?"🌙 Bu gece nöbetçi":(dayKey!==todayStr()?"☀️ Yarın gündüz vardiyasında":"☀️ Bugün vardiyada")}</div>
      {crew.length===0&&<div style={{fontSize:11,color:C.muted,marginBottom:8}}>Çizelgede kimse görünmüyor</div>}
      {crew.map(u=>kisi(u,false))}
      {diger.length>0&&<><div style={{...S.lbl,marginTop:10}}>Diğer — bu vardiyada değil</div>{diger.map(u=>kisi(u,true))}</>}
      <div style={{fontSize:10,color:C.dim,margin:"6px 0"}}>İlk seçilen (★) sorumlu, diğerleri ekip. Hepsine bildirim gider.</div>
      <button style={S.btn(C.purpleD,C.purple)} disabled={submitting} onClick={()=>autoAssignJob(j)}>🤖 Otomatik ata — en az işi olana</button>
      <button style={S.btn(C.accent)} disabled={submitting} onClick={()=>saveAssign(j,asgSel)}>{asgSel.length===0?"👥 Ekip işi yap (ilk üstlenen alır)":`✓ Kaydet — ${asgSel.length} kişi`}</button>
      <button style={S.btn(C.bg,C.muted)} onClick={()=>setModAssign(null)}>Vazgeç</button>
    </div></div>);
  };

  const renderDone=()=>{
    if(!modDone)return null;const md=modDone,j=md.j;
    const yuk=md.fotolar.some(f=>f.durum==="yukleniyor"),tamam=md.fotolar.filter(f=>f.durum==="tamam").length;
    // v5.46: kapanış kuralı — şef / yönetici muaf, arıza fotoğrafı sayılır (sunucudaki app_kapat ile aynı hesap)
    const kapMuaf=isAdmin||isChef;
    const fotoGerek=kapMuaf?1:Math.max(1,Math.max(1,kapKural.foto)-(/^https:\/\//.test(j.request_photo||"")?1:0));
    const fotoEksik=Math.max(0,fotoGerek-tamam);
    const notSart=!kapMuaf&&kapKural.not,notOk=!notSart||kapNotGecerli(md.note);
    const fotosuzAcik=kapMuaf&&md.fotolar.length===0,fotosuzOk=fotosuzAcik&&String(md.fotosuz||"").trim().length>=5;
    const hazir=(fotosuzOk||(tamam>0&&fotoEksik===0))&&!yuk&&notOk;
    const sec=md.secim||{};
    const oneri=Array.isArray(md.oneri)?md.oneri:[];const oneriIds=new Set(oneri.map(o=>o.id));
    const ekstra=Object.keys(sec).filter(id=>!oneriIds.has(id));
    const mBul=id=>materials.find(m=>m.id===id);
    const ara=(md.ara||"").trim();
    const sonuc=ara.length>=2?materials.filter(m=>m.building_id===j.building_id&&(m.tur||"parca")!=="alet"&&trAra(m.name).includes(trAra(ara))).slice(0,8):[];
    const dokun=(id,sarf)=>setModDone(m=>{if(!m)return m;const s2={...(m.secim||{})};
      if(sarf){if(s2[id])delete s2[id];else s2[id]={sarf:true};}else s2[id]={adet:Math.min(50,(Number(s2[id]?.adet)||0)+1)};return{...m,secim:s2};});
    const azalt=id=>setModDone(m=>{if(!m)return m;const s2={...(m.secim||{})};const a=(Number(s2[id]?.adet)||0)-1;if(a<=0)delete s2[id];else s2[id]={adet:a};return{...m,secim:s2};});
    const cip=(id,ad,sarf,stok)=>{const v=sec[id];const on=!!v;
      return(<div key={id} style={{display:"inline-flex",alignItems:"stretch",borderRadius:18,border:`1px solid ${on?C.green:C.border}`,background:on?C.greenD:C.card,overflow:"hidden",maxWidth:"100%"}}>
        <button aria-pressed={on} onClick={()=>dokun(id,sarf)} style={{border:"none",background:"transparent",color:on?C.green:C.text,padding:"8px 11px",fontSize:13,fontWeight:on?700:500,cursor:"pointer",textAlign:"left",WebkitAppearance:"none",minHeight:38,fontFamily:"inherit"}}>
          {sarf?(on?"✓ ":"")+ad:ad+(on?` ×${v.adet}`:"")}{!on&&!sarf&&stok!=null?<span style={{color:Number(stok)>0?C.muted:C.red,fontWeight:400}}> · {Number(stok)>0?sayi(stok):"yok"}</span>:null}{!on&&sarf?<span style={{color:C.muted,fontWeight:400}}> · sarf</span>:null}
        </button>
        {on&&!sarf&&<button aria-label={`${ad} bir azalt`} onClick={()=>azalt(id)} style={{border:"none",borderLeft:`1px solid ${C.green}55`,background:"transparent",color:C.green,padding:"0 12px",fontSize:18,fontWeight:800,cursor:"pointer",WebkitAppearance:"none",fontFamily:"inherit"}}>−</button>}
      </div>);};
    const fotoSec=(cek)=>(<label style={{...S.btn(cek?(tamam?C.bg:C.accent):C.bg,cek?(tamam?C.text:"#fff"):C.text),flex:cek?2:1,marginTop:0,display:"flex",alignItems:"center",justifyContent:"center",gap:6,border:cek&&!tamam?"none":`1px solid ${C.border}`,padding:"12px 10px"}}>
      {cek?(tamam?"📷 Bir tane daha":"📷 Fotoğraf çek"):"🖼 Galeri"}
      <input type="file" accept="image/*" {...(cek?{capture:"environment"}:{multiple:true})} style={{display:"none"}} onChange={e=>{kapanisFotoEkle(e.target.files);try{e.target.value="";}catch(_){}}}/>
    </label>);
    return(<div data-geri="1" style={S.mod} onClick={()=>{if(!submitting)setModDone(null);}}><div style={{...S.modC,maxHeight:"92"+VH}} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:2}}>✅ İşi kapat</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>{j.is_no?`#${j.is_no} `:""}{j.title}{j.location?` · 📍 ${j.location}`:""}</div>
      <div style={S.lbl}>📷 Fotoğraf <span style={{fontWeight:400,color:C.muted}}>({fotoGerek>1?`en az ${fotoGerek} · önceki ve bitmiş hali`:"zorunlu"}{tamam?` · ${tamam} hazır`:""})</span></div>
      <div style={{display:"flex",gap:8,marginBottom:8}}>{fotoSec(true)}{fotoSec(false)}</div>
      {fotosuzAcik&&(md.fotosuz===null?<button onClick={()=>setModDone(m=>m?{...m,fotosuz:""}:m)} style={{border:"none",background:"none",color:C.accent,fontSize:13,fontWeight:700,minHeight:40,padding:"4px 0",marginBottom:4,fontFamily:"inherit",cursor:"pointer"}}>Fotoğraf yok, nedenini yaz</button>
        :<label style={{display:"block",fontSize:12,color:C.dim,marginBottom:4}}>Fotoğraf neden yok?<input aria-label="Fotoğraf neden yok?" autoFocus style={{...S.inp,marginTop:4,marginBottom:6}} value={md.fotosuz} maxLength={60} placeholder="Örn: eski iş, çekilmemiş" onChange={e=>{const v=e.target.value;setModDone(m=>m?{...m,fotosuz:v}:m);}}/></label>)}
      {md.fotolar.length>0&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8}}>
        {md.fotolar.map(f=>(<div key={f.id} style={{position:"relative",width:64,height:64,borderRadius:10,overflow:"hidden",background:C.bg,border:`1px solid ${f.durum==="hata"?C.red:C.border}`}}>
          {f.onizleme&&<img src={f.onizleme} alt="" style={{width:"100%",height:"100%",objectFit:"cover",opacity:f.durum==="tamam"?1:0.45}}/>}
          {f.durum!=="tamam"&&<div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",fontSize:f.durum==="hata"?20:11,fontWeight:700,color:f.durum==="hata"?C.red:C.text}}>{f.durum==="hata"?"⚠":"yükleniyor"}</div>}
          <button aria-label="Fotoğrafı kaldır" onClick={()=>setModDone(m=>m?{...m,fotolar:m.fotolar.filter(x=>x.id!==f.id)}:m)} style={{position:"absolute",top:2,right:2,width:24,height:24,borderRadius:12,border:"none",background:"rgba(16,24,40,0.6)",color:"#fff",fontSize:12,lineHeight:"24px",padding:0,cursor:"pointer"}}>✕</button>
        </div>))}
      </div>}
      {md.fotolar.some(f=>f.grup)&&<div style={{fontSize:11,color:C.dim,marginBottom:8}}>Gruptan geldi: {[...new Set(md.fotolar.filter(f=>f.grup).map(f=>f.grup))].join(", ")} · Yanlış olanı ✕ ile çıkar.</div>}
      {md.fotolar.some(f=>f.durum==="hata")&&<div style={{fontSize:11,color:C.red,marginBottom:8}}>⚠ Yüklenemeyen fotoğrafı ✕ ile kaldırıp tekrar çek.</div>}
      {tamam>0&&fotoEksik>0&&<div style={{fontSize:11,color:C.orange,marginBottom:8}}>📷 {fotoEksik} fotoğraf daha — aylık rapora işin iki fotoğrafı giriyor.</div>}
      <div style={{...S.lbl,marginTop:6}}>🔩 Malzeme kullandın mı? <span style={{fontWeight:400,color:C.muted}}>Dokunmazsan "malzeme yok" sayılır.</span></div>
      {md.oneri===null&&<div style={{fontSize:11,color:C.muted,marginBottom:8}}>Öneriler yükleniyor…</div>}
      {(oneri.length>0||ekstra.length>0)&&<div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:8}}>
        {oneri.map(o=>cip(o.id,o.kisa||o.ad,!!o.sarf,o.stok))}
        {ekstra.map(id=>{const m=mBul(id);return m?cip(id,m.name,m.tur==="sarf",m.current_stock):null;})}
      </div>}
      <input aria-label="Malzeme ara" style={{...S.inp,marginBottom:sonuc.length?4:10}} placeholder="🔍 Listede yoksa ara (sifon, vana…)" value={md.ara||""} onChange={e=>{const v=e.target.value;setModDone(m=>m?{...m,ara:v}:m);}}/>
      {sonuc.length>0&&<div style={{background:C.bg,borderRadius:10,padding:4,marginBottom:10}}>{sonuc.map(m=>(
        <button key={m.id} onClick={()=>{dokun(m.id,m.tur==="sarf");setModDone(x=>x?{...x,ara:""}:x);}} style={{display:"flex",justifyContent:"space-between",gap:8,width:"100%",padding:"10px 8px",border:"none",background:"transparent",color:C.text,fontSize:13,cursor:"pointer",textAlign:"left",WebkitAppearance:"none",fontFamily:"inherit"}}>
          <span style={{minWidth:0}}>{m.name}{m.tur==="sarf"?<span style={{color:C.muted}}> · sarf</span>:null}</span><span style={{color:C.muted,flexShrink:0}}>{sayi(m.current_stock)} {m.unit||""}</span></button>))}</div>}
      {Object.keys(sec).length>0&&<div style={{fontSize:11,color:C.dim,marginBottom:8}}>Parçalar kapanınca stoktan düşer (15 dk içinde Telegram'dan geri alınabilir). Sarf yalnız "kullanıldı" işaretlenir; stok aylık sayımla düzelir.</div>}
      <div style={S.lbl}>{notSart?"✍️ Ne yapıldı?":"Not"} <span style={{fontWeight:400,color:C.muted}}>({notSart?"zorunlu · rapora girer":"isteğe bağlı"})</span></div>
      <textarea style={{...S.inp,minHeight:56}} placeholder="Örn: Sifon contası değiştirildi, kaçak kesildi" value={md.note} onChange={e=>{const v=e.target.value;setModDone(m=>m?{...m,note:v}:m);}}/>
      {md.grupYazi&&md.note===md.grupYazi&&<div style={{fontSize:11,color:C.dim,margin:"-4px 0 8px"}}>Ustanın gruba yazdığı. Gerekirse düzelt.</div>}
      {md.sureSor&&<div role="group" aria-label="Kaç dakika sürdü?" style={{marginBottom:10}}><div style={S.lbl}>⏱ Kaç dakika sürdü? <span style={{fontWeight:400,color:C.muted}}>(yalnız çalışılan süre)</span></div>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{SURE_CIP.map(([d,a])=>{const on=md.sure===d;return <button key={d} aria-pressed={on} onClick={()=>setModDone(m=>m?{...m,sure:on?null:d}:m)} style={{minHeight:40,padding:"8px 12px",borderRadius:20,border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentD:C.card,color:on?C.accent:C.text,fontSize:13,fontWeight:on?700:500,cursor:"pointer",fontFamily:"inherit",WebkitAppearance:"none"}}>{a}</button>;})}</div></div>}
      <button style={{...S.btn(hazir?C.green:C.border,hazir?"#fff":C.muted)}} disabled={submitting||yuk||(tamam===0&&!fotosuzOk)} onClick={submitDone}>{submitting?"Kaydediliyor…":yuk?"📷 Fotoğraf yükleniyor…":fotosuzAcik&&md.fotosuz!==null?"✅ Fotoğrafsız kapat":tamam===0?"📷 Önce fotoğraf çek":fotoEksik>0?`📷 ${fotoEksik} fotoğraf daha çek`:!notOk?"✍️ Ne yapıldığını yaz":"✅ İşi kapat"}</button>
      {!j.bekle_bas&&j.claimed_by&&!isAmir&&<button style={S.btn(C.bg,C.orange)} disabled={submitting} onClick={()=>{const jj=j;setModDone(null);openBekle(jj);}}>⏸️ Bitmedi — beklemeye al</button>}
      <button style={S.btn(C.bg,C.muted)} disabled={submitting} onClick={()=>setModDone(null)}>Vazgeç</button>
    </div></div>);
  };

  const renderBekle=()=>{
    if(!modBekle)return null;const mb=modBekle,j=mb.j;
    const kapat=()=>{if(!submitting)setModBekle(null);};
    const git=a=>setModBekle(m=>m?{...m,asama:a,uyari:null,ara:"",not:""}:m);
    const satir=(ic,t,d,on)=>(<button key={t} disabled={submitting} onClick={on} style={{display:"flex",alignItems:"center",gap:10,width:"100%",textAlign:"left",padding:"11px 12px",marginBottom:7,borderRadius:12,border:`1px solid ${C.border}`,background:C.card,color:C.text,cursor:"pointer",WebkitAppearance:"none",opacity:submitting?0.5:1,fontFamily:"inherit"}}>
      <span style={{fontSize:20}}>{ic}</span><span style={{flex:1}}><span style={{display:"block",fontSize:14,fontWeight:700}}>{t}</span>{d&&<span style={{display:"block",fontSize:11,color:C.dim,marginTop:1}}>{d}</span>}</span></button>);
    const cipS={padding:"9px 12px",borderRadius:18,border:`1px solid ${C.border}`,background:C.card,color:C.text,fontSize:13,cursor:"pointer",WebkitAppearance:"none",fontFamily:"inherit",minHeight:38};
    const ara=(mb.ara||"").trim();
    const sonuc=ara.length>=2?materials.filter(m=>m.building_id===j.building_id&&(m.tur||"parca")!=="alet"&&trAra(m.name).includes(trAra(ara))).slice(0,8):[];
    const geriD=<button style={S.btn(C.bg,C.muted)} disabled={submitting} onClick={()=>git("neden")}>↩️ Geri</button>;
    return(<div data-geri="1" style={S.mod} onClick={kapat}><div style={{...S.modC,maxHeight:"92"+VH}} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:2}}>⏸️ Beklemeye al</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:6}}>{j.is_no?`#${j.is_no} `:""}{j.title}</div>
      <div style={{fontSize:11,color:C.dim,marginBottom:12}}>Bekleme süresi işçilikten düşülür, son tarih o kadar uzar; sen bu sırada başka işe atanabilirsin.</div>
      {mb.asama==="neden"&&<>
        {satir("🔩","Parça / malzeme","Depoda yok, sipariş gerekiyor",()=>git("parca"))}
        {satir("🏢","Servis firması","Asansör, klima servisi, jeneratör…",()=>git("servis"))}
        {satir("🔑","Erişim yok","Oda kilitli, toplantı var",()=>git("erisim"))}
        {satir("✍️","Onay bekleniyor","Şefe onay mesajı gider",()=>bekleGonder("onay"))}
        <button style={S.btn(C.bg,C.muted)} disabled={submitting} onClick={kapat}>Vazgeç</button>
      </>}
      {mb.asama==="parca"&&<>
        {mb.uyari&&<div style={{background:C.orangeD,border:`1px solid ${C.orange}55`,borderRadius:12,padding:"10px 12px",marginBottom:10,fontSize:13,color:C.orange}}>
          {mb.uyari.metin}
          <button style={{...S.btnS(C.orange,"#fff"),width:"100%",marginTop:8}} disabled={submitting} onClick={()=>bekleGonder("parca",{mat:mb.uyari.mat,zorla:true,aciklama:"Farklı model gerekiyor"})}>Farklı model gerekiyor — yine de beklet</button>
        </div>}
        <div style={S.lbl}>Hangi parça?</div>
        {mb.oneri===null&&<div style={{fontSize:11,color:C.muted,marginBottom:8}}>Yükleniyor…</div>}
        <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:8}}>
          {(mb.oneri||[]).map(o=>(<button key={o.id} disabled={submitting} onClick={()=>bekleGonder("parca",{mat:o.id})} style={cipS}>{o.kisa||o.ad}<span style={{color:Number(o.stok)>0?C.green:C.red}}> · {Number(o.stok)>0?sayi(o.stok):"yok"}</span></button>))}
        </div>
        <input aria-label="Parça ara" style={{...S.inp,marginBottom:sonuc.length?4:10}} placeholder="🔍 Parça ara" value={mb.ara||""} onChange={e=>{const v=e.target.value;setModBekle(m=>m?{...m,ara:v}:m);}}/>
        {sonuc.length>0&&<div style={{background:C.bg,borderRadius:10,padding:4,marginBottom:10}}>{sonuc.map(m=>(
          <button key={m.id} disabled={submitting} onClick={()=>bekleGonder("parca",{mat:m.id})} style={{display:"flex",justifyContent:"space-between",gap:8,width:"100%",padding:"10px 8px",border:"none",background:"transparent",color:C.text,fontSize:13,cursor:"pointer",textAlign:"left",WebkitAppearance:"none",fontFamily:"inherit"}}>
            <span>{m.name}</span><span style={{color:Number(m.current_stock)>0?C.green:C.red,flexShrink:0}}>{Number(m.current_stock)>0?sayi(m.current_stock):"yok"}</span></button>))}</div>}
        <input aria-label="Listede olmayan parça" style={S.inp} placeholder="Listede yoksa yaz (örn. 40'lık küresel vana)" value={mb.not||""} onChange={e=>{const v=e.target.value;setModBekle(m=>m?{...m,not:v}:m);}}/>
        <button style={S.btn((mb.not||"").trim()?C.orange:C.border,(mb.not||"").trim()?"#fff":C.muted)} disabled={submitting||!(mb.not||"").trim()} onClick={()=>bekleGonder("parca",{aciklama:mb.not})}>⏸️ Bu parçayı bekliyorum</button>
        {geriD}
      </>}
      {mb.asama==="servis"&&<>
        <div style={S.lbl}>Hangi firma?</div>
        {mb.firmalar===null&&<div style={{fontSize:11,color:C.muted,marginBottom:8}}>Yükleniyor…</div>}
        <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:10}}>
          {(mb.firmalar||[]).map(f=>(<button key={f} disabled={submitting} onClick={()=>bekleGonder("servis",{firma:f})} style={cipS}>{f}</button>))}
        </div>
        <input aria-label="Firma adı" style={S.inp} placeholder="Başka firma (adını yaz)" value={mb.not||""} onChange={e=>{const v=e.target.value;setModBekle(m=>m?{...m,not:v}:m);}}/>
        <button style={S.btn((mb.not||"").trim()?C.orange:C.border,(mb.not||"").trim()?"#fff":C.muted)} disabled={submitting||!(mb.not||"").trim()} onClick={()=>bekleGonder("servis",{firma:mb.not})}>⏸️ Firmayı bekliyorum</button>
        {geriD}
      </>}
      {mb.asama==="erisim"&&<>
        {satir("🌆","Bugün mesai sonu","16:30'da sana hatırlatılır",()=>bekleGonder("erisim",{erisim:"aksam"}))}
        {satir("🌅","Yarın 09:00","Sabah hatırlatılır",()=>bekleGonder("erisim",{erisim:"sabah"}))}
        {satir("❔","Belirsiz","3 günde bir 'hâlâ bekliyor mu' diye sorulur",()=>bekleGonder("erisim",{erisim:"belirsiz"}))}
        {geriD}
      </>}
    </div></div>);
  };

  // v5.45: işi açan şef/yönetici için "Sorun çözüldü mü?" (48 saat; Telegram'a bağlıysa aynı soru özelden de gider)
  const renderMemnun=()=>{
    if(!canJobAct||!profile)return null;
    const sinir=Date.now()-48*3600000;
    const L=bPJobs.filter(j=>j.status==="done"&&j.created_by===profile.id&&j.completed_at&&new Date(j.completed_at).getTime()>sinir
      &&!(j.memnun!=null&&j.memnun_at&&new Date(j.memnun_at)>=new Date(j.completed_at))
      &&j.completed_by!==profile.id&&j.claimed_by!==profile.id&&!(Array.isArray(j.team)&&j.team.includes(profile.id))
      &&j.is_tipi!=="stok_sayim"&&!memnunGizli.includes(j.id)).slice(0,3);
    if(L.length===0)return null;
    return(<div style={{...S.crd,cursor:"default",marginBottom:12,borderColor:C.green+"55"}}>
      <div style={{fontSize:13,fontWeight:800,marginBottom:2}}>✅ Açtığın işler bitti — sorun çözüldü mü?</div>
      <div style={{fontSize:11,color:C.dim,marginBottom:6}}>👎 dersen iş aynı kişiye yeniden açılır ve karnesine yazılır. Bilmiyorsan ✕.</div>
      {L.map(j=>{const cp=getU(j.completed_by);const acik=memnunAcik===j.id;
        return(<div key={j.id} style={{borderTop:`1px solid ${C.border}`,padding:"8px 0"}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"start"}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:13,fontWeight:600}}>{j.is_no?`#${j.is_no} `:""}{j.title}</div>
              <div style={{fontSize:10,color:C.muted}}>👷 {cp?.full_name||"—"} · {new Date(j.completed_at).toLocaleString("tr-TR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}{j.done_photo?<> · <a href={j.done_photo} target="_blank" rel="noreferrer" style={{color:C.accent}}>📷 fotoğraf</a></>:null}</div>
            </div>
            <button aria-label="Bu işi listeden gizle" style={{...S.btnS(C.bg,C.muted),padding:"6px 10px",minHeight:32}} onClick={()=>memnunGizle(j.id)}>✕</button>
          </div>
          {!acik?<div style={{display:"flex",gap:6,marginTop:6}}>
            <button style={{...S.btnS(C.greenD,C.green),flex:1}} disabled={submitting} onClick={()=>memnunCevap(j,1)}>👍 Çözüldü</button>
            <button style={{...S.btnS(C.redD,C.red),flex:1}} disabled={submitting} onClick={()=>setMemnunAcik(j.id)}>👎 Hâlâ sorun var</button>
          </div>:<div style={{display:"flex",gap:6,marginTop:6,flexWrap:"wrap"}}>
            {[["hic","Hiç yapılmamış"],["kismen","Kısmen yapılmış"],["yine","Yine bozuldu"]].map(([k,t])=>(<button key={k} style={{...S.btnS(C.redD,C.red),flex:"1 1 30%"}} disabled={submitting} onClick={()=>memnunCevap(j,-1,k)}>{t}</button>))}
            <button style={{...S.btnS(C.bg,C.muted),flex:"1 1 100%"}} disabled={submitting} onClick={()=>setMemnunAcik(null)}>↩️ Vazgeç</button>
          </div>}
        </div>);})}
    </div>);
  };

  // v5.45: depo sayımı (kör sayım: sistemdeki sayı kayıttan sonra görünür)
  const renderSayim=()=>{
    const v=sayim.veri,is=v?.is;const g=sayim.giris||{};
    const kalem=Array.isArray(v?.kalemler)?v.kalemler:[];
    const bekleyen=kalem.filter(k=>!k.sayildi),sayilmis=kalem.filter(k=>k.sayildi);
    const ekstra=(sayim.ekstra||[]).map(id=>materials.find(m=>m.id===id)).filter(Boolean);
    const dolu=Object.keys(g).filter(id=>String(g[id]).trim()!==""&&Number.isFinite(Number(String(g[id]).replace(",","."))));
    const ara=(sayim.ekle||"").trim();const bid=selBuilding||profile?.building_id;
    const listede=new Set([...kalem.map(k=>k.material_id),...(sayim.ekstra||[])]);
    const sonuc=ara.length>=2?materials.filter(m=>m.building_id===bid&&(m.tur||"parca")!=="alet"&&!listede.has(m.id)&&trAra(m.name).includes(trAra(ara))).slice(0,8):[];
    const girdi=(id,ad,unit)=>(<input aria-label={`${ad} sayılan`} inputMode="decimal" style={{...S.inp,width:92,marginBottom:0,textAlign:"center",fontSize:17,fontWeight:700,padding:"10px 6px"}} placeholder={unit||"adet"}
      value={g[id]??""} onChange={e=>{const val=e.target.value.replace(/[^0-9.,]/g,"");setSayim(x=>({...x,giris:{...x.giris,[id]:val}}));}}/>);
    const satir=(id,ad,alt,unit)=>(<div key={id} style={{...S.crd,cursor:"default",display:"flex",alignItems:"center",gap:10,padding:"10px 12px"}}>
      <div style={{flex:1,minWidth:0}}><div style={{fontSize:14,fontWeight:700}}>{ad}</div><div style={{fontSize:10,color:C.muted}}>{alt}</div></div>{girdi(id,ad,unit)}</div>);
    const R=sayim.sonuc;
    return(<div>
      <div style={{...S.crd,cursor:"default",borderColor:is?C.purple+"55":C.border}}>
        {is?<><div style={{fontSize:14,fontWeight:800,color:C.purple}}>🧮 Depo sayımı · #{is.is_no}</div>
          <div style={{fontSize:11,color:C.dim,marginTop:2}}>👤 {is.atanan||"ekip"} · {bekleyen.length} kalem kaldı{is.son?` · son: ${fDue(is.son)}`:""}</div></>
          :<><div style={{fontSize:14,fontWeight:800}}>🧮 Stok sayımı</div>
          <div style={{fontSize:11,color:C.dim,marginTop:2}}>Açık sayım yok. Her ayın ilk iş günü 50 kalemlik sayım açılır. İstersen aşağıdakileri şimdi say.</div></>}
        <div style={{fontSize:11,color:C.dim,marginTop:6}}>Rafta gördüğün miktarı yaz. Sistemdeki sayı kayıttan sonra görünür. Fark stok defterine "sayım" olarak işlenir, kimsenin karnesine yazılmaz.</div>
      </div>
      {sayim.yuk&&!v&&<div style={S.emp}>Yükleniyor…</div>}
      {R&&<div style={{...S.crd,cursor:"default",background:R.kapandi?C.greenD:C.card}}>
        <div style={{fontSize:13,fontWeight:800,color:R.kapandi?C.green:C.text,marginBottom:4}}>{R.kapandi?`✅ Sayım tamam — #${R.is_no} kapandı`:`💾 ${R.kalem} kalem kaydedildi`}</div>
        {(R.satirlar||[]).map((x,i)=>{const f=Number(x.fark)||0;return(<div key={i} style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:12,padding:"3px 0"}}>
          <span style={{minWidth:0}}>{x.ad}</span><span style={{flexShrink:0,fontWeight:700,color:f===0?C.green:f<0?C.red:C.blue}}>{sayi(x.sistem)} → {sayi(x.sayilan)}{f===0?" ✓":` (${f>0?"+":""}${sayi(f)})`}{x.tutar!=null&&f!==0?` · ${tlFmt(x.tutar)}`:""}</span></div>);})}
        <button style={{...S.btnS(C.bg,C.muted),marginTop:6}} onClick={()=>setSayim(x=>({...x,sonuc:null}))}>Tamam</button>
      </div>}
      {bekleyen.map(k=>satir(k.material_id,k.ad,`${k.kategori||""}${k.kategori?" · ":""}${k.tur==="sarf"?"sarf":"parça"}`,k.unit))}
      {ekstra.map(m=>satir(m.id,m.name,`${m.category||""} · eklendi`,m.unit))}
      {v&&bekleyen.length===0&&ekstra.length===0&&<div style={{...S.emp,marginBottom:10}}>{is?"Bu sayımın tüm kalemleri sayıldı ✓":"Önerilecek kalem yok"}</div>}
      <input aria-label="Başka kalem ekle" style={{...S.inp,marginBottom:sonuc.length?4:10}} placeholder="➕ Başka kalem say (ara)" value={sayim.ekle||""} onChange={e=>{const val=e.target.value;setSayim(x=>({...x,ekle:val}));}}/>
      {sonuc.length>0&&<div style={{background:C.bg,borderRadius:10,padding:4,marginBottom:10}}>{sonuc.map(m=>(
        <button key={m.id} onClick={()=>setSayim(x=>({...x,ekstra:[...(x.ekstra||[]),m.id].slice(-30),ekle:""}))} style={{display:"flex",justifyContent:"space-between",gap:8,width:"100%",padding:"10px 8px",border:"none",background:"transparent",color:C.text,fontSize:13,cursor:"pointer",textAlign:"left",WebkitAppearance:"none",fontFamily:"inherit"}}>
          <span>{m.name}</span><span style={{color:C.muted,flexShrink:0}}>{m.category||""}</span></button>))}</div>}
      <button style={S.btn(dolu.length?C.accent:C.border,dolu.length?"#fff":C.muted)} disabled={submitting||dolu.length===0} onClick={sayimKaydet}>{submitting?"Kaydediliyor…":dolu.length?`💾 ${dolu.length} kalemi kaydet`:"Saydığın miktarları yaz"}</button>
      {sayilmis.length>0&&<div style={{...S.crd,cursor:"default",marginTop:12}}>
        <div style={{fontSize:12,fontWeight:700,marginBottom:4}}>Bu sayımda sayılanlar ({sayilmis.length})</div>
        {sayilmis.map(k=>{const f=Number(k.fark)||0;return(<div key={k.material_id} style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:12,padding:"3px 0"}}>
          <span style={{minWidth:0}}>{k.ad}</span><span style={{flexShrink:0,color:f===0?C.green:f<0?C.red:C.blue,fontWeight:700}}>{sayi(k.sayilan)}{f===0?" ✓":` (${f>0?"+":""}${sayi(f)})`}</span></div>);})}
      </div>}
      {Array.isArray(v?.son)&&v.son.length>0&&<div style={{...S.crd,cursor:"default",marginTop:12}}>
        <div style={{fontSize:12,fontWeight:700,marginBottom:4}}>Son sayımlar</div>
        {v.son.slice(0,12).map((x,i)=>{const f=Number(x.fark)||0;return(<div key={i} style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,padding:"3px 0",borderTop:i?`1px solid ${C.border}`:"none"}}>
          <span style={{minWidth:0}}>{x.ad}<span style={{color:C.muted}}> · {x.kim||"?"} · {x.at?new Date(x.at).toLocaleDateString("tr-TR",{day:"numeric",month:"short"}):""}</span></span>
          <span style={{flexShrink:0,color:f===0?C.green:f<0?C.red:C.blue,fontWeight:700}}>{f===0?"✓":`${f>0?"+":""}${sayi(f)}`}{x.tutar!=null&&f!==0?` · ${tlFmt(x.tutar)}`:""}</span></div>);})}
      </div>}
    </div>);
  };

  // v5.45: birim fiyat girişi — en çok çıkan 50 kalem (çıkışların büyük kısmı)
  const renderFiyat=()=>{
    const F=sayim.fiyat;const fg=sayim.fiyatGiris||{};
    if(!F)return <div style={S.emp}>Yükleniyor…</div>;
    const L=Array.isArray(F.kalemler)?F.kalemler:[];const girilen=L.filter(k=>k.fiyat!=null).length;
    return(<div>
      <div style={{...S.crd,cursor:"default"}}>
        <div style={{fontSize:14,fontWeight:800}}>💰 Birim fiyat</div>
        <div style={{fontSize:11,color:C.dim,marginTop:2}}>Son 6 ayda en çok çıkan {L.length} kalem{F.kapsam!=null?` — depo çıkışlarının %${F.kapsam}'i`:""}. Fiyatı girilen: <b style={{color:girilen===L.length&&L.length?C.green:C.orange}}>{girilen}/{L.length}</b></div>
        <div style={{fontSize:11,color:C.dim,marginTop:4}}>Son alış fiyatını yaz, dışarı dokununca kaydolur. Performans raporundaki maliyet ve sayım farkı tutarı bununla hesaplanır.</div>
        {F.hata&&<div style={{fontSize:12,color:C.red,marginTop:6}}>{F.hata}</div>}
      </div>
      {L.map(k=>(<div key={k.id} style={{...S.crd,cursor:"default",display:"flex",alignItems:"center",gap:10,padding:"10px 12px"}}>
        <div style={{flex:1,minWidth:0}}><div style={{fontSize:13,fontWeight:700}}>{k.ad}</div>
          <div style={{fontSize:10,color:C.muted}}>{k.cikis} çıkış · {sayi(k.miktar)} {k.unit||""}{k.tur==="sarf"?" · sarf":""}</div></div>
        <input aria-label={`${k.ad} birim fiyat`} inputMode="decimal" style={{...S.inp,width:104,marginBottom:0,textAlign:"right",padding:"10px 8px",fontSize:15,borderColor:k.fiyat!=null?C.green+"88":"#D0D5DD"}} placeholder="₺"
          value={fg[k.id]??(k.fiyat!=null?String(k.fiyat).replace(".",","):"")}
          onChange={e=>{const val=e.target.value;setSayim(x=>({...x,fiyatGiris:{...(x.fiyatGiris||{}),[k.id]:val}}));}}
          onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}
          onBlur={e=>{if(fg[k.id]!==undefined)fiyatKaydet(k,e.target.value);}}/>
      </div>))}
      {L.length===0&&<div style={S.emp}>Son 6 ayda depo çıkışı yok</div>}
    </div>);
  };

  // v5.45: performans eki — bekleme, memnuniyet, tekrar, depo/maliyet
  const renderFazB=(F)=>{
    const K=F.kapanis||{},D=F.depo||{},Tk=F.tekrar||{},Sy=F.sayim||{};
    const yz=(a,b)=>b>0?Math.round(100*a/b):null;
    const kutu=(v,ad,renk)=>(<div style={{background:C.bg,borderRadius:10,padding:"8px 4px",textAlign:"center"}}><div style={{fontSize:16,fontWeight:800,color:renk||C.text}}>{v??"—"}</div><div style={{fontSize:10,color:C.muted}}>{ad}</div></div>);
    const fo=yz(K.fotolu||0,K.kapanan||0),ml=yz(K.malzemeli||0,K.kapanan||0),cev=(K.evet||0)+(K.hayir||0),mem=yz(K.evet||0,cev),ib=yz(D.ise_bagli||0,D.cikis||0);
    const td={padding:"5px 3px",whiteSpace:"nowrap"};
    const B=Array.isArray(F.bekleme)?F.bekleme:[];
    return(<div style={{marginBottom:12}}>
      <div style={{fontSize:13,fontWeight:800,margin:"8px 0 6px"}}>✅ Kapanış ve memnuniyet</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginBottom:6}}>
        {kutu(K.kapanan||0,"Kapanan iş")}{kutu(fo!=null?`%${fo}`:"—","Fotoğraflı",fo==null?null:fo>=90?C.green:fo>=50?C.orange:C.red)}{kutu(ml!=null?`%${ml}`:"—","Malzemeli")}
        {kutu(K.evet||0,"👍 Çözüldü",K.evet?C.green:null)}{kutu(K.hayir||0,"👎 Geri döndü",K.hayir?C.red:null)}{kutu(mem!=null?`%${mem}`:"—","Memnuniyet",mem==null?null:mem>=90?C.green:mem>=70?C.orange:C.red)}
      </div>
      {(Array.isArray(F.geri_kisi)&&F.geri_kisi.length>0||K.haksiz>0)&&<div style={{fontSize:11,color:C.dim,marginBottom:6}}>🔁 Geri dönen: {(F.geri_kisi||[]).map(x=>`${x.ad} ${x.n}`).join(" · ")||"—"}{K.haksiz?` · ⚖️ haksız şikâyet ${K.haksiz}`:""}</div>}
      <div style={{fontSize:13,fontWeight:800,margin:"10px 0 6px"}}>⏸️ Bekleme</div>
      {B.length===0?<div style={{fontSize:11,color:C.muted,marginBottom:6}}>Bu dönemde beklemeye alınan iş yok</div>:
        <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}>
          <thead><tr style={{color:C.muted,textAlign:"left"}}>{["Neden","İş","Toplam","Ort.","Açık"].map(h=><th key={h} style={{...td,fontWeight:600}}>{h}</th>)}</tr></thead>
          <tbody>{B.map(b=>(<tr key={b.neden} style={{borderTop:`1px solid ${C.border}`}}><td style={{...td,fontWeight:600}}>{BEKLE_AD[b.neden]||b.ad}</td><td style={td}>{b.n}</td><td style={td}>{nf1(b.saat)} sa</td><td style={td}>{nf1(b.ort)} sa</td><td style={{...td,color:b.acik?C.orange:C.text}}>{b.acik}</td></tr>))}</tbody>
        </table></div>}
      {Array.isArray(F.firmalar)&&F.firmalar.length>0&&<div style={{fontSize:11,color:C.dim,marginTop:4}}>🏢 {F.firmalar.map(f=>`${f.firma}: ${f.n} iş, ort. ${nf1(f.ort)} sa${f.acik?` (${f.acik} açık)`:""}`).join(" · ")}</div>}
      {Array.isArray(F.parcalar)&&F.parcalar.length>0&&<div style={{fontSize:11,color:C.dim,marginTop:4}}>🔩 En çok beklenen: {F.parcalar.map(x=>`${x.ad} (${x.n})`).join(", ")}</div>}
      <div style={{fontSize:13,fontWeight:800,margin:"10px 0 6px"}}>🔁 Tekrar arıza</div>
      <div style={{fontSize:12}}>Aday {Tk.aday||0} · onaylı {Tk.onay||0}{Tk.onay?` (işçilik ${Tk.iscilik||0} · malzeme ${Tk.malzeme||0} · kullanım ${Tk.kullanim||0} · eskime ${Tk.eskime||0})`:""} · farklı iş {Tk.red||0}{Tk.bekleyen?<span style={{color:C.orange}}> · karar bekleyen {Tk.bekleyen}</span>:null}</div>
      {Array.isArray(F.tekrar_kisi)&&F.tekrar_kisi.length>0&&<div style={{fontSize:11,color:C.orange,marginTop:2}}>İşçilik tekrarı: {F.tekrar_kisi.map(x=>`${x.ad} ${x.n}`).join(" · ")}</div>}
      <div style={{fontSize:13,fontWeight:800,margin:"10px 0 6px"}}>📦 Depo ve maliyet</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginBottom:6}}>
        {kutu(D.cikis||0,"Depo çıkışı")}{kutu(ib!=null?`%${ib}`:"—","İşe bağlı",ib==null?null:ib>=70?C.green:ib>=40?C.orange:C.red)}{kutu(tlFmt(D.is_tutar),"İşlere giden")}
      </div>
      <div style={{fontSize:11,color:C.dim}}>Toplam çıkış {tlFmt(D.tutar)} · fiyatı girilen çıkış %{D.fiyatli??0}{Sy.kalem?` · sayım: ${Sy.kalem} kalem, ${Sy.farkli} farklı (${tlFmt(Sy.tutar)})`:""}</div>
      {Array.isArray(F.pahali_isler)&&F.pahali_isler.length>0&&<div style={{marginTop:6}}>{F.pahali_isler.map(x=>(<div key={x.is_no} style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,padding:"3px 0",borderTop:`1px solid ${C.border}`}}>
        <span style={{minWidth:0}}>#{x.is_no} {x.baslik}<span style={{color:C.muted}}> · {x.malzeme}</span></span><b style={{flexShrink:0}}>{tlFmt(x.tutar)}</b></div>))}</div>}
      {(D.fiyatli??0)<70&&canEditFault&&<div style={{fontSize:10,color:C.orange,marginTop:4}}>Maliyet için Depo → 💰 Fiyat'tan en çok çıkan 50 kalemin fiyatını gir.</div>}
    </div>);
  };

  const renderPaste=()=>{
    if(!modPaste)return null;const items=modPaste.items;
    const set=(k,p)=>setModPaste(m=>m&&m.items?{...m,items:m.items.map(x=>x.k===k?{...x,...p}:x)}:m);
    const nSec=(items||[]).filter(x=>x.sec).length;
    const mini=(on,bg)=>({...S.btnS(on?bg:C.bg,on?"#fff":C.muted),minHeight:30,padding:"4px 10px",fontSize:11});
    return(<div data-geri="1" style={S.mod} onClick={()=>{if(!submitting)setModPaste(null);}}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:17,fontWeight:700,marginBottom:4}}>📋 WhatsApp'tan iş aç</div>
      {!items&&<>
        <div style={{fontSize:12,color:C.dim,marginBottom:10}}>WhatsApp'ta mesaja basılı tut → Kopyala. Birden fazla mesajı seçip birlikte kopyalayabilirsin. Her mesaj ayrı iş olur ve en az işi olana otomatik atanır.</div>
        <textarea style={{...S.inp,minHeight:150}} placeholder="Mesajları buraya yapıştır" value={modPaste.txt} onChange={e=>setModPaste({...modPaste,txt:e.target.value})}/>
        <button style={S.btn(C.accent)} disabled={!modPaste.txt.trim()} onClick={()=>pasteParse(modPaste.txt)}>Mesajları ayır →</button>
      </>}
      {items&&<>
        <div style={{fontSize:12,color:C.dim,marginBottom:10}}>{items.length} mesaj bulundu. İş olmayanların (teşekkür, ekipten cevap, açıkta benzeri olan) işareti kaldırıldı — kontrol et.</div>
        {items.map(x=>(<div key={x.k} style={{border:`1px solid ${x.sec?C.accent:C.border}`,borderRadius:12,padding:10,marginBottom:8,background:x.sec?C.accentD:"transparent"}}>
          <label style={{display:"flex",gap:8,alignItems:"flex-start",cursor:"pointer"}}>
            <input type="checkbox" checked={x.sec} onChange={e=>set(x.k,{sec:e.target.checked})} style={{width:20,height:20,marginTop:2,flexShrink:0}}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:13,fontWeight:600,wordBreak:"break-word",whiteSpace:"pre-wrap"}}>{x.metin}</div>
              <div style={{fontSize:10,color:C.muted,marginTop:2}}>{x.kim||"—"}{x.saat?` · ${x.saat}`:""}{x.loc?` · 📍 ${x.loc}`:""}{x.ekipten?" · ekipten":""}{x.benzer?" · ⚠ benzer iş açık":""}</div>
            </div></label>
          {x.sec&&<div style={{display:"flex",gap:6,marginTop:8,flexWrap:"wrap"}}>
            {[["mekanik","⚙️ Mekanik"],["elektrik","⚡ Elektrik"]].map(([k,l])=>(<button key={k} onClick={()=>set(x.k,{dept:k})} style={mini(x.dept===k,C.accent)}>{l}</button>))}
            <button onClick={()=>set(x.k,{pri:x.pri==="acil"?"normal":"acil"})} style={mini(x.pri==="acil",C.red)}>{x.pri==="acil"?"🔴 Acil":"🟡 Normal"}</button>
          </div>}
        </div>))}
        <button style={S.btn(C.accent)} disabled={submitting||nSec===0} onClick={createPasted}>{submitting?"Açılıyor…":`🤖 ${nSec} iş aç — otomatik dağıt`}</button>
        <button style={S.btn(C.bg,C.muted)} disabled={submitting} onClick={()=>setModPaste({txt:modPaste.txt,items:null})}>← Metne dön</button>
      </>}
      <button style={S.btn(C.bg,C.muted)} disabled={submitting} onClick={()=>setModPaste(null)}>Kapat</button>
    </div></div>);
  };

  const renderNightPick=()=>{
    if(!modNightPick)return null;
    return(<div data-geri="1" style={S.mod} onClick={()=>setModNightPick(null)}><div style={S.modC} onClick={e=>e.stopPropagation()}><div style={S.modH}/>
      <div style={{fontSize:16,fontWeight:700,marginBottom:4}}>🌙 Geceye Devret</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:14}}>{modNightPick.title}</div>
      <div style={S.lbl}>Bu gecenin nöbetçileri — birden fazla seçebilirsin</div>
      {(()=>{const dep=modNightPick.department||"mekanik";
        const diger=bProfiles.filter(u=>u.active&&(u.department||"mekanik")===dep&&(u.user_role==="personnel"||u.user_role==="viewer"||u.job_manager||u.user_role==="chef")&&!nightCrew.some(c=>c.id===u.id));
        const kisi=(u,soluk)=>{const k=nightSel.indexOf(u.id);return(<button key={u.id} style={{...S.btn(k>=0?C.blueD:C.bg,k>=0?C.blue:(soluk?C.muted:C.text)),textAlign:"left"}} disabled={submitting}
          onClick={()=>setNightSel(k>=0?nightSel.filter(x=>x!==u.id):[...nightSel,u.id])}>{k>=0?(k===0?"★ ":"✓ "):"○ "}🌙 {u.full_name}{pushOff(u.id)?" 🔕":""}</button>);};
        return(<>{nightCrew.map(u=>kisi(u,false))}
          {diger.length>0&&<><div style={{...S.lbl,marginTop:10}}>Diğer — bu gece nöbette değil</div>{diger.map(u=>kisi(u,true))}</>}</>);})()}
      <button style={S.btn(C.blue)} disabled={submitting||nightSel.length===0} onClick={()=>pjToNight(modNightPick,nightSel)}>{nightSel.length===0?"Kişi seç":`🌙 Geceye devret — ${nightSel.length} kişi`}</button>
      <button style={S.btn(C.border,C.text)} onClick={()=>setModNightPick(null)}>İptal</button>
    </div></div>);
  };

  // Onaylayana gösterilecek mesai uyarıları (veri değişmez, sadece dikkat çeker)
  const otWarn=(o)=>{
    const w=[];const st=o.start_time?.slice(0,5),et=o.end_time?.slice(0,5);
    if(st&&et&&st===et)w.push("başlangıç ve bitiş aynı saat");
    else if(otCheck(o.work_date,st,et,o.overtime_type,otNextFree(o.personnel_id,o.work_date)).late)w.push("ertesi iş günü 08:00'i geçiyor");
    if(Number(o.hours)>OT_LONG)w.push(`${fNum(o.hours)} sa, 12 saatten uzun`);
    const lv=bLeaves.find(l=>l.personnel_id===o.personnel_id&&l.status!=="rejected"&&l.leave_type!=="hourly"&&Array.isArray(l.dates)&&l.dates.includes(o.work_date));
    if(lv)w.push("aynı gün izin kaydı var");
    return w;
  };
  async function doReviewOT(o){
    setSubmitting(true);
    try{const{error}=await updateOvertime(o.id,{reviewed_at:new Date().toISOString()});if(error)throw error;await fetchOvertimes();setSelOT(x=>x&&x.id===o.id?{...x,reviewed_at:new Date().toISOString(),reviewed_by:profile.id}:x);setToast("Kontrol edildi olarak işaretlendi");}
    catch(e){setToast("Hata: "+(e?.message||""));}
    setSubmitting(false);
  }
  const otWarnBox=(o,mb=8)=>{const w=otWarn(o);if(!w.length)return null;return(<div style={{background:C.redD,border:`1px solid ${C.red}33`,borderRadius:10,padding:"8px 10px",marginBottom:mb}}><div style={{fontSize:12,fontWeight:700,color:C.red}}>Kontrol et: {w.join(" · ")}</div></div>);};
  const navItems=isAmir?[{k:"faults",i:"🔧",l:"Arızalar"}]:isAdmin?[{k:"dashboard",i:"📊",l:"Özet"},{k:"faults",i:"🔧",l:"İşler"},{k:"depo",i:"📦",l:"Depo"},{k:"calendar",i:"📅",l:"Takvim"},{k:"approvals",i:"✅",l:"Onaylar"},{k:"admin",i:"⚙️",l:"Yönetim"}]:(isChef||isViewer)?[{k:"dashboard",i:"📊",l:"Özet"},{k:"faults",i:"🔧",l:"İşler"},{k:"depo",i:"📦",l:"Depo"},{k:"calendar",i:"📅",l:"Takvim"},{k:"approvals",i:isViewer?"👁":"✅",l:isViewer?"Takip":"Onaylar"}]:[{k:"dashboard",i:"📊",l:"Özet"},{k:"faults",i:"🔧",l:"İşler"},{k:"depo",i:"📦",l:"Depo"},{k:"calendar",i:"📅",l:"Takvim"}];
  const a2=(pg,k)=>pg===k||(k==="dashboard"&&["person","aylik","yuk","arsiv","kontrol"].includes(pg))||(k==="admin"&&(pg==="otpay"||pg==="otadj"));
  const roleLabel=isAdmin?"Yönetici":isChef?"Şef":isViewer?"İzleyici":isAmir?"Amir":"Personel";
  const renderMe=()=>{
    if(!showMe)return null;
    const row={width:"100%",minHeight:52,border:"none",background:"transparent",padding:"0 4px",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,fontSize:15,fontWeight:500,fontFamily:"inherit",color:C.text,borderBottom:`1px solid ${C.border}`,cursor:"pointer",textAlign:"left",WebkitAppearance:"none"};
    const lft={display:"flex",alignItems:"center",gap:12};
    const dept=profile?.department==="elektrik"?"Elektrik":profile?.department==="mekanik"?"Mekanik":"";
    return(<div data-geri="1" style={S.mod} onClick={()=>setShowMe(false)}><div style={S.modC} onClick={e=>e.stopPropagation()}>
      <div style={S.modH}/>
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
        <div style={{width:52,height:52,minWidth:52,borderRadius:26,background:C.accent,color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,fontSize:17}}>{ini(profile.full_name)}</div>
        <div style={{minWidth:0}}>
          <div style={{fontSize:19,fontWeight:700,letterSpacing:"-0.01em"}}>{profile.full_name}</div>
          <div style={{fontSize:13,color:C.dim}}>{[roleLabel,curBuildingName,dept].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:"0 12px"}}>
        <button style={row} disabled={pushReady||!pushChecked} onClick={()=>{if(!pushReady&&pushChecked)enablePush();}}><span style={lft}><Ico n="bell" s={20}/>Bildirimler</span><span style={{fontSize:13,fontWeight:600,color:pushReady?C.green:C.accent}}>{!pushChecked?"…":pushReady?"Açık":pushOther?"Bu telefona al":"Aç"}</span></button>
        {tgDurum&&tgDurum.bot&&<button style={row} disabled={submitting} onClick={()=>{if(tgDurum.bagli)unlinkTelegram();else linkTelegram();}}><span style={lft}><span style={{fontSize:18,width:20,textAlign:"center"}}>📲</span>Telegram</span><span style={{fontSize:13,fontWeight:600,color:tgDurum.bagli?C.green:"#229ED9"}}>{tgDurum.bagli?`Bağlı${tgDurum.kullanici?" · @"+tgDurum.kullanici:""}`:"Bağla"}</span></button>}
        <button style={row} onClick={()=>{setShowMe(false);setShowPWA(true);}}><span style={lft}><Ico n="phone" s={20}/>Ana ekrana ekle</span><span style={{color:C.muted}}><Ico n="chev" s={18}/></span></button>
        <button style={{...row,borderBottom:"none",color:C.red}} onClick={()=>{setShowMe(false);doLogout();}}><span style={lft}><Ico n="logout" s={20}/>Çıkış yap</span></button>
      </div>
      <button style={S.btn(C.border,C.text)} onClick={()=>setShowMe(false)}>Kapat</button>
      <div style={{fontSize:12,color:C.muted,textAlign:"center",marginTop:14}}>Sürüm {APP_VERSION}</div>
    </div></div>);
  };

  return(
    <div style={S.app}>
      {band}
      <div ref={hdrRef} style={S.hdr}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
          <div style={{display:"flex",alignItems:"center",gap:10,minWidth:0}}>
            <div style={{width:36,height:36,minWidth:36,borderRadius:10,background:C.accent,color:"#fff",display:"flex",alignItems:"center",justifyContent:"center"}}><Ico n="wrench" s={20} w={2}/></div>
            <div style={{minWidth:0}}><div style={{fontSize:16,fontWeight:700,letterSpacing:"-0.01em"}}>Teknik Takip</div><div style={{fontSize:12,color:C.dim,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{curBuildingName||"İBB"}</div></div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            <button aria-label={unreadNotifs>0?`Bildirimler, ${unreadNotifs} yeni`:"Bildirimler"} onClick={()=>{setShowNotifs(!showNotifs);try{localStorage.setItem("notif_seen",new Date().toISOString());}catch(e){}}} style={{width:44,height:44,borderRadius:22,border:`1px solid ${C.border}`,background:C.card,color:C.text,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",position:"relative",padding:0,WebkitAppearance:"none"}}><Ico n="bell" s={20}/>{unreadNotifs>0&&<span style={{position:"absolute",top:-2,right:-2,minWidth:18,height:18,padding:"0 4px",boxSizing:"border-box",borderRadius:9,background:C.red,color:"#fff",fontSize:10,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",border:`2px solid ${C.card}`}}>{unreadNotifs>9?"9+":unreadNotifs}</span>}</button>
            <button aria-label="Hesabım" onClick={()=>setShowMe(true)} style={{width:44,height:44,borderRadius:22,border:"none",background:C.accent,color:"#fff",fontSize:14,fontWeight:700,fontFamily:"inherit",cursor:"pointer",padding:0,WebkitAppearance:"none"}}>{ini(profile.full_name)}</button>
          </div>
        </div>
        {/* Bina seçimi */}
        {canSwitchBuilding&&buildings.length>1&&<div style={{display:"flex",gap:6,marginTop:10,overflowX:"auto",paddingBottom:2}}>
          {buildings.map(b=><button key={b.id} style={{minHeight:32,padding:"0 14px",borderRadius:999,border:"1px solid "+(selBuilding===b.id?C.accent:C.border),background:selBuilding===b.id?C.accentD:C.card,color:selBuilding===b.id?C.accent:C.dim,fontSize:12,fontWeight:600,fontFamily:"inherit",cursor:"pointer",whiteSpace:"nowrap"}} onClick={()=>setSelBuilding(b.id)}>{b.short_name||b.name}</button>)}
        </div>}
      </div>
      <div style={S.cnt}>
        {updateAvailable&&<div style={{display:"flex",alignItems:"center",gap:10,background:C.greenD,border:`1px solid ${C.green}33`,borderRadius:14,padding:"10px 12px",marginBottom:12}}><span style={{fontSize:13,color:C.text,flex:1,fontWeight:600}}>Yeni sürüm hazır</span><button onClick={forceUpdate} style={{...S.btnS(C.green,"#fff"),whiteSpace:"nowrap"}}>Güncelle</button></div>}
        {pushChecked&&!pushReady&&profile&&<div style={{display:"flex",alignItems:"center",gap:10,background:C.accentD,border:`1px solid ${C.accent}33`,borderRadius:14,padding:"10px 12px",marginBottom:12,color:C.accent}}><Ico n="bell" s={20}/><span style={{fontSize:13,color:C.text,flex:1}}>{pushOther?"Bildirimlerin şu an bu telefona gelmiyor":"Onay, arıza ve iş uyarıları telefonuna düşsün"}</span><button onClick={enablePush} style={{...S.btnS(C.accent,"#fff"),whiteSpace:"nowrap"}}>{pushOther?"Bu telefona al":"Aç"}</button></div>}
        {tgDurum&&tgDurum.bot&&!tgDurum.bagli&&!tgGizle&&profile&&!isAmir&&<div style={{display:"flex",alignItems:"center",gap:10,background:"#E8F4FB",border:"1px solid #229ED933",borderRadius:14,padding:"10px 12px",marginBottom:12}}>
          <span style={{fontSize:20}}>📲</span>
          <span style={{fontSize:13,color:C.text,flex:1}}>Atanan işler Telegram'a düşsün, düğmeyle üstlen/bitir</span>
          <button onClick={linkTelegram} disabled={submitting} style={{...S.btnS("#229ED9","#fff"),whiteSpace:"nowrap"}}>Bağla</button>
          <button aria-label="Gizle" onClick={()=>{setTgGizle(true);try{localStorage.setItem("tg_banner_gizle",String(Date.now()+7*86400000));}catch(e){}}} style={{background:"none",border:"none",color:C.muted,fontSize:16,cursor:"pointer",padding:4}}>✕</button>
        </div>}
        {page==="dashboard"&&renderDashboard()}
        {page==="person"&&renderPersonDetail()}
        {page==="faults"&&renderFaults()}
        {page==="depo"&&renderDepo()}
        {page==="calendar"&&renderCalendar()}
        {page==="approvals"&&renderApprovals()}
        {page==="admin"&&renderAdmin()}
        {page==="otpay"&&renderOtPay()}
        {page==="otadj"&&renderAdj()}
        {page==="yuk"&&canJobAct&&<Yuk T={aylikT} tik={yukTik} onGeri={()=>setPage(anaSayfa)}/>}
        {page==="kontrol"&&canJobAct&&<Kontrol T={aylikT} onGeri={()=>setPage(anaSayfa)}/>}
        {page==="aylik"&&canJobAct&&<Aylik T={aylikT} kisiler={bProfiles} tik={zorTik} onGeri={()=>setPage(anaSayfa)} onDegisti={fetchPendingJobs} onArsiv={()=>setPage("arsiv")}/>}
        {page==="arsiv"&&canJobAct&&<Arsiv T={aylikT} onGeri={()=>setPage("aylik")}/>}
      </div>
      <div style={S.nav}>{navItems.map(n=>(<button key={n.k} aria-current={a2(page,n.k)?"page":undefined} style={S.navB(a2(page,n.k))} onClick={()=>{setPage(n.k);setSelPerson(null);if(n.k==="faults")setFaultTab("jobs");if(n.k!=="calendar"){setCalMode("view");setCalSel([]);}}}><Ico n={n.k==="approvals"&&isViewer?"eye":n.k==="faults"&&!isAmir?"wrench":(NAV_ICO[n.k]||"home")} s={24} w={a2(page,n.k)?2:1.8}/>{n.l}{n.k==="approvals"&&((canApprove&&totPend>0)||(isViewer&&allPendCount>0))&&<div style={S.dot}/>}{n.k==="faults"&&pjOverdue.length>0&&<div style={S.dot}/>}{n.k==="depo"&&criticalCount>0&&<div style={S.dot}/>}</button>))}</div>
      {modDuz&&canJobAct&&<IsDuzelt key={modDuz.id} T={aylikT} is={modDuz} kisiler={bProfiles} onKapat={()=>setModDuz(null)} onKaydedildi={()=>{setModDuz(null);fetchPendingJobs();}}/>}
      {renderNewOT()}
      {renderNewFault()}
      {renderFaultDetail()}
      {renderMaterialDetail()}
      {renderStockOutModal()}
      {renderStockInModal()}
      {renderNewMatModal()}
      {renderBulkUploadModal()}
      {renderAddUser()}
      {renderEditUser()}
      {renderOTDetail()}
      {renderAdjSheet()}
      {renderLVDetail()}
      {renderDayDetail()}
      {renderAddFMat()}
      {renderMtDone()}
      {modEditPlan&&<PlanDuzenle key={modEditPlan.id} T={aylikT} plan={modEditPlan} isGunu={isWorkday} onKapat={()=>setModEditPlan(null)} onKaydedildi={()=>{setModEditPlan(null);setBakimTik(t=>t+1);fetchMaintPlans();}}/>}
      {modForm&&!isAmir&&<CihazFormlari key={modForm.plan.id+modForm.donem} T={aylikT} plan={modForm.plan} donem={modForm.donem} ben={profile?.id} yonetir={canJobAct} kisiler={profiles} onKapat={()=>setModForm(null)} onDegisti={()=>{setBakimTik(t=>t+1);fetchMaintLogs();}} onPlan={()=>{setModEditPlan(modForm.plan);setModForm(null);}}/>}
      {renderPlanNew()}
      {renderNightPick()}
      {renderAssignPick()}
      {renderDone()}
      {renderBekle()}
      {renderPaste()}
      {renderZorOnay()}
      {renderZorluk()}
      {nbHedef&&canShiftEdit&&<NobetDegistir key={nbHedef.gun+nbHedef.tur+(nbHedef.satir?.id||nbHedef.bolum||"")} T={aylikT} hedef={nbHedef} kisiler={bProfiles} gunler={shByDate} izinler={bLeaves} isGunu={isWorkday} bugun={bugun} ben={profile?.id} onKapat={()=>setNbHedef(null)} onBitti={()=>{setNbHedef(null);setNbTik(t=>t+1);fetchShifts();fetchAttendance();}}/>}
      {renderAbsSheet()}
      {showMtDP&&<CustomDatePicker value={mtForm.done_date||todayStr()} onChange={v=>setMtForm(p=>({...p,done_date:v}))} onClose={()=>setShowMtDP(false)}/>}
      {showDatePicker&&<CustomDatePicker value={otForm.date||todayStr()} onChange={v=>setOtForm(p=>({...p,date:v}))} onClose={()=>setShowDatePicker(false)}/>}
      {showStartTP&&<CustomTimePicker value={otForm.startTime||"17:00"} onChange={v=>setOtForm(p=>({...p,startTime:v,longOk:false}))} onClose={()=>setShowStartTP(false)} label="Başlangıç Saati"/>}
      {showEndTP&&<CustomTimePicker value={otForm.endTime||"18:00"} onChange={v=>setOtForm(p=>({...p,endTime:v,longOk:false}))} onClose={()=>setShowEndTP(false)} label="Bitiş Saati"/>}
      {showPWA&&<PWAInstallGuide onClose={()=>setShowPWA(false)}/>}
      {renderMe()}
      {showNotifs&&<div data-geri="1" style={{position:"fixed",top:0,left:0,right:0,bottom:0,background:"rgba(16,24,40,0.4)",zIndex:250}} onClick={()=>setShowNotifs(false)}>
        <div style={{position:"absolute",top:Math.max(8+topInset,(hdrRef.current?hdrRef.current.getBoundingClientRect().bottom:64+topInset)+6),right:8,width:"calc(100% - 16px)",maxWidth:360,maxHeight:"70"+VH,background:C.card,borderRadius:16,border:`1px solid ${C.border}`,overflow:"hidden",boxShadow:"0 20px 48px rgba(16,24,40,0.16)"}} onClick={e=>e.stopPropagation()}>
          <div style={{padding:"14px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div style={{fontSize:16,fontWeight:700}}>Bildirimler</div>
            <button aria-label="Kapat" onClick={()=>setShowNotifs(false)} style={{width:44,height:44,margin:"-10px -10px -10px 0",background:"none",border:"none",color:C.dim,fontSize:18,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
          </div>
          <div style={{overflowY:"auto",maxHeight:`calc(70${VH} - 50px)`,padding:8}}>
            {notifications.length===0?<div style={{padding:30,textAlign:"center",color:C.dim,fontSize:13}}>Bildirim yok ✓</div>:
            notifications.map(n=>(
              <div key={n.id} style={{display:"flex",gap:10,padding:"10px 8px",borderBottom:`1px solid ${C.border}`,cursor:["review","stock","pend","mtlate","mtnow","pjnight","fmwait","shnight","shsub","absflag","absmgr","jobacil","joblate","nbbos"].includes(n.id)?"pointer":"default"}} onClick={()=>{
                if(n.id==="review"){setPage("faults");setFaultTab("active");setShowNotifs(false);}
                else if(n.id==="nbbos"&&nbYakin[0]){setShowNotifs(false);nobeteGit(nbYakin[0].gun,{...nbYakin[0],satir:null});}
                else if(n.id==="absflag"&&myOpenFlags[0]){openLeaveFor(myOpenFlags[0].flag_date);}
                else if(n.id==="absmgr"){setPage("dashboard");setShowNotifs(false);}
                else if(n.id==="jobacil"||n.id==="joblate"){setPage("faults");setFaultTab("jobs");setShowNotifs(false);}
                else if(n.id==="shnight"||n.id==="shsub"){setPage("calendar");setCalTab("shift");setShScope("me");setShowNotifs(false);}
                else if(n.id==="stock"){setPage("depo");setDepoTab("purchase");setShowNotifs(false);}
                else if(n.id==="pend"){setPage("approvals");setShowNotifs(false);}
                else if(n.id==="mtlate"){setPage("faults");setFaultTab("bakim");setMtView("overdue");setShowNotifs(false);}
                else if(n.id==="mtnow"){setPage("faults");setFaultTab("bakim");setMtView("month");setShowNotifs(false);}
                else if(n.id==="pjnight"){setPage("faults");setFaultTab("jobs");setPjTab("night");setShowNotifs(false);}
                else if(n.id==="fmwait"){setPage("faults");setFaultTab("active");setShowNotifs(false);}
              }}>
                <div style={{fontSize:20,flexShrink:0}}>{n.icon}</div>
                <div style={{flex:1}}>
                  <div style={{fontSize:13,fontWeight:600,color:n.type==="error"?C.red:n.type==="warning"?C.orange:C.green}}>{n.text}</div>
                  {n.time&&<div style={{fontSize:10,color:C.muted,marginTop:2}}>{(()=>{try{const d=new Date(n.time);const diff=Math.round((Date.now()-d.getTime())/60000);if(diff<60)return diff+" dk önce";if(diff<1440)return Math.round(diff/60)+" saat önce";return Math.round(diff/1440)+" gün önce";}catch(e){return"";}})()}</div>}
                </div>
                {["review","stock","pend","mtlate","mtnow","pjnight","fmwait","shnight","shsub","absflag","absmgr","jobacil","joblate","nbbos"].includes(n.id)&&<div style={{color:C.accent,fontSize:16,alignSelf:"center"}}>›</div>}
              </div>
            ))}
          </div>
        </div>
      </div>}
      {showHourlyDatePicker&&<CustomDatePicker value={hourlyForm.date||todayStr()} onChange={v=>setHourlyForm(p=>({...p,date:v}))} onClose={()=>setShowHourlyDatePicker(false)}/>}
      {showHourlyStartTP&&<CustomTimePicker value={hourlyForm.startTime||"08:00"} onChange={v=>setHourlyForm(p=>({...p,startTime:v}))} onClose={()=>setShowHourlyStartTP(false)} label="Çıkış Saati"/>}
      {showHourlyEndTP&&<CustomTimePicker value={hourlyForm.endTime||"17:00"} onChange={v=>setHourlyForm(p=>({...p,endTime:v}))} onClose={()=>setShowHourlyEndTP(false)} label="Dönüş Saati"/>}
      {showEditStartTP&&editOT&&<CustomTimePicker value={editOT.start_time||"17:00"} onChange={v=>setEditOT(p=>({...p,start_time:v}))} onClose={()=>setShowEditStartTP(false)} label="Başlangıç Düzelt"/>}
      {showEditEndTP&&editOT&&<CustomTimePicker value={editOT.end_time||"18:00"} onChange={v=>setEditOT(p=>({...p,end_time:v}))} onClose={()=>setShowEditEndTP(false)} label="Bitiş Düzelt"/>}
      {showFaultDatePicker&&<CustomDatePicker value={faultForm.detected_date||todayStr()} onChange={v=>setFaultForm(p=>({...p,detected_date:v}))} onClose={()=>setShowFaultDatePicker(false)}/>}
      {showServiceDatePicker&&<CustomDatePicker value={serviceForm.visit_date||todayStr()} onChange={v=>setServiceForm(p=>({...p,visit_date:v}))} onClose={()=>setShowServiceDatePicker(false)}/>}
      {showInlineSvcDatePicker&&inlineSvcIdx>=0&&<CustomDatePicker value={faultForm.services[inlineSvcIdx]?.visit_date||todayStr()} onChange={v=>{setFaultForm(p=>({...p,services:p.services.map((s,j)=>j===inlineSvcIdx?{...s,visit_date:v}:s)}));}} onClose={()=>{setShowInlineSvcDatePicker(false);setInlineSvcIdx(-1);}}/>}
      {toast&&<div style={S.tst}>{toast}</div>}
    </div>
  );
}
