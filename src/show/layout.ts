/** Where the words go on a step, and where the hall is left clear for what they point at. Sizes are design units:
 *  one unit is one pixel on a 1080-high screen. */
export const SIDE_WIDTH = 560;
export const SIDE_MAX = 1 / 3;
export const BOTTOM_HEIGHT = 240;
export const BOTTOM_MAX = 1 / 4;
export const EDGE = 40;
export const TOP = 104;
export const FOOT = 76;
export const GAP = 40;

export type Side = 'left' | 'right' | 'bottom' | 'none';
export interface Rect { x: number; y: number; w: number; h: number }
export interface Regions { panel: Rect | null; clear: Rect; unit: number }

export const unit = (W: number, H: number): number => Math.min(H / 1080, W / 1500);

export function regions(side: Side, W: number, H: number): Regions {
  const u = unit(W, H), e = EDGE * u, top = TOP * u, foot = H - FOOT * u, gap = GAP * u;
  if (side === 'left' || side === 'right') {
    const w = Math.min(SIDE_WIDTH * u, W * SIDE_MAX - e);
    const panel = { x: side === 'left' ? e : W - e - w, y: top, w, h: foot - top };
    const cx = side === 'left' ? panel.x + w + gap : e;
    return { panel, clear: { x: cx, y: top, w: W - e - w - gap - e, h: foot - top }, unit: u };
  }
  if (side === 'bottom') {
    const h = Math.min(BOTTOM_HEIGHT * u, H * BOTTOM_MAX);
    const panel = { x: e, y: foot - h, w: W - 2 * e, h };
    return { panel, clear: { x: e, y: top, w: W - 2 * e, h: panel.y - gap - top }, unit: u };
  }
  return { panel: null, clear: { x: 0, y: 0, w: W, h: H }, unit: u };
}

/** the clear region's shape on the screen the shots were set on, so a narrower screen widens the lens, never crops */
export const reference = (side: Side): number => { const c = regions(side, 1920, 1080).clear; return c.w / c.h; };

/** the largest rectangle of this shape inside `r`, in its middle */
export function fit(r: Rect, aspect: number, inset = 0): Rect {
  const w0 = r.w - 2 * inset, h0 = r.h - 2 * inset;
  const w = Math.min(w0, h0 * aspect), h = w / aspect;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

export const overlaps = (a: Rect, b: Rect, slack = 0): boolean =>
  a.x + slack < b.x + b.w && b.x + slack < a.x + a.w && a.y + slack < b.y + b.h && b.y + slack < a.y + a.h;

/** does the segment from (x1, y1) to (x2, y2) pass through the rectangle */
export function crosses(x1: number, y1: number, x2: number, y2: number, r: Rect): boolean {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - r.x], [dx, r.x + r.w - x1], [-dy, y1 - r.y], [dy, r.y + r.h - y1]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t0 < t1;
}
