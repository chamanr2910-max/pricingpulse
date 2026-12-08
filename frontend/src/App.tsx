import { useEffect, useState } from "react";
import {
  Activity,
  FileCheck2,
  Flame,
  Layers,
  SlidersHorizontal,
} from "lucide-react";
import { checkHealth, runCrashTestApi, runPriceTestApi } from "./api/client";
import {
  CrashTestTab,
  type CrashShockToggles,
} from "./components/CrashTestTab";
import { DecisionReceiptTab } from "./components/DecisionReceiptTab";
import { PriceTesterTab } from "./components/PriceTesterTab";
import { SaasPlanBuilderTab } from "./components/SaasPlanBuilderTab";
import type {
  ActiveScenarioInputs,
  CrashTestResponse,
  PriceTestResponse,
  ScenarioReceiptRecord,
  ShockConfig,
} from "./types/pricing";
import { elasticityToCustomersLeaving } from "./utils/format";

type TabId = "tester" | "crash" | "receipt" | "saas";

const INITIAL_INPUTS: ActiveScenarioInputs = {
  currentPrice: 100,
  unitCost: 60,
  currentUnits: 1000,
  campaignCost: 0,
  mode: "price_change",
  priceChangePercent: 5,
  discountPercent: 15,
  customersLeavingOutOf100: elasticityToCustomersLeaving(-1.5),
  elasticity: -1.5,
};

const INITIAL_SHOCKS: ShockConfig = {
  harsher_demand_pct: 0.35,
  cost_increase_pct: 0.15,
  competitor_cut_pct: 0.1,
  competitor_cross_elasticity: 1.0,
};

const INITIAL_TOGGLES: CrashShockToggles = {
  harsherDemandEnabled: true,
  costRiseEnabled: true,
  competitorCutEnabled: true,
};

const TABS: { id: TabId; label: string; icon: typeof SlidersHorizontal }[] = [
  { id: "tester", label: "Price & Discount Tester", icon: SlidersHorizontal },
  { id: "crash", label: "Price Crash Test", icon: Flame },
  { id: "receipt", label: "Decision Receipt", icon: FileCheck2 },
  { id: "saas", label: "SaaS Plan Builder", icon: Layers },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>("tester");
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  const [inputs, setInputs] = useState<ActiveScenarioInputs>(INITIAL_INPUTS);
  const [priceResult, setPriceResult] = useState<PriceTestResponse | null>(null);
  const [priceLoading, setPriceLoading] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);

  const [shockConfig, setShockConfig] = useState<ShockConfig>(INITIAL_SHOCKS);
  const [shockToggles, setShockToggles] =
    useState<CrashShockToggles>(INITIAL_TOGGLES);
  const [crashResult, setCrashResult] = useState<CrashTestResponse | null>(null);
  const [crashLoading, setCrashLoading] = useState(false);
  const [crashError, setCrashError] = useState<string | null>(null);

  const [receiptTitle, setReceiptTitle] = useState<string>(
    "Core Plan +5% Price Test",
  );
  const [receiptDate, setReceiptDate] = useState<string>(() =>
    new Date().toISOString(),
  );

  const handleLoadReceipt = (receipt: ScenarioReceiptRecord) => {
    setReceiptTitle(receipt.title);
    setReceiptDate(receipt.created_at);
    setInputs(receipt.inputs_json);
    setPriceResult(receipt.results_json);
    if (receipt.crash_test_json) {
      setCrashResult(receipt.crash_test_json);
      const cfg = receipt.crash_test_json.shock_config;
      setShockConfig(cfg);
      setShockToggles({
        harsherDemandEnabled: cfg.harsher_demand_pct > 0,
        costRiseEnabled: cfg.cost_increase_pct > 0,
        competitorCutEnabled: cfg.competitor_cut_pct > 0,
      });
    }
  };

  useEffect(() => {
    let active = true;
    checkHealth()
      .then(() => {
        if (active) setBackendOnline(true);
      })
      .catch(() => {
        if (active) setBackendOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Run Tab 1 Price & Discount simulation whenever inputs change
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPriceLoading(true);
      setPriceError(null);
      try {
        const res = await runPriceTestApi(inputs);
        if (!cancelled) {
          setPriceResult(res);
          setBackendOnline(true);
        }
      } catch (err) {
        if (!cancelled) {
          setPriceError(
            err instanceof Error ? err.message : "Failed to run price test.",
          );
        }
      } finally {
        if (!cancelled) setPriceLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inputs]);

  // Run Tab 2 Crash Test automatically whenever inputs or shock settings change
  useEffect(() => {
    let cancelled = false;
    const effectiveShocks: ShockConfig = {
      harsher_demand_pct: shockToggles.harsherDemandEnabled
        ? shockConfig.harsher_demand_pct
        : 0,
      cost_increase_pct: shockToggles.costRiseEnabled
        ? shockConfig.cost_increase_pct
        : 0,
      competitor_cut_pct: shockToggles.competitorCutEnabled
        ? shockConfig.competitor_cut_pct
        : 0,
      competitor_cross_elasticity: shockConfig.competitor_cross_elasticity,
    };

    const timer = window.setTimeout(async () => {
      setCrashLoading(true);
      setCrashError(null);
      try {
        const res = await runCrashTestApi(inputs, effectiveShocks);
        if (!cancelled) {
          setCrashResult(res);
          setBackendOnline(true);
        }
      } catch (err) {
        if (!cancelled) {
          setCrashError(
            err instanceof Error ? err.message : "Failed to run crash test.",
          );
        }
      } finally {
        if (!cancelled) setCrashLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inputs, shockConfig, shockToggles]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navigation Bar */}
      <header className="print:hidden sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
                <Activity className="h-5 w-5 text-emerald-400" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  PricingPulse{" "}
                  <span className="font-normal text-slate-400">—</span>{" "}
                  <span className="text-sm font-medium text-slate-600">
                    Before the price goes live, put it to the test.
                  </span>
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                  backendOnline === true
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : backendOnline === false
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    backendOnline === true
                      ? "bg-emerald-500"
                      : backendOnline === false
                        ? "bg-rose-500"
                        : "bg-slate-400"
                  }`}
                />
                {backendOnline === true
                  ? "API Connected (:8000)"
                  : backendOnline === false
                    ? "API Offline (:8000)"
                    : "Checking API…"}
              </span>
            </div>
          </div>

          {/* 4-Tab Navigation */}
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Tabs">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                    isActive
                      ? "border-slate-900 text-slate-900"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {activeTab === "tester" && (
          <PriceTesterTab
            inputs={inputs}
            onChangeInputs={setInputs}
            result={priceResult}
            loading={priceLoading}
            error={priceError}
            onGoToCrashTest={() => setActiveTab("crash")}
          />
        )}

        {activeTab === "crash" && (
          <CrashTestTab
            inputs={inputs}
            priceTestResult={priceResult}
            shockConfig={shockConfig}
            toggles={shockToggles}
            onChangeShockConfig={setShockConfig}
            onChangeToggles={setShockToggles}
            result={crashResult}
            loading={crashLoading}
            error={crashError}
            onBackToTester={() => setActiveTab("tester")}
          />
        )}

        {activeTab === "receipt" && (
          <DecisionReceiptTab
            title={receiptTitle}
            onChangeTitle={setReceiptTitle}
            receiptDate={receiptDate}
            inputs={inputs}
            priceResult={priceResult}
            crashResult={crashResult}
            onLoadReceipt={handleLoadReceipt}
          />
        )}

        {activeTab === "saas" && <SaasPlanBuilderTab />}
      </main>
    </div>
  );
}

export default App;
