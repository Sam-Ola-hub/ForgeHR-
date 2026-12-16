import React, { useMemo, useState } from "react";
import { AlertCircle, ShieldAlert, Sparkles } from "lucide-react";
import { predictWithModel } from "../ml/logisticRegression";
import { toEmployeeRecord } from "../ml/workforceEngine";
import type {
  PredictionWithUncertainty,
  SimulatorInsightsResponse,
  SimulatorProfileInput,
  WorkforceAnalyticsBundle,
} from "../types/workforce";
import { formatCAD, formatPct } from "../utils/formatters";

interface AttritionSimulatorProps {
  bundle: WorkforceAnalyticsBundle;
}

interface SamplePreset {
  id: string;
  title: string;
  subtitle: string;
  profile: SimulatorProfileInput;
}

const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: "high-strain",
    title: "High-Strain Field Technician",
    subtitle: "Fort McMurray · 28h Overtime · Low Satisfaction",
    profile: {
      Department: "Maintenance",
      Job_Role: "Maintenance Technician",
      Work_Location: "Fort McMurray",
      Work_Arrangement: "Field",
      Shift_Pattern: "Night",
      Employment_Type: "Permanent",
      Tenure_Months: 28,
      Annual_Salary_CAD: 96000,
      Overtime_Hours_Last_30_Days: 28,
      Workload_Score: 5,
      Job_Satisfaction_Score: 1,
      Work_Life_Balance_Score: 1,
      Manager_Support_Score: 2,
      Engagement_Score: 34,
      Performance_Rating: 3,
      Training_Hours_Last_90_Days: 8,
      Absence_Days_Last_90_Days: 4,
      Months_Since_Last_Promotion: 26,
    },
  },
  {
    id: "mid-tenure",
    title: "Mid-Tenure Calgary Analyst",
    subtitle: "Calgary · 15h Overtime · Moderate Load",
    profile: {
      Department: "Finance",
      Job_Role: "Financial Analyst",
      Work_Location: "Calgary",
      Work_Arrangement: "Office",
      Shift_Pattern: "Day",
      Employment_Type: "Permanent",
      Tenure_Months: 64,
      Annual_Salary_CAD: 118000,
      Overtime_Hours_Last_30_Days: 15,
      Workload_Score: 3,
      Job_Satisfaction_Score: 3,
      Work_Life_Balance_Score: 3,
      Manager_Support_Score: 3,
      Engagement_Score: 66,
      Performance_Rating: 4,
      Training_Hours_Last_90_Days: 24,
      Absence_Days_Last_90_Days: 2,
      Months_Since_Last_Promotion: 32,
    },
  },
  {
    id: "supported-senior",
    title: "Supported Senior Engineer",
    subtitle: "Calgary · 4h Overtime · High Support",
    profile: {
      Department: "Engineering",
      Job_Role: "Project Engineer",
      Work_Location: "Calgary",
      Work_Arrangement: "Office",
      Shift_Pattern: "Day",
      Employment_Type: "Permanent",
      Tenure_Months: 132,
      Annual_Salary_CAD: 148000,
      Overtime_Hours_Last_30_Days: 4,
      Workload_Score: 2,
      Job_Satisfaction_Score: 5,
      Work_Life_Balance_Score: 4,
      Manager_Support_Score: 5,
      Engagement_Score: 91,
      Performance_Rating: 5,
      Training_Hours_Last_90_Days: 42,
      Absence_Days_Last_90_Days: 1,
      Months_Since_Last_Promotion: 14,
    },
  },
];

interface SimulationResult {
  inputSnapshot: SimulatorProfileInput;
  pred30: PredictionWithUncertainty | null;
  pred60: PredictionWithUncertainty | null;
  pred90: PredictionWithUncertainty;
  consistent30: number | null;
  consistent60: number | null;
  consistent90: number;
  windowProbs: {
    w0_30: number;
    w31_60: number;
    w61_90: number;
    likelyWindow: string | null;
  };
  interventions: string[];
}

function deriveSupportiveInterventions(profile: SimulatorProfileInput): string[] {
  const actions: string[] = [];
  if (profile.Overtime_Hours_Last_30_Days >= 20 || profile.Workload_Score >= 4) {
    actions.push(
      "Rebalance shift rosters and cap non-emergency overtime to bring monthly overtime below 15 hours."
    );
  }
  if (profile.Job_Satisfaction_Score <= 2 || profile.Engagement_Score < 55) {
    actions.push(
      "Schedule a structured stay conversation to diagnose role friction, autonomy gaps, and day-to-day blockers."
    );
  }
  if (profile.Manager_Support_Score <= 2) {
    actions.push(
      "Provide leadership coaching and establish biweekly 1:1 check-ins focused on recognition and resource support."
    );
  }
  if (profile.Work_Life_Balance_Score <= 2) {
    actions.push(
      "Review rotational recovery time or flexible scheduling windows to restore sustainable off-shift rest."
    );
  }
  if (profile.Months_Since_Last_Promotion >= 36) {
    actions.push(
      "Map a clear 6-month career progression or technical specialist milestone plan with targeted training hours."
    );
  }
  if (profile.Annual_Salary_CAD < 95000) {
    actions.push(
      "Benchmark base compensation against Alberta energy market bands to confirm internal pay equity."
    );
  }
  if (actions.length === 0) {
    actions.push(
      "Maintain current workload balance, recognize high engagement, and reinforce long-term development pathways."
    );
  }
  return actions.slice(0, 4);
}

function runSimulation(
  bundle: WorkforceAnalyticsBundle,
  profile: SimulatorProfileInput
): SimulationResult {
  const record = toEmployeeRecord(profile);
  const pred30 = bundle.models.m30.supported ? predictWithModel(bundle.models.m30, record) : null;
  const pred60 = bundle.models.m60.supported ? predictWithModel(bundle.models.m60, record) : null;
  const pred90 = predictWithModel(bundle.models.m90, record);

  // Enforce cumulative monotonicity for time-window decomposition (0-30 <= 0-60 <= 0-90)
  const consistent90 = pred90.probability;
  const consistent60 = pred60 ? Math.min(consistent90, pred60.probability) : null;
  const consistent30 = pred30
    ? Math.min(consistent60 ?? consistent90, pred30.probability)
    : null;

  let w0_30 = 0;
  let w31_60 = 0;
  let w61_90 = 0;
  let likelyWindow: string | null = null;

  if (consistent30 !== null && consistent60 !== null) {
    w0_30 = consistent30;
    w31_60 = Math.max(0, consistent60 - consistent30);
    w61_90 = Math.max(0, consistent90 - consistent60);

    const windows = [
      { label: "Days 0–30", prob: w0_30 },
      { label: "Days 31–60", prob: w31_60 },
      { label: "Days 61–90", prob: w61_90 },
    ].sort((a, b) => b.prob - a.prob);

    if (consistent90 >= 0.15 && windows[0].prob > 0.02) {
      likelyWindow = windows[0].label;
    }
  }

  return {
    inputSnapshot: { ...profile },
    pred30,
    pred60,
    pred90,
    consistent30,
    consistent60,
    consistent90,
    windowProbs: { w0_30, w31_60, w61_90, likelyWindow },
    interventions: deriveSupportiveInterventions(profile),
  };
}

export const AttritionSimulator: React.FC<AttritionSimulatorProps> = ({ bundle }) => {
  const [activePresetId, setActivePresetId] = useState<string>("high-strain");
  const [profile, setProfile] = useState<SimulatorProfileInput>(SAMPLE_PRESETS[0].profile);
  const [result, setResult] = useState<SimulationResult>(() =>
    runSimulation(bundle, SAMPLE_PRESETS[0].profile)
  );
  const [hasUnpredictedEdits, setHasUnpredictedEdits] = useState(false);

  const [aiExplanation, setAiExplanation] = useState<SimulatorInsightsResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const options = useMemo(() => {
    const unique = (arr: string[]) => Array.from(new Set(arr)).sort();
    return {
      departments: unique(bundle.dataset.allRecords.map((r) => r.Department)),
      roles: unique(bundle.dataset.allRecords.map((r) => r.Job_Role)),
      locations: unique(bundle.dataset.allRecords.map((r) => r.Work_Location)),
      arrangements: unique(bundle.dataset.allRecords.map((r) => r.Work_Arrangement)),
      shifts: unique(bundle.dataset.allRecords.map((r) => r.Shift_Pattern)),
      employmentTypes: unique(bundle.dataset.allRecords.map((r) => r.Employment_Type)),
    };
  }, [bundle.dataset.allRecords]);

  const updateField = <K extends keyof SimulatorProfileInput>(
    key: K,
    value: SimulatorProfileInput[K]
  ) => {
    setProfile((prev) => ({ ...prev, [key]: value }));
    setHasUnpredictedEdits(true);
  };

  const applyPreset = (preset: SamplePreset) => {
    setActivePresetId(preset.id);
    setProfile({ ...preset.profile });
    const sim = runSimulation(bundle, preset.profile);
    setResult(sim);
    setHasUnpredictedEdits(false);
    setAiExplanation(null);
    setAiError(null);
  };

  const handlePredict = (e: React.FormEvent) => {
    e.preventDefault();
    const sim = runSimulation(bundle, profile);
    setResult(sim);
    setHasUnpredictedEdits(false);
    setAiExplanation(null);
    setAiError(null);
  };

  const handleExplainWithGemini = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const payload = {
        hypotheticalProfile: result.inputSnapshot,
        predictions: {
          prob30DayPct:
            result.consistent30 !== null ? Number((result.consistent30 * 100).toFixed(1)) : null,
          prob60DayPct:
            result.consistent60 !== null ? Number((result.consistent60 * 100).toFixed(1)) : null,
          prob90DayPct: Number((result.pred90.probability * 100).toFixed(1)),
          prob90DayCI: [
            Number((result.pred90.ciLow * 100).toFixed(1)),
            Number((result.pred90.ciHigh * 100).toFixed(1)),
          ],
          retentionProbability90DayPct: Number(((1 - result.pred90.probability) * 100).toFixed(1)),
          mostLikelyWindowIfExitOccurs: result.windowProbs.likelyWindow,
        },
        topInfluencingFactors: result.pred90.contributions.slice(0, 6).map((c) => ({
          factor: c.label,
          direction: c.direction,
          logOddsImpact: Number(c.contributionLogOdds.toFixed(3)),
        })),
      };

      const res = await fetch("/api/insights/simulator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `Request failed (${res.status})`);
      }
      setAiExplanation(json as SimulatorInsightsResponse);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to generate Gemini explanation.");
    } finally {
      setAiLoading(false);
    }
  };

  // Animated circular SVG gauge geometry
  const p90Pct = result.pred90.probability * 100;
  const retentionPct = Math.max(0, 100 - p90Pct);
  const radius = 72;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (p90Pct / 100) * circumference;

  const riskLevel =
    p90Pct >= 50
      ? { label: "High Attrition Risk", color: "#DC2626" }
      : p90Pct >= 28
      ? { label: "Elevated Attrition Risk", color: "#FF6B00" }
      : p90Pct >= 14
      ? { label: "Moderate Attrition Risk", color: "#F59E0B" }
      : { label: "Low Attrition Risk", color: "#10B981" };

  return (
    <div className="space-y-6">
      {/* Ethical Guardrail & Demonstration Scope Notice */}
      <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[#FF6B00] shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
          <strong className="text-[#171717] dark:text-white">
            Hypothetical Retention Planning Tool Only:
          </strong>{" "}
          This simulator runs synthetic or hypothetical employee profiles through the trained Forge Oil &amp; Gas regression pipeline to explore supportive retention interventions. It must not be used to rank identifiable employees or make adverse employment decisions.
        </div>
      </section>

      {/* 3 Preloaded Sample Profiles */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {SAMPLE_PRESETS.map((preset) => {
          const isSelected = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                isSelected
                  ? "bg-[#FFF0E5] dark:bg-[#FF6B00]/15 border-[#FF6B00]"
                  : "bg-white dark:bg-[#171717] border-neutral-200 dark:border-neutral-800 hover:border-[#FF8C42]"
              }`}
            >
              <div className="font-display font-bold text-sm text-[#171717] dark:text-white">
                {preset.title}
              </div>
              <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                {preset.subtitle}
              </div>
            </button>
          );
        })}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Employee Profile Form */}
        <form
          onSubmit={handlePredict}
          className="xl:col-span-6 bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="pb-3 border-b border-neutral-200 dark:border-neutral-800">
            <h2 className="font-display font-bold text-base sm:text-lg text-[#171717] dark:text-white">
              Hypothetical Employee Profile
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Configure role attributes, compensation, workload, and workplace support metrics
            </p>
          </div>

          {/* Categorical Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Department
              </label>
              <select
                value={profile.Department}
                onChange={(e) => updateField("Department", e.target.value)}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                {options.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Job Role
              </label>
              <select
                value={profile.Job_Role}
                onChange={(e) => updateField("Job_Role", e.target.value)}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                {options.roles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Work Location
              </label>
              <select
                value={profile.Work_Location}
                onChange={(e) => updateField("Work_Location", e.target.value)}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                {options.locations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Shift Pattern
              </label>
              <select
                value={profile.Shift_Pattern}
                onChange={(e) => updateField("Shift_Pattern", e.target.value)}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                {options.shifts.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Work Arrangement
              </label>
              <select
                value={profile.Work_Arrangement}
                onChange={(e) => updateField("Work_Arrangement", e.target.value)}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                {options.arrangements.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Employment Type
              </label>
              <select
                value={profile.Employment_Type}
                onChange={(e) => updateField("Employment_Type", e.target.value)}
                className="w-full h-10 px-3 rounded-lg text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              >
                {options.employmentTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Numeric Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Annual Salary (CAD)
              </label>
              <input
                type="number"
                min={45000}
                max={300000}
                step={1000}
                value={profile.Annual_Salary_CAD}
                onChange={(e) => updateField("Annual_Salary_CAD", Number(e.target.value) || 70000)}
                className="w-full h-10 px-3 rounded-lg font-mono text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Tenure (Months)
              </label>
              <input
                type="number"
                min={1}
                max={360}
                value={profile.Tenure_Months}
                onChange={(e) => updateField("Tenure_Months", Number(e.target.value) || 1)}
                className="w-full h-10 px-3 rounded-lg font-mono text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Months Since Promo
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={profile.Months_Since_Last_Promotion}
                onChange={(e) =>
                  updateField("Months_Since_Last_Promotion", Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full h-10 px-3 rounded-lg font-mono text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Training Hours (90d)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={profile.Training_Hours_Last_90_Days}
                onChange={(e) =>
                  updateField("Training_Hours_Last_90_Days", Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full h-10 px-3 rounded-lg font-mono text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Absence Days (90d)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={profile.Absence_Days_Last_90_Days}
                onChange={(e) =>
                  updateField("Absence_Days_Last_90_Days", Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full h-10 px-3 rounded-lg font-mono text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Performance (1–5)
              </label>
              <input
                type="number"
                min={1}
                max={5}
                step={1}
                value={profile.Performance_Rating}
                onChange={(e) =>
                  updateField("Performance_Rating", Math.min(5, Math.max(1, Number(e.target.value) || 3)))
                }
                className="w-full h-10 px-3 rounded-lg font-mono text-sm bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-700 text-[#171717] dark:text-neutral-100 focus:outline-none focus:border-[#FF6B00]"
              />
            </div>
          </div>

          {/* Interactive Sliders */}
          <div className="space-y-3.5 pt-1">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Monthly Overtime (Last 30 Days)
                </span>
                <span className="font-mono font-semibold text-[#FF6B00]">
                  {profile.Overtime_Hours_Last_30_Days} hrs
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={35}
                step={1}
                value={profile.Overtime_Hours_Last_30_Days}
                onChange={(e) => updateField("Overtime_Hours_Last_30_Days", Number(e.target.value))}
                className="w-full forge-slider"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">
                    Workload Score
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white">
                    {profile.Workload_Score} / 5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Workload_Score}
                  onChange={(e) => updateField("Workload_Score", Number(e.target.value))}
                  className="w-full forge-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">
                    Job Satisfaction
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white">
                    {profile.Job_Satisfaction_Score} / 5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Job_Satisfaction_Score}
                  onChange={(e) => updateField("Job_Satisfaction_Score", Number(e.target.value))}
                  className="w-full forge-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">
                    Work-Life Balance
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white">
                    {profile.Work_Life_Balance_Score} / 5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Work_Life_Balance_Score}
                  onChange={(e) => updateField("Work_Life_Balance_Score", Number(e.target.value))}
                  className="w-full forge-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">
                    Manager Support
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white">
                    {profile.Manager_Support_Score} / 5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Manager_Support_Score}
                  onChange={(e) => updateField("Manager_Support_Score", Number(e.target.value))}
                  className="w-full forge-slider"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Employee Engagement Score
                </span>
                <span className="font-mono font-semibold text-[#171717] dark:text-white">
                  {profile.Engagement_Score} / 100
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={1}
                value={profile.Engagement_Score}
                onChange={(e) => updateField("Engagement_Score", Number(e.target.value))}
                className="w-full forge-slider"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              className="w-full h-11 px-5 rounded-lg bg-[#FF6B00] hover:bg-[#E56000] text-white font-display font-bold text-sm transition-colors cursor-pointer"
            >
              Predict Employee Attrition
            </button>
            {hasUnpredictedEdits && (
              <p className="mt-2 text-xs text-center text-[#FF6B00]">
                Profile modified — click &ldquo;Predict Employee Attrition&rdquo; to update results.
              </p>
            )}
          </div>
        </form>

        {/* Right: Prediction Results */}
        <div className="xl:col-span-6 space-y-6">
          {/* Gauge & Retention Outlook */}
          <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row items-center gap-6">
              {/* Animated Circular SVG Gauge */}
              <div className="relative w-44 h-44 shrink-0 flex items-center justify-center">
                <svg className="w-44 h-44 -rotate-90" viewBox="0 0 180 180">
                  <circle
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="12"
                    className="text-neutral-200 dark:text-neutral-800"
                  />
                  <circle
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke={riskLevel.color}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    style={{ transition: "stroke-dashoffset 450ms cubic-bezier(0.16, 1, 0.3, 1)" }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-mono text-3xl font-bold text-[#171717] dark:text-white tabular-nums">
                    {formatPct(p90Pct, 1)}
                  </span>
                  <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    90-Day Risk
                  </span>
                </div>
              </div>

              <div className="flex-1 space-y-3 text-center sm:text-left">
                <div>
                  <div className="text-xs font-semibold" style={{ color: riskLevel.color }}>
                    {riskLevel.label}
                  </div>
                  <h3 className="font-display font-bold text-lg text-[#171717] dark:text-white mt-0.5">
                    {result.inputSnapshot.Job_Role} · {result.inputSnapshot.Department}
                  </h3>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {result.inputSnapshot.Work_Location} · {result.inputSnapshot.Shift_Pattern} Shift ·{" "}
                    {formatCAD(result.inputSnapshot.Annual_Salary_CAD)}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div className="p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-800">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Prob. of Remaining (90d)
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold text-[#10B981] tabular-nums">
                      {formatPct(retentionPct, 1)}
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-800">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      95% Confidence Range
                    </div>
                    <div className="mt-1 font-mono text-sm font-semibold text-[#171717] dark:text-white tabular-nums">
                      {formatPct(result.pred90.ciLow * 100, 1)} –{" "}
                      {formatPct(result.pred90.ciHigh * 100, 1)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 30 / 60 / 90 Day Forecast Timeline */}
            <div className="mt-6 pt-5 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                  Cumulative Horizon Forecast Timeline
                </h4>
                {result.windowProbs.likelyWindow && (
                  <span className="text-xs font-medium text-[#FF6B00]">
                    Highest Conditional Window: {result.windowProbs.likelyWindow}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: "Within 30 Days", prob: result.consistent30 },
                  { label: "Within 60 Days", prob: result.consistent60 },
                  { label: "Within 90 Days", prob: result.consistent90 },
                ].map((h) => (
                  <div
                    key={h.label}
                    className="p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#1E2025] border border-neutral-200 dark:border-neutral-800"
                  >
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {h.label}
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-[#171717] dark:text-white tabular-nums">
                      {h.prob !== null ? formatPct(h.prob * 100, 1) : "Unsupported"}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                      {h.prob !== null ? `Stay: ${formatPct((1 - h.prob) * 100, 1)}` : "Insufficient data"}
                    </div>
                  </div>
                ))}
              </div>

              {result.consistent30 !== null && result.consistent60 !== null && (
                <div className="space-y-1.5 pt-1">
                  <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-neutral-200 dark:bg-neutral-800">
                    <div
                      style={{ width: `${(result.windowProbs.w0_30 * 100).toFixed(1)}%` }}
                      className="bg-[#DC2626]"
                      title={`Days 0-30: ${(result.windowProbs.w0_30 * 100).toFixed(1)}%`}
                    />
                    <div
                      style={{ width: `${(result.windowProbs.w31_60 * 100).toFixed(1)}%` }}
                      className="bg-[#FF6B00]"
                      title={`Days 31-60: ${(result.windowProbs.w31_60 * 100).toFixed(1)}%`}
                    />
                    <div
                      style={{ width: `${(result.windowProbs.w61_90 * 100).toFixed(1)}%` }}
                      className="bg-[#F59E0B]"
                      title={`Days 61-90: ${(result.windowProbs.w61_90 * 100).toFixed(1)}%`}
                    />
                    <div
                      style={{ width: `${Math.max(0, 100 - result.consistent90 * 100).toFixed(1)}%` }}
                      className="bg-[#10B981]"
                      title={`Remains > 90 days: ${(100 - result.consistent90 * 100).toFixed(1)}%`}
                    />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                    <span>0–30d: {formatPct(result.windowProbs.w0_30 * 100, 1)}</span>
                    <span>31–60d: {formatPct(result.windowProbs.w31_60 * 100, 1)}</span>
                    <span>61–90d: {formatPct(result.windowProbs.w61_90 * 100, 1)}</span>
                    <span className="text-[#10B981] font-medium">
                      Retained &gt;90d: {formatPct((1 - result.consistent90) * 100, 1)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Influencing Workplace Factors & Supportive Interventions */}
          <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div>
              <h4 className="font-display font-bold text-sm text-[#171717] dark:text-white mb-3">
                Main Workplace Factors Influencing Prediction
              </h4>
              <div className="space-y-2.5">
                {result.pred90.contributions.slice(0, 6).map((c) => {
                  const widthPct = Math.min(100, Math.abs(c.contributionLogOdds) * 75);
                  const isRisk = c.direction === "increases_risk";
                  return (
                    <div key={c.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-neutral-700 dark:text-neutral-300">{c.label}</span>
                        <span
                          className={`font-mono font-semibold ${
                            isRisk ? "text-[#FF6B00]" : "text-[#10B981]"
                          }`}
                        >
                          {isRisk ? "Increases Risk" : "Protective"} ({c.contributionLogOdds > 0 ? "+" : ""}
                          {c.contributionLogOdds.toFixed(2)})
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isRisk ? "bg-[#FF6B00]" : "bg-[#10B981]"
                          }`}
                          style={{ width: `${Math.max(8, widthPct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800">
              <h4 className="font-display font-bold text-sm text-[#171717] dark:text-white mb-2.5">
                Recommended Supportive Retention Interventions
              </h4>
              <ul className="space-y-2 text-sm text-neutral-700 dark:text-neutral-300">
                {result.interventions.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span className="font-mono text-xs font-semibold text-[#10B981] mt-0.5">
                      0{idx + 1}.
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Gemini Plain-Language Explanation */}
          <section className="bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-display font-bold text-sm sm:text-base text-[#171717] dark:text-white">
                  AI Plain-Language Interpretation
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Translate statistical risk drivers into practical leadership conversation points
                </p>
              </div>
              <button
                type="button"
                onClick={handleExplainWithGemini}
                disabled={aiLoading}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#171717] dark:bg-white text-white dark:text-[#171717] hover:bg-[#FF6B00] dark:hover:bg-[#FF6B00] dark:hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{aiLoading ? "Explaining..." : "Explain Results with Gemini"}</span>
              </button>
            </div>

            {aiError && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            {aiExplanation && (
              <div className="mt-4 pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-3 text-sm text-neutral-700 dark:text-neutral-300">
                <p className="leading-relaxed">{aiExplanation.outlookSummary}</p>
                <p className="leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {aiExplanation.factorExplanation}
                </p>
                <ul className="space-y-1.5 pt-1">
                  {aiExplanation.supportivePlan.map((step, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="font-mono text-xs font-semibold text-[#FF6B00] mt-0.5">
                        0{i + 1}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
