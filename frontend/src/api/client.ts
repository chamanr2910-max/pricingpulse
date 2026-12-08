import type {
  ActiveScenarioInputs,
  CrashTestResponse,
  PriceTestResponse,
  SaaSChurnRequestPayload,
  SaaSChurnResponse,
  SaveScenarioReceiptPayload,
  ScenarioReceiptRecord,
  ShockConfig,
} from "../types/pricing";

const API_BASE = "http://localhost:8000";

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const err = (await response.json()) as { detail?: string };
      if (err.detail) detail = err.detail;
    } catch {
      // Ignore JSON parse errors on non-JSON error responses.
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export async function checkHealth(): Promise<{ status: string; service: string }> {
  const response = await fetch(`${API_BASE}/api/health`);
  if (!response.ok) {
    throw new Error("Backend health check failed");
  }
  return (await response.json()) as { status: string; service: string };
}

function buildScenarioPayload(inputs: ActiveScenarioInputs) {
  return {
    current_price: inputs.currentPrice,
    unit_cost: inputs.unitCost,
    current_units: inputs.currentUnits,
    campaign_cost: inputs.campaignCost,
    elasticity: inputs.elasticity,
    ...(inputs.mode === "discount"
      ? { discount_pct: inputs.discountPercent / 100 }
      : { price_change_pct: inputs.priceChangePercent / 100 }),
  };
}

export async function runPriceTestApi(
  inputs: ActiveScenarioInputs,
): Promise<PriceTestResponse> {
  return postJson<PriceTestResponse>("/api/price-test", buildScenarioPayload(inputs));
}

export async function runCrashTestApi(
  inputs: ActiveScenarioInputs,
  shocks: ShockConfig,
): Promise<CrashTestResponse> {
  return postJson<CrashTestResponse>("/api/crash-test", {
    ...buildScenarioPayload(inputs),
    ...shocks,
  });
}

export async function saveScenarioReceipt(
  payload: SaveScenarioReceiptPayload,
): Promise<ScenarioReceiptRecord> {
  return postJson<ScenarioReceiptRecord>("/api/scenarios", payload);
}

export async function listScenarioReceipts(): Promise<ScenarioReceiptRecord[]> {
  const response = await fetch(`${API_BASE}/api/scenarios`);
  if (!response.ok) {
    throw new Error(`Failed to load saved receipts (${response.status})`);
  }
  return (await response.json()) as ScenarioReceiptRecord[];
}

export async function runSaasChurnApi(
  payload: SaaSChurnRequestPayload,
): Promise<SaaSChurnResponse> {
  return postJson<SaaSChurnResponse>("/api/saas-churn", payload);
}
