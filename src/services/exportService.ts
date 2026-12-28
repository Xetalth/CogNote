import { Note, replyTree } from "../types/note";
import { formatDateTime, parseLocal } from "./dateUtils";

// ------------------------------------------------------------------ Markdown

function quote(text: string): string {
  return text
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
}

/** Alt notlar ağaç sırasıyla, seviyesine göre girintili maddeler olarak yazılır */
const replyLines = (n: Note, indent = "  "): string[] =>
  replyTree(n).map((e) => `${indent}${"  ".repeat(e.depth - 1)}- ↳ ${e.reply.text.trim().replace(/\n/g, " ")}`);

const tagLine = (n: Note) => (n.tags?.length ? ` ${n.tags.map((t) => `#${t}`).join(" ")}` : "");

/** Tüm notları okunaklı bir Markdown belgesine çevirir */
export function notesToMarkdown(notes: Note[], now: Date = new Date()): string {
  const filled = notes.filter((n) => n.text.trim());
  const texts = filled.filter((n) => n.type === "text");
  const questions = filled.filter((n) => n.type === "question");
  const reminders = filled.filter((n) => n.type === "reminder");

  const lines: string[] = [`# CogNote Notları`, "", `_Dışa aktarma: ${formatDateTime(now)}_`, ""];

  if (texts.length) {
    lines.push("## Notlar", "");
    texts.forEach((n) => lines.push(`- ${n.pinned ? "📌 " : ""}${n.text.trim().replace(/\n/g, "\n  ")}${tagLine(n)}`, ...replyLines(n)));
    lines.push("");
  }

  if (questions.length) {
    lines.push("## Sorular", "");
    questions.forEach((n, i) => {
      lines.push(`### ${i + 1}. ${n.text.trim().split("\n")[0]}`, "");
      if (n.text.trim().includes("\n")) lines.push(n.text.trim(), "");
      if (n.tags?.length) lines.push(tagLine(n).trim(), "");
      if (n.replies?.length) lines.push("**Alt notlar**", "", ...replyLines(n, ""), "");
      if (n.aiResponse) lines.push("**Özet**", "", quote(n.aiResponse), "");
      if (n.aiDetail) lines.push("**Detaylı açıklama**", "", n.aiDetail, "");
    });
  }

  if (reminders.length) {
    lines.push("## Hatırlatmalar", "");
    reminders.forEach((n) => {
      const when = parseLocal(n.eventDate);
      const stamp = when ? ` — ⏰ ${formatDateTime(when)}${n.alarmState === "done" ? " (tamamlandı)" : ""}` : "";
      lines.push(`- ${n.text.trim().replace(/\n/g, " ")}${stamp}${tagLine(n)}`, ...replyLines(n));
    });
    lines.push("");
  }

  if (!texts.length && !questions.length && !reminders.length) lines.push("_Henüz not yok._", "");
  return lines.join("\n");
}

// ------------------------------------------------------------------ ICS (takvim dosyası)

function icsEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545: satırlar 75 oktetten uzun olamaz; devamı boşlukla başlayan yeni satırdır. */
function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    const limit = chunks.length === 0 ? 75 : 74; // devam satırları başındaki boşluk için 1 bayt ayırır
    if (currentBytes + bytes > limit) {
      chunks.push(current);
      current = ch;
      currentBytes = bytes;
    } else {
      current += ch;
      currentBytes += bytes;
    }
  }
  chunks.push(current);
  return chunks.join("\r\n ");
}

const p2 = (n: number) => String(n).padStart(2, "0");

function icsLocal(d: Date): string {
  return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}T${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
}

function icsUtc(d: Date): string {
  return `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z`;
}

/** Alarmlı hatırlatmaları tek bir .ics dosyasına çevirir (Windows Takvim, Outlook, Google Takvim açar). */
export function remindersToIcs(notes: Note[], now: Date = new Date()): string | null {
  const events = notes.filter((n) => n.type === "reminder" && n.text.trim() && parseLocal(n.eventDate));
  if (events.length === 0) return null;

  const out: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CogNote//TR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];

  for (const n of events) {
    const start = parseLocal(n.eventDate) as Date;
    const end = new Date(start.getTime() + 30 * 60_000);
    const title = (n.eventTitle || n.text.trim().split("\n")[0]).slice(0, 120);

    out.push(
      "BEGIN:VEVENT",
      `UID:${n.id}@cognote.local`,
      `DTSTAMP:${icsUtc(now)}`,
      `DTSTART:${icsLocal(start)}`, // saat dilimsiz = bulunduğunuz yerin saati
      `DTEND:${icsLocal(end)}`,
      `SUMMARY:${icsEscape(title)}`,
      `DESCRIPTION:${icsEscape(n.text.trim())}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsEscape(title)}`,
      "TRIGGER:PT0M",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  out.push("END:VCALENDAR");
  return out.map(foldLine).join("\r\n") + "\r\n";
}
