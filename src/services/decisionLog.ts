import { AgentDecision, AgentProposal, AgentStep, AgentTool, Note, ProposalStatus } from "../types/note";
import { describeProposal } from "./agentService";

/** Karar günlüğündeki tek satır: bir notta ajanın verdiği tek karar */
export type DecisionTool = AgentTool | "tur_sec";

export interface DecisionEntry {
  key: string;
  noteId: string;
  notePreview: string;
  /** Kararın verildiği an (ISO) */
  at: string;
  tool: DecisionTool;
  decision: AgentDecision;
  status: ProposalStatus;
  /** Güven skoru; bilinmiyorsa null (ör. tür seçimi soruları) */
  confidence: number | null;
  reason: string;
  summary: string;
  steps: AgentStep[];
}

export const TOOL_LABEL: Record<DecisionTool, string> = {
  tur_sec: "Not türü seç",
  etiket_ekle: "Etiket ekle",
  hatirlatici_olustur: "Hatırlatıcı kur",
  soru_sor: "Soru sor",
};

export const DECISION_LABEL: Record<AgentDecision, string> = {
  auto: "Otomatik",
  approve: "Onaya sundu",
  ask: "Sordu",
  skip: "Atladı",
};

export const STATUS_LABEL: Record<ProposalStatus, string> = {
  done: "Yapıldı",
  pending: "Onay bekliyor",
  asked: "Cevap bekliyor",
  rejected: "Reddedildi",
  undone: "Geri alındı",
  skipped: "Yapılmadı",
};

function preview(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 70 ? `${one.slice(0, 70)}…` : one;
}

/** Tüm notlardaki ajan koşularını tek listeye toplar, en yeni önce. */
export function buildDecisionLog(notes: Note[]): DecisionEntry[] {
  const out: DecisionEntry[] = [];
  for (const n of notes) {
    if (!n.agent) continue;
    const { agent } = n;
    agent.proposals.forEach((p: AgentProposal, i) =>
      out.push({
        key: `${n.id}|${agent.at}|${i}|${p.id}`,
        noteId: n.id,
        notePreview: preview(agent.for),
        at: agent.at,
        tool: p.tool,
        decision: p.decision,
        status: p.status,
        confidence: p.confidence,
        reason: p.reason,
        summary: describeProposal(p),
        steps: agent.steps,
      }),
    );
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export interface DecisionStats {
  total: number;
  byDecision: Record<AgentDecision, number>;
  /** Otomatik yapılanlardan kullanıcının geri aldığı oran (0-1); örnek yoksa null */
  undoRate: number | null;
  autoCount: number;
  /** Onaya sunulanlardan karara bağlananların kabul oranı (0-1); örnek yoksa null */
  approveRate: number | null;
  approveResolved: number;
  avgConfidence: number | null;
}

export function computeStats(entries: DecisionEntry[]): DecisionStats {
  const byDecision: Record<AgentDecision, number> = { auto: 0, approve: 0, ask: 0, skip: 0 };
  for (const e of entries) byDecision[e.decision]++;

  const autos = entries.filter((e) => e.decision === "auto");
  const undone = autos.filter((e) => e.status === "undone").length;

  const approvals = entries.filter((e) => e.decision === "approve" && (e.status === "done" || e.status === "rejected"));
  const accepted = approvals.filter((e) => e.status === "done").length;

  const scored = entries.filter((e) => e.confidence !== null);
  const avg = scored.length ? scored.reduce((s, e) => s + (e.confidence as number), 0) / scored.length : null;

  return {
    total: entries.length,
    byDecision,
    undoRate: autos.length ? undone / autos.length : null,
    autoCount: autos.length,
    approveRate: approvals.length ? accepted / approvals.length : null,
    approveResolved: approvals.length,
    avgConfidence: avg,
  };
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Değerlendirme/sunum için: günlüğü CSV metnine çevirir. */
export function decisionLogToCsv(entries: DecisionEntry[]): string {
  const header = ["zaman", "not", "arac", "karar", "durum", "guven", "gerekce", "eylem"];
  const rows = entries.map((e) =>
    [e.at, e.notePreview, e.tool, e.decision, e.status, e.confidence === null ? "" : e.confidence.toFixed(2), e.reason, e.summary].map(csvCell).join(","),
  );
  return [header.join(","), ...rows].join("\n");
}

// ------------------------------------------------------- kalıcı günlük
// Notlardaki ajan koşusu yeniden planlamada, notun silinmesinde ya da taşınmasında kaybolur.
// Günlük bu yüzden ayrı tutulur: notlardaki son durum günlüğe eklenir/güncellenir, hiçbir zaman silinmez.

const JOURNAL_KEY = "cognote_decision_journal";
export const JOURNAL_MAX = 300;

export function loadJournal(): DecisionEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(JOURNAL_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    const list = raw.filter((e) => e && typeof e.key === "string" && typeof e.at === "string") as DecisionEntry[];
    // Tür sorusu yalnızca açık oturumda cevaplanabilir; uygulama kapanırken cevapsız kaldıysa kapanmış sayılır
    return list.map((e) =>
      e.tool === "tur_sec" && e.status === "asked"
        ? { ...e, status: "rejected" as const, summary: "Cevaplanmadan kapandı, not eklenmedi", steps: [...e.steps, { kind: "user" as const, text: "Seçim yapılmadan uygulama kapandı." }] }
        : e,
    );
  } catch {
    return [];
  }
}

export function saveJournal(entries: DecisionEntry[]): void {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries));
  } catch {
    /* depolama dolu/kapalı: günlük yalnızca bellekte kalır */
  }
}

/** Günlüğe güncel girdileri işler (anahtara göre ekler/günceller). Değişiklik yoksa aynı diziyi döndürür. */
export function mergeJournal(prev: DecisionEntry[], incoming: DecisionEntry[]): DecisionEntry[] {
  if (!incoming.length) return prev;
  const map = new Map(prev.map((e) => [e.key, e]));
  let changed = false;
  for (const e of incoming) {
    const old = map.get(e.key);
    if (!old || old.status !== e.status || old.summary !== e.summary || old.steps.length !== e.steps.length || old.reason !== e.reason) {
      map.set(e.key, e);
      changed = true;
    }
  }
  if (!changed) return prev;
  return [...map.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, JOURNAL_MAX);
}

/**
 * Artık cevaplanamayacak/onaylanamayacak kayıtları kapatır: ajan notu yeniden planladıysa (cevap verildi),
 * not silindi ya da taşındıysa ya da onay kartı yenisiyle değiştiyse. Değişiklik yoksa aynı diziyi döndürür.
 */
export function resolveStale(entries: DecisionEntry[], notes: Note[]): DecisionEntry[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  let changed = false;
  const next = entries.map((e) => {
    if (e.tool === "tur_sec" || (e.status !== "asked" && e.status !== "pending")) return e;
    const note = byId.get(e.noteId);
    if (note?.agent && note.agent.at === e.at) return e; // hâlâ güncel koşu: bekliyor
    changed = true;
    if (note?.agent && e.status === "asked") {
      return { ...e, status: "done" as const, steps: [...e.steps, { kind: "user" as const, text: "Cevap verdin, ajan notu yeniden planladı." }] };
    }
    const why = note ? "Ajan notu yeniden planladı; bu öneri geçersiz kaldı." : "Not silindi ya da taşındı; bu öneri geçersiz kaldı.";
    return { ...e, status: "skipped" as const, steps: [...e.steps, { kind: "policy" as const, text: why }] };
  });
  return changed ? next : entries;
}
