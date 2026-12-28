import { useEffect, useMemo, useRef, useState } from "react";
import { Note } from "../types/note";
import { getDueDate, toLocalIso } from "../services/dateUtils";
import { bringWindowToFront, startRingtone, stopRingtone, unlockAudio } from "../services/alarmService";

const CHECK_INTERVAL_MS = 1000;

function isDue(note: Note, nowMs: number): boolean {
  if (note.type !== "reminder" || note.alarmState !== "pending") return false;
  const due = getDueDate(note);
  return !!due && due.getTime() <= nowMs;
}

/**
 * Alarm zamanlayıcısı.
 *  - Saniyede bir, zamanı gelmiş "pending" alarmlara bakar (uygulama kapalıyken kaçırılanlar da dahil).
 *  - Çalan alarm varsa ses başlar, pencere öne gelir; hepsi kapanınca ses durur.
 *  - "Çalıyor" durumu kaydedilmez: uygulama alarm çalarken kapanırsa, açılışta yeniden çalar.
 */
export function useAlarms(notes: Note[], isLoaded: boolean, patchNote: (id: string, patch: Partial<Note>) => void) {
  const notesRef = useRef(notes);
  notesRef.current = notes;

  const [ringingIds, setRingingIds] = useState<string[]>([]);
  const announcedRef = useRef<Set<string>>(new Set());

  // Ses sistemini ilk kullanıcı etkileşiminde hazırla
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // Zamanlayıcı
  useEffect(() => {
    if (!isLoaded) return;
    const check = () => {
      const now = Date.now();
      const due = notesRef.current.filter((n) => isDue(n, now)).map((n) => n.id);
      setRingingIds((prev) => (prev.length === due.length && prev.every((id, i) => id === due[i]) ? prev : due));
    };
    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    const onVisible = () => check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isLoaded]);

  // Kapatılan/ertelenen alarmı hemen listeden düşür (bir sonraki saniyeyi bekleme)
  const ringing = useMemo(() => {
    const now = Date.now();
    return notes.filter((n) => ringingIds.includes(n.id) && isDue(n, now));
  }, [notes, ringingIds]);

  // Yeni bir alarm çalmaya başladığında: pencereyi öne getir. Hiç çalan kalmadığında sesi kes.
  useEffect(() => {
    const currentIds = new Set(ringing.map((n) => n.id));
    let hasNew = false;
    currentIds.forEach((id) => {
      if (!announcedRef.current.has(id)) {
        announcedRef.current.add(id);
        hasNew = true;
      }
    });
    announcedRef.current.forEach((id) => {
      if (!currentIds.has(id)) announcedRef.current.delete(id);
    });

    if (ringing.length > 0) {
      startRingtone();
      if (hasNew) void bringWindowToFront();
    } else {
      stopRingtone();
    }
  }, [ringing]);

  useEffect(() => () => stopRingtone(), []);

  const dismiss = (id: string) => patchNote(id, { alarmState: "done", snoozedUntil: undefined });

  const dismissAll = () => ringing.forEach((n) => dismiss(n.id));

  const snooze = (id: string, minutes: number) => {
    const until = new Date(Date.now() + minutes * 60_000);
    patchNote(id, { snoozedUntil: toLocalIso(until), alarmState: "pending" });
  };

  const snoozeAll = (minutes: number) => ringing.forEach((n) => snooze(n.id, minutes));

  const activeAlarmCount = notes.filter((n) => n.type === "reminder" && n.alarmState === "pending").length;

  return { ringing, dismiss, dismissAll, snooze, snoozeAll, activeAlarmCount };
}
