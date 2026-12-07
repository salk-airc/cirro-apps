import { useState } from 'react';
import { formatNumber } from './format';
import type { Compare, GeneRow } from './types';

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
// The same diverging blue <-> red ramp as the DDALAB viewer, with its own dark-mode steps.
const RAMPS = {
  light: { neg: hex('#184f95'), mid: hex('#f0efec'), pos: hex('#b3302f') },
  dark: { neg: hex('#5b9cf0'), mid: hex('#383835'), pos: hex('#f07474') },
};
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as Rgb;
const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;

function diverging(value: number, max: number, theme: 'light' | 'dark'): string {
  const r = RAMPS[theme];
  const t = Math.max(-1, Math.min(1, value / (max || 1)));
  return css(t < 0 ? mix(r.mid, r.neg, -t) : mix(r.mid, r.pos, t));
}

/** Horizontal bars of predicted LFC: the top upregulated genes, then the top downregulated. */
export function LfcBars({ up, down, theme, count = 15 }: { up: GeneRow[]; down: GeneRow[]; theme: 'light' | 'dark'; count?: number }) {
  const rows = [...up.slice(0, count), ...down.slice(0, count).reverse()];
  const max = Math.max(1e-6, ...rows.map((r) => Math.abs(r.lfc ?? 0)));
  const rowH = 18, label = 92, width = 560, half = (width - label) / 2;
  const height = rows.length * rowH + 22;
  const ramp = RAMPS[theme];
  if (!rows.length) return <p className="text-sm text-muted-foreground">No gene changes were predicted.</p>;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="lfc-bars" role="img"
      aria-label={`Predicted log fold change of the ${up.slice(0, count).length} most upregulated and ${down.slice(0, count).length} most downregulated genes`}>
      <line x1={label + half} x2={label + half} y1={0} y2={rows.length * rowH} className="zero" />
      {rows.map((r, i) => {
        const v = r.lfc ?? 0, w = (Math.abs(v) / max) * (half - 4);
        const y = i * rowH;
        return (
          <g key={r.gene + i}>
            <title>{`${r.gene}: LFC ${formatNumber(v, 3)}${r.sd ? ` ± ${formatNumber(r.sd, 2)}` : ''}`}</title>
            <text x={label - 8} y={y + rowH / 2} dominantBaseline="central" textAnchor="end" className="gene">{r.gene}</text>
            <rect x={v >= 0 ? label + half : label + half - w} y={y + 3} width={Math.max(1, w)} height={rowH - 6} rx={2}
              fill={css(v >= 0 ? ramp.pos : ramp.neg)} />
            <text x={v >= 0 ? label + half + w + 4 : label + half - w - 4} y={y + rowH / 2} dominantBaseline="central"
              textAnchor={v >= 0 ? 'start' : 'end'} className="value">{formatNumber(v, 2)}</text>
          </g>
        );
      })}
      <text x={label + half} y={height - 4} textAnchor="middle" className="axis-label">predicted log fold change vs control</text>
    </svg>
  );
}

/** Genes × predictions grid of predicted LFC. Click a column to open that prediction. */
export function CompareHeatmap({ data, theme, selected, onSelect }: {
  data: Compare; theme: 'light' | 'dark'; selected?: string; onSelect: (id: string) => void;
}) {
  const [hover, setHover] = useState<{ g: number; p: number }>();
  const max = Math.max(1e-6, ...data.lfc.flat().map((v) => Math.abs(v ?? 0)));
  const cell = data.predictions.length > 40 ? 8 : 16, rowH = 14, label = 84;
  const width = label + data.predictions.length * cell, height = data.genes.length * rowH;
  const hv = hover ? data.lfc[hover.p]?.[hover.g] : undefined;
  return (
    <div>
      <p className="readout" aria-live="polite">
        {hover ? <>{data.genes[hover.g]} in {data.labels[hover.p]}: <strong>{formatNumber(hv ?? null, 3)}</strong></>
          : 'Hover a cell to read it; click a column to open that prediction.'}
      </p>
      <div className="overflow-x-auto">
        <svg width={width} height={height} role="img" className="compare"
          aria-label={`Predicted LFC of ${data.genes.length} most-changed genes across ${data.predictions.length} predictions`}
          onMouseLeave={() => setHover(undefined)}>
          {data.genes.map((g, gi) => (
            <text key={g} x={label - 6} y={gi * rowH + rowH / 2} dominantBaseline="central" textAnchor="end"
              className={hover?.g === gi ? 'gene active' : 'gene'}>{g}</text>
          ))}
          {data.predictions.map((id, pi) => (
            <g key={id} onClick={() => onSelect(id)} className="cursor-pointer">
              {data.genes.map((_, gi) => {
                const v = data.lfc[pi]?.[gi];
                return (
                  <rect key={gi} x={label + pi * cell} y={gi * rowH} width={cell - 1} height={rowH - 1}
                    fill={v === null || v === undefined ? 'transparent' : diverging(v, max, theme)}
                    onMouseEnter={() => setHover({ g: gi, p: pi })} />
                );
              })}
              {selected === id && <rect x={label + pi * cell - 0.5} y={0} width={cell} height={height} className="selected" />}
            </g>
          ))}
        </svg>
      </div>
      <div className="legend">
        <span>{formatNumber(-max, 2)}</span>
        <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${[-1, -0.5, 0, 0.5, 1].map((t) => diverging(t * max, max, theme)).join(', ')})` }} />
        <span>{formatNumber(max, 2)}</span>
        <span className="text-muted-foreground">predicted LFC, gray is 0</span>
      </div>
    </div>
  );
}
