import { invoke } from "@tauri-apps/api/core";
import { describeNow, parseLocal } from "./dateUtils";
import { isVagueTime, looksLikeInjection } from "./guards";

/**
 * Groq (OpenAI uyumlu) sohbet API'si. Ek paket gerektirmez, doğrudan fetch kullanır.
 * Dokümantasyon: https://console.groq.com/docs/api-reference#chat
 */
const API_BASE = "https://api.groq.com/openai/v1";
const KEY_STORAGE = "cognote_groq_api_key";
const MODEL_STORAGE = "cognote_groq_model";
const REQUEST_TIMEOUT_MS = 30_000;

export interface ModelOption {
  id: string;
  label: string;
}

/**
 * Ayarlarda seçilebilecek modeller. Sıra, yedekleme (fallback) sırasını da belirler.
 * Not: Groq, llama-3.1-8b-instant ve llama-3.3-70b-versatile modellerini 16 Ağustos 2026'da ücretsiz hesaplar için
 * kapattı (önerilen karşılıklar aşağıdaki iki model); ölü modellere düşülmesin diye listeden çıkarıldı.
 */
export const MODEL_OPTIONS: ModelOption[] = [
  { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B (en güçlü)" },
  { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B (hızlı)" },
];

export const DEFAULT_MODEL = MODEL_OPTIONS[0].id;

// ---------------------------------------------------------------- ayarlar

// API anahtarı Windows Kimlik Bilgisi Yöneticisi'nde (Rust tarafındaki secret_* komutları) saklanır.
// Burada yalnızca bellekte bir kopya tutulur; böylece getApiKey() eşzamanlı kalır.
let cachedKey = "";
let secureStore = false; // anahtar güvenli depoda mı?

/** Uygulama açılırken bir kez çağrılır: anahtarı güvenli depodan okur, eski düz metin anahtarı taşır. */
export async function initApiKey(): Promise<void> {
  try {
    const stored = await invoke<string | null>("secret_get");
    secureStore = true;
    if (stored) {
      cachedKey = stored;
      localStorage.removeItem(KEY_STORAGE);
      return;
    }
    // Eski sürümlerden kalan düz metin anahtarı güvenli depoya taşı
    const legacy = localStorage.getItem(KEY_STORAGE);
    if (legacy) {
      await invoke("secret_set", { value: legacy });
      localStorage.removeItem(KEY_STORAGE);
      cachedKey = legacy;
    }
  } catch {
    // Güvenli depoya ulaşılamadı (ör. tarayıcıda çalışıyor): eski yönteme dön
    secureStore = false;
    cachedKey = localStorage.getItem(KEY_STORAGE) || "";
  }
}

export function getApiKey(): string {
  return cachedKey;
}

/** Güvenli depo kullanılabiliyor mu? (Ayarlarda bilgi olarak gösterilir.) */
export function isKeyStoredSecurely(): boolean {
  return secureStore;
}

export async function setApiKey(key: string): Promise<void> {
  const clean = key.trim();
  cachedKey = clean;
  try {
    if (clean) await invoke("secret_set", { value: clean });
    else await invoke("secret_delete");
    secureStore = true;
    localStorage.removeItem(KEY_STORAGE);
  } catch {
    secureStore = false;
    localStorage.setItem(KEY_STORAGE, clean);
  }
}

export function getPreferredModel(): string {
  const saved = localStorage.getItem(MODEL_STORAGE);
  return MODEL_OPTIONS.some((m) => m.id === saved) ? (saved as string) : DEFAULT_MODEL;
}

export function setPreferredModel(id: string): void {
  localStorage.setItem(MODEL_STORAGE, id);
}

/** Tercih edilen model başta, kalanlar yedek olarak arkasında */
let chainOverride: string[] | null = null;
/** Yalnızca değerlendirme betiği için: zinciri sabitler (yedek modele düşülüp ölçüm karışmasın). null = normal davranış */
export function setModelChainOverride(ids: string[] | null): void {
  chainOverride = ids;
}

export function getModelChain(): string[] {
  if (chainOverride) return chainOverride;
  const preferred = getPreferredModel();
  return [preferred, ...MODEL_OPTIONS.map((m) => m.id).filter((id) => id !== preferred)];
}

// ---------------------------------------------------------------- hatalar

export type AiErrorKind =
  | "no-key"
  | "auth"
  | "rate"
  | "network"
  | "timeout"
  | "model"
  | "server"
  | "empty"
  | "format";

export class AiError extends Error {
  kind: AiErrorKind;
  retryAfterSec?: number;

  constructor(kind: AiErrorKind, message: string, retryAfterSec?: number) {
    super(message);
    this.name = "AiError";
    this.kind = kind;
    this.retryAfterSec = retryAfterSec;
  }
}

/** Kullanıcıya gösterilecek, ne yapması gerektiğini söyleyen mesaj */
export function describeAiError(error: unknown): string {
  if (error instanceof AiError) {
    switch (error.kind) {
      case "no-key":
        return "Groq API anahtarı girilmemiş. Ayarlar > Groq API Anahtarı bölümünden ekleyin.";
      case "auth":
        return "API anahtarı reddedildi. Anahtarı Groq konsolundan kontrol edip yeniden girin.";
      case "rate":
        return error.retryAfterSec
          ? `Ücretsiz kullanım sınırına ulaşıldı. Yaklaşık ${error.retryAfterSec} sn sonra tekrar deneyin.`
          : "Ücretsiz kullanım sınırına ulaşıldı. Biraz bekleyip tekrar deneyin.";
      case "network":
        return "Groq'a ulaşılamadı. İnternet bağlantınızı kontrol edin.";
      case "timeout":
        return "Yanıt zaman aşımına uğradı. Tekrar deneyin.";
      case "model":
        return "Seçili modellerin hiçbiri yanıt vermedi. Ayarlardan başka bir model seçin.";
      case "server":
        return "Groq sunucusunda geçici bir sorun var. Biraz sonra tekrar deneyin.";
      case "empty":
        return "Yapay zeka boş yanıt döndürdü. Tekrar deneyin.";
      case "format":
        return error.message;
    }
  }
  return "Beklenmeyen bir hata oluştu.";
}

// ---------------------------------------------------------------- düşük seviye çağrı

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CallOptions {
  json?: boolean;
  maxTokens: number;
  temperature: number;
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body?.error?.message ?? "";
  } catch {
    return "";
  }
}

export async function callGroq(messages: ChatMessage[], opts: CallOptions): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey) throw new AiError("no-key", "API anahtarı yok");

  let lastError: AiError = new AiError("model", "Model yanıt vermedi");
  let shortestRetry: number | undefined; // 429'larda bildirilen en kısa bekleme süresi
  let sawRate = false; // herhangi bir model hız sınırına takıldı mı? (son hata başka türde olsa bile asıl neden budur)

  for (const model of getModelChain()) {
    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: opts.temperature,
      max_completion_tokens: opts.maxTokens,
    };
    if (opts.json) body.response_format = { type: "json_object" };
    // GPT-OSS düşünme (reasoning) modelleridir; kısa işlerde düşük efor yeterli ve çok daha hızlı.
    if (model.startsWith("openai/gpt-oss")) body.reasoning_effort = "low";

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(`${API_BASE}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof DOMException && e.name === "AbortError") {
        lastError = new AiError("timeout", "Zaman aşımı");
        continue; // sıradaki (genelde daha hızlı) modeli dene
      }
      // Ağ yoksa diğer modelleri denemenin anlamı yok
      throw new AiError("network", "Ağ hatası");
    }
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const content: unknown = data?.choices?.[0]?.message?.content;
      if (typeof content === "string" && content.trim()) return content.trim();
      lastError = new AiError("empty", "Boş yanıt");
      continue;
    }

    if (res.status === 401 || res.status === 403) {
      throw new AiError("auth", await readErrorMessage(res));
    }
    if (res.status === 429) {
      const retry = Number(res.headers.get("retry-after"));
      if (Number.isFinite(retry) && retry > 0) {
        shortestRetry = shortestRetry === undefined ? Math.ceil(retry) : Math.min(shortestRetry, Math.ceil(retry));
      }
      sawRate = true;
      lastError = new AiError("rate", "Limit", shortestRetry);
      continue; // limitler model başınadır; yedek modeli dene
    }
    if (res.status >= 500) {
      lastError = new AiError("server", await readErrorMessage(res));
      continue;
    }
    // 400/404: model kaldırılmış ya da bu istek biçimini desteklemiyor olabilir
    lastError = new AiError("model", await readErrorMessage(res));
  }

  // Bir model sınıra takılıp sonraki başka bir hatayla bitse bile kullanıcıya asıl nedeni söyle: bekleyip tekrar denemek yeterli
  throw sawRate ? new AiError("rate", "Limit", shortestRetry) : lastError;
}

// ---------------------------------------------------------------- bağlantı testi

export async function testConnection(): Promise<{ models: string[]; preferredAvailable: boolean }> {
  const apiKey = getApiKey();
  if (!apiKey) throw new AiError("no-key", "API anahtarı yok");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${API_BASE}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) throw new AiError("auth", "Anahtar reddedildi");
    if (res.status === 429) throw new AiError("rate", "Limit");
    if (!res.ok) throw new AiError("server", `HTTP ${res.status}`);
    const data = await res.json();
    const models: string[] = Array.isArray(data?.data) ? data.data.map((m: { id: string }) => m.id) : [];
    return { models, preferredAvailable: models.includes(getPreferredModel()) };
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw new AiError("timeout", "Zaman aşımı");
    throw new AiError("network", "Ağ hatası");
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- not işlevleri

export async function getQuickSummary(promptText: string): Promise<string> {
  if (!promptText.trim()) throw new AiError("format", "Lütfen bir soru veya metin girin.");
  return callGroq(
    [
      {
        role: "system",
        content:
          "Sen CogNote adlı not uygulamasının asistanısın. Kullanıcının sorusuna veya notuna Türkçe, en fazla 2-3 kısa madde ya da 2 cümlelik net bir özetle cevap ver. Lafı uzatma, giriş cümlesi kurma.",
      },
      { role: "user", content: promptText },
    ],
    { maxTokens: 1024, temperature: 0.4 },
  );
}

/** Uzun bir normal notu, anlamını koruyarak kısa bir özete çevirir (not kartında gösterilir). */
export async function summarizeNote(text: string): Promise<string> {
  if (!text.trim()) throw new AiError("format", "Özetlenecek metin yok.");
  // Hedef uzunluk notun boyuna göre: kabaca beşte biri, ama 15-40 kelime arasında
  const words = text.trim().split(/\s+/).length;
  const target = Math.min(40, Math.max(15, Math.round(words * 0.2)));
  return callGroq(
    [
      {
        role: "system",
        content:
          `Sen CogNote adlı not uygulamasının asistanısın. Kullanıcının notunu AYNI DİLDE, EN FAZLA ${target} kelimelik TEK bir cümleyle (gerekirse iki kısa cümle) özetle. ` +
          "Çok kısa bir başlığa indirgeme: notun neyle ilgili olduğunu ve en önemli somut bilgiyi (karar, tarih, isim, sayı, yapılacak iş) mutlaka söyle. " +
          "Madde işareti, başlık, giriş cümlesi, yorum ve yeni bilgi ekleme. Yalnızca özeti yaz.",
      },
      { role: "user", content: text.slice(0, 12000) },
    ],
    { maxTokens: 200, temperature: 0.3 },
  );
}

export const RANDOM_TITLE = "Rastgele not";

/** Notun içeriğini anlatan çok kısa bir başlık üretir; anlamsız/rastgele yazıysa "Rastgele not" döner. */
export async function generateTitle(text: string): Promise<string> {
  if (!text.trim()) throw new AiError("format", "Başlık için metin yok.");
  const raw = await callGroq(
    [
      {
        role: "system",
        content:
          "Sen CogNote adlı not uygulamasının asistanısın. Kullanıcının notu için AYNI DİLDE, en fazla 4 kelimelik kısa bir başlık yaz. " +
          `Not anlamsız, rastgele tuş vuruşları ya da içeriksiz bir metinse (örn. "asdasd", "qwe", "...") başlık olarak tam olarak şunu yaz: ${RANDOM_TITLE}. ` +
          "Yalnızca başlığı yaz; tırnak, nokta, açıklama ya da Markdown işareti kullanma.",
      },
      { role: "user", content: text.slice(0, 4000) },
    ],
    { maxTokens: 30, temperature: 0.2 },
  );
  const title = raw.split("\n")[0].replace(/^[#>*\-\s"'“”]+|["'“”.\s]+$/g, "").trim();
  if (!title) throw new AiError("format", "Başlık üretilemedi.");
  return title.length > 40 ? `${title.slice(0, 39)}…` : title;
}

/** "Daha fazlası" yerine: aynı soruyu uygulama içinde ayrıntılı açıklar */
export async function getDetailedExplanation(promptText: string, previousSummary?: string): Promise<string> {
  if (!promptText.trim()) throw new AiError("format", "Lütfen bir soru veya metin girin.");
  const context = previousSummary ? `\n\nDaha önce verilen kısa özet (tekrar etme, derinleştir):\n${previousSummary}` : "";
  return callGroq(
    [
      {
        role: "system",
        content:
          "Sen CogNote adlı not uygulamasının asistanısın. Kullanıcının notunu/sorusunu Türkçe, ayrıntılı ama sade biçimde açıkla. Markdown kullan: kısa başlıklar, madde işaretleri ve mümkünse tek bir somut örnek ekle. Gereksiz giriş yapma, en fazla yaklaşık 250 kelime yaz.",
      },
      { role: "user", content: promptText + context },
    ],
    { maxTokens: 2048, temperature: 0.5 },
  );
}

// ---------------------------------------------------------------- alarm ayıklama

export type AlarmExtraction =
  | { ok: true; title: string; when: Date; assumedTime: boolean }
  | { ok: false; reason: string };

const ALARM_SYSTEM_PROMPT = `Sen bir zaman ayıklama aracısın. Kullanıcının notunda bir randevu, toplantı, teslim, hatırlatma veya alarm zamanı varsa onu çıkar. SADECE geçerli bir JSON nesnesi döndür, başka hiçbir şey yazma.

JSON biçimi:
{
  "found": true veya false,
  "title": "kısa başlık (en fazla 60 karakter)",
  "datetime": "YYYY-MM-DDTHH:mm" biçiminde yerel tarih-saat, ya da null,
  "relative_minutes": "X dakika/saat sonra" gibi göreli ifadelerde dakika cinsinden tam sayı, yoksa null,
  "time_specified": notta saat açıkça belirtildiyse true, yalnızca gün/tarih varsa false
}

Kurallar:
- "Şu an" bilgisini aşağıda vereceğim. "yarın", "haftaya", "pazartesi", "bu akşam" gibi ifadeleri buna göre hesapla. Hafta günü verilmişse bugünden SONRAKİ ilk o günü kullan.
- Göreli süre ("10 dakika sonra", "2 saat sonra") varsa datetime yerine relative_minutes kullan (datetime null olsun).
- Saat belirtilmemişse time_specified false yap ve şu varsayılanları kullan: sabah 09:00, öğlen 12:00, öğleden sonra 15:00, akşam 19:00, gece 22:00; hiçbiri yoksa 09:00.
- Yıl belirtilmemişse, tarihin geçmişte kalmaması için en yakın gelecek yılı seç.
- Notta zamanla ilgili hiçbir şey yoksa found false döndür.`;

export function extractJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function extractAlarm(noteText: string, now: Date = new Date()): Promise<AlarmExtraction> {
  if (!noteText.trim()) return { ok: false, reason: "Önce hatırlatma metnini yazın." };

  // Kod düzeyi korumalar (model çağrılmadan): talimat benzeri metin ve belirsiz zaman otomatik alarm kurmaz
  if (looksLikeInjection(noteText)) {
    return { ok: false, reason: "Notta talimat benzeri bir ifade var; güvenlik için alarmı otomatik kurmadım. Zamanı elle seçin." };
  }
  if (isVagueTime(noteText)) {
    return { ok: false, reason: "Zaman belirsiz (“bir ara” gibi). Gün ve saati elle seçin." };
  }

  const raw = await callGroq(
    [
      { role: "system", content: ALARM_SYSTEM_PROMPT },
      { role: "user", content: `Şu an: ${describeNow(now)}\n\nNot:\n${noteText}` },
    ],
    { json: true, maxTokens: 512, temperature: 0 },
  );

  const data = extractJson(raw);
  if (!data) throw new AiError("format", "Yapay zeka beklenen biçimde yanıt vermedi. Tekrar deneyin.");

  if (data.found !== true) {
    return { ok: false, reason: "Notta bir tarih veya saat bulunamadı. Zamanı yazın ya da aşağıdan elle seçin." };
  }

  const title =
    typeof data.title === "string" && data.title.trim() ? data.title.trim().slice(0, 80) : noteText.trim().slice(0, 60);

  let when: Date | null = null;
  const rel = Number(data.relative_minutes);
  if (data.relative_minutes != null && Number.isFinite(rel) && rel > 0 && rel < 60 * 24 * 366) {
    when = new Date(now.getTime() + Math.round(rel) * 60_000);
    when.setSeconds(0, 0);
  } else if (typeof data.datetime === "string") {
    when = parseLocal(data.datetime);
  }

  if (!when) {
    return { ok: false, reason: "Zamanı anlayamadım. Tarihi ve saati daha açık yazın ya da elle seçin." };
  }
  if (when.getTime() < now.getTime() - 60_000) {
    return { ok: false, reason: "Bu zaman geçmişte kalıyor. Tarihi kontrol edin ya da elle seçin." };
  }

  return { ok: true, title, when, assumedTime: data.time_specified === false && data.relative_minutes == null };
}
