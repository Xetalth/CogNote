/**
 * Alt not grafiği için küçük bir kuvvet-yönlendirmeli yerleşim motoru (Obsidian'ın grafik görünümü gibi):
 *  - her düğüm diğerlerini iter (itme),
 *  - bağlı düğümler bir yayla birbirine çekilir (yay),
 *  - hepsi merkeze hafifçe çekilir (çekim) ki dağılıp gitmesinler.
 * Dış bağımlılık yok; her `stepGraph` çağrısı bir animasyon karesidir.
 */

export interface GraphNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Yarıçap (görsel boyut; çarpışma mesafesinde de kullanılır) */
  r: number;
  /** Sürüklenirken sabitlenen konum; null/undefined ise serbest */
  fx?: number | null;
  fy?: number | null;
}

export interface GraphLink {
  source: string;
  target: string;
}

const REPULSION = 5200;
const LINK_LENGTH = 120;
const LINK_STRENGTH = 0.035;
const GRAVITY = 0.012;
const DAMPING = 0.82;

/** Tek simülasyon adımı. `alpha` 1'den 0'a soğur; küçüldükçe hareket yavaşlar. Toplam hareket enerjisini döndürür. */
export function stepGraph(nodes: GraphNode[], links: GraphLink[], cx: number, cy: number, alpha: number): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // İtme: her çift düğüm birbirini iter
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 1) {
        // üst üste binmişler: rastgele ayır
        dx = Math.random() - 0.5;
        dy = Math.random() - 0.5;
        d2 = dx * dx + dy * dy + 0.01;
      }
      const d = Math.sqrt(d2);
      const minD = a.r + b.r + 14;
      const force = (REPULSION / Math.max(d2, minD * minD)) * alpha;
      const fx = (dx / d) * force;
      const fy = (dy / d) * force;
      a.vx -= fx;
      a.vy -= fy;
      b.vx += fx;
      b.vy += fy;
    }
  }

  // Yay: bağlı düğümler ideal uzaklığa gelmeye çalışır
  for (const l of links) {
    const a = byId.get(l.source);
    const b = byId.get(l.target);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const pull = (d - LINK_LENGTH) * LINK_STRENGTH * alpha;
    const fx = (dx / d) * pull;
    const fy = (dy / d) * pull;
    a.vx += fx;
    a.vy += fy;
    b.vx -= fx;
    b.vy -= fy;
  }

  // Çekim + hız uygulama
  let energy = 0;
  for (const n of nodes) {
    if (n.fx != null && n.fy != null) {
      n.x = n.fx;
      n.y = n.fy;
      n.vx = 0;
      n.vy = 0;
      continue;
    }
    n.vx += (cx - n.x) * GRAVITY * alpha;
    n.vy += (cy - n.y) * GRAVITY * alpha;
    n.vx *= DAMPING;
    n.vy *= DAMPING;
    n.x += n.vx;
    n.y += n.vy;
    energy += n.vx * n.vx + n.vy * n.vy;
  }
  return energy;
}
