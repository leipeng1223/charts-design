import { expect, spyOn, test } from "bun:test";
import * as echarts from "echarts";
import { chartOption } from "../chart";
import type { Config, Document } from "../types";
import { refineCategoryLayout } from "./bar-layout";
import { adaptOption } from "./adaptive";

const seriesNames = ["同比（%）", "环比（%）", "去年同期销量（张）", "授权渠道吉祥销量（张）"];
const axisNames = ["净销量（张）", "变动（%）", "航班月"];

function trendOption(dual: boolean) {
  const names = dual ? seriesNames : seriesNames.slice(2);
  const values = [[5, -13, 4, 8], [-10, 7, -4, 9], [80, 88, 105, 98], [84, 90, 103, 111]];
  const config = {
    code: "c03",
    encoding: { orientation: "vertical", topSeries: 4, pinnedSeries: names },
    data: {
      records: ["2026-07", "2026-08", "2026-09", "2026-10"].flatMap((category, month) =>
        names.map((series) => ({ category, series, values: { value: values[seriesNames.indexOf(series)][month] } }))),
    },
    echarts: {
      xAxis: { name: axisNames[2], ...(dual ? {} : { nameLocation: "end" }) },
      yAxis: [
        { name: axisNames[0] },
        ...(dual ? [{ type: "value", name: axisNames[1], min: -15, max: 15, interval: 5, axisLabel: { formatter: "{value}%" } }] : []),
      ],
      ...(dual ? { series: [{ yAxisIndex: 1 }, { yAxisIndex: 1 }, { type: "line" }, { type: "line" }] } : {}),
    },
  };
  const document = {
    manifest: {
      components: { trend: { config, binding: { measures: { value: "amount" } } } },
      metrics: { amount: { aggregation: "avg", decimals: 1 } },
    },
  } as unknown as Document;
  return chartOption(config, "month", { document, id: "trend" });
}

function expectCenteredXName(text: ReturnType<typeof renderText>, height: number) {
  const xName = text(axisNames[2]);
  const first = text("2026-07");
  const last = text("2026-10");
  const tickCenter = (first.x + first.width / 2 + last.x + last.width / 2) / 2;
  expect(xName.x + xName.width / 2).toBeCloseTo(tickCenter);
  expect(xName.y).toBeGreaterThanOrEqual(Math.max(first.y + first.height, last.y + last.height) + 4);
  expect(xName.y + xName.height).toBeLessThanOrEqual(height);
}

function renderText(option: Config, width: number, height = 320) {
  const canvas = spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const chart = echarts.init(null, undefined, { renderer: "svg", ssr: true, width, height });
  try {
    const fitted = adaptOption(option, width, height);
    chart.setOption({ ...fitted, animation: false });
    refineCategoryLayout(chart, fitted);
    chart.renderToSVGString();
    const texts = chart.getZr().storage.getDisplayList().flatMap((element) => {
      if (element.type !== "tspan") return [];
      const bounds = element.getBoundingRect().clone();
      if (element.transform) bounds.applyTransform(element.transform);
      return [{ text: (element as unknown as { style: { text: string } }).style.text, bounds }];
    });
    return (label: string) => {
      const matches = texts.filter(({ text }) => text === label);
      expect(matches).toHaveLength(1);
      return matches[0].bounds;
    };
  } finally {
    chart.dispose();
    canvas.mockRestore();
  }
}

// @wu-test type=regression | scope=双轴图表自适应布局 | protects=INS-282 图例压住纵轴名或横轴名覆盖右轴最低刻度
test("renders all legend entries and axis names in separate space on dual-axis cards", () => {
  for (const [width, height] of [[560, 320], [660, 320], [740, 320], [560, 208]]) {
    const option = trendOption(true);
    const seriesData = () => option.series.map(({ name, type, yAxisIndex, data }: Config) => ({ name, type, yAxisIndex, data }));
    const series = structuredClone(seriesData());
    const text = renderText(option, width, height);
    expect(seriesData()).toEqual(series);
    const legendBottom = Math.max(...seriesNames.map((name) => {
      const bounds = text(name);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      return bounds.y + bounds.height;
    }));
    expect(text(axisNames[0]).y - legendBottom).toBeGreaterThanOrEqual(4);
    expect(text(axisNames[1]).y - legendBottom).toBeGreaterThanOrEqual(4);
    expectCenteredXName(text, height);
    const rightTick = text("-15%");
    expect(text(axisNames[2]).y).toBeGreaterThan(rightTick.y + rightTick.height);
  }
});

// @wu-test type=behavior | scope=单轴图表自适应布局 | protects=旧配置把横轴名放在右端或标题覆盖窄卡片的刻度
test("centers an existing end-aligned x-axis name below the ticks on single-axis cards", () => {
  for (const [width, height] of [[560, 320], [380, 208]]) {
    const text = renderText(trendOption(false), width, height);
    expectCenteredXName(text, height);
    expect(text(axisNames[0]).y).toBeGreaterThanOrEqual(0);
    for (const name of seriesNames.slice(2)) expect(text(name).width).toBeGreaterThan(0);
  }
});

// @wu-test type=behavior | scope=预设图表自适应字号 | protects=小卡片刻度不能缩到 11 px或条形厚度上限随画布比例改变
test("scales ranking text within role limits independently of bar width", () => {
  const config = { code: "c02", data: { categories: ["甲地营业部（驻地示例城市一）"], values: [12] } };
  const canvas = spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  try {
    for (const [width, height, compact, tick, value] of [
      [280, 160, true, 11, 10],
      [640, 304, true, 13, 11],
      [1440, 560, true, 16, 14],
      [1440, 640, false, 16, 14],
    ] as const) {
      const option = adaptOption(chartOption(config, "month"), width, height, compact);
      expect(option.yAxis.axisLabel.fontSize).toBe(tick);
      expect(option.series[0].label.fontSize).toBe(value);
      expect(option.series[0].barMaxWidth).toBe(32);
    }
  } finally {
    canvas.mockRestore();
  }
});

// @wu-test type=behavior | scope=仪表图自适应字号 | protects=仪表数值随容器缩放时低于下限或超出上限
test("bounds gauge detail sizes in compact and expanded charts", () => {
  const config = { code: "m04", data: { rate: 75 } };
  const compact = adaptOption(chartOption(config), 280, 160, true);
  const expanded = adaptOption(chartOption(config), 1440, 640);
  expect(compact.series[0].detail.fontSize).toBe(24);
  expect(expanded.series[0].detail.fontSize).toBe(36);
});

function rankingOption(echarts: Config = {}) {
  const categories = Array.from({ length: 20 }, (_, i) => "AAA=" + String(i + 1).padStart(3, "0"));
  const values = categories.map((_, i) => 6000 - i * 250);
  return chartOption({
    code: "c02", data: { categories, values }, echarts,
    presentation: { units: ["客段"], axisLabels: { x: "企业销量", y: "融合航线" } },
  });
}

// @wu-test type=regression | scope=c02 排名图实际渲染 | protects=小卡片刻度缩至 11 px 后未按实际高度分配首屏、条形重叠或末项不可见
test("fits ranking bars and labels to the canvas and keeps the last category reachable", () => {
  const canvas = spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const source = rankingOption();
  try {
    for (const [width, height, count] of [[836, 304, 13], [836, 260, 11], [360, 304, 14], [836, 384, 17], [1440, 640, 20]]) {
      const chart = echarts.init(null, undefined, { renderer: "svg", ssr: true, width, height });
      try {
        const option = adaptOption(source, width, height, width < 1400);
        chart.setOption(option);
        refineCategoryLayout(chart, option);
        const model = (chart as any).getModel();
        const rect = model.getComponent("grid").coordinateSystem.getRect();
        const bars = model.getSeriesByIndex(0).getData();
        expect(rect.height).toBeGreaterThan(height * 0.6);
        expect(bars.count()).toBe(count);
        expect(rect.height / count - bars.getItemLayout(0).height).toBeGreaterThan(4);
        const svg = chart.renderToSVGString();
        expect(svg.match(/客段/g)).toHaveLength(1);
        expect(svg).toContain("企业销量（客段）");
        expect(svg.match(/text-anchor="start"[^>]*>\d+<\/text>/g)).toHaveLength(count);
        // Dense rows may skip ticks without reducing the number of bars.
        const ticks = svg.match(/AAA=/g)?.length ?? 0;
        expect(ticks).toBeGreaterThanOrEqual(Math.ceil(count / 2));
        expect(ticks).toBeLessThanOrEqual(count);
        if (count < 20) {
          chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, startValue: 20 - count, endValue: 19 });
          expect(model.getSeriesByIndex(0).getData().getRawIndex(count - 1)).toBe(19);
        } else {
          expect(option.dataZoom).toHaveLength(0);
        }
      } finally {
        chart.dispose();
      }
    }
    expect(source.yAxis.data).toHaveLength(20);
    expect(source.grid.bottom).toBeUndefined();
  } finally {
    canvas.mockRestore();
  }
});

// @wu-test type=behavior | scope=柱图边距和缩放配置 | protects=自适应覆盖显式边距、缩放范围或动态编码的可见数量
test("respects authored grid sides, zoom windows and dynamic category counts", () => {
  const source = rankingOption({
    grid: { right: 96, bottom: 48 },
    dataZoom: [{ endValue: 5 }, { endValue: 5 }],
    series: [{ label: { show: false } }],
  });
  const fitted = adaptOption(source, 360, 260, true);
  expect(fitted.grid.right).toBe(96);
  expect(fitted.grid.bottom).toBe(48);
  expect(fitted.dataZoom[1].endValue).toBe(5);
  const config = {
    code: "c03", encoding: { orientation: "horizontal", visibleCount: 2 },
    data: { records: ["甲", "乙", "丙"].map(category => ({ category, series: "销量", values: { value: 1 } })) },
  };
  const document = { manifest: {
    components: { sales: { config, binding: { measures: { value: "amount" } } } },
    metrics: { amount: { aggregation: "sum" } },
  } } as unknown as Document;
  const option = adaptOption(chartOption(config, "month", { document, id: "sales" }), 836, 304, true);
  expect(option.dataZoom[0].endValue).toBe(1);
  expect(option.grid.right).toBeGreaterThanOrEqual(20);
  expect(option.grid.bottom).toBe(4);
});

// @wu-test type=regression | scope=小卡片分组柱状图数值轴 | protects=三个分类可完整展示时仍出现滑条或六位数刻度丢失端点
test("retains readable value bounds on a short grouped chart and restores density on resize", () => {
  const source = chartOption({
    code: "c03",
    data: {
      clusters: ["2026-11-01", "2026-11-02", "2026-11-03"],
      budget: [81000, 95000, 97000],
      actual: [88560, 100142, 110000],
    },
    presentation: {
      axisLabels: { x: "航班日", y: "销量" },
      seriesLabels: ["同期", "本期"], units: ["客段", "客段"],
    },
  });
  const text = renderText(source, 288, 160);
  const low = text("0"), high = text("120000");
  expect(low.y - (high.y + high.height)).toBeGreaterThan(4);
  const canvas = spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  try {
    const small = adaptOption(source, 288, 160, true);
    const large = adaptOption(source, 836, 304, true);
    expect(small.dataZoom).toHaveLength(0);
    expect(small.yAxis.splitNumber).toBeLessThan(large.yAxis.splitNumber);
    expect(small.yAxis.axisLabel.fontSize).toBeLessThan(large.yAxis.axisLabel.fontSize);
    expect(large.yAxis.axisLabel.showMaxLabel).toBeUndefined();
  } finally {
    canvas.mockRestore();
  }
});

// @wu-test type=behavior | scope=自适应文字下限与指定轴间隔 | protects=刻度低于 11 px、双轴刻度大于图例和轴标题或指定间隔被改写
test("floors preset text sizes without shrinking larger fonts or changing explicit intervals", () => {
  const option = adaptOption({
    grid: { top: 4, bottom: 4, left: 4, right: 4 },
    xAxis: { type: "category", axisLabel: { fontSize: 7 }, nameTextStyle: { fontSize: 8 } },
    yAxis: { type: "value", interval: 5, axisLabel: { fontSize: 16 } },
    legend: { textStyle: { fontSize: 8 }, type: "scroll" },
    series: [{ type: "bar", label: { show: true, fontSize: 9 } }],
  }, 288, 160, true);
  expect(option.xAxis.axisLabel.fontSize).toBe(11);
  expect(option.xAxis.nameTextStyle.fontSize).toBe(16);
  expect(option.yAxis.axisLabel.fontSize).toBe(16);
  expect(option.yAxis.axisLabel.hideOverlap).toBe(true);
  expect(option.yAxis.interval).toBe(5);
  expect(option.yAxis.splitNumber).toBeUndefined();
  expect(option.legend.textStyle.fontSize).toBe(16);
  expect(option.series[0].label.fontSize).toBe(10);
});

// @wu-test type=regression | scope=统一图表字号和配置覆盖 | protects=标线和图例分页文字超出各自字号范围或改写原始配置
test("uses one type scale for chart labels, annotations and legends while respecting overrides", () => {
  const source = {
    tooltip: {},
    legend: { type: "scroll", textStyle: { fontSize: 80 } },
    series: [{ type: "line", label: { fontSize: 12 }, markLine: { data: [{ label: {} }] } }],
  };
  for (const [w, h, label, legend, tooltip] of [[1440, 160, 10, 12, 12], [640, 304, 11, 13, 13], [1600, 900, 14, 16, 16]]) {
    const option = adaptOption(source, w, h);
    expect(option.series[0].label.fontSize).toBe(12);
    expect(option.series[0].markLine.data[0].label.fontSize).toBe(label);
    expect(option.legend.pageTextStyle.fontSize).toBe(legend);
    expect(option.legend.textStyle.fontSize).toBe(16);
    expect(option.tooltip.textStyle.fontSize).toBe(tooltip);
  }
  expect(source.series[0].markLine.data[0].label).toEqual({});
});

// @wu-test type=regression | scope=图内字号顺序 | protects=多轴、手动字号或缺少图例时数值大于刻度、图例大于轴标题
test("orders labels, ticks, legends and axis titles across sizes and overrides", () => {
  for (const [width, height] of [[288, 160], [640, 304], [1600, 900]]) {
    for (const legend of [undefined, { type: "scroll", textStyle: { fontSize: 16 } }]) {
      const fitted = adaptOption({
        xAxis: { type: "category", axisLabel: { fontSize: 12 } },
        yAxis: [{ type: "value", axisLabel: { fontSize: 15 } }, { type: "value" }],
        legend,
        series: [{ type: "bar", label: { fontSize: 14 }, data: [{ value: 1, label: { fontSize: 18 } }] }],
      }, width, height);
      const axes = [fitted.xAxis, ...fitted.yAxis];
      const ticks = axes.map(axis => axis.axisLabel.fontSize);
      const title = Math.min(...axes.map(axis => axis.nameTextStyle.fontSize));
      expect(fitted.series[0].label.fontSize).toBeLessThanOrEqual(Math.min(...ticks));
      expect(fitted.series[0].data[0].label.fontSize).toBeLessThanOrEqual(Math.min(...ticks));
      const upper = fitted.legend?.textStyle.fontSize ?? title;
      expect(Math.max(...ticks)).toBeLessThanOrEqual(upper);
      expect(upper).toBeLessThanOrEqual(title);
    }
  }
});

// @wu-test type=regression | scope=分类密度与实际几何 | protects=混用首屏密度、锁定箱宽、混淆组内与组间距或遗漏尾部分类
test("sizes bars and boxes from measured category bands on compact and wide cards", () => {
  const canvas = spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  try {
    for (const kind of ["columns", "ranking", "grouped", "rows", "boxes", "stacked"]) {
      const horizontal = kind === "ranking" || kind === "rows";
      const grouped = kind === "grouped" || kind === "rows";
      const lanes = grouped ? 3 : 1;
      const categories = Array.from({ length: 36 }, (_, i) => "日期" + (i + 1));
      const values = categories.map((_, i) => 100 + i);
      const config: Config = {
        code: kind === "boxes" ? "d02" : kind === "ranking" ? "c02" : kind === "columns" ? "c01" : "c03",
        data: { categories, values, boxData: values.map(v => [v - 2, v - 1, v, v + 1, v + 2]) },
      };
      if (config.code === "c03") {
        config.encoding = { orientation: horizontal ? "horizontal" : "vertical", stacked: kind === "stacked" };
        config.data.records = categories.flatMap((category, i) =>
          ["甲", "乙", "丙"].map(series => ({ category, series, values: { value: values[i] } })));
      }
      const document = { manifest: {
        components: { sales: { config, binding: { measures: { value: "sales" } } } },
        metrics: { sales: { label: "销量", aggregation: "sum" } },
      } } as unknown as Document;
      const source = chartOption(config, "month", { document, id: "sales" });
      const chart = echarts.init(null, undefined, { renderer: "svg", ssr: true, width: 288, height: 160 });
      try {
        for (const [width, height] of [[288, 160], [1128, 384], [540, 208]]) {
          chart.resize({ width, height });
          const option = adaptOption(source, width, height, true);
          chart.setOption(option, { replaceMerge: ["dataZoom", "series", "grid", "xAxis", "yAxis"] });
          refineCategoryLayout(chart, option);
          const model = (chart as any).getModel();
          const rect = model.getComponent("grid").coordinateSystem.getRect();
          const data = model.getSeriesByIndex(0).getData();
          const zoom = option.dataZoom;
          expect(zoom.filter((z: Config) => z.type === "slider"), kind).toHaveLength(data.count() < 36 ? 1 : 0);
          for (const z of zoom) {
            expect(z[horizontal ? "yAxisIndex" : "xAxisIndex"]).toBe(0);
            expect(z[horizontal ? "xAxisIndex" : "yAxisIndex"]).toBeUndefined();
          }
          const span = horizontal ? rect.height : rect.width;
          const occupied = lanes + 0.15 * (lanes - 1);
          const minBody = kind === "boxes" ? 20 : horizontal ? (grouped ? 8 : 12) : (grouped ? 10 : 16);
          const minimum = minBody * occupied / 0.72;
          expect(data.count(), kind).toBe(Math.max(1, Math.min(36, Math.floor(span / minimum))));
          const first = data.getItemLayout(0);
          const thickness = kind === "boxes" ? Math.abs(first.ends[0][0] - first.ends[1][0])
            : horizontal ? first.height : first.width;
          if (kind === "boxes") {
            expect(option.series[0].boxWidth).toEqual([0, 64]);
            expect(thickness).toBeGreaterThan(0);
            expect(thickness).toBeLessThanOrEqual(Math.min(64, span / data.count()));
          } else {
            expect(thickness, kind).toBeCloseTo(Math.min(horizontal ? 32 : 64, span / data.count() * 0.72 / occupied), 1);
          }
          if (grouped) {
            const second = model.getSeriesByIndex(1).getData().getItemLayout(0);
            const dim = horizontal ? "y" : "x";
            expect(Math.abs(second[dim] - first[dim])).toBeCloseTo(thickness * 1.15);
          }
          chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, startValue: 36 - data.count(), endValue: 35 });
          const tail = model.getSeriesByIndex(0).getData();
          expect(tail.getRawIndex(tail.count() - 1)).toBe(35);
        }
      } finally {
        chart.dispose();
      }
    }
  } finally {
    canvas.mockRestore();
  }
});

// @wu-test type=regression | scope=分类轴长日期与缩放 | protects=末项被强制显示、缩放期间重复 setOption 导致窗口重置或日期偏离柱体
test("centers dates and truncated labels over their category coordinates after zoom", () => {
  const canvas = spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const width = 388, height = 304;
  const chart = echarts.init(null, undefined, { renderer: "svg", ssr: true, width, height });
  try {
    for (const suffix of ["", " 国内出发航班每日销量与同期预算对比"]) {
      const categories = Array.from({ length: 30 }, (_, i) => "2026-11-" + String(i + 1).padStart(2, "0") + suffix);
      const source = chartOption({ code: "c01", data: { categories, values: categories.map((_, i) => i + 1) } });
      const fitted = adaptOption(source, width, height);
      chart.setOption({ ...fitted, animation: false }, { notMerge: true });
      refineCategoryLayout(chart, fitted);
      expect(fitted.xAxis.axisLabel.interval).toBe("auto");
      expect(fitted.xAxis.axisLabel.showMinLabel).toBe(true);
      expect(fitted.xAxis.axisLabel.showMaxLabel).toBeNull();
      const setOption = spyOn(chart, "setOption");
      for (const [start, end] of [[1, 10], [2, 11], [4, 8], [0, 29], [21, 29]]) {
        chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, start: start / 29 * 100, end: end / 29 * 100 });
        expect(setOption).not.toHaveBeenCalled();
        chart.renderToSVGString();
        const bars = (chart as any).getModel().getSeriesByIndex(0).getData();
        const seen: number[] = [];
        expect(bars.getRawIndex(0)).toBe(start);
        expect(bars.count()).toBe(end - start + 1);
        for (const el of chart.getZr().storage.getDisplayList()) {
          if (el.type !== "tspan" || el.invisible || el.ignore) continue;
          const text = (el as any).style.text;
          if (!text.startsWith("2026-11-")) continue;
          const index = Number(text.slice(8, 10)) - 1;
          const bar = bars.getItemLayout(bars.indexOfRawIndex(index));
          const bounds = el.getBoundingRect().clone();
          if (el.transform) bounds.applyTransform(el.transform);
          expect(bounds.x + bounds.width / 2).toBeCloseTo(bar.x + bar.width / 2, 1);
          expect(bounds.x).toBeGreaterThanOrEqual(0);
          expect(bounds.x + bounds.width, text + " " + start + "-" + end).toBeLessThanOrEqual(width);
          expect(text.endsWith("…")).toBe(Boolean(suffix));
          seen.push(index);
        }
        // ECharts may skip all but the first tick for an exceptionally long category.
        expect(seen.length).toBeGreaterThanOrEqual(suffix ? 1 : 2);
        expect(seen[0]).toBe(bars.getRawIndex(0));
      }
      setOption.mockRestore();
    }
  } finally {
    chart.dispose();
    canvas.mockRestore();
  }
});

// @wu-test type=regression | scope=看板箱线图原生箱宽 | protects=缩放至少量分类时仍被首屏箱宽限制、超过 64 px 或覆盖指定箱宽
test("lets ECharts widen boxes on zoom and preserves explicit box widths", () => {
  const categories = Array.from({ length: 36 }, (_, i) => String(i + 1));
  const data = { categories, boxData: categories.map(() => [210, 300, 400, 500, 600]) };
  const width = 540, height = 208;
  const canvas = spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const chart = echarts.init(null, undefined, { renderer: "svg", ssr: true, width, height });
  try {
    const option = adaptOption(chartOption({ code: "d02", data }), width, height, true);
    chart.setOption(option);
    refineCategoryLayout(chart, option);
    const boxWidth = () => {
      const { ends } = (chart as any).getModel().getSeriesByIndex(0).getData().getItemLayout(0);
      return Math.abs(ends[0][0] - ends[1][0]);
    };
    const initial = boxWidth();
    chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, startValue: 0, endValue: 2 });
    expect(boxWidth()).toBeGreaterThan(initial);
    expect(boxWidth()).toBeCloseTo(64);
    chart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, startValue: 0, endValue: 35 });
    expect(boxWidth()).toBeLessThan(initial);
    const custom = chartOption({ code: "d02", data, echarts: { series: [{ boxWidth: [5, 40] }] } });
    expect(adaptOption(custom, width, height, true).series[0].boxWidth).toEqual([5, 40]);
  } finally {
    chart.dispose();
    canvas.mockRestore();
  }
});
