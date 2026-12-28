import { ReactNode, RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { NoteType } from "../types/note";
import { KIND_META } from "./kinds";

const DURATION_MS = 520;
const OPEN_CLIP = "inset(0px 0px 0px 0px round 0px)";

interface Props {
  kind: NoteType;
  count: number;
  onClose: () => void;
  onAdd: () => void;
  /** Üstte etiket süzgeçleri gibi araçlar */
  toolbar?: ReactNode;
  /** Başlıkta, "+ Yeni" düğmesinin solunda arama kutusu */
  search?: ReactNode;
  gridRef: RefObject<HTMLDivElement | null>;
  emptyText: string;
  onGridDragOver?: (e: React.DragEvent) => void;
  children: ReactNode;
}

/**
 * Klasör görünümü: tıklanan kutucuktan büyüyerek tüm çalışma alanını kaplar.
 * Animasyon `clip-path: inset(...)` ile yapılır: içerik hep son boyutunda durur, yalnızca görünen pencere
 * kutucuğun konumundan tam ekrana genişler (yeniden düzen hesabı yok, akıcı).
 */
export function FolderView({ kind, count, onClose, onAdd, toolbar, search, gridRef, emptyText, onGridDragOver, children }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const closingRef = useRef(false);
  const meta = KIND_META[kind];
  const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Kutucuğun, tam ekran katmanına göre konumu */
  const tileClip = useCallback((): string => {
    const root = rootRef.current;
    const tile = document.querySelector(`[data-folder="${kind}"]`);
    if (!root || !tile) return "inset(50% 50% 50% 50% round 18px)";
    const r = root.getBoundingClientRect();
    const t = tile.getBoundingClientRect();
    return `inset(${t.top - r.top}px ${r.right - t.right}px ${r.bottom - t.bottom}px ${t.left - r.left}px round 18px)`;
  }, [kind]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (reduced) {
      root.style.clipPath = OPEN_CLIP;
      setOpen(true);
      return;
    }
    root.style.transition = "none";
    root.style.clipPath = tileClip();
    void root.offsetHeight; // başlangıç karesini çizmeye zorla
    root.style.transition = `clip-path ${DURATION_MS}ms cubic-bezier(0.22, 0.9, 0.25, 1)`;
    const raf = requestAnimationFrame(() => {
      root.style.clipPath = OPEN_CLIP;
      setOpen(true);
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setOpen(false);
    const root = rootRef.current;
    if (!root || reduced) {
      onClose();
      return;
    }
    root.style.clipPath = tileClip();
    window.setTimeout(onClose, DURATION_MS);
  }, [onClose, reduced, tileClip]);

  // Esc: yazı alanındayken yalnızca alandan çıkar; açık pencere varsa onu bozma
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return;
      if (document.querySelector(".modal-overlay, .alarm-overlay, .dropdown-item")) return; // açık pencere/menü kendi Esc'ini yönetir
      close();
    };
    // Yakalama aşaması: menü/pencere kendi Esc'ini işleyip DOM'dan kalkmadan önce kontrol edilir
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  return (
    <div ref={rootRef} className={`folder-view kind-${kind} ${open ? "is-open" : ""}`} role="dialog" aria-label={meta.title}>
      <div className="folder-inner">
        <header className="folder-header">
          <button className="folder-back" onClick={close} title="Ana ekrana dön (Esc)">
            ← Geri
          </button>
          <h2 className="folder-title">
            <span aria-hidden>{meta.icon}</span> {meta.title}
          </h2>
          <span className="count-pill">{count}</span>
          <span className="folder-spacer" />
          {search}
          <button className="folder-add" onClick={onAdd} title={`${meta.add} (${meta.shortcut})`}>
            + {meta.add}
          </button>
        </header>
        {toolbar}
        <div className="folder-scroll" onDragOver={onGridDragOver}>
          <div className="folder-grid" ref={gridRef}>
            {children}
          </div>
          {count === 0 && <div className="empty-hint folder-empty">{emptyText}</div>}
        </div>
      </div>
    </div>
  );
}
