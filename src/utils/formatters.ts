export function formatCAD(amount: number, compact = false): string {
  if (!Number.isFinite(amount)) return "$0";
  if (compact && Math.abs(amount) >= 1_000_000) {
    return `$${(amount / 1_000_000).toFixed(2)}M CAD`;
  }
  return `${new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    maximumFractionDigits: 0,
  }).format(Math.round(amount))} CAD`;
}

export function formatPct(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "0.0%";
  return `${value.toFixed(decimals)}%`;
}

export function formatNumber(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "0";
  return value.toFixed(decimals);
}
