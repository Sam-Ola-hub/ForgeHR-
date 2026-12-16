import Papa from "papaparse";
import type { DatasetPartition, EmployeeRecord, RecordType } from "../types/workforce";

export const DEFAULT_CSV_URL = "/assets/aistudio/Forge_Oil_and_Gas_Employee_Attrition_c10d79eb.csv";
export const REPORTING_REFERENCE_DATE = "2026-12-01";

const REQUIRED_COLUMNS = [
  "Employee_ID",
  "Record_Type",
  "Snapshot_Date",
  "Department",
  "Job_Role",
  "Work_Location",
  "Shift_Pattern",
  "Tenure_Months",
  "Annual_Salary_CAD",
  "Overtime_Hours_Last_30_Days",
  "Workload_Score",
  "Job_Satisfaction_Score",
  "Work_Life_Balance_Score",
  "Manager_Support_Score",
  "Engagement_Score",
  "Performance_Rating",
  "Training_Hours_Last_90_Days",
  "Absence_Days_Last_90_Days",
  "Months_Since_Last_Promotion",
  "Estimated_Replacement_Cost_CAD",
  "Attrition_Within_90_Days",
  "Exit_Date",
  "Employment_Status",
];

function parseOptionalNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s === "" || s.toLowerCase() === "na" || s.toLowerCase() === "null") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function normalizeRecordType(raw: unknown): RecordType | null {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "historical") return "Historical";
  if (s === "current") return "Current";
  if (s === "recent exit" || s === "recent_exit" || s === "recentexit") return "Recent Exit";
  return null;
}

function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t);
}

export function parseCsvText(csvText: string, sourceName = "Uploaded CSV"): DatasetPartition {
  const parsed = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error(`CSV parsing failed: ${parsed.errors[0]?.message || "Malformed CSV file."}`);
  }

  const headers = parsed.meta.fields || [];
  const missingCols = REQUIRED_COLUMNS.filter((col) => !headers.includes(col));
  if (missingCols.length > 0) {
    throw new Error(`Missing required CSV columns: ${missingCols.join(", ")}`);
  }

  const warnings: string[] = [];
  const allRecords: EmployeeRecord[] = [];
  let skippedInvalidType = 0;

  for (const row of parsed.data) {
    const empId = String(row["Employee_ID"] ?? "").trim();
    const recordType = normalizeRecordType(row["Record_Type"]);
    if (!empId || !recordType) {
      skippedInvalidType++;
      continue;
    }

    const snapshotDate = String(row["Snapshot_Date"] ?? "").trim();
    if (!isValidIsoDate(snapshotDate)) {
      warnings.push(`Record ${empId} has invalid Snapshot_Date "${snapshotDate}".`);
    }

    const salary = parseOptionalNumber(row["Annual_Salary_CAD"]);
    const replCostRaw = parseOptionalNumber(row["Estimated_Replacement_Cost_CAD"]);

    allRecords.push({
      Employee_ID: empId,
      Record_Type: recordType,
      Snapshot_Date: snapshotDate,
      Department: String(row["Department"] ?? "Unknown").trim() || "Unknown",
      Job_Role: String(row["Job_Role"] ?? "Unknown").trim() || "Unknown",
      Work_Location: String(row["Work_Location"] ?? "Calgary").trim() || "Calgary",
      Work_Arrangement: String(row["Work_Arrangement"] ?? "Office").trim() || "Office",
      Shift_Pattern: String(row["Shift_Pattern"] ?? "Day").trim() || "Day",
      Employment_Type: String(row["Employment_Type"] ?? "Permanent").trim() || "Permanent",
      Hire_Date: String(row["Hire_Date"] ?? "").trim(),
      Tenure_Months: parseOptionalNumber(row["Tenure_Months"]),
      Annual_Salary_CAD: salary,
      Overtime_Hours_Last_30_Days: parseOptionalNumber(row["Overtime_Hours_Last_30_Days"]),
      Workload_Score: parseOptionalNumber(row["Workload_Score"]),
      Job_Satisfaction_Score: parseOptionalNumber(row["Job_Satisfaction_Score"]),
      Work_Life_Balance_Score: parseOptionalNumber(row["Work_Life_Balance_Score"]),
      Manager_Support_Score: parseOptionalNumber(row["Manager_Support_Score"]),
      Engagement_Score: parseOptionalNumber(row["Engagement_Score"]),
      Performance_Rating: parseOptionalNumber(row["Performance_Rating"]),
      Training_Hours_Last_90_Days: parseOptionalNumber(row["Training_Hours_Last_90_Days"]),
      Absence_Days_Last_90_Days: parseOptionalNumber(row["Absence_Days_Last_90_Days"]),
      Months_Since_Last_Promotion: parseOptionalNumber(row["Months_Since_Last_Promotion"]),
      Estimated_Replacement_Cost_CAD: replCostRaw ?? (salary !== null ? Math.round(salary * 0.45) : null),
      Attrition_Within_90_Days: parseOptionalNumber(row["Attrition_Within_90_Days"]),
      Exit_Date: String(row["Exit_Date"] ?? "").trim(),
      Employment_Status: String(row["Employment_Status"] ?? "").trim(),
    });
  }

  if (skippedInvalidType > 0) {
    warnings.push(`Skipped ${skippedInvalidType} row(s) without valid Employee_ID or Record_Type.`);
  }

  const historical = allRecords.filter((r) => r.Record_Type === "Historical");
  const current = allRecords.filter((r) => r.Record_Type === "Current");
  const recentExits = allRecords.filter((r) => r.Record_Type === "Recent Exit");

  if (historical.length < 30) {
    throw new Error(
      `Insufficient Historical records (${historical.length} found; at least 30 required for chronological ML splitting).`
    );
  }
  if (current.length === 0) {
    throw new Error("Dataset must contain at least one Current active employee record.");
  }

  // Reference date: use max Current Snapshot_Date if valid, else 2026-12-01
  const validCurrentDates = current
    .map((r) => r.Snapshot_Date)
    .filter(isValidIsoDate)
    .sort();
  const referenceDate =
    validCurrentDates.length > 0 ? validCurrentDates[validCurrentDates.length - 1] : REPORTING_REFERENCE_DATE;

  return {
    allRecords,
    historical,
    current,
    recentExits,
    referenceDate,
    sourceName,
    warnings,
  };
}

export async function loadDefaultDataset(): Promise<DatasetPartition> {
  const res = await fetch(DEFAULT_CSV_URL, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Unable to fetch default workforce CSV (${res.status}).`);
  }
  const text = await res.text();
  return parseCsvText(text, "Forge_Oil_and_Gas_Employee_Attrition.csv");
}
