import { Note } from "../types/note";
import { formatDateTime, formatRelative, getDueDate, parseLocal } from "../services/dateUtils";

interface AlarmModalProps {
  ringing: Note[];
  onDismiss: (id: string) => void;
  onDismissAll: () => void;
  onSnooze: (id: string, minutes: number) => void;
  onSnoozeAll: (minutes: number) => void;
}

const SNOOZE_OPTIONS = [
  { label: "5 dk", minutes: 5 },
  { label: "10 dk", minutes: 10 },
  { label: "1 sa", minutes: 60 },
];

export function AlarmModal({ ringing, onDismiss, onDismissAll, onSnooze, onSnoozeAll }: AlarmModalProps) {
  if (ringing.length === 0) return null;
  const now = new Date();

  return (
    <div className="modal-overlay alarm-overlay">
      <div className="modal-dialog alarm-dialog" role="alertdialog" aria-label="Alarm">
        <div className="alarm-bell">⏰</div>
        <h3 className="alarm-heading">{ringing.length > 1 ? `${ringing.length} alarm çalıyor` : "Alarm!"}</h3>

        <div className="alarm-list">
          {ringing.map((n) => {
            const original = parseLocal(n.eventDate);
            const due = getDueDate(n);
            const lateMs = due ? now.getTime() - due.getTime() : 0;
            const missed = lateMs > 2 * 60_000;
            return (
              <div key={n.id} className="alarm-item">
                <div className="alarm-item-title">{n.eventTitle || n.text.split("\n")[0] || "Hatırlatma"}</div>
                {n.text.trim() && n.eventTitle && n.text.trim() !== n.eventTitle && (
                  <div className="alarm-item-text">{n.text}</div>
                )}
                <div className="alarm-item-time">
                  {original ? formatDateTime(original) : ""}
                  {missed && due && <span className="alarm-missed"> · kaçırıldı ({formatRelative(due, now)})</span>}
                </div>
                <div className="alarm-item-actions">
                  <span className="alarm-snooze-label">Ertele:</span>
                  {SNOOZE_OPTIONS.map((o) => (
                    <button key={o.minutes} className="btn-cancel alarm-snooze-btn" onClick={() => onSnooze(n.id, o.minutes)}>
                      {o.label}
                    </button>
                  ))}
                  <button className="btn-primary alarm-done-btn" onClick={() => onDismiss(n.id)}>
                    Tamam
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {ringing.length > 1 && (
          <div className="alarm-footer">
            <button className="btn-cancel" onClick={() => onSnoozeAll(10)}>
              Hepsini 10 dk ertele
            </button>
            <button className="btn-primary" onClick={onDismissAll}>
              Hepsini kapat
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
