export function formatCurrency(value: number, decimals = 0): string {
  const sign = value < 0 ? "-" : "";
  const formatted = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}$${formatted}`;
}

export function formatSignedCurrency(value: number, decimals = 0): string {
  if (Math.abs(value) < 0.005) return "$0";
  const prefix = value > 0 ? "+" : "-";
  const formatted = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${prefix}$${formatted}`;
}

export function formatPercent(fraction: number | null, decimals = 1, signed = true): string {
  if (fraction === null || Number.isNaN(fraction)) return "N/A";
  const pct = fraction * 100;
  const sign = signed && pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(decimals)}%`;
}

export function formatUnits(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function customersLeavingToElasticity(customersLeaving: number): number {
  const dropPct = Math.min(Math.max(customersLeaving, 0), 99) / 100;
  if (dropPct === 0) return 0;
  return Math.log(1 - dropPct) / Math.log(1.1);
}

export function elasticityToCustomersLeaving(elasticity: number): number {
  const leaving = (1 - Math.pow(1.1, elasticity)) * 100;
  return Math.min(Math.max(Number(leaving.toFixed(1)), 0), 99);
}
