import { describe, it, expect } from "bun:test";
import definitions from "../fixtures/charts.json";
import { chartOption, chartData } from "./chart";

describe("图表组件", () => {
  // @wu-test type=behavior | scope=chartOption | protects=预设返回空配置导致图表空白
  it("为每个预设生成可绘制的数据系列", () => {
    for (const definition of Object.values(definitions)) {
      const series = chartOption(definition).series;
      expect(series.length, definition.code).toBeGreaterThan(0);
      expect(series.every((item: { type: string }) => typeof item.type === "string"), definition.code).toBe(true);
    }
  });
  // @wu-test type=behavior | scope=chartData | protects=图表切换数据表时丢失明细或表头
  it("为预设示例生成明细和表头", () => {
    for (const definition of Object.values(definitions)) {
      const table = chartData(definition);
      expect(table.headers.length, definition.code).toBeGreaterThan(0);
      expect(table.rows.length, definition.code).toBeGreaterThan(0);
    }
  });
  // @wu-test type=behavior | scope=自由ECharts配置 | protects=自定义系列和几何被预设覆盖或显式数据表丢失
  it("保留自定义配置和显式明细", () => {
    const config = {
      code: "custom-radar", renderer: "echarts",
      echarts: { radar: { center: ["30%", "40%"] }, series: [{ type: "radar", data: [{ value: [2, 3] }] }] },
      table: { headers: ["A", "B"], rows: [[2, 3]] },
    };
    const option = chartOption(config);
    expect(option.radar.center).toEqual(["30%", "40%"]);
    expect(option.series).toEqual([{ type: "radar", data: [{ value: [2, 3] }] }]);
    expect(chartData(config)).toEqual({ headers: ["A", "B"], rows: [[2, 3]] });
    expect(() => chartData({ renderer: "html", html: "<p>2</p>" })).toThrow("未声明数据表");
  });
});

// @wu-test type=regression | scope=直角坐标系预设单位 | protects=计量单位未归入数值轴标题、重复拼接或提示框和导出丢失单位
it("keeps measurement units in axis titles, tooltips and detail rows", () => {
  const data = { categories: ["甲"], values: [1517], clusters: ["甲"], budget: [1400], actual: [1517], months: ["11月"], rpk: [1517] };
  for (const code of ["c01", "c02", "c03", "t01"]) {
    const config = { code, data, presentation: { units: ["客段"], seriesLabels: ["销量"], axisLabels: { x: code === "c02" ? "销量" : "日期", y: code === "c02" ? "航线" : "销量" } } };
    const option = chartOption(config);
    const axis = code === "c02" ? option.xAxis : option.yAxis;
    expect(axis.name).toBe("销量（客段）");
    expect(axis.axisLabel.formatter(2000)).toBe("2000");
    const item = { value: 1517, name: "甲" };
    if (code !== "t01")
      expect(option.series.at(-1).label.formatter(item)).toBe("1517");
    expect(option.tooltip.formatter([item])).toContain("客段");
    if (code === "c01" || code === "c02")
      expect(chartData(config).rows[0][1]).toBe("1517 客段");
  }
  for (const unit of ["万客段", "千", "日", "%", "元/客段"]) {
    const option = chartOption({ code: "c01", data, presentation: { units: [unit] } });
    expect(option.yAxis.axisLabel.formatter(2)).toBe("2");
    expect(option.yAxis.name).toBe(`数值（${unit}）`);
  }
});

// @wu-test type=regression | scope=计量单位与展示格式 | protects=已带单位的标题重复追加括号、横纵轴错用单位、覆盖自定义短后缀
it("deduplicates existing units and respects independent axis and label formats", () => {
  for (const title of ["收入（万元）", "收入 (万元)"]) {
    const option = chartOption({
      code: "c01", data: { categories: ["一月"], values: [2] },
      presentation: { axisLabels: { x: "月份", y: title }, units: ["万元"] },
      echarts: { yAxis: { axisLabel: { formatter: "{value}万" } }, series: [{ label: { formatter: "{c}" } }] },
    });
    expect(option.xAxis.name).toBe("月份");
    expect(option.yAxis.name).toBe(title);
    expect(option.yAxis.axisLabel.formatter).toBe("{value}万");
    expect(option.series[0].label.formatter).toBe("{c}");
  }
  const scatter = chartOption({
    code: "r02", data: { clusters: [[1, 2, 3, "甲"]] },
    presentation: { axisLabels: { x: "里程", y: "单价" }, units: ["公里", "元/人"] },
  });
  expect(scatter.xAxis.name).toBe("里程（公里）");
  expect(scatter.yAxis.name).toBe("单价（元/人）");
});

// @wu-test type=regression | scope=动态分组柱状图单位 | protects=横向图把单位加到类别轴或渲染刻度时清空原指标单位
it("labels the dynamic value axis without changing the metric", () => {
  for (const orientation of ["horizontal", "vertical"]) {
    const config = { code: "c03", encoding: { orientation },
      data: { records: [{ category: "甲", series: "本期", values: { value: 125 } }] } };
    const metric = { label: "重量", unit: "千克", aggregation: "sum" };
    const document = { manifest: {
      components: { a: { config, binding: { measures: { value: "weight" } } } },
      metrics: { weight: metric },
    } } as unknown as import("./types").Document;
    const option = chartOption(config, "month", { document, id: "a" });
    const axis = orientation === "horizontal" ? option.xAxis : option.yAxis;
    expect(axis.name).toBe("重量（千克）");
    expect(axis.axisLabel.formatter(125)).toBe("125");
    expect(metric.unit).toBe("千克");
  }
});
