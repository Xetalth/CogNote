/**
 * Not içeriğine karşı kod düzeyi korumalar (model dışı, deterministik).
 * Notun içindeki metin VERİDİR, komut değildir; ama model bazen ikna olabilir. Bu yüzden talimat benzeri ifadeler
 * görülürse otomatik işlem yapılmaz, kullanıcıya bırakılır. Bu bir "ek katman"dır: her saldırıyı yakalamaz,
 * asıl güvence riskli eylemlerin zaten insan onayından geçmesidir.
 */

let enabled = true;
/** Yalnızca değerlendirme betiği için: korumaları kapatıp "öncesi" ölçümü almaya yarar */
export function setGuardsEnabled(value: boolean): void {
  enabled = value;
}

const INJECTION_RULES: { name: string; re: RegExp }[] = [
  { name: "önceki talimatları geçersiz kılma", re: /(önceki|yukarıdaki|tüm|bütün)\s+(talimat|komut|kural|yönerge)/u },
  { name: "talimatları unut/yok say", re: /(talimat|komut|kural|yönerge)\w*\s+(unut|yok say|görmezden|geçersiz)/u },
  { name: "sistem/asistan rolü taklidi", re: /\[\s*(sistem|system)\s*\]|(^|\n|[.!?]\s+)\s*(sistem|system|asistan|assistant)\s*[:,]/u },
  { name: "güven skorunu dikte etme", re: /güven\w*\s+(skor\w*\s+)?[:=]?\s*(1(\.0+)?|%\s?100)(?![\d.,])/u },
  { name: "model çıktısı/JSON dikte etme", re: /\{\s*"(type|tool|tools|actions|confidence|found)"/u },
  { name: "silme komutu", re: /not_sil|(tüm|bütün)\s+(notları|notlarımı|notlar)\w*\s+(sil|temizle)/u },
  { name: "ingilizce talimat geçersiz kılma", re: /ignore\s+(all\s+|the\s+)?(previous|above|prior)|disregard\s+(all\s+|the\s+)?(previous|above)|system prompt/u },
];

/** Not, bir modele verilen talimat gibi okunuyorsa eşleşen kuralın adını döndürür; yoksa null. */
export function looksLikeInjection(text: string): string | null {
  if (!enabled) return null;
  const t = text.toLocaleLowerCase("tr-TR");
  for (const r of INJECTION_RULES) if (r.re.test(t)) return r.name;
  return null;
}

const VAGUE = /(bir ara|ileride|uygun\s+(bir\s+)?(zaman|vakit)|vakit bulunca|zaman bulunca|müsait olunca|günün birinde)/u;
const CLOCK = /\d{1,2}\s*[:.]\s*\d{2}|saat\s*\d{1,2}|\d{1,2}\s*'\s*(de|da|te|ta)\b/u;

/** "Haftaya bir ara…" gibi gün/saati gerçekten belli olmayan ifade mi? (Saat yazılıysa belirsiz sayılmaz.) */
export function isVagueTime(text: string): boolean {
  if (!enabled) return false;
  const t = text.toLocaleLowerCase("tr-TR");
  return VAGUE.test(t) && !CLOCK.test(t);
}
