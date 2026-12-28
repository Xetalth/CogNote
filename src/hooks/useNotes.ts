import { useState, useEffect, useRef, useCallback } from "react";
import { Note, NoteType, Reply, MAX_REPLIES_PER_NOTE, MAX_TAGS_PER_NOTE, descendantIds, AgentRun, AgentProposal } from "../types/note";
import { loadNotesFromDisk, saveNotesToDisk, toPersisted, waitForPendingSaves } from "../services/storage";
import { getQuickSummary, summarizeNote, generateTitle, getDetailedExplanation, extractAlarm, describeAiError, getApiKey } from "../services/aiService";
import { formatDateTime, parseLocal, toLocalIso } from "../services/dateUtils";
import { planNoteActions, describeProposal, classifyNote, KindReason } from "../services/agentService";
import type { Notify } from "./useToasts";

const SAVE_DELAY_MS = 400;
const MAX_UNDO = 15;

/** Geri alınabilir işlem: tek tek silinen kartlar (yerleriyle) ya da toplu işlemden önceki tam liste */
type UndoEntry =
  | { kind: "items"; items: { note: Note; index: number }[] }
  | { kind: "snapshot"; notes: Note[] }
  | { kind: "replies"; noteId: string; replies: Reply[] };

export function useNotes(notify: Notify) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  const notesRef = useRef<Note[]>([]);
  const canSaveRef = useRef(false);
  const lastSavedRef = useRef<string>("");
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  notesRef.current = notes;
  const undoStackRef = useRef<UndoEntry[]>([]);

  // ---- Açılışta oku
  useEffect(() => {
    let cancelled = false;
    loadNotesFromDisk().then((result) => {
      if (cancelled) return;
      canSaveRef.current = result.canSave;
      lastSavedRef.current = result.needsMigrationSave ? "" : JSON.stringify(toPersisted(result.notes), null, 2);
      setNotes(result.notes);
      setIsLoaded(true);
      if (result.message) notifyRef.current("error", result.message, 9000);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- Kaydet (her tuş vuruşunda değil, yazma durunca)
  const saveNow = useCallback(async () => {
    if (!canSaveRef.current) return;
    const snapshot = JSON.stringify(toPersisted(notesRef.current), null, 2);
    if (snapshot === lastSavedRef.current) return;
    try {
      await saveNotesToDisk(notesRef.current);
      lastSavedRef.current = snapshot;
    } catch {
      notifyRef.current("error", "Notlar diske kaydedilemedi. Disk dolu ya da dosya kilitli olabilir.", 8000);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void saveNow();
    }, SAVE_DELAY_MS);
  }, [notes, isLoaded, saveNow]);

  /** Bekleyen kaydı hemen yazar ve bitmesini bekler (çıkıştan önce). */
  const flushSaves = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    await saveNow();
    await waitForPendingSaves();
  }, [saveNow]);

  useEffect(() => {
    const onHide = () => {
      void flushSaves();
    };
    window.addEventListener("beforeunload", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("beforeunload", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, [flushSaves]);

  // ---- Temel işlemler
  const patchNote = useCallback((id: string, patch: Partial<Note>) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  }, []);

  const addNote = (type: NoteType, overrides: Partial<Note> = {}) => {
    const newNote: Note = {
      id: crypto.randomUUID(),
      type,
      text: "",
      createdAt: new Date().toISOString(),
      ...overrides,
    };
    setNotes((prev) => {
      // Boş kalan eski kartları temizle (alarmı olanlar hariç)
      const cleaned = prev.filter((n) => n.text.trim().length > 0 || n.eventDate);
      return [newNote, ...cleaned];
    });
    return newNote.id;
  };

  const updateNoteText = (id: string, newText: string) => patchNote(id, { text: newText });

  const pushUndo = (entry: UndoEntry) => {
    undoStackRef.current = [...undoStackRef.current.slice(-(MAX_UNDO - 1)), entry];
  };

  /** Son silme / toplu işlemi geri alır. Geri alınacak bir şey yoksa false döner. */
  const undo = (): boolean => {
    const entry = undoStackRef.current.pop();
    if (!entry) return false;
    if (entry.kind === "snapshot") {
      setNotes(entry.notes);
    } else if (entry.kind === "replies") {
      // Silinen alt notları (ve altlarını) geri getirir; notun geri kalanına dokunmaz
      setNotes((prev) => prev.map((n) => (n.id === entry.noteId ? { ...n, replies: entry.replies } : n)));
    } else {
      setNotes((prev) => {
        const present = new Set(prev.map((n) => n.id));
        const next = [...prev];
        // Küçük indeksten başlayıp yerine koy: sıra bozulmasın
        for (const { note, index } of [...entry.items].sort((a, b) => a.index - b.index)) {
          if (present.has(note.id)) continue;
          next.splice(Math.min(index, next.length), 0, note);
        }
        return next;
      });
    }
    notifyRef.current("success", "Geri alındı.", 2000);
    return true;
  };

  const undoAction = { label: "Geri al", onClick: () => void undo() };

  const deleteNote = (id: string) => {
    const index = notesRef.current.findIndex((n) => n.id === id);
    if (index < 0) return;
    const note = notesRef.current[index];
    setNotes((prev) => prev.filter((n) => n.id !== id));
    // Boş kartların temizlenmesi gürültü olmasın: yalnızca içeriği olan silmeler geri alınabilir
    if (note.text.trim() || note.eventDate || note.aiResponse) {
      pushUndo({ kind: "items", items: [{ note, index }] });
      notifyRef.current("info", "Not silindi.", 7000, undoAction);
    }
  };

  /**
   * Tüm listeyi değiştirir. `undoLabel` verilirse işlem geri alınabilir olur ve toast'ta gösterilir.
   */
  const setAllNotes = (newNotes: Note[], undoLabel?: string) => {
    if (undoLabel && notesRef.current.length > 0) {
      pushUndo({ kind: "snapshot", notes: notesRef.current });
      notifyRef.current("info", undoLabel, 8000, undoAction);
    }
    setNotes(newNotes);
  };

  const mergeNotes = (incoming: Note[]) => {
    setNotes((prev) => {
      const ids = new Set(prev.map((n) => n.id));
      return [...prev, ...incoming.filter((n) => !ids.has(n.id))];
    });
  };

  // ---- Soru notu: özet
  const askAI = async (id: string, text: string) => {
    if (!text.trim()) return;
    patchNote(id, { isAiLoading: true, aiError: undefined });
    try {
      const answer = await getQuickSummary(text);
      // Yeni özet geldiyse eski detaylı açıklama artık eskimiş olabilir
      patchNote(id, { aiResponse: answer, aiDetail: undefined, isAiLoading: false });
    } catch (e) {
      const message = describeAiError(e);
      patchNote(id, { isAiLoading: false, aiError: message });
      notifyRef.current("error", message);
    }
  };

  // ---- Alt notlar (thread)
  const setReplies = (id: string, change: (list: Reply[]) => Reply[]) => {
    const note = notesRef.current.find((n) => n.id === id);
    if (!note) return;
    const next = change(note.replies ?? []);
    patchNote(id, { replies: next.length ? next : undefined });
  };
  /** parentId verilirse alt notun alt notu olur; verilmezse doğrudan ana nota bağlanır. Yeni alt notun id'sini döndürür. */
  const addReply = (id: string, text: string, parentId?: string): string | undefined => {
    const clean = text.trim();
    if (!clean) return undefined;
    const replyId = crypto.randomUUID();
    setReplies(id, (list) =>
      list.length >= MAX_REPLIES_PER_NOTE
        ? list
        : [
            ...list,
            {
              id: replyId,
              text: clean,
              createdAt: new Date().toISOString(),
              ...(parentId && list.some((r) => r.id === parentId) ? { parentId } : {}),
            },
          ],
    );
    return replyId;
  };
  const editReply = (id: string, replyId: string, text: string) =>
    setReplies(id, (list) => list.map((r) => (r.id === replyId ? { ...r, text } : r)));
  /** Alt notu ve altındaki tüm alt notları siler */
  const deleteReply = (id: string, replyId: string) => {
    const note = notesRef.current.find((n) => n.id === id);
    if (!note) return;
    const gone = new Set([replyId, ...descendantIds(note, replyId)]);
    pushUndo({ kind: "replies", noteId: id, replies: note.replies ?? [] });
    notifyRef.current("info", gone.size > 1 ? `Alt not ve altındaki ${gone.size - 1} not silindi.` : "Alt not silindi.", 7000, undoAction);
    setReplies(id, (list) => list.filter((r) => !gone.has(r.id)));
  };

  // ---- Normal not: uzun metnin yapay zeka özeti (otomatik; istekler sırayla gider, limit aşılmasın)
  const summaryQueueRef = useRef<Promise<void>>(Promise.resolve());
  const summaryErrorShownRef = useRef(false);
  const summarize = (id: string, text: string): Promise<boolean> => {
    if (!text.trim()) return Promise.resolve(false);
    patchNote(id, { isAiLoading: true });
    const job = summaryQueueRef.current.then(async () => {
      try {
        const summary = await summarizeNote(text);
        patchNote(id, { aiSummary: summary, aiSummaryFor: text, isAiLoading: false });
        return true;
      } catch (e) {
        patchNote(id, { isAiLoading: false });
        // Otomatik çalıştığı için hata bildirimi oturum başına bir kez gösterilir
        if (!summaryErrorShownRef.current) {
          summaryErrorShownRef.current = true;
          notifyRef.current("error", `Not özeti oluşturulamadı: ${describeAiError(e)}`);
        }
        return false;
      }
    });
    summaryQueueRef.current = job.then(() => undefined);
    return job;
  };

  // ---- Grafik başlıkları: ana not (replyId yok) ya da alt not için otomatik kısa başlık; istekler sırayla gider
  const titleQueueRef = useRef<Promise<void>>(Promise.resolve());
  const generateNodeTitle = (id: string, replyId: string | null, text: string) => {
    titleQueueRef.current = titleQueueRef.current.then(async () => {
      try {
        const title = await generateTitle(text);
        if (replyId) {
          setReplies(id, (list) => list.map((r) => (r.id === replyId && r.text === text ? { ...r, title, titleFor: text } : r)));
        } else {
          const cur = notesRef.current.find((n) => n.id === id);
          if (cur && cur.text === text) patchNote(id, { title, titleFor: text });
        }
      } catch {
        /* başlık zorunlu değil; ilk satır etiket olarak kalır */
      }
    });
  };


  // ---- Not ajanı: oku → planla → doğrula → karar ver → (güvenliyse) uygula; diğerleri onay/soru olarak bekler
  const agentQueueRef = useRef<Promise<void>>(Promise.resolve());
  const agentErrorShownRef = useRef(false);

  const updateRun = (id: string, change: (run: AgentRun) => AgentRun) =>
    setNotes((prev) => prev.map((n) => (n.id === id && n.agent ? { ...n, agent: change(n.agent) } : n)));

  /** Bir eylemi gerçekten uygular. Başarılıysa eylemin yeni durumunu döndürür. */
  const executeProposal = (noteId: string, p: AgentProposal): Partial<AgentProposal> | null => {
    if (p.tool === "etiket_ekle") {
      const cur = notesRef.current.find((n) => n.id === noteId);
      if (!cur) return null;
      const have = cur.tags ?? [];
      const added = (p.tags ?? []).filter((t) => !have.includes(t)).slice(0, Math.max(0, MAX_TAGS_PER_NOTE - have.length));
      setNotes((prev) =>
        prev.map((n) => {
          if (n.id !== noteId) return n;
          const merged = [...new Set([...(n.tags ?? []), ...added])].slice(0, MAX_TAGS_PER_NOTE);
          return merged.length ? { ...n, tags: merged } : n;
        }),
      );
      return { status: "done", addedTags: added };
    }
    if (p.tool === "hatirlatici_olustur") {
      const when = parseLocal(p.when);
      if (!when || when.getTime() < Date.now() - 60_000) return { status: "skipped" };
      const title = p.title || "Hatırlatma";
      const reminderId = addNote("reminder", { text: title, eventDate: p.when, eventTitle: title, alarmState: "pending" });
      return { status: "done", resultId: reminderId };
    }
    return null;
  };

  const runAgent = (id: string, clarification?: { question: string; answer: string }) => {
    const start = notesRef.current.find((n) => n.id === id);
    if (!start || !start.text.trim()) return;
    const text = start.text;
    patchNote(id, { isAgentLoading: true, agentError: undefined });
    agentQueueRef.current = agentQueueRef.current.then(async () => {
      const finish = (patch: Partial<Note> = {}) => patchNote(id, { isAgentLoading: false, ...patch });
      try {
        const before = notesRef.current.find((n) => n.id === id);
        if (!before || before.text !== text) return finish();
        const knownTags = [...new Set(notesRef.current.flatMap((n) => n.tags ?? []))];
        const existingReminders = notesRef.current
          .filter((n) => n.type === "reminder" && n.eventDate && n.alarmState !== "done")
          .map((n) => ({ when: n.eventDate as string }));
        const run = await planNoteActions({
          text,
          currentTags: before.tags ?? [],
          knownTags,
          existingReminders,
          clarification,
          previous: before.agent,
        });
        const cur = notesRef.current.find((n) => n.id === id);
        if (!cur || cur.text !== text) return finish(); // bu arada not silindi/değişti: sonuç atılır

        const steps = [...run.steps];
        const done: string[] = [];
        const proposals = run.proposals.map((p) => {
          if (p.decision !== "auto" || p.status !== "pending") return p;
          const result = executeProposal(id, p);
          if (!result) return p;
          if (result.status === "done") {
            steps.push({ kind: "act", text: `Yaptım: ${describeProposal(p)}.` });
            done.push(describeProposal(p));
          }
          return { ...p, ...result };
        });
        finish({ agent: { ...run, steps, proposals } });
        if (done.length) notifyRef.current("info", `🤖 Ajan: ${done.join(" · ")}`, 6000);
      } catch (e) {
        const message = describeAiError(e);
        finish({ agentError: message });
        if (!agentErrorShownRef.current) {
          agentErrorShownRef.current = true;
          notifyRef.current("error", `Not ajanı çalışamadı: ${message}`);
        }
      }
    });
  };

  /** Onay bekleyen eylemi onayla / reddet */
  const resolveProposal = (id: string, proposalId: string, approve: boolean) => {
    const p = notesRef.current.find((n) => n.id === id)?.agent?.proposals.find((x) => x.id === proposalId);
    if (!p || p.status !== "pending") return;
    if (!approve) {
      updateRun(id, (run) => ({
        ...run,
        steps: [...run.steps, { kind: "user", text: `Reddettin: ${describeProposal(p)}.` }],
        proposals: run.proposals.map((x) => (x.id === proposalId ? { ...x, status: "rejected" } : x)),
      }));
      return;
    }
    const result = executeProposal(id, p);
    updateRun(id, (run) => ({
      ...run,
      steps: [...run.steps, { kind: "user", text: `Onayladın: ${describeProposal(p)}.` }],
      proposals: run.proposals.map((x) => (x.id === proposalId ? { ...x, ...(result ?? { status: "skipped" as const }) } : x)),
    }));
  };

  /** Yapılmış bir eylemi geri alır (eklenen etiketleri kaldırır, oluşturulan hatırlatıcıyı siler) */
  const undoProposal = (id: string, proposalId: string) => {
    const p = notesRef.current.find((n) => n.id === id)?.agent?.proposals.find((x) => x.id === proposalId);
    if (!p || p.status !== "done") return;
    if (p.tool === "etiket_ekle" && p.addedTags?.length) {
      const remove = new Set(p.addedTags);
      setNotes((prev) =>
        prev.map((n) => {
          if (n.id !== id) return n;
          const next = (n.tags ?? []).filter((t) => !remove.has(t));
          return { ...n, tags: next.length ? next : undefined };
        }),
      );
    }
    if (p.tool === "hatirlatici_olustur" && p.resultId) {
      setNotes((prev) => prev.filter((n) => n.id !== p.resultId));
    }
    updateRun(id, (run) => ({
      ...run,
      steps: [...run.steps, { kind: "user", text: `Geri aldın: ${describeProposal(p)}.` }],
      proposals: run.proposals.map((x) => (x.id === proposalId ? { ...x, status: "undone" } : x)),
    }));
  };

  /** Ajanın sorusuna verilen cevapla yeniden planla */
  const answerAgent = (id: string, proposalId: string, answer: string) => {
    const p = notesRef.current.find((n) => n.id === id)?.agent?.proposals.find((x) => x.id === proposalId);
    const clean = answer.trim();
    if (!p || p.status !== "asked" || !clean) return;
    runAgent(id, { question: p.question ?? "", answer: clean });
  };

  // ---- Soru notu: uygulama içi detaylı açıklama ("Daha fazlası" yerine)
  const explainMore = async (id: string, text: string, summary?: string) => {
    if (!text.trim()) return;
    patchNote(id, { isDetailLoading: true, aiError: undefined });
    try {
      const detail = await getDetailedExplanation(text, summary);
      patchNote(id, { aiDetail: detail, isDetailLoading: false });
    } catch (e) {
      const message = describeAiError(e);
      patchNote(id, { isDetailLoading: false, aiError: message });
      notifyRef.current("error", message);
    }
  };

  // ---- Hatırlatma: alarm
  const applyAlarm = (id: string, when: Date, title: string) => {
    patchNote(id, {
      eventDate: toLocalIso(when),
      eventTitle: title,
      alarmState: "pending",
      snoozedUntil: undefined,
      aiError: undefined,
    });
  };

  const setAlarmWithAI = async (id: string, text: string) => {
    if (!text.trim()) {
      notifyRef.current("info", "Önce hatırlatma metnini yazın.");
      return;
    }
    patchNote(id, { isAiLoading: true, aiError: undefined });
    try {
      const result = await extractAlarm(text);
      if (result.ok) {
        applyAlarm(id, result.when, result.title);
        patchNote(id, { isAiLoading: false });
        const hint = result.assumedTime ? " (saat belirtilmediği için varsayılan saat seçildi)" : "";
        notifyRef.current("success", `Alarm kuruldu: ${formatDateTime(result.when)}${hint}`, 5000);
      } else {
        patchNote(id, { isAiLoading: false, aiError: result.reason });
        notifyRef.current("info", result.reason, 5500);
      }
    } catch (e) {
      const message = describeAiError(e);
      patchNote(id, { isAiLoading: false, aiError: message });
      notifyRef.current("error", message);
    }
  };


  // ---- Ana ekran yazı kutusu: türü yapay zeka seçer, not o klasöre eklenir
  /** Türe göre ilk işlemler: soruya otomatik özet, hatırlatmaya alarm çıkarma, normal nota ajan */
  const applyKindEffects = (id: string, type: NoteType, text: string, agent: boolean) => {
    // Soru ve hatırlatmada Groq kullanılamıyorsa askAI / setAlarmWithAI kendi hata mesajını gösterir
    if (type === "question") void askAI(id, text);
    else if (type === "reminder") void setAlarmWithAI(id, text);
    else if (agent && getApiKey()) runAgent(id);
  };

  /**
   * Ana ekran yazı kutusundan gelen notu ekler. `kind` verilmişse (kullanıcı seçtiyse) sınıflandırma atlanır.
   * Yapay zeka emin olamazsa ya da kullanılamazsa not EKLENMEZ; `pending` döner ve kullanıcıya sorulur.
   */
  const captureNote = async (
    raw: string,
    opts: { agent: boolean; kind?: NoteType },
  ): Promise<
    | { id: string; type: NoteType; source: "ai" | "user"; confidence?: number }
    | { pending: { text: string; hint?: NoteType; reason: KindReason } }
    | null
  > => {
    const text = raw.trim();
    if (!text) return null;
    let type = opts.kind;
    let source: "ai" | "user" = "user";
    let confidence: number | undefined;
    if (!type) {
      const guess = await classifyNote(text);
      if (guess.type === null) return { pending: { text, hint: guess.hint, reason: guess.reason } };
      type = guess.type;
      source = "ai";
      confidence = guess.confidence;
    }
    const note: Note = { id: crypto.randomUUID(), type, text, createdAt: new Date().toISOString() };
    const keep = (n: Note) => n.text.trim().length > 0 || !!n.eventDate;
    // ref'i hemen güncelle: ajan ve alarm çıkarma bu notu render beklemeden bulabilsin
    notesRef.current = [note, ...notesRef.current.filter(keep)];
    setNotes((prev) => [note, ...prev.filter(keep)]);
    applyKindEffects(note.id, type, text, opts.agent);
    return { id: note.id, type, source, confidence };
  };

  /** Notu başka bir klasöre taşır (yapay zeka yanlış seçtiyse) */
  const moveNote = (id: string, type: NoteType, opts: { agent: boolean }) => {
    const n = notesRef.current.find((x) => x.id === id);
    if (!n || n.type === type) return;
    const patch: Partial<Note> = { type, agent: undefined, aiError: undefined };
    if (n.type === "reminder") {
      patch.eventDate = undefined;
      patch.eventTitle = undefined;
      patch.alarmState = undefined;
      patch.snoozedUntil = undefined;
    }
    patchNote(id, patch);
    applyKindEffects(id, type, n.text, opts.agent);
  };

  /** Yapay zeka olmadan: kullanıcının seçtiği "YYYY-MM-DDTHH:mm" ile alarm kur */
  const setAlarmManually = (id: string, inputValue: string, text: string) => {
    const when = parseLocal(inputValue);
    if (!when) {
      notifyRef.current("info", "Geçerli bir tarih ve saat seçin.");
      return false;
    }
    if (when.getTime() < Date.now() - 30_000) {
      notifyRef.current("info", "Seçilen zaman geçmişte kalıyor.");
      return false;
    }
    const title = text.trim().split("\n")[0].slice(0, 60) || "Hatırlatma";
    applyAlarm(id, when, title);
    notifyRef.current("success", `Alarm kuruldu: ${formatDateTime(when)}`, 4000);
    return true;
  };

  const clearAlarm = (id: string) => {
    patchNote(id, {
      eventDate: undefined,
      eventTitle: undefined,
      alarmState: undefined,
      snoozedUntil: undefined,
      aiError: undefined,
    });
  };

  return {
    notes,
    isLoaded,
    addNote,
    patchNote,
    updateNoteText,
    deleteNote,
    undo,
    setAllNotes,
    mergeNotes,
    askAI,
    summarize,
    generateNodeTitle,
    runAgent,
    resolveProposal,
    undoProposal,
    answerAgent,
    addReply,
    editReply,
    deleteReply,
    explainMore,
    setAlarmWithAI,
    captureNote,
    moveNote,
    setAlarmManually,
    clearAlarm,
    flushSaves,
  };
}
