import { RefObject, useEffect, useRef, useState } from "react";
import { NoteType } from "../types/note";
import { KIND_META, KIND_ORDER } from "./kinds";
import { KindReason, kindReasonText } from "../services/agentService";
import { previewOf } from "./FolderTile";

interface Props {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Yapay zeka türü belirlerken true */
  busy: boolean;
  onSubmit: (text: string) => void;
  /** Son eklenen notun gittiği klasör (yanlışsa değiştirilebilir) */
  status: { type: NoteType; source: "ai" | "user" } | null;
  onMove: (type: NoteType) => void;
  hasKey: boolean;
  /** Yapay zeka türü seçemedi: not beklemede, kullanıcıdan klasör seçmesi istenir */
  pending: { text: string; hint?: NoteType; reason: KindReason } | null;
  onChoose: (type: NoteType) => void;
  onCancelPending: () => void;
  /** Hatırlatma notu eklendi ama alarm kurulamadı */
  alarmProblem: boolean;
  onOpenReminders: () => void;
}

/** Ana ekranın ortasındaki yazı kutusu: not yazılır, yapay zeka doğru klasöre koyar. */
export function Composer({ inputRef, busy, onSubmit, status, onMove, hasKey, pending, onChoose, onCancelPending, alarmProblem, onOpenReminders }: Props) {
  const [text, setText] = useState("");

  // Kutu yazdıkça uzar (en fazla ~8 satır)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text, inputRef]);

  // Seçim bitince (bekleyen not kalkınca) yazı kutusuna geri dön
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending) inputRef.current?.focus();
    wasPending.current = !!pending;
  }, [pending, inputRef]);

  const submit = () => {
    const clean = text.trim();
    if (!clean) return;
    onSubmit(clean);
    setText("");
    inputRef.current?.focus();
  };

  return (
    <section className="composer" aria-label="Yeni not">
      <div className="composer-box">
        <textarea
          ref={inputRef}
          className="composer-input"
          rows={3}
          value={text}
          placeholder={pending ? "Önce not türünü seçin…" : "Notunuzu yazın…"}
          disabled={!!pending}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") {
              e.currentTarget.blur();
            }
          }}
        />
        <div className="composer-bar">
          <span className="composer-hint">Enter ile ekle · Shift+Enter yeni satır</span>
          <button className="composer-send" onClick={submit} disabled={!text.trim()} title="Notu ekle (Enter)">
            Ekle ➤
          </button>
        </div>
      </div>

      <div className="composer-status" aria-live="polite">
        {pending ? (
          <div className="composer-pending" role="alert">
            <div className="pending-msg">
              ⚠ {kindReasonText(pending.reason)} <strong>Not türünü seçiniz:</strong>
            </div>
            <div className="pending-note">“{previewOf(pending.text, 90)}”</div>
            <div className="pending-btns">
              {KIND_ORDER.map((k) => (
                <button key={k} className={`pending-btn kind-${k} ${pending.hint === k ? "suggested" : ""}`} onClick={() => onChoose(k)}>
                  {KIND_META[k].icon} {KIND_META[k].title}
                  {pending.hint === k && <span className="pending-suggest">önerilen</span>}
                </button>
              ))}
              <button
                className="pending-cancel"
                onClick={() => {
                  setText(pending.text);
                  onCancelPending();
                }}
              >
                Vazgeç
              </button>
            </div>
          </div>
        ) : busy ? (
          <span className="composer-busy">🤖 Not türü belirleniyor…</span>
        ) : status ? (
          <>
            <span className={`composer-done kind-${status.type}`}>
              ✓ {KIND_META[status.type].icon} {KIND_META[status.type].folder} klasörüne eklendi
            </span>
            {alarmProblem && (
              <span className="composer-alarm-warn">
                ⚠ Alarm otomatik kurulamadı.{" "}
                <button className="composer-fix-btn kind-reminder" onClick={onOpenReminders}>
                  ⏰ Zamanı elle seç
                </button>
              </span>
            )}
            <span className="composer-fix">
              Yanlış mı?
              {KIND_ORDER.filter((k) => k !== status.type).map((k) => (
                <button key={k} className={`composer-fix-btn kind-${k}`} onClick={() => onMove(k)}>
                  {KIND_META[k].icon} {KIND_META[k].title}
                </button>
              ))}
            </span>
          </>
        ) : (
          <span className="composer-tip">
            {hasKey ? "Yapay zeka notun türünü seçip doğru klasöre koyar; emin olamazsa size sorar." : "API anahtarı yok: not türünü her seferinde siz seçersiniz."}
          </span>
        )}
      </div>
    </section>
  );
}
