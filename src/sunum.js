// v5.48 · Aylık bakım onarım sunumu (.pptx). Firma şablonunun düzeni: 13,33 x 7,5 inç, iş başına yan yana 2 fotoğraf + tek cümle.
// pptxgenjs yalnız düğmeye basılınca yüklenir.
const W = 13.333, H = 7.5;
const R = { koyu: "123B4A", yesil: "2F7D4F", acik: "EAF3EE", yazi: "14212B", soluk: "5B6B76", cizgi: "D5DDE1", beyaz: "FFFFFF", mavi: "2B6CB0", kum: "C58A2B" };
const KAT = { mekanik: ["Mekanik", R.yesil], elektrik: ["Elektrik", R.kum], insaat: ["İnşaat", R.mavi] };
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const YAZI = "Calibri";
const kucuk = s => String(s || "").replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
const harfSay = s => (String(s || "").match(/\p{L}/gu) || []).length;

// Kategori önerisi: başlık + açıklamadan. Kadir'in seçtiği her zaman önceliklidir.
export function katTahmin(j) {
  const t = kucuk(`${j.baslik || ""} ${j.aciklama || ""} ${j.not || ""}`);
  if (/elektrik|priz|sigorta|aydınlat|lamba|ampul|\bled\b|spot|şalter|trafo|jeneratör|\bups\b|avize|floresan|anons|kamera|projeksiyon/.test(t)) return "elektrik";
  if (/boya|alçı|\bkapı|menteşe|kilit|\bcam\b|camı|fayans|seramik|parke|süpürgelik|tavan pan|asma tavan|duvar|mobilya|\bdolap|çatı|kulp|\bperde|marangoz|zemin|korkuluk|çekmece|sandalye|masa/.test(t) && !/klima|gider|sifon|musluk|batarya|rezervuar|pompa|boru/.test(t)) return "insaat";
  return "mekanik";
}
export const kategoriOf = j => (KAT[j.kategori] ? j.kategori : katTahmin(j));

// İşin eksikleri. Sunuma girebilmesi için 2 fotoğraf, en az 10 harflik açıklama ve yapan kişi gerekir.
export const tumFotolar = j => [...new Set([j.istek_foto, ...(Array.isArray(j.fotolar) ? j.fotolar : [])].filter(u => /^https:\/\/|^http:\/\/localhost:/.test(u || "")))];
export function eksikler(j) {
  const e = [], f = tumFotolar(j).length;
  if (f < 2) e.push(f === 0 ? "fotoğraf yok" : "1 fotoğraf eksik");
  if (f >= 2 && j.foto_not) e.push("fotoğraf işi göstermiyor");
  if (harfSay(j.cumle) < 10) { if (harfSay(j.not) < 10) e.push("açıklama yok"); else if (/not başka işe ait/i.test(j.neden || "")) e.push("yazı başka işe ait olabilir"); }
  if (!j.yapan) e.push("yapan belli değil");
  return e;
}
export function sunumFotolari(j) {
  const hep = tumFotolar(j), sec = (Array.isArray(j.sunum_foto) ? j.sunum_foto : []).filter(u => hep.includes(u));
  if (sec.length) return sec.slice(0, 2);
  if (hep.length <= 2) return hep;
  return [hep[0], hep[hep.length - 1]]; // önce + sonra
}
const nokta = s => { const t = String(s || "").replace(/\s+/g, " ").trim(); return !t ? "" : /[.!?…]$/.test(t) ? t : t + "."; };
const buyukBas = s => { const t = String(s || "").trim(); return t ? t[0].toLocaleUpperCase("tr-TR") + t.slice(1) : t; };
// Yedek metin: kişi adı ("Osman bey") ve hitap sözleri sunuma girmez
export const sade = t => String(t || "").replace(/\p{Extended_Pictographic}|\uFE0F/gu, " ").replace(/@\w+/g, " ").replace(/\(\s*\p{L}+\s+(bey|hanım|hnm)[^)]*\)/giu, " ").replace(/(^|\s)\p{L}+\s+(bey|hanım|hnm)(['’]?\p{L}{0,4})?(?=\s|$|[.,;])/giu, " ")
  .replace(/(^|\s)(arkadaşlar|bilginize|bilginiz olsun( bir de)?|lütfen|günaydın|teşekkürler|sana zahmet)(?=\s|$|[.,;])/giu, " ").replace(/\s+([.,;])/g, "$1").replace(/\s+/g, " ").trim();
// Sunum cümlesi: önce hazır cümle (yapay zekâ önerir, Kadir düzeltir), yoksa ustanın yazısı, o da yoksa başlık
export const cumle = j => nokta(buyukBas(harfSay(j.cumle) >= 10 ? j.cumle : sade(harfSay(j.not) >= 10 ? j.not : j.baslik)));

export function ayOzeti(v) {
  const isler = v.isler || [], biten = isler.filter(j => j.durum === "bitti");
  const kat = { mekanik: 0, elektrik: 0, insaat: 0 };
  biten.forEach(j => { kat[kategoriOf(j)]++; });
  return { biten, kat, hazir: biten.filter(j => eksikler(j).length === 0), acilan: Number(v.acilan) || 0, acik: Number(v.acik) || 0 };
}
export function dosyaAdi(ay, bina) {
  const m = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  const a = `${ay.slice(0, 4)}-${ay.slice(5, 7)} ${AYLAR[Number(ay.slice(5, 7)) - 1]} Bakım Onarım Sunumu ${bina || ""}`;
  return a.replace(/[çğıöşüÇĞİÖŞÜ]/g, c => m[c]).replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, " ").trim() + ".pptx";
}

// Fotoğrafı indirir, slayttaki boyuna küçültür (dosya şişmesin). Açılamazsa null döner, slaytta yazıyla belirtilir.
async function fotoHazirla(url, yukseklikInc) {
  const px = Math.round(yukseklikInc * 170);
  try {
    const r = await fetch(url, { mode: "cors" }); if (!r.ok) throw new Error(String(r.status));
    const b = await createImageBitmap(await r.blob());
    const o = Math.min(1, px / b.height, (px * 1.5) / b.width), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(b.width * o)); c.height = Math.max(1, Math.round(b.height * o));
    c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); b.close && b.close();
    return { data: c.toDataURL("image/jpeg", 0.8), oran: c.width / c.height };
  } catch (e) { return null; }
}

// Sunum planı. ornek: örnek işler (slayt başına 1) · karma: örnekler + bütün işler (slayt başına 4) · tek: bütün işler, her iş bir slayt
export const ORNEK_SAYI = 8;
export function planla(v, mod) {
  const hazir = (v.isler || []).filter(j => j.durum === "bitti" && eksikler(j).length === 0).sort((a, b) => String(a.bitti).localeCompare(String(b.bitti)));
  const yildiz = hazir.filter(j => j.sunum), oto = yildiz.length === 0;
  const ornek = mod === "tek" ? [] : oto ? [...hazir].sort((a, b) => (Number(b.puan) || 0) - (Number(a.puan) || 0) || harfSay(b.cumle || b.not) - harfSay(a.cumle || a.not)).slice(0, ORNEK_SAYI) : yildiz;
  const tumu = mod === "ornek" ? [] : hazir, kac = mod === "tek" ? 1 : 4;
  return { ornek, tumu, kac, oto, hazir: hazir.length, slayt: 6 + ornek.length + Math.ceil(tumu.length / kac) };
}
const kisalt = (t, n) => (t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");
const boy = (t, l) => (l.find(([n]) => t.length <= n) || l[l.length - 1])[1]; // uzun yazıda punto küçülür (PowerPoint kendi küçültmesini ancak düzenleyince uygular)

export async function sunumUret({ veri, plan, bina, personel, ilerle }) {
  const P = (await import("pptxgenjs")).default, p = new P();
  p.defineLayout({ name: "FIRMA", width: W, height: H }); p.layout = "FIRMA";
  p.title = "Bakım Onarım Sunumu"; p.author = "Teknik Takip"; p.theme = { headFontFace: YAZI, bodyFontFace: YAZI };
  const ay = veri.ay, ayAd = `${AYLAR[Number(ay.slice(5, 7)) - 1]} ${ay.slice(0, 4)}`, oz = ayOzeti(veri);
  const yaz = (s, t, o) => s.addText(t, { isTextBox: true, margin: 0, fontFace: YAZI, color: R.yazi, ...o });
  p.defineSlideMaster({ title: "KAPAK", background: { color: R.koyu }, objects: [{ rect: { x: 0, y: H - 0.35, w: W, h: 0.35, fill: { color: R.yesil } } }] });
  p.defineSlideMaster({
    title: "ICERIK", background: { color: R.beyaz },
    objects: [{ rect: { x: 0, y: 0, w: W, h: 1.05, fill: { color: R.koyu } } }, { text: { text: `${bina} · ${ayAd}`, options: { x: 0.6, y: H - 0.42, w: 9, h: 0.28, margin: 0, fontFace: YAZI, fontSize: 11, color: R.soluk } } }],
    slideNumber: { x: W - 1.1, y: H - 0.42, w: 0.5, h: 0.28, align: "right", fontFace: YAZI, fontSize: 11, color: R.soluk },
  });
  const icerik = bas => { const s = p.addSlide({ masterName: "ICERIK" }); yaz(s, bas, { x: 0.6, y: 0.2, w: W - 1.2, h: 0.65, fontSize: 28, bold: true, color: R.beyaz, valign: "middle" }); return s; };

  // 1 · Kapak
  let s = p.addSlide({ masterName: "KAPAK" });
  yaz(s, "TESİSLER BAKIM VE ONARIM MÜDÜRLÜĞÜ", { x: 0.9, y: 2.0, w: W - 1.8, h: 0.6, fontSize: 24, color: "BFD8CB", bold: true });
  yaz(s, "Bakım Onarım Sunumu", { x: 0.9, y: 2.7, w: W - 1.8, h: 1.1, fontSize: 54, bold: true, color: R.beyaz });
  yaz(s, `${ayAd} · ${bina}`, { x: 0.9, y: 3.95, w: W - 1.8, h: 0.6, fontSize: 26, color: R.beyaz });
  yaz(s, "2026/730604", { x: 0.9, y: 4.65, w: W - 1.8, h: 0.4, fontSize: 16, color: "BFD8CB" });
  // 2 · Yüklenici
  s = icerik("Yüklenici");
  yaz(s, "MEYSA TEKNİK", { x: 0.9, y: 2.1, w: W - 1.8, h: 0.9, fontSize: 44, bold: true, color: R.yesil });
  yaz(s, "Boğaziçi Bölgesi İBB ve Kamu Binaları Elektrik ve Mekanik Sistemlerin Periyodik Bakım ve İşletmeye Hazır Halde Tutulma İşi", { x: 0.9, y: 3.2, w: 10.5, h: 1.5, fontSize: 24, valign: "top" });
  // 3 · Genel bakış
  s = icerik("Genel Bakış");
  const kutular = [[String(oz.acilan), "Gelen talep"], [String(oz.biten.length), "Tamamlanan iş"], [String(oz.acik), "Devam eden iş"], [String(personel || 0), "Teknik personel"]];
  kutular.forEach(([n, a], i) => { const x = 0.75 + i * 3.02;
    s.addShape("roundRect", { x, y: 2.2, w: 2.78, h: 2.7, rectRadius: 0.12, fill: { color: i === 1 ? R.yesil : R.acik } });
    yaz(s, n, { x, y: 2.65, w: 2.78, h: 1.1, align: "center", fontSize: 60, bold: true, color: i === 1 ? R.beyaz : R.koyu });
    yaz(s, a, { x, y: 3.9, w: 2.78, h: 0.45, align: "center", fontSize: 18, color: i === 1 ? R.beyaz : R.soluk }); });
  // 4 · Yapılan işler durumu
  s = icerik("Yapılan İşler Durumu");
  const top = Math.max(1, oz.biten.length + oz.acik), yuz = Math.round((oz.biten.length / top) * 100);
  s.addChart("doughnut", [{ name: "Durum", labels: ["Tamamlanan", "Devam eden"], values: [oz.biten.length, oz.acik] }],
    { x: 0.8, y: 1.6, w: 5.2, h: 5.0, holeSize: 68, chartColors: [R.yesil, "D9E2E6"], showLegend: false, showPercent: false, showValue: false, showLabel: false, dataBorder: { pt: 1, color: "FFFFFF" } });
  yaz(s, `%${yuz}`, { x: 2.3, y: 3.55, w: 2.2, h: 0.8, align: "center", fontSize: 44, bold: true, color: R.koyu });
  yaz(s, "tamamlandı", { x: 2.3, y: 4.3, w: 2.2, h: 0.35, align: "center", fontSize: 16, color: R.soluk });
  const hc = (t, o = {}) => ({ text: t, options: { fontFace: YAZI, fontSize: 20, color: R.yazi, valign: "middle", margin: [0, 0.15, 0, 0.15], ...o } });
  s.addTable([["Gelen Talep Sayısı", oz.acilan], ["Yapılan İş Sayısı", oz.biten.length], ["Devam Eden İş Sayısı", oz.acik]].map(([a, n], i) => [hc(a, { bold: i === 1 }), hc(String(n), { align: "right", bold: true, color: i === 1 ? R.yesil : R.yazi })]),
    { x: 6.8, y: 2.5, w: 5.6, colW: [4.2, 1.4], rowH: 0.8, border: { type: "solid", pt: 0.75, color: R.cizgi } });
  // 5 · Kategori
  s = icerik("Yapılan İşlerin Kategorik Dağılımı");
  const kl = Object.keys(KAT).filter(k => oz.kat[k] > 0);
  if (kl.length) {
    s.addChart("pie", [{ name: "Kategori", labels: kl.map(k => KAT[k][0]), values: kl.map(k => oz.kat[k]) }],
      { x: 0.8, y: 1.5, w: 5.6, h: 5.2, chartColors: kl.map(k => KAT[k][1]), showLegend: false, showPercent: true, showValue: false, showLabel: false, dataLabelColor: "FFFFFF", dataLabelFontSize: 18, dataLabelFontBold: true, dataLabelFontFace: YAZI, dataBorder: { pt: 1.5, color: "FFFFFF" } });
    kl.forEach((k, i) => { const y = 2.5 + i * 0.95; s.addShape("ellipse", { x: 7.1, y: y + 0.12, w: 0.32, h: 0.32, fill: { color: KAT[k][1] } });
      yaz(s, KAT[k][0], { x: 7.65, y, w: 2.8, h: 0.56, fontSize: 24, bold: true, valign: "middle" });
      yaz(s, `${oz.kat[k]} iş`, { x: 10.4, y, w: 2.0, h: 0.56, fontSize: 24, align: "right", valign: "middle" }); });
  }
  // 6+ · İşler
  const fy = { 1: 5.03, 4: 2.2 }, hazir = new Map(), anahtar = (j, u, n) => `${n}|${j.id}|${u}`; let biten = 0, acilmayan = 0;
  const kuyruk = [...plan.ornek.flatMap(j => sunumFotolari(j).map(u => [anahtar(j, u, 1), u, 1])), ...plan.tumu.flatMap(j => sunumFotolari(j).map(u => [anahtar(j, u, plan.kac), u, plan.kac]))];
  const hepsi = kuyruk.length; ilerle && ilerle(0, hepsi);
  await Promise.all(Array.from({ length: 5 }, async () => { for (let k; (k = kuyruk.shift());) { hazir.set(k[0], await fotoHazirla(k[1], fy[k[2]])); biten++; ilerle && ilerle(biten, hepsi); } }));
  const fotoKoy = (sl, j, n, x, y, w, h) => { // iki fotoğraf yan yana, oranı korunur
    const g = 0.18, kw = (w - g) / 2; let cx = x;
    sunumFotolari(j).map(u => hazir.get(anahtar(j, u, n))).forEach(f => {
      if (!f) { acilmayan++; sl.addShape("rect", { x: cx, y, w: kw * 0.7, h, fill: { color: "F1F4F6" } }); yaz(sl, "Fotoğraf açılamadı", { x: cx, y: y + h / 2 - 0.2, w: kw * 0.7, h: 0.4, align: "center", fontSize: 11, color: R.soluk }); cx += kw * 0.7 + g; return; }
      let fh = h, fw = h * f.oran; if (fw > kw) { fw = kw; fh = kw / f.oran; }
      sl.addImage({ data: f.data, x: cx, y: y + (h - fh) / 2, w: fw, h: fh, altText: `${j.baslik || "İş"} fotoğrafı` }); cx += fw + g; });
  };
  const gun = j => (j.bitti ? new Date(j.bitti).toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" }) : "");
  const alt = j => [j.cumle ? "" : j.yer, gun(j), j.is_no ? `#${j.is_no}` : ""].filter(Boolean).join(" · ");
  const tek = (j, bas) => { s = icerik(bas); fotoKoy(s, j, 1, 0.9, 1.55, 6.5, 5.03);
    const c = kisalt(cumle(j), 260); s.addShape("rect", { x: 7.9, y: 2.0, w: 4.75, h: 2.6, fill: { color: R.yesil } });
    yaz(s, c, { x: 8.15, y: 2.15, w: 4.25, h: 2.3, fontSize: boy(c, [[90, 24], [150, 20], [999, 16]]), color: R.beyaz, valign: "middle" });
    if (!j.cumle) yaz(s, kisalt(buyukBas(sade(j.baslik)), 120), { x: 7.9, y: 4.8, w: 4.75, h: 0.75, fontSize: 16, bold: true, valign: "top" }); yaz(s, alt(j), { x: 7.9, y: j.cumle ? 4.8 : 5.6, w: 4.75, h: 0.4, fontSize: 14, color: R.soluk }); };
  plan.ornek.forEach(j => tek(j, "Yapılan İşlere Örnekler"));
  if (plan.kac === 1) plan.tumu.forEach(j => tek(j, "Yapılan İşler"));
  else for (let i = 0; i < plan.tumu.length; i += 4) {
    s = icerik("Yapılan İşlerin Tamamı");
    plan.tumu.slice(i, i + 4).forEach((j, k) => { const x = 0.5 + (k % 2) * 6.25, y = 1.35 + Math.floor(k / 2) * 2.85, b = j.cumle ? "" : kisalt(buyukBas(sade(j.baslik)), 80), c = kisalt(cumle(j), 130); fotoKoy(s, j, 4, x, y, 3.5, 2.2);
      yaz(s, b ? [{ text: b, options: { bold: true, fontSize: boy(b, [[45, 14], [999, 12]]), breakLine: true } }, { text: c === nokta(b) ? "" : c, options: { fontSize: boy(c, [[70, 13], [999, 11]]) } }] : [{ text: c, options: { bold: true, fontSize: boy(c, [[75, 15], [110, 14], [999, 12]]) } }], { x: x + 3.65, y, w: 2.4, h: 1.78, valign: "top" });
      yaz(s, alt(j), { x: x + 3.65, y: y + 1.82, w: 2.4, h: 0.42, fontSize: 11, color: R.soluk, valign: "top" }); });
  }
  // Son · Teşekkür
  s = p.addSlide({ masterName: "KAPAK" });
  yaz(s, "Teşekkürler", { x: 0.9, y: 2.9, w: W - 1.8, h: 1.2, align: "center", fontSize: 54, bold: true, color: R.beyaz });
  // Dosyadaki boş klasör kayıtları atılır (SharePoint gibi bulut servisleri bu kayıtlarla açmakta zorlanabiliyor)
  const z = await (await import("jszip")).default.loadAsync(await p.write({ outputType: "blob" }));
  Object.keys(z.files).forEach(k => { if (z.files[k].dir) delete z.files[k]; });
  const blob = await z.generateAsync({ type: "blob", compression: "STORE", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
  return { blob, slayt: plan.slayt, acilmayan };
}
