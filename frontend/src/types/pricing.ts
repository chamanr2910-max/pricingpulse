export interface FormulaStep {
  name: string;
  formula: string;
  substituted: string;
  result: string;
}

export interface BaselineMetrics {
  price: number;
  unit_cost: number;
  units_sold: number;
  unit_margin: number;
  revenue: number;
  contribution: number;
  steps: FormulaStep[];
}

export interface BreakEvenAnalysis {
  old_unit_margin: number;
  new_unit_margin: number;
  below_cost: boolean;
  old_below_cost: boolean;
  break_even_units: number | null;
  break_even_volume_change_pct: number | null;
  break_even_elasticity: number | null;
  note: string | null;
  steps: FormulaStep[];
}

export interface ScenarioResult {
  label: "low" | "middle" | "high" | string;
  multiplier: number;
  elasticity: number;
  units_sold: number;
  units_change_pct: number;
  revenue: number;
  revenue_change_pct: number;
  contribution: number;
  contribution_change_abs: number;
  contribution_change_pct: number | null;
  beats_break_even: boolean | null;
  steps: FormulaStep[];
}

export interface DemandConversionResult {
  price_change_pct: number;
  volume_change_pct: number;
  customers_leaving: number | null;
  total_customers: number | null;
  elasticity: number;
  steps: FormulaStep[];
}

export interface PriceTestResponse {
  old_price: number;
  new_price: number;
  price_change_pct: number;
  discount_pct: number | null;
  campaign_cost: number;
  baseline: BaselineMetrics;
  break_even: BreakEvenAnalysis;
  base_elasticity: number;
  scenarios: {
    low: ScenarioResult;
    middle: ScenarioResult;
    high: ScenarioResult;
    [key: string]: ScenarioResult;
  };
  steps: FormulaStep[];
  below_cost: boolean;
  demand_conversion: DemandConversionResult | null;
  formula_breakdowns: string[];
}

export interface ShockConfig {
  harsher_demand_pct: number;
  cost_increase_pct: number;
  competitor_cut_pct: number;
  competitor_cross_elasticity: number;
}

export interface ShockResult {
  key: string;
  name: string;
  assumption_summary: string;
  rank: number;
  units_sold: number;
  unit_cost: number;
  revenue: number;
  contribution: number;
  below_cost: boolean;
  impact_vs_expected: number;
  contribution_drop: number;
  delta_vs_baseline: number;
  flips_to_loss: boolean;
  flips_to_negative_profit: boolean;
  steps: FormulaStep[];
}

export interface CombinedShockResult {
  units_sold: number;
  unit_cost: number;
  stressed_elasticity: number;
  revenue: number;
  contribution: number;
  below_cost: boolean;
  impact_vs_expected: number;
  contribution_drop: number;
  delta_vs_baseline: number;
  flips_to_loss: boolean;
  flips_to_negative_profit: boolean;
  steps: FormulaStep[];
}

export interface CrashTestResponse {
  old_price: number;
  new_price: number;
  base_unit_cost: number;
  current_units: number;
  base_elasticity: number;
  campaign_cost: number;
  shock_config: ShockConfig;
  baseline_contribution: number;
  expected_units: number;
  expected_revenue: number;
  expected_contribution: number;
  expected_delta_vs_baseline: number;
  expected_is_profitable_vs_baseline: boolean;
  shocks: ShockResult[];
  combined_shock: CombinedShockResult;
  top_flip_assumption: string;
  top_flip_assumption_key: string;
  decision_flips_on_top_shock: boolean;
  decision_flips_on_combined: boolean;
  verdict: string;
  steps: FormulaStep[];
  formula_breakdowns: string[];
}

export type PriceChangeMode = "price_change" | "discount";

export interface ActiveScenarioInputs {
  currentPrice: number;
  unitCost: number;
  currentUnits: number;
  campaignCost: number;
  mode: PriceChangeMode;
  priceChangePercent: number; // e.g. 5 for +5%
  discountPercent: number; // e.g. 15 for 15%
  customersLeavingOutOf100: number; // for +10% price hike prompt
  elasticity: number;
}

export interface ScenarioReceiptRecord {
  id: number;
  title: string;
  inputs_json: ActiveScenarioInputs;
  results_json: PriceTestResponse;
  crash_test_json: CrashTestResponse | null;
  created_at: string;
}

export interface SaveScenarioReceiptPayload {
  title: string;
  inputs_json: ActiveScenarioInputs;
  results_json: PriceTestResponse;
  crash_test_json: CrashTestResponse | null;
}

export interface SaaSScenarioResult {
  label: string;
  new_monthly_churn: number;
  new_ltv: number;
  ltv_change_abs: number;
  ltv_change_pct: number;
  beats_break_even: boolean;
  steps: FormulaStep[];
}

export interface SaaSChurnResponse {
  old_price: number;
  new_price: number;
  price_change_pct: number;
  old_monthly_churn: number;
  break_even_churn: number;
  old_ltv: number;
  gross_margin_pct: number;
  break_even_steps: FormulaStep[];
  scenarios: SaaSScenarioResult[];
  steps: FormulaStep[];
  formula_breakdowns: string[];
}

export interface SaaSChurnRequestPayload {
  old_price: number;
  old_monthly_churn: number;
  price_change_pct: number;
  new_monthly_churns: number[];
  gross_margin_pct?: number;
}


