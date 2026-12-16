import React, { useRef } from "react";
import {
  BarChart3,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Menu,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from "lucide-react";

export type NavPage = "executive" | "predictive" | "simulator";

interface AppShellProps {
  activePage: NavPage;
  onSelectPage: (page: NavPage) => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  mobileMenuOpen: boolean;
  onSetMobileMenuOpen: (open: boolean) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  sourceName: string;
  referenceDate: string;
  onUploadCsv: (file: File) => void;
  onRefreshData: () => void;
  isRefreshing: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: NavPage; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "executive", label: "Executive Dashboard", icon: BarChart3 },
  { id: "predictive", label: "Predictive Analytics", icon: BrainCircuit },
  { id: "simulator", label: "Employee Attrition Simulator", icon: SlidersHorizontal },
];

export const AppShell: React.FC<AppShellProps> = ({
  activePage,
  onSelectPage,
  sidebarCollapsed,
  onToggleSidebar,
  mobileMenuOpen,
  onSetMobileMenuOpen,
  theme,
  onToggleTheme,
  sourceName,
  referenceDate,
  onUploadCsv,
  onRefreshData,
  isRefreshing,
  children,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadCsv(file);
    }
    e.target.value = "";
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-[#F8F9FC] dark:bg-[#0E0F13] text-[#171717] dark:text-[#F3F4F6] transition-colors duration-200">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => onSetMobileMenuOpen(false)}
        />
      )}

      {/* Collapsible Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen flex flex-col bg-white dark:bg-[#171717] border-r border-neutral-200 dark:border-neutral-800 transition-all duration-200 shrink-0 ${
          sidebarCollapsed ? "lg:w-[76px]" : "lg:w-[264px]"
        } ${mobileMenuOpen ? "translate-x-0 w-[264px]" : "-translate-x-full lg:translate-x-0"}`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6B00] flex items-center justify-center shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2L4 7v6c0 5 3.5 8.5 8 9 4.5-.5 8-4 8-9V7l-8-5z" />
                <path d="M9 12l2 2 4-4" />
              </svg>
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-display font-bold text-sm tracking-tight text-[#171717] dark:text-white truncate">
                  Forge Oil &amp; Gas
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  Workforce Intelligence
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onSetMobileMenuOpen(false)}
            className="lg:hidden p-2 rounded-lg text-neutral-500 hover:text-[#171717] dark:hover:text-white"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links (Exactly 3 items) */}
        <nav className="flex-1 px-3 py-5 space-y-1.5" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectPage(item.id);
                  onSetMobileMenuOpen(false);
                }}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#FF6B00] ${
                  isActive
                    ? "bg-[#FFF0E5] dark:bg-[#FF6B00]/15 text-[#FF6B00]"
                    : "text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 hover:text-[#171717] dark:hover:text-white"
                } ${sidebarCollapsed ? "lg:justify-center lg:px-2" : ""}`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!sidebarCollapsed && (
                  <span className="truncate text-left">{item.label}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer & Collapse Toggle */}
        <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
          {!sidebarCollapsed && (
            <div className="px-2 text-xs text-neutral-500 dark:text-neutral-400 space-y-1">
              <div className="font-medium text-neutral-700 dark:text-neutral-300 truncate">
                Calgary, Alberta HQ
              </div>
              <div className="truncate">Snapshot: {referenceDate}</div>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleSidebar}
            className="hidden lg:flex w-full items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-sm border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onSetMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-base sm:text-lg text-[#171717] dark:text-white truncate">
                {activeNav.label}
              </h1>
              <div className="hidden sm:flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 truncate">
                <span className="truncate max-w-[240px]">{sourceName}</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Ref {referenceDate}</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Synthetic Demo Data</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Upload workforce CSV dataset"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1E2025] text-[#171717] dark:text-neutral-100 hover:border-[#FF6B00] hover:text-[#FF6B00] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Upload CSV</span>
            </button>

            <button
              type="button"
              onClick={onRefreshData}
              disabled={isRefreshing}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1E2025] text-[#171717] dark:text-neutral-100 hover:border-[#FF6B00] hover:text-[#FF6B00] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Reload default dataset & retrain models"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1E2025] text-[#171717] dark:text-neutral-100 hover:border-[#FF6B00] hover:text-[#FF6B00] transition-colors shrink-0 cursor-pointer"
              aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            >
              {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1480px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
