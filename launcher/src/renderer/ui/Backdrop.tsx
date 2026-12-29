import { memo, type ReactNode } from 'react';
import type { Settings } from '../../shared/types';

/** Himmel oben/unten und drei Geländeebenen von fern nach nah. */
const SCENES = {
  dusk: { sky: ['#0d1412', '#1f3a35', '#8a5a2c'], land: ['#1c332e', '#142621', '#0b1311'], glow: '#f2c77a' },
  forest: { sky: ['#0b1512', '#143228', '#2f6b4f'], land: ['#17392c', '#102a20', '#08140f'], glow: '#cfe8d2' },
  ember: { sky: ['#140d0c', '#3a1a16', '#a8452a'], land: ['#34181a', '#241113', '#100809'], glow: '#ffb27a' },
} as const;

const W = 320, H = 180;
/** Gelände aus Blöcken: überlagerte Wellen, auf ganze Blockhöhen gerundet. */
function ridge(base: number, amp: number, block: number, seed: number): string {
  let d = `M0 ${H}`;
  for (let x = 0; x < W; x += block) {
    const n = Math.sin(x * 0.021 + seed) * 0.6 + Math.sin(x * 0.053 + seed * 2.3) * 0.3 + Math.sin(x * 0.13 + seed * 4.1) * 0.1;
    const y = Math.round((base - n * amp) / block) * block;
    d += `V${y}H${x + block}`;
  }
  return `${d}V${H}Z`;
}
const RIDGES = [ridge(118, 26, 4, 1.3), ridge(138, 18, 5, 4.2), ridge(158, 10, 8, 2.1)];
const STARS = Array.from({ length: 46 }, (_, i) => ({ x: (i * 73.7) % W, y: (i * 37.3) % 84, o: 0.25 + ((i * 17) % 10) / 16 }));

export const Backdrop = memo(function Backdrop({ design, scenic }: { design: Settings['design']; scenic: boolean }): ReactNode {
  const { background, backgroundImage } = design;
  if (background === 'plain') return null;
  if (background === 'image') {
    return backgroundImage ? <div className={`backdrop ${scenic ? 'scenic' : ''}`} style={{ backgroundImage: `url("nf://image/${backgroundImage}")` }} /> : null;
  }
  const scene = SCENES[background];
  return <svg className={`backdrop ${scenic ? 'scenic' : ''}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" shapeRendering="crispEdges" aria-hidden="true">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={scene.sky[0]} /><stop offset="0.5" stopColor={scene.sky[1]} /><stop offset="0.85" stopColor={scene.sky[2]} />
    </linearGradient></defs>
    <rect width={W} height={H} fill="url(#sky)" />
    {scenic && STARS.map((s, i) => <rect key={i} className="star" x={s.x} y={s.y} width="0.8" height="0.8" fill="#fff" opacity={s.o} />)}
    {scenic && <g className="moon"><rect x="236" y="22" width="16" height="16" fill={scene.glow} /><rect x="239" y="26" width="4" height="4" fill="#000" opacity="0.12" /><rect x="245" y="31" width="3" height="3" fill="#000" opacity="0.12" /></g>}
    {RIDGES.map((d, i) => <path key={i} className={`ridge ridge-${i}`} d={d} fill={scene.land[i]} />)}
  </svg>;
});
