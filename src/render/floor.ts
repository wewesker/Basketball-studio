import type { Rect } from '../court/geometry';

export const FLOOR = { base: '#3B2B1F', apron: '#221911', plank: 'rgba(0,0,0,0.10)', grain: 'rgba(255,220,180,0.035)' };

/** Plank seams across the court (planks run along the court length). */
export function plankLines(rect: Rect, spacing = 0.3): { y: number; joints: number[] }[] {
  const rows: { y: number; joints: number[] }[] = [];
  let i = 0;
  for (let y = rect.y0 + spacing; y < rect.y1 - 0.01; y += spacing, i++) {
    // Staggered butt joints, deterministic so export and editor match.
    // Long boards with sparse, staggered butt joints (deterministic so export matches the editor).
    const joints: number[] = [];
    const len = 6.5 + ((i * 37) % 5);
    const offset = ((i * 7919) % 23) / 23;
    for (let x = rect.x0 + offset * len; x < rect.x1; x += len) if (x > rect.x0 + 0.3) joints.push(x);
    rows.push({ y, joints });
  }
  return rows;
}
