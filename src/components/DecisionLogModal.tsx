import { useMemo, useState } from "react";
import { AgentDecision } from "../types/note";
import { DECISION_LABEL, DecisionEntry, STATUS_LABEL, TOOL_LABEL, computeStats, decisionLogToCsv } from "../services/decisionLog";
import { formatDateTime, parseLocal } from "../services/dateUtils";
import type { Notify } from "../hooks/useToasts";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Kalıcı karar günlüğü (en yeni önce) */
  entries: DecisionEntry[];
  /** Hâlâ var olan notların id'leri; yoksa satırda "not silindi" yazar */
  liveNoteIds: Set<string>;
  notify: Notify;
}

const STEP_ICON: Record<string, string> = { observe: "👁", plan: "🧭", verify: "🔎", policy: "⚖️", act: "✅", user: "👤" };

type Filter = "all" | AgentDecision;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Hepsi" },
  { id: "auto", label: "Otomatik" },
  { id: "approve", label: "Onaya sunulan" },
  { id: "ask", label: "Sorulan" },
  { id: "skip", label: "Atlanan" },
];

const pct = (v: number | null) => (v === null ? "—" : `%${Math.round(v * 100)}`);

/** Ajanın bütün kararlarının tek ekranda şeffaf dökümü: ne yaptı, neden, ne kadar emindi, kullanıcı ne dedi. */
export function DecisionLogModal({ isOpen, onClose, entries, liveNoteIds, notify }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [openKey, setOpenKey] = useState<string | null>(null);

  const stats = useMemo(() => computeStats(entries), [entries]);

  if (!isOpen) return null;
  const shown = filter === "all" ? entries : entries.filter((e) => e.decision === filter);

  const copyCsv = async () => {
    try {
      await navigator.clipboard.writeText(decisionLogToCsv(entries));
      notify("success", "Karar günlüğü CSV olarak panoya kopyalandı.");
    } catch {
      notify("error", "Panoya kopyalanamadı.");
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog declog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h4>⚖️ Ajan Karar Günlüğü</h4>
          <button className="modal-close-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="settings-help" style={{ marginTop: 0 }}>
          Ajanın verdiği her karar burada. Kararı model değil kod verir: güven eşiğini geçerse kendi yapar, geçmezse sana sorar ya da yapmaz. Notu silsen ya da ajan yeniden çalışsa bile kararlar burada kalır (son 300 karar).
        </p>

        <div className="declog-stats">
          <div className="declog-stat">
            <b>{stats.total}</b>
            <span>karar</span>
          </div>
          <div className="declog-stat">
            <b>{stats.byDecision.auto}</b>
            <span>otomatik</span>
          </div>
          <div className="declog-stat">
            <b>{stats.byDecision.approve + stats.byDecision.ask}</b>
            <span>sana sordu</span>
          </div>
          <div className="declog-stat">
            <b>{stats.byDecision.skip}</b>
            <span>atladı</span>
          </div>
          <div className="declog-stat" title="Otomatik yapılanlardan geri aldıkların">
            <b>{pct(stats.undoRate)}</b>
            <span>geri alma{stats.autoCount ? ` (${stats.autoCount} otomatikten)` : ""}</span>
          </div>
          <div className="declog-stat" title="Onaya sunulup karara bağlananlardan kabul ettiklerin">
            <b>{pct(stats.approveRate)}</b>
            <span>onay kabulü{stats.approveResolved ? ` (${stats.approveResolved} karardan)` : ""}</span>
          </div>
        </div>

        <div className="declog-filters">
          {FILTERS.map((f) => (
            <button key={f.id} className={`declog-chip ${filter === f.id ? "active" : ""}`} onClick={() => setFilter(f.id)}>
              {f.label}
              {f.id !== "all" && <em>{stats.byDecision[f.id]}</em>}
            </button>
          ))}
          <button className="declog-chip declog-copy" onClick={() => void copyCsv()} disabled={entries.length === 0}>
            CSV kopyala
          </button>
        </div>

        <div className="declog-list">
          {shown.length === 0 && (
            <div className="empty-hint">{entries.length === 0 ? "Ajan henüz bir not üzerinde çalışmadı." : "Bu filtrede karar yok."}</div>
          )}
          {shown.map((e) => {
            const when = parseLocal(e.at);
            const open = openKey === e.key;
            return (
              <div key={e.key} className={`declog-row dec-${e.decision} ${open ? "open" : ""}`}>
                <button className="declog-head" onClick={() => setOpenKey(open ? null : e.key)} aria-expanded={open}>
                  <span className={`declog-badge dec-${e.decision}`}>{DECISION_LABEL[e.decision]}</span>
                  <span className="declog-main">
                    <span className="declog-tool">
                      {TOOL_LABEL[e.tool]} · {e.summary}
                    </span>
                    <span className="declog-note">“{e.notePreview}”{e.noteId && !liveNoteIds.has(e.noteId) ? " · not silindi/taşındı" : ""}</span>
                  </span>
                  <span className="declog-side">
                    {e.confidence !== null && (
                      <span className="declog-conf" title="Güven skoru">
                        <span className="declog-conf-bar" style={{ width: `${Math.round(e.confidence * 100)}%` }} />
                      </span>
                    )}
                    <span className="declog-meta">
                      {e.confidence !== null ? `%${Math.round(e.confidence * 100)} · ` : ""}
                      {STATUS_LABEL[e.status]}
                    </span>
                  </span>
                </button>
                {open && (
                  <div className="declog-detail">
                    <div className="declog-reason">
                      <b>Gerekçe:</b> {e.reason}
                    </div>
                    <ol className="declog-steps">
                      {e.steps.map((s, i) => (
                        <li key={i}>
                          <span>{STEP_ICON[s.kind] ?? "•"}</span> {s.text}
                        </li>
                      ))}
                    </ol>
                    {when && <div className="declog-time">{formatDateTime(when)}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
