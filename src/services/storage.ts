import { BaseDirectory, readTextFile, writeTextFile, exists, mkdir } from "@tauri-apps/plugin-fs";
import { Note, NoteType, Reply, MAX_REPLIES_PER_NOTE, NOTE_COLORS, MAX_TAGS_PER_NOTE, normalizeTag, AgentRun, AgentStep, AgentProposal, AgentTool } from "../types/note";
import { parseLocal } from "./dateUtils";

const FILE_NAME = "cognote_data.json";
/** Eski sürümlerin kullandığı ad. Veri kaybolmasın diye okunur, ama artık yazılmaz. */
const LEGACY_FILE_NAME = "thinknote_data.json";

export interface LoadResult {
  notes: Note[];
  /** false ise (dosya okunamadı) üzerine yazmamak için kaydetme kapatılır */
  canSave: boolean;
  /** eski dosyadan okunduysa, yeni dosyaya hemen yazılması gerekir */
  needsMigrationSave: boolean;
  message?: string;
}

const NOTE_TYPES: NoteType[] = ["text", "question", "reminder"];

const AGENT_TOOLS = ["etiket_ekle", "hatirlatici_olustur", "soru_sor"];
const AGENT_DECISIONS = ["auto", "approve", "ask", "skip"];
const AGENT_STATUSES = ["done", "pending", "asked", "rejected", "undone", "skipped"];
const AGENT_STEP_KINDS = ["observe", "plan", "verify", "policy", "act", "user"];

/** Diskten gelen ajan çalışmasını doğrular; bozuksa atar. */
export function sanitizeAgentRun(raw: unknown): AgentRun | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.for !== "string" || typeof r.at !== "string") return undefined;
  const steps: AgentStep[] = Array.isArray(r.steps)
    ? r.steps
        .filter((x): x is AgentStep => !!x && typeof x === "object" && AGENT_STEP_KINDS.includes((x as AgentStep).kind) && typeof (x as AgentStep).text === "string")
        .map((x) => ({ kind: x.kind, text: x.text.slice(0, 300) }))
        .slice(0, 40)
    : [];
  const proposals: AgentProposal[] = [];
  if (Array.isArray(r.proposals)) {
    for (const x of r.proposals.slice(0, 10)) {
      if (!x || typeof x !== "object") continue;
      const p = x as Record<string, unknown>;
      if (!AGENT_TOOLS.includes(p.tool as string) || !AGENT_DECISIONS.includes(p.decision as string) || !AGENT_STATUSES.includes(p.status as string)) continue;
      const conf = Number(p.confidence);
      const out: AgentProposal = {
        id: typeof p.id === "string" && p.id ? p.id : crypto.randomUUID(),
        tool: p.tool as AgentTool,
        confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0,
        reason: typeof p.reason === "string" ? p.reason.slice(0, 300) : "",
        decision: p.decision as AgentProposal["decision"],
        status: p.status as AgentProposal["status"],
      };
      if (Array.isArray(p.tags)) out.tags = p.tags.filter((t): t is string => typeof t === "string").map(normalizeTag).filter(Boolean).slice(0, 5);
      if (Array.isArray(p.addedTags)) out.addedTags = p.addedTags.filter((t): t is string => typeof t === "string").slice(0, 5);
      if (typeof p.title === "string") out.title = p.title.slice(0, 80);
      if (typeof p.when === "string" && parseLocal(p.when)) out.when = p.when;
      if (p.assumedTime === true) out.assumedTime = true;
      if (typeof p.question === "string") out.question = p.question.slice(0, 200);
      if (typeof p.resultId === "string") out.resultId = p.resultId;
      proposals.push(out);
    }
  }
  return { for: r.for, at: r.at, steps, proposals };
}

/** Diskten/yedekten gelen herhangi bir veriyi güvenli Note[] haline getirir. */
export function sanitizeNotes(raw: unknown, now: Date = new Date()): Note[] {
  if (!Array.isArray(raw)) return [];
  const usedIds = new Set<string>();
  const out: Note[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;

    let id = typeof r.id === "string" && r.id ? r.id : crypto.randomUUID();
    if (usedIds.has(id)) id = crypto.randomUUID();
    usedIds.add(id);

    const type: NoteType = NOTE_TYPES.includes(r.type as NoteType) ? (r.type as NoteType) : "text";
    const createdAtOk = typeof r.createdAt === "string" && !isNaN(new Date(r.createdAt).getTime());

    const note: Note = {
      id,
      type,
      text: typeof r.text === "string" ? r.text : "",
      createdAt: createdAtOk ? (r.createdAt as string) : now.toISOString(),
    };
    if (Array.isArray(r.replies)) {
      const replies: Reply[] = [];
      for (const x of r.replies) {
        if (x && typeof x === "object" && typeof (x as Reply).text === "string" && (x as Reply).text.trim()) {
          const rep = x as Reply;
          replies.push({
            id: typeof rep.id === "string" && rep.id ? rep.id : crypto.randomUUID(),
            text: rep.text,
            createdAt: typeof rep.createdAt === "string" ? rep.createdAt : new Date().toISOString(),
            ...(typeof rep.parentId === "string" && rep.parentId ? { parentId: rep.parentId } : {}),
            ...(typeof rep.title === "string" && rep.title && typeof rep.titleFor === "string" ? { title: rep.title, titleFor: rep.titleFor } : {}),
          });
        }
      }
      // Olmayan ebeveyni ya da çevrimsel bağı olan alt notlar ana nota bağlanır
      const known = new Set(replies.map((x) => x.id));
      const parentOf = new Map(replies.map((x) => [x.id, x.parentId] as const));
      for (const x of replies) {
        if (x.parentId && !known.has(x.parentId)) delete x.parentId;
        const seen = new Set<string>([x.id]);
        let cur = x.parentId;
        while (cur) {
          if (seen.has(cur)) {
            delete x.parentId;
            break;
          }
          seen.add(cur);
          cur = parentOf.get(cur);
        }
      }
      if (replies.length) note.replies = replies.slice(0, MAX_REPLIES_PER_NOTE);
    }
    if (r.pinned === true) note.pinned = true;
    if (typeof r.color === "string" && r.color in NOTE_COLORS) note.color = r.color;
    if (Array.isArray(r.tags)) {
      const tags = [...new Set(r.tags.filter((t): t is string => typeof t === "string").map(normalizeTag).filter(Boolean))];
      if (tags.length) note.tags = tags.slice(0, MAX_TAGS_PER_NOTE);
    }
    if (typeof r.aiResponse === "string" && r.aiResponse) note.aiResponse = r.aiResponse;
    if (typeof r.aiSummary === "string" && r.aiSummary && typeof r.aiSummaryFor === "string") {
      note.aiSummary = r.aiSummary;
      note.aiSummaryFor = r.aiSummaryFor;
    }
    if (typeof r.title === "string" && r.title && typeof r.titleFor === "string") {
      note.title = r.title;
      note.titleFor = r.titleFor;
    }
    if (typeof r.aiDetail === "string" && r.aiDetail) note.aiDetail = r.aiDetail;
    const agent = sanitizeAgentRun(r.agent);
    if (agent) note.agent = agent;

    if (type === "reminder") {
      const ev = parseLocal(typeof r.eventDate === "string" ? r.eventDate : undefined);
      if (ev) {
        note.eventDate = r.eventDate as string;
        if (typeof r.eventTitle === "string") note.eventTitle = r.eventTitle;
        if (typeof r.snoozedUntil === "string" && parseLocal(r.snoozedUntil)) note.snoozedUntil = r.snoozedUntil;

        if (r.alarmState === "pending" || r.alarmState === "done") {
          note.alarmState = r.alarmState;
        } else {
          // Eski sürümde alarm yoktu, sadece takvimde işaretleniyordu:
          // geçmişteki kayıtlar sessizce "tamamlandı" sayılır, gelecektekiler alarm olur.
          note.alarmState = ev.getTime() > now.getTime() ? "pending" : "done";
        }
      }
    }
    out.push(note);
  }
  return out;
}

/** Diske yazılacak hale getirir: yalnızca çalışma anına ait alanları atar. */
export function toPersisted(notes: Note[]): Note[] {
  return notes.map((n) => {
    const { isAiLoading, isDetailLoading, aiError, isAgentLoading, agentError, ...rest } = n;
    void isAgentLoading;
    void agentError;
    void isAiLoading;
    void isDetailLoading;
    void aiError;
    return rest;
  });
}

async function readIfExists(name: string): Promise<string | null> {
  const has = await exists(name, { baseDir: BaseDirectory.AppData });
  if (!has) return null;
  return readTextFile(name, { baseDir: BaseDirectory.AppData });
}

async function ensureDir(): Promise<void> {
  const dirExists = await exists("", { baseDir: BaseDirectory.AppData });
  if (!dirExists) {
    await mkdir("", { baseDir: BaseDirectory.AppData, recursive: true });
  }
}

export async function loadNotesFromDisk(): Promise<LoadResult> {
  let content: string | null;
  let fromLegacy = false;

  try {
    content = await readIfExists(FILE_NAME);
    if (content === null) {
      content = await readIfExists(LEGACY_FILE_NAME);
      fromLegacy = content !== null;
    }
  } catch (error) {
    // Okuyamadık: boş listeyle başlayıp üzerine yazarsak verinin tamamını kaybederiz.
    console.error("Notlar diskten okunamadı:", error);
    return {
      notes: [],
      canSave: false,
      needsMigrationSave: false,
      message: "Not dosyası okunamadı. Verilerin korunması için bu oturumda kaydetme kapalı.",
    };
  }

  if (content === null) {
    return { notes: [], canSave: true, needsMigrationSave: false };
  }

  try {
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed)) throw new Error("Beklenen biçim: not listesi");
    return { notes: sanitizeNotes(parsed), canSave: true, needsMigrationSave: fromLegacy };
  } catch (error) {
    console.error("Not dosyası bozuk:", error);
    // Bozuk dosyayı silmeden, kopyasını sakla; sonra temiz başla.
    try {
      await ensureDir();
      const backupName = `cognote_data.bozuk-${Date.now()}.json`;
      await writeTextFile(backupName, content, { baseDir: BaseDirectory.AppData });
      return {
        notes: [],
        canSave: true,
        needsMigrationSave: false,
        message: `Not dosyası bozuktu; kopyası "${backupName}" adıyla saklandı.`,
      };
    } catch (backupError) {
      console.error("Bozuk dosyanın yedeği alınamadı:", backupError);
      return {
        notes: [],
        canSave: false,
        needsMigrationSave: false,
        message: "Not dosyası bozuk ve yedeği alınamadı. Bu oturumda kaydetme kapalı.",
      };
    }
  }
}

// Kayıtları sıraya diz: iki yazma işlemi aynı anda dosyayı karıştırmasın.
let writeQueue: Promise<void> = Promise.resolve();

export function saveNotesToDisk(notes: Note[]): Promise<void> {
  const data = JSON.stringify(toPersisted(notes), null, 2);
  const job = writeQueue.then(async () => {
    try {
      await ensureDir();
      await writeTextFile(FILE_NAME, data, { baseDir: BaseDirectory.AppData });
    } catch (error) {
      console.error("Notlar diske kaydedilirken hata:", error);
      throw error;
    }
  });
  // Kuyruk bir hatada tıkanmasın
  writeQueue = job.catch(() => undefined);
  return job;
}

/** Bekleyen tüm yazmaların bitmesini bekler (çıkıştan önce). */
export function waitForPendingSaves(): Promise<void> {
  return writeQueue;
}
