// Preserved chart behavior migrated from aefb7e857663a42a6bb426f8b5ba3eca48cb950e.
/* Width-aware presentation fixes applied after every original option builder.
 *
 * The 40 original builders were tuned for wide two-column cards. Layout
 * templates now place charts in 4-, 6-, 8- and 12-column cells and on phones,
 * so each option is adjusted to its actual canvas width. Adjustments only
 * trigger when content would not fit, and never change data or series. */
import { applyEChartsOptions } from "../../shared/echarts-options.mjs";
import { fitTypography } from "./typography";
import { fitBars } from "./bar-layout";

let context: any = null;
export function textWidth(text: any, size: any = 12, weight: any = "normal") {
  const value: any = String(text ?? "");
  if (!context && typeof document !== "undefined")
    context = document.createElement("canvas").getContext("2d");
  if (!context)
    return [...value].reduce(
      (sum: any, ch: any) => sum + (ch.charCodeAt(0) > 255 ? size : size * 0.6),
      0,
    );
  context.font = `${weight} ${size}px Inter, "PingFang SC", "Segoe UI", sans-serif`;
  return context.measureText(value).width;
}
const list: any = (value: any) =>
  value == null ? [] : Array.isArray(value) ? value : [value];
function margin(value: any, width: any, fallback: any) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.endsWith("%"))
    return (width * parseFloat(value)) / 100;
  if (typeof value === "string" && Number.isFinite(Number(value)))
    return Number(value);
  return fallback;
}
function label(value: any) {
  return value && typeof value === "object"
    ? (value.value ?? value.name ?? "")
    : value;
}
export function widthBucket(width: any) {
  return width < 400 ? "xs" : width < 560 ? "sm" : width < 760 ? "md" : "lg";
}
function fitPresentation(option: any, scale: number) {
  for (const axis of [...list(option.xAxis), ...list(option.yAxis)]) {
    axis.axisLabel.hideOverlap ??= true;
    axis.nameGap = (axis.nameGap ?? 15) * scale;
    if (axis.type === "category")
      axis.axisLabel = { width: null, overflow: "none", rotate: 0, ...axis.axisLabel };
  }
  for (const legend of list(option.legend)) {
    legend.type ||= "plain";
    legend.itemWidth = (legend.itemWidth ?? 25) * scale;
    legend.itemHeight = (legend.itemHeight ?? 14) * scale;
    legend.itemGap = (legend.itemGap ?? 10) * scale;
  }
  for (const series of list(option.series)) {
    for (const key of ["barWidth", "barMaxWidth", "barMinWidth"])
      if (typeof series[key] === "number") series[key] = Math.max(1, series[key] * scale);
    if (typeof series.symbolSize === "number")
      series.symbolSize = Math.max(2, series.symbolSize * scale);
    if (typeof series.lineStyle?.width === "number")
      series.lineStyle.width = Math.max(1, series.lineStyle.width * scale);
  }
  for (const grid of list(option.grid)) {
    if (grid.outerBoundsMode === "same") continue;
    for (const side of ["left", "right", "top", "bottom"])
      if (typeof grid[side] === "number") grid[side] *= scale;
  }
}

function legendHeight(option: any, height: number) {
  let space = 0;
  for (const legend of list(option.legend)) {
    if (legend.show === false || legend.orient === "vertical" || legend.bottom != null) continue;
    const top = margin(legend.top, height, 0);
    const padding = legend.padding ?? 5;
    const vertical = Array.isArray(padding)
      ? padding[0] + (padding[2] ?? padding[0]) : 2 * padding;
    const row = Math.max(legend.itemHeight, legend.textStyle.lineHeight ?? legend.textStyle.fontSize,
      legend.type === "scroll" ? legend.pageIconSize ?? 15 : 0);
    space = Math.max(space, top + vertical + row);
  }
  return space;
}

// Only reserve elements outside ECharts' axis bounds. Explicit sides win.
function fitGrid(option: any, width: number, height: number, legend: number) {
  const grid = option.grid;
  if (!grid || grid.outerBoundsMode !== "same" || !option.xAxis || !option.yAxis) return;
  const edge = 4;
  const space = { top: legend, bottom: 0, left: 0, right: 0 };
  for (const slider of list(option.dataZoom)) {
    if (slider.type !== "slider" || slider.show === false) continue;
    if (slider.orient === "vertical" || slider.yAxisIndex != null) {
      space.right = Math.max(space.right, margin(slider.right, width, 0) + margin(slider.width, width, 30) + edge);
    } else {
      const axis = list(option.xAxis)[0];
      // Auto intervals can change after ECharts measures the grid. Bound the
      // safety margin by the width of the centered category text.
      if (slider.id === "category-window" && axis?.type === "category" && axis.axisLabel?.show !== false) {
        const size = axis.axisLabel.fontSize;
        for (const item of axis.data) {
          const overhang = (textWidth(label(item), size) - size) / 2;
          space.right = Math.max(space.right, Math.min(overhang, 2 * size));
          if (space.right >= 2 * size) break;
        }
      }
      space.bottom = Math.max(space.bottom, margin(slider.bottom, height, 0) + margin(slider.height, height, 30) + edge);
    }
  }
  const toolbox = option.toolbox;
  if (toolbox?.show && toolbox.right != null) {
    const padding = typeof toolbox.padding === "number" ? toolbox.padding : 5;
    space.right = Math.max(space.right, margin(toolbox.right, width, 0) + (toolbox.itemSize ?? 15) + 2 * padding);
  }

  const outside = { top: 0, bottom: 0, left: 0, right: 0 };
  for (const series of list(option.series)) {
    const style = series.label;
    if (!style?.show) continue;
    const side: string = style.position;
    const gap = style.distance ?? 5;
    if (side === "top" || side === "bottom") {
      outside[side] = Math.max(outside[side], (style.lineHeight ?? style.fontSize) + gap);
    } else if (side === "left" || side === "right") {
      let longest = 0;
      for (const [dataIndex, data] of (series.data ?? []).entries()) {
        const value = label(data);
        if (value == null) continue;
        const text = typeof style.formatter === "function"
          ? style.formatter({ value, data, dataIndex, seriesName: series.name })
          : String(style.formatter ?? "{c}").replaceAll("{c}", String(value));
        longest = Math.max(longest, textWidth(text, style.fontSize, style.fontWeight));
      }
      outside[side] = Math.max(outside[side], Math.min(width * 0.32, Math.ceil(longest) + gap));
    }
  }
  for (const side of ["top", "bottom", "left", "right"] as const)
    grid[side] ??= edge + space[side] + outside[side];
}

function containAxisNames(option: any) {
  for (const axis of list(option.xAxis)) {
    if (axis.show === false || !axis.name) continue;
    axis.nameLocation = "middle";
    axis.nameTextStyle.textMargin ??= [5, 3];
  }
  // Keep dedicated multi-panel and heatmap geometry.
  for (const grid of list(option.grid)) {
    if (grid.containLabel !== true || !list(option.xAxis).some((axis: any) => axis.name)) continue;
    grid.containLabel = false;
    grid.outerBoundsMode = "same";
    grid.outerBoundsContain = "all";
  }
}

// splitNumber is a target, not an exact tick count. ECharts rounds intervals
// and hides any remaining collisions using the final text bounds.
function fitValueTicks(option: any, width: number, height: number) {
  const grid = option.grid;
  if (!grid || Array.isArray(grid)) return;
  const xs = list(option.xAxis).filter((a: any) => a.show !== false);
  const ys = list(option.yAxis).filter((a: any) => a.show !== false);
  if (!xs.length || !ys.length) return;
  const nameHeight = (a: any) => a.name ? a.nameTextStyle.fontSize + a.nameGap : 0;
  const tickHeight = (a: any) => a.axisLabel.show === false ? 0 :
    (a.axisLabel.lineHeight ?? a.axisLabel.fontSize) + (a.axisLabel.margin ?? 8);
  const vertical = height - margin(grid.top, height, 0) - margin(grid.bottom, height, 0)
    - Math.max(...xs.map((a: any) => tickHeight(a) + nameHeight(a)))
    - Math.max(...ys.map(nameHeight));
  const horizontal = width - margin(grid.left, width, 0) - margin(grid.right, width, 0)
    - Math.max(...ys.map((a: any) => a.type === "category"
      ? margin(a.axisLabel.width, width, 0) : 0));
  function fit(axis: any, span: number, spacing: number) {
    if ((axis.type ?? "value") !== "value" || axis.interval != null ||
        axis.axisLabel.show === false || axis.alignTicks) return;
    axis.splitNumber = Math.min(axis.splitNumber ?? 5, Math.max(2, Math.floor(span / spacing)));
    if (axis.splitNumber <= 2 && span >= spacing) {
      axis.axisLabel.showMinLabel ??= true;
      axis.axisLabel.showMaxLabel ??= true;
    }
  }
  for (const axis of ys) fit(axis, vertical, (axis.axisLabel.lineHeight ?? axis.axisLabel.fontSize) + 6);
  for (const axis of xs) fit(axis, horizontal, axis.axisLabel.fontSize * 5);
}

export function adaptOption(source: any, width: any, height = 320, compact = false) {
  if (!source || typeof source !== "object" || !(width > 0)) return source;
  const option = applyEChartsOptions(source, {});
  fitTypography(option, width, height);
  fitPresentation(option, Math.max(0.4, Math.min(compact ? 1 : 2.5, width / 560, height / 320)));
  const legend = legendHeight(option, height);
  fitBars(source, option, width, height, legend, () => {
    option.grid = { ...source.grid };
    fitGrid(option, width, height, legend);
  });
  fitGrid(option, width, height, legend);
  containAxisNames(option);
  fitValueTicks(option, width, height);
  const grids: any = list(option.grid),
    xAxes: any = list(option.xAxis);
  // Ordered flow nodes wrap into a readable snake on narrower cards.
  for (const series of list(option.series))
    if (
      series?.type === "graph" &&
      series.layout === "none" &&
      series.data?.length
    ) {
      const columns: any = Math.max(
          1,
          Math.min(series.data.length, Math.floor(width / 190)),
        ),
        rows: any = Math.ceil(series.data.length / columns);
      for (const [i, item] of series.data.entries()) {
        const row: any = Math.floor(i / columns),
          col: any = i % columns;
        item.x = (row % 2 ? columns - 1 - col : col) * 210;
        item.y = row * 160;
        item.symbolSize = [Math.min(150, width - 36), 100];
      }
      Object.assign(series, {
        left: columns === 1 ? "50%" : 82,
        right: columns === 1 ? "50%" : 82,
        top: rows === 1 ? "45%" : 65,
        bottom: rows === 1 ? "45%" : 65,
      });
    }
  // Keep crowded category labels centered on their ticks, including the endpoints.
  if (!option.dataZoom)
    for (const axis of xAxes) {
      if (
        !axis ||
        axis.type !== "category" ||
        !Array.isArray(axis.data) ||
        !axis.data.length ||
        axis.axisLabel?.rotate
      )
        continue;
      const grid: any = grids[axis.gridIndex || 0] || {};
      const plot: any = Math.max(
        80,
        width -
          margin(grid.left, width, width * 0.1) -
          margin(grid.right, width, width * 0.1),
      );
      const slot: any = plot / axis.data.length,
        size: any = axis.axisLabel?.fontSize || 12;
      const longest: any = Math.max(
        ...axis.data.map((item: any) => textWidth(label(item), size)),
      );
      if (longest <= slot - 6) continue;
      Object.assign(axis.axisLabel, {
        align: "center", alignMinLabel: "center", alignMaxLabel: "center",
        width: axis.axisLabel.width ?? Math.min(Math.ceil(longest), Math.floor(plot * 0.4), 120),
        overflow: "truncate", ellipsis: "…", hideOverlap: true,
        interval: axis.axisLabel.interval ?? "auto",
      });
    }
  // Legends that cannot fit on one line scroll instead of covering the plot.
  for (const legend of list(option.legend)) {
    if (
      !legend ||
      legend.show === false ||
      legend.type === "scroll" ||
      legend.orient === "vertical"
    )
      continue;
    const series: any = list(option.series);
    const names: any =
      legend.data?.map((item: any) =>
        typeof item === "object" ? item?.name : item,
      ) ||
      (series.length === 1 && ["pie", "funnel"].includes(series[0]?.type)
        ? list(series[0].data).map((item: any) => item?.name)
        : series.map((item: any) => item?.name)
      ).filter(Boolean);
    const size: any = legend.textStyle?.fontSize || 12;
    const total: any = names.reduce(
      (sum: any, name: any) =>
        sum +
        textWidth(name, size) +
        (legend.itemWidth ?? 25) +
        (legend.itemGap ?? 10) +
        5,
      0,
    );
    if (total > width - 24)
      Object.assign(legend, {
        type: "scroll",
        pageIconSize: 10,
      });
  }
  // Value labels on narrow canvases hide when they would overlap.
  if (width < 560)
    for (const series of list(option.series))
      if (series?.label?.show && !series.labelLayout)
        series.labelLayout = { hideOverlap: true };
  return option;
}
