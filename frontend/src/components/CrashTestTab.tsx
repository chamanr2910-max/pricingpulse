import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Flame,
  ShieldAlert,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  ActiveScenarioInputs,
  CrashTestResponse,
  PriceTestResponse,
  ShockConfig,
} from "../types/pricing";
import { formatCurrency, formatSignedCurrency, formatUnits } from "../utils/format";
import { ShowTheMath } from "./ShowTheMath";

export interface CrashShockToggles {
  harsherDemandEnabled: boolean;
  costRiseEnabled: boolean;
  competitorCutEnabled: boolean;
}

interface CrashTestTabProps {
  inputs: ActiveScenarioInputs;
  priceTestResult: PriceTestResponse | null;
  shockConfig: ShockConfig;
  toggles: CrashShockToggles;
  onChangeShockConfig: (next: ShockConfig) => void;
  onChangeToggles: (next: CrashShockToggles) => void;
  result: CrashTestResponse | null;
  loading: boolean;
  error: string | null;
  onBackToTester: () => void;
}

function computeExactThresholds(
  crash: CrashTestResponse,
  priceTest: PriceTestResponse | null,
) {
  const cushion = crash.expected_contribution - crash.baseline_contribution;
  const newMargin = crash.new_price - crash.base_unit_cost;

  // 1. Unit cost rise % that erases cushion
  let costFlipPct: number | null = null;
  if (cushion > 0 && crash.base_unit_cost > 0 && crash.expected_units > 0) {
    costFlipPct = cushion / (crash.base_unit_cost * crash.expected_units);
  }

  // 2. Competitor price cut % that erases cushion
  let competitorFlipPct: number | null = null;
  if (cushion > 0 && crash.expected_units > 0 && newMargin > 0) {
    const reqMult =
      (crash.baseline_contribution + crash.campaign_cost) /
      (crash.expected_units * newMargin);
    if (reqMult > 0 && reqMult < 1) {
      const cross = Math.max(crash.shock_config.competitor_cross_elasticity, 0.01);
      competitorFlipPct = 1 - Math.pow(reqMult, 1 / cross);
    }
  }

  // 3. Demand elasticity flip threshold (= break-even elasticity)
  const breakEvenElasticity = priceTest?.break_even.break_even_elasticity ?? null;
  let demandHarsherFlipPct: number | null = null;
  if (
    cushion > 0 &&
    breakEvenElasticity !== null &&
    crash.base_elasticity !== 0 &&
    crash.new_price >= crash.old_price
  ) {
    const ratio = breakEvenElasticity / crash.base_elasticity - 1;
    if (ratio > 0) {
      demandHarsherFlipPct = ratio;
    }
  }

  return { costFlipPct, competitorFlipPct, breakEvenElasticity, demandHarsherFlipPct };
}

export function CrashTestTab({
  inputs,
  priceTestResult,
  shockConfig,
  toggles,
  onChangeShockConfig,
  onChangeToggles,
  result,
  loading,
  error,
  onBackToTester,
}: CrashTestTabProps) {
  const targetPrice =
    inputs.mode === "discount"
      ? inputs.currentPrice * (1 - inputs.discountPercent / 100)
      : inputs.currentPrice * (1 + inputs.priceChangePercent / 100);

  const chartData = result
    ? result.shocks.map((shock) => ({
        name: `#${shock.rank} ${shock.name}`,
        drop: Math.max(0, Math.round(shock.contribution_drop)),
        rawDrop: Math.round(shock.contribution_drop),
        flips: shock.flips_to_loss,
      }))
    : [];

  const thresholds = result ? computeExactThresholds(result, priceTestResult) : null;

  const allSteps = result
    ? [...result.steps, ...result.shocks.flatMap((s) => s.steps)]
    : [];

  return (
    <div className="space-y-6">
      {/* Active Scenario Carry-Over Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
          <span className="font-semibold tracking-wide text-slate-500 uppercase">
            Active Scenario from Tester
          </span>
          <span className="font-semibold text-slate-900 tabular-nums">
            Price: {formatCurrency(inputs.currentPrice, 2)} →{" "}
            {formatCurrency(targetPrice, 2)}
          </span>
          <span className="text-slate-600 tabular-nums">
            Cost: {formatCurrency(inputs.unitCost, 2)}
          </span>
          <span className="text-slate-600 tabular-nums">
            Units: {formatUnits(inputs.currentUnits)}/mo
          </span>
          <span className="text-slate-600 tabular-nums">
            Elasticity: {inputs.elasticity.toFixed(2)}
          </span>
          {result && (
            <span
              className={`font-semibold tabular-nums ${
                result.expected_is_profitable_vs_baseline
                  ? "text-emerald-700"
                  : "text-rose-700"
              }`}
            >
              Expected: {formatSignedCurrency(result.expected_delta_vs_baseline)} vs. base
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onBackToTester}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Edit Base Scenario
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Panel: Interactive Stress-Test Shocks */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Stress-Test Shocks
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Toggle and tune three real-world shocks to see what breaks your pricing move.
            </p>

            {/* Shock A: Harsher Demand Shock */}
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-900">
                    1. Harsher Demand Shock
                  </span>
                  <p className="text-[11px] text-slate-500">
                    {inputs.mode === "discount" || targetPrice < inputs.currentPrice
                      ? "Weaker customer lift than expected"
                      : "Steeper customer drop (elasticity shock)"}
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={toggles.harsherDemandEnabled}
                    onChange={(e) =>
                      onChangeToggles({
                        ...toggles,
                        harsherDemandEnabled: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded accent-slate-900"
                  />
                  Active
                </label>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={75}
                  step={5}
                  disabled={!toggles.harsherDemandEnabled}
                  value={Math.round(shockConfig.harsher_demand_pct * 100)}
                  onChange={(e) =>
                    onChangeShockConfig({
                      ...shockConfig,
                      harsher_demand_pct: Number(e.target.value) / 100,
                    })
                  }
                  className="h-2 w-full cursor-pointer accent-slate-900 disabled:opacity-40"
                />
                <span className="w-16 text-right font-mono text-xs font-bold text-slate-900 tabular-nums">
                  +{Math.round(shockConfig.harsher_demand_pct * 100)}%
                </span>
              </div>
            </div>

            {/* Shock B: Unit Cost Rise (10% - 20%) */}
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-900">
                    2. Unit Cost Rise (10%–20%)
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Supplier, shipping, or COGS inflation
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={toggles.costRiseEnabled}
                    onChange={(e) =>
                      onChangeToggles({
                        ...toggles,
                        costRiseEnabled: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded accent-slate-900"
                  />
                  Active
                </label>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <input
                  type="range"
                  min={10}
                  max={20}
                  step={1}
                  disabled={!toggles.costRiseEnabled}
                  value={Math.min(
                    20,
                    Math.max(10, Math.round(shockConfig.cost_increase_pct * 100)),
                  )}
                  onChange={(e) =>
                    onChangeShockConfig({
                      ...shockConfig,
                      cost_increase_pct: Number(e.target.value) / 100,
                    })
                  }
                  className="h-2 w-full cursor-pointer accent-slate-900 disabled:opacity-40"
                />
                <span className="w-16 text-right font-mono text-xs font-bold text-slate-900 tabular-nums">
                  +{Math.round(shockConfig.cost_increase_pct * 100)}%
                </span>
              </div>
              <div className="mt-2 flex gap-1.5">
                {[10, 15, 20].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    disabled={!toggles.costRiseEnabled}
                    onClick={() =>
                      onChangeShockConfig({
                        ...shockConfig,
                        cost_increase_pct: pct / 100,
                      })
                    }
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition disabled:opacity-40 ${
                      Math.round(shockConfig.cost_increase_pct * 100) === pct
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    +{pct}%
                  </button>
                ))}
              </div>
            </div>

            {/* Shock C: Competitor Price Cut */}
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-900">
                    3. Competitor Price Cut (%)
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Rival undercuts price, creating an extra demand hit
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={toggles.competitorCutEnabled}
                    onChange={(e) =>
                      onChangeToggles({
                        ...toggles,
                        competitorCutEnabled: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded accent-slate-900"
                  />
                  Active
                </label>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  disabled={!toggles.competitorCutEnabled}
                  value={Math.round(shockConfig.competitor_cut_pct * 100)}
                  onChange={(e) =>
                    onChangeShockConfig({
                      ...shockConfig,
                      competitor_cut_pct: Number(e.target.value) / 100,
                    })
                  }
                  className="h-2 w-full cursor-pointer accent-slate-900 disabled:opacity-40"
                />
                <span className="w-16 text-right font-mono text-xs font-bold text-slate-900 tabular-nums">
                  -{Math.round(shockConfig.competitor_cut_pct * 100)}%
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-600">
                <span>Rival cross-price sensitivity:</span>
                <select
                  disabled={!toggles.competitorCutEnabled}
                  value={shockConfig.competitor_cross_elasticity}
                  onChange={(e) =>
                    onChangeShockConfig({
                      ...shockConfig,
                      competitor_cross_elasticity: Number(e.target.value),
                    })
                  }
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-slate-800 disabled:opacity-40"
                >
                  <option value={0.5}>0.5× (low switch)</option>
                  <option value={1.0}>1.0× (proportional)</option>
                  <option value={1.5}>1.5× (high switch)</option>
                  <option value={2.0}>2.0× (commodity)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Combined Impact Summary */}
          {result && (
            <div
              className={`rounded-xl border p-5 shadow-xs ${
                result.decision_flips_on_combined ||
                !result.expected_is_profitable_vs_baseline
                  ? "border-rose-200 bg-rose-50/60"
                  : "border-emerald-200 bg-emerald-50/60"
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  All Active Shocks Combined
                </h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    result.combined_shock.delta_vs_baseline >= 0
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-rose-100 text-rose-800"
                  }`}
                >
                  {result.combined_shock.delta_vs_baseline >= 0
                    ? "Survives Combined Shock"
                    : "Loses vs. Baseline"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Combined Contribution</span>
                  <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                    {formatCurrency(result.combined_shock.contribution)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">vs. Current Baseline</span>
                  <div
                    className={`mt-0.5 text-lg font-bold tabular-nums ${
                      result.combined_shock.delta_vs_baseline >= 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {formatSignedCurrency(result.combined_shock.delta_vs_baseline)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: What Flips This Decision, Ranked Chart, Individual Shocks */}
        <div className="space-y-5 lg:col-span-7">
          {error && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">Crash test failed</p>
                <p className="mt-0.5 text-xs text-rose-700">{error}</p>
              </div>
            </div>
          )}

          {/* Highlighted "What Flips This Decision" Callout Card */}
          {result && (
            <div
              className={`rounded-xl border-2 p-5 shadow-xs ${
                result.decision_flips_on_top_shock
                  ? "border-rose-300 bg-rose-50/80"
                  : result.decision_flips_on_combined
                    ? "border-amber-300 bg-amber-50/80"
                    : result.expected_is_profitable_vs_baseline
                      ? "border-emerald-300 bg-emerald-50/70"
                      : "border-rose-300 bg-rose-50/80"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                      result.decision_flips_on_top_shock ||
                      !result.expected_is_profitable_vs_baseline
                        ? "bg-rose-600 text-white"
                        : result.decision_flips_on_combined
                          ? "bg-amber-600 text-white"
                          : "bg-emerald-600 text-white"
                    }`}
                  >
                    {result.decision_flips_on_top_shock ||
                    !result.expected_is_profitable_vs_baseline ? (
                      <AlertOctagon className="h-5 w-5" />
                    ) : result.decision_flips_on_combined ? (
                      <ShieldAlert className="h-5 w-5" />
                    ) : (
                      <CheckCircle2 className="h-5 w-5" />
                    )}
                  </span>
                  <div>
                    <div className="text-[11px] font-bold tracking-wider text-slate-600 uppercase">
                      What Flips This Decision
                    </div>
                    <h3 className="text-base font-bold text-slate-900">
                      #1 Risk: {result.top_flip_assumption}
                    </h3>
                  </div>
                </div>
                {loading && (
                  <span className="text-xs font-medium text-slate-500">Recalculating…</span>
                )}
              </div>

              <p className="mt-3 text-sm leading-relaxed font-medium text-slate-800">
                {result.verdict}
              </p>

              {/* Exact Flip Thresholds */}
              {thresholds && result.expected_is_profitable_vs_baseline && (
                <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-200/80 pt-3.5 sm:grid-cols-3">
                  <div className="rounded-lg bg-white/90 px-3 py-2">
                    <div className="text-[11px] font-medium text-slate-500">
                      Cost Rise Flip Point
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                      {thresholds.costFlipPct !== null
                        ? `+${(thresholds.costFlipPct * 100).toFixed(1)}% unit cost`
                        : "N/A"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2">
                    <div className="text-[11px] font-medium text-slate-500">
                      Demand Flip Point
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                      {thresholds.breakEvenElasticity !== null
                        ? `Elasticity ${thresholds.breakEvenElasticity.toFixed(2)}`
                        : "N/A"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2">
                    <div className="text-[11px] font-medium text-slate-500">
                      Rival Cut Flip Point
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                      {thresholds.competitorFlipPct !== null
                        ? `-${(thresholds.competitorFlipPct * 100).toFixed(1)}% rival price`
                        : "N/A"}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Recharts Horizontal Bar Chart Ranking Impact */}
          {result && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900">
                Assumption Impact Ranking (Contribution Loss vs. Expected)
              </h3>
              <p className="text-xs text-slate-500">
                Ranked highest to lowest contribution hit. Rose bars flip the move below
                baseline profit.
              </p>

              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 16, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e2e8f0"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      tick={{ fill: "#475569", fontSize: 12 }}
                      axisLine={{ stroke: "#cbd5e1" }}
                      tickLine={false}
                      tickFormatter={(v: number) => `-$${(v / 1000).toFixed(1)}k`}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={165}
                      tick={{ fill: "#1e293b", fontSize: 12, fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value: number) => [
                        `-${formatCurrency(value)}`,
                        "Contribution Drop",
                      ]}
                      contentStyle={{
                        borderRadius: "8px",
                        borderColor: "#cbd5e1",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="drop" radius={[0, 6, 6, 0]} maxBarSize={32}>
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={entry.flips ? "#e11d48" : "#d97706"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Individual Shock Breakdown Cards */}
          {result && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {result.shocks.map((shock) => (
                <div
                  key={shock.key}
                  className={`rounded-xl border p-4 shadow-xs ${
                    shock.flips_to_loss
                      ? "border-rose-200 bg-rose-50/40"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                      Rank #{shock.rank}
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        shock.flips_to_loss
                          ? "text-rose-700"
                          : shock.delta_vs_baseline >= 0
                            ? "text-emerald-700"
                            : "text-amber-700"
                      }`}
                    >
                      {shock.flips_to_loss
                        ? "Flips to Loss"
                        : shock.delta_vs_baseline >= 0
                          ? "Still Profitable"
                          : "Below Base"}
                    </span>
                  </div>
                  <h4 className="mt-2 text-sm font-bold text-slate-900">{shock.name}</h4>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {shock.assumption_summary}
                  </p>

                  <div className="mt-3 space-y-1.5 border-t border-slate-200/80 pt-2.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Contribution</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(shock.contribution)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Shock Impact</span>
                      <span className="font-bold text-rose-600 tabular-nums">
                        {formatSignedCurrency(shock.impact_vs_expected)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">vs. Baseline</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          shock.delta_vs_baseline >= 0
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {formatSignedCurrency(shock.delta_vs_baseline)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Collapsible Show the Math */}
          {result && (
            <ShowTheMath
              title="Show the Math — Crash Test Shock Working"
              steps={allSteps}
              breakdowns={result.formula_breakdowns}
            />
          )}
        </div>
      </div>
    </div>
  );
}
