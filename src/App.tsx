import { useState, useEffect, useRef, useMemo } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";
import { useNotes } from "./hooks/useNotes";
import { useAlarms } from "./hooks/useAlarms";
import { useToasts } from "./hooks/useToasts";
import { exportNotes, exportMarkdown, exportIcs, importNotes } from "./services/fileService";
import { copyAllNotes, sortNotesByDate, resetAiAnswers } from "./services/editService";
import { applyTheme } from "./services/themeService";
import { parseLocal, toLocalIso } from "./services/dateUtils";
import { playTestBeep, unlockAudio, bringWindowToFront } from "./services/alarmService";
import { runDailyBackup, readBackup } from "./services/backupService";
import { Note, NoteType, hasFreshAgent } from "./types/note";
import { SettingsModal } from "./components/SettingsModal";
import { ConfirmDeleteModal } from "./components/ConfirmDeleteModal";
import { ConfirmModal, ConfirmState } from "./components/ConfirmModal";
import { AboutModal } from "./components/AboutModal";
import { ThemeModal } from "./components/ThemeModal";
import { ViewerModal, ViewerState } from "./components/ViewerModal";
import { WelcomeModal, WELCOME_SKIPPED_KEY } from "./components/WelcomeModal";
import { getApiKey, initApiKey } from "./services/aiService";
import { useFlip } from "./hooks/useFlip";
import { Composer } from "./components/Composer";
import { kindReasonText, type KindReason } from "./services/agentService";
import { FolderTile } from "./components/FolderTile";
import { FolderView } from "./components/FolderView";
import { KIND_META, KIND_ORDER } from "./components/kinds";
import logoUrl from "./assets/logo.png";
import { ThreadModal } from "./components/ThreadModal";
import { AddReplyModal } from "./components/AddReplyModal";
import { NoteReadModal } from "./components/NoteReadModal";
import { BackupsModal } from "./components/BackupsModal";
import { DecisionLogModal } from "./components/DecisionLogModal";
import { DecisionEntry, buildDecisionLog, loadJournal, mergeJournal, resolveStale, saveJournal } from "./services/decisionLog";
import { AlarmModal } from "./components/AlarmModal";
import { QuickShortcutModal, prettyAccel } from "./components/QuickShortcutModal";
import { CalendarPanel } from "./components/CalendarPanel";
import { MenuBar, MenuDef } from "./components/MenuBar";
import { Toasts } from "./components/Toasts";
import { TextCard, QuestionCard, ReminderCard, DndApi } from "./components/NoteCards";

const trLower = (s: string) => s.toLocaleLowerCase("tr-TR");

function matchesQuery(note: Note, q: string): boolean {
  if (!q) return true;
  // "#etiket" yazılırsa yalnızca etiketlerde ara (etiket adının başı yeterli)
  if (q.startsWith("#")) {
    const wanted = q.slice(1);
    return (note.tags ?? []).some((t) => t.startsWith(wanted));
  }
  const hay = [note.text, note.aiResponse, note.aiDetail, note.eventTitle, ...(note.tags ?? []), ...(note.replies ?? []).map((r) => r.text)].filter(Boolean).join("\n");
  return trLower(hay).includes(q);
}

/** Sabitlenmişler sütunun başında; kendi içlerinde mevcut sıra korunur */
const pinnedFirst = (list: Note[]) => [...list.filter((n) => n.pinned), ...list.filter((n) => !n.pinned)];

const SHORTCUT_KEY = "cognote_quick_shortcut";
const TRAY_KEY = "cognote_tray";
const AGENT_KEY = "cognote_agent";
const QUICK_ACCEL_KEY = "cognote_quick_accel";
// Ctrl+Alt+N gibi yaygın birleşimler diğer uygulamalarla çakışıyordu; üç tuşlu, nadir bir varsayılan
const DEFAULT_QUICK_ACCEL = "Control+Shift+Alt+N";

export default function App() {
  const { toasts, notify, dismiss: dismissToast } = useToasts();
  const {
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
  } = useNotes(notify);

  const { ringing, dismiss, dismissAll, snooze, snoozeAll, activeAlarmCount } = useAlarms(notes, isLoaded, patchNote);

  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(new Date());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isClearAllOpen, setIsClearAllOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isThemeOpen, setIsThemeOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [threadFocus, setThreadFocus] = useState<string | undefined>(undefined);
  const [addTarget, setAddTarget] = useState<{ noteId: string; parentId?: string } | null>(null);
  const [readId, setReadId] = useState<string | null>(null);
  // İlk açılış: anahtar yoksa ve kullanıcı daha önce "şimdilik geç" demediyse karşılama penceresi
  // (API anahtarı güvenli depodan asenkron okunduğu için karar, okuma bitince verilir)
  const [isWelcomeOpen, setIsWelcomeOpen] = useState(false);
  const [isBackupsOpen, setIsBackupsOpen] = useState(false);
  const [isDecisionLogOpen, setIsDecisionLogOpen] = useState(false);
  const [journal, setJournal] = useState<DecisionEntry[]>(loadJournal);
  const kindKeyRef = useRef<string | null>(null);
  /** Yapay zekanın otomatik seçtiği son tür kararının günlük anahtarı ("Yanlış mı?" düzeltmesi için) */
  const autoKindRef = useRef<{ key: string; type: NoteType } | null>(null);
  const [quickShortcutOn, setQuickShortcutOn] = useState(() => localStorage.getItem(SHORTCUT_KEY) !== "0");
  const [quickAccel, setQuickAccel] = useState(() => localStorage.getItem(QUICK_ACCEL_KEY) || DEFAULT_QUICK_ACCEL);
  const [isQuickShortcutOpen, setIsQuickShortcutOpen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // Ana ekran: açık klasör, yazı kutusunun durumu ve son eklenen notun gittiği klasör
  const [folder, setFolder] = useState<NoteType | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [lastCapture, setLastCapture] = useState<{ id: string; type: NoteType; source: "ai" | "user" } | null>(null);
  const [pendingKind, setPendingKind] = useState<{ text: string; hint?: NoteType; reason: KindReason } | null>(null);
  const [pulse, setPulse] = useState<NoteType | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const captureTimerRef = useRef<number>(0);

  useEffect(() => {
    void initApiKey().then(() => {
      if (!getApiKey() && localStorage.getItem(WELCOME_SKIPPED_KEY) !== "1") setIsWelcomeOpen(true);
    });
  }, []);
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchExpanded = searchOpen || query !== "";

  // Göreli süre etiketleri ("5 dk sonra") ve takvimdeki "bugün" taze kalsın
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  // ---- Günlük otomatik yedek (açılışta, sonra uygulama açık kaldıkça yarım saatte bir kontrol)
  const notesRefForBackup = useRef(notes);
  notesRefForBackup.current = notes;
  useEffect(() => {
    if (!isLoaded) return;
    void runDailyBackup(notesRefForBackup.current);
    const timer = setInterval(() => void runDailyBackup(notesRefForBackup.current), 30 * 60_000);
    return () => clearInterval(timer);
  }, [isLoaded]);

  // Tema
  useEffect(() => {
    const savedTheme = localStorage.getItem("cognote_theme");
    if (savedTheme) {
      try {
        applyTheme(JSON.parse(savedTheme));
      } catch (e) {
        console.error("Tema yüklenemedi", e);
      }
    }
  }, []);

  // ---- Çıkış (menüden ya da pencerenin X düğmesinden)
  const activeAlarmRef = useRef(activeAlarmCount);
  activeAlarmRef.current = activeAlarmCount;
  const flushRef = useRef(flushSaves);
  flushRef.current = flushSaves;

  const quitNow = async () => {
    await flushRef.current();
    try {
      await getCurrentWindow().destroy();
    } catch (e) {
      console.error("Pencere kapatılamadı:", e);
    }
  };

  const requestExit = () => {
    const count = activeAlarmRef.current;
    if (count > 0) {
      setConfirm({
        title: "Kurulu alarmlar var",
        message: `${count} aktif alarm var. Uygulama kapanırsa alarmlar çalmaz (uygulamayı kapatmak yerine küçültebilirsiniz). Yine de çıkılsın mı?`,
        actions: [{ label: "Yine de çık", variant: "danger", onClick: () => void quitNow() }],
      });
    } else {
      void quitNow();
    }
  };
  const requestExitRef = useRef(requestExit);
  requestExitRef.current = requestExit;

  // ---- Pencereyi kapatınca uygulama sistem tepsisinde (saat yanındaki ^) çalışmaya devam eder
  const [trayOn, setTrayOn] = useState(() => localStorage.getItem(TRAY_KEY) !== "0");
  const trayOnRef = useRef(trayOn);
  trayOnRef.current = trayOn;

  const hideToTray = async (): Promise<boolean> => {
    try {
      const ready = await invoke<boolean>("tray_ready");
      if (!ready) return false;
      await flushRef.current();
      await getCurrentWindow().hide();
      return true;
    } catch {
      return false;
    }
  };
  const hideToTrayRef = useRef(hideToTray);
  hideToTrayRef.current = hideToTray;

  const [agentOn, setAgentOn] = useState(() => localStorage.getItem(AGENT_KEY) !== "0");
  const toggleAgent = () => {
    const next = !agentOn;
    localStorage.setItem(AGENT_KEY, next ? "1" : "0");
    setAgentOn(next);
    notify("info", next ? "Not ajanı açık: yazdığınız notları okuyup öneride bulunur." : "Not ajanı kapalı. Kartlardaki “Ajanla incele” ile elle çalıştırabilirsiniz.", 4500);
  };

  const toggleTray = () => {
    const next = !trayOn;
    localStorage.setItem(TRAY_KEY, next ? "1" : "0");
    setTrayOn(next);
    notify("info", next ? "Pencereyi kapatınca CogNote arka planda (sistem tepsisinde) çalışmaya devam edecek." : "Pencereyi kapatınca uygulama tamamen kapanacak.", 4000);
  };

  // Tepsi simgesinin sağ tık menüsündeki "Çıkış"
  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    listen("tray-quit", () => requestExitRef.current())
      .then((fn) => {
        if (disposed) fn();
        else un = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      un?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    try {
      getCurrentWindow()
        .onCloseRequested((event) => {
          // Kapanmayı biz yönetiyoruz: önce kaydet, alarm varsa sor, sonra kapat
          event.preventDefault();
          if (trayOnRef.current) {
            void hideToTrayRef.current().then((hidden) => {
              if (!hidden) requestExitRef.current(); // tepsi yoksa normal çıkış
            });
          } else {
            requestExitRef.current();
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => undefined);
    } catch {
      // Tarayıcıda (Tauri dışında) çalışırken pencere yoktur
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // ---- Silme
  const handleDeleteRequest = (id: string, text: string, hasAlarm: boolean) => {
    if (!text.trim() && !hasAlarm) {
      deleteNote(id);
      return;
    }
    setConfirm({
      title: "Notu Sil",
      message: hasAlarm
        ? "Bu not silinirse kurulu alarmı da iptal olur. Devam etmek istiyor musunuz?"
        : "Bu not kalıcı olarak silinecektir. Devam etmek istiyor musunuz?",
      actions: [{ label: "Sil", variant: "danger", onClick: () => deleteNote(id) }],
    });
  };

  // ---- Uzun içerik penceresi
  const viewerNote = viewer ? notes.find((n) => n.id === viewer.id) : undefined;

  const openDetail = (id: string) => {
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    setViewer({ kind: "ai", id });
    if (!note.aiDetail && !note.isDetailLoading) void explainMore(id, note.text, note.aiResponse);
  };

  // ---- Takvimden elle alarm
  const addAlarmFromCalendar = (dateKey: string, time: string, text: string, existingId?: string): boolean => {
    const value = `${dateKey}T${time}`;
    if (existingId) {
      const target = notes.find((n) => n.id === existingId);
      return setAlarmManually(existingId, value, target?.text ?? "");
    }
    const when = parseLocal(value);
    const title = text.trim();
    if (!when) {
      notify("info", "Geçerli bir saat seçin.");
      return false;
    }
    if (!title) {
      notify("info", "Alarm için kısa bir metin yazın.");
      return false;
    }
    if (when.getTime() < Date.now() - 30_000) {
      notify("info", "Seçilen zaman geçmişte kalıyor.");
      return false;
    }
    addNote("reminder", {
      text: title,
      eventTitle: title.split("\n")[0].slice(0, 60),
      eventDate: toLocalIso(when),
      alarmState: "pending",
    });
    notify("success", "Alarm eklendi ve Hatırlatıcılar sütununa kaydedildi.", 3500);
    return true;
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify("success", "Panoya kopyalandı.", 2000);
    } catch {
      notify("error", "Panoya kopyalanamadı.");
    }
  };

  // ---- Dosya işlemleri
  const runExport = async (fn: () => Promise<boolean>, okMessage: string) => {
    try {
      if (await fn()) notify("success", okMessage);
    } catch {
      notify("error", "Dosya kaydedilemedi. Başka bir konum seçmeyi deneyin.");
    }
  };

  const handleExportIcs = async () => {
    try {
      const result = await exportIcs(notes);
      if (result === "empty") notify("info", "Takvime aktarılacak alarmlı hatırlatma yok.");
      else if (result) notify("success", "Takvim dosyası kaydedildi. Çift tıklayarak Takvim uygulamanıza ekleyebilirsiniz.", 5000);
    } catch {
      notify("error", "Dosya kaydedilemedi. Başka bir konum seçmeyi deneyin.");
    }
  };

  const handleImport = async () => {
    const result = await importNotes();
    if (!result) return;
    if ("error" in result) {
      notify("error", result.error);
      return;
    }
    const incoming = result.notes;
    if (incoming.length === 0) {
      notify("info", "Yedek dosyası boş.");
      return;
    }
    setConfirm({
      title: `${incoming.length} not içe aktarılacak`,
      message:
        notes.length === 0
          ? "Yedekteki notlar yüklenecek."
          : `Şu an ${notes.length} notunuz var. "Birleştir" mevcut notlarınızı korur ve yedekteki yeni notları ekler. "Değiştir" mevcut tüm notlarınızı yedektekilerle değiştirir.`,
      actions: [
        { label: "Birleştir", variant: "primary", onClick: () => { mergeNotes(incoming); notify("success", "Yedek birleştirildi."); } },
        { label: "Değiştir", variant: "danger", onClick: () => setAllNotes(incoming, "Notlar yedekle değiştirildi.") },
      ],
    });
  };

  // ---- Yeni kart
  /** Klasörü açıp içine boş bir kart ekler (Ctrl+1/2/3 ve klasördeki "+ Yeni" düğmesi) */
  const newNote = (type: NoteType) => {
    setQuery("");
    addNote(type);
    setFolder(type);
  };

  // ---- Ana ekran yazı kutusu: yapay zeka türü seçer, not o klasöre gider
  // Karar günlüğü: notlardaki ajan koşuları kalıcı günlüğe işlenir (not silinse bile kalır)
  const liveNoteIds = useMemo(() => new Set(notes.map((n) => n.id)), [notes]);
  useEffect(() => {
    if (!isLoaded) return;
    setJournal((prev) => resolveStale(mergeJournal(prev, buildDecisionLog(notes)), notes));
  }, [notes, isLoaded]);
  useEffect(() => saveJournal(journal), [journal]);
  const logKind = (patch: Partial<DecisionEntry> & { key: string }) =>
    setJournal((prev) => {
      const old = prev.find((e) => e.key === patch.key);
      const entry = { ...(old ?? {}), ...patch } as DecisionEntry;
      return mergeJournal(prev.filter((e) => e.key !== patch.key), [entry]);
    });

  // Arama klasöre özgü: klasör açılıp kapanırken sorgu sıfırlanır (ana ekran kutucukları süzülmesin)
  useEffect(() => setQuery(""), [folder]);

  const flashPulse = (type: NoteType) => {
    setPulse(type);
    window.setTimeout(() => setPulse((p) => (p === type ? null : p)), 1300);
  };
  /** Notu ekler. kind verilmişse (kullanıcı seçtiyse) yapay zekaya sormaz; yapay zeka emin değilse seçim ister. */
  const handleCapture = async (text: string, kind?: NoteType) => {
    setQuery("");
    setCapturing(true);
    setLastCapture(null);
    setPendingKind(null);
    window.clearTimeout(captureTimerRef.current);
    try {
      const res = await captureNote(text, { agent: agentOn, kind });
      if (!res) return;
      if ("pending" in res) {
        setPendingKind(res.pending);
        const key = `kind|${new Date().toISOString()}`;
        kindKeyRef.current = key;
        logKind({
          key,
          noteId: "",
          notePreview: text.replace(/\s+/g, " ").trim().slice(0, 70),
          at: new Date().toISOString(),
          tool: "tur_sec",
          decision: "ask",
          status: "asked",
          confidence: null,
          reason: kindReasonText(res.pending.reason),
          summary: "Not türü emin olunamadı, sana soruldu",
          steps: [{ kind: "policy", text: `${kindReasonText(res.pending.reason)} Not eklenmeden önce tür seçimi istendi.` }],
        });
        return;
      }
      if (kind && kindKeyRef.current) {
        logKind({
          key: kindKeyRef.current,
          status: "done",
          noteId: res.id,
          summary: `Sen seçtin: ${KIND_META[res.type].title}`,
          steps: [{ kind: "user", text: `Tür olarak “${KIND_META[res.type].title}” seçtin.` }],
        });
        kindKeyRef.current = null;
      }
      if (res.source === "ai") {
        const key = `kind|auto|${res.id}`;
        autoKindRef.current = { key, type: res.type };
        const pct = Math.round((res.confidence ?? 0) * 100);
        logKind({
          key,
          noteId: res.id,
          notePreview: text.replace(/\s+/g, " ").trim().slice(0, 70),
          at: new Date().toISOString(),
          tool: "tur_sec",
          decision: "auto",
          status: "done",
          confidence: res.confidence ?? null,
          reason: `Tür tahmini güven eşiğini (%60) geçti.`,
          summary: `Türü ben seçtim: ${KIND_META[res.type].title}`,
          steps: [{ kind: "policy", text: `Not “${KIND_META[res.type].title}” olarak sınıflandırıldı: güven %${pct} → otomatik.` }],
        });
      }
      setLastCapture(res);
      flashPulse(res.type);
      captureTimerRef.current = window.setTimeout(() => setLastCapture(null), 20_000);
    } finally {
      setCapturing(false);
    }
  };
  const handleMoveCaptured = (type: NoteType) => {
    if (!lastCapture) return;
    moveNote(lastCapture.id, type, { agent: agentOn });
    const auto = autoKindRef.current;
    if (auto && auto.key === `kind|auto|${lastCapture.id}` && type !== auto.type) {
      logKind({
        key: auto.key,
        status: "undone",
        summary: `Türü ben seçtim: ${KIND_META[auto.type].title} → sen “${KIND_META[type].title}” yaptın`,
        steps: [
          { kind: "policy", text: `Otomatik tür: ${KIND_META[auto.type].title}.` },
          { kind: "user", text: `“Yanlış mı?” ile ${KIND_META[type].title} klasörüne taşıdın.` },
        ],
      });
    }
    setLastCapture({ ...lastCapture, type, source: "user" });
    flashPulse(type);
  };

  const addTestAlarm = () => {
    unlockAudio();
    const when = new Date(Date.now() + 10_000);
    addNote("reminder", {
      text: "🔔 Test alarmı",
      eventTitle: "Test alarmı",
      eventDate: toLocalIso(when),
      alarmState: "pending",
    });
    notify("info", "Test alarmı 10 saniye sonra çalacak. Pencereyi küçültüp deneyebilirsiniz.", 5000);
  };

  // ---- Klavye kısayolları
  const shortcutsRef = useRef({ newNote, searchRef, undo, setSearchOpen });
  shortcutsRef.current = { newNote, searchRef, undo, setSearchOpen };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) {
        if (e.key === "Escape" && document.activeElement === shortcutsRef.current.searchRef.current) {
          setQuery("");
          shortcutsRef.current.searchRef.current?.blur();
        }
        return;
      }
      const map: Record<string, () => void> = {
        // Yazı alanında Ctrl+Z metni geri alır; yalnızca alan dışındayken silmeyi geri alırız
        z: () => {
          const el = document.activeElement;
          if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return;
          shortcutsRef.current.undo();
        },
        "1": () => shortcutsRef.current.newNote("text"),
        "2": () => shortcutsRef.current.newNote("question"),
        "3": () => shortcutsRef.current.newNote("reminder"),
        f: () => {
          shortcutsRef.current.setSearchOpen(true);
          shortcutsRef.current.searchRef.current?.focus();
          shortcutsRef.current.searchRef.current?.select();
        },
      };
      const action = map[e.key.toLowerCase()];
      if (action) {
        const el = document.activeElement;
        const typing = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
        if (!(e.key.toLowerCase() === "z" && typing)) e.preventDefault();
        action();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- Genel (sistem çapında) hızlı not kısayolu: uygulama arka plandayken de çalışır
  const quickNoteRef = useRef<() => void>(() => undefined);
  quickNoteRef.current = () => {
    void bringWindowToFront();
    setFolder(null);
    window.setTimeout(() => composerRef.current?.focus(), 60);
  };
  // Kısayol Rust tarafında kaydedilir (pencere gizliyken de çalışır); Rust arka planda düşerse yeniden kaydeder
  useEffect(() => {
    invoke("set_quick_shortcut", { accel: quickShortcutOn ? quickAccel : null }).catch((err) => {
      if (quickShortcutOn) notify("error", `${prettyAccel(quickAccel)}: ${String(err)} Ayarlar'dan başka bir kısayol seçin.`, 7000);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickShortcutOn, quickAccel]);

  useEffect(() => {
    const subs: Array<Promise<() => void>> = [
      listen("quick-note", () => quickNoteRef.current()),
      listen<string>("quick-shortcut-conflict", (e) =>
        notify("error", `${prettyAccel(String(e.payload))} kısayolu başka bir uygulama tarafından alındı. Ayarlar'dan başka bir kısayol seçin.`, 8000),
      ),
    ];
    return () => subs.forEach((p) => void p.then((un) => un()).catch(() => undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveQuickAccel = async (accel: string): Promise<string | null> => {
    try {
      await invoke("set_quick_shortcut", { accel });
      localStorage.setItem(QUICK_ACCEL_KEY, accel);
      localStorage.setItem(SHORTCUT_KEY, "1");
      setQuickShortcutOn(true);
      setQuickAccel(accel);
      notify("success", `Hızlı not kısayolu: ${prettyAccel(accel)}`, 3000);
      return null;
    } catch (err) {
      // Başarısız olursa önceki kısayolu geri yükle
      if (quickShortcutOn) invoke("set_quick_shortcut", { accel: quickAccel }).catch(() => undefined);
      return String(err);
    }
  };

  const toggleQuickShortcut = () => {
    const next = !quickShortcutOn;
    localStorage.setItem(SHORTCUT_KEY, next ? "1" : "0");
    setQuickShortcutOn(next);
    notify("info", next ? `Genel hızlı not kısayolu açıldı (${prettyAccel(quickAccel)}).` : "Genel hızlı not kısayolu kapatıldı.", 3000);
  };

  // ---- Yedekten geri yükleme
  const restoreBackup = async (name: string, mode: "merge" | "replace") => {
    try {
      const restored = await readBackup(name);
      setIsBackupsOpen(false);
      if (restored.length === 0) {
        notify("info", "Bu yedek boş.");
      } else if (mode === "merge") {
        mergeNotes(restored);
        notify("success", "Yedek mevcut notlarla birleştirildi.");
      } else {
        setAllNotes(restored, "Notlar yedekle değiştirildi.");
      }
    } catch {
      notify("error", "Yedek okunamadı.");
    }
  };

  // ---- Sürükle-bırak sıralama
  const noteById = (id: string) => notes.find((n) => n.id === id);
  const gridRef = useRef<HTMLDivElement>(null);
  useFlip(gridRef);
  const lastSwapAt = useRef(0);
  const dnd: DndApi = {
    draggingId,
    start: setDraggingId,
    end: () => setDraggingId(null),
    over: (targetId, clientX, clientY, rect) => {
      const from = draggingId ? noteById(draggingId) : undefined;
      const to = noteById(targetId);
      // Yalnızca aynı sütunda ve aynı grupta (sabitlenmiş / normal) sıralanır
      if (!from || !to || from.id === to.id || from.type !== to.type || !!from.pinned !== !!to.pinned) return;
      // Kayma animasyonu bitmeden tekrar yer değiştirme: kartlar titremesin
      if (Date.now() - lastSwapAt.current < 160) return;

      const order = pinnedFirst(notes.filter((n) => n.type === from.type));
      const movingDown = order.findIndex((n) => n.id === from.id) < order.findIndex((n) => n.id === to.id);
      // Izgarada aynı satırdaki kartlar yatayda, farklı satırdakiler dikeyde karşılaştırılır
      const fromRect = document.querySelector(`[data-note-id="${from.id}"]`)?.getBoundingClientRect();
      const sameRow = !!fromRect && Math.min(fromRect.bottom, rect.bottom) - Math.max(fromRect.top, rect.top) > Math.min(fromRect.height, rect.height) * 0.5;
      const middle = sameRow ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
      const pointer = sameRow ? clientX : clientY;
      // İleri giderken hedefin yarısını geçince, geri giderken yarısına varınca yer değişir
      if (movingDown ? pointer < middle : pointer > middle) return;

      const rest = notes.filter((n) => n.id !== from.id);
      const at = rest.findIndex((n) => n.id === to.id) + (movingDown ? 1 : 0);
      rest.splice(at, 0, from);
      lastSwapAt.current = Date.now();
      setAllNotes(rest);
    },
  };

  // ---- Menü tanımı
  const menus: MenuDef[] = [
    {
      id: "file",
      label: "Dosya",
      items: [
        { label: "Notları Dışa Aktar (.json)", onClick: () => void runExport(() => exportNotes(notes), "Notlar dışa aktarıldı.") },
        { label: "Markdown Olarak Dışa Aktar (.md)", onClick: () => void runExport(() => exportMarkdown(notes), "Markdown dosyası kaydedildi.") },
        { label: "Hatırlatmaları Takvim Dosyası Yap (.ics)", onClick: () => void handleExportIcs() },
        "divider",
        { label: "Yedekten İçe Aktar", onClick: () => void handleImport() },
        { label: "Otomatik Yedeklerden Geri Yükle…", onClick: () => setIsBackupsOpen(true) },
        "divider",
        { label: "Çıkış", danger: true, onClick: requestExit },
      ],
    },
    {
      id: "edit",
      label: "Düzenle",
      items: [
        {
          label: "Tüm Notları Panoya Kopyala",
          onClick: async () => {
            const ok = await copyAllNotes(notes);
            notify(ok ? "success" : "info", ok ? "Tüm notlar panoya kopyalandı." : "Kopyalanacak not yok.");
          },
        },
        {
          label: "Geri Al (Ctrl+Z)",
          onClick: () => {
            if (!undo()) notify("info", "Geri alınacak işlem yok.", 2000);
          },
        },
        {
          label: "Tarihe Göre Sırala (Yeni/Eski)",
          onClick: () => {
            const nextOrder = sortOrder === "desc" ? "asc" : "desc";
            setSortOrder(nextOrder);
            setAllNotes(sortNotesByDate(notes, nextOrder));
            notify("info", nextOrder === "desc" ? "Yeniden eskiye sıralandı." : "Eskiden yeniye sıralandı.", 2000);
          },
        },
        {
          label: "Yapay Zeka Yanıtlarını Sıfırla",
          onClick: () =>
            setConfirm({
              title: "Yanıtları Sıfırla",
              message: "Tüm soru notlarındaki yapay zeka özetleri ve detaylı açıklamalar silinecek. Soruların kendisi kalır.",
              actions: [{ label: "Sıfırla", variant: "danger", onClick: () => setAllNotes(resetAiAnswers(notes), "Yapay zeka yanıtları sıfırlandı.") }],
            }),
        },
        "divider",
        { label: "Tüm Notları Temizle", danger: true, onClick: () => notes.length > 0 && setIsClearAllOpen(true) },
      ],
    },
    {
      id: "settings",
      label: "Ayarlar",
      items: [
        { label: "Tema Ayarları", onClick: () => setIsThemeOpen(true) },
        { label: "Yapay Zeka (Groq) Ayarları", onClick: () => setIsSettingsOpen(true) },
        { label: "Anahtar Alma Rehberi", onClick: () => setIsWelcomeOpen(true) },
        {
          label: "Her Yerden Hızlı Not",
          hint: prettyAccel(quickAccel),
          checked: quickShortcutOn,
          onClick: toggleQuickShortcut,
        },
        { label: "Hızlı Not Kısayolunu Değiştir…", onClick: () => setIsQuickShortcutOpen(true) },
        { label: "Kapatınca Arka Planda Çalış", checked: trayOn, onClick: toggleTray },
        { label: "Not Ajanı (otomatik)", checked: agentOn, onClick: toggleAgent },
        {
          label: "Klavye Kısayolları",
          onClick: () =>
            setConfirm({
              title: "Klavye Kısayolları",
              message: `Ctrl+1/2/3 Klasörü aç + yeni not (normal / soru / hatırlatma) · Esc Klasörden çık · Ctrl+F Klasörde ara · Ctrl+Z Geri al${quickShortcutOn ? ` · ${prettyAccel(quickAccel).replace(/ \+ /g, "+")} Her yerden not` : ""}`,
              actions: [],
              closeLabel: "Tamam",
            }),
        },
        { label: "Test Alarmı Kur (10 sn)", onClick: addTestAlarm },
        { label: "Alarm Sesini Dinle", onClick: playTestBeep },
        "divider",
        { label: "Hakkında", onClick: () => setIsAboutOpen(true) },
      ],
    },
  ];

  // ---- Filtreleme
  const q = trLower(query.trim());
  const visible = useMemo(() => notes.filter((n) => matchesQuery(n, q)), [notes, q]);
  const textNotes = pinnedFirst(visible.filter((n) => n.type === "text"));
  const questionNotes = pinnedFirst(visible.filter((n) => n.type === "question"));
  const reminderNotes = pinnedFirst(visible.filter((n) => n.type === "reminder"));
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of notes) for (const t of n.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"));
  }, [notes]);
  // Ajanın onay/cevap beklediği notlar (klasör kapalıyken de görünsün)
  const agentWaiting = useMemo(
    () => notes.filter((n) => n.type === "text" && hasFreshAgent(n) && n.agent?.proposals.some((p) => p.status === "pending" || p.status === "asked")).length,
    [notes],
  );
  // Yazı kutusundan eklenen hatırlatmanın alarmı kurulamadıysa kutunun altında uyarı çıkar
  const captured = lastCapture ? notes.find((n) => n.id === lastCapture.id) : undefined;
  const alarmProblem = !!captured && captured.type === "reminder" && !captured.eventDate && !captured.isAiLoading;
  const allReminders = useMemo(() => notes.filter((n) => n.type === "reminder"), [notes]);

  const journalWaiting = journal.filter((e) => e.status === "pending" || e.status === "asked").length;

  const searchBox = (
  <div className={`search-box ${searchExpanded ? "open" : ""}`}>
    <button
      className="search-icon"
      type="button"
      aria-label="Klasörde ara"
      title="Bu klasörde ara (Ctrl+F)"
      onClick={() => {
        setSearchOpen(true);
        searchRef.current?.focus();
      }}
    >
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
    </button>
    <input
      ref={searchRef}
      className="search-input"
      type="search"
      placeholder="Bu klasörde ara (Ctrl+F)"
      value={query}
      tabIndex={searchExpanded ? 0 : -1}
      onChange={(e) => setQuery(e.target.value)}
      onFocus={() => setSearchOpen(true)}
      onBlur={() => setSearchOpen(false)}
      aria-label="Klasörde ara"
    />
  </div>
  );

  const cardCommon = {
    onChangeText: updateNoteText,
    onDeleteRequest: handleDeleteRequest,
    onDeleteEmpty: deleteNote,
    onPatch: patchNote,
    // Alt not yoksa önce ekleme penceresi; varsa ana not + alt notların kart görünümü
    onOpenThread: (id: string) => (notes.find((n) => n.id === id)?.replies?.length ? (setThreadFocus(undefined), setThreadId(id)) : setAddTarget({ noteId: id })),
    onTagClick: (tag: string) => setQuery(`#${tag}`),
    dnd,
  };

  const listFor = (kind: NoteType) => (kind === "text" ? textNotes : kind === "question" ? questionNotes : reminderNotes);

  const renderCards = (kind: NoteType) => {
    if (kind === "text") {
      return textNotes.map((note) => (
        <TextCard
          key={note.id}
          note={note}
          {...cardCommon}
          onOpenViewer={setReadId}
          onSummarize={summarize}
          agentOn={agentOn}
          onRun={runAgent}
          onResolve={resolveProposal}
          onUndo={undoProposal}
          onAnswer={answerAgent}
        />
      ));
    }
    if (kind === "question") {
      return questionNotes.map((note) => (
        <QuestionCard key={note.id} note={note} {...cardCommon} onAsk={askAI} onOpenDetail={openDetail} onCopy={copyText} />
      ));
    }
    return reminderNotes.map((note) => (
      <ReminderCard key={note.id} note={note} now={now} {...cardCommon} onSetAlarmAI={setAlarmWithAI} onSetAlarmManual={setAlarmManually} onClearAlarm={clearAlarm} />
    ));
  };

  return (
    <div className="app-container">
      <header className="titlebar">
        <div className="titlebar-left">
          <span className="app-brand">
            <img src={logoUrl} alt="" className="app-logo" />
            CogNote
          </span>
          <MenuBar menus={menus} />
        </div>
        <div className="titlebar-right">
          {activeAlarmCount > 0 && (
            <span className="badge badge-alarm" title="Kurulu alarm sayısı">
              ⏰ {activeAlarmCount}
            </span>
          )}
        </div>
      </header>

      <div className="main-workspace">
        <div className="home-left">
          <div className="home-center">
            <Composer
              inputRef={composerRef}
              busy={capturing}
              onSubmit={(t) => void handleCapture(t)}
              status={lastCapture}
              onMove={handleMoveCaptured}
              hasKey={!!getApiKey()}
              pending={pendingKind}
              onChoose={(k) => pendingKind && void handleCapture(pendingKind.text, k)}
              onCancelPending={() => {
                setPendingKind(null);
                if (kindKeyRef.current) logKind({ key: kindKeyRef.current, status: "rejected", summary: "Vazgeçtin, not eklenmedi" });
                kindKeyRef.current = null;
              }}
              alarmProblem={alarmProblem}
              onOpenReminders={() => setFolder("reminder")}
            />
            <div className="folder-tiles">
              {KIND_ORDER.map((kind) => (
                <FolderTile key={kind} kind={kind} notes={listFor(kind)} now={now} pulse={pulse === kind} attention={kind === "text" ? agentWaiting : 0} onOpen={setFolder} />
              ))}
            </div>
          </div>
        </div>

        <div className="side-half">
          <CalendarPanel reminders={allReminders} now={now} onAddAlarm={addAlarmFromCalendar} onClearAlarm={clearAlarm} />
        </div>
      </div>

      <button className="declog-fab" onClick={() => setIsDecisionLogOpen(true)} title="Ajanın verdiği tüm kararlar ve gerekçeleri">
        <span aria-hidden>⚖️</span> Karar günlüğü
        {journalWaiting > 0 && <span className="declog-fab-badge" title="Cevap/onay bekleyen">{journalWaiting}</span>}
      </button>

      {folder && (
        <FolderView
          key={folder}
          kind={folder}
          count={listFor(folder).length}
          onClose={() => setFolder(null)}
          onAdd={() => newNote(folder)}
          search={searchBox}
          gridRef={gridRef}
          emptyText={query ? "Eşleşen not yok." : KIND_META[folder].empty}
          onGridDragOver={(e) => draggingId && e.preventDefault()}
          toolbar={
            tagCounts.length > 0 ? (
              <div className="tag-bar">
                {tagCounts.map(([tag, count]) => (
                  <button
                    key={tag}
                    className={`filter-chip ${q === `#${tag}` ? "active" : ""}`}
                    onClick={() => setQuery(q === `#${tag}` ? "" : `#${tag}`)}
                    title="Bu etikete sahip notları göster / filtreyi kaldır"
                  >
                    #{tag} <span className="filter-chip-count">{count}</span>
                  </button>
                ))}
              </div>
            ) : undefined
          }
        >
          {renderCards(folder)}
        </FolderView>
      )}

      <QuickShortcutModal
        isOpen={isQuickShortcutOpen}
        current={quickAccel}
        defaultAccel={DEFAULT_QUICK_ACCEL}
        onClose={() => setIsQuickShortcutOpen(false)}
        onSave={saveQuickAccel}
      />

      <AlarmModal
        ringing={ringing}
        onDismiss={dismiss}
        onDismissAll={dismissAll}
        onSnooze={snooze}
        onSnoozeAll={snoozeAll}
      />
      <ThreadModal
        note={threadId ? notes.find((n) => n.id === threadId) : undefined}
        focusId={threadFocus}
        onClose={() => {
          setThreadId(null);
          setThreadFocus(undefined);
        }}
        onCopy={copyText}
        onChangeText={updateNoteText}
        onAddClick={(noteId, parentId) => setAddTarget({ noteId, parentId })}
        onEditReply={editReply}
        onDeleteReply={deleteReply}
        onGenerateTitle={generateNodeTitle}
      />
      <AddReplyModal
        note={addTarget ? notes.find((n) => n.id === addTarget.noteId) : undefined}
        parentId={addTarget?.parentId}
        onClose={() => setAddTarget(null)}
        onSubmit={(id, text, parentId) => {
          const newId = addReply(id, text, parentId);
          setThreadFocus(newId);
          setAddTarget(null);
          setThreadId(id); // eklendikten sonra grafik açılır
        }}
      />
      <NoteReadModal
        note={readId ? notes.find((n) => n.id === readId) : undefined}
        onClose={() => setReadId(null)}
        onCopy={copyText}
        onChangeText={updateNoteText}
      />
      <ViewerModal
        viewer={viewerNote ? viewer : null}
        note={viewerNote}
        onClose={() => setViewer(null)}
        onCopy={copyText}
        onRegenerate={explainMore}
        onChangeText={updateNoteText}
      />
      <WelcomeModal
        isOpen={isWelcomeOpen}
        onDone={(m) => {
          setIsWelcomeOpen(false);
          notify(m.kind, m.text, 6000);
        }}
        onSkip={() => {
          localStorage.setItem(WELCOME_SKIPPED_KEY, "1");
          setIsWelcomeOpen(false);
          notify("info", "Yapay zeka özellikleri için anahtarı sonradan Ayarlar → Yapay Zeka (Groq) Ayarları'ndan ekleyebilirsiniz.", 6000);
        }}
      />
      <ConfirmModal state={confirm} onClose={() => setConfirm(null)} />
      <DecisionLogModal isOpen={isDecisionLogOpen} onClose={() => setIsDecisionLogOpen(false)} entries={journal} liveNoteIds={liveNoteIds} notify={notify} />
      <BackupsModal isOpen={isBackupsOpen} onClose={() => setIsBackupsOpen(false)} onRestore={(n, m) => void restoreBackup(n, m)} />
      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
      <ConfirmDeleteModal
        isOpen={isClearAllOpen}
        onClose={() => setIsClearAllOpen(false)}
        onConfirm={() => setAllNotes([], "Tüm notlar silindi.")}
      />
      <AboutModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
      <ThemeModal isOpen={isThemeOpen} onClose={() => setIsThemeOpen(false)} />
      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
