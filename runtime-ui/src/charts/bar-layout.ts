import { bandRules, categoryDensity } from "./density";
import type { ECharts } from "echarts";
import type { Config } from "../types";

export function categoryZoom(total: number, count: number, horizontal: boolean) {
  if (total <= count) return [];
  return [
    {
      id: "category-window",
      type: "slider",
      ...(horizontal
        ? { yAxisIndex: 0, right: 8, width: 12 }
        : { xAxisIndex: 0, bottom: 8, height: 12 }),
      startValue: 0,
      endValue: count - 1,
      rangeMode: ["value", "value"],
      minSpan: 0,
      showDetail: false,
      filterMode: "filter",
    },
    {
      id: "category-inside",
      type: "inside",
      ...(horizontal ? { yAxisIndex: 0 } : { xAxisIndex: 0 }),
      startValue: 0,
      endValue: count - 1,
      rangeMode: ["value", "value"],
      minSpan: 0,
    },
  ];
}

// Exclude overlapping comparisons, mirrored panels, histograms and lollipops.
const supported = new Set(["c01", "c02", "c03", "c04", "d02", "fn01", "fn03", "k02", "k04", "m01", "m03", "t06"]);
const presets = new WeakMap<Config, Config>();
export function registerBarLayout(option: Config, config: Config) {
  if (supported.has(config.code)) presets.set(option, config);
}

type Measurement = {
  horizontal: boolean;
  count: number;
  refine: (span: number) => Config | undefined;
};
const measurements = new WeakMap<Config, Measurement>();

// Measure neighboring category centers after ECharts has fitted axis names,
// ticks and legends. A new end tick can change the grid once more.
export function refineCategoryLayout(chart: ECharts, option: Config) {
  const plan = measurements.get(option);
  if (!plan) return;
  measurements.delete(option);
  const finder = plan.horizontal ? { yAxisIndex: 0 } : { xAxisIndex: 0 };
  const measure = () => Math.abs(chart.convertToPixel(finder, 1) - chart.convertToPixel(finder, 0));
  for (let pass = 0; pass < (plan.horizontal ? 1 : 2); pass++) {
    const band = measure();
    if (!Number.isFinite(band) || band <= 0) return;
    const patch = plan.refine(band * plan.count);
    if (!patch) return;
    chart.setOption(patch, { silent: true, replaceMerge: ["dataZoom"] });
  }
}

export function fitBars(
  source: Config, option: Config, width: number, height: number, legendSpace: number,
  refitGrid: () => void,
) {
  const config = presets.get(source);
  if (!config || !option.grid || Array.isArray(option.grid)) return;
  const series: Config[] = [option.series].flat().filter(Boolean);
  const bodies = series.filter(s => s.type === "bar" || s.type === "boxplot");
  if (!bodies.length) return;
  const x = [option.xAxis].flat(), y = [option.yAxis].flat();
  if (!x[0] || !y[0]) return;
  const horizontal = y[0]?.type === "category";
  const axis = horizontal ? y[0] : x[0];
  const total = axis?.data?.length;
  if (!total || axis.type !== "category" || axis.boundaryGap === false) return;
  const lanes = new Set(bodies.map((s, i) => s.stack || i)).size;
  const rules = horizontal ? bandRules.horizontal : bandRules.vertical;
  const overrides = config.echarts ?? {};
  const labels = axis.axisLabel;
  const authored = [overrides[horizontal ? "yAxis" : "xAxis"]].flat()[0]?.axisLabel;
  if (!horizontal && !authored?.rotate) {
    labels.align = "center";
    labels.interval = authored?.interval ?? "auto";
    labels.showMinLabel ??= true;
    labels.showMaxLabel ??= null;
    labels.overflow = "truncate";
    labels.ellipsis = "…";
    labels.width = authored?.width ?? Math.floor(Math.min(labels.fontSize * 6.5, width * 0.4));
    labels.hideOverlap ??= true;
  }
  const automatic = overrides.dataZoom === undefined;
  const boxplot = bodies[0].type === "boxplot";
  for (const body of bodies) {
    if (body.type === "boxplot") body.boxWidth ??= [0, bandRules.maxBox];
    if (body.type === "bar") {
      if (body.barWidth == null) body.barMaxWidth ??= config.encoding?.barWidth ?? rules.maxBody;
      body.barGap ??= bandRules.withinGroup * 100 + "%";
      body.barCategoryGap ??= Math.round(bandRules.betweenGroups * 100) + "%";
    }
    if (body.label?.show && !body.labelLayout) {
      // A narrow last column can leave less than half a label at the edge.
      body.labelLayout = !horizontal && body.label.position === "top"
        ? ({ labelRect }: { labelRect: { x: number; width: number } }) => {
            const half = labelRect.width / 2;
            const center = labelRect.x + half;
            const x = Math.max(half + 2, Math.min(center, width - half - 2));
            return x === center ? { hideOverlap: true } : { x, align: "center", hideOverlap: true };
          }
        : { hideOverlap: true };
    }
  }
  if (!automatic) return;
  const axisSpace = 8 + x[0].axisLabel.fontSize +
    (x[0].name ? x[0].nameTextStyle.fontSize + 10 : 0) +
    (y[0].name ? y[0].nameTextStyle.fontSize + y[0].nameGap : 0);
  const estimate = horizontal ? height - legendSpace - axisSpace - 8 : width - 72 * y.length;
  const density = (span: number) =>
    categoryDensity(span, total, lanes, horizontal, boxplot, config.encoding?.visibleCount);
  const initial = density(estimate);
  if (horizontal && authored?.width == null && !authored?.rotate) {
    labels.width = Math.min(160, Math.floor(width * 0.32));
    labels.overflow = "truncate";
    labels.interval = authored?.interval ?? "auto";
  }
  option.dataZoom = categoryZoom(total, initial, horizontal);
  measurements.set(option, {
    horizontal, count: initial,
    refine(span) {
      const next = density(span);
      if (next === this.count) return;
      this.count = next;
      option.dataZoom = categoryZoom(total, next, horizontal);
      refitGrid();
      return { grid: option.grid, dataZoom: option.dataZoom };
    },
  });
}
