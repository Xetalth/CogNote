import { Note, NoteType } from "../types/note";
import { KIND_META } from "./kinds";
import { formatDateTime, formatRelative, parseLocal } from "../services/dateUtils";

interface Props {
  kind: NoteType;
  /** Bu klasördeki (aramaya uyan) notlar */
  notes: Note[];
  now: Date;
  pulse: boolean;
  /** Ajanın onay/cevap beklediği not sayısı */
  attention?: number;
  onOpen: (kind: NoteType) => void;
}

/** Markdown işaretlerini temizleyip kısa, tek paragraflık önizleme yapar */
export function previewOf(text: string, max = 130): string {
  const flat = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[#>\-*\s]+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Ana ekrandaki klasör kutucuğu: en son yazılan notu kısaca gösterir, tıklayınca klasör açılır. */
export function FolderTile({ kind, notes, now, pulse, attention = 0, onOpen }: Props) {
  const meta = KIND_META[kind];
  const latest = notes.reduce<Note | null>((best, n) => (!best || n.createdAt > best.createdAt ? n : best), null);
  const alarm = latest?.type === "reminder" ? parseLocal(latest.eventDate) : null;

  return (
    <button
      className={`folder-tile kind-${kind} ${pulse ? "pulse" : ""}`}
      data-folder={kind}
      onClick={() => onOpen(kind)}
      title={`${meta.title} klasörünü aç (${meta.shortcut}: yeni not)`}
    >
      <span className="tile-head">
        <span className="tile-icon" aria-hidden>
          {meta.icon}
        </span>
        <span className="tile-title">{meta.title}</span>
        <span className="count-pill">{notes.length}</span>
      </span>
      <span className="tile-body">
        {latest ? (
          <>
            <span className="tile-text">{previewOf(latest.text) || "(boş not)"}</span>
            {alarm && <span className="tile-alarm">⏰ {formatDateTime(alarm)}</span>}
            <span className="tile-meta">{formatRelative(new Date(latest.createdAt), now)}</span>
          </>
        ) : (
          <span className="tile-empty">{meta.empty}</span>
        )}
      </span>
      {attention > 0 && (
        <span className="tile-attn" title="Ajan bu notlar için onayını ya da cevabını bekliyor">
          🤖 {attention} not onay bekliyor
        </span>
      )}
      <span className="tile-open">Aç →</span>
    </button>
  );
}
