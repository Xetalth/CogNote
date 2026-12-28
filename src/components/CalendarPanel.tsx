import { useMemo, useState } from "react";
import { Note } from "../types/note";
import { formatLongDate, formatTime, getDueDate, getNoteDateKey, parseLocal, toDateKey } from "../services/dateUtils";

const MONTH_NAMES = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const DAYS_OF_WEEK = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

interface CalendarPanelProps {
  reminders: Note[];
  now: Date;
  /** Seçili güne elle alarm ekler. existingId verilirse o hatırlatmaya, yoksa yeni hatırlatma oluşturur. */
  onAddAlarm: (dateKey: string, time: string, text: string, existingId?: string) => boolean;
  onClearAlarm: (id: string) => void;
}

function sortByTime(a: Note, b: Note): number {
  const ta = parseLocal(a.eventDate)?.getTime() ?? 0;
  const tb = parseLocal(b.eventDate)?.getTime() ?? 0;
  return ta - tb;
}

function timeLabel(n: Note): string {
  const d = parseLocal(n.eventDate);
  return d ? formatTime(d) : "";
}

export function CalendarPanel({ reminders, now, onAddAlarm, onClearAlarm }: CalendarPanelProps) {
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(toDateKey(new Date()));
  const [alarmTime, setAlarmTime] = useState("09:00");
  const [alarmText, setAlarmText] = useState("");
  const [alarmTarget, setAlarmTarget] = useState("new");
  const [isOpen, setIsOpen] = useState(true);

  const calYear = calendarDate.getFullYear();
  const calMonth = calendarDate.getMonth();
  const firstDayIndex = (new Date(calYear, calMonth, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const todayKey = toDateKey(now);

  // Gün -> o günün hatırlatmaları (bir kez hesapla)
  const byDay = useMemo(() => {
    const map = new Map<string, Note[]>();
    for (const n of reminders) {
      const key = getNoteDateKey(n);
      if (!key) continue;
      map.set(key, [...(map.get(key) ?? []), n]);
    }
    map.forEach((list) => list.sort(sortByTime));
    return map;
  }, [reminders]);

  const upcoming = useMemo(() => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    end.setHours(23, 59, 59, 999);
    return reminders
      .filter((n) => {
        if (n.alarmState === "done") return false;
        const d = getDueDate(n) ?? parseLocal(getNoteDateKey(n));
        return !!d && d >= start && d <= end;
      })
      .sort(sortByTime);
  }, [reminders, now]);

  const selectedEvents = selectedDate ? byDay.get(selectedDate) ?? [] : [];

  // Henüz alarmı olmayan, metni dolu hatırlatmalar: bunlara da buradan tarih verilebilir
  const unassigned = useMemo(() => reminders.filter((n) => !n.eventDate && n.text.trim()), [reminders]);
  const targetStillValid = alarmTarget === "new" || unassigned.some((n) => n.id === alarmTarget);
  const effectiveTarget = targetStillValid ? alarmTarget : "new";
  const isPastDay = !!selectedDate && selectedDate < todayKey;

  const submitAlarm = () => {
    if (!selectedDate) return;
    const ok = onAddAlarm(selectedDate, alarmTime, alarmText, effectiveTarget === "new" ? undefined : effectiveTarget);
    if (ok) {
      setAlarmText("");
      setAlarmTarget("new");
    }
  };

  return (
    <div className="calendar-panel">
      <div className="calendar-header">
        <button className="calendar-btn" onClick={() => setIsOpen((prev) => !prev)}>
          📅 {isOpen ? "Takvimi Kapat" : "Takvim"}
        </button>
      </div>

      <div className="calendar-content-wrapper">
        <div className={`calendar-body ${isOpen ? "open" : "closed"}`}>
          <div className="cal-title-row">
            <h3 className="cal-title">
              {MONTH_NAMES[calMonth]} {calYear}
            </h3>
            <div className="cal-title-actions">
              <button
                className="cal-today-btn"
                onClick={() => {
                  setCalendarDate(new Date());
                  setSelectedDate(todayKey);
                }}
                title="Bugüne Git"
              >
                Bugün
              </button>
              <button className="cal-nav-btn" onClick={() => setCalendarDate(new Date(calYear, calMonth - 1, 1))} aria-label="Önceki ay">
                ‹
              </button>
              <button className="cal-nav-btn" onClick={() => setCalendarDate(new Date(calYear, calMonth + 1, 1))} aria-label="Sonraki ay">
                ›
              </button>
            </div>
          </div>

          <div className="cal-grid cal-weekdays">
            {DAYS_OF_WEEK.map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>

          <div className="cal-grid cal-days">
            {Array.from({ length: firstDayIndex }).map((_, i) => (
              <div key={`empty-${i}`} className="cal-empty-cell" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const key = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const events = byDay.get(key);
              const hasPending = !!events?.some((n) => n.alarmState !== "done");
              return (
                <div
                  key={day}
                  onClick={() => setSelectedDate(key)}
                  className={`cal-day-cell ${key === todayKey ? "today" : ""} ${selectedDate === key ? "selected" : ""}`}
                >
                  <span>{day}</span>
                  {events && <div className={`cal-event-dot ${hasPending ? "" : "done"}`} />}
                </div>
              );
            })}
          </div>

          <div className="cal-selected-details">
            <div className="cal-details-title">
              {selectedDate ? formatLongDate(parseLocal(selectedDate) ?? now) : "Detay görmek için bir gün seçin"}
            </div>
            {selectedDate && (
              <div className="cal-details-list">
                {selectedEvents.map((n) => (
                  <div key={n.id} className={`cal-detail-item ${n.alarmState === "done" ? "done" : ""}`}>
                    <span className="cal-detail-time">{timeLabel(n) || "—"}</span>
                    <span className="cal-detail-text">{n.eventTitle || n.text}</span>
                    <span className="cal-detail-badge">{n.alarmState === "done" ? "✓" : n.alarmState === "pending" ? "⏰" : ""}</span>
                    {n.eventDate && (
                      <button className="cal-detail-remove" title="Alarmı kaldır" onClick={() => onClearAlarm(n.id)}>
                        ×
                      </button>
                    )}
                  </div>
                ))}
                {selectedEvents.length === 0 && <div className="cal-details-empty">Bu tarihte kayıtlı hatırlatıcı yok.</div>}
              </div>
            )}

            {selectedDate && (
              <div className="cal-add-alarm">
                <div className="cal-add-title">⏰ Bu güne alarm ekle</div>
                {isPastDay ? (
                  <div className="cal-details-empty">Geçmiş bir güne alarm kurulamaz.</div>
                ) : (
                  <>
                    <div className="cal-add-row">
                      <input
                        type="time"
                        className="datetime-input"
                        value={alarmTime}
                        onChange={(e) => setAlarmTime(e.target.value)}
                        aria-label="Alarm saati"
                      />
                      <button className="btn-secondary" disabled={!alarmTime} onClick={submitAlarm}>
                        Alarm Ekle
                      </button>
                    </div>
                    {unassigned.length > 0 && (
                      <select
                        className="datetime-input cal-add-select"
                        value={effectiveTarget}
                        onChange={(e) => setAlarmTarget(e.target.value)}
                        aria-label="Hangi hatırlatmaya eklensin"
                      >
                        <option value="new">Yeni hatırlatma oluştur</option>
                        {unassigned.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.text.trim().replace(/\s+/g, " ").slice(0, 32)}
                          </option>
                        ))}
                      </select>
                    )}
                    {effectiveTarget === "new" && (
                      <input
                        type="text"
                        className="datetime-input"
                        placeholder="Alarm metni (örn. Rapor teslimi)"
                        value={alarmText}
                        onChange={(e) => setAlarmText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") submitAlarm();
                        }}
                      />
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className={`calendar-collapsed-placeholder ${!isOpen ? "open" : "closed"}`}>
          <div className="collapsed-header-title">Yaklaşan (7 gün)</div>
          {upcoming.length > 0 ? (
            <div className="collapsed-reminder-list">
              {upcoming.map((note) => {
                const d = parseLocal(note.eventDate);
                return (
                  <div key={note.id} className="collapsed-reminder-item">
                    <span className="collapsed-bullet">•</span>
                    <span className="collapsed-text">
                      {d && <strong>{d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} {formatTime(d)} · </strong>}
                      {note.eventTitle || note.text.trim() || "İsimsiz Hatırlatma"}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <span className="collapsed-empty-text">Yaklaşan hatırlatıcı bulunmamaktadır.</span>
          )}
        </div>
      </div>
    </div>
  );
}
