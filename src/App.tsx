import { useCallback, useEffect, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { AppShell, type NavPage } from "./components/AppShell";
import { buildWorkforceAnalytics } from "./ml/workforceEngine";
import { AttritionSimulator } from "./pages/AttritionSimulator";
import { ExecutiveDashboard } from "./pages/ExecutiveDashboard";
import { PredictiveAnalytics } from "./pages/PredictiveAnalytics";
import type { WorkforceAnalyticsBundle } from "./types/workforce";
import { loadDefaultDataset, parseCsvText } from "./utils/csvLoader";

const THEME_STORAGE_KEY = "forge-workforce-theme";

export default function App() {
  const [activePage, setActivePage] = useState<NavPage>("executive");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });

  const [bundle, setBundle] = useState<WorkforceAnalyticsBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const initializeDefault = useCallback(async () => {
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const dataset = await loadDefaultDataset();
      const analytics = buildWorkforceAnalytics(dataset);
      setBundle(analytics);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load Forge Oil and Gas workforce dataset."
      );
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    initializeDefault();
  }, [initializeDefault]);

  const handleUploadCsv = async (file: File) => {
    setErrorMsg(null);
    setIsRefreshing(true);
    try {
      const text = await file.text();
      const dataset = parseCsvText(text, file.name);
      const analytics = buildWorkforceAnalytics(dataset);
      setBundle(analytics);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "CSV validation failed. Ensure all required workforce columns are present."
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  if (loading && !bundle) {
    return (
      <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0E0F13] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-lg bg-[#FF6B00] flex items-center justify-center text-white font-display font-bold">
            F
          </div>
          <div className="font-display font-bold text-base text-[#171717] dark:text-white">
            Loading Forge Workforce Intelligence
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Parsing dataset partitions and fitting chronological logistic regression horizons...
          </p>
        </div>
      </div>
    );
  }

  return (
    <AppShell
      activePage={activePage}
      onSelectPage={setActivePage}
      sidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
      mobileMenuOpen={mobileMenuOpen}
      onSetMobileMenuOpen={setMobileMenuOpen}
      theme={theme}
      onToggleTheme={toggleTheme}
      sourceName={bundle?.dataset.sourceName || "Forge_Oil_and_Gas_Employee_Attrition.csv"}
      referenceDate={bundle?.dataset.referenceDate || "2026-12-01"}
      onUploadCsv={handleUploadCsv}
      onRefreshData={initializeDefault}
      isRefreshing={isRefreshing}
    >
      {errorMsg && (
        <div className="mb-5 p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex items-start justify-between gap-3 text-sm text-red-700 dark:text-red-300">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Data Validation Alert:</span> {errorMsg}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-600 dark:text-red-400 hover:opacity-75"
            aria-label="Dismiss alert"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bundle?.dataset.warnings && bundle.dataset.warnings.length > 0 && (
        <div className="mb-5 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300">
          {bundle.dataset.warnings.join(" ")}
        </div>
      )}

      {bundle && activePage === "executive" && (
        <ExecutiveDashboard bundle={bundle} theme={theme} />
      )}
      {bundle && activePage === "predictive" && (
        <PredictiveAnalytics bundle={bundle} theme={theme} />
      )}
      {bundle && activePage === "simulator" && (
        <AttritionSimulator bundle={bundle} />
      )}
    </AppShell>
  );
}
