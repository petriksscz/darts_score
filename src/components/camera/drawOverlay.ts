import { type Fit, toScreen } from '../../camera/frame';
import { BOARD_MM, SECTOR_DEG, SEGMENT_ORDER, polar } from '../../vision/boardGeometry';
import { type Mat3, type Pt, applyH } from '../../vision/homography';

const RINGS = [BOARD_MM.bull, BOARD_MM.outerBull, BOARD_MM.tripleInner, BOARD_MM.tripleOuter, BOARD_MM.doubleInner, BOARD_MM.doubleOuter];

/** Síť terče (kruhy, dráty, čísla) promítnutá do obrazu přes kalibraci. */
export function drawBoardGrid(ctx: CanvasRenderingContext2D, fit: Fit, boardToImage: Mat3, color: string, alpha = 0.9) {
  const P = (mm: Pt) => toScreen(fit, applyH(boardToImage, mm));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 2;
  for (const r of RINGS) {
    ctx.beginPath();
    for (let a = 0; a <= 360; a += 4) {
      const p = P(polar(a, r));
      if (a === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = i * SECTOR_DEG + SECTOR_DEG / 2;
    const p0 = P(polar(a, BOARD_MM.outerBull));
    const p1 = P(polar(a, BOARD_MM.doubleOuter));
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  SEGMENT_ORDER.forEach((n, i) => {
    const p = P(polar(i * SECTOR_DEG, BOARD_MM.doubleOuter + 14));
    ctx.fillText(String(n), p.x, p.y);
  });
  ctx.restore();
}

/** Kalibrační body (číslované kroužky s křížkem). */
export function drawHandles(ctx: CanvasRenderingContext2D, fit: Fit, points: readonly Pt[], active: number | null) {
  ctx.save();
  points.forEach((pv, i) => {
    const p = toScreen(fit, pv);
    const on = i === active;
    ctx.strokeStyle = on ? '#ffd60a' : '#ffffff';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x - 6, p.y);
    ctx.lineTo(p.x + 6, p.y);
    ctx.moveTo(p.x, p.y - 6);
    ctx.lineTo(p.x, p.y + 6);
    ctx.stroke();
    ctx.fillStyle = on ? '#ffd60a' : '#ffffff';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText(String(i + 1), p.x + 15, p.y - 13);
  });
  ctx.restore();
}

/** Hrany nalezené automatickým zpřesněním (malé tečky). */
export function drawEdges(ctx: CanvasRenderingContext2D, fit: Fit, edges: readonly Pt[]) {
  ctx.save();
  ctx.fillStyle = '#facc15';
  for (const e of edges) {
    const p = toScreen(fit, e);
    ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
  }
  ctx.restore();
}

/** Rozpoznané šipky: osa (hrot → letka), kroužek na hrotu a hodnota. */
export function drawDarts(ctx: CanvasRenderingContext2D, fit: Fit, darts: ReadonlyArray<{ tip: Pt; tail: Pt; label: string; certain: boolean }>) {
  ctx.save();
  darts.forEach((d, i) => {
    if (d.tip.x < 0) return; // ručně přidaná šipka bez polohy
    const p = toScreen(fit, d.tip);
    const q = toScreen(fit, d.tail);
    const c = d.certain ? '#4ade80' : '#facc15';
    ctx.strokeStyle = c;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = c;
    ctx.font = '800 16px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${i + 1}: ${d.label}`, p.x + 11, p.y - 12);
  });
  ctx.restore();
}
