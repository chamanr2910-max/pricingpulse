"""FastAPI REST API for PricingPulse."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any, Optional

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import AliasChoices, BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from backend.crash_test import CrashTestResult, run_crash_test
from backend.database import get_db, init_db
from backend.engine import (
    DemandConversionResult,
    FormulaStep,
    PriceTestResult,
    SaaSBreakEvenResult,
    demand_to_elasticity,
    run_price_test,
    run_saas_price_test,
)
from backend.models import DecisionReceipt


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Ensure SQLite tables exist on server startup."""
    init_db()
    yield


app = FastAPI(
    title="PricingPulse API",
    description="Before the price goes live, put it to the test.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _format_step_strings(steps: list[FormulaStep]) -> list[str]:
    """Render FormulaStep entries as exact human-readable calculation strings."""
    return [f"{s.name}: {s.formula} | {s.substituted} = {s.result}" for s in steps]


def _resolve_elasticity(
    elasticity: Optional[float],
    demand_price_hike_pct: Optional[float],
    customers_leaving: Optional[float],
    total_customers: float,
) -> tuple[float, Optional[DemandConversionResult]]:
    """Use explicit elasticity or derive it from plain-language demand inputs."""
    if elasticity is not None:
        return elasticity, None
    if demand_price_hike_pct is not None and customers_leaving is not None:
        conv = demand_to_elasticity(
            price_hike_pct=demand_price_hike_pct,
            customers_leaving=customers_leaving,
            total_customers=total_customers,
        )
        return conv.elasticity, conv
    raise ValueError(
        "Provide either 'elasticity' or both 'demand_price_hike_pct' and 'customers_leaving'."
    )


class PriceTestRequest(BaseModel):
    """Input payload for POST /api/price-test."""

    current_price: float
    unit_cost: float
    current_units: float
    elasticity: Optional[float] = None
    demand_price_hike_pct: Optional[float] = None
    customers_leaving: Optional[float] = None
    total_customers: float = 100.0
    new_price: Optional[float] = None
    discount_pct: Optional[float] = None
    price_change_pct: Optional[float] = None
    campaign_cost: float = 0.0


class PriceTestResponse(PriceTestResult):
    """Response payload for POST /api/price-test including formula breakdown strings."""

    below_cost: bool
    demand_conversion: Optional[DemandConversionResult] = None
    formula_breakdowns: list[str] = Field(default_factory=list)


class CrashTestRequest(BaseModel):
    """Input payload for POST /api/crash-test."""

    current_price: float
    unit_cost: float
    current_units: float
    elasticity: Optional[float] = None
    demand_price_hike_pct: Optional[float] = None
    customers_leaving: Optional[float] = None
    total_customers: float = 100.0
    new_price: Optional[float] = None
    discount_pct: Optional[float] = None
    price_change_pct: Optional[float] = None
    campaign_cost: float = 0.0
    harsher_demand_pct: float = 0.35
    cost_increase_pct: float = 0.15
    competitor_cut_pct: float = 0.10
    competitor_cross_elasticity: float = 1.0


class CrashTestResponse(CrashTestResult):
    """Response payload for POST /api/crash-test including formula breakdown strings."""

    formula_breakdowns: list[str] = Field(default_factory=list)


class SaaSChurnRequest(BaseModel):
    """Input payload for POST /api/saas-churn."""

    old_price: float
    old_monthly_churn: float
    new_price: Optional[float] = None
    price_change_pct: Optional[float] = None
    discount_pct: Optional[float] = None
    new_monthly_churn: Optional[float] = None
    new_monthly_churns: Optional[list[float]] = None
    gross_margin_pct: float = 1.0


class SaaSChurnResponse(SaaSBreakEvenResult):
    """Response payload for POST /api/saas-churn including formula breakdown strings."""

    formula_breakdowns: list[str] = Field(default_factory=list)


class ScenarioCreateRequest(BaseModel):
    """Input payload for saving a Decision Receipt to SQLite."""

    model_config = ConfigDict(populate_by_name=True)

    title: str = Field(min_length=1, max_length=255)
    inputs_json: dict[str, Any] = Field(
        validation_alias=AliasChoices("inputs_json", "inputs")
    )
    results_json: dict[str, Any] = Field(
        validation_alias=AliasChoices("results_json", "results")
    )
    crash_test_json: Optional[dict[str, Any]] = Field(
        default=None,
        validation_alias=AliasChoices("crash_test_json", "crash_test"),
    )


class ScenarioReceiptResponse(BaseModel):
    """Persisted Decision Receipt returned by GET/POST /api/scenarios."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    inputs_json: dict[str, Any]
    results_json: dict[str, Any]
    crash_test_json: Optional[dict[str, Any]] = None
    created_at: datetime


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Health check endpoint."""
    return {"status": "ok", "service": "PricingPulse"}


@app.post("/api/price-test", response_model=PriceTestResponse)
def price_test_endpoint(payload: PriceTestRequest) -> PriceTestResponse:
    """Run unit-economics price simulation with break-even and scenario working."""
    try:
        resolved_elasticity, conv = _resolve_elasticity(
            elasticity=payload.elasticity,
            demand_price_hike_pct=payload.demand_price_hike_pct,
            customers_leaving=payload.customers_leaving,
            total_customers=payload.total_customers,
        )
        result = run_price_test(
            current_price=payload.current_price,
            unit_cost=payload.unit_cost,
            current_units=payload.current_units,
            elasticity=resolved_elasticity,
            new_price=payload.new_price,
            discount_pct=payload.discount_pct,
            price_change_pct=payload.price_change_pct,
            campaign_cost=payload.campaign_cost,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    all_steps: list[FormulaStep] = []
    if conv is not None:
        all_steps.extend(conv.steps)
    all_steps.extend(result.steps)
    for scenario in result.scenarios.values():
        all_steps.extend(scenario.steps)

    return PriceTestResponse(
        **result.model_dump(),
        below_cost=result.break_even.below_cost,
        demand_conversion=conv,
        formula_breakdowns=_format_step_strings(all_steps),
    )


@app.post("/api/crash-test", response_model=CrashTestResponse)
def crash_test_endpoint(payload: CrashTestRequest) -> CrashTestResponse:
    """Run the 3-shock Price Crash Test and return ranked assumptions + verdict."""
    try:
        resolved_elasticity, conv = _resolve_elasticity(
            elasticity=payload.elasticity,
            demand_price_hike_pct=payload.demand_price_hike_pct,
            customers_leaving=payload.customers_leaving,
            total_customers=payload.total_customers,
        )
        result = run_crash_test(
            current_price=payload.current_price,
            unit_cost=payload.unit_cost,
            current_units=payload.current_units,
            elasticity=resolved_elasticity,
            new_price=payload.new_price,
            discount_pct=payload.discount_pct,
            price_change_pct=payload.price_change_pct,
            campaign_cost=payload.campaign_cost,
            harsher_demand_pct=payload.harsher_demand_pct,
            cost_increase_pct=payload.cost_increase_pct,
            competitor_cut_pct=payload.competitor_cut_pct,
            competitor_cross_elasticity=payload.competitor_cross_elasticity,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    all_steps: list[FormulaStep] = []
    if conv is not None:
        all_steps.extend(conv.steps)
    all_steps.extend(result.steps)
    for shock in result.shocks:
        all_steps.extend(shock.steps)

    return CrashTestResponse(
        **result.model_dump(),
        formula_breakdowns=_format_step_strings(all_steps),
    )


@app.post("/api/saas-churn", response_model=SaaSChurnResponse)
def saas_churn_endpoint(payload: SaaSChurnRequest) -> SaaSChurnResponse:
    """Compute SaaS break-even churn and LTV comparison across churn scenarios."""
    churn_list = payload.new_monthly_churns
    if churn_list is None and payload.new_monthly_churn is not None:
        churn_list = [payload.new_monthly_churn]

    try:
        result = run_saas_price_test(
            old_price=payload.old_price,
            old_monthly_churn=payload.old_monthly_churn,
            new_price=payload.new_price,
            price_change_pct=payload.price_change_pct,
            discount_pct=payload.discount_pct,
            new_monthly_churns=churn_list,
            gross_margin_pct=payload.gross_margin_pct,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    return SaaSChurnResponse(
        **result.model_dump(),
        formula_breakdowns=_format_step_strings(result.steps),
    )


@app.post(
    "/api/scenarios",
    response_model=ScenarioReceiptResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_scenario_receipt(
    payload: ScenarioCreateRequest,
    db: Session = Depends(get_db),
) -> DecisionReceipt:
    """Save a pricing scenario and Decision Receipt in SQLite."""
    record = DecisionReceipt(
        title=payload.title.strip(),
        inputs_json=payload.inputs_json,
        results_json=payload.results_json,
        crash_test_json=payload.crash_test_json,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@app.get("/api/scenarios", response_model=list[ScenarioReceiptResponse])
def list_scenario_receipts(
    db: Session = Depends(get_db),
) -> list[DecisionReceipt]:
    """List saved Decision Receipts ordered newest first."""
    return (
        db.query(DecisionReceipt)
        .order_by(DecisionReceipt.created_at.desc(), DecisionReceipt.id.desc())
        .all()
    )
