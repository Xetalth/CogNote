import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MarkdownView } from "./MarkdownView";
import { GraphLink, GraphNode, stepGraph } from "../services/graphLayout";

export interface ThreadGraphNode {
  id: string;
  label: string;
  /** Doğrudan bağlı alt not sayısı (düğüm boyutunu belirler) */
  childCount: number;
  isRoot: boolean;
  /** Üzerine gelince gösterilen not metni ve tarih */
  text: string;
  meta: string;
}

interface ThreadGraphProps {
  nodes: ThreadGraphNode[];
  links: GraphLink[];
  selectedId: string;
  onSelect: (id: string) => void;
}

const truncate = (text: string, max = 26) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const radiusOf = (n: ThreadGraphNode) => (n.isRoot ? 12 : 6) + Math.min(n.childCount * 1.4, 6);

/**
 * Obsidian tarzı grafik: düğümler birbirini iter, bağlar yay gibi çeker, hepsi canlı hareket eder.
 * Üzerine gelinen düğüm ve bağları parlar, gerisi soluklaşır. Düğümler sürüklenebilir, boş alan
 * sürüklenerek kaydırılır, tekerlekle yakınlaşılır.
 */
export function ThreadGraph({ nodes, links, selectedId, onSelect }: ThreadGraphProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 600, h: 420 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hoverId, setHoverId] = useState<string | null>(null);

  const simNodes = useRef(new Map<string, GraphNode>());
  const nodeEls = useRef(new Map<string, SVGGElement>());
  const linkEls = useRef(new Map<string, SVGLineElement>());
  const alpha = useRef(1);
  const raf = useRef(0);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const viewRef = useRef(view);
  viewRef.current = view;
  const tipRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<string | null>(null);
  const dragging = useRef<{ id: string; moved: boolean } | null>(null);

  const linkKey = (l: GraphLink) => `${l.source}>${l.target}`;
  const structureKey = useMemo(
    () => nodes.map((n) => `${n.id}:${n.childCount}`).join("|") + "#" + links.map(linkKey).join("|"),
    [nodes, links],
  );

  /** Önizleme kartını üzerine gelinen düğümün yanına koyar (düğüm hareket ederken de takip eder) */
  const placeTip = useCallback(() => {
    const tip = tipRef.current;
    const n = hoverRef.current ? simNodes.current.get(hoverRef.current) : undefined;
    if (!tip) return;
    if (!n || dragging.current) {
      tip.style.visibility = "hidden";
      return;
    }
    const v = viewRef.current;
    const { w, h } = sizeRef.current;
    const sx = n.x * v.k + v.x;
    const sy = n.y * v.k + v.y;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = sx + (n.r + 16) * v.k;
    if (left + tw > w - 8) left = sx - (n.r + 16) * v.k - tw;
    const top = Math.min(Math.max(8, sy - th / 2), Math.max(8, h - th - 8));
    tip.style.left = `${Math.max(8, left).toFixed(0)}px`;
    tip.style.top = `${top.toFixed(0)}px`;
    tip.style.visibility = "visible";
  }, []);

  const applyPositions = useCallback(() => {
    simNodes.current.forEach((n, id) => nodeEls.current.get(id)?.setAttribute("transform", `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`));
    for (const l of links) {
      const a = simNodes.current.get(l.source);
      const b = simNodes.current.get(l.target);
      const el = linkEls.current.get(linkKey(l));
      if (a && b && el) {
        el.setAttribute("x1", a.x.toFixed(1));
        el.setAttribute("y1", a.y.toFixed(1));
        el.setAttribute("x2", b.x.toFixed(1));
        el.setAttribute("y2", b.y.toFixed(1));
      }
    }
    placeTip();
  }, [links, placeTip]);

  const linksRef = useRef(links);
  linksRef.current = links;

  /** Animasyon döngüsünü başlatır (zaten çalışıyorsa bir şey yapmaz) */
  const run = useCallback(() => {
    if (raf.current) return;
    const frame = () => {
      const { w, h } = sizeRef.current;
      stepGraph([...simNodes.current.values()], linksRef.current, w / 2, h / 2, alpha.current);
      applyPositions();
      alpha.current = Math.max(0, alpha.current * 0.985);
      if (alpha.current > 0.008 || dragging.current) raf.current = requestAnimationFrame(frame);
      else raf.current = 0;
    };
    raf.current = requestAnimationFrame(frame);
  }, [applyPositions]);

  // Yapı değişince (alt not eklendi/silindi) düğümleri eşitle; mevcutlar yerinde kalır, yeniler ebeveynin yanında doğar
  useLayoutEffect(() => {
    const { w, h } = sizeRef.current;
    const parentOf = new Map(links.map((l) => [l.target, l.source]));
    const map = simNodes.current;
    const ids = new Set(nodes.map((n) => n.id));
    for (const id of [...map.keys()]) if (!ids.has(id)) map.delete(id);
    for (const n of nodes) {
      const existing = map.get(n.id);
      if (existing) {
        existing.r = radiusOf(n);
      } else {
        const parent = map.get(parentOf.get(n.id) ?? "");
        const angle = Math.random() * Math.PI * 2;
        map.set(n.id, {
          id: n.id,
          x: (parent?.x ?? w / 2) + Math.cos(angle) * 30,
          y: (parent?.y ?? h / 2) + Math.sin(angle) * 30,
          vx: 0,
          vy: 0,
          r: radiusOf(n),
        });
      }
    }
    alpha.current = Math.max(alpha.current, 0.7); // düzeni yeniden sallandır
    applyPositions();
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0; // StrictMode (geliştirme) efektleri iki kez çalıştırır; döngü yeniden başlayabilsin
    },
    [],
  );

  // Alanın boyutunu izle
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(200, el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Tekerlekle yakınlaştırma (imlecin altındaki nokta sabit kalır)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setView((v) => {
        const k = Math.min(2.5, Math.max(0.4, v.k * Math.exp(-e.deltaY * 0.0012)));
        const gx = (mx - v.x) / v.k;
        const gy = (my - v.y) / v.k;
        return { k, x: mx - gx * k, y: my - gy * k };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const toGraph = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - (rect?.left ?? 0) - v.x) / v.k, y: (clientY - (rect?.top ?? 0) - v.y) / v.k };
  };

  const startNodeDrag = (e: React.PointerEvent, id: string) => {
    e.stopPropagation();
    dragging.current = { id, moved: false };
    const move = (ev: PointerEvent) => {
      const d = dragging.current;
      const n = simNodes.current.get(id);
      if (!d || !n) return;
      d.moved = true;
      const p = toGraph(ev.clientX, ev.clientY);
      n.fx = p.x;
      n.fy = p.y;
      alpha.current = Math.max(alpha.current, 0.35);
      run();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const d = dragging.current;
      const n = simNodes.current.get(id);
      if (n) {
        n.fx = null;
        n.fy = null;
      }
      dragging.current = null;
      if (d && !d.moved) onSelect(id);
      alpha.current = Math.max(alpha.current, 0.3);
      run();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const startPan = (e: React.PointerEvent) => {
    const start = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
    const move = (ev: PointerEvent) => setView((v) => ({ ...v, x: start.vx + ev.clientX - start.x, y: start.vy + ev.clientY - start.y }));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  useLayoutEffect(() => {
    hoverRef.current = hoverId;
    placeTip();
  }, [hoverId, view, size, placeTip]);

  const hoverNode = hoverId ? nodes.find((n) => n.id === hoverId) : undefined;
  const previewText = hoverNode ? (hoverNode.text.length > 320 ? `${hoverNode.text.slice(0, 320)}…` : hoverNode.text) : "";

  // Üzerine gelinen düğümün komşuları
  const related = useMemo(() => {
    if (!hoverId) return null;
    const set = new Set<string>([hoverId]);
    for (const l of links) {
      if (l.source === hoverId) set.add(l.target);
      if (l.target === hoverId) set.add(l.source);
    }
    return set;
  }, [hoverId, links]);

  return (
    <div className="graph-wrap" ref={wrapRef}>
      <svg ref={svgRef} className="graph-svg" width={size.w} height={size.h} onPointerDown={startPan}>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {links.map((l) => {
            const active = hoverId !== null && (l.source === hoverId || l.target === hoverId);
            return (
              <line
                key={linkKey(l)}
                ref={(el) => {
                  if (el) linkEls.current.set(linkKey(l), el);
                  else linkEls.current.delete(linkKey(l));
                }}
                className={`g-link ${active ? "active" : hoverId ? "dim" : ""}`}
              />
            );
          })}
          {nodes.map((n) => {
            const r = radiusOf(n);
            const cls = [
              "g-node",
              n.isRoot ? "root" : "",
              n.id === selectedId ? "selected" : "",
              hoverId === n.id ? "hover" : "",
              related && !related.has(n.id) ? "dim" : "",
            ].join(" ");
            return (
              <g
                key={n.id}
                ref={(el) => {
                  if (el) nodeEls.current.set(n.id, el);
                  else nodeEls.current.delete(n.id);
                }}
                className={cls}
                onPointerDown={(e) => startNodeDrag(e, n.id)}
                onPointerEnter={() => setHoverId(n.id)}
                onPointerLeave={() => setHoverId((h) => (h === n.id ? null : h))}
              >
                <circle className="g-halo" r={r + 6} />
                <circle className="g-dot" r={r} />
                <text className="g-label" y={r + 13} textAnchor="middle">
                  {truncate(n.label)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="graph-tip" ref={tipRef} style={{ visibility: "hidden" }}>
        {hoverNode && (
          <>
            <div className="graph-tip-head">
              <strong>{hoverNode.isRoot ? "Ana not" : "Alt not"}</strong>
              <span>{hoverNode.meta}</span>
            </div>
            {previewText.trim() ? <MarkdownView className="viewer-markdown graph-tip-body">{previewText}</MarkdownView> : <div className="empty-hint">Boş not</div>}
          </>
        )}
      </div>
      <div className="graph-hint">Sürükle: düğümü taşı · Tekerlek: yakınlaş · Boşluğu sürükle: kaydır</div>
    </div>
  );
}
