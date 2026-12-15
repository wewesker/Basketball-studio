import { memo } from 'react';
import { apply, type Mat } from '../court/geometry';
import type { Prim } from '../scene/build';
import { FLOOR, plankLines } from './floor';
import { FONT_COND, FONT_UI } from './fonts';

const mStr = (m: Mat) => `matrix(${m.a},${m.b},${m.c},${m.d},0,0)`;

function Floor({ rect, m }: { rect: { x0: number; y0: number; x1: number; y1: number }; m: Mat }) {
  const rows = plankLines(rect);
  let d = '';
  for (const r of rows) {
    d += `M${rect.x0} ${r.y}H${rect.x1}`;
    for (const j of r.joints) d += `M${j} ${r.y}v${-0.3}`;
  }
  return (
    <g transform={mStr(m)}>
      <rect x={rect.x0} y={rect.y0} width={rect.x1 - rect.x0} height={rect.y1 - rect.y0} fill={FLOOR.base} />
      <path d={d} stroke={FLOOR.plank} strokeWidth={0.025} fill="none" />
      <rect x={rect.x0} y={rect.y0} width={rect.x1 - rect.x0} height={rect.y1 - rect.y0} fill="url(#bts-sheen)" />
    </g>
  );
}

export const SvgPrims = memo(function SvgPrims({ prims, m }: { prims: Prim[]; m: Mat }) {
  const t = mStr(m);
  return (
    <>
      <defs>
        <radialGradient id="bts-sheen" cx="50%" cy="45%" r="65%">
          <stop offset="0%" stopColor="rgba(255,200,150,0.10)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.18)" />
        </radialGradient>
      </defs>
      {prims.map((p, i) => {
        switch (p.t) {
          case 'floor':
            return <Floor key={i} rect={p.rect} m={m} />;
          case 'path':
            return (
              <path
                key={i}
                transform={t}
                d={p.d}
                fill={p.fill ?? 'none'}
                stroke={p.stroke ?? 'none'}
                strokeWidth={p.w}
                strokeDasharray={p.dash?.join(' ')}
                strokeLinecap={p.cap ?? 'round'}
                strokeLinejoin={p.join ?? 'round'}
                opacity={p.opacity}
                data-id={p.id}
              />
            );
          case 'circle':
            return (
              <circle
                key={i}
                transform={t}
                cx={p.c.x}
                cy={p.c.y}
                r={p.r}
                fill={p.fill ?? 'none'}
                stroke={p.stroke ?? 'none'}
                strokeWidth={p.w}
                opacity={p.opacity}
                data-id={p.id}
              />
            );
          case 'text': {
            const q = apply(m, p.p);
            return (
              <text
                key={i}
                x={q.x}
                y={q.y}
                fontSize={p.size}
                fill={p.color}
                fontWeight={p.weight}
                fontFamily={p.font === 'cond' ? FONT_COND : FONT_UI}
                textAnchor={p.anchor}
                dominantBaseline="central"
                opacity={p.opacity}
                stroke={p.halo}
                strokeWidth={p.halo ? p.size * 0.22 : undefined}
                paintOrder="stroke"
                strokeLinejoin="round"
                style={{ userSelect: 'none' }}
              >
                {p.text}
              </text>
            );
          }
        }
      })}
    </>
  );
});
