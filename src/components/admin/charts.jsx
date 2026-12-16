import { useId } from "react";

/*
 * Small dependency-free SVG charts. Colours come from the brand tokens so they
 * follow the light/dark theme. Each chart carries a text summary for screen
 * readers and shows an empty state instead of drawing nothing.
 */
export const CHART_COLORS = {
  forest: "var(--color-forest-800)",
  gold: "var(--color-gold-400)",
  clay: "var(--color-clay-400)",
  sage: "var(--color-forest-300)",
  sand: "var(--color-sand-400)",
};

const monthLabel = (ym) => {
  const [y, m] = String(ym).split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "short" });
};

function Empty({ children = "Nothing to chart yet." }) {
  return <p className="rounded-xl border border-dashed border-forest-800/25 px-4 py-10 text-center text-sm text-forest-700">{children}</p>;
}

/** Month series as grouped columns. series = [{ key, label, color }]; data = [{ month, ...keys }]. */
export function ColumnChart({ data, series, height = 220, emptyText }) {
  const uid = useId();
  const total = (data ?? []).reduce((n, d) => n + series.reduce((a, s) => a + (d[s.key] ?? 0), 0), 0);
  if (!data?.length || total === 0) return <Empty>{emptyText}</Empty>;
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key] ?? 0)));
  const nice = max <= 4 ? max : Math.ceil(max / 4) * 4;
  const W = 520, H = height, pl = 30, pb = 24, pt = 8;
  const innerW = W - pl, innerH = H - pb - pt;
  const band = innerW / data.length;
  const barW = Math.min(26, (band * 0.7) / series.length);
  const ticks = [0, 0.5, 1].map((f) => Math.round(nice * f));
  const summary = data.map((d) => `${monthLabel(d.month)}: ${series.map((s) => `${d[s.key] ?? 0} ${s.label.toLowerCase()}`).join(", ")}`).join("; ");
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${uid}-t`} className="h-auto w-full">
        <title id={`${uid}-t`}>{summary}</title>
        {ticks.map((t) => {
          const y = pt + innerH - (t / nice) * innerH;
          return (
            <g key={t}>
              <line x1={pl} x2={W} y1={y} y2={y} stroke="var(--color-forest-800)" strokeOpacity="0.12" />
              <text x={pl - 6} y={y + 4} textAnchor="end" fontSize="11" fill="var(--color-forest-700)">{t}</text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const x0 = pl + i * band + (band - barW * series.length - (series.length - 1) * 3) / 2;
          return (
            <g key={d.month}>
              {series.map((s, j) => {
                const v = d[s.key] ?? 0;
                const h = (v / nice) * innerH;
                return (
                  <rect key={s.key} x={x0 + j * (barW + 3)} y={pt + innerH - h} width={barW} height={Math.max(h, v ? 2 : 0)} rx="4" fill={s.color}>
                    <title>{`${monthLabel(d.month)} · ${s.label}: ${v}`}</title>
                  </rect>
                );
              })}
              <text x={pl + i * band + band / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--color-forest-700)">{monthLabel(d.month)}</text>
            </g>
          );
        })}
      </svg>
      {series.length > 1 && <Legend items={series} />}
    </figure>
  );
}

/** Smooth-ish area/line for a single series. */
export function AreaChart({ data, valueKey = "count", label = "Count", color = CHART_COLORS.forest, height = 200, emptyText }) {
  const uid = useId();
  const total = (data ?? []).reduce((n, d) => n + (d[valueKey] ?? 0), 0);
  if (!data?.length || total === 0) return <Empty>{emptyText}</Empty>;
  const max = Math.max(1, ...data.map((d) => d[valueKey] ?? 0));
  const nice = max <= 4 ? max : Math.ceil(max / 4) * 4;
  const W = 520, H = height, pl = 30, pb = 24, pt = 10, pr = 8;
  const innerW = W - pl - pr, innerH = H - pb - pt;
  const step = data.length > 1 ? innerW / (data.length - 1) : 0;
  const pts = data.map((d, i) => [pl + i * step, pt + innerH - ((d[valueKey] ?? 0) / nice) * innerH]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0]},${pt + innerH} L${pts[0][0]},${pt + innerH} Z`;
  const summary = data.map((d) => `${monthLabel(d.month)}: ${d[valueKey] ?? 0}`).join("; ");
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${uid}-t`} className="h-auto w-full">
        <title id={`${uid}-t`}>{`${label}. ${summary}`}</title>
        <defs>
          <linearGradient id={`${uid}-g`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.28" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => {
          const y = pt + innerH - f * innerH;
          return (
            <g key={f}>
              <line x1={pl} x2={W - pr} y1={y} y2={y} stroke="var(--color-forest-800)" strokeOpacity="0.12" />
              <text x={pl - 6} y={y + 4} textAnchor="end" fontSize="11" fill="var(--color-forest-700)">{Math.round(nice * f)}</text>
            </g>
          );
        })}
        <path d={area} fill={`url(#${uid}-g)`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => (
          <g key={data[i].month}>
            <circle cx={p[0]} cy={p[1]} r="4" fill="var(--color-white)" stroke={color} strokeWidth="2"><title>{`${monthLabel(data[i].month)}: ${data[i][valueKey] ?? 0}`}</title></circle>
            <text x={p[0]} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--color-forest-700)">{monthLabel(data[i].month)}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

/** Donut for a status distribution. items = [{ label, value, color }]. */
export function Donut({ items, centerLabel = "Total", emptyText }) {
  const uid = useId();
  const total = items.reduce((n, i) => n + i.value, 0);
  if (!total) return <Empty>{emptyText}</Empty>;
  const R = 52, C = 2 * Math.PI * R;
  let acc = 0;
  const summary = items.filter((i) => i.value).map((i) => `${i.label}: ${i.value}`).join(", ");
  return (
    <figure className="flex flex-wrap items-center justify-center gap-6">
      <svg viewBox="0 0 140 140" role="img" aria-labelledby={`${uid}-t`} className="h-40 w-40 shrink-0">
        <title id={`${uid}-t`}>{summary}</title>
        <g transform="rotate(-90 70 70)">
          {items.filter((i) => i.value > 0).map((i) => {
            const len = (i.value / total) * C;
            const el = <circle key={i.label} cx="70" cy="70" r={R} fill="none" stroke={i.color} strokeWidth="18" strokeDasharray={`${Math.max(len - 1.5, 0.5)} ${C}`} strokeDashoffset={-acc}><title>{`${i.label}: ${i.value}`}</title></circle>;
            acc += len;
            return el;
          })}
        </g>
        <text x="70" y="68" textAnchor="middle" fontSize="22" fontWeight="800" fill="var(--color-forest-900)">{total}</text>
        <text x="70" y="86" textAnchor="middle" fontSize="10" fill="var(--color-forest-700)">{centerLabel}</text>
      </svg>
      <ul className="space-y-1.5 text-sm">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-2 text-forest-800">
            <span aria-hidden="true" className="inline-block h-3 w-3 rounded-sm" style={{ background: i.color }} />
            <span className="capitalize">{i.label}</span>
            <span className="ml-auto pl-4 font-bold tabular-nums text-forest-900">{i.value}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Horizontal ranked bars. items = [{ label, value }]. */
export function HBars({ items, color = CHART_COLORS.forest, emptyText }) {
  if (!items?.length) return <Empty>{emptyText}</Empty>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ol className="space-y-3">
      {items.map((i) => (
        <li key={i.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold text-forest-900">{i.label}</span>
            <span className="font-bold tabular-nums text-forest-800">{i.value}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-forest-800/10" role="presentation">
            <div className="h-full rounded-full" style={{ width: `${(i.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Legend({ items }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-forest-700">
      {items.map((s) => (
        <li key={s.key ?? s.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}
