import { NoteType } from "../types/note";

export const KIND_ORDER: NoteType[] = ["text", "question", "reminder"];

/** Üç not klasörünün adı, simgesi ve kısayolu */
export const KIND_META: Record<NoteType, { title: string; folder: string; icon: string; shortcut: string; empty: string; add: string }> = {
  text: { title: "Normal Notlar", folder: "Normal Notlar", icon: "📝", shortcut: "Ctrl+1", empty: "Henüz normal not yok", add: "Yeni normal not" },
  question: { title: "Soru Notları", folder: "Soru Notları", icon: "❓", shortcut: "Ctrl+2", empty: "Henüz soru notu yok", add: "Yeni soru notu" },
  reminder: { title: "Hatırlatmalar", folder: "Hatırlatmalar", icon: "⏰", shortcut: "Ctrl+3", empty: "Henüz hatırlatma yok", add: "Yeni hatırlatma" },
};
