import { useEffect, useState } from "react";

interface QuickShortcutModalProps {
  isOpen: boolean;
  /** Şu anki kısayol, örn. "Control+Shift+Alt+N" */
  current: string;
  defaultAccel: string;
  onClose: () => void;
  /** Kaydedilemezse hata mesajı döndürür; başarılıysa null */
  onSave: (accel: string) => Promise<string | null>;
}

/** KeyboardEvent.code -> kısayol motorunun anladığı tuş adı (yalnızca güvenli tuşlar) */
function keyName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (code === "Space") return "Space";
  return null;
}

export const prettyAccel = (accel: string) => accel.replace("Control", "Ctrl").replace(/\+/g, " + ");

/** Genel (her yerden) hızlı not kısayolunu seçtiren pencere: kullanıcı istediği tuş birleşimine basar */
export function QuickShortcutModal({ isOpen, current, defaultAccel, onClose, onSave }: QuickShortcutModalProps) {
  const [accel, setAccel] = useState(current);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setAccel(current);
      setMessage("");
    }
  }, [isOpen, current]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      const key = keyName(e.code);
      const mods = [e.ctrlKey && "Control", e.shiftKey && "Shift", e.altKey && "Alt"].filter(Boolean) as string[];
      if (!key) {
        setMessage("Bu tuş desteklenmiyor. Harf, rakam, F1–F12 ya da Boşluk kullanın.");
        return;
      }
      if (mods.length === 0) {
        setMessage("Kısayolda en az bir Ctrl / Shift / Alt tuşu olmalı (yoksa yazı yazarken tetiklenir).");
        return;
      }
      setMessage("");
      setAccel([...mods, key].join("+"));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen]);

  if (!isOpen) return null;

  const save = async () => {
    setBusy(true);
    const err = await onSave(accel);
    setBusy(false);
    if (err) setMessage(err);
    else onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" style={{ width: "min(440px, 92vw)" }} onClick={(e) => e.stopPropagation()}>
        <h4>Hızlı Not Kısayolu</h4>
        <p>Başka bir uygulamadayken bu tuşlara basınca CogNote öne gelir ve yeni not açılır. İstediğin tuş birleşimine şimdi bas:</p>
        <div className="shortcut-capture">{prettyAccel(accel)}</div>
        {message && <p className="shortcut-msg">{message}</p>}
        <p className="shortcut-note">Yaygın kısayollar (örn. Ctrl+Alt+N) başka uygulamalarla çakışabilir; üç tuşlu bir birleşim daha güvenlidir.</p>
        <div className="modal-actions">
          <button className="btn-cancel" onClick={() => setAccel(defaultAccel)}>
            Varsayılan
          </button>
          <button className="btn-cancel" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy} onClick={() => void save()}>
            Kaydet
          </button>
        </div>
      </div>
    </div>
  );
}
