import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, RotateCcw } from "lucide-react";
import type { Data, Layout } from "plotly.js";
import { PlotlyChart } from "../components/PlotlyChart";
import {
  aggregateForecasts,
  buildSurfaceGrid,
  computeDepartmentalForecasts,
  computeWhatIfScenario,
} from "../ml/workforceEngine";
import type { WhatIfAdjustments, WorkforceAnalyticsBundle } from "../types/workforce";
import { formatCAD, formatNumber, formatPct } from "../utils/formatters";

interface PredictiveAnalyticsProps {
  bundle: WorkforceAnalyticsBundle;
  theme: "light" | "dark";
}

const DEFAULT_WHAT_IF: WhatIfAdjustments = {
  salaryIncreasePct: 0,
  overtimeReductionPct: 0,
  satisfactionDelta: 0,
  workloadReduction: 0,
  managerSupportDelta: 0,
};

export const PredictiveAnalytics: React.FC<PredictiveAnalyticsProps> = ({ bundle, theme }) => {
  const [surfaceView, setSurfaceView] = useState<"3d" | "2d">("3d");
  const [metricsExpanded, setMetricsExpanded] = useState(false);
  const [whatIf, setWhatIf] = useState<WhatIfAdjustments>(DEFAULT_WHAT_IF);

  const forecast30 = useMemo(
    () => aggregateForecasts(bundle.currentPredictions, 30, bundle.models.m30),
    [bundle]
  );
  const forecast60 = useMemo(
    () => aggregateForecasts(bundle.currentPredictions, 60, bundle.models.m60),
    [bundle]
  );
  const forecast90 = useMemo(
    () => aggregateForecasts(bundle.currentPredictions, 90, bundle.models.m90),
    [bundle]
  );

  const deptForecasts = useMemo(
    () => computeDepartmentalForecasts(bundle, bundle.currentPredictions),
    [bundle]
  );

  const whatIfResult = useMemo(
    () => computeWhatIfScenario(bundle, whatIf),
    [bundle, whatIf]
  );

  const axisColor = theme === "dark" ? "#9CA3AF" : "#4B5563";
  const gridColor = theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const textColor = theme === "dark" ? "#F3F4F6" : "#171717";

  const baseLayout = useMemo<Partial<Layout>>(
    () => ({
      font: { family: "DM Sans, sans-serif", color: textColor, size: 12 },
      xaxis: { color: axisColor, gridcolor: gridColor, zerolinecolor: gridColor },
      yaxis: { color: axisColor, gridcolor: gridColor, zerolinecolor: gridColor },
      hoverlabel: {
        bgcolor: "#171717",
        font: { color: "#FFFFFF", family: "DM Sans, sans-serif", size: 12 },
      },
    }),
    [axisColor, gridColor, textColor]
  );

  // Departmental Attrition Forecast Chart
  const deptChart = useMemo(() => {
    const sorted = [...deptForecasts].sort((a, b) => b.expectedDepartures90 - a.expectedDepartures90);
    const data: Partial<Data>[] = [
      {
        x: sorted.map((d) => d.department),
        y: sorted.map((d) => Number(d.expectedDepartures90.toFixed(2))),
        name: "Expected Departures (90d)",
        type: "bar",
        marker: { color: "#FF6B00" },
        error_y: {
          type: "data",
          symmetric: false,
          array: sorted.map((d) => Number((d.ciHighDepartures90 - d.expectedDepartures90).toFixed(2))),
          arrayminus: sorted.map((d) => Number((d.expectedDepartures90 - d.ciLowDepartures90).toFixed(2))),
          color: theme === "dark" ? "#E5E7EB" : "#171717",
          thickness: 1.5,
          width: 4,
        },
        hovertemplate:
          "<b>%{x}</b><br>Expected 90d Departures: %{y:.2f}<extra></extra>",
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 20, r: 20, b: 64, l: 48 },
      yaxis: { ...baseLayout.yaxis, title: { text: "Expected Departures (90d)" }, rangemode: "tozero" },
    };
    return { data, layout };
  }, [deptForecasts, baseLayout, theme]);

  // Key Model Drivers Chart (Top 10 by |standardizedWeight|)
  const driversChart = useMemo(() => {
    const top = bundle.models.m90.topFactors.slice(0, 10).reverse();
    const data: Partial<Data>[] = [
      {
        y: top.map((f) => f.label),
        x: top.map((f) => Number(f.standardizedWeight.toFixed(3))),
        type: "bar",
        orientation: "h",
        marker: {
          color: top.map((f) => (f.standardizedWeight >= 0 ? "#FF6B00" : "#10B981")),
        },
        customdata: top.map((f) => f.oddsRatioPerStd.toFixed(2)),
        hovertemplate:
          "<b>%{y}</b><br>Log-Odds Coeff: %{x:+.3f}<br>Odds Ratio: %{customdata}x<extra></extra>",
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 16, r: 24, b: 44, l: 170 },
      xaxis: { ...baseLayout.xaxis, title: { text: "Standardized Logistic Regression Coefficient" } },
      yaxis: { ...baseLayout.yaxis, automargin: true },
    };

    return { data, layout };
  }, [bundle.models.m90.topFactors, baseLayout]);

  // 3D & 2D Attrition Probability Surface calculated via actual model inference
  const surfaceData = useMemo(() => {
    const otValues = Array.from({ length: 24 }, (_, i) => Math.round((i / 23) * 35));
    const satValues = Array.from({ length: 21 }, (_, i) => Number((1 + (i / 20) * 4).toFixed(2)));
    const zGrid = buildSurfaceGrid(bundle, otValues, satValues);

    const colorscale: [number, string][] = [
      [0, "#16A34A"],
      [0.33, "#EAB308"],
      [0.66, "#FF6B00"],
      [1, "#DC2626"],
    ];

    const data3d: Partial<Data>[] = [
      {
        type: "surface",
        x: otValues,
        y: satValues,
        z: zGrid,
        colorscale,
        colorbar: {
          title: { text: "Prob (%)" },
          thickness: 14,
          tickfont: { color: textColor },
        },
        hovertemplate:
          "Overtime: %{x} hrs<br>Satisfaction: %{y:.1f} / 5<br>90d Attrition Prob: %{z:.1f}%<extra></extra>",
      },
    ];

    const layout3d: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 10, r: 10, b: 10, l: 10 },
      scene: {
        xaxis: {
          title: { text: "Monthly Overtime (hrs)" },
          color: axisColor,
          gridcolor: gridColor,
        },
        yaxis: {
          title: { text: "Job Satisfaction (1-5)" },
          color: axisColor,
          gridcolor: gridColor,
        },
        zaxis: {
          title: { text: "90d Attrition Prob (%)" },
          color: axisColor,
          gridcolor: gridColor,
        },
        camera: { eye: { x: 1.55, y: -1.6, z: 1.1 } },
      },
    };

    const data2d: Partial<Data>[] = [
      {
        type: "contour",
        x: otValues,
        y: satValues,
        z: zGrid,
        colorscale,
        contours: { coloring: "heatmap", showlabels: true },
        colorbar: { title: { text: "Prob (%)" }, thickness: 14 },
        hovertemplate:
          "Overtime: %{x} hrs<br>Satisfaction: %{y:.1f} / 5<br>90d Attrition Prob: %{z:.1f}%<extra></extra>",
      },
    ];

    const layout2d: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 20, r: 40, b: 48, l: 64 },
      xaxis: { ...baseLayout.xaxis, title: { text: "Monthly Overtime (Last 30 Days, hrs)" } },
      yaxis: { ...baseLayout.yaxis, title: { text: "Job Satisfaction Score (1-5)" } },
    };

    return { data3d, layout3d, data2d, layout2d };
  }, [bundle, baseLayout, axisColor, gridColor, textColor]);

  // What-If Departmental Comparison Chart
  const whatIfChart = useMemo(() => {
    const depts = deptForecasts.map((d) => d.department);
    const data: Partial<Data>[] = [
      {
        x: depts,
        y: deptForecasts.map((d) => Number(d.expectedDepartures90.toFixed(2))),
        name: "Baseline Forecast",
        type: "bar",
        marker: { color: theme === "dark" ? "#52525B" : "#9CA3AF" },
      },
      {
        x: depts,
        y: whatIfResult.simulatedByDepartment.map((d) => Number(d.expectedDepartures90.toFixed(2))),
        name: "Simulated Scenario",
        type: "bar",
        marker: { color: "#FF6B00" },
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      barmode: "group",
      margin: { t: 20, r: 20, b: 64, l: 48 },
      legend: { orientation: "h", y: 1.15, x: 0 },
      yaxis: { ...baseLayout.yaxis, title: { text: "Expected 90d Departures" }, rangemode: "tozero" },
    };

    return { data, layout };
  }, [deptForecasts, whatIfResult.simulatedByDepartment, baseLayout, theme]);

  const modelsList = [bundle.models.m30, bundle.models.m60, bundle.models.m90];

  return (
    <div className="space-y-6">
      {/* Primary Question Banner & Horizon Forecast Cards */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display font-bold text-xl sm:text-2xl text-[#171717] dark:text-white text-balance">
            How many more employees are likely to leave?
          </h2>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Summed individual probabilities across {bundle.dataset.current.length} active employees using chronologically validated L2-regularized Logistic Regression models with 95% Fisher Information uncertainty intervals.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[forecast30, forecast60, forecast90].map((fc) => (
            <div
              key={fc.horizonDays}
              className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                  Next {fc.horizonDays} Days
                </span>
                <span className="text-xs font-mono text-[#FF6B00] font-semibold">
                  {fc.supported ? `${formatPct(fc.expectedRatePct)} Workforce` : "Unsupported"}
                </span>
              </div>

              {fc.supported ? (
                <>
                  <div className="mt-3 flex items-baseline gap-2.5">
                    <span className="font-mono text-3xl font-bold text-[#171717] dark:text-white tabular-nums">
                      {formatNumber(fc.expectedDepartures, 1)}
                    </span>
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">
                      expected departures
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                    95% Uncertainty: {formatNumber(fc.ciLowDepartures, 1)} –{" "}
                    {formatNumber(fc.ciHighDepartures, 1)} employees
                  </div>
                  <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs">
                    <span className="text-neutral-500 dark:text-neutral-400">Est. CAD Exposure</span>
                    <span className="font-mono font-semibold text-[#171717] dark:text-neutral-100 tabular-nums">
                      {formatCAD(fc.expectedCostCAD)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-neutral-400 text-right tabular-nums">
                    CI: {formatCAD(fc.ciLowCostCAD, true)} – {formatCAD(fc.ciHighCostCAD, true)}
                  </div>
                </>
              ) : (
                <div className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
                  {fc.unsupportedReason}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Collapsible Model Performance Diagnostics */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl">
        <button
          type="button"
          onClick={() => setMetricsExpanded((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between text-left cursor-pointer"
        >
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Model Performance &amp; Chronological Validation
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              90-Day ROC-AUC: {formatNumber(bundle.models.m90.metrics.rocAuc, 3)} · Accuracy:{" "}
              {formatPct(bundle.models.m90.metrics.accuracy * 100)} · Out-of-time 75/25 chronological split
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#FF6B00] shrink-0">
            <span>{metricsExpanded ? "Hide Details" : "View Metrics"}</span>
            {metricsExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </button>

        {metricsExpanded && (
          <div className="px-5 pb-5 pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                    <th className="py-2.5 pr-4 font-medium">Horizon Model</th>
                    <th className="py-2.5 px-3 font-medium text-right">Train / Test Rows</th>
                    <th className="py-2.5 px-3 font-medium text-right">Accuracy</th>
                    <th className="py-2.5 px-3 font-medium text-right">Precision</th>
                    <th className="py-2.5 px-3 font-medium text-right">Recall</th>
                    <th className="py-2.5 px-3 font-medium text-right">F1 Score</th>
                    <th className="py-2.5 pl-3 font-medium text-right">ROC-AUC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800 font-mono text-xs tabular-nums">
                  {modelsList.map((m) => (
                    <tr key={m.horizonDays}>
                      <td className="py-2.5 pr-4 font-sans font-semibold text-[#171717] dark:text-white">
                        {m.horizonDays}-Day Classifier
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {m.metrics.trainCount} / {m.metrics.testCount}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {m.supported ? formatPct(m.metrics.accuracy * 100) : "N/A"}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {m.supported ? formatPct(m.metrics.precision * 100) : "N/A"}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {m.supported ? formatPct(m.metrics.recall * 100) : "N/A"}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {m.supported ? formatNumber(m.metrics.f1, 3) : "N/A"}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-semibold text-[#FF6B00]">
                        {m.supported ? formatNumber(m.metrics.rocAuc, 3) : "N/A"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Pipeline safeguards: Training dates ({bundle.models.m90.metrics.trainDateRange[0]} to{" "}
              {bundle.models.m90.metrics.trainDateRange[1]}) strictly precede test dates (
              {bundle.models.m90.metrics.testDateRange[0]} to{" "}
              {bundle.models.m90.metrics.testDateRange[1]}). Median/mode imputation, one-hot encoding, and z-score standardization are fitted solely on training records. Identifiers, exit dates, employment status, and replacement cost are excluded from model inputs.
            </p>
          </div>
        )}
      </section>

      {/* Departmental Forecast & Key Model Drivers */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Forecasted 90-Day Departures by Department
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Expected departures with 95% confidence bars across active departmental rosters
            </p>
          </div>
          <div className="h-[310px]">
            <PlotlyChart data={deptChart.data} layout={deptChart.layout} />
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Key Model Factors Associated with Attrition
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Standardized log-odds weights from the 90-day classifier (orange increases risk, green reduces risk)
            </p>
          </div>
          <div className="h-[310px]">
            <PlotlyChart data={driversChart.data} layout={driversChart.layout} />
          </div>
        </div>
      </section>

      {/* Departmental Financial Exposure Table */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
        <div className="mb-3">
          <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
            Departmental Exposure &amp; Historical Comparison
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                <th className="py-2.5 pr-4 font-medium">Department</th>
                <th className="py-2.5 px-3 font-medium text-right">Active Headcount</th>
                <th className="py-2.5 px-3 font-medium text-right">Historical 90d Rate</th>
                <th className="py-2.5 px-3 font-medium text-right">Forecasted 90d Rate</th>
                <th className="py-2.5 px-3 font-medium text-right">Expected Exits (95% CI)</th>
                <th className="py-2.5 pl-3 font-medium text-right">Est. Exposure (CAD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {deptForecasts.map((row) => (
                <tr key={row.department} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40">
                  <td className="py-2.5 pr-4 font-medium text-[#171717] dark:text-white">
                    {row.department}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums">
                    {row.activeCount}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-300">
                    {formatPct(row.historicalRatePct90)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums font-semibold text-[#FF6B00]">
                    {formatPct(row.expectedRatePct90)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums">
                    {formatNumber(row.expectedDepartures90, 1)}{" "}
                    <span className="text-neutral-400">
                      ({formatNumber(row.ciLowDepartures90, 1)}–{formatNumber(row.ciHighDepartures90, 1)})
                    </span>
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono text-xs tabular-nums font-semibold text-[#171717] dark:text-white">
                    {formatCAD(row.expectedCostCAD90)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive 3D Attrition Probability Surface */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              3D Attrition Probability Surface: Overtime vs. Job Satisfaction
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Generated directly from 90-day model inference across a representative baseline profile ({bundle.representativeProfile.Department} · {bundle.representativeProfile.Work_Location} · Median Salary {formatCAD(bundle.representativeProfile.Annual_Salary_CAD ?? 0)})
            </p>
          </div>
          <div className="inline-flex items-center p-1 rounded-lg bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 shrink-0">
            <button
              type="button"
              onClick={() => setSurfaceView("3d")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                surfaceView === "3d"
                  ? "bg-[#FF6B00] text-white"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-[#171717] dark:hover:text-white"
              }`}
            >
              3D Surface
            </button>
            <button
              type="button"
              onClick={() => setSurfaceView("2d")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                surfaceView === "2d"
                  ? "bg-[#FF6B00] text-white"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-[#171717] dark:hover:text-white"
              }`}
            >
              2D Contour
            </button>
          </div>
        </div>

        <div className="h-[440px]">
          {surfaceView === "3d" ? (
            <PlotlyChart data={surfaceData.data3d} layout={surfaceData.layout3d} />
          ) : (
            <PlotlyChart data={surfaceData.data2d} layout={surfaceData.layout2d} />
          )}
        </div>
      </section>

      {/* What-If Retention Scenario Simulator */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-neutral-800">
          <div>
            <h3 className="font-display font-bold text-base sm:text-lg text-[#171717] dark:text-white">
              Workforce What-If Retention Scenario Analysis
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Model-based policy simulation across all {bundle.dataset.current.length} active employees — reflects statistical model sensitivity, not guaranteed causal effects.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setWhatIf(DEFAULT_WHAT_IF)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border border-neutral-200 dark:border-neutral-700 hover:border-[#FF6B00] text-neutral-700 dark:text-neutral-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Sliders</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Policy Sliders */}
          <div className="lg:col-span-5 space-y-4">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Salary Adjustment
                </span>
                <span className="font-mono font-semibold text-[#FF6B00]">
                  +{whatIf.salaryIncreasePct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={25}
                step={1}
                value={whatIf.salaryIncreasePct}
                onChange={(e) =>
                  setWhatIf((prev) => ({ ...prev, salaryIncreasePct: Number(e.target.value) }))
                }
                className="w-full forge-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Overtime Reduction
                </span>
                <span className="font-mono font-semibold text-[#FF6B00]">
                  -{whatIf.overtimeReductionPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={whatIf.overtimeReductionPct}
                onChange={(e) =>
                  setWhatIf((prev) => ({ ...prev, overtimeReductionPct: Number(e.target.value) }))
                }
                className="w-full forge-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Job Satisfaction Improvement
                </span>
                <span className="font-mono font-semibold text-[#FF6B00]">
                  +{whatIf.satisfactionDelta.toFixed(1)} pts
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={whatIf.satisfactionDelta}
                onChange={(e) =>
                  setWhatIf((prev) => ({ ...prev, satisfactionDelta: Number(e.target.value) }))
                }
                className="w-full forge-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Workload Pressure Reduction
                </span>
                <span className="font-mono font-semibold text-[#FF6B00]">
                  -{whatIf.workloadReduction.toFixed(1)} pts
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={whatIf.workloadReduction}
                onChange={(e) =>
                  setWhatIf((prev) => ({ ...prev, workloadReduction: Number(e.target.value) }))
                }
                className="w-full forge-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Management Support Improvement
                </span>
                <span className="font-mono font-semibold text-[#FF6B00]">
                  +{whatIf.managerSupportDelta.toFixed(1)} pts
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={whatIf.managerSupportDelta}
                onChange={(e) =>
                  setWhatIf((prev) => ({ ...prev, managerSupportDelta: Number(e.target.value) }))
                }
                className="w-full forge-slider"
              />
            </div>
          </div>

          {/* Baseline vs Simulated Comparison */}
          <div className="lg:col-span-7 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-800">
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  Baseline 90d Forecast
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-[#171717] dark:text-white tabular-nums">
                  {formatNumber(whatIfResult.baseline.expectedDepartures, 1)}
                </div>
                <div className="mt-1 text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                  {formatCAD(whatIfResult.baseline.expectedCostCAD, true)}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FFF0E5] dark:bg-[#FF6B00]/15 border border-[#FF6B00]/30">
                <div className="text-xs text-[#FF6B00] font-semibold">
                  Simulated 90d Forecast
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-[#171717] dark:text-white tabular-nums">
                  {formatNumber(whatIfResult.simulated.expectedDepartures, 1)}
                </div>
                <div className="mt-1 text-xs font-mono text-neutral-600 dark:text-neutral-300 tabular-nums">
                  {formatCAD(whatIfResult.simulated.expectedCostCAD, true)}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-800">
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  Modeled Net Change
                </div>
                <div
                  className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                    whatIfResult.deltaDepartures <= -0.05
                      ? "text-[#10B981]"
                      : "text-[#171717] dark:text-white"
                  }`}
                >
                  {whatIfResult.deltaDepartures > 0 ? "+" : ""}
                  {formatNumber(whatIfResult.deltaDepartures, 1)}
                </div>
                <div className="mt-1 text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                  {whatIfResult.deltaCostCAD > 0 ? "+" : ""}
                  {formatCAD(whatIfResult.deltaCostCAD, true)}
                </div>
              </div>
            </div>

            <div className="h-[250px]">
              <PlotlyChart data={whatIfChart.data} layout={whatIfChart.layout} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
