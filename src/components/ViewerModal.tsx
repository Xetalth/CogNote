import { useEffect, useState } from "react";
import { MarkdownView } from "./MarkdownView";
import { Note } from "../types/note";

export interface ViewerState {
  /** Soru notunun detaylı açıklaması (notların kendisi ThreadModal'da açılır) */
  kind: "ai";
  id: string;
}

interface ViewerModalProps {
  viewer: ViewerState | null;
  note: Note | undefined;
  onClose: () => void;
  onCopy: (text: string) => void;
  /** Detaylı açıklamayı (yeniden) üret */
  onRegenerate: (id: string, text: string, summary?: string) => void;
  onChangeText: (id: string, text: string) => void;
}

/** Uzun içerikleri (detaylı AI açıklaması, uzun notlar) kartı şişirmeden okumak için pencere */
export function ViewerModal({ viewer, note, onClose, onCopy, onRegenerate, onChangeText }: ViewerModalProps) {
  const [isEditing, setIsEditing] = useState(false);

  // Başka bir içerik açıldığında düzenleme modundan çık
  useEffect(() => {
    setIsEditing(false);
  }, [viewer?.id, viewer?.kind]);

  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewer, onClose]);

  if (!viewer || !note) return null;

  const isAi = viewer.kind === "ai";
  const content = isAi ? note.aiDetail : note.text;
  const heading = isAi ? "Detaylı Açıklama" : "Not";

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog viewer-dialog" role="dialog" aria-label={heading} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <div className="viewer-heading">
            <h4>{isAi ? "✦ " : "📝 "}{heading}</h4>
            {isAi && <div className="viewer-subtitle">{note.text}</div>}
          </div>
          <button className="modal-close-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        <div className="viewer-body">
          {isAi && note.isDetailLoading && <div className="viewer-loading">Açıklama hazırlanıyor...</div>}

          {isAi && !note.isDetailLoading && note.aiError && !content && <div className="card-error">{note.aiError}</div>}

          {!isAi && isEditing ? (
            <textarea
              className="viewer-textarea"
              autoFocus
              value={note.text}
              onChange={(e) => onChangeText(note.id, e.target.value)}
            />
          ) : content ? (
            <MarkdownView className={`viewer-markdown ${isAi ? "" : "md-breaks"}`}>{content}</MarkdownView>
          ) : null}
        </div>

        <div className="modal-actions viewer-actions">
          {content && (
            <button className="btn-cancel" onClick={() => onCopy(content)}>
              Kopyala
            </button>
          )}
          {isAi ? (
            <button
              className="btn-cancel"
              disabled={note.isDetailLoading}
              onClick={() => onRegenerate(note.id, note.text, note.aiResponse)}
            >
              {content ? "Yeniden Oluştur" : "Tekrar Dene"}
            </button>
          ) : (
            <button className="btn-cancel" onClick={() => setIsEditing((v) => !v)}>
              {isEditing ? "Okuma Görünümü" : "Düzenle"}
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
