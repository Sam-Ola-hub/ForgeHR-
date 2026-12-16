import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, RotateCcw, Sparkles } from "lucide-react";
import type { Data, Layout } from "plotly.js";
import { PlotlyChart } from "../components/PlotlyChart";
import {
  aggregateForecasts,
  computePearsonCorrelation,
  isEligibleForHorizon,
  matchesFilters,
} from "../ml/workforceEngine";
import type {
  ExecutiveInsightsResponse,
  FilterState,
  WorkforceAnalyticsBundle,
} from "../types/workforce";
import { formatCAD, formatNumber, formatPct } from "../utils/formatters";

interface ExecutiveDashboardProps {
  bundle: WorkforceAnalyticsBundle;
  theme: "light" | "dark";
}

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({ bundle, theme }) => {
  const [filters, setFilters] = useState<FilterState>({
    department: "All",
    jobRole: "All",
    workLocation: "All",
    shiftPattern: "All",
  });

  const [aiInsights, setAiInsights] = useState<ExecutiveInsightsResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const departments = useMemo(
    () => Array.from(new Set(bundle.dataset.allRecords.map((r) => r.Department))).sort(),
    [bundle.dataset.allRecords]
  );
  const jobRoles = useMemo(() => {
    const pool =
      filters.department === "All"
        ? bundle.dataset.allRecords
        : bundle.dataset.allRecords.filter((r) => r.Department === filters.department);
    return Array.from(new Set(pool.map((r) => r.Job_Role))).sort();
  }, [bundle.dataset.allRecords, filters.department]);

  const workLocations = useMemo(
    () => Array.from(new Set(bundle.dataset.allRecords.map((r) => r.Work_Location))).sort(),
    [bundle.dataset.allRecords]
  );
  const shiftPatterns = useMemo(
    () => Array.from(new Set(bundle.dataset.allRecords.map((r) => r.Shift_Pattern))).sort(),
    [bundle.dataset.allRecords]
  );

  // Filtered partitions (kept strictly separate!)
  const filteredCurrentPreds = useMemo(
    () => bundle.currentPredictions.filter((p) => matchesFilters(p.employee, filters)),
    [bundle.currentPredictions, filters]
  );
  const filteredCurrent = useMemo(
    () => filteredCurrentPreds.map((p) => p.employee),
    [filteredCurrentPreds]
  );
  const filteredRecentExits = useMemo(
    () => bundle.dataset.recentExits.filter((r) => matchesFilters(r, filters)),
    [bundle.dataset.recentExits, filters]
  );
  const filteredEligibleHistorical = useMemo(
    () =>
      bundle.dataset.historical.filter(
        (r) =>
          matchesFilters(r, filters) &&
          isEligibleForHorizon(r, 90, bundle.dataset.referenceDate)
      ),
    [bundle.dataset.historical, bundle.dataset.referenceDate, filters]
  );

  // KPIs
  const kpis = useMemo(() => {
    const activeCount = filteredCurrent.length;
    const recentExitCount = filteredRecentExits.length;

    const histTotal = filteredEligibleHistorical.length;
    const histExits = filteredEligibleHistorical.filter((r) => r.Attrition_Within_90_Days === 1).length;
    const histRatePct = histTotal > 0 ? (histExits / histTotal) * 100 : 0;

    const satVals = filteredCurrent
      .map((r) => r.Job_Satisfaction_Score)
      .filter((v): v is number => v !== null);
    const avgSat = satVals.length > 0 ? satVals.reduce((s, v) => s + v, 0) / satVals.length : 0;

    const otVals = filteredCurrent
      .map((r) => r.Overtime_Hours_Last_30_Days)
      .filter((v): v is number => v !== null);
    const avgOt = otVals.length > 0 ? otVals.reduce((s, v) => s + v, 0) / otVals.length : 0;

    const forecast90 = aggregateForecasts(filteredCurrentPreds, 90, bundle.models.m90);

    return {
      activeCount,
      recentExitCount,
      histTotal,
      histExits,
      histRatePct,
      avgSat,
      avgOt,
      forecast90,
    };
  }, [filteredCurrent, filteredRecentExits, filteredEligibleHistorical, filteredCurrentPreds, bundle.models.m90]);

  const axisColor = theme === "dark" ? "#9CA3AF" : "#4B5563";
  const gridColor = theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const textColor = theme === "dark" ? "#F3F4F6" : "#171717";

  const baseLayout = useMemo<Partial<Layout>>(
    () => ({
      margin: { t: 24, r: 20, b: 48, l: 52 },
      font: { family: "DM Sans, sans-serif", color: textColor, size: 12 },
      xaxis: {
        color: axisColor,
        gridcolor: gridColor,
        zerolinecolor: gridColor,
      },
      yaxis: {
        color: axisColor,
        gridcolor: gridColor,
        zerolinecolor: gridColor,
      },
      hoverlabel: {
        bgcolor: theme === "dark" ? "#1F2937" : "#171717",
        font: { color: "#FFFFFF", family: "DM Sans, sans-serif", size: 12 },
      },
    }),
    [axisColor, gridColor, textColor, theme]
  );

  // 1. Historical Attrition Trends (Grouped by Quarterly Snapshot Cohort to avoid noisy single-month spikes while preserving chronological trend)
  const trendChart = useMemo(() => {
    const byQuarter = new Map<string, { total: number; exits: number; snapshots: Set<string> }>();
    for (const r of filteredEligibleHistorical) {
      const [year, monthStr] = r.Snapshot_Date.split("-");
      const m = Number(monthStr);
      const q = `${year} Q${Math.ceil(m / 3)}`;
      const entry = byQuarter.get(q) || { total: 0, exits: 0, snapshots: new Set<string>() };
      entry.total++;
      if (r.Attrition_Within_90_Days === 1) entry.exits++;
      entry.snapshots.add(r.Snapshot_Date);
      byQuarter.set(q, entry);
    }

    const keys = Array.from(byQuarter.keys()).sort();
    const rates = keys.map((k) => {
      const e = byQuarter.get(k)!;
      return e.total > 0 ? Number(((e.exits / e.total) * 100).toFixed(1)) : 0;
    });
    const hoverText = keys.map((k) => {
      const e = byQuarter.get(k)!;
      return `${k}<br>90-Day Rate: ${((e.exits / e.total) * 100).toFixed(1)}%<br>${e.exits} exits / ${e.total} cohort snapshots`;
    });

    const data: Partial<Data>[] = [
      {
        x: keys,
        y: rates,
        type: "scatter",
        mode: "lines+markers",
        line: { color: "#FF6B00", width: 3, shape: "spline" },
        marker: { color: "#FF6B00", size: 8, line: { color: "#FFFFFF", width: 1.5 } },
        fill: "tozeroy",
        fillcolor: theme === "dark" ? "rgba(255,107,0,0.14)" : "rgba(255,107,0,0.10)",
        text: hoverText,
        hoverinfo: "text",
        name: "90-Day Attrition Rate (%)",
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 18, r: 20, b: 44, l: 48 },
      yaxis: { ...baseLayout.yaxis, title: { text: "90d Attrition (%)" }, rangemode: "tozero" },
    };

    return { data, layout, empty: keys.length === 0 };
  }, [filteredEligibleHistorical, baseLayout, theme]);

  // 2. Attrition Rate by Department
  const deptAttritionChart = useMemo(() => {
    const map = new Map<string, { total: number; exits: number }>();
    for (const r of filteredEligibleHistorical) {
      const cur = map.get(r.Department) || { total: 0, exits: 0 };
      cur.total++;
      if (r.Attrition_Within_90_Days === 1) cur.exits++;
      map.set(r.Department, cur);
    }

    const rows = Array.from(map.entries())
      .map(([dept, stats]) => ({
        dept,
        rate: stats.total > 0 ? (stats.exits / stats.total) * 100 : 0,
        ...stats,
      }))
      .sort((a, b) => a.rate - b.rate);

    const data: Partial<Data>[] = [
      {
        y: rows.map((r) => r.dept),
        x: rows.map((r) => Number(r.rate.toFixed(1))),
        type: "bar",
        orientation: "h",
        marker: {
          color: rows.map((r) => (r.rate >= 25 ? "#FF6B00" : r.rate >= 18 ? "#FF8C42" : "#06B6D4")),
        },
        text: rows.map((r) => `${r.rate.toFixed(1)}% (${r.exits}/${r.total})`),
        textposition: "outside",
        hovertemplate: "<b>%{y}</b><br>90-Day Attrition: %{x:.1f}%<extra></extra>",
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 12, r: 72, b: 42, l: 124 },
      xaxis: {
        ...baseLayout.xaxis,
        title: { text: "Historical 90-Day Attrition (%)" },
        range: [0, Math.max(35, ...rows.map((r) => r.rate + 8))],
      },
      yaxis: { ...baseLayout.yaxis, automargin: true },
    };

    return { data, layout, empty: rows.length === 0 };
  }, [filteredEligibleHistorical, baseLayout]);

  // 3. Job Satisfaction vs Historical Attrition
  const satisfactionChart = useMemo(() => {
    const scores = [1, 2, 3, 4, 5];
    const stats = scores.map((s) => {
      const subset = filteredEligibleHistorical.filter((r) => Math.round(r.Job_Satisfaction_Score ?? 0) === s);
      const exits = subset.filter((r) => r.Attrition_Within_90_Days === 1).length;
      return {
        label: `Score ${s}`,
        total: subset.length,
        exits,
        rate: subset.length > 0 ? (exits / subset.length) * 100 : 0,
      };
    });

    const data: Partial<Data>[] = [
      {
        x: stats.map((s) => s.label),
        y: stats.map((s) => Number(s.rate.toFixed(1))),
        type: "bar",
        marker: {
          color: ["#EF4444", "#FF6B00", "#F59E0B", "#06B6D4", "#10B981"],
        },
        text: stats.map((s) => `${s.rate.toFixed(1)}%`),
        textposition: "outside",
        customdata: stats.map((s) => [s.exits, s.total]),
        hovertemplate:
          "<b>%{x}</b><br>Attrition Rate: %{y:.1f}%<br>%{customdata[0]} exits / %{customdata[1]} records<extra></extra>",
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 24, r: 20, b: 42, l: 48 },
      yaxis: {
        ...baseLayout.yaxis,
        title: { text: "90d Attrition (%)" },
        range: [0, Math.max(40, ...stats.map((s) => s.rate + 8))],
      },
    };

    return { data, layout, empty: filteredEligibleHistorical.length === 0 };
  }, [filteredEligibleHistorical, baseLayout]);

  // 4. Overtime and Workload Analysis (Heatmap of 90d Attrition by Overtime Bracket x Workload Score)
  const overtimeWorkloadChart = useMemo(() => {
    const otBrackets = [
      { label: "0–7h", min: 0, max: 7 },
      { label: "8–15h", min: 8, max: 15 },
      { label: "16–22h", min: 16, max: 22 },
      { label: "23–30h+", min: 23, max: 999 },
    ];
    const workloads = [1, 2, 3, 4, 5];

    const z: (number | null)[][] = workloads.map((wl) =>
      otBrackets.map((b) => {
        const sub = filteredEligibleHistorical.filter((r) => {
          const ot = r.Overtime_Hours_Last_30_Days ?? -1;
          const w = Math.round(r.Workload_Score ?? -1);
          return w === wl && ot >= b.min && ot <= b.max;
        });
        if (sub.length === 0) return null;
        const exits = sub.filter((r) => r.Attrition_Within_90_Days === 1).length;
        return Number(((exits / sub.length) * 100).toFixed(1));
      })
    );

    const textGrid: string[][] = workloads.map((wl, rIdx) =>
      otBrackets.map((_b, cIdx) => {
        const val = z[rIdx][cIdx];
        return val === null ? "—" : `${val.toFixed(0)}%`;
      })
    );

    const data: Partial<Data>[] = [
      {
        x: otBrackets.map((b) => b.label),
        y: workloads.map((w) => `Workload ${w}`),
        z,
        type: "heatmap",
        colorscale: [
          [0, "#10B981"],
          [0.35, "#F59E0B"],
          [0.7, "#FF6B00"],
          [1, "#DC2626"],
        ],
        text: textGrid as unknown as string[],
        texttemplate: "%{text}",
        hovertemplate: "%{y} · Overtime %{x}<br>90d Attrition: %{z:.1f}%<extra></extra>",
        colorbar: { title: { text: "%" }, thickness: 12 },
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 16, r: 50, b: 44, l: 88 },
      xaxis: { ...baseLayout.xaxis, title: { text: "Overtime (Last 30 Days)" } },
    };

    return { data, layout, empty: filteredEligibleHistorical.length === 0 };
  }, [filteredEligibleHistorical, baseLayout]);

  // 5. Employee Retention Factors (Mean comparison: Resigned vs Retained standardized gap)
  const retentionFactorsChart = useMemo(() => {
    const metrics: { key: keyof typeof filteredEligibleHistorical[0]; label: string }[] = [
      { key: "Job_Satisfaction_Score", label: "Job Satisfaction" },
      { key: "Engagement_Score", label: "Engagement" },
      { key: "Manager_Support_Score", label: "Manager Support" },
      { key: "Work_Life_Balance_Score", label: "Work-Life Balance" },
      { key: "Overtime_Hours_Last_30_Days", label: "Monthly Overtime" },
      { key: "Workload_Score", label: "Workload Pressure" },
      { key: "Months_Since_Last_Promotion", label: "Months Since Promo" },
    ];

    const retained = filteredEligibleHistorical.filter((r) => r.Attrition_Within_90_Days === 0);
    const resigned = filteredEligibleHistorical.filter((r) => r.Attrition_Within_90_Days === 1);

    const diffs = metrics
      .map((m) => {
        const retVals = retained.map((r) => r[m.key]).filter((v): v is number => typeof v === "number");
        const resVals = resigned.map((r) => r[m.key]).filter((v): v is number => typeof v === "number");
        if (retVals.length === 0 || resVals.length === 0) {
          return { label: m.label, gapPct: 0, retAvg: 0, resAvg: 0 };
        }
        const retAvg = retVals.reduce((s, v) => s + v, 0) / retVals.length;
        const resAvg = resVals.reduce((s, v) => s + v, 0) / resVals.length;
        const pooledMean = (retAvg + resAvg) / 2 || 1;
        // Positive = higher in retained (protective); Negative = higher in resigned (strain)
        const gapPct = ((retAvg - resAvg) / pooledMean) * 100;
        return { label: m.label, gapPct, retAvg, resAvg };
      })
      .sort((a, b) => a.gapPct - b.gapPct);

    const data: Partial<Data>[] = [
      {
        y: diffs.map((d) => d.label),
        x: diffs.map((d) => Number(d.gapPct.toFixed(1))),
        type: "bar",
        orientation: "h",
        marker: {
          color: diffs.map((d) => (d.gapPct >= 0 ? "#10B981" : "#FF6B00")),
        },
        customdata: diffs.map((d) => [d.retAvg.toFixed(1), d.resAvg.toFixed(1)]),
        hovertemplate:
          "<b>%{y}</b><br>Retained vs Resigned Gap: %{x:+.1f}%<br>Retained Avg: %{customdata[0]} | Resigned Avg: %{customdata[1]}<extra></extra>",
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 16, r: 24, b: 44, l: 138 },
      xaxis: {
        ...baseLayout.xaxis,
        title: { text: "Relative Difference (Retained vs. Resigned %)" },
      },
      yaxis: { ...baseLayout.yaxis, automargin: true },
    };

    return { data, layout, empty: retained.length === 0 || resigned.length === 0 };
  }, [filteredEligibleHistorical, baseLayout]);

  // 6. Departmental Workforce Distribution (Current active employees stacked by Work Location)
  const distributionChart = useMemo(() => {
    const depts = Array.from(new Set(filteredCurrent.map((r) => r.Department))).sort();
    const locs = Array.from(new Set(filteredCurrent.map((r) => r.Work_Location))).sort();
    const palette = ["#FF6B00", "#8B5CF6", "#06B6D4", "#10B981", "#F59E0B"];

    const data: Partial<Data>[] = locs.map((loc, idx) => ({
      x: depts,
      y: depts.map((d) => filteredCurrent.filter((r) => r.Department === d && r.Work_Location === loc).length),
      name: loc,
      type: "bar",
      marker: { color: palette[idx % palette.length] },
    }));

    const layout: Partial<Layout> = {
      ...baseLayout,
      barmode: "stack",
      margin: { t: 18, r: 20, b: 64, l: 48 },
      legend: { orientation: "h", y: 1.14, x: 0 },
      yaxis: { ...baseLayout.yaxis, title: { text: "Active Employees" } },
    };

    return { data, layout, empty: filteredCurrent.length === 0 };
  }, [filteredCurrent, baseLayout]);

  // 7. Correlation Heatmap
  const correlationChart = useMemo(() => {
    const vars: { key: keyof typeof filteredEligibleHistorical[0]; label: string }[] = [
      { key: "Attrition_Within_90_Days", label: "Attrition (90d)" },
      { key: "Job_Satisfaction_Score", label: "Satisfaction" },
      { key: "Engagement_Score", label: "Engagement" },
      { key: "Overtime_Hours_Last_30_Days", label: "Overtime" },
      { key: "Workload_Score", label: "Workload" },
      { key: "Manager_Support_Score", label: "Mgr Support" },
      { key: "Work_Life_Balance_Score", label: "Work-Life" },
      { key: "Annual_Salary_CAD", label: "Salary (CAD)" },
      { key: "Tenure_Months", label: "Tenure" },
      { key: "Months_Since_Last_Promotion", label: "Since Promo" },
    ];

    const series = vars.map((v) =>
      filteredEligibleHistorical.map((r) => Number(r[v.key] ?? 0))
    );

    const z: number[][] = vars.map((_v1, i) =>
      vars.map((_v2, j) => Number(computePearsonCorrelation(series[i], series[j]).toFixed(2)))
    );

    const data: Partial<Data>[] = [
      {
        x: vars.map((v) => v.label),
        y: vars.map((v) => v.label),
        z,
        type: "heatmap",
        zmin: -1,
        zmax: 1,
        colorscale: [
          [0, "#06B6D4"],
          [0.5, theme === "dark" ? "#1F2937" : "#F8F9FC"],
          [1, "#FF6B00"],
        ],
        text: z.map((row) => row.map((v) => v.toFixed(2))) as unknown as string[],
        texttemplate: "%{text}",
        textfont: { size: 10 },
        hovertemplate: "%{x} vs %{y}<br>Pearson r = %{z:.2f}<extra></extra>",
        colorbar: { title: { text: "r" }, thickness: 12 },
      },
    ];

    const layout: Partial<Layout> = {
      ...baseLayout,
      margin: { t: 16, r: 50, b: 84, l: 104 },
      xaxis: { ...baseLayout.xaxis, tickangle: -30 },
      yaxis: { ...baseLayout.yaxis, autorange: "reversed" },
    };

    return { data, layout, empty: filteredEligibleHistorical.length < 5 };
  }, [filteredEligibleHistorical, baseLayout, theme]);

  // Gemini Executive Summary Request
  const fetchExecutiveSummary = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const deptSummary = departments.map((d) => {
        const sub = filteredEligibleHistorical.filter((r) => r.Department === d);
        const ex = sub.filter((r) => r.Attrition_Within_90_Days === 1).length;
        const cur = filteredCurrent.filter((r) => r.Department === d).length;
        return {
          department: d,
          activeHeadcount: cur,
          historicalEligibleCount: sub.length,
          historical90dAttritionPct: sub.length > 0 ? Number(((ex / sub.length) * 100).toFixed(1)) : null,
        };
      });

      const payload = {
        activeFilters: filters,
        kpis: {
          activeEmployees: kpis.activeCount,
          recentResignations: kpis.recentExitCount,
          historicalEligibleObservations: kpis.histTotal,
          historical90dAttritionPct: Number(kpis.histRatePct.toFixed(1)),
          avgCurrentSatisfaction: Number(kpis.avgSat.toFixed(2)),
          avgCurrentOvertimeHours: Number(kpis.avgOt.toFixed(1)),
          expectedDeparturesNext90d: Number(kpis.forecast90.expectedDepartures.toFixed(1)),
          expectedDepartures95CI: [
            Number(kpis.forecast90.ciLowDepartures.toFixed(1)),
            Number(kpis.forecast90.ciHighDepartures.toFixed(1)),
          ],
          estimatedReplacementExposureCAD: Math.round(kpis.forecast90.expectedCostCAD),
        },
        departmentBreakdown: deptSummary,
        topModelDrivers: bundle.models.m90.topFactors.slice(0, 6).map((f) => ({
          factor: f.label,
          standardizedLogOdds: Number(f.standardizedWeight.toFixed(3)),
          direction: f.direction,
        })),
      };

      const res = await fetch("/api/insights/executive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `Request failed (${res.status})`);
      }
      setAiInsights(json as ExecutiveInsightsResponse);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to generate executive summary.");
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    fetchExecutiveSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle]);

  const hasActiveFilters =
    filters.department !== "All" ||
    filters.jobRole !== "All" ||
    filters.workLocation !== "All" ||
    filters.shiftPattern !== "All";

  const resetFilters = () => {
    setFilters({ department: "All", jobRole: "All", workLocation: "All", shiftPattern: "All" });
  };

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1.5">
                Department
              </label>
              <select
                value={filters.department}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, department: e.target.value, jobRole: "All" }))
                }
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                <option value="All">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1.5">
                Job Role
              </label>
              <select
                value={filters.jobRole}
                onChange={(e) => setFilters((prev) => ({ ...prev, jobRole: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                <option value="All">All Job Roles</option>
                {jobRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1.5">
                Work Location
              </label>
              <select
                value={filters.workLocation}
                onChange={(e) => setFilters((prev) => ({ ...prev, workLocation: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                <option value="All">All Locations</option>
                {workLocations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1.5">
                Shift Pattern
              </label>
              <select
                value={filters.shiftPattern}
                onChange={(e) => setFilters((prev) => ({ ...prev, shiftPattern: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                <option value="All">All Shifts</option>
                {shiftPatterns.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg text-xs font-semibold bg-[#FFF0E5] dark:bg-[#FF6B00]/15 text-[#FF6B00] hover:bg-[#FFE2CC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      </section>

      {/* 7 Executive KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4">
        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Total Active Employees
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#171717] dark:text-white tabular-nums">
            {kpis.activeCount}
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            Snapshot {bundle.dataset.referenceDate}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Recent Resignations
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#FF6B00] tabular-nums">
            {kpis.recentExitCount}
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            Last reporting month
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Historical 90d Attrition
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#171717] dark:text-white tabular-nums">
            {formatPct(kpis.histRatePct)}
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            {kpis.histExits} exits / {kpis.histTotal} eligible
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Avg Job Satisfaction
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#10B981] tabular-nums">
            {formatNumber(kpis.avgSat, 2)}
            <span className="text-sm font-normal text-neutral-400"> / 5</span>
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            Active workforce mean
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Avg Monthly Overtime
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#171717] dark:text-white tabular-nums">
            {formatNumber(kpis.avgOt, 1)}
            <span className="text-sm font-normal text-neutral-400"> hrs</span>
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            Last 30 days mean
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Expected 90d Departures
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#FF6B00] tabular-nums">
            {formatNumber(kpis.forecast90.expectedDepartures, 1)}
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            95% CI: {formatNumber(kpis.forecast90.ciLowDepartures, 1)}–
            {formatNumber(kpis.forecast90.ciHighDepartures, 1)}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Est. Replacement Cost
          </div>
          <div className="mt-2 font-mono text-xl font-bold text-[#171717] dark:text-white tabular-nums truncate">
            {formatCAD(kpis.forecast90.expectedCostCAD, true)}
          </div>
          <div className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
            90d model exposure
          </div>
        </div>
      </section>

      {/* AI-Generated Executive Briefing */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-neutral-800">
          <div>
            <h2 className="font-display font-bold text-base sm:text-lg text-[#171717] dark:text-white">
              Executive Workforce Briefing
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Descriptive, diagnostic, and prescriptive synthesis grounded in active filters and model outputs
            </p>
          </div>
          <button
            type="button"
            onClick={fetchExecutiveSummary}
            disabled={aiLoading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#FF6B00] hover:bg-[#E56000] text-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{aiLoading ? "Synthesizing..." : "Refresh AI Summary"}</span>
          </button>
        </div>

        {aiError && (
          <div className="mt-4 p-4 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex items-start gap-3 text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>{aiError}</div>
          </div>
        )}

        {aiLoading && !aiInsights && (
          <div className="mt-4 space-y-3 animate-pulse">
            <div className="h-5 bg-neutral-200 dark:bg-neutral-800 rounded w-2/3" />
            <div className="h-4 bg-neutral-100 dark:bg-neutral-800/70 rounded w-full" />
            <div className="h-4 bg-neutral-100 dark:bg-neutral-800/70 rounded w-5/6" />
          </div>
        )}

        {aiInsights && (
          <div className="mt-4 space-y-4">
            <div>
              <h3 className="font-display font-semibold text-base text-[#171717] dark:text-white">
                {aiInsights.headline}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                {aiInsights.executiveSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
              <div>
                <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
                  Key Diagnostic Associations
                </h4>
                <ul className="space-y-2 text-sm text-neutral-700 dark:text-neutral-300">
                  {aiInsights.keyDrivers.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="font-mono text-xs font-semibold text-[#FF6B00] mt-0.5">
                        0{idx + 1}.
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
                  Supportive Workforce Recommendations
                </h4>
                <ul className="space-y-2 text-sm text-neutral-700 dark:text-neutral-300">
                  {aiInsights.supportiveRecommendations.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="font-mono text-xs font-semibold text-[#10B981] mt-0.5">
                        0{idx + 1}.
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
              {aiInsights.methodologicalNote}
            </div>
          </div>
        )}
      </section>

      {/* Primary Charts Row 1 */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Historical Employee Attrition Trends
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              90-day follow-up resignation rate by quarterly snapshot cohort (snapshot rates, not monthly headcounts)
            </p>
          </div>
          <div className="h-[290px]">
            {trendChart.empty ? (
              <div className="h-full flex items-center justify-center text-sm text-neutral-500">
                No eligible historical cohorts match the active filters.
              </div>
            ) : (
              <PlotlyChart data={trendChart.data} layout={trendChart.layout} />
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Attrition Rate by Department
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Historical 90-day attrition rate across eligible departmental observation records
            </p>
          </div>
          <div className="h-[290px]">
            {deptAttritionChart.empty ? (
              <div className="h-full flex items-center justify-center text-sm text-neutral-500">
                No departmental historical data for active filters.
              </div>
            ) : (
              <PlotlyChart data={deptAttritionChart.data} layout={deptAttritionChart.layout} />
            )}
          </div>
        </div>
      </section>

      {/* Primary Charts Row 2 */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Job Satisfaction vs. Historical Attrition
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Observed 90-day attrition rate grouped by employee satisfaction score (1 = low, 5 = high)
            </p>
          </div>
          <div className="h-[290px]">
            {satisfactionChart.empty ? (
              <div className="h-full flex items-center justify-center text-sm text-neutral-500">
                No data matching current filters.
              </div>
            ) : (
              <PlotlyChart data={satisfactionChart.data} layout={satisfactionChart.layout} />
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Overtime &amp; Workload Compounding Analysis
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Historical 90-day attrition rate (%) across monthly overtime brackets and workload intensity
            </p>
          </div>
          <div className="h-[290px]">
            {overtimeWorkloadChart.empty ? (
              <div className="h-full flex items-center justify-center text-sm text-neutral-500">
                No data matching current filters.
              </div>
            ) : (
              <PlotlyChart data={overtimeWorkloadChart.data} layout={overtimeWorkloadChart.layout} />
            )}
          </div>
        </div>
      </section>

      {/* Primary Charts Row 3 */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Employee Retention vs. Strain Factors
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Relative percentage gap between retained (green) and resigned (orange) historical cohorts
            </p>
          </div>
          <div className="h-[290px]">
            {retentionFactorsChart.empty ? (
              <div className="h-full flex items-center justify-center text-sm text-neutral-500">
                Requires both retained and resigned observations in current filter slice.
              </div>
            ) : (
              <PlotlyChart data={retentionFactorsChart.data} layout={retentionFactorsChart.layout} />
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
              Departmental Workforce Distribution
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Current active headcount ({kpis.activeCount}) segmented by Alberta operating site
            </p>
          </div>
          <div className="h-[290px]">
            {distributionChart.empty ? (
              <div className="h-full flex items-center justify-center text-sm text-neutral-500">
                No active employees match the selected filters.
              </div>
            ) : (
              <PlotlyChart data={distributionChart.data} layout={distributionChart.layout} />
            )}
          </div>
        </div>
      </section>

      {/* Correlation Heatmap Full-Width */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
        <div className="mb-3">
          <h3 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
            Workforce Variable Correlation Heat Map
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            Linear Pearson correlations (r) across eligible historical observations. Association does not establish causation.
          </p>
        </div>
        <div className="h-[380px]">
          {correlationChart.empty ? (
            <div className="h-full flex items-center justify-center text-sm text-neutral-500">
              Insufficient filtered records to compute correlation matrix.
            </div>
          ) : (
            <PlotlyChart data={correlationChart.data} layout={correlationChart.layout} />
          )}
        </div>
      </section>
    </div>
  );
};
