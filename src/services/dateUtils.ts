import { Note } from "../types/note";

const pad = (n: number) => String(n).padStart(2, "0");

/** Date -> yerel saatle "YYYY-MM-DDTHH:mm:ss" (UTC'ye ÇEVİRMEZ) */
export function toLocalIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** <input type="datetime-local"> değeri: "YYYY-MM-DDTHH:mm" */
export function toInputValue(d: Date): string {
  return toLocalIso(d).slice(0, 16);
}

/** "YYYY-MM-DD" (yerel) */
export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * "YYYY-MM-DD", "YYYY-MM-DDTHH:mm" veya "YYYY-MM-DDTHH:mm:ss" metnini YEREL saat olarak çözer.
 * (new Date("2026-12-14") UTC sayıldığı için elle çözüyoruz.)
 */
export function parseLocal(value: string | undefined | null): Date | null {
  if (!value || typeof value !== "string") return null;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h ?? 0), Number(mi ?? 0), Number(s ?? 0));
  if (isNaN(date.getTime())) return null;
  // 31 Şubat gibi taşan tarihleri reddet
  if (date.getFullYear() !== Number(y) || date.getMonth() !== Number(mo) - 1 || date.getDate() !== Number(d)) return null;
  return date;
}

/** Alarmın gerçekte çalacağı an (erteleme varsa o) */
export function getDueDate(note: Note): Date | null {
  return parseLocal(note.snoozedUntil) ?? parseLocal(note.eventDate);
}

/** Takvimde hangi güne düştüğü: önce eventDate, yoksa metindeki YYYY-MM-DD */
export function getNoteDateKey(note: Note): string | null {
  const d = parseLocal(note.eventDate);
  if (d) return toDateKey(d);
  const fromText = note.text?.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  return fromText && parseLocal(fromText) ? fromText : null;
}

const dtf = new Intl.DateTimeFormat("tr-TR", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDateTime(d: Date): string {
  return dtf.format(d);
}

/** "13 Aralık 2026 Pazar" */
export function formatLongDate(d: Date): string {
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" });
}

export function formatTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "3 dk sonra", "2 sa 10 dk sonra", "5 dk önce" */
export function formatRelative(target: Date, now: Date = new Date()): string {
  const diffMs = target.getTime() - now.getTime();
  const abs = Math.abs(diffMs);
  const totalMin = Math.round(abs / 60000);
  let text: string;
  if (abs < 45_000) text = "şimdi";
  else if (totalMin < 60) text = `${totalMin} dk`;
  else if (totalMin < 60 * 24) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    text = m ? `${h} sa ${m} dk` : `${h} sa`;
  } else {
    const days = Math.floor(totalMin / (60 * 24));
    const hours = Math.floor((totalMin % (60 * 24)) / 60);
    text = hours ? `${days} gün ${hours} sa` : `${days} gün`;
  }
  if (text === "şimdi") return "şimdi";
  return diffMs >= 0 ? `${text} sonra` : `${text} önce`;
}

/** Yapay zekaya "şu an" bilgisini vermek için (yerel saat + gün adı + saat dilimi) */
export function describeNow(now: Date = new Date()): string {
  const weekday = now.toLocaleDateString("tr-TR", { weekday: "long" });
  const offsetMin = -now.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const tz = `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return `${toDateKey(now)} ${pad(now.getHours())}:${pad(now.getMinutes())} ${weekday} (${tz})`;
}
