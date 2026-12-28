import { RefObject, useLayoutEffect, useRef } from "react";

/**
 * Listedeki kartlar yer değiştirince (sürükleme, silme, ekleme) eski konumdan yenisine
 * yumuşakça kayar. "FLIP" tekniği: önce eski konumu hatırla, yeni konumu ölç, farkı
 * anında geri uygula, sonra geçişle sıfırla. Hem tek sütunlu listede hem ızgarada (yatay + dikey) çalışır.
 * Kartlar `data-note-id` taşımalı ve kapsayıcı `position: relative` olmalıdır.
 */
export function useFlip(containerRef: RefObject<HTMLElement | null>) {
  const previous = useRef(new Map<string, { top: number; left: number }>());

  // Her render'dan sonra çalışır (bağımlılık listesi yok): sıralama değişimini yakalamanın yolu bu
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      previous.current = new Map();
      return;
    }
    const next = new Map<string, { top: number; left: number }>();
    container.querySelectorAll<HTMLElement>(":scope > [data-note-id]").forEach((card) => {
      const id = card.dataset.noteId as string;
      const pos = { top: card.offsetTop, left: card.offsetLeft };
      next.set(id, pos);
      const before = previous.current.get(id);
      if (before && (before.top !== pos.top || before.left !== pos.left)) {
        card.style.transition = "none";
        card.style.transform = `translate(${before.left - pos.left}px, ${before.top - pos.top}px)`;
        void card.offsetHeight; // tarayıcıyı başlangıç konumunu çizmeye zorla
        card.style.transition = "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)";
        card.style.transform = "";
      }
    });
    previous.current = next;
  });
}
