"""Tests for Price Crash Test module, SQLite persistence, and FastAPI REST API."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.crash_test import run_crash_test
from backend.database import Base, get_db
from backend.main import app


@pytest.fixture()
def client(tmp_path):
    """Provide a FastAPI TestClient backed by an isolated temporary SQLite database."""
    db_file = tmp_path / "test_pricingpulse.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_crash_test_shocks_ranking_and_flip_verdict():
    """Verify individual + combined shocks, ranking, and #1 flip assumption."""
    res = run_crash_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        new_price=105.0,
        elasticity=-1.5,
        harsher_demand_pct=0.35,
        cost_increase_pct=0.15,
        competitor_cut_pct=0.10,
    )

    assert res.baseline_contribution == pytest.approx(40000.0, abs=1e-6)
    assert round(res.expected_contribution) == 41824
    assert res.expected_is_profitable_vs_baseline is True
    assert len(res.shocks) == 3

    # Verify descending contribution drop ranking.
    drops = [s.contribution_drop for s in res.shocks]
    assert drops == sorted(drops, reverse=True)
    assert [s.rank for s in res.shocks] == [1, 2, 3]

    # With +15% unit cost (60 -> 69), contribution drops to (105-69)*929.43 = 33,459 (< 40,000).
    top = res.shocks[0]
    assert top.key == "unit_cost_rise"
    assert top.flips_to_loss is True
    assert res.decision_flips_on_top_shock is True
    assert res.decision_flips_on_combined is True
    assert res.top_flip_assumption == "Unit cost rise"
    assert "Unit cost rise" in res.verdict
    assert "flip" in res.verdict.lower()

    # Combined shock must be worse than or equal to each individual shock.
    assert res.combined_shock.contribution <= min(s.contribution for s in res.shocks)


def test_crash_test_harsher_demand_can_rank_first():
    """When cost rise is small and competitor cut is zero, harsher demand ranks #1."""
    res = run_crash_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        new_price=105.0,
        elasticity=-2.0,
        harsher_demand_pct=0.35,
        cost_increase_pct=0.02,
        competitor_cut_pct=0.0,
    )
    assert res.shocks[0].key == "harsher_demand"
    assert res.top_flip_assumption == "Harsher demand drop"


def test_crash_test_discount_downside_and_below_cost_shock():
    """Ensure discount crash test stresses downside and flags cost-driven below_cost."""
    res = run_crash_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        discount_pct=0.30,  # new price = 70
        elasticity=-2.0,
        harsher_demand_pct=0.35,
        cost_increase_pct=0.20,  # 60 -> 72 > 70 (below cost!)
        competitor_cut_pct=0.10,
    )
    cost_shock = next(s for s in res.shocks if s.key == "unit_cost_rise")
    assert cost_shock.below_cost is True
    assert cost_shock.contribution < 0
    assert res.combined_shock.below_cost is True

    demand_shock = next(s for s in res.shocks if s.key == "harsher_demand")
    assert demand_shock.contribution < res.expected_contribution


def test_api_health_and_cors(client):
    """Health endpoint returns 200 and allows CORS from http://localhost:5173."""
    resp = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "service": "PricingPulse"}
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_api_price_test_endpoint_and_below_cost(client):
    """POST /api/price-test returns break-even, scenarios, below_cost, and formula strings."""
    resp = client.post(
        "/api/price-test",
        json={
            "current_price": 100.0,
            "unit_cost": 60.0,
            "current_units": 1000.0,
            "new_price": 105.0,
            "elasticity": -1.5,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["below_cost"] is False
    assert data["break_even"]["below_cost"] is False
    assert round(data["break_even"]["break_even_volume_change_pct"] * 100, 1) == -11.1
    assert round(data["break_even"]["break_even_elasticity"], 2) == -2.41
    assert set(data["scenarios"].keys()) == {"low", "middle", "high"}
    assert len(data["formula_breakdowns"]) >= 5
    assert any("Break-even volume change" in line for line in data["formula_breakdowns"])

    # Plain-language demand input + below-cost price test
    below_resp = client.post(
        "/api/price-test",
        json={
            "current_price": 100.0,
            "unit_cost": 60.0,
            "current_units": 1000.0,
            "discount_pct": 0.45,  # price = 55 <= 60
            "demand_price_hike_pct": 0.10,
            "customers_leaving": 15.0,
        },
    )
    assert below_resp.status_code == 200
    below_data = below_resp.json()
    assert below_data["below_cost"] is True
    assert below_data["break_even"]["break_even_volume_change_pct"] is None
    assert below_data["demand_conversion"] is not None


def test_api_crash_test_and_saas_churn_endpoints(client):
    """POST /api/crash-test and POST /api/saas-churn return complete transparent results."""
    crash_resp = client.post(
        "/api/crash-test",
        json={
            "current_price": 100.0,
            "unit_cost": 60.0,
            "current_units": 1000.0,
            "price_change_pct": 0.05,
            "elasticity": -1.5,
            "harsher_demand_pct": 0.35,
            "cost_increase_pct": 0.15,
            "competitor_cut_pct": 0.10,
        },
    )
    assert crash_resp.status_code == 200
    crash_data = crash_resp.json()
    assert len(crash_data["shocks"]) == 3
    assert crash_data["top_flip_assumption"] == "Unit cost rise"
    assert crash_data["decision_flips_on_top_shock"] is True
    assert len(crash_data["formula_breakdowns"]) > 0

    saas_resp = client.post(
        "/api/saas-churn",
        json={
            "old_price": 100.0,
            "price_change_pct": 0.10,
            "old_monthly_churn": 0.03,
            "new_monthly_churns": [0.032, 0.036],
        },
    )
    assert saas_resp.status_code == 200
    saas_data = saas_resp.json()
    assert round(saas_data["break_even_churn"] * 100, 1) == 3.3
    assert round(saas_data["scenarios"][0]["ltv_change_pct"] * 100, 1) == 3.1
    assert round(saas_data["scenarios"][1]["ltv_change_pct"] * 100, 1) == -8.3


def test_api_scenarios_persistence_roundtrip(client):
    """POST /api/scenarios saves Decision Receipts and GET /api/scenarios lists them."""
    price_res = client.post(
        "/api/price-test",
        json={
            "current_price": 100.0,
            "unit_cost": 60.0,
            "current_units": 1000.0,
            "new_price": 105.0,
            "elasticity": -1.5,
        },
    ).json()
    crash_res = client.post(
        "/api/crash-test",
        json={
            "current_price": 100.0,
            "unit_cost": 60.0,
            "current_units": 1000.0,
            "new_price": 105.0,
            "elasticity": -1.5,
        },
    ).json()

    create_resp = client.post(
        "/api/scenarios",
        json={
            "title": "Q3 +5% Core Plan Test",
            "inputs_json": {"current_price": 100, "new_price": 105, "elasticity": -1.5},
            "results_json": price_res,
            "crash_test_json": crash_res,
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["id"] >= 1
    assert created["title"] == "Q3 +5% Core Plan Test"
    assert created["crash_test_json"]["top_flip_assumption"] == "Unit cost rise"

    list_resp = client.get("/api/scenarios")
    assert list_resp.status_code == 200
    items = list_resp.json()
    assert len(items) == 1
    assert items[0]["id"] == created["id"]
    assert items[0]["title"] == "Q3 +5% Core Plan Test"
