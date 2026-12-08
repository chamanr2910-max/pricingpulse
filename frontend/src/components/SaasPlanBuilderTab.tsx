import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  GripVertical,
  Layers,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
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
import { runSaasChurnApi } from "../api/client";
import type { SaaSChurnResponse } from "../types/pricing";
import { formatCurrency, formatPercent } from "../utils/format";
import { ShowTheMath } from "./ShowTheMath";

type TierId = "free" | "pro" | "enterprise";

interface PlanFeature {
  id: string;
  name: string;
  isCore: boolean;
  tiers: Record<TierId, boolean>;
}

interface TierPrices {
  free: number;
  pro: number;
  enterprise: number;
}

interface TierWarning {
  id: string;
  severity: "rose" | "amber";
  title: string;
  detail: string;
}

const STARTER_PRICES: TierPrices = {
  free: 0,
  pro: 49,
  enterprise: 199,
};

const STARTER_FEATURES: PlanFeature[] = [
  {
    id: "f-workspace",
    name: "Core Workspace & Dashboards",
    isCore: true,
    tiers: { free: true, pro: true, enterprise: true },
  },
  {
    id: "f-csv",
    name: "CSV Exports",
    isCore: true,
    tiers: { free: true, pro: true, enterprise: true },
  },
  {
    id: "f-collab",
    name: "Team Collaboration & Shared Views",
    isCore: true,
    tiers: { free: false, pro: true, enterprise: true },
  },
  {
    id: "f-alerts",
    name: "Automated Anomaly Alerts",
    isCore: true,
    tiers: { free: false, pro: true, enterprise: true },
  },
  {
    id: "f-api",
    name: "REST API & Webhooks",
    isCore: false,
    tiers: { free: false, pro: true, enterprise: true },
  },
  {
    id: "f-sso",
    name: "SAML SSO & Audit Logs",
    isCore: false,
    tiers: { free: false, pro: false, enterprise: true },
  },
  {
    id: "f-rbac",
    name: "Role-Based Access Controls",
    isCore: false,
    tiers: { free: false, pro: false, enterprise: true },
  },
  {
    id: "f-sla",
    name: "Dedicated SLA & Custom Limits",
    isCore: false,
    tiers: { free: false, pro: false, enterprise: true },
  },
];

const TIER_META: { id: TierId; label: string; subtitle: string }[] = [
  { id: "free", label: "Free", subtitle: "Acquisition & trial tier" },
  { id: "pro", label: "Pro", subtitle: "Self-serve revenue engine" },
  { id: "enterprise", label: "Enterprise", subtitle: "High-ACV expansion tier" },
];

function computeTierDiagnostics(features: PlanFeature[]) {
  const freeSet = new Set(features.filter((f) => f.tiers.free).map((f) => f.id));
  const proSet = new Set(features.filter((f) => f.tiers.pro).map((f) => f.id));
  const entSet = new Set(
    features.filter((f) => f.tiers.enterprise).map((f) => f.id),
  );

  const jaccard = (a: Set<string>, b: Set<string>) => {
    const union = new Set([...a, ...b]);
    if (union.size === 0) return 0;
    let shared = 0;
    for (const id of a) {
      if (b.has(id)) shared += 1;
    }
    return shared / union.size;
  };

  const freeProOverlap = jaccard(freeSet, proSet);
  const proEntOverlap = jaccard(proSet, entSet);

  const proExclusive = [...proSet].filter((id) => !freeSet.has(id));
  const entExclusive = [...entSet].filter((id) => !proSet.has(id) && !freeSet.has(id));

  const coreFeatures = features.filter((f) => f.isCore);
  const coreInFree = coreFeatures.filter((f) => f.tiers.free);
  const coreFreeRatio =
    coreFeatures.length > 0 ? coreInFree.length / coreFeatures.length : 0;

  const warnings: TierWarning[] = [];

  if (freeSet.size > 0 && proSet.size > 0 && freeProOverlap >= 0.75) {
    warnings.push({
      id: "overlap-free-pro",
      severity: "amber",
      title: `Near-identical Free & Pro tiers (${(freeProOverlap * 100).toFixed(
        0,
      )}% overlap)`,
      detail:
        "Free and Pro share too many features—users have little incentive to upgrade from Free to Pro.",
    });
  }

  if (proSet.size > 0 && entSet.size > 0 && proEntOverlap >= 0.75) {
    warnings.push({
      id: "overlap-pro-ent",
      severity: "amber",
      title: `Near-identical Pro & Enterprise tiers (${(proEntOverlap * 100).toFixed(
        0,
      )}% overlap)`,
      detail:
        "Pro and Enterprise have very high feature overlap—add distinct security, governance, or scale gates to Enterprise.",
    });
  }

  if (proExclusive.length === 0) {
    warnings.push({
      id: "pro-no-exclusive",
      severity: "rose",
      title: "Pro tier has zero exclusive features",
      detail:
        "Every feature currently in Pro is already available in Free. Gate at least 2 high-value capabilities in Pro.",
    });
  }

  if (entExclusive.length === 0) {
    warnings.push({
      id: "ent-no-exclusive",
      severity: "rose",
      title: "Enterprise tier has zero exclusive features",
      detail:
        "Enterprise adds no unique capabilities over Pro/Free. Move or add Enterprise-only features (e.g., SSO, SLA, RBAC).",
    });
  }

  if (coreFeatures.length > 0 && coreFreeRatio >= 0.7) {
    warnings.push({
      id: "free-too-generous",
      severity: "amber",
      title: `Free tier offers too much of the core feature set (${coreInFree.length} of ${
        coreFeatures.length
      } core features, ${(coreFreeRatio * 100).toFixed(0)}%)`,
      detail:
        "Giving away ≥70% of core features for free cannibalizes paid conversions. Move core collaboration or automation gates up to Pro.",
    });
  }

  return {
    freeCount: freeSet.size,
    proCount: proSet.size,
    entCount: entSet.size,
    proExclusiveCount: proExclusive.length,
    entExclusiveCount: entExclusive.length,
    freeProOverlap,
    proEntOverlap,
    coreInFreeCount: coreInFree.length,
    coreTotalCount: coreFeatures.length,
    coreFreeRatio,
    warnings,
  };
}

export function SaasPlanBuilderTab() {
  const [tierPrices, setTierPrices] = useState<TierPrices>(STARTER_PRICES);
  const [features, setFeatures] = useState<PlanFeature[]>(STARTER_FEATURES);
  const [newFeatureName, setNewFeatureName] = useState("");
  const [newFeatureTier, setNewFeatureTier] = useState<TierId>("pro");
  const [newFeatureIsCore, setNewFeatureIsCore] = useState(true);
  const [dragPayload, setDragPayload] = useState<{
    featureId: string;
    fromTier: TierId;
  } | null>(null);
  const [dragOverTier, setDragOverTier] = useState<TierId | null>(null);

  // Embedded SaaS Break-Even Churn Calculator state
  const [oldPrice, setOldPrice] = useState(100);
  const [priceHikePct, setPriceHikePct] = useState(10);
  const [oldChurnPct, setOldChurnPct] = useState(3.0);
  const [expectedChurnPct, setExpectedChurnPct] = useState(3.2);
  const [stressChurnPct, setStressChurnPct] = useState(3.6);
  const [grossMarginPct, setGrossMarginPct] = useState(100);
  const [saasResult, setSaasResult] = useState<SaaSChurnResponse | null>(null);
  const [saasLoading, setSaasLoading] = useState(false);
  const [saasError, setSaasError] = useState<string | null>(null);

  const diagnostics = useMemo(() => computeTierDiagnostics(features), [features]);

  // Call POST /api/saas-churn automatically when calculator inputs change
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSaasLoading(true);
      setSaasError(null);
      try {
        const res = await runSaasChurnApi({
          old_price: oldPrice,
          old_monthly_churn: oldChurnPct / 100,
          price_change_pct: priceHikePct / 100,
          new_monthly_churns: [expectedChurnPct / 100, stressChurnPct / 100],
          gross_margin_pct: grossMarginPct / 100,
        });
        if (!cancelled) {
          setSaasResult(res);
        }
      } catch (err) {
        if (!cancelled) {
          setSaasError(
            err instanceof Error
              ? err.message
              : "Failed to calculate SaaS break-even churn.",
          );
        }
      } finally {
        if (!cancelled) setSaasLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [oldPrice, priceHikePct, oldChurnPct, expectedChurnPct, stressChurnPct, grossMarginPct]);

  const handleAddFeature = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFeatureName.trim();
    if (!trimmed) return;
    const next: PlanFeature = {
      id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      isCore: newFeatureIsCore,
      tiers: {
        free: newFeatureTier === "free",
        pro: newFeatureTier === "pro",
        enterprise: newFeatureTier === "enterprise",
      },
    };
    setFeatures((prev) => [...prev, next]);
    setNewFeatureName("");
  };

  const toggleFeatureInTier = (featureId: string, tier: TierId) => {
    setFeatures((prev) =>
      prev.map((f) =>
        f.id === featureId
          ? { ...f, tiers: { ...f.tiers, [tier]: !f.tiers[tier] } }
          : f,
      ),
    );
  };

  const toggleFeatureCore = (featureId: string) => {
    setFeatures((prev) =>
      prev.map((f) => (f.id === featureId ? { ...f, isCore: !f.isCore } : f)),
    );
  };

  const moveFeatureAcrossTiers = (
    featureId: string,
    fromTier: TierId,
    toTier: TierId,
  ) => {
    if (fromTier === toTier) return;
    setFeatures((prev) =>
      prev.map((f) =>
        f.id === featureId
          ? {
              ...f,
              tiers: {
                ...f.tiers,
                [fromTier]: false,
                [toTier]: true,
              },
            }
          : f,
      ),
    );
  };

  const deleteFeature = (featureId: string) => {
    setFeatures((prev) => prev.filter((f) => f.id !== featureId));
  };

  const applySaasPreset = () => {
    setOldPrice(100);
    setPriceHikePct(10);
    setOldChurnPct(3.0);
    setExpectedChurnPct(3.2);
    setStressChurnPct(3.6);
    setGrossMarginPct(100);
  };

  const ltvChartData = saasResult
    ? [
        {
          name: `Base (${(saasResult.old_monthly_churn * 100).toFixed(1)}%)`,
          ltv: Math.round(saasResult.old_ltv),
          fill: "#334155",
        },
        ...saasResult.scenarios.map((s, idx) => ({
          name: `${idx === 0 ? "Expected" : "Stress"} (${(
            s.new_monthly_churn * 100
          ).toFixed(1)}%)`,
          ltv: Math.round(s.new_ltv),
          fill: s.beats_break_even ? "#059669" : "#e11d48",
        })),
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Section 1: Interactive Tier Designer & Health Warnings */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Layers className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                SaaS Tier Designer (Free · Pro · Enterprise)
              </h2>
              <p className="text-xs text-slate-500">
                Drag features between tiers or use quick-move arrows and the matrix
                below to test tier differentiation.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setTierPrices(STARTER_PRICES);
              setFeatures(STARTER_FEATURES);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Starter Tiers
          </button>
        </div>

        {/* Add Feature Bar */}
        <form
          onSubmit={handleAddFeature}
          className="mt-4 flex flex-wrap items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
        >
          <input
            type="text"
            value={newFeatureName}
            onChange={(e) => setNewFeatureName(e.target.value)}
            placeholder="Add a feature (e.g., Custom Domain, Scheduled Reports)..."
            className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none"
          />

          <select
            value={newFeatureTier}
            onChange={(e) => setNewFeatureTier(e.target.value as TierId)}
            aria-label="Assign initial tier"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
          >
            <option value="free">Assign to Free</option>
            <option value="pro">Assign to Pro</option>
            <option value="enterprise">Assign to Enterprise</option>
          </select>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={newFeatureIsCore}
              onChange={(e) => setNewFeatureIsCore(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-slate-900"
            />
            Core Feature
          </label>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Feature
          </button>
        </form>

        {/* Automatic Tier-Health Warnings */}
        <div className="mt-4 space-y-2">
          {diagnostics.warnings.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="font-semibold">
                  Tier Packaging Healthy — Clear upgrade incentives across Free, Pro,
                  and Enterprise.
                </span>
              </div>
              <span className="font-mono text-[11px] text-emerald-800">
                Free/Pro overlap: {(diagnostics.freeProOverlap * 100).toFixed(0)}% ·
                Core in Free: {diagnostics.coreInFreeCount}/
                {diagnostics.coreTotalCount} · Pro-only:{" "}
                {diagnostics.proExclusiveCount} · Ent-only:{" "}
                {diagnostics.entExclusiveCount}
              </span>
            </div>
          ) : (
            diagnostics.warnings.map((w) => (
              <div
                key={w.id}
                className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
                  w.severity === "rose"
                    ? "border-rose-200 bg-rose-50 text-rose-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}
              >
                <AlertTriangle
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    w.severity === "rose" ? "text-rose-600" : "text-amber-600"
                  }`}
                />
                <div>
                  <div className="font-bold">{w.title}</div>
                  <div className="mt-0.5 opacity-90">{w.detail}</div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* 3 Tier Columns with Drag-and-Drop & Click-to-Move */}
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {TIER_META.map((tier, tierIdx) => {
            const tierFeatures = features.filter((f) => f.tiers[tier.id]);
            const prevTier = tierIdx > 0 ? TIER_META[tierIdx - 1].id : null;
            const nextTier =
              tierIdx < TIER_META.length - 1 ? TIER_META[tierIdx + 1].id : null;

            return (
              <div
                key={tier.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverTier(tier.id);
                }}
                onDragLeave={() => {
                  if (dragOverTier === tier.id) setDragOverTier(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverTier(null);
                  if (dragPayload) {
                    moveFeatureAcrossTiers(
                      dragPayload.featureId,
                      dragPayload.fromTier,
                      tier.id,
                    );
                    setDragPayload(null);
                  }
                }}
                className={`flex flex-col rounded-xl border p-4 transition ${
                  dragOverTier === tier.id
                    ? "border-slate-900 bg-slate-100/80 ring-2 ring-slate-900/15"
                    : tier.id === "pro"
                      ? "border-slate-300 bg-slate-50/70"
                      : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {tier.label}
                      </h3>
                      <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {tierFeatures.length} features
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{tier.subtitle}</p>
                  </div>

                  <label className="flex items-center gap-1 text-xs font-semibold text-slate-700">
                    <span>$</span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={tierPrices[tier.id]}
                      onChange={(e) =>
                        setTierPrices((prev) => ({
                          ...prev,
                          [tier.id]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      aria-label={`${tier.label} monthly price`}
                      className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                    />
                    <span className="text-[11px] font-normal text-slate-400">
                      /mo
                    </span>
                  </label>
                </div>

                <div className="mt-3 flex-1 space-y-2">
                  {tierFeatures.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 py-6 text-center text-xs text-slate-400">
                      Drag a feature here or check it in the matrix below
                    </div>
                  ) : (
                    tierFeatures.map((feat) => (
                      <div
                        key={`${tier.id}-${feat.id}`}
                        draggable
                        onDragStart={() =>
                          setDragPayload({ featureId: feat.id, fromTier: tier.id })
                        }
                        onDragEnd={() => {
                          setDragPayload(null);
                          setDragOverTier(null);
                        }}
                        className="group flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 shadow-2xs transition hover:border-slate-300"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-400" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-slate-800">
                              {feat.name}
                            </div>
                            {feat.isCore && (
                              <span className="inline-block rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600">
                                Core
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {prevTier && (
                            <button
                              type="button"
                              onClick={() =>
                                moveFeatureAcrossTiers(feat.id, tier.id, prevTier)
                              }
                              title={`Move to ${TIER_META[tierIdx - 1].label}`}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                            >
                              <ArrowLeft className="h-3 w-3" />
                            </button>
                          )}
                          {nextTier && (
                            <button
                              type="button"
                              onClick={() =>
                                moveFeatureAcrossTiers(feat.id, tier.id, nextTier)
                              }
                              title={`Move to ${TIER_META[tierIdx + 1].label}`}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleFeatureInTier(feat.id, tier.id)}
                            title={`Remove from ${tier.label}`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Compact Feature Matrix for multi-tier inclusion toggles */}
        <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700 hover:text-slate-900">
            Feature Inclusion Matrix ({features.length} features — click to check/uncheck
            tiers or toggle Core status)
          </summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500 uppercase">
                  <th className="py-1.5">Feature</th>
                  <th className="py-1.5 text-center">Core</th>
                  <th className="py-1.5 text-center">Free</th>
                  <th className="py-1.5 text-center">Pro</th>
                  <th className="py-1.5 text-center">Enterprise</th>
                  <th className="py-1.5 text-right">Delete</th>
                </tr>
              </thead>
              <tbody>
                {features.map((feat) => (
                  <tr key={feat.id} className="border-b border-slate-100">
                    <td className="py-1.5 font-medium text-slate-800">{feat.name}</td>
                    <td className="py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={feat.isCore}
                        onChange={() => toggleFeatureCore(feat.id)}
                        className="h-3.5 w-3.5 accent-slate-900"
                      />
                    </td>
                    {(["free", "pro", "enterprise"] as TierId[]).map((tid) => (
                      <td key={tid} className="py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={feat.tiers[tid]}
                          onChange={() => toggleFeatureInTier(feat.id, tid)}
                          className="h-3.5 w-3.5 accent-slate-900"
                        />
                      </td>
                    ))}
                    <td className="py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => deleteFeature(feat.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Delete ${feat.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      {/* Section 2: Embedded SaaS Break-Even Churn Calculator */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  SaaS Break-Even Churn Calculator
                </h2>
                <p className="text-xs text-slate-500">
                  Test how much extra monthly churn a subscription price hike can
                  absorb before LTV drops.
                </p>
              </div>
            </div>

            {/* Preset & Tier Sync Buttons */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={applySaasPreset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                +10% Price at 3.0% Churn
              </button>
              {tierPrices.pro > 0 && (
                <button
                  type="button"
                  onClick={() => setOldPrice(tierPrices.pro)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Use Pro (${tierPrices.pro})
                </button>
              )}
              {tierPrices.enterprise > 0 && (
                <button
                  type="button"
                  onClick={() => setOldPrice(tierPrices.enterprise)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Use Ent (${tierPrices.enterprise})
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  Current Plan Price ($/mo)
                </span>
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={oldPrice}
                  onChange={(e) => setOldPrice(Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  Proposed Price Hike (%)
                </span>
                <input
                  type="number"
                  min={-90}
                  max={300}
                  step="1"
                  value={priceHikePct}
                  onChange={(e) => setPriceHikePct(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  Current Monthly Churn (%)
                </span>
                <input
                  type="number"
                  min={0.1}
                  max={50}
                  step="0.1"
                  value={oldChurnPct}
                  onChange={(e) =>
                    setOldChurnPct(Math.min(50, Math.max(0.1, Number(e.target.value) || 0.1)))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  Gross Margin (%)
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step="1"
                  value={grossMarginPct}
                  onChange={(e) =>
                    setGrossMarginPct(
                      Math.min(100, Math.max(1, Number(e.target.value) || 100)),
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  Expected New Churn (%)
                </span>
                <input
                  type="number"
                  min={0.1}
                  max={50}
                  step="0.1"
                  value={expectedChurnPct}
                  onChange={(e) =>
                    setExpectedChurnPct(
                      Math.min(50, Math.max(0.1, Number(e.target.value) || 0.1)),
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  High-Churn Stress Test (%)
                </span>
                <input
                  type="number"
                  min={0.1}
                  max={50}
                  step="0.1"
                  value={stressChurnPct}
                  onChange={(e) =>
                    setStressChurnPct(
                      Math.min(50, Math.max(0.1, Number(e.target.value) || 0.1)),
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Right Panel: Break-Even Churn Ceiling, LTV Cards, Chart, Show the Math */}
        <div className="space-y-4 lg:col-span-7">
          {saasError && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{saasError}</span>
            </div>
          )}

          {saasResult && (
            <>
              {/* Hero SaaS Break-Even Churn Ceiling */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
                      <ShieldCheck className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        SaaS Break-Even Churn Ceiling
                      </h3>
                      <p className="text-xs text-slate-500">
                        Formula: Old churn × (New price / Old price)
                      </p>
                    </div>
                  </div>
                  {saasLoading && (
                    <span className="text-xs text-slate-400">Updating…</span>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                    <div className="text-xs text-slate-500">Break-Even Churn</div>
                    <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                      {(saasResult.break_even_churn * 100).toFixed(2)}%
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      Max monthly churn before LTV drops
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                    <div className="text-xs text-slate-500">New Plan Price</div>
                    <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                      {formatCurrency(saasResult.old_price, 0)}{" "}
                      <span className="text-slate-400">→</span>{" "}
                      {formatCurrency(saasResult.new_price, 0)}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {formatPercent(saasResult.price_change_pct)} change
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                    <div className="text-xs text-slate-500">Baseline LTV</div>
                    <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                      {formatCurrency(saasResult.old_ltv, 0)}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      At {(saasResult.old_monthly_churn * 100).toFixed(1)}% monthly churn
                    </div>
                  </div>
                </div>
              </div>

              {/* LTV Scenario Comparison Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {saasResult.scenarios.map((scen, idx) => (
                  <div
                    key={scen.label}
                    className={`rounded-xl border p-4 shadow-xs ${
                      scen.beats_break_even
                        ? "border-emerald-200 bg-emerald-50/40"
                        : "border-rose-200 bg-rose-50/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 uppercase">
                        {idx === 0 ? "Expected Churn" : "High-Churn Stress"} (
                        {(scen.new_monthly_churn * 100).toFixed(1)}%)
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          scen.beats_break_even
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {scen.beats_break_even
                          ? "Below Break-Even"
                          : "Exceeds Ceiling"}
                      </span>
                    </div>

                    <div className="mt-2 flex items-baseline justify-between">
                      <span className="text-xl font-bold text-slate-900 tabular-nums">
                        {formatCurrency(scen.new_ltv, 0)} LTV
                      </span>
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          scen.ltv_change_pct >= 0
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {formatPercent(scen.ltv_change_pct)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* LTV Bar Chart */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-semibold text-slate-900">
                  Customer Lifetime Value (LTV) Comparison
                </h3>
                <div className="mt-3 h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={ltvChartData}
                      margin={{ top: 10, right: 16, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#e2e8f0"
                        vertical={false}
                      />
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
                        tickFormatter={(v: number) => `$${v.toLocaleString()}`}
                      />
                      <Tooltip
                        formatter={(value: number) => [formatCurrency(value, 0), "LTV"]}
                        contentStyle={{
                          borderRadius: "8px",
                          borderColor: "#cbd5e1",
                          fontSize: "12px",
                        }}
                      />
                      <ReferenceLine
                        y={saasResult.old_ltv}
                        stroke="#64748b"
                        strokeDasharray="4 4"
                      />
                      <Bar dataKey="ltv" radius={[6, 6, 0, 0]} maxBarSize={64}>
                        {ltvChartData.map((entry) => (
                          <Cell key={entry.name} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <ShowTheMath
                title="Show the Math — SaaS Break-Even Churn & LTV"
                steps={saasResult.steps}
                breakdowns={saasResult.formula_breakdowns}
              />
            </>
          )}
        </div>
      </section>
    </div>
  );
}
