import { useState } from "react";
import { Note, hasFreshAgent } from "../types/note";
import { describeProposal } from "../services/agentService";

export interface AgentActions {
  onRun: (id: string) => void;
  onResolve: (id: string, proposalId: string, approve: boolean) => void;
  onUndo: (id: string, proposalId: string) => void;
  onAnswer: (id: string, proposalId: string, answer: string) => void;
}

interface Props extends AgentActions {
  note: Note;
  /** API anahtarı var ve not ajan için yeterince uzun */
  canRun: boolean;
}

const STEP_ICON: Record<string, string> = {
  observe: "👁",
  plan: "🧭",
  verify: "🔎",
  policy: "⚖️",
  act: "✅",
  user: "👤",
};

/** Notun altında ajanın çalışması: onay kartları, sorular, yapılanlar ve açılır adım izi. */
export function AgentPanel({ note, canRun, onRun, onResolve, onUndo, onAnswer }: Props) {
  const [showTrace, setShowTrace] = useState(false);
  const [answer, setAnswer] = useState("");
  const run = hasFreshAgent(note) ? note.agent : undefined;

  if (note.isAgentLoading) {
    return <div className="agent-strip agent-loading">🤖 Ajan not üzerinde çalışıyor…</div>;
  }
  if (!run) {
    if (note.agentError) {
      return (
        <div className="agent-strip agent-error">
          <span>🤖 {note.agentError}</span>
          <button className="agent-link" onClick={() => onRun(note.id)}>
            Tekrar dene
          </button>
        </div>
      );
    }
    return canRun ? (
      <button className="agent-run-btn" title="Ajan notu okur, ne yapılabileceğini planlar; riskli işleri sana sorar" onClick={() => onRun(note.id)}>
        🤖 Ajanla incele
      </button>
    ) : null;
  }

  const pending = run.proposals.filter((p) => p.status === "pending");
  const asked = run.proposals.filter((p) => p.status === "asked");
  const done = run.proposals.filter((p) => p.status === "done");

  return (
    <div className="agent-box">
      {pending.map((p) => (
        <div key={p.id} className="agent-card agent-approve">
          <div className="agent-card-text">
            <span className="agent-badge">Onay bekliyor</span> {describeProposal(p)}
            {p.tool === "hatirlatici_olustur" ? " kurayım mı?" : " ekleyeyim mi?"}
            <div className="agent-meta">
              Güven %{Math.round(p.confidence * 100)}
              {p.reason ? ` · ${p.reason}` : ""}
            </div>
          </div>
          <div className="agent-btns">
            <button className="agent-btn yes" onClick={() => onResolve(note.id, p.id, true)}>
              Onayla
            </button>
            <button className="agent-btn no" onClick={() => onResolve(note.id, p.id, false)}>
              Reddet
            </button>
          </div>
        </div>
      ))}

      {asked.map((p) => (
        <div key={p.id} className="agent-card agent-ask">
          <div className="agent-card-text">
            <span className="agent-badge ask">Sorum var</span> {p.question}
          </div>
          <form
            className="agent-answer"
            onSubmit={(e) => {
              e.preventDefault();
              if (!answer.trim()) return;
              onAnswer(note.id, p.id, answer);
              setAnswer("");
            }}
          >
            <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Örn: yarın 14:30" maxLength={120} />
            <button className="agent-btn yes" type="submit" disabled={!answer.trim()}>
              Gönder
            </button>
          </form>
        </div>
      ))}

      {done.map((p) => (
        <div key={p.id} className="agent-done">
          <span>✓ {describeProposal(p)}</span>
          <button className="agent-link" title="Bu eylemi geri al" onClick={() => onUndo(note.id, p.id)}>
            ↩ Geri al
          </button>
        </div>
      ))}

      <button className="agent-link agent-trace-toggle" onClick={() => setShowTrace((v) => !v)}>
        {showTrace ? "▾" : "▸"} 🤖 Ajan adımları ({run.steps.length}){run.proposals.length === 0 ? " · yapılacak bir şey yok" : ""}
      </button>
      {showTrace && (
        <ol className="agent-trace">
          {run.steps.map((s, i) => (
            <li key={i}>
              <span className="agent-step-icon">{STEP_ICON[s.kind]}</span> {s.text}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
