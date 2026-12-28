import { useEffect, useState } from "react";
import { MarkdownView } from "./MarkdownView";
import { Note } from "../types/note";

interface NoteReadModalProps {
  note: Note | undefined;
  onClose: () => void;
  onCopy: (text: string) => void;
  onChangeText: (id: string, text: string) => void;
}

/** "Devamını oku": notun tamamı; tıklayınca ya da Düzenle ile burada da düzeltilebilir */
export function NoteReadModal({ note, onClose, onCopy, onChangeText }: NoteReadModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const noteId = note?.id;

  useEffect(() => {
    setIsEditing(false);
  }, [noteId]);

  useEffect(() => {
    if (!noteId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [noteId, onClose]);

  if (!note) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog viewer-dialog" role="dialog" aria-label="Not" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h4>📝 Not</h4>
          <button className="modal-close-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <div className="viewer-body">
          {isEditing ? (
            <textarea
              className="viewer-textarea"
              autoFocus
              value={note.text}
              onChange={(e) => onChangeText(note.id, e.target.value)}
              placeholder="Notunuzu yazın... (Markdown desteklenir)"
            />
          ) : (
            <div className="thread-main" title="Düzenlemek için tıklayın" onClick={() => !window.getSelection()?.toString() && setIsEditing(true)}>
              <MarkdownView className="viewer-markdown md-breaks">{note.text}</MarkdownView>
            </div>
          )}
        </div>
        <div className="modal-actions viewer-actions">
          <button className="btn-cancel" onClick={() => onCopy(note.text)}>
            Kopyala
          </button>
          <button className="btn-cancel" onClick={() => setIsEditing((v) => !v)}>
            {isEditing ? "Okuma Görünümü" : "Düzenle"}
          </button>
          <button className="btn-primary" onClick={onClose}>
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}
