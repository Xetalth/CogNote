import { save, open } from "@tauri-apps/plugin-dialog";
import { writeTextFile, readTextFile } from "@tauri-apps/plugin-fs";
import { Note } from "../types/note";
import { toPersisted, sanitizeNotes } from "./storage";
import { notesToMarkdown, remindersToIcs } from "./exportService";

async function saveTextWithDialog(title: string, defaultPath: string, filterName: string, ext: string, content: string): Promise<boolean> {
  try {
    const filePath = await save({
      title,
      defaultPath,
      filters: [{ name: filterName, extensions: [ext] }],
    });
    if (!filePath) return false;
    await writeTextFile(filePath, content);
    return true;
  } catch (error) {
    console.error("Dosya kaydedilemedi:", error);
    throw error;
  }
}

function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}

/** @returns true: kaydedildi, false: kullanıcı vazgeçti. Hata olursa fırlatır. */
export function exportNotes(notes: Note[]): Promise<boolean> {
  const data = JSON.stringify(toPersisted(notes), null, 2);
  return saveTextWithDialog("Notları Yedekle", `cognote-yedek-${stamp()}.json`, "JSON Dosyası", "json", data);
}

export function exportMarkdown(notes: Note[]): Promise<boolean> {
  return saveTextWithDialog("Markdown Olarak Kaydet", `cognote-notlar-${stamp()}.md`, "Markdown", "md", notesToMarkdown(notes));
}

/** @returns null: kullanıcı vazgeçti; "empty": alarmlı hatırlatma yok */
export async function exportIcs(notes: Note[]): Promise<boolean | "empty"> {
  const ics = remindersToIcs(notes);
  if (!ics) return "empty";
  return saveTextWithDialog("Takvim Dosyası Olarak Kaydet", `cognote-hatirlatmalar-${stamp()}.ics`, "Takvim (iCalendar)", "ics", ics);
}

export type ImportResult = { notes: Note[] } | { error: string } | null;

/** @returns null: kullanıcı vazgeçti */
export async function importNotes(): Promise<ImportResult> {
  try {
    const selectedPath = await open({
      title: "Yedek Dosyası Seç",
      multiple: false,
      filters: [{ name: "JSON Dosyası", extensions: ["json"] }],
    });
    if (!selectedPath || typeof selectedPath !== "string") return null;

    const content = await readTextFile(selectedPath);
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      return { error: "Seçilen dosya geçerli bir JSON dosyası değil." };
    }
    if (!Array.isArray(parsed)) {
      return { error: "Bu dosya bir CogNote yedeği gibi görünmüyor (not listesi bulunamadı)." };
    }
    const notes = sanitizeNotes(parsed);
    if (parsed.length > 0 && notes.length === 0) {
      return { error: "Dosyada okunabilir not bulunamadı." };
    }
    return { notes };
  } catch (error) {
    console.error("İçe aktarma hatası", error);
    return { error: "Dosya okunamadı." };
  }
}
