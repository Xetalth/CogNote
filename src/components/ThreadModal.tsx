import { useEffect, useMemo, useRef, useState } from "react";
import { MarkdownView } from "./MarkdownView";
import { ThreadGraph, ThreadGraphNode } from "./ThreadGraph";
import { Note, descendantIds, hasFreshTitle, nodeTitle, replyTree } from "../types/note";
import { getApiKey } from "../services/aiService";
import { formatDateTime } from "../services/dateUtils";
import { parseLocal } from "../services/dateUtils";

interface ThreadModalProps {
  note: Note | undefined;
  /** Pencere açılırken seçilecek düğüm (örn. az önce eklenen alt not); yoksa ana not */
  focusId?: string;
  onClose: () => void;
  onCopy: (text: string) => void;
  onChangeText: (id: string, text: string) => void;
  /** Seçili düğümün altına alt not eklemek için küçük ekleme penceresini açar */
  onAddClick: (noteId: string, parentId?: string) => void;
  onEditReply: (id: string, replyId: string, text: string) => void;
  onDeleteReply: (id: string, replyId: string) => void;
  /** Düğüm için yapay zeka başlığı üretir (replyId yoksa ana not) */
  onGenerateTitle: (id: string, replyId: string | null, text: string) => void;
}

const stamp = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : formatDateTime(d);
};

/**
 * Notun alt not grafiği (Obsidian'a benzer): ana not ortada, alt notlar ona, alt notların alt notları onlara bağlı.
 * Sağdaki panelde seçili düğümün metni okunur/düzenlenir, ona alt not eklenir ya da silinir.
 */
export function ThreadModal({ note, focusId, onClose, onCopy, onChangeText, onAddClick, onEditReply, onDeleteReply, onGenerateTitle }: ThreadModalProps) {
  const noteId = note?.id;
  const [selectedId, setSelectedId] = useState<string>("");
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [view, setView] = useState<"graph" | "note">("graph");
  const lastCount = useRef(0);
  const titleTried = useRef(new Set<string>());

  const entries = useMemo(() => (note ? replyTree(note) : []), [note]);
  const replyCount = entries.length;

  // Başlığı olmayan (ya da metni değişmiş) düğümler için otomatik başlık iste
  useEffect(() => {
    if (!note || !getApiKey()) return;
    const want = (id: string, replyId: string | null, text: string, title?: string, titleFor?: string) => {
      const key = `${id}|${text}`;
      if (!text.trim() || hasFreshTitle(text, title, titleFor) || titleTried.current.has(key)) return;
      titleTried.current.add(key);
      onGenerateTitle(note.id, replyId, text);
    };
    want(note.id, null, note.text, note.title, note.titleFor);
    for (const e of entries) want(e.reply.id, e.reply.id, e.reply.text, e.reply.title, e.reply.titleFor);
  }, [note, entries, onGenerateTitle]);

  // Başka bir not açılınca ana notu seç
  useEffect(() => {
    setSelectedId(focusId ?? noteId ?? "");
    setView("graph");
    setEditing(false);
    setConfirmDelete(false);
    lastCount.current = replyCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  // Yeni alt not eklenince onu seç; seçili düğüm silindiyse ana nota dön
  useEffect(() => {
    if (!note) return;
    if (replyCount > lastCount.current) {
      setView("graph");
      const newest = note.replies?.[note.replies.length - 1];
      if (newest) setSelectedId(newest.id);
    }
    lastCount.current = replyCount;
    if (selectedId && selectedId !== note.id && !entries.some((e) => e.reply.id === selectedId)) setSelectedId(note.id);
  }, [replyCount, note, entries, selectedId]);

  useEffect(() => {
    setEditing(false);
    setConfirmDelete(false);
  }, [selectedId]);

  useEffect(() => {
    if (!noteId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (view === "note" && !editing) setView("graph");
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [noteId, onClose, view, editing]);

  const graph = useMemo(() => {
    if (!note) return { nodes: [] as ThreadGraphNode[], links: [] as { source: string; target: string }[] };
    const childCount = new Map<string, number>();
    for (const e of entries) {
      const parent = e.parentId ?? note.id;
      childCount.set(parent, (childCount.get(parent) ?? 0) + 1);
    }
    const nodes: ThreadGraphNode[] = [
      { id: note.id, label: nodeTitle(note.text, note.title, note.titleFor), childCount: childCount.get(note.id) ?? 0, isRoot: true, text: note.text, meta: stamp(note.createdAt) },
      ...entries.map((e) => ({ id: e.reply.id, label: nodeTitle(e.reply.text, e.reply.title, e.reply.titleFor), childCount: childCount.get(e.reply.id) ?? 0, isRoot: false, text: e.reply.text, meta: stamp(e.reply.createdAt) })),
    ];
    const links = entries.map((e) => ({ source: e.parentId ?? note.id, target: e.reply.id }));
    return { nodes, links };
  }, [note, entries]);

  if (!note) return null;

  const isRoot = selectedId === note.id;
  const selectedReply = isRoot ? undefined : note.replies?.find((r) => r.id === selectedId);
  const text = isRoot ? note.text : selectedReply?.text ?? "";
  const created = isRoot ? note.createdAt : selectedReply?.createdAt;
  const doomed = selectedReply ? descendantIds(note, selectedReply.id).length : 0;
  const alarmAt = parseLocal(note.eventDate);
  const heading = note.type === "question" ? "Soru" : note.type === "reminder" ? "Hatırlatma" : "Not";
  const icon = note.type === "question" ? "💡" : note.type === "reminder" ? "⏰" : "📝";

  const setText = (value: string) => (isRoot ? onChangeText(note.id, value) : onEditReply(note.id, selectedId, value));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog viewer-dialog thread-dialog" role="dialog" aria-label={heading} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          {view === "note" && (
            <button className="btn-cancel thread-back" onClick={() => setView("graph")}>
              ← Grafiğe dön
            </button>
          )}
          <div className="viewer-heading">
            <h4>
              {icon} {heading} grafiği
            </h4>
            <div className="viewer-subtitle">
              {replyCount > 0 ? `${replyCount} alt not` : "Henüz alt not yok"} · Oluşturuldu: {stamp(note.createdAt)}
            </div>
          </div>
          <button className="modal-close-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        <div className="thread-split">
          <div className={view === "graph" ? "thread-graph-slot" : "thread-graph-slot hidden"}>
            <ThreadGraph
              nodes={graph.nodes}
              links={graph.links}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                setView("note");
              }}
            />
          </div>

          {view === "note" && (
          <aside className="thread-panel">
            <div className="thread-panel-head">
              <strong>{isRoot ? `${icon} Ana not` : "↳ Alt not"}</strong>
              <span className="thread-panel-meta">
                {stamp(created)}
                {text.trim() && (
                  <button className="icon-btn" title="Kopyala" aria-label="Notu kopyala" onClick={() => onCopy(text)}>
                    ⧉
                  </button>
                )}
              </span>
            </div>

            <div className="thread-panel-body">
              {editing ? (
                <textarea
                  className="thread-panel-edit"
                  autoFocus
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onBlur={() => {
                    setEditing(false);
                    if (!isRoot && !text.trim()) {
                      onDeleteReply(note.id, selectedId);
                      setView("graph");
                    }
                  }}
                  placeholder="Yazın... (Markdown desteklenir)"
                />
              ) : (
                <div className="thread-panel-text" title="Düzenlemek için tıklayın" onClick={() => !window.getSelection()?.toString() && setEditing(true)}>
                  {text.trim() ? <MarkdownView className="viewer-markdown md-breaks">{text}</MarkdownView> : <div className="empty-hint">Boş. Yazmak için tıklayın.</div>}
                </div>
              )}

              {isRoot && note.type === "question" && note.aiResponse && (
                <div className="thread-ai">
                  <div className="card-summary-label">✨ Yapay zeka özeti</div>
                  <MarkdownView className="viewer-markdown">{note.aiResponse}</MarkdownView>
                </div>
              )}
              {isRoot && alarmAt && (
                <div className="thread-alarm">
                  ⏰ {formatDateTime(alarmAt)}
                  {note.alarmState === "done" ? " (tamamlandı)" : ""}
                </div>
              )}
            </div>

            <div className="thread-panel-actions">
              <button className="sparkle-pill" onClick={() => onAddClick(note.id, isRoot ? undefined : selectedId)}>
                <span className="sparkle-label">＋ Alt not ekle</span>
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <i key={i} className="sparkle" style={{ ["--a" as string]: `${i * 45 + 12}deg`, ["--d" as string]: `${i * 40}ms` }} aria-hidden="true">
                    ✦
                  </i>
                ))}
              </button>
              {!isRoot &&
                (confirmDelete ? (
                  <button
                    className="btn-danger"
                    onClick={() => {
                      onDeleteReply(note.id, selectedId);
                      setConfirmDelete(false);
                      setView("graph");
                    }}
                  >
                    {doomed > 0 ? `Evet, sil (+${doomed} alt not)` : "Evet, sil"}
                  </button>
                ) : (
                  <button className="btn-cancel danger-text" onClick={() => setConfirmDelete(true)}>
                    🗑 Sil
                  </button>
                ))}
            </div>
          </aside>
          )}
        </div>

        <div className="modal-actions viewer-actions">
          {view === "graph" && (
            <button className="btn-cancel" onClick={() => onAddClick(note.id)}>
              ＋ Ana nota alt not ekle
            </button>
          )}
          <button className="btn-primary" onClick={onClose}>
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}
