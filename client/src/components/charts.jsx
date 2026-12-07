import { useMemo, useState } from 'react';

// Small dependency-free SVG charts (keeps the bundle light for 2G/3G users).
// Specs: bars ≤ 24px with 4px rounded data-ends, 2px lines, hairline grid,
// hover tooltip on every mark, selective direct labels, table fallback via title.

const GRID = '#e2ddd1';
const INK = '#6b7280';
const DATA = '#2e6da4';
const TRACK = '#ddd6c6';

function niceMax(v) {
  if (v <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * exp;
}

const compact = (n) => (n >= 100000 ? `${Math.round(n / 1000)}K` : n >= 10000 ? `${(n / 1000).toFixed(0)}K` : n.toLocaleString('en-IN'));

function Tooltip({ tip }) {
  if (!tip) return null;
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md bg-navy px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-lg"
      style={{ left: tip.x, top: tip.y - 8 }}
    >
      {tip.lines.map((l, i) => (
        <div key={i} className={i === 0 ? 'font-semibold' : 'opacity-90'}>
          {l}
        </div>
      ))}
    </div>
  );
}

/**
 * Column chart. data: [{ label, value, track? , tip? }]
 * `track` draws a neutral reference column behind (e.g. billed vs collected).
 */
export function ColumnChart({ data, height = 180, format = (v) => v, labelLast = true, ariaLabel }) {
  const [tip, setTip] = useState(null);
  const width = 560;
  const pad = { l: 44, r: 8, t: 18, b: 24 };
  const max = niceMax(Math.max(1, ...data.map((d) => Math.max(d.value ?? 0, d.track ?? 0))));
  const ih = height - pad.t - pad.b;
  const band = (width - pad.l - pad.r) / Math.max(1, data.length);
  const bw = Math.min(24, band * 0.6);
  const y = (v) => pad.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const roundTop = (x, top, w, h) => {
    const r = Math.min(4, h, w / 2);
    if (h <= 0) return '';
    return `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${top + h} Z`;
  };
  return (
    <div className="relative" onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK}>
              {compact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.l + band * i + band / 2;
          const x = cx - bw / 2;
          const v = d.value ?? 0;
          const show = labelLast && i === data.length - 1 && v > 0;
          return (
            <g key={d.label + i}>
              {d.track !== undefined && d.track > 0 && <path d={roundTop(x, y(d.track), bw, y(0) - y(d.track))} fill={TRACK} />}
              <path d={roundTop(x, y(v), bw, y(0) - y(v))} fill={DATA} />
              {show && (
                <text x={cx} y={y(Math.max(v, d.track ?? 0)) - 5} textAnchor="middle" fontSize="11" fontWeight="600" fill="#13203a">
                  {format(v)}
                </text>
              )}
              <text x={cx} y={height - 6} textAnchor="middle" fontSize="11" fill={INK}>
                {d.label}
              </text>
              <rect
                x={cx - band / 2}
                y={pad.t}
                width={band}
                height={ih}
                fill="transparent"
                onMouseEnter={(e) => {
                  const box = e.currentTarget.ownerSVGElement.getBoundingClientRect();
                  setTip({ x: (cx / width) * box.width, y: (y(Math.max(v, d.track ?? 0)) / height) * box.height, lines: d.tip ?? [d.label, format(v)] });
                }}
              />
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}

/** Single-series line with a soft area wash, end label and crosshair tooltip. data: [{ label, value }] (value in %). */
export function LineChart({ data, height = 170, format = (v) => `${v}%`, min: forcedMin, ariaLabel }) {
  const [hover, setHover] = useState(null);
  const width = 560;
  const pad = { l: 40, r: 40, t: 14, b: 24 };
  const values = data.map((d) => d.value).filter((v) => v !== null && v !== undefined);
  const lo = forcedMin ?? Math.max(0, Math.floor((Math.min(...values, 100) - 5) / 10) * 10);
  const hi = 100;
  const ih = height - pad.t - pad.b;
  const iw = width - pad.l - pad.r;
  const x = (i) => pad.l + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
  const points = useMemo(() => data.map((d, i) => [x(i), y(d.value ?? lo)]), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data.length) return null;
  const path = points.map(([px, py], i) => `${i ? 'L' : 'M'}${px},${py}`).join(' ');
  const area = `${path} L${points.at(-1)[0]},${y(lo)} L${points[0][0]},${y(lo)} Z`;
  const last = points.at(-1);
  const step = Math.ceil(data.length / 7);
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label={ariaLabel}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const mx = ((e.clientX - box.left) / box.width) * width;
          let best = 0;
          points.forEach(([px], i) => {
            if (Math.abs(px - mx) < Math.abs(points[best][0] - mx)) best = i;
          });
          setHover({ i: best, sx: (points[best][0] / width) * box.width, sy: (points[best][1] / height) * box.height });
        }}
      >
        {[lo, (lo + hi) / 2, hi].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK}>
              {t}%
            </text>
          </g>
        ))}
        <path d={area} fill={DATA} opacity="0.1" />
        <path d={path} fill="none" stroke={DATA} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {data.map((d, i) =>
          i % step === 0 || i === data.length - 1 ? (
            <text key={i} x={x(i)} y={height - 6} textAnchor="middle" fontSize="11" fill={INK}>
              {d.label}
            </text>
          ) : null,
        )}
        {hover && <line x1={points[hover.i][0]} x2={points[hover.i][0]} y1={pad.t} y2={y(lo)} stroke="#9ca3af" strokeWidth="1" />}
        <circle cx={last[0]} cy={last[1]} r="4" fill={DATA} stroke="#fbfaf7" strokeWidth="2" />
        <text x={last[0] + 7} y={last[1] + 4} fontSize="11" fontWeight="600" fill="#13203a">
          {format(data.at(-1).value)}
        </text>
        {hover && <circle cx={points[hover.i][0]} cy={points[hover.i][1]} r="5" fill={DATA} stroke="#fbfaf7" strokeWidth="2" />}
      </svg>
      {hover && <Tooltip tip={{ x: hover.sx, y: hover.sy, lines: [data[hover.i].tipLabel ?? data[hover.i].label, format(data[hover.i].value)] }} />}
    </div>
  );
}

/** Horizontal bars for a small categorical breakdown. data: [{ label, value, sub? }] */
export function BarList({ data, format = (v) => v, max: forcedMax }) {
  const max = forcedMax ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.label} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 text-sm" title={`${d.label}: ${format(d.value)}`}>
          <span className="truncate text-muted">{d.label}</span>
          <span className="h-3 overflow-hidden rounded-r bg-sand">
            <span className="block h-full rounded-r" style={{ width: `${(d.value / max) * 100}%`, background: DATA, maxWidth: '100%' }} />
          </span>
          <span className="num w-14 text-right font-semibold text-navy">{format(d.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Legend({ items }) {
  return (
    <div className="flex flex-wrap gap-4 text-xs text-muted">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: it.color === 'track' ? TRACK : DATA }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
