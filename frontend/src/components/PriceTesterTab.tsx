import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ActiveScenarioInputs, PriceTestResponse } from "../types/pricing";
import {
  customersLeavingToElasticity,
  elasticityToCustomersLeaving,
  formatCurrency,
  formatPercent,
  formatSignedCurrency,
  formatUnits,
} from "../utils/format";
import { ShowTheMath } from "./ShowTheMath";

interface PriceTesterTabProps {
  inputs: ActiveScenarioInputs;
  onChangeInputs: (next: ActiveScenarioInputs) => void;
  result: PriceTestResponse | null;
  loading: boolean;
  error: string | null;
  onGoToCrashTest: () => void;
}

export function PriceTesterTab({
  inputs,
  onChangeInputs,
  result,
  loading,
  error,
  onGoToCrashTest,
}: PriceTesterTabProps) {
  const targetPricePreview =
    inputs.mode === "discount"
      ? inputs.currentPrice * (1 - inputs.discountPercent / 100)
      : inputs.currentPrice * (1 + inputs.priceChangePercent / 100);

  const applyPresetHike = () => {
    onChangeInputs({
      currentPrice: 100,
      unitCost: 60,
      currentUnits: 1000,
      campaignCost: 0,
      mode: "price_change",
      priceChangePercent: 5,
      discountPercent: 15,
      customersLeavingOutOf100: elasticityToCustomersLeaving(-1.5),
      elasticity: -1.5,
    });
  };

  const applyPresetDiscount = () => {
    onChangeInputs({
      currentPrice: 100,
      unitCost: 60,
      currentUnits: 1000,
      campaignCost: 0,
      mode: "discount",
      priceChangePercent: 5,
      discountPercent: 15,
      customersLeavingOutOf100: elasticityToCustomersLeaving(-2.0),
      elasticity: -2.0,
    });
  };

  const handleNumberField = (
    field: keyof ActiveScenarioInputs,
    raw: string,
    fallback = 0,
  ) => {
    const parsed = Number(raw);
    onChangeInputs({
      ...inputs,
      [field]: Number.isFinite(parsed) ? parsed : fallback,
    });
  };

  const handleCustomersLeavingSlider = (leaving: number) => {
    const elasticity = Number(customersLeavingToElasticity(leaving).toFixed(4));
    onChangeInputs({
      ...inputs,
      customersLeavingOutOf100: leaving,
      elasticity,
    });
  };

  const handleElasticityInput = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    onChangeInputs({
      ...inputs,
      elasticity: parsed,
      customersLeavingOutOf100: elasticityToCustomersLeaving(parsed),
    });
  };

  const chartData = result
    ? [
        {
          name: "Current",
          contribution: Math.round(result.baseline.contribution),
          fill: "#334155",
        },
        {
          name: "Low (0.7x)",
          contribution: Math.round(result.scenarios.low.contribution),
          fill:
            result.scenarios.low.contribution >= result.baseline.contribution
              ? "#059669"
              : "#e11d48",
        },
        {
          name: "Middle (1.0x)",
          contribution: Math.round(result.scenarios.middle.contribution),
          fill:
            result.scenarios.middle.contribution >= result.baseline.contribution
              ? "#059669"
              : "#e11d48",
        },
        {
          name: "High (1.3x)",
          contribution: Math.round(result.scenarios.high.contribution),
          fill:
            result.scenarios.high.contribution >= result.baseline.contribution
              ? "#059669"
              : "#e11d48",
        },
      ]
    : [];

  const allMathSteps = result
    ? [
        ...result.steps,
        ...result.scenarios.low.steps,
        ...result.scenarios.middle.steps,
        ...result.scenarios.high.steps,
      ]
    : [];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Panel: Inputs & Plain-Language Demand Converter */}
      <div className="space-y-5 lg:col-span-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Unit Economics &amp; Price Change
              </h2>
              <p className="text-xs text-slate-500">
                Test a price hike or discount before launching it live.
              </p>
            </div>
          </div>

          {/* Demo Presets */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              Demo presets:
            </span>
            <button
              type="button"
              onClick={applyPresetHike}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-100"
            >
              +5% Price Hike
            </button>
            <button
              type="button"
              onClick={applyPresetDiscount}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-100"
            >
              15% Discount
            </button>
          </div>

          {/* Core Inputs */}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Current Price ($)</span>
              <input
                type="number"
                min={0.01}
                step="1"
                value={inputs.currentPrice}
                onChange={(e) => handleNumberField("currentPrice", e.target.value, 100)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Unit Cost ($)</span>
              <input
                type="number"
                min={0}
                step="1"
                value={inputs.unitCost}
                onChange={(e) => handleNumberField("unitCost", e.target.value, 0)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Monthly Units Sold</span>
              <input
                type="number"
                min={0}
                step="10"
                value={inputs.currentUnits}
                onChange={(e) => handleNumberField("currentUnits", e.target.value, 0)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Campaign Cost ($) <span className="text-slate-400">(optional)</span>
              </span>
              <input
                type="number"
                min={0}
                step="100"
                value={inputs.campaignCost}
                onChange={(e) => handleNumberField("campaignCost", e.target.value, 0)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>
          </div>

          {/* Toggle: Price Change (%) vs Discount (%) */}
          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                Proposed Move
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeInputs({ ...inputs, mode: "price_change" })}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    inputs.mode === "price_change"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Price Change (%)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeInputs({ ...inputs, mode: "discount" })}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    inputs.mode === "discount"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Discount (%)
                </button>
              </div>
            </div>

            {inputs.mode === "price_change" ? (
              <div className="mt-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">
                    Price Change (%)
                  </label>
                  <span className="text-xs font-semibold text-slate-900 tabular-nums">
                    New Price: {formatCurrency(targetPricePreview, 2)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-3">
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    step={1}
                    value={inputs.priceChangePercent}
                    onChange={(e) =>
                      handleNumberField("priceChangePercent", e.target.value, 0)
                    }
                    className="h-2 w-full cursor-pointer accent-slate-900"
                  />
                  <input
                    type="number"
                    min={-95}
                    max={500}
                    step="0.5"
                    value={inputs.priceChangePercent}
                    onChange={(e) =>
                      handleNumberField("priceChangePercent", e.target.value, 0)
                    }
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-semibold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">
                    Discount (%)
                  </label>
                  <span className="text-xs font-semibold text-slate-900 tabular-nums">
                    Discounted Price: {formatCurrency(targetPricePreview, 2)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={1}
                    value={inputs.discountPercent}
                    onChange={(e) =>
                      handleNumberField("discountPercent", e.target.value, 0)
                    }
                    className="h-2 w-full cursor-pointer accent-slate-900"
                  />
                  <input
                    type="number"
                    min={0}
                    max={99}
                    step="0.5"
                    value={inputs.discountPercent}
                    onChange={(e) =>
                      handleNumberField("discountPercent", e.target.value, 0)
                    }
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-semibold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Plain-Language Demand Converter */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Plain-Language Demand Estimate
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                “If you raised the price 10%, how many of 100 customers would leave?”
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-900 px-3 py-1.5 text-right text-white">
              <div className="text-[10px] tracking-wider text-slate-300 uppercase">
                Elasticity
              </div>
              <div className="font-mono text-sm font-bold tabular-nums">
                {inputs.elasticity.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">
                Customers leaving (out of 100):
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {inputs.customersLeavingOutOf100.toFixed(1)} / 100 (
                -{inputs.customersLeavingOutOf100.toFixed(1)}% volume)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={60}
              step={1}
              value={inputs.customersLeavingOutOf100}
              onChange={(e) => handleCustomersLeavingSlider(Number(e.target.value))}
              className="mt-2 h-2 w-full cursor-pointer accent-slate-900"
            />
            <div className="mt-1 flex justify-between text-[11px] text-slate-400">
              <span>0 (sticky)</span>
              <span>15 (-1.71)</span>
              <span>30 (-3.74)</span>
              <span>60 (-9.61)</span>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <div className="font-mono text-[11px] text-slate-600">
              ln(1 - {(inputs.customersLeavingOutOf100 / 100).toFixed(3)}) / ln(1.10) ={" "}
              <span className="font-semibold text-slate-900">
                {inputs.elasticity.toFixed(2)}
              </span>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <span>Fine-tune:</span>
              <input
                type="number"
                step="0.1"
                value={inputs.elasticity}
                onChange={(e) => handleElasticityInput(e.target.value)}
                className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Right Panel: Break-Even Hero, Scenarios, Chart, Show the Math */}
      <div className="space-y-5 lg:col-span-7">
        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold">Unable to run calculation</p>
              <p className="mt-0.5 text-xs text-rose-700">{error}</p>
            </div>
          </div>
        )}

        {/* Red Below-Cost Warning Banner */}
        {result?.below_cost && (
          <div className="flex items-start gap-3 rounded-xl border-2 border-rose-300 bg-rose-50 p-4 shadow-xs">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <h3 className="text-sm font-bold text-rose-900">
                Below-Cost Warning: New Price ({formatCurrency(result.new_price, 2)}) ≤ Unit Cost (
                {formatCurrency(result.baseline.unit_cost, 2)})
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-rose-800">
                {result.break_even.note ??
                  "At or below unit cost, every unit sold loses money or earns zero margin—volume cannot make this price profitable."}
              </p>
            </div>
          </div>
        )}

        {/* Hero Break-Even Card FIRST */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Break-Even Threshold
                </h2>
                <p className="text-xs text-slate-500">
                  Hard margin math —{" "}
                  <span className="font-semibold text-slate-700">
                    never depends on your demand guess
                  </span>
                </p>
              </div>
            </div>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
              Demand-Independent Fact
            </span>
          </div>

          {result ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                <div className="text-xs font-medium text-slate-500">
                  Break-Even Volume Change
                </div>
                <div
                  className={`mt-1 text-2xl font-bold tabular-nums ${
                    result.below_cost ? "text-rose-600" : "text-slate-900"
                  }`}
                >
                  {result.break_even.break_even_volume_change_pct !== null
                    ? formatPercent(result.break_even.break_even_volume_change_pct)
                    : "Impossible"}
                </div>
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  {result.break_even.break_even_units !== null
                    ? `${formatUnits(result.break_even.break_even_units)} units/mo needed`
                    : "New margin ≤ $0"}
                </div>
              </div>

              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                <div className="text-xs font-medium text-slate-500">
                  Break-Even Elasticity
                </div>
                <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {result.break_even.break_even_elasticity !== null
                    ? result.break_even.break_even_elasticity.toFixed(2)
                    : "N/A"}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {result.break_even.break_even_elasticity !== null
                    ? result.price_change_pct >= 0
                      ? "Profitable if elasticity is gentler"
                      : "Profitable if elasticity is steeper"
                    : result.break_even.note ?? "Undefined"}
                </div>
              </div>

              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                <div className="text-xs font-medium text-slate-500">Unit Margin Shift</div>
                <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {formatCurrency(result.break_even.old_unit_margin, 2)}{" "}
                  <span className="text-slate-400">→</span>{" "}
                  <span
                    className={
                      result.break_even.new_unit_margin <= 0
                        ? "text-rose-600"
                        : result.break_even.new_unit_margin >=
                            result.break_even.old_unit_margin
                          ? "text-emerald-600"
                          : "text-amber-600"
                    }
                  >
                    {formatCurrency(result.break_even.new_unit_margin, 2)}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  Base contribution: {formatCurrency(result.baseline.contribution)}/mo
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 h-24 animate-pulse rounded-lg bg-slate-100" />
          )}
        </div>

        {/* Low / Middle / High Demand Scenario Cards */}
        {result && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Demand Sensitivity Scenarios (0.7× / 1.0× / 1.3× Elasticity)
                </h3>
                <p className="text-xs text-slate-500">
                  Comparing expected outcomes around your {result.base_elasticity.toFixed(2)}{" "}
                  elasticity estimate.
                </p>
              </div>
              {loading && (
                <span className="text-xs font-medium text-slate-400">Updating…</span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {(["low", "middle", "high"] as const).map((key) => {
                const s = result.scenarios[key];
                const isProfitable = Boolean(s.beats_break_even);
                const isMiddle = key === "middle";

                return (
                  <div
                    key={key}
                    className={`rounded-xl border p-4 transition ${
                      isMiddle
                        ? "border-slate-900 bg-slate-50/70 ring-1 ring-slate-900/10"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold tracking-wide text-slate-800 uppercase">
                        {key} ({s.multiplier}×)
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          isProfitable
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {isProfitable ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {isProfitable ? "Profitable" : "Below Base"}
                      </span>
                    </div>

                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      Elasticity: {s.elasticity.toFixed(2)}
                    </div>

                    <div className="mt-3 space-y-2 border-t border-slate-200/80 pt-3 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Units Sold</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatUnits(s.units_sold)} ({formatPercent(s.units_change_pct)})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Revenue</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(s.revenue)} ({formatPercent(s.revenue_change_pct)})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Contribution</span>
                        <span
                          className={`font-bold tabular-nums ${
                            isProfitable ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {formatCurrency(s.contribution)} (
                          {formatPercent(s.contribution_change_pct)})
                        </span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">vs. Baseline</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            s.contribution_change_abs >= 0
                              ? "text-emerald-600"
                              : "text-rose-600"
                          }`}
                        >
                          {formatSignedCurrency(s.contribution_change_abs)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Recharts Bar Chart: Current vs Low / Middle / High Contribution */}
        {result && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Monthly Contribution Comparison
                </h3>
                <p className="text-xs text-slate-500">
                  Current baseline vs. Low, Middle, and High demand scenarios
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToCrashTest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                Stress-Test in Crash Test
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 12, right: 16, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: "#475569", fontSize: 12 }}
                    axisLine={{ stroke: "#cbd5e1" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "#475569", fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    formatter={(value: number) => [formatCurrency(value), "Contribution"]}
                    contentStyle={{
                      borderRadius: "8px",
                      borderColor: "#cbd5e1",
                      fontSize: "12px",
                    }}
                  />
                  <ReferenceLine
                    y={result.baseline.contribution}
                    stroke="#64748b"
                    strokeDasharray="4 4"
                    label={{
                      value: `Baseline ${formatCurrency(result.baseline.contribution)}`,
                      position: "insideTopRight",
                      fill: "#475569",
                      fontSize: 11,
                    }}
                  />
                  <Bar dataKey="contribution" radius={[6, 6, 0, 0]} maxBarSize={64}>
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Collapsible "Show the Math" */}
        {result && (
          <ShowTheMath
            title="Show the Math — Price & Break-Even Formulas"
            steps={allMathSteps}
            breakdowns={result.formula_breakdowns}
          />
        )}
      </div>
    </div>
  );
}
