export const INK = {
  surface: "#fcfcfb",
  primary: "#0b0b0b",
  secondary: "#52514e",
  muted: "#898781",
  grid: "#e1e0d9",
  axis: "#c3c2b7",
} as const;

export const SIZE_COLORS = ["#86b6ef", "#2a78d6", "#104281"] as const;
export const SERIES_COLORS = ["#2a78d6", "#eb6834", "#1baf7a"] as const;

const FONT = "font-family=\"Inter, Segoe UI, Roboto, Helvetica, Arial, sans-serif\"";

export interface Series {
  name: string;
  color: string;
}

export interface BarValue {
  median: number;
  p95?: number;
  label?: string;
}

export interface BarGroup {
  label: string;
  values: (BarValue | null)[];
}

function escape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * power) return step * power;
  return 10 * power;
}

function format(value: number): string {
  if (value >= 100) return value.toFixed(0);
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

function header(width: number, height: number, title: string, subtitle: string): string[] {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${FONT}>`,
    `<title>${escape(title)}</title>`,
    `<rect width="${width}" height="${height}" fill="${INK.surface}"/>`,
    `<text x="24" y="32" font-size="17" font-weight="600" fill="${INK.primary}">${escape(title)}</text>`,
    `<text x="24" y="52" font-size="12" fill="${INK.secondary}">${escape(subtitle)}</text>`,
  ];
}

function legend(series: readonly Series[], x: number, y: number): string[] {
  if (series.length < 2) return [];
  const parts: string[] = [];
  let cursor = x;
  for (const item of series) {
    parts.push(`<rect x="${cursor}" y="${y - 9}" width="12" height="12" rx="3" fill="${item.color}"/>`);
    parts.push(`<text x="${cursor + 18}" y="${y + 1}" font-size="12" fill="${INK.secondary}">${escape(item.name)}</text>`);
    cursor += 30 + item.name.length * 6.6;
  }
  return parts;
}

export function barChart(options: {
  title: string;
  subtitle: string;
  footnote: string;
  unit: string;
  series: readonly Series[];
  groups: readonly BarGroup[];
  showP95?: boolean;
}): string {
  const { series, groups } = options;
  const width = 820;
  const labelWidth = 300;
  const plotLeft = 24 + labelWidth;
  const plotWidth = width - plotLeft - 110;
  const barHeight = 14;
  const gap = 2;
  const groupGap = 14;
  const top = series.length >= 2 ? 92 : 76;
  const groupHeight = series.length * (barHeight + gap) - gap;
  const plotHeight = groups.length * (groupHeight + groupGap) - groupGap;
  const height = top + plotHeight + 70;
  const max = niceMax(
    Math.max(...groups.flatMap((group) => group.values.map((value) => (value ? Math.max(value.median, value.p95 ?? 0) : 0)))),
  );
  const scale = (value: number) => (value / max) * plotWidth;

  const parts = header(width, height, options.title, options.subtitle);
  parts.push(...legend(series, 24, 76));
  for (let tick = 0; tick <= 4; tick += 1) {
    const value = (max / 4) * tick;
    const x = plotLeft + scale(value);
    parts.push(`<line x1="${x}" y1="${top - 6}" x2="${x}" y2="${top + plotHeight + 4}" stroke="${tick === 0 ? INK.axis : INK.grid}" stroke-width="1"/>`);
    parts.push(`<text x="${x}" y="${top + plotHeight + 20}" font-size="11" fill="${INK.muted}" text-anchor="middle">${format(value)}</text>`);
  }
  parts.push(`<text x="${plotLeft + plotWidth / 2}" y="${top + plotHeight + 38}" font-size="11" fill="${INK.muted}" text-anchor="middle">${escape(options.unit)}</text>`);

  groups.forEach((group, groupIndex) => {
    const groupTop = top + groupIndex * (groupHeight + groupGap);
    parts.push(
      `<text x="${plotLeft - 12}" y="${groupTop + groupHeight / 2 + 4}" font-size="12" fill="${INK.primary}" text-anchor="end">${escape(group.label)}</text>`,
    );
    group.values.forEach((value, seriesIndex) => {
      if (!value) return;
      const y = groupTop + seriesIndex * (barHeight + gap);
      const w = Math.max(2, scale(value.median));
      const r = Math.min(4, w / 2);
      parts.push(
        `<path d="M${plotLeft},${y} H${plotLeft + w - r} Q${plotLeft + w},${y} ${plotLeft + w},${y + r} V${y + barHeight - r} Q${plotLeft + w},${y + barHeight} ${plotLeft + w - r},${y + barHeight} H${plotLeft} Z" fill="${series[seriesIndex].color}"/>`,
      );
      let labelX = plotLeft + w + 6;
      if (options.showP95 !== false && value.p95 !== undefined && value.p95 > value.median) {
        const x2 = plotLeft + scale(value.p95);
        const mid = y + barHeight / 2;
        parts.push(`<line x1="${plotLeft + w}" y1="${mid}" x2="${x2}" y2="${mid}" stroke="${INK.secondary}" stroke-width="1.5"/>`);
        parts.push(`<line x1="${x2}" y1="${mid - 4}" x2="${x2}" y2="${mid + 4}" stroke="${INK.secondary}" stroke-width="1.5"/>`);
        labelX = x2 + 6;
      }
      parts.push(
        `<text x="${labelX}" y="${y + barHeight - 3}" font-size="11" fill="${INK.secondary}">${escape(value.label ?? format(value.median))}</text>`,
      );
    });
  });

  parts.push(`<text x="24" y="${height - 14}" font-size="11" fill="${INK.muted}">${escape(options.footnote)}</text>`);
  parts.push("</svg>");
  return parts.join("\n");
}

export function logLineChart(options: {
  title: string;
  subtitle: string;
  footnote: string;
  unit: string;
  xLabels: readonly string[];
  series: readonly (Series & { values: (number | null)[] })[];
}): string {
  const width = 820;
  const height = 460;
  const left = 80;
  const right = 190;
  const top = options.series.length >= 2 ? 96 : 76;
  const bottom = 80;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const all = options.series.flatMap((item) => item.values.filter((value): value is number => value !== null && value > 0));
  const minExp = Math.floor(Math.log10(Math.min(...all)));
  const maxExp = Math.ceil(Math.log10(Math.max(...all)));
  const y = (value: number) => top + plotHeight - ((Math.log10(value) - minExp) / Math.max(1, maxExp - minExp)) * plotHeight;
  const x = (index: number) => left + (options.xLabels.length === 1 ? plotWidth / 2 : (index / (options.xLabels.length - 1)) * plotWidth);

  const parts = header(width, height, options.title, options.subtitle);
  parts.push(...legend(options.series, 24, 78));
  for (let exp = minExp; exp <= maxExp; exp += 1) {
    const value = 10 ** exp;
    parts.push(`<line x1="${left}" y1="${y(value)}" x2="${left + plotWidth}" y2="${y(value)}" stroke="${exp === minExp ? INK.axis : INK.grid}" stroke-width="1"/>`);
    parts.push(`<text x="${left - 10}" y="${y(value) + 4}" font-size="11" fill="${INK.muted}" text-anchor="end">${value >= 1 ? value.toLocaleString("en-US") : String(value)}</text>`);
  }
  options.xLabels.forEach((label, index) => {
    parts.push(`<text x="${x(index)}" y="${top + plotHeight + 22}" font-size="11" fill="${INK.muted}" text-anchor="middle">${escape(label)}</text>`);
  });
  parts.push(`<text x="${left + plotWidth / 2}" y="${top + plotHeight + 44}" font-size="11" fill="${INK.muted}" text-anchor="middle">Tasks in the group (log scale)</text>`);
  parts.push(`<text x="20" y="${top + plotHeight / 2}" font-size="11" fill="${INK.muted}" transform="rotate(-90 20 ${top + plotHeight / 2})" text-anchor="middle">${escape(options.unit)}</text>`);

  const endLabels: { x: number; y: number; text: string }[] = [];
  for (const item of options.series) {
    const points = item.values
      .map((value, index) => (value === null || value <= 0 ? null : [x(index), y(value)] as const))
      .filter((point): point is readonly [number, number] => point !== null);
    if (points.length === 0) continue;
    parts.push(`<polyline points="${points.map(([px, py]) => `${px},${py}`).join(" ")}" fill="none" stroke="${item.color}" stroke-width="2" stroke-linejoin="round"/>`);
    for (const [px, py] of points) {
      parts.push(`<circle cx="${px}" cy="${py}" r="4.5" fill="${item.color}" stroke="${INK.surface}" stroke-width="2"/>`);
    }
    const [lastX, lastY] = points[points.length - 1];
    const lastValue = item.values.filter((value): value is number => value !== null).at(-1) ?? 0;
    endLabels.push({ x: lastX + 10, y: lastY + 4, text: `${item.name} · ${format(lastValue)} ms` });
  }
  endLabels.sort((a, b) => a.y - b.y);
  for (let index = 1; index < endLabels.length; index += 1) {
    endLabels[index].y = Math.max(endLabels[index].y, endLabels[index - 1].y + 14);
  }
  for (const label of endLabels) {
    parts.push(`<text x="${label.x}" y="${label.y}" font-size="11" fill="${INK.secondary}">${escape(label.text)}</text>`);
  }
  parts.push(`<text x="24" y="${height - 14}" font-size="11" fill="${INK.muted}">${escape(options.footnote)}</text>`);
  parts.push("</svg>");
  return parts.join("\n");
}
