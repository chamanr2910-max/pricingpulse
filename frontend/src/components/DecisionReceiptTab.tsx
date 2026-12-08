import { useEffect, useState } from "react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  CheckSquare,
  FolderOpen,
  History,
  Printer,
  Save,
  ShieldAlert,
  X,
} from "lucide-react";
import { listScenarioReceipts, saveScenarioReceipt } from "../api/client";
import type {
  ActiveScenarioInputs,
  CrashTestResponse,
  PriceTestResponse,
  ScenarioReceiptRecord,
} from "../types/pricing";
import {
  formatCurrency,
  formatPercent,
  formatSignedCurrency,
  formatUnits,
} from "../utils/format";

interface DecisionReceiptTabProps {
  title: string;
  onChangeTitle: (nextTitle: string) => void;
  receiptDate: string;
  inputs: ActiveScenarioInputs;
  priceResult: PriceTestResponse | null;
  crashResult: CrashTestResponse | null;
  onLoadReceipt: (receipt: ScenarioReceiptRecord) => void;
}

type VerdictStatus = "Safe Margin" | "Fragile" | "Loses Money";

function deriveReceiptStatus(
  priceResult: PriceTestResponse,
  crashResult: CrashTestResponse | null,
): { status: VerdictStatus; reason: string } {
  const middle = priceResult.scenarios.middle;

  if (priceResult.below_cost || middle.contribution_change_abs < 0) {
    return {
      status: "Loses Money",
      reason: priceResult.below_cost
        ? "Proposed price is at or below unit cost."
        : `Expected middle scenario loses ${formatCurrency(
            Math.abs(middle.contribution_change_abs),
          )}/mo vs. baseline.`,
    };
  }

  if (
    crashResult?.decision_flips_on_top_shock ||
    crashResult?.decision_flips_on_combined ||
    priceResult.scenarios.high.contribution_change_abs < 0 ||
    priceResult.scenarios.low.contribution_change_abs < 0
  ) {
    return {
      status: "Fragile",
      reason: crashResult?.decision_flips_on_top_shock
        ? `Profitable at base elasticity, but flips to a loss under ${crashResult.top_flip_assumption}.`
        : crashResult?.decision_flips_on_combined
          ? "Profitable at base elasticity, but flips to a loss under combined downside shocks."
          : "Profitable in middle case, but sensitive to demand variance across 0.7×–1.3× scenarios.",
    };
  }

  return {
    status: "Safe Margin",
    reason:
      "Remains profitable vs. baseline across demand sensitivity scenarios and crash-test shocks.",
  };
}

function buildLiveTestChecklist(
  inputs: ActiveScenarioInputs,
  priceResult: PriceTestResponse,
  crashResult: CrashTestResponse | null,
): string[] {
  const isDiscount =
    inputs.mode === "discount" || priceResult.new_price < priceResult.old_price;
  const topRisk = crashResult?.top_flip_assumption ?? "Demand elasticity";

  if (isDiscount) {
    const beVol =
      priceResult.break_even.break_even_volume_change_pct !== null
        ? formatPercent(priceResult.break_even.break_even_volume_change_pct)
        : "an unreachable volume level";
    return [
      `Run a 14-day fenced promo cohort first and verify unit volume lifts past the ${beVol} break-even hurdle before rolling out site-wide.`,
      "Gate the discount (new buyers, annual pre-pay, or minimum order threshold) so existing full-price buyers do not capture margin for free.",
      `Stress-check ${topRisk} before launch: confirm supplier/fulfillment unit costs are locked so discounted margin never slips below cost.`,
      "Track 60-day repeat purchase or retention rate on discounted cohorts to ensure promo buyers do not churn once prices normalize.",
    ];
  }

  const beVol =
    priceResult.break_even.break_even_volume_change_pct !== null
      ? formatPercent(priceResult.break_even.break_even_volume_change_pct)
      : "0%";
  const beElast =
    priceResult.break_even.break_even_elasticity !== null
      ? priceResult.break_even.break_even_elasticity.toFixed(2)
      : "N/A";

  return [
    `Launch an A/B price test on new prospects (or one geography/tier) for 2 weeks and verify conversion drop stays inside ${beVol} (break-even elasticity ${beElast}).`,
    "Grandfather existing loyal customers—or pair the increase with a visible value upgrade—to protect near-term retention.",
    `Build a contingency plan for ${topRisk}: monitor rival price promos and unit-cost quotes weekly during the rollout window.`,
    "Review win/loss sales notes and support tickets after the first 50 quotes to catch pushback before updating all price sheets.",
  ];
}

export function DecisionReceiptTab({
  title,
  onChangeTitle,
  receiptDate,
  inputs,
  priceResult,
  crashResult,
  onLoadReceipt,
}: DecisionReceiptTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [savedReceipts, setSavedReceipts] = useState<ScenarioReceiptRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchSavedReceipts = async () => {
    setLoadingList(true);
    try {
      const items = await listScenarioReceipts();
      setSavedReceipts(items);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not fetch saved receipts.",
      );
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    fetchSavedReceipts();
  }, []);

  const handleSaveReceipt = async () => {
    if (!priceResult) return;
    setSaving(true);
    setActionError(null);
    setSaveNotice(null);

    const cleanTitle = title.trim() || "Untitled Pricing Decision";
    try {
      const created = await saveScenarioReceipt({
        title: cleanTitle,
        inputs_json: inputs,
        results_json: priceResult,
        crash_test_json: crashResult,
      });
      setSaveNotice(`Saved "${created.title}" (#${created.id})`);
      await fetchSavedReceipts();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to save receipt to SQLite.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  if (!priceResult) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-xs">
        Run a scenario in Tab 1 (Price &amp; Discount Tester) to generate a Decision
        Receipt.
      </div>
    );
  }

  const { status, reason } = deriveReceiptStatus(priceResult, crashResult);
  const checklist = buildLiveTestChecklist(inputs, priceResult, crashResult);

  const moveLabel =
    inputs.mode === "discount"
      ? `${inputs.discountPercent.toFixed(1)}% Discount (${formatCurrency(
          priceResult.old_price,
          2,
        )} → ${formatCurrency(priceResult.new_price, 2)})`
      : `${priceResult.price_change_pct >= 0 ? "+" : ""}${(
          priceResult.price_change_pct * 100
        ).toFixed(1)}% Price Change (${formatCurrency(
          priceResult.old_price,
          2,
        )} → ${formatCurrency(priceResult.new_price, 2)})`;

  const statusBadgeStyles =
    status === "Safe Margin"
      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
      : status === "Fragile"
        ? "border-amber-300 bg-amber-50 text-amber-800"
        : "border-rose-300 bg-rose-50 text-rose-800";

  const StatusIcon =
    status === "Safe Margin"
      ? CheckCircle2
      : status === "Fragile"
        ? ShieldAlert
        : AlertOctagon;

  const formattedDate = new Date(receiptDate).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="space-y-4">
      {/* Top Action Bar (Hidden in Print) */}
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSaveReceipt}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving…" : "Save Receipt"}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Export PDF / Print
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawerOpen((prev) => !prev);
              if (!drawerOpen) fetchSavedReceipts();
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <History className="h-3.5 w-3.5" />
            Saved Receipts ({savedReceipts.length})
          </button>
        </div>

        <div className="flex items-center gap-3">
          {saveNotice && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <BookmarkCheck className="h-3.5 w-3.5" />
              {saveNotice}
            </span>
          )}
          {actionError && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              {actionError}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Saved Receipts Sidebar/Drawer (Hidden in Print) */}
        {drawerOpen && (
          <aside className="print:hidden w-full shrink-0 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:w-80">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Saved Decision Receipts
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close saved receipts"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingList ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Loading saved receipts…
              </p>
            ) : savedReceipts.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No saved receipts yet. Click <strong>Save Receipt</strong> to store
                this scenario in SQLite.
              </p>
            ) : (
              <div className="mt-3 max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
                {savedReceipts.map((item) => {
                  const dateLabel = new Date(item.created_at).toLocaleDateString(
                    "en-US",
                    { month: "short", day: "numeric", year: "numeric" },
                  );
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 transition hover:border-slate-300"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            {item.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {dateLabel} ·{" "}
                            {formatCurrency(item.results_json.old_price, 2)} →{" "}
                            {formatCurrency(item.results_json.new_price, 2)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onLoadReceipt(item);
                            setSaveNotice(`Loaded "${item.title}"`);
                          }}
                          className="shrink-0 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                        >
                          Load
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        {/* Printable One-Page Decision Receipt */}
        <article
          id="decision-receipt-sheet"
          className="mx-auto w-full max-w-4xl flex-1 rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none"
        >
          {/* 1. Header */}
          <header className="border-b border-slate-200 pb-4 print:pb-3">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  PricingPulse Decision Receipt · {formattedDate}
                </div>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => onChangeTitle(e.target.value)}
                  aria-label="Scenario title"
                  placeholder="Enter scenario title..."
                  className="print:hidden mt-1 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-1.5 text-xl font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
                <h2 className="hidden print:block mt-1 text-xl font-bold text-slate-900">
                  {title.trim() || "Untitled Pricing Decision"}
                </h2>
                <p className="mt-1.5 text-sm font-medium text-slate-700">
                  Proposed Move: <span className="font-bold text-slate-900">{moveLabel}</span>
                </p>
              </div>

              <div className="flex flex-col items-end gap-1">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-bold ${statusBadgeStyles}`}
                >
                  <StatusIcon className="h-4 w-4" />
                  {status}
                </span>
                <span className="max-w-xs text-right text-[11px] text-slate-500">
                  {reason}
                </span>
              </div>
            </div>
          </header>

          {/* 2. Break-Even Summary */}
          <section className="mt-4 border-b border-slate-200 pb-4 print:mt-3 print:pb-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-bold tracking-wider text-slate-800 uppercase">
                1. Break-Even Summary (Demand-Independent)
              </h3>
              <span className="text-[11px] text-slate-500">
                Never depends on your demand guess
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 print:p-2">
                <div className="text-[11px] text-slate-500">Break-Even Volume</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {priceResult.break_even.break_even_volume_change_pct !== null
                    ? formatPercent(priceResult.break_even.break_even_volume_change_pct)
                    : "Impossible"}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {priceResult.break_even.break_even_units !== null
                    ? `${formatUnits(priceResult.break_even.break_even_units)} units/mo`
                    : "New price ≤ cost"}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 print:p-2">
                <div className="text-[11px] text-slate-500">Break-Even Elasticity</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {priceResult.break_even.break_even_elasticity !== null
                    ? priceResult.break_even.break_even_elasticity.toFixed(2)
                    : "N/A"}
                </div>
                <div className="text-[11px] text-slate-500">Margin hurdle</div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 print:p-2">
                <div className="text-[11px] text-slate-500">Unit Margin Shift</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {formatCurrency(priceResult.break_even.old_unit_margin, 2)} →{" "}
                  {formatCurrency(priceResult.break_even.new_unit_margin, 2)}
                </div>
                <div className="text-[11px] text-slate-500">Per unit sold</div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 print:p-2">
                <div className="text-[11px] text-slate-500">
                  Expected Contribution
                </div>
                <div
                  className={`mt-0.5 text-base font-bold tabular-nums ${
                    priceResult.scenarios.middle.contribution_change_abs >= 0
                      ? "text-emerald-700"
                      : "text-rose-700"
                  }`}
                >
                  {formatCurrency(priceResult.scenarios.middle.contribution)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {formatSignedCurrency(
                    priceResult.scenarios.middle.contribution_change_abs,
                  )}{" "}
                  vs. base
                </div>
              </div>
            </div>
          </section>

          {/* 3. Assumptions & Working */}
          <section className="mt-4 border-b border-slate-200 pb-4 print:mt-3 print:pb-3">
            <h3 className="text-xs font-bold tracking-wider text-slate-800 uppercase">
              2. Assumptions &amp; Transparent Working
            </h3>

            <div className="mt-2.5 grid grid-cols-1 gap-4 md:grid-cols-2">
              <table className="w-full border-collapse text-xs">
                <tbody>
                  <tr className="border-b border-slate-100">
                    <td className="py-1.5 text-slate-500">Current → Proposed Price</td>
                    <td className="py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(priceResult.old_price, 2)} →{" "}
                      {formatCurrency(priceResult.new_price, 2)}
                    </td>
                  </tr>
                  <tr className="border-b border-slate-100">
                    <td className="py-1.5 text-slate-500">Unit Cost / Campaign Cost</td>
                    <td className="py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(inputs.unitCost, 2)} /{" "}
                      {formatCurrency(inputs.campaignCost, 0)}
                    </td>
                  </tr>
                  <tr className="border-b border-slate-100">
                    <td className="py-1.5 text-slate-500">Baseline Monthly Volume</td>
                    <td className="py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatUnits(inputs.currentUnits)} units (
                      {formatCurrency(priceResult.baseline.contribution)} contrib.)
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 text-slate-500">Plain-Language Demand Guess</td>
                    <td className="py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                      {inputs.customersLeavingOutOf100.toFixed(1)}/100 leave @ +10% →{" "}
                      <span className="font-mono">
                        ε = {inputs.elasticity.toFixed(2)}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3 font-mono text-[11px] text-slate-700 print:p-2">
                <div className="font-sans text-[11px] font-semibold text-slate-700">
                  Core Formulas Applied:
                </div>
                {priceResult.break_even.steps.slice(0, 3).map((step, idx) => (
                  <div key={idx} className="truncate" title={`${step.substituted} = ${step.result}`}>
                    <span className="font-semibold text-slate-900">{step.name}:</span>{" "}
                    {step.substituted} = <span className="font-bold">{step.result}</span>
                  </div>
                ))}
                {priceResult.scenarios.middle.steps.slice(1, 4).map((step, idx) => (
                  <div key={`m-${idx}`} className="truncate" title={`${step.substituted} = ${step.result}`}>
                    <span className="font-semibold text-slate-900">
                      Mid {step.name}:
                    </span>{" "}
                    {step.substituted} = <span className="font-bold">{step.result}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 4. Crash Test Risk Ranking */}
          <section className="mt-4 border-b border-slate-200 pb-4 print:mt-3 print:pb-3">
            <h3 className="text-xs font-bold tracking-wider text-slate-800 uppercase">
              3. Crash Test Risk Ranking
            </h3>

            {crashResult ? (
              <div className="mt-2.5 space-y-2.5">
                <div
                  className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                    crashResult.decision_flips_on_top_shock
                      ? "border-rose-200 bg-rose-50/70 text-rose-900"
                      : crashResult.decision_flips_on_combined
                        ? "border-amber-200 bg-amber-50/70 text-amber-900"
                        : "border-slate-200 bg-slate-50/70 text-slate-800"
                  }`}
                >
                  <span className="font-bold">
                    #1 Flip Assumption ({crashResult.top_flip_assumption}):
                  </span>{" "}
                  {crashResult.verdict}
                </div>

                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500 uppercase">
                      <th className="py-1.5">Rank</th>
                      <th className="py-1.5">Stress Assumption</th>
                      <th className="py-1.5 text-right">Shock Impact</th>
                      <th className="py-1.5 text-right">Contribution</th>
                      <th className="py-1.5 text-right">vs. Baseline</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crashResult.shocks.map((shock) => (
                      <tr key={shock.key} className="border-b border-slate-100">
                        <td className="py-1.5 font-bold text-slate-800">
                          #{shock.rank}
                        </td>
                        <td className="py-1.5 text-slate-800">
                          <span className="font-semibold">{shock.name}</span>{" "}
                          <span className="text-slate-500">
                            ({shock.assumption_summary})
                          </span>
                        </td>
                        <td className="py-1.5 text-right font-semibold text-rose-600 tabular-nums">
                          {formatSignedCurrency(shock.impact_vs_expected)}
                        </td>
                        <td className="py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(shock.contribution)}
                        </td>
                        <td
                          className={`py-1.5 text-right font-semibold tabular-nums ${
                            shock.delta_vs_baseline >= 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {formatSignedCurrency(shock.delta_vs_baseline)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50/80 font-semibold">
                      <td className="py-1.5 text-slate-700">All</td>
                      <td className="py-1.5 text-slate-900">
                        Combined Shocks Simultaneous
                      </td>
                      <td className="py-1.5 text-right text-rose-700 tabular-nums">
                        {formatSignedCurrency(
                          crashResult.combined_shock.impact_vs_expected,
                        )}
                      </td>
                      <td className="py-1.5 text-right text-slate-900 tabular-nums">
                        {formatCurrency(crashResult.combined_shock.contribution)}
                      </td>
                      <td
                        className={`py-1.5 text-right tabular-nums ${
                          crashResult.combined_shock.delta_vs_baseline >= 0
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {formatSignedCurrency(
                          crashResult.combined_shock.delta_vs_baseline,
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">
                Crash test results are loading…
              </p>
            )}
          </section>

          {/* 5. "What to Test Live First" Checklist */}
          <section className="mt-4 border-b border-slate-200 pb-4 print:mt-3 print:pb-3">
            <h3 className="text-xs font-bold tracking-wider text-slate-800 uppercase">
              4. “What to Test Live First” Checklist (
              {inputs.mode === "discount" || priceResult.new_price < priceResult.old_price
                ? "Discount Rollout"
                : "Price Increase Rollout"}
              )
            </h3>
            <ul className="mt-2 space-y-1.5">
              {checklist.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                  <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-600" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* 6 & 7. Scope Note & Branding Footer */}
          <footer className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-slate-500 print:mt-3">
            <p className="max-w-2xl leading-relaxed">
              <strong className="font-semibold text-slate-700">Scope Note:</strong>{" "}
              PricingPulse v1 models variable costs (contribution margin) and excludes
              fixed costs, cross-product cannibalization, and long-term brand effects—always
              validate live before full rollout.
            </p>
            <div className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <Activity className="h-3.5 w-3.5 text-emerald-600" />
              Made with PricingPulse
            </div>
          </footer>
        </article>
      </div>
    </div>
  );
}
