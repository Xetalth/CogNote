import { useEffect, useState } from "react";
import { BackupInfo, listBackups } from "../services/backupService";
import { formatLongDate, parseLocal } from "../services/dateUtils";

interface BackupsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestore: (name: string, mode: "merge" | "replace") => void;
}

/** Otomatik günlük yedeklerin listesi; seçilen yedek mevcut notlarla birleştirilebilir ya da onların yerine konabilir. */
export function BackupsModal({ isOpen, onClose, onRestore }: BackupsModalProps) {
  const [items, setItems] = useState<BackupInfo[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setItems(null);
    setError("");
    listBackups()
      .then(setItems)
      .catch(() => setError("Yedekler okunamadı."));
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" style={{ width: "min(460px, 92vw)" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h4>🗄️ Otomatik Yedekler</h4>
          <button className="modal-close-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="settings-help" style={{ marginTop: 0 }}>
          CogNote her gün ilk açılışta notlarınızın bir kopyasını alır ve son 7 günü saklar.
        </p>

        {error && <div className="settings-test settings-test-error">{error}</div>}
        {!items && !error && <div className="empty-hint">Yükleniyor...</div>}
        {items && items.length === 0 && <div className="empty-hint">Henüz otomatik yedek yok. İlk yedek, notlarınız olduğunda alınır.</div>}

        <div className="backup-list">
          {items?.map((b) => (
            <div key={b.name} className="backup-row">
              <div>
                <div className="backup-date">{formatLongDate(parseLocal(`${b.date}T00:00:00`) ?? new Date())}</div>
                <div className="backup-count">{b.noteCount} not</div>
              </div>
              <div className="backup-actions">
                <button className="btn-cancel" onClick={() => onRestore(b.name, "merge")}>
                  Birleştir
                </button>
                <button className="btn-danger" onClick={() => onRestore(b.name, "replace")}>
                  Değiştir
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
