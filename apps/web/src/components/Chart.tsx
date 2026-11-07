import { useMemo, useRef, useState } from 'react';
import { fmtUSD0, fmtUSD } from '@/lib/format';

interface Point { date: string; revenueUSD: number; profitUSD: number; orders: number }

/**
 * One line chart, revenue in blue and profit in amber, on a muted mono grid.
 * Crosshair + tooltip on hover. Pure SVG, no library.
 */
export function RevenueChart({ data }: { data: Point[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000, H = 300, PL = 56, PR = 12, PT = 16, PB = 28;
  const { xs, revPath, profitPath, areaPath, yTicks, xLabels, max } = useMemo(() => {
    const n = data.length;
    const max = Math.max(10, ...data.map(d => d.revenueUSD)) * 1.12;
    const x = (i: number) => PL + (n <= 1 ? 0 : (i / (n - 1)) * (W - PL - PR));
    const y = (v: number) => PT + (1 - v / max) * (H - PT - PB);
    const pathOf = (key: 'revenueUSD' | 'profitUSD') => {
      const pts = data.map((d, i) => [x(i), y(d[key])] as const);
      if (pts.length < 3) return pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
      // Monotone cubic: smooth without overshooting below zero or above a peak.
      const n = pts.length, dx = pts[1]![0] - pts[0]![0];
      const slopes = pts.map((_, i) => i === 0 ? (pts[1]![1] - pts[0]![1]) / dx : i === n - 1 ? (pts[n - 1]![1] - pts[n - 2]![1]) / dx : (pts[i + 1]![1] - pts[i - 1]![1]) / (2 * dx));
      for (let i = 0; i < n - 1; i++) { const d1 = (pts[i + 1]![1] - pts[i]![1]) / dx; if (d1 === 0) { slopes[i] = 0; slopes[i + 1] = 0; } else { const a = slopes[i]! / d1, b = slopes[i + 1]! / d1; const h = a * a + b * b; if (h > 9) { const t = 3 / Math.sqrt(h); slopes[i] = t * a * d1; slopes[i + 1] = t * b * d1; } } }
      let s = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`;
      for (let i = 0; i < n - 1; i++) { const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!; s += ` C${(x0 + dx / 3).toFixed(1)},${(y0 + (slopes[i]! * dx) / 3).toFixed(1)} ${(x1 - dx / 3).toFixed(1)},${(y1 - (slopes[i + 1]! * dx) / 3).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`; }
      return s;
    };
    const revPath = pathOf('revenueUSD');
    const areaPath = n ? `${revPath} L${x(n - 1).toFixed(1)},${(H - PB).toFixed(1)} L${x(0).toFixed(1)},${(H - PB).toFixed(1)} Z` : '';
    const steps = 4;
    const yTicks = Array.from({ length: steps + 1 }, (_, i) => ({ v: (max / steps) * i, y: y((max / steps) * i) }));
    const every = Math.max(1, Math.ceil(n / 8));
    const xLabels = data.map((d, i) => ({ i, x: x(i), label: new Date(d.date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) })).filter((_, i) => i % every === 0 || (i === n - 1 && (n - 1) % every >= every / 2));
    return { xs: data.map((_, i) => x(i)), revPath, profitPath: pathOf('profitUSD'), areaPath, yTicks, xLabels, max, y };
  }, [data]);
  const yOf = (v: number) => PT + (1 - v / max) * (H - PT - PB);

  const onMove = (e: React.MouseEvent) => {
    const box = ref.current?.getBoundingClientRect(); if (!box || !data.length) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0; for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i]! - px) < Math.abs(xs[best]! - px)) best = i;
    setHover(best);
  };
  const h = hover !== null ? data[hover] : null;
  return (
    <div className="chart" ref={ref} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Günlük ciro ve kâr">
        {yTicks.map(t => (
          <g key={t.v}>
            <line className="grid-line" x1={PL} x2={W - PR} y1={t.y} y2={t.y} />
            <text className="axis-text" x={PL - 8} y={t.y + 4} textAnchor="end">{fmtUSD0(t.v)}</text>
          </g>
        ))}
        {xLabels.map(l => <text key={l.i} className="axis-text" x={l.x} y={H - 8} textAnchor="middle">{l.label}</text>)}
        <path className="area-rev" d={areaPath} />
        <path className="line-rev" d={revPath} vectorEffect="non-scaling-stroke" />
        <path className="line-profit" d={profitPath} vectorEffect="non-scaling-stroke" />
        {h && hover !== null && (
          <g>
            <line className="crosshair" x1={xs[hover]} x2={xs[hover]} y1={PT} y2={H - PB} />
            <circle className="marker" cx={xs[hover]} cy={yOf(h.revenueUSD)} r={5} fill="var(--series-1)" />
            <circle className="marker" cx={xs[hover]} cy={yOf(h.profitUSD)} r={5} fill="var(--series-profit)" />
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <div className="tip" style={{ left: `${(xs[hover]! / W) * 100}%`, top: `${(yOf(h.revenueUSD) / H) * 100}%` }}>
          <div className="row"><span className="sec">{new Date(h.date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })}</span><span className="muted mono">{h.orders} sipariş</span></div>
          <div className="row"><span><i className="sw" style={{ background: 'var(--series-1)' }} />Ciro</span><span className="mono">{fmtUSD(h.revenueUSD)}</span></div>
          <div className="row"><span><i className="sw" style={{ background: 'var(--series-profit)' }} />Kâr</span><span className="mono">{fmtUSD(h.profitUSD)}</span></div>
        </div>
      )}
    </div>
  );
}
