import type {
  CurrentEmployeePrediction,
  DatasetPartition,
  DepartmentalForecast,
  EmployeeRecord,
  FilterState,
  ForecastSummary,
  SimulatorProfileInput,
  TrainedHorizonModel,
  WhatIfAdjustments,
  WorkforceAnalyticsBundle,
} from "../types/workforce";
import { predictWithModel, trainLogisticHorizonModel, transformRecord } from "./logisticRegression";

export function diffDays(startIso: string, endIso: string): number | null {
  const t1 = Date.parse(`${startIso}T00:00:00Z`);
  const t2 = Date.parse(`${endIso}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

export function isEligibleForHorizon(
  record: EmployeeRecord,
  horizonDays: 30 | 60 | 90,
  referenceDate: string
): boolean {
  const followUp = diffDays(record.Snapshot_Date, referenceDate);
  if (followUp === null || followUp < horizonDays) return false;
  if (record.Attrition_Within_90_Days !== 0 && record.Attrition_Within_90_Days !== 1) return false;

  if (horizonDays < 90 && record.Attrition_Within_90_Days === 1) {
    // Require valid Exit_Date to verify 30d or 60d resignation window
    const exitGap = diffDays(record.Snapshot_Date, record.Exit_Date);
    if (exitGap === null || exitGap < 0) return false;
  }
  return true;
}

export function getHorizonLabel(record: EmployeeRecord, horizonDays: 30 | 60 | 90): number {
  if (horizonDays === 90) {
    return record.Attrition_Within_90_Days === 1 ? 1 : 0;
  }
  if (record.Attrition_Within_90_Days !== 1) return 0;
  const exitGap = diffDays(record.Snapshot_Date, record.Exit_Date);
  if (exitGap === null) return 0;
  return exitGap <= horizonDays ? 1 : 0;
}

function buildRepresentativeProfile(current: EmployeeRecord[]): EmployeeRecord {
  const modeOf = (vals: string[]) => {
    const counts = new Map<string, number>();
    for (const v of vals) counts.set(v, (counts.get(v) || 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "Unknown";
  };
  const medianOf = (vals: (number | null)[]) => {
    const valid = vals.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
    if (valid.length === 0) return 0;
    const mid = Math.floor(valid.length / 2);
    return valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
  };

  return {
    Employee_ID: "REP-PROFILE",
    Record_Type: "Current",
    Snapshot_Date: "2026-12-01",
    Department: modeOf(current.map((r) => r.Department)),
    Job_Role: modeOf(current.map((r) => r.Job_Role)),
    Work_Location: modeOf(current.map((r) => r.Work_Location)),
    Work_Arrangement: modeOf(current.map((r) => r.Work_Arrangement)),
    Shift_Pattern: modeOf(current.map((r) => r.Shift_Pattern)),
    Employment_Type: modeOf(current.map((r) => r.Employment_Type)),
    Hire_Date: "2020-01-01",
    Tenure_Months: medianOf(current.map((r) => r.Tenure_Months)),
    Annual_Salary_CAD: medianOf(current.map((r) => r.Annual_Salary_CAD)),
    Overtime_Hours_Last_30_Days: medianOf(current.map((r) => r.Overtime_Hours_Last_30_Days)),
    Workload_Score: medianOf(current.map((r) => r.Workload_Score)),
    Job_Satisfaction_Score: medianOf(current.map((r) => r.Job_Satisfaction_Score)),
    Work_Life_Balance_Score: medianOf(current.map((r) => r.Work_Life_Balance_Score)),
    Manager_Support_Score: medianOf(current.map((r) => r.Manager_Support_Score)),
    Engagement_Score: medianOf(current.map((r) => r.Engagement_Score)),
    Performance_Rating: medianOf(current.map((r) => r.Performance_Rating)),
    Training_Hours_Last_90_Days: medianOf(current.map((r) => r.Training_Hours_Last_90_Days)),
    Absence_Days_Last_90_Days: medianOf(current.map((r) => r.Absence_Days_Last_90_Days)),
    Months_Since_Last_Promotion: medianOf(current.map((r) => r.Months_Since_Last_Promotion)),
    Estimated_Replacement_Cost_CAD: medianOf(current.map((r) => r.Estimated_Replacement_Cost_CAD)),
    Attrition_Within_90_Days: null,
    Exit_Date: "",
    Employment_Status: "Active",
  };
}

export function buildWorkforceAnalytics(dataset: DatasetPartition): WorkforceAnalyticsBundle {
  const prepHorizon = (days: 30 | 60 | 90) =>
    dataset.historical
      .filter((r) => isEligibleForHorizon(r, days, dataset.referenceDate))
      .map((r) => ({ record: r, label: getHorizonLabel(r, days) }));

  const m30 = trainLogisticHorizonModel(30, prepHorizon(30));
  const m60 = trainLogisticHorizonModel(60, prepHorizon(60));
  const m90 = trainLogisticHorizonModel(90, prepHorizon(90));

  const currentPredictions: CurrentEmployeePrediction[] = dataset.current.map((emp) => ({
    employee: emp,
    pred30: m30.supported ? predictWithModel(m30, emp) : null,
    pred60: m60.supported ? predictWithModel(m60, emp) : null,
    pred90: predictWithModel(m90, emp),
  }));

  const representativeProfile = buildRepresentativeProfile(dataset.current);

  return {
    dataset,
    models: { m30, m60, m90 },
    currentPredictions,
    representativeProfile,
  };
}

export function matchesFilters(record: EmployeeRecord, filters: FilterState): boolean {
  if (filters.department !== "All" && record.Department !== filters.department) return false;
  if (filters.jobRole !== "All" && record.Job_Role !== filters.jobRole) return false;
  if (filters.workLocation !== "All" && record.Work_Location !== filters.workLocation) return false;
  if (filters.shiftPattern !== "All" && record.Shift_Pattern !== filters.shiftPattern) return false;
  return true;
}

export function aggregateForecasts(
  predictions: CurrentEmployeePrediction[],
  horizonDays: 30 | 60 | 90,
  model: TrainedHorizonModel
): ForecastSummary {
  if (!model.supported) {
    return {
      horizonDays,
      supported: false,
      unsupportedReason: model.unsupportedReason,
      expectedDepartures: 0,
      ciLowDepartures: 0,
      ciHighDepartures: 0,
      expectedRatePct: 0,
      expectedCostCAD: 0,
      ciLowCostCAD: 0,
      ciHighCostCAD: 0,
    };
  }

  let expDep = 0;
  let expCost = 0;
  const d = model.weights.length;
  const gradDep = new Array(d).fill(0);
  const gradCost = new Array(d).fill(0);

  for (const item of predictions) {
    const pred =
      horizonDays === 30 ? item.pred30 : horizonDays === 60 ? item.pred60 : item.pred90;
    if (!pred) continue;
    const cost = item.employee.Estimated_Replacement_Cost_CAD ?? 0;
    const p = pred.probability;
    const dp = p * (1 - p);

    expDep += p;
    expCost += p * cost;

    if (d > 0) {
      const x = transformRecord(item.employee, model.preprocessor);
      for (let j = 0; j < d; j++) {
        gradDep[j] += dp * x[j];
        gradCost[j] += cost * dp * x[j];
      }
    }
  }

  let varDep = 0;
  let varCost = 0;
  for (let j = 0; j < d; j++) {
    for (let k = 0; k < d; k++) {
      const cov = model.covarianceMatrix[j][k];
      varDep += gradDep[j] * cov * gradDep[k];
      varCost += gradCost[j] * cov * gradCost[k];
    }
  }

  const seDep = Math.sqrt(Math.max(0, varDep));
  const seCost = Math.sqrt(Math.max(0, varCost));
  const n = predictions.length;

  return {
    horizonDays,
    supported: true,
    expectedDepartures: expDep,
    ciLowDepartures: Math.max(0, expDep - 1.96 * seDep),
    ciHighDepartures: Math.min(n, expDep + 1.96 * seDep),
    expectedRatePct: n > 0 ? (expDep / n) * 100 : 0,
    expectedCostCAD: expCost,
    ciLowCostCAD: Math.max(0, expCost - 1.96 * seCost),
    ciHighCostCAD: expCost + 1.96 * seCost,
  };
}

export function computeDepartmentalForecasts(
  bundle: WorkforceAnalyticsBundle,
  predictions: CurrentEmployeePrediction[]
): DepartmentalForecast[] {
  const departments = Array.from(new Set(bundle.dataset.current.map((r) => r.Department))).sort();
  return departments.map((dept) => {
    const deptPreds = predictions.filter((p) => p.employee.Department === dept);
    const activeCount = deptPreds.length;

    let exp90 = 0;
    let low90 = 0;
    let high90 = 0;
    let cost90 = 0;
    for (const p of deptPreds) {
      const c = p.employee.Estimated_Replacement_Cost_CAD ?? 0;
      exp90 += p.pred90.probability;
      low90 += p.pred90.ciLow;
      high90 += p.pred90.ciHigh;
      cost90 += p.pred90.probability * c;
    }

    const histDept = bundle.dataset.historical.filter(
      (r) =>
        r.Department === dept && isEligibleForHorizon(r, 90, bundle.dataset.referenceDate)
    );
    const histExits = histDept.filter((r) => r.Attrition_Within_90_Days === 1).length;

    return {
      department: dept,
      activeCount,
      expectedDepartures90: exp90,
      ciLowDepartures90: low90,
      ciHighDepartures90: high90,
      expectedRatePct90: activeCount > 0 ? (exp90 / activeCount) * 100 : 0,
      expectedCostCAD90: cost90,
      historicalRatePct90: histDept.length > 0 ? (histExits / histDept.length) * 100 : 0,
      historicalEligibleCount: histDept.length,
    };
  });
}

export function computeWhatIfScenario(
  bundle: WorkforceAnalyticsBundle,
  adjustments: WhatIfAdjustments
): {
  baseline: ForecastSummary;
  simulated: ForecastSummary;
  simulatedByDepartment: DepartmentalForecast[];
  deltaDepartures: number;
  deltaCostCAD: number;
  pctReductionDepartures: number;
} {
  const baseline = aggregateForecasts(bundle.currentPredictions, 90, bundle.models.m90);

  const simulatedPreds: CurrentEmployeePrediction[] = bundle.dataset.current.map((emp) => {
    const baseSalary = emp.Annual_Salary_CAD ?? 100000;
    const baseOt = emp.Overtime_Hours_Last_30_Days ?? 12;
    const baseSat = emp.Job_Satisfaction_Score ?? 3;
    const baseWork = emp.Workload_Score ?? 3;
    const baseMgr = emp.Manager_Support_Score ?? 3;

    const newSalary = baseSalary * (1 + adjustments.salaryIncreasePct / 100);
    // Replacement cost scales at 45% of salary (matching dataset convention)
    const newReplCost = Math.round(newSalary * 0.45);

    const adjusted: EmployeeRecord = {
      ...emp,
      Annual_Salary_CAD: newSalary,
      Estimated_Replacement_Cost_CAD: newReplCost,
      Overtime_Hours_Last_30_Days: Math.max(0, baseOt * (1 - adjustments.overtimeReductionPct / 100)),
      Job_Satisfaction_Score: Math.min(5, Math.max(1, baseSat + adjustments.satisfactionDelta)),
      Workload_Score: Math.min(5, Math.max(1, baseWork - adjustments.workloadReduction)),
      Manager_Support_Score: Math.min(5, Math.max(1, baseMgr + adjustments.managerSupportDelta)),
    };

    return {
      employee: adjusted,
      pred30: bundle.models.m30.supported ? predictWithModel(bundle.models.m30, adjusted) : null,
      pred60: bundle.models.m60.supported ? predictWithModel(bundle.models.m60, adjusted) : null,
      pred90: predictWithModel(bundle.models.m90, adjusted),
    };
  });

  const simulated = aggregateForecasts(simulatedPreds, 90, bundle.models.m90);
  const simulatedByDepartment = computeDepartmentalForecasts(bundle, simulatedPreds);
  const deltaDepartures = simulated.expectedDepartures - baseline.expectedDepartures;
  const deltaCostCAD = simulated.expectedCostCAD - baseline.expectedCostCAD;
  const pctReductionDepartures =
    baseline.expectedDepartures > 0
      ? ((baseline.expectedDepartures - simulated.expectedDepartures) / baseline.expectedDepartures) * 100
      : 0;

  return {
    baseline,
    simulated,
    simulatedByDepartment,
    deltaDepartures,
    deltaCostCAD,
    pctReductionDepartures,
  };
}

export function buildSurfaceGrid(
  bundle: WorkforceAnalyticsBundle,
  overtimeValues: number[],
  satisfactionValues: number[]
): number[][] {
  // Z[yIdx][xIdx] for Plotly surface
  return satisfactionValues.map((sat) =>
    overtimeValues.map((ot) => {
      const profile: EmployeeRecord = {
        ...bundle.representativeProfile,
        Overtime_Hours_Last_30_Days: ot,
        Job_Satisfaction_Score: sat,
      };
      const pred = predictWithModel(bundle.models.m90, profile);
      return Number((pred.probability * 100).toFixed(2));
    })
  );
}

export function toEmployeeRecord(input: SimulatorProfileInput): EmployeeRecord {
  return {
    Employee_ID: "HYPOTHETICAL-SIM",
    Record_Type: "Current",
    Snapshot_Date: "2026-12-01",
    Department: input.Department,
    Job_Role: input.Job_Role,
    Work_Location: input.Work_Location,
    Work_Arrangement: input.Work_Arrangement,
    Shift_Pattern: input.Shift_Pattern,
    Employment_Type: input.Employment_Type,
    Hire_Date: "2020-01-01",
    Tenure_Months: input.Tenure_Months,
    Annual_Salary_CAD: input.Annual_Salary_CAD,
    Overtime_Hours_Last_30_Days: input.Overtime_Hours_Last_30_Days,
    Workload_Score: input.Workload_Score,
    Job_Satisfaction_Score: input.Job_Satisfaction_Score,
    Work_Life_Balance_Score: input.Work_Life_Balance_Score,
    Manager_Support_Score: input.Manager_Support_Score,
    Engagement_Score: input.Engagement_Score,
    Performance_Rating: input.Performance_Rating,
    Training_Hours_Last_90_Days: input.Training_Hours_Last_90_Days,
    Absence_Days_Last_90_Days: input.Absence_Days_Last_90_Days,
    Months_Since_Last_Promotion: input.Months_Since_Last_Promotion,
    Estimated_Replacement_Cost_CAD: Math.round(input.Annual_Salary_CAD * 0.45),
    Attrition_Within_90_Days: null,
    Exit_Date: "",
    Employment_Status: "Active",
  };
}

export function computePearsonCorrelation(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 1e-12 ? num / denom : 0;
}
