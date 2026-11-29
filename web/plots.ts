import type { Marginal } from './engine.js';

export const palette = ['#324a86', '#963e71', '#007568', '#9c540a', '#5643a3'];

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function fixed(x: number, n = 2) {
  return x.toFixed(n);
}

export function signed(x: number) {
  return `${x >= 0 ? '+' : '−'}${fixed(Math.abs(x))}`;
}

function svg(title: string, w: number, h: number, body: string) {
  return `<svg class="plot" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(title)}">${body}</svg>`;
}

function axes(left: string, center: string, right: string) {
  return `<div class="plot-axis" aria-hidden="true"><span>${left}</span><span>${center}</span><span>${right}</span></div>`;
}

export function histogram(data: Marginal, title: string, min: number, max: number, compact = false) {
  const w = 290, h = compact ? 40 : 82;
  const base = h - 2;
  const step = w / data.bins.length;
  const peak = Math.max(...data.bins) || 1;
  const x = (v: number) => Math.max(0, Math.min(w, (v - min) * w / (max - min)));
  const bars = data.bins.map((p, i) => {
    const y = (p / peak) * (base - 5);
    return `<rect x="${fixed(i * step + 1)}" y="${fixed(base - y)}" width="${fixed(step - 2)}"
      height="${fixed(y)}" fill="#28796f"/>`;
  }).join('');
  return `<div class="posterior-plot">${svg(title, w, h, `
    <rect x="${fixed(x(data.low))}" width="${fixed(x(data.high) - x(data.low))}" height="${base}" fill="#b3ddd0"/>
    ${bars}<path d="M0 ${base}H${w} M${fixed(x(data.mean))} 0V${base}" stroke="#141414" stroke-width="2"/>`)}
    ${compact ? '' : axes(String(min), String((min + max) / 2), String(max))}</div>`;
}

export function marginals(dimensions: string[], data: Marginal[]) {
  return `<div class="marginals">${data.map((m, i) => `<article class="marginal">
    <h3>${escapeHtml(dimensions[i])}</h3>
    ${histogram(m, `Posterior distribution for ${dimensions[i]}`, -3, 3, true)}
    <p>Mean <strong>${signed(m.mean)}</strong> · 90% [${signed(m.low)}, ${signed(m.high)}]</p>
    </article>`).join('')}</div>`;
}

export function traces(series: number[][], title: string, ranges: [number, number], labels: [string, string, string]) {
  const w = 560, h = 153, left = 39, right = w - 3, top = 12, bottom = h - 7;
  const [lo, hi] = ranges;
  const y = (value: number) => bottom - (value - lo) * (bottom - top) / (hi - lo);
  const grid = Array.from({ length: 4 }, (_, i) => {
    const value = lo + i * (hi - lo) / 3;
    return `<path d="M${left} ${y(value)}H${right}" stroke="#8f8d80" stroke-dasharray="3 3"/>
      <text x="1" y="${y(value) + 4}" font-size="12" fill="#141414">${fixed(value, 2)}</text>`;
  }).join('');
  const lines = series.map((trace, i) => {
    if (trace.length === 1)
      return `<circle cx="${left}" cy="${y(trace[0])}" r="4" fill="${palette[i]}"/>`;
    const step = (right - left) / Math.max(1, trace.length - 1);
    const path = trace.map((v, j) => `${fixed(left + j * step)},${fixed(y(v))}`).join(' ');
    return `<polyline points="${path}" fill="none" stroke="${palette[i]}" stroke-width="2.5"
      ${i ? `stroke-dasharray="${3 + i} ${1 + i}"` : ''}/>`;
  }).join('');
  return `<div>${svg(title, w, h, grid + lines)}${axes(...labels)}</div>`;
}
