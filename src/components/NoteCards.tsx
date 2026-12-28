import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { MarkdownView } from "./MarkdownView";
import { getApiKey } from "../services/aiService";
import { AgentPanel, AgentActions } from "./AgentPanel";
import { MIN_NOTE_CHARS } from "../services/agentService";
import { Note, hasFreshAgent, hasFreshSummary, SUMMARY_MIN_CHARS, NOTE_COLORS, MAX_TAGS_PER_NOTE, normalizeTag } from "../types/note";
import { formatDateTime, formatRelative, getDueDate, parseLocal, toInputValue } from "../services/dateUtils";

/** Sürükle-bırak ile sıralama: App yönetir, kartlar yalnızca bu arayüzü kullanır. */
export interface DndApi {
  draggingId: string | null;
  start: (id: string) => void;
  end: () => void;
  /** Sürüklenen kart bu kartın üstündeyken çağrılır; gerekirse kartlar anında yer değiştirir. */
  over: (targetId: string, clientX: number, clientY: number, rect: DOMRect) => void;
}

interface BaseCardProps {
  note: Note;
  onPatch: (id: string, patch: Partial<Note>) => void;
  /** 💬 butonu: alt not yoksa ekleme penceresi, varsa alt not ağacı açılır */
  onOpenThread: (id: string) => void;
  onTagClick: (tag: string) => void;
  dnd: DndApi;
  onChangeText: (id: string, text: string) => void;
  onDeleteRequest: (id: string, text: string, hasAlarm: boolean) => void;
  onDeleteEmpty: (id: string) => void;
}

/** Alanın dışına tıklanırsa ve kart boşsa kartı sil (kartın içindeki butona geçişte silme). */
function handleBlur(e: React.FocusEvent<HTMLTextAreaElement>, note: Note, onDeleteEmpty: (id: string) => void) {
  const card = e.currentTarget.closest(".card");
  const movingInsideCard = card && e.relatedTarget instanceof Node && card.contains(e.relatedTarget);
  if (!note.text.trim() && !note.eventDate && !movingInsideCard) onDeleteEmpty(note.id);
}


// ------------------------------------------------------------------ Ortak kart kabuğu (sürükleme, renk, etiket, sabitleme)

function CardTools({ base }: { base: BaseCardProps }) {
  const { note, onPatch, onTagClick } = base;
  const [panel, setPanel] = useState<null | "color" | "tag">(null);
  const [tagInput, setTagInput] = useState("");
  const tags = note.tags ?? [];

  const commitTag = () => {
    const tag = normalizeTag(tagInput);
    setTagInput("");
    setPanel(null);
    if (!tag || tags.includes(tag) || tags.length >= MAX_TAGS_PER_NOTE) return;
    onPatch(note.id, { tags: [...tags, tag] });
  };

  const removeTag = (tag: string) => {
    const next = tags.filter((t) => t !== tag);
    onPatch(note.id, { tags: next.length ? next : undefined });
  };

  return (
    <>
      {tags.length > 0 && (
        <div className="tag-row">
          {tags.map((t) => (
            <span key={t} className="tag-chip" onClick={() => onTagClick(t)} title="Bu etikete sahip notları göster">
              #{t}
              <button
                className="tag-remove"
                aria-label={`${t} etiketini kaldır`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeTag(t);
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {panel === "color" && (
        <div className="color-row">
          <button
            className={`color-dot color-none ${!note.color ? "selected" : ""}`}
            title="Renksiz"
            onClick={() => {
              onPatch(note.id, { color: undefined });
              setPanel(null);
            }}
          />
          {Object.entries(NOTE_COLORS).map(([key, label]) => (
            <button
              key={key}
              className={`color-dot color-${key} ${note.color === key ? "selected" : ""}`}
              title={label}
              onClick={() => {
                onPatch(note.id, { color: key });
                setPanel(null);
              }}
            />
          ))}
        </div>
      )}

      {panel === "tag" && (
        <input
          className="tag-input"
          autoFocus
          maxLength={25}
          placeholder="Etiket yazıp Enter'a basın"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitTag();
            } else if (e.key === "Escape") {
              setTagInput("");
              setPanel(null);
            }
          }}
          onBlur={commitTag}
        />
      )}

      <div className="card-bottom">
        <div className="card-tools">
          <button
            className={`tool-btn ${note.pinned ? "on" : ""}`}
            title={note.pinned ? "Sabitlemeyi kaldır" : "Sütunun başına sabitle"}
            onClick={() => onPatch(note.id, { pinned: note.pinned ? undefined : true })}
          >
            📌
          </button>
          <button className={`tool-btn ${note.color ? "on" : ""}`} title="Kart rengi" onClick={() => setPanel((p) => (p === "color" ? null : "color"))}>
            🎨
          </button>
          <button className={`tool-btn ${tags.length ? "on" : ""}`} title="Etiket ekle" onClick={() => setPanel((p) => (p === "tag" ? null : "tag"))}>
            🏷️
          </button>
        </div>
        {/* Alt notlar yalnızca normal notlarda */}
        {note.type === "text" && (
        <button
          className={`thread-btn ${note.replies?.length ? "has-replies" : ""}`}
          title="Alt notlar: bu nota ek not yaz"
          onClick={() => base.onOpenThread(note.id)}
        >
          💬 {note.replies?.length ? note.replies.length : "Alt not"}
        </button>
        )}
      </div>
    </>
  );
}

function Card({ base, className = "", children }: { base: BaseCardProps; className?: string; children: React.ReactNode }) {
  const { note, dnd } = base;
  const ref = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={ref}
      data-note-id={note.id}
      className={`card ${className} ${note.pinned ? "is-pinned" : ""} ${dnd.draggingId === note.id ? "is-dragging" : ""}`}
      data-color={note.color}
      onDragOver={(e) => {
        if (!dnd.draggingId) return;
        e.preventDefault();
        if (ref.current) dnd.over(note.id, e.clientX, e.clientY, ref.current.getBoundingClientRect());
      }}
      onDrop={(e) => e.preventDefault()}
    >
      {/* Kartın üst şeridinin her yerinden tutulup sürüklenebilir */}
      <div
        className="drag-zone"
        draggable
        title="Sürükleyerek sırala"
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", note.id);
          if (ref.current) e.dataTransfer.setDragImage(ref.current, 24, 12);
          dnd.start(note.id);
        }}
        onDragEnd={() => dnd.end()}
      >
        <span className="drag-grip" aria-hidden>⋯</span>
      </div>
      {children}
      <CardTools base={base} />
    </div>
  );
}

function DeleteButton({ note, onDeleteRequest }: Pick<BaseCardProps, "note" | "onDeleteRequest">) {
  return (
    <button
      className="card-delete-btn"
      title="Sil"
      onClick={() => onDeleteRequest(note.id, note.text, note.alarmState === "pending")}
    >
      ×
    </button>
  );
}

// ------------------------------------------------------------------ Normal not

interface TextCardProps extends BaseCardProps, AgentActions {
  /** Ayarlardaki "Not Ajanı" anahtarı: açıksa not düzenlenince ajan kendiliğinden çalışır */
  agentOn: boolean;
  /** "Devamını oku": notun tamamını okuma/düzenleme penceresinde açar */
  onOpenViewer: (id: string) => void;
  onSummarize: (id: string, text: string) => Promise<boolean>;
}

export function TextCard(props: TextCardProps) {
  const { note, onChangeText, onDeleteEmpty, onOpenViewer, onSummarize, agentOn, onRun } = props;
  const showSummary = hasFreshSummary(note);
  const canSummarize = note.text.trim().length >= SUMMARY_MIN_CHARS;
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const mdRef = useRef<HTMLDivElement>(null);
  // Boş yeni kart doğrudan yazmaya açılır; dolu kartlar Markdown olarak okunur, tıklayınca düzenlenir
  const [editing, setEditing] = useState(note.text === "");
  const [isClipped, setIsClipped] = useState(false);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const attemptedFor = useRef<string | null>(null);
  const agentAttemptedFor = useRef<string | null>(null);
  // Ajan yalnızca bu oturumda yazılan/değiştirilen notlarda kendiliğinden çalışır (eski notlar toplu çağrı yapmasın)
  const mountText = useRef(note.text);

  useEffect(() => {
    if (editing || !agentOn || note.isAgentLoading || !getApiKey()) return;
    if (note.text === mountText.current || note.text.trim().length < MIN_NOTE_CHARS || hasFreshAgent(note)) return;
    if (agentAttemptedFor.current === note.text) return;
    agentAttemptedFor.current = note.text;
    onRun(note.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, agentOn, note.text, note.agent, note.isAgentLoading]);

  // Uzun not düzenlemeden çıkınca özeti kendiliğinden üret (aynı metin için yalnızca bir kez dener)
  useEffect(() => {
    if (editing || showSummary || !canSummarize || note.isAiLoading || !getApiKey()) return;
    if (attemptedFor.current === note.text) return;
    attemptedFor.current = note.text;
    setSummaryFailed(false);
    void onSummarize(note.id, note.text).then((ok) => setSummaryFailed(!ok));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, showSummary, canSummarize, note.text, note.isAiLoading]);

  // Düzenlemeye geçince imleci metnin sonuna koy
  useEffect(() => {
    if (!editing) return;
    const el = areaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  // Metin kartın görünür sınırını aşıyorsa "Devamını oku" göster
  useLayoutEffect(() => {
    const el = editing ? areaRef.current : mdRef.current;
    if (!el) return;
    const measure = () => setIsClipped(el.scrollHeight > el.clientHeight + 2);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [note.text, editing]);

  return (
    <Card base={props}>
      <DeleteButton {...props} />
      {!editing && showSummary ? (
        <>
          <div className="card-summary" title="Asıl notu okumak için tıklayın" onClick={() => onOpenViewer(note.id)}>
            <div className="card-summary-label">✨ Yapay zeka özeti</div>
            <MarkdownView className="card-md md-breaks">{note.aiSummary ?? ""}</MarkdownView>
          </div>
          <div className="summary-actions">
            <button className="read-more-btn" onClick={() => onOpenViewer(note.id)}>
              Devamını oku →
            </button>
            <button className="read-more-btn muted" title="Asıl notu düzenle" onClick={() => setEditing(true)}>
              ✎ Düzenle
            </button>
            <button className="read-more-btn muted" title="Özeti yeniden oluştur" disabled={note.isAiLoading} onClick={() => void onSummarize(note.id, note.text)}>
              {note.isAiLoading ? "…" : "↻"}
            </button>
          </div>
        </>
      ) : editing ? (
        <textarea
          ref={areaRef}
          className={`card-textarea ${isClipped ? "is-clipped" : ""}`}
          placeholder="Notunuzu yazın... (Markdown desteklenir)"
          value={note.text}
          onChange={(e) => onChangeText(note.id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            e.currentTarget.scrollTop = 0; // kırpılmış metin her zaman başından görünsün
            handleBlur(e, note, onDeleteEmpty);
            if (note.text.trim()) setEditing(false);
          }}
        />
      ) : (
        <div
          ref={mdRef}
          className={`card-md ${isClipped ? "is-clipped" : ""}`}
          tabIndex={0}
          title="Düzenlemek için tıklayın"
          onClick={() => {
            // Metin seçmeye çalışırken düzenleme moduna atlama
            if (window.getSelection()?.toString()) return;
            setEditing(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") setEditing(true);
          }}
        >
          <MarkdownView className="md-breaks">{note.text}</MarkdownView>
        </div>
      )}
      {!showSummary && isClipped && (
        <button className="read-more-btn" onClick={() => onOpenViewer(note.id)}>
          Devamını oku →
        </button>
      )}
      {!editing && !showSummary && canSummarize && (note.isAiLoading || summaryFailed) && (
        <button
          className="read-more-btn summarize-btn"
          disabled={note.isAiLoading}
          onClick={() => {
            setSummaryFailed(false);
            void onSummarize(note.id, note.text).then((ok) => setSummaryFailed(!ok));
          }}
        >
          {note.isAiLoading ? "✨ Özetleniyor..." : "↻ Özeti yeniden dene"}
        </button>
      )}
      {!editing && (
        <AgentPanel
          note={note}
          canRun={note.text.trim().length >= MIN_NOTE_CHARS && !!getApiKey()}
          onRun={props.onRun}
          onResolve={props.onResolve}
          onUndo={props.onUndo}
          onAnswer={props.onAnswer}
        />
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ Soru notu

interface QuestionCardProps extends BaseCardProps {
  onAsk: (id: string, text: string) => void;
  onOpenDetail: (id: string) => void;
  onCopy: (text: string) => void;
}

export function QuestionCard(props: QuestionCardProps) {
  const { note, onChangeText, onDeleteEmpty, onAsk, onOpenDetail, onCopy } = props;

  return (
    <Card base={props} className="card-ai">
      <DeleteButton {...props} />
      <textarea
        autoFocus={note.text === ""}
        placeholder="Merak ettiğiniz kavramı veya soruyu yazın... (Ctrl+Enter ile sor)"
        value={note.text}
        onChange={(e) => onChangeText(note.id, e.target.value)}
        onBlur={(e) => handleBlur(e, note, onDeleteEmpty)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !note.isAiLoading) {
            e.preventDefault();
            onAsk(note.id, note.text);
          }
        }}
      />
      <div className="card-footer">
        <button
          className="ai-action-btn"
          disabled={note.isAiLoading || !note.text.trim()}
          onClick={() => onAsk(note.id, note.text)}
        >
          {note.isAiLoading ? "Analiz Ediliyor..." : note.aiResponse ? "✦ Yeniden Çözümle" : "✦ Yapay Zeka İle Çözümle"}
        </button>

        {note.aiError && <div className="card-error">{note.aiError}</div>}

        {note.aiResponse && (
          <div className="ai-response-box">
            <ReactMarkdown>{note.aiResponse}</ReactMarkdown>
            <div className="ai-response-actions">
              <button className="link-btn" onClick={() => onCopy(note.aiResponse as string)}>
                Kopyala
              </button>
              <button className="link-btn" disabled={note.isDetailLoading} onClick={() => onOpenDetail(note.id)}>
                {note.isDetailLoading ? "Açıklanıyor..." : note.aiDetail ? "Detaylı açıklamayı aç ↗" : "Detaylı açıkla →"}
              </button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ Hatırlatma / alarm

interface ReminderCardProps extends BaseCardProps {
  now: Date;
  onSetAlarmAI: (id: string, text: string) => void;
  /** Tarih-saati elle seçerek alarm kur (yapay zeka kullanılamadığında da çalışır) */
  onSetAlarmManual: (id: string, value: string, text: string) => boolean;
  onClearAlarm: (id: string) => void;
}

/** Elle alarm için varsayılan: yarın sabah 09:00 */
function defaultAlarmValue(now: Date): string {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return toInputValue(d);
}

export function ReminderCard(props: ReminderCardProps) {
  const { note, now, onChangeText, onDeleteEmpty, onSetAlarmAI, onSetAlarmManual, onClearAlarm } = props;
  const [manualValue, setManualValue] = useState(() => defaultAlarmValue(now));

  const eventTime = parseLocal(note.eventDate);
  const due = getDueDate(note);
  const snoozed = !!note.snoozedUntil && due && due.getTime() > now.getTime();

  return (
    <Card base={props} className={note.alarmState === "done" ? "card-alarm-done" : ""}>
      <DeleteButton {...props} />
      <textarea
        autoFocus={note.text === ""}
        placeholder={"Örn: Yarın saat 14:00'te proje toplantısı (Ctrl+Enter ile alarm kur)"}
        value={note.text}
        onChange={(e) => onChangeText(note.id, e.target.value)}
        onBlur={(e) => handleBlur(e, note, onDeleteEmpty)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !note.isAiLoading) {
            e.preventDefault();
            onSetAlarmAI(note.id, note.text);
          }
        }}
      />

      {eventTime && (
        <div className={`alarm-chip ${note.alarmState === "done" ? "done" : "pending"}`}>
          <span>
            {note.alarmState === "done" ? "✓ Çaldı" : snoozed ? "💤 Ertelendi" : "⏰ Alarm"} ·{" "}
            {formatDateTime(note.alarmState === "pending" && snoozed && due ? due : eventTime)}
          </span>
          <span className="alarm-chip-rel">
            {note.alarmState === "pending" && due ? formatRelative(due, now) : ""}
          </span>
        </div>
      )}

      <div className="card-footer">
        <button
          className="btn-agent-calendar"
          disabled={note.isAiLoading || !note.text.trim()}
          onClick={() => onSetAlarmAI(note.id, note.text)}
        >
          {note.isAiLoading ? "⏳ Zaman Çözülüyor..." : eventTime ? "✦ Yazıdan Yeniden Kur (AI)" : "✦ Yazıdan Alarm Kur (AI)"}
        </button>

        {!eventTime && (
          <div className="manual-alarm">
            <div className="manual-alarm-label">⏰ Ya da zamanı elle seçin</div>
            <div className="manual-alarm-row">
              <input
                type="datetime-local"
                className="datetime-input"
                value={manualValue}
                min={toInputValue(now)}
                onChange={(e) => setManualValue(e.target.value)}
                aria-label="Alarm tarihi ve saati"
              />
              <button className="btn-manual-alarm" disabled={!manualValue} onClick={() => onSetAlarmManual(note.id, manualValue, note.text)}>
                Alarmı kur
              </button>
            </div>
          </div>
        )}

        {note.aiError && <div className="card-error">{note.aiError}</div>}

        {eventTime && (
          <button className="link-btn clear-alarm-btn" onClick={() => onClearAlarm(note.id)}>
            Alarmı kaldır
          </button>
        )}
      </div>
    </Card>
  );
}
