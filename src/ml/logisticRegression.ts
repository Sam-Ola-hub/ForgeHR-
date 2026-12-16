import type {
  EmployeeRecord,
  FeatureImportanceItem,
  ModelMetrics,
  PredictionWithUncertainty,
  Preprocessor,
  TrainedHorizonModel,
} from "../types/workforce";
import { dotProduct, invertMatrix, sigmoid, solveLinearSystem } from "./matrix";

export const NUMERICAL_FEATURES: { key: keyof EmployeeRecord; label: string }[] = [
  { key: "Tenure_Months", label: "Tenure (Months)" },
  { key: "Annual_Salary_CAD", label: "Annual Salary (CAD)" },
  { key: "Overtime_Hours_Last_30_Days", label: "Monthly Overtime (hrs)" },
  { key: "Workload_Score", label: "Workload Score (1-5)" },
  { key: "Job_Satisfaction_Score", label: "Job Satisfaction (1-5)" },
  { key: "Work_Life_Balance_Score", label: "Work-Life Balance (1-5)" },
  { key: "Manager_Support_Score", label: "Manager Support (1-5)" },
  { key: "Engagement_Score", label: "Employee Engagement (0-100)" },
  { key: "Performance_Rating", label: "Performance Rating (1-5)" },
  { key: "Training_Hours_Last_90_Days", label: "Training Hours (90d)" },
  { key: "Absence_Days_Last_90_Days", label: "Absence Days (90d)" },
  { key: "Months_Since_Last_Promotion", label: "Months Since Promotion" },
];

export const CATEGORICAL_FEATURES: { key: keyof EmployeeRecord; label: string }[] = [
  { key: "Department", label: "Department" },
  { key: "Job_Role", label: "Job Role" },
  { key: "Work_Location", label: "Work Location" },
  { key: "Work_Arrangement", label: "Work Arrangement" },
  { key: "Shift_Pattern", label: "Shift Pattern" },
  { key: "Employment_Type", label: "Employment Type" },
];

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function fitPreprocessorOnTraining(trainRecords: EmployeeRecord[]): Preprocessor {
  const numericalMedians: Record<string, number> = {};
  const numericalMeans: Record<string, number> = {};
  const numericalStds: Record<string, number> = {};
  let imputedCountTrain = 0;

  for (const feat of NUMERICAL_FEATURES) {
    const vals: number[] = [];
    for (const r of trainRecords) {
      const v = r[feat.key] as number | null;
      if (typeof v === "number" && Number.isFinite(v)) vals.push(v);
      else imputedCountTrain++;
    }
    const median = computeMedian(vals);
    numericalMedians[feat.key] = median;

    const filled = trainRecords.map((r) => {
      const v = r[feat.key] as number | null;
      return typeof v === "number" && Number.isFinite(v) ? v : median;
    });
    const mean = filled.reduce((s, x) => s + x, 0) / Math.max(1, filled.length);
    const variance = filled.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, filled.length);
    numericalMeans[feat.key] = mean;
    numericalStds[feat.key] = Math.sqrt(variance) > 1e-8 ? Math.sqrt(variance) : 1;
  }

  const categoricalModes: Record<string, string> = {};
  const categoricalLevels: Record<string, string[]> = {};
  const categoricalReference: Record<string, string> = {};

  for (const feat of CATEGORICAL_FEATURES) {
    const counts = new Map<string, number>();
    for (const r of trainRecords) {
      const raw = String(r[feat.key] ?? "").trim();
      if (raw) {
        counts.set(raw, (counts.get(raw) || 0) + 1);
      } else {
        imputedCountTrain++;
      }
    }
    const sortedLevels = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const mode = sortedLevels[0]?.[0] || "Unknown";
    categoricalModes[feat.key] = mode;
    // Reference category = most frequent (mode), non-reference = remaining sorted alphabetically
    categoricalReference[feat.key] = mode;
    categoricalLevels[feat.key] = sortedLevels
      .slice(1)
      .map(([lvl]) => lvl)
      .sort((a, b) => a.localeCompare(b));
  }

  const featureNames: string[] = [];
  const featureLabels: string[] = [];

  for (const feat of NUMERICAL_FEATURES) {
    featureNames.push(feat.key);
    featureLabels.push(feat.label);
  }
  for (const feat of CATEGORICAL_FEATURES) {
    for (const lvl of categoricalLevels[feat.key]) {
      featureNames.push(`${feat.key}::${lvl}`);
      featureLabels.push(`${feat.label}: ${lvl}`);
    }
  }

  return {
    numericalMeans,
    numericalStds,
    numericalMedians,
    categoricalModes,
    categoricalLevels,
    categoricalReference,
    featureNames,
    featureLabels,
    imputedCountTrain,
  };
}

export function transformRecord(record: EmployeeRecord, prep: Preprocessor): number[] {
  const vec: number[] = [1]; // Intercept term at index 0

  for (const feat of NUMERICAL_FEATURES) {
    const raw = record[feat.key] as number | null;
    const val = typeof raw === "number" && Number.isFinite(raw) ? raw : prep.numericalMedians[feat.key];
    const z = (val - prep.numericalMeans[feat.key]) / prep.numericalStds[feat.key];
    vec.push(z);
  }

  for (const feat of CATEGORICAL_FEATURES) {
    const raw = String(record[feat.key] ?? "").trim();
    const val = raw || prep.categoricalModes[feat.key];
    for (const lvl of prep.categoricalLevels[feat.key]) {
      vec.push(val === lvl ? 1 : 0);
    }
  }

  return vec;
}

/**
 * Compute ROC-AUC using exact trapezoidal / Mann-Whitney U rank averaging for ties.
 */
function computeRocAuc(yTrue: number[], yProb: number[]): number {
  const positives = yTrue.filter((y) => y === 1).length;
  const negatives = yTrue.length - positives;
  if (positives === 0 || negatives === 0) return 0.5;

  const paired = yProb.map((p, idx) => ({ p, y: yTrue[idx] })).sort((a, b) => a.p - b.p);
  let rankSumPos = 0;
  let i = 0;
  while (i < paired.length) {
    let j = i;
    while (j + 1 < paired.length && paired[j + 1].p === paired[i].p) {
      j++;
    }
    const avgRank = (i + 1 + (j + 1)) / 2;
    for (let k = i; k <= j; k++) {
      if (paired[k].y === 1) {
        rankSumPos += avgRank;
      }
    }
    i = j + 1;
  }

  return (rankSumPos - (positives * (positives + 1)) / 2) / (positives * negatives);
}

function evaluateBinaryMetrics(
  horizonDays: 30 | 60 | 90,
  yTest: number[],
  pTest: number[],
  trainCount: number,
  trainPositiveCount: number,
  trainDateRange: [string, string],
  testDateRange: [string, string]
): ModelMetrics {
  const n = yTest.length;
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brierSum = 0;

  for (let i = 0; i < n; i++) {
    const pred = pTest[i] >= 0.5 ? 1 : 0;
    const actual = yTest[i];
    if (pred === 1 && actual === 1) tp++;
    else if (pred === 1 && actual === 0) fp++;
    else if (pred === 0 && actual === 0) tn++;
    else fn++;
    brierSum += (pTest[i] - actual) ** 2;
  }

  const accuracy = n > 0 ? (tp + tn) / n : 0;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const rocAuc = computeRocAuc(yTest, pTest);
  const testPositiveCount = yTest.filter((y) => y === 1).length;

  return {
    horizonDays,
    supported: true,
    trainCount,
    testCount: n,
    trainPositiveCount,
    testPositiveCount,
    trainDateRange,
    testDateRange,
    accuracy,
    precision,
    recall,
    f1,
    rocAuc,
    brierScore: n > 0 ? brierSum / n : 0,
    positiveRateTrain: trainCount > 0 ? trainPositiveCount / trainCount : 0,
    positiveRateTest: n > 0 ? testPositiveCount / n : 0,
  };
}

/**
 * Fit L2-regularized Logistic Regression via Newton-Raphson (IRLS)
 * and compute Fisher Information covariance matrix for prediction uncertainty.
 */
export function trainLogisticHorizonModel(
  horizonDays: 30 | 60 | 90,
  eligibleRows: { record: EmployeeRecord; label: number }[],
  l2Lambda = 4.0
): TrainedHorizonModel {
  const sorted = [...eligibleRows].sort((a, b) => {
    const d = a.record.Snapshot_Date.localeCompare(b.record.Snapshot_Date);
    return d !== 0 ? d : a.record.Employee_ID.localeCompare(b.record.Employee_ID);
  });

  const totalPos = sorted.filter((x) => x.label === 1).length;
  if (sorted.length < 40 || totalPos < 6) {
    const emptyPrep = fitPreprocessorOnTraining(sorted.map((x) => x.record));
    return {
      horizonDays,
      supported: false,
      unsupportedReason: `Insufficient historical follow-up outcomes for ${horizonDays}-day modeling (${sorted.length} records, ${totalPos} exits).`,
      preprocessor: emptyPrep,
      weights: [],
      covarianceMatrix: [],
      metrics: {
        horizonDays,
        supported: false,
        unsupportedReason: `Insufficient sample (${sorted.length} rows, ${totalPos} positives).`,
        trainCount: 0,
        testCount: 0,
        trainPositiveCount: 0,
        testPositiveCount: 0,
        trainDateRange: ["", ""],
        testDateRange: ["", ""],
        accuracy: 0,
        precision: 0,
        recall: 0,
        f1: 0,
        rocAuc: 0.5,
        brierScore: 0,
        positiveRateTrain: 0,
        positiveRateTest: 0,
      },
      topFactors: [],
    };
  }

  const splitIdx = Math.floor(sorted.length * 0.75);
  const trainSet = sorted.slice(0, splitIdx);
  const testSet = sorted.slice(splitIdx);

  const trainPos = trainSet.filter((x) => x.label === 1).length;
  const testPos = testSet.filter((x) => x.label === 1).length;

  if (trainPos < 4 || testPos < 2) {
    const emptyPrep = fitPreprocessorOnTraining(trainSet.map((x) => x.record));
    return {
      horizonDays,
      supported: false,
      unsupportedReason: `Chronological split has too few positive exits (train: ${trainPos}, test: ${testPos}).`,
      preprocessor: emptyPrep,
      weights: [],
      covarianceMatrix: [],
      metrics: {
        horizonDays,
        supported: false,
        unsupportedReason: "Insufficient positive cases in train/test chronological split.",
        trainCount: trainSet.length,
        testCount: testSet.length,
        trainPositiveCount: trainPos,
        testPositiveCount: testPos,
        trainDateRange: [trainSet[0].record.Snapshot_Date, trainSet[trainSet.length - 1].record.Snapshot_Date],
        testDateRange: [testSet[0].record.Snapshot_Date, testSet[testSet.length - 1].record.Snapshot_Date],
        accuracy: 0,
        precision: 0,
        recall: 0,
        f1: 0,
        rocAuc: 0.5,
        brierScore: 0,
        positiveRateTrain: trainPos / trainSet.length,
        positiveRateTest: testPos / testSet.length,
      },
      topFactors: [],
    };
  }

  // Fit preprocessing strictly on training data only
  const prep = fitPreprocessorOnTraining(trainSet.map((x) => x.record));
  const XTrain = trainSet.map((x) => transformRecord(x.record, prep));
  const yTrain = trainSet.map((x) => x.label);

  const d = XTrain[0].length;
  const nTrain = XTrain.length;
  let weights = new Array(d).fill(0);
  const baseRate = Math.min(0.99, Math.max(0.01, trainPos / nTrain));
  weights[0] = Math.log(baseRate / (1 - baseRate));

  let hessian: number[][] = [];

  // IRLS / Newton-Raphson iterations
  for (let iter = 0; iter < 25; iter++) {
    const p = XTrain.map((x) => sigmoid(dotProduct(weights, x)));
    const grad = new Array(d).fill(0);
    hessian = Array.from({ length: d }, () => new Array(d).fill(0));

    for (let i = 0; i < nTrain; i++) {
      const xi = XTrain[i];
      const err = p[i] - yTrain[i];
      const w = Math.max(1e-6, p[i] * (1 - p[i]));

      for (let j = 0; j < d; j++) {
        grad[j] += err * xi[j];
        const xij = xi[j];
        if (xij === 0) continue;
        for (let k = j; k < d; k++) {
          hessian[j][k] += w * xij * xi[k];
        }
      }
    }

    // Symmetrize Hessian & add L2 penalty (no penalty on intercept j=0)
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < j; k++) {
        hessian[j][k] = hessian[k][j];
      }
      if (j > 0) {
        grad[j] += l2Lambda * weights[j];
        hessian[j][j] += l2Lambda;
      } else {
        hessian[0][0] += 1e-6;
      }
    }

    const delta = solveLinearSystem(hessian, grad);
    let maxStep = 0;
    for (let j = 0; j < d; j++) {
      weights[j] -= delta[j];
      if (Math.abs(delta[j]) > maxStep) maxStep = Math.abs(delta[j]);
    }
    if (maxStep < 1e-6) break;
  }

  // Recompute final Hessian at converged weights for Fisher Information Covariance Matrix
  const pFinal = XTrain.map((x) => sigmoid(dotProduct(weights, x)));
  hessian = Array.from({ length: d }, () => new Array(d).fill(0));
  for (let i = 0; i < nTrain; i++) {
    const xi = XTrain[i];
    const w = Math.max(1e-6, pFinal[i] * (1 - pFinal[i]));
    for (let j = 0; j < d; j++) {
      if (xi[j] === 0) continue;
      for (let k = j; k < d; k++) {
        hessian[j][k] += w * xi[j] * xi[k];
      }
    }
  }
  for (let j = 0; j < d; j++) {
    for (let k = 0; k < j; k++) hessian[j][k] = hessian[k][j];
    hessian[j][j] += j > 0 ? l2Lambda : 1e-6;
  }
  const covarianceMatrix = invertMatrix(hessian);

  // Evaluate on chronological test set
  const XTest = testSet.map((x) => transformRecord(x.record, prep));
  const yTest = testSet.map((x) => x.label);
  const pTest = XTest.map((x) => sigmoid(dotProduct(weights, x)));

  const metrics = evaluateBinaryMetrics(
    horizonDays,
    yTest,
    pTest,
    trainSet.length,
    testSet.length ? trainPos : 0,
    [trainSet[0].record.Snapshot_Date, trainSet[trainSet.length - 1].record.Snapshot_Date],
    [testSet[0].record.Snapshot_Date, testSet[testSet.length - 1].record.Snapshot_Date]
  );

  // Feature importance from standardized coefficients
  const topFactors: FeatureImportanceItem[] = prep.featureNames
    .map((fname, idx) => {
      const w = weights[idx + 1];
      const baseVar = fname.includes("::") ? fname.split("::")[0] : fname;
      return {
        featureName: fname,
        label: prep.featureLabels[idx],
        baseVariable: baseVar,
        standardizedWeight: w,
        oddsRatioPerStd: Math.exp(w),
        absWeight: Math.abs(w),
        direction: w >= 0 ? ("increases_risk" as const) : ("reduces_risk" as const),
      };
    })
    .sort((a, b) => b.absWeight - a.absWeight);

  return {
    horizonDays,
    supported: true,
    preprocessor: prep,
    weights,
    covarianceMatrix,
    metrics,
    topFactors,
  };
}

export function predictWithModel(
  model: TrainedHorizonModel,
  record: EmployeeRecord
): PredictionWithUncertainty {
  if (!model.supported) {
    return {
      probability: 0,
      ciLow: 0,
      ciHigh: 0,
      logit: 0,
      standardErrorLogit: 0,
      contributions: [],
    };
  }

  const x = transformRecord(record, model.preprocessor);
  const logit = dotProduct(model.weights, x);
  const probability = sigmoid(logit);

  // Delta-method variance in logit space: x^T Cov x
  let varLogit = 0;
  const d = x.length;
  for (let j = 0; j < d; j++) {
    if (x[j] === 0) continue;
    for (let k = 0; k < d; k++) {
      if (x[k] === 0) continue;
      varLogit += x[j] * model.covarianceMatrix[j][k] * x[k];
    }
  }
  const se = Math.sqrt(Math.max(0, varLogit));
  const ciLow = sigmoid(logit - 1.96 * se);
  const ciHigh = sigmoid(logit + 1.96 * se);

  // Feature contributions relative to training reference (z_j * w_j)
  const contributions = model.preprocessor.featureNames
    .map((fname, idx) => {
      const contrib = model.weights[idx + 1] * x[idx + 1];
      const baseVar = fname.includes("::") ? fname.split("::")[0] : fname;
      return {
        baseVariable: baseVar,
        label: model.preprocessor.featureLabels[idx],
        contributionLogOdds: contrib,
        direction: contrib >= 0 ? ("increases_risk" as const) : ("reduces_risk" as const),
      };
    })
    .filter((c) => Math.abs(c.contributionLogOdds) > 0.01)
    .sort((a, b) => Math.abs(b.contributionLogOdds) - Math.abs(a.contributionLogOdds));

  return {
    probability,
    ciLow,
    ciHigh,
    logit,
    standardErrorLogit: se,
    contributions,
  };
}
