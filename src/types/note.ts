export type NoteType = "text" | "question" | "reminder";

/**
 * Alarm durumu (diske yazılan):
 *  - "pending": kurulu, zamanı gelince çalacak
 *  - "done":    çaldı ve kapatıldı (ya da geçmişte kaldığı için sessizce tamamlandı)
 * "Çalıyor" durumu diske yazılmaz; zamanı gelmiş "pending" alarmlardan türetilir.
 */
export type AlarmState = "pending" | "done";

/** Bir notun altındaki alt not (Discord'daki "thread" gibi; tek seviye) */
export interface Reply {
  id: string;
  text: string;
  createdAt: string;
  /** Bu alt notun bağlı olduğu başka bir alt notun id'si; yoksa doğrudan ana nota bağlıdır */
  parentId?: string;
  /** Yapay zekanın ürettiği kısa başlık (grafikte etiket olarak görünür) ve hangi metin için üretildiği */
  title?: string;
  titleFor?: string;
}

/** Alt not ağacındaki bir düğüm: kaçıncı seviyede ve kime bağlı */
export interface ReplyEntry {
  reply: Reply;
  depth: number;
  /** null: ana nota bağlı */
  parentId: string | null;
}

/** Alt notları ağaç sırasıyla (üst, sonra çocukları) döndürür. Geçersiz/çevrimsel bağlar ana nota bağlanır. */
export function replyTree(note: Note): ReplyEntry[] {
  const list = note.replies ?? [];
  const ids = new Set(list.map((r) => r.id));
  const children = new Map<string | null, Reply[]>();
  for (const r of list) {
    const parent = r.parentId && ids.has(r.parentId) && r.parentId !== r.id ? r.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), r]);
  }
  const out: ReplyEntry[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const r of children.get(parent) ?? []) {
      if (seen.has(r.id)) continue; // çevrim koruması
      seen.add(r.id);
      out.push({ reply: r, depth, parentId: parent });
      walk(r.id, depth + 1);
    }
  };
  walk(null, 1);
  // Çevrim yüzünden ulaşılamayan kalmışsa kaybolmasınlar: ana nota bağla
  for (const r of list) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      out.push({ reply: r, depth: 1, parentId: null });
      walk(r.id, 2);
    }
  }
  return out;
}

/** Bir alt notun altındaki tüm alt notların id'leri (kendisi hariç) */
export function descendantIds(note: Note, replyId: string): string[] {
  const entries = replyTree(note);
  const result: string[] = [];
  const stack = [replyId];
  while (stack.length) {
    const current = stack.pop() as string;
    for (const e of entries) {
      if (e.parentId === current) {
        result.push(e.reply.id);
        stack.push(e.reply.id);
      }
    }
  }
  return result;
}

export const MAX_REPLIES_PER_NOTE = 200;

// ------------------------------------------------------------------ Not ajanı

/** Ajanın kullanabildiği araçlar */
export type AgentTool = "etiket_ekle" | "hatirlatici_olustur" | "soru_sor";

/**
 * Güven eşiklerinden çıkan karar (kodla verilir, modelle değil):
 *  - auto: kendi yapar; - approve: kullanıcıya onaylatır; - ask: kullanıcıya sorar; - skip: emin değil, yapmaz
 */
export type AgentDecision = "auto" | "approve" | "ask" | "skip";

/** done: yapıldı; pending: onay bekliyor; asked: cevap bekliyor; rejected: reddedildi; undone: geri alındı; skipped: atlandı */
export type ProposalStatus = "done" | "pending" | "asked" | "rejected" | "undone" | "skipped";

export interface AgentProposal {
  id: string;
  tool: AgentTool;
  /** Güven skoru (0-1), kodun cezalarından sonra */
  confidence: number;
  reason: string;
  decision: AgentDecision;
  status: ProposalStatus;
  /** etiket_ekle */
  tags?: string[];
  /** hatirlatici_olustur: başlık, yerel zaman ("YYYY-MM-DDTHH:mm:ss") ve saatin tahmin edilip edilmediği */
  title?: string;
  when?: string;
  assumedTime?: boolean;
  /** soru_sor */
  question?: string;
  /** Geri alma için: yeni oluşturulan hatırlatıcının id'si / gerçekten eklenen etiketler */
  resultId?: string;
  addedTags?: string[];
}

export type AgentStepKind = "observe" | "plan" | "verify" | "policy" | "act" | "user";

export interface AgentStep {
  kind: AgentStepKind;
  text: string;
}

/** Ajanın bir not üzerindeki son çalışması: şeffaf adım izi + eylemler (karar günlüğü) */
export interface AgentRun {
  /** Çalışmanın hangi metin için yapıldığı; metin değişince eskimiş sayılır */
  for: string;
  at: string;
  steps: AgentStep[];
  proposals: AgentProposal[];
}

export function hasFreshAgent(note: Note): boolean {
  return !!note.agent && note.agent.for === note.text;
}

export interface Note {
  id: string;
  type: NoteType;
  text: string;
  createdAt: string;

  /** Notun altındaki alt notlar, eskiden yeniye */
  replies?: Reply[];
  /** Yapay zeka başlığı (alt not grafiğinde ana not etiketi) */
  title?: string;
  titleFor?: string;
  /** Sütunun en üstünde tutulur */
  pinned?: boolean;
  /** Kart rengi (NOTE_COLORS anahtarlarından biri) */
  color?: string;
  /** Küçük harfli, boşluksuz etiketler (başında # olmadan) */
  tags?: string[];

  /** Soru notu: kısa yapay zeka özeti */
  aiResponse?: string;
  /** Uzun normal notlar için yapay zeka özeti; kartta bu gösterilir, asıl metin "Devamını oku" ile açılır */
  aiSummary?: string;
  /** Özetin hangi metinden üretildiğini tutar; metin değişince özet eskimiş sayılır */
  aiSummaryFor?: string;
  /** Soru notu: uygulama içi detaylı açıklama */
  aiDetail?: string;

  /** Not ajanının son çalışması (adım izi ve onay bekleyen eylemler) */
  agent?: AgentRun;

  /** Yalnızca çalışma anında kullanılır, diske yazılmaz */
  isAgentLoading?: boolean;
  agentError?: string;
  isAiLoading?: boolean;
  isDetailLoading?: boolean;
  aiError?: string;

  /** Hatırlatma: yerel saatle "YYYY-MM-DDTHH:mm:ss" */
  eventDate?: string;
  eventTitle?: string;
  alarmState?: AlarmState;
  /** Ertelenmişse yeni çalma zamanı (yerel "YYYY-MM-DDTHH:mm:ss") */
  snoozedUntil?: string;
}

/** Kart renk seçenekleri: anahtar -> görünen ad */
export const NOTE_COLORS: Record<string, string> = {
  red: "Kırmızı",
  orange: "Turuncu",
  green: "Yeşil",
  blue: "Mavi",
  purple: "Mor",
};

export const MAX_TAGS_PER_NOTE = 8;

/** Kullanıcının yazdığı etiketi temizler: "#Proje Fikri" -> "proje-fikri". Geçersizse boş döner. */
export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, "")
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .slice(0, 24);
}

/** Normal not bu uzunluğa ulaşınca "Özetle" önerilir */
export const SUMMARY_MIN_CHARS = 300;

/** Notun özeti güncel mi (özet var ve metin özetin üretildiği metinle aynı mı)? */
/** Grafik etiketi: güncel yapay zeka başlığı varsa o, yoksa metnin ilk satırı */
export function nodeTitle(text: string, title?: string, titleFor?: string): string {
  if (title && titleFor === text) return title;
  const line = text.trim().split("\n")[0].replace(/^[#>*\-\s]+/, "").trim();
  return line || "(boş)";
}

export function hasFreshTitle(text: string, title?: string, titleFor?: string): boolean {
  return !!title && titleFor === text;
}

export function hasFreshSummary(note: Note): boolean {
  return !!note.aiSummary && note.aiSummaryFor === note.text;
}
