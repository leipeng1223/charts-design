import type { Config } from "../types";

// CSS pixels. Geometry may grow much faster than type on expanded canvases.
export const chartTypeSizes = {
  tick:    { min: 11, base: 13, max: 16 },
  radar:   { min: 12, base: 13, max: 16 },
  title:   { min: 12, base: 14, max: 17 },
  legend:  { min: 12, base: 13, max: 16 },
  label:   { min: 10, base: 11, max: 14 },
  tooltip: { min: 12, base: 13, max: 16 },
  gauge:   { min: 24, base: 28, max: 36 },
} as const;

type Role = keyof typeof chartTypeSizes;
const items = (value: Config | Config[] | undefined): Config[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];

// Apply to the working copy before measuring labels, legends and tick spacing.
export function fitTypography(option: Config, width: number, height: number) {
  const ratio = Math.min(width / 640, height / 304);
  const scale = 1 + 0.35 * (ratio - 1);
  function style(role: Role, original?: Config, floor = 0, ceiling = Infinity) {
    const { min, base, max } = chartTypeSizes[role];
    const explicit = original?.fontSize;
    const size = Number.isFinite(explicit) ? explicit : Math.round(base * scale);
    return { ...original, fontSize: Math.max(min, floor, Math.min(max, ceiling, size)) };
  }

  // Use the smallest tick as the label ceiling and the largest as the
  // legend floor. This also handles different font overrides on dual axes.
  const axes = [...items(option.xAxis), ...items(option.yAxis)];
  const ticks: number[] = [];
  for (const axis of axes) {
    axis.axisLabel = style("tick", axis.axisLabel);
    ticks.push(axis.axisLabel.fontSize);
  }
  for (const radar of items(option.radar)) {
    radar.axisName = style("radar", radar.axisName);
    ticks.push(radar.axisName.fontSize);
  }
  const legendFloor = Math.max(0, ...ticks);
  let titleFloor = legendFloor;
  let labelCeiling = Math.min(...ticks);
  for (const legend of items(option.legend)) {
    legend.textStyle = style("legend", legend.textStyle, legendFloor);
    legend.pageTextStyle = style("legend", legend.pageTextStyle, legendFloor);
    titleFloor = Math.max(titleFloor, legend.textStyle.fontSize, legend.pageTextStyle.fontSize);
    labelCeiling = Math.min(labelCeiling, legend.textStyle.fontSize, legend.pageTextStyle.fontSize);
  }
  for (const axis of axes)
    axis.nameTextStyle = style("title", axis.nameTextStyle, titleFloor);
  const labelStyle = (original?: Config) => style("label", original, 0, labelCeiling);
  option.textStyle = labelStyle(option.textStyle);
  for (const tooltip of items(option.tooltip)) tooltip.textStyle = style("tooltip", tooltip.textStyle);
  for (const series of items(option.series)) {
    if (series.type === "gauge") {
      series.title = style("title", series.title);
      series.detail = style("gauge", series.detail);
    }
    for (const target of [series, series.markLine, series.markPoint, series.markArea]) {
      if (!target) continue;
      if (target.label) target.label = labelStyle(target.label);
      if (!Array.isArray(target.data)) continue;
      for (const item of target.data) {
        if (item?.label && typeof item.label === "object")
          item.label = labelStyle(item.label);
      }
    }
  }
}
