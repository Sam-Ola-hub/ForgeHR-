export type RecordType = "Historical" | "Current" | "Recent Exit";

export interface EmployeeRecord {
  Employee_ID: string;
  Record_Type: RecordType;
  Snapshot_Date: string;
  Department: string;
  Job_Role: string;
  Work_Location: string;
  Work_Arrangement: string;
  Shift_Pattern: string;
  Employment_Type: string;
  Hire_Date: string;
  Tenure_Months: number | null;
  Annual_Salary_CAD: number | null;
  Overtime_Hours_Last_30_Days: number | null;
  Workload_Score: number | null;
  Job_Satisfaction_Score: number | null;
  Work_Life_Balance_Score: number | null;
  Manager_Support_Score: number | null;
  Engagement_Score: number | null;
  Performance_Rating: number | null;
  Training_Hours_Last_90_Days: number | null;
  Absence_Days_Last_90_Days: number | null;
  Months_Since_Last_Promotion: number | null;
  Estimated_Replacement_Cost_CAD: number | null;
  Attrition_Within_90_Days: number | null;
  Exit_Date: string;
  Employment_Status: string;
}

export interface DatasetPartition {
  allRecords: EmployeeRecord[];
  historical: EmployeeRecord[];
  current: EmployeeRecord[];
  recentExits: EmployeeRecord[];
  referenceDate: string; // YYYY-MM-DD, default 2026-12-01
  sourceName: string;
  warnings: string[];
}

export interface FilterState {
  department: string;
  jobRole: string;
  workLocation: string;
  shiftPattern: string;
}

export interface FeatureSpec {
  numericalFeatures: (keyof EmployeeRecord)[];
  categoricalFeatures: (keyof EmployeeRecord)[];
}

export interface Preprocessor {
  numericalMeans: Record<string, number>;
  numericalStds: Record<string, number>;
  numericalMedians: Record<string, number>;
  categoricalModes: Record<string, string>;
  categoricalLevels: Record<string, string[]>; // non-reference levels
  categoricalReference: Record<string, string>;
  featureNames: string[];
  featureLabels: string[];
  imputedCountTrain: number;
}

export interface ModelMetrics {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  unsupportedReason?: string;
  trainCount: number;
  testCount: number;
  trainPositiveCount: number;
  testPositiveCount: number;
  trainDateRange: [string, string];
  testDateRange: [string, string];
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  brierScore: number;
  positiveRateTrain: number;
  positiveRateTest: number;
}

export interface FeatureImportanceItem {
  featureName: string;
  label: string;
  baseVariable: string;
  standardizedWeight: number;
  oddsRatioPerStd: number;
  absWeight: number;
  direction: "increases_risk" | "reduces_risk";
}

export interface TrainedHorizonModel {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  unsupportedReason?: string;
  preprocessor: Preprocessor;
  weights: number[]; // length = 1 + featureNames.length (index 0 = intercept)
  covarianceMatrix: number[][]; // (X^T W X + lambda I)^-1
  metrics: ModelMetrics;
  topFactors: FeatureImportanceItem[];
}

export interface PredictionWithUncertainty {
  probability: number; // 0..1
  ciLow: number; // 0..1 (95% CI lower)
  ciHigh: number; // 0..1 (95% CI upper)
  logit: number;
  standardErrorLogit: number;
  contributions: {
    baseVariable: string;
    label: string;
    contributionLogOdds: number;
    direction: "increases_risk" | "reduces_risk";
  }[];
}

export interface CurrentEmployeePrediction {
  employee: EmployeeRecord;
  pred30: PredictionWithUncertainty | null;
  pred60: PredictionWithUncertainty | null;
  pred90: PredictionWithUncertainty;
}

export interface ForecastSummary {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  unsupportedReason?: string;
  expectedDepartures: number;
  ciLowDepartures: number;
  ciHighDepartures: number;
  expectedRatePct: number;
  expectedCostCAD: number;
  ciLowCostCAD: number;
  ciHighCostCAD: number;
}

export interface DepartmentalForecast {
  department: string;
  activeCount: number;
  expectedDepartures90: number;
  ciLowDepartures90: number;
  ciHighDepartures90: number;
  expectedRatePct90: number;
  expectedCostCAD90: number;
  historicalRatePct90: number;
  historicalEligibleCount: number;
}

export interface WorkforceAnalyticsBundle {
  dataset: DatasetPartition;
  models: {
    m30: TrainedHorizonModel;
    m60: TrainedHorizonModel;
    m90: TrainedHorizonModel;
  };
  currentPredictions: CurrentEmployeePrediction[];
  representativeProfile: EmployeeRecord;
}

export interface WhatIfAdjustments {
  salaryIncreasePct: number; // 0 to 25
  overtimeReductionPct: number; // 0 to 100
  satisfactionDelta: number; // 0 to 2
  workloadReduction: number; // 0 to 2
  managerSupportDelta: number; // 0 to 2
}

export interface SimulatorProfileInput {
  Department: string;
  Job_Role: string;
  Work_Location: string;
  Work_Arrangement: string;
  Shift_Pattern: string;
  Employment_Type: string;
  Tenure_Months: number;
  Annual_Salary_CAD: number;
  Overtime_Hours_Last_30_Days: number;
  Workload_Score: number;
  Job_Satisfaction_Score: number;
  Work_Life_Balance_Score: number;
  Manager_Support_Score: number;
  Engagement_Score: number;
  Performance_Rating: number;
  Training_Hours_Last_90_Days: number;
  Absence_Days_Last_90_Days: number;
  Months_Since_Last_Promotion: number;
}

export interface ExecutiveInsightsResponse {
  headline: string;
  executiveSummary: string;
  keyDrivers: string[];
  supportiveRecommendations: string[];
  methodologicalNote: string;
}

export interface SimulatorInsightsResponse {
  outlookSummary: string;
  factorExplanation: string;
  supportivePlan: string[];
}
