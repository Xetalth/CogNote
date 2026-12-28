import { useEffect, useState } from "react";
import { Note } from "../types/note";

interface AddReplyModalProps {
  /** Alt not eklenecek not; undefined ise pencere kapalıdır */
  note: Note | undefined;
  /** Doluysa yeni alt not, ana nota değil bu alt notun altına bağlanır */
  parentId?: string;
  onClose: () => void;
  onSubmit: (id: string, text: string, parentId?: string) => void;
}

/** 💬 butonuna basınca açılan küçük "alt not yaz" penceresi */
export function AddReplyModal({ note, parentId, onClose, onSubmit }: AddReplyModalProps) {
  const [text, setText] = useState("");
  const noteId = note?.id;
  const parentText = parentId ? note?.replies?.find((r) => r.id === parentId)?.text : note?.text;

  useEffect(() => {
    setText("");
  }, [noteId, parentId]);

  useEffect(() => {
    if (!noteId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [noteId, onClose]);

  if (!note) return null;

  const submit = () => {
    if (text.trim()) onSubmit(note.id, text, parentId);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog add-reply-dialog" role="dialog" aria-label="Alt not ekle" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h4>💬 Alt not ekle</h4>
          <button className="modal-close-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <div className="add-reply-parent" title={parentText}>
          {parentId ? "↳ " : ""}
          {(parentText ?? "").trim().split("\n")[0] || "(boş not)"}
        </div>
        <textarea
          className="add-reply-input"
          autoFocus
          rows={5}
          value={text}
          placeholder="Alt notunuzu yazın... (Markdown desteklenir, Ctrl+Enter ile ekle)"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={!text.trim()} onClick={submit}>
            Ekle
          </button>
        </div>
      </div>
    </div>
  );
}
