import { BaseDirectory, exists, mkdir, readDir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { Note } from "../types/note";
import { sanitizeNotes, toPersisted } from "./storage";
import { toDateKey } from "./dateUtils";

/**
 * Otomatik günlük yedek: AppData/backups/cognote-YYYY-MM-DD.json
 * Her gün için ilk açılıştaki durum saklanır; son KEEP_DAYS yedek tutulur.
 * (Gün içinde yanlışlıkla silinenler için "Geri al" vardır.)
 */
const DIR = "backups";
const KEEP_DAYS = 7;
const NAME_RE = /^cognote-(\d{4}-\d{2}-\d{2})\.json$/;

export interface BackupInfo {
  name: string;
  /** YYYY-MM-DD */
  date: string;
  noteCount: number;
}

async function ensureBackupDir(): Promise<void> {
  if (!(await exists(DIR, { baseDir: BaseDirectory.AppData }))) {
    await mkdir(DIR, { baseDir: BaseDirectory.AppData, recursive: true });
  }
}

async function backupNames(): Promise<string[]> {
  if (!(await exists(DIR, { baseDir: BaseDirectory.AppData }))) return [];
  const entries = await readDir(DIR, { baseDir: BaseDirectory.AppData });
  return entries
    .filter((e) => e.isFile && NAME_RE.test(e.name))
    .map((e) => e.name)
    .sort(); // tarih adın içinde olduğu için alfabetik = kronolojik
}

/** Bugünün yedeği yoksa oluşturur, eskileri siler. Hata verirse sessizce false döner (uygulamayı bozmasın). */
export async function runDailyBackup(notes: Note[]): Promise<boolean> {
  try {
    const filled = notes.filter((n) => n.text.trim() || n.eventDate);
    if (filled.length === 0) return false; // boş liste, iyi bir yedeği ezmesin diye yazılmaz
    const name = `cognote-${toDateKey(new Date())}.json`;
    await ensureBackupDir();
    let created = false;
    if (!(await exists(`${DIR}/${name}`, { baseDir: BaseDirectory.AppData }))) {
      await writeTextFile(`${DIR}/${name}`, JSON.stringify(toPersisted(notes), null, 2), {
        baseDir: BaseDirectory.AppData,
      });
      created = true;
    }
    const all = await backupNames();
    for (const old of all.slice(0, Math.max(0, all.length - KEEP_DAYS))) {
      await remove(`${DIR}/${old}`, { baseDir: BaseDirectory.AppData });
    }
    return created;
  } catch (e) {
    console.error("Günlük yedek alınamadı:", e);
    return false;
  }
}

/** Yedekleri yeniden eskiye listeler. */
export async function listBackups(): Promise<BackupInfo[]> {
  const out: BackupInfo[] = [];
  for (const name of await backupNames()) {
    try {
      const raw = JSON.parse(await readTextFile(`${DIR}/${name}`, { baseDir: BaseDirectory.AppData }));
      out.push({ name, date: NAME_RE.exec(name)![1], noteCount: Array.isArray(raw) ? raw.length : 0 });
    } catch {
      // okunamayan yedeği listeleme
    }
  }
  return out.reverse();
}

export async function readBackup(name: string): Promise<Note[]> {
  if (!NAME_RE.test(name)) throw new Error("Geçersiz yedek adı");
  const raw = JSON.parse(await readTextFile(`${DIR}/${name}`, { baseDir: BaseDirectory.AppData }));
  return sanitizeNotes(raw);
}
