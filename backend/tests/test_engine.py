"""Benchmarks and edge-case tests for PricingPulse calculation engine."""

import math
import pytest

from backend.engine import (
    calculate_break_even,
    demand_to_elasticity,
    run_price_test,
    run_saas_price_test,
)


def test_benchmark_1_price_increase_5_pct():
    """Test 1 (+5% price, 100 -> 105; base price=100, cost=60, units=1000, contrib=40000)."""
    res_15 = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        new_price=105.0,
        elasticity=-1.5,
    )

    assert res_15.baseline.contribution == pytest.approx(40000.0, abs=1e-6)
    assert res_15.new_price == pytest.approx(105.0, abs=1e-6)
    assert res_15.break_even.below_cost is False
    assert res_15.break_even.break_even_volume_change_pct == pytest.approx(-0.111111, abs=1e-3)
    assert round(res_15.break_even.break_even_volume_change_pct * 100, 1) == -11.1
    assert res_15.break_even.break_even_elasticity == pytest.approx(-2.414, abs=1e-2)
    assert round(res_15.break_even.break_even_elasticity, 2) == -2.41

    mid_15 = res_15.scenarios["middle"]
    assert round(mid_15.contribution) == 41824
    assert round(mid_15.contribution_change_pct * 100, 1) == 4.6
    assert mid_15.beats_break_even is True

    res_25 = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        price_change_pct=0.05,
        elasticity=-2.5,
    )
    mid_25 = res_25.scenarios["middle"]
    assert round(mid_25.contribution) == 39833
    assert round(mid_25.contribution_change_pct * 100, 1) == -0.4
    assert mid_25.beats_break_even is False

    # Break-even MUST never depend on the elasticity guess.
    assert res_15.break_even.break_even_volume_change_pct == pytest.approx(
        res_25.break_even.break_even_volume_change_pct
    )
    assert res_15.break_even.break_even_elasticity == pytest.approx(
        res_25.break_even.break_even_elasticity
    )


def test_benchmark_2_discount_15_pct():
    """Test 2 (15% discount, 100 -> 85; base price=100, cost=60, units=1000, contrib=40000)."""
    res_20 = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        discount_pct=0.15,
        elasticity=-2.0,
    )

    assert res_20.new_price == pytest.approx(85.0, abs=1e-6)
    assert res_20.break_even.break_even_volume_change_pct == pytest.approx(0.60, abs=1e-6)
    assert round(res_20.break_even.break_even_volume_change_pct * 100, 1) == 60.0

    mid_20 = res_20.scenarios["middle"]
    assert round(mid_20.units_change_pct * 100, 1) == 38.4
    assert round(mid_20.contribution) == 34602
    assert round(mid_20.contribution_change_pct * 100, 1) == -13.5
    assert mid_20.beats_break_even is False

    res_30 = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        discount_pct=0.15,
        elasticity=-3.0,
    )
    mid_30 = res_30.scenarios["middle"]
    assert round(mid_30.units_change_pct * 100, 1) == 62.8
    assert round(mid_30.contribution) == 40708
    assert round(mid_30.contribution_change_pct * 100, 1) == 1.8
    assert mid_30.beats_break_even is True


def test_benchmark_3_saas_break_even_churn_and_ltv():
    """Test 3 (SaaS +10% price, 3.0% monthly churn)."""
    res = run_saas_price_test(
        old_price=100.0,
        price_change_pct=0.10,
        old_monthly_churn=0.03,
        new_monthly_churns=[0.032, 0.036],
    )

    assert res.new_price == pytest.approx(110.0, abs=1e-6)
    assert res.break_even_churn == pytest.approx(0.033, abs=1e-6)
    assert round(res.break_even_churn * 100, 1) == 3.3

    scen_32, scen_36 = res.scenarios
    assert round(scen_32.ltv_change_pct * 100, 1) == 3.1
    assert scen_32.beats_break_even is True

    assert round(scen_36.ltv_change_pct * 100, 1) == -8.3
    assert scen_36.beats_break_even is False


def test_plain_language_demand_converter_and_round_trip():
    """15 of 100 customers leaving on +10% price hike -> ln(0.85) / ln(1.10)."""
    conv = demand_to_elasticity(
        price_hike_pct=0.10,
        customers_leaving=15.0,
        total_customers=100.0,
    )
    expected = math.log(0.85) / math.log(1.10)
    assert conv.elasticity == pytest.approx(expected, abs=1e-9)
    assert conv.volume_change_pct == pytest.approx(-0.15, abs=1e-9)
    assert len(conv.steps) == 2

    # Round-trip into run_price_test should recover 850 units (-15%) for +10% price.
    sim = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        price_change_pct=0.10,
        elasticity=conv.elasticity,
    )
    assert sim.scenarios["middle"].units_sold == pytest.approx(850.0, abs=1e-6)


def test_low_middle_high_scenarios_and_break_even_independence():
    """Scenarios use 0.7x, 1.0x, 1.3x elasticity while break-even ignores elasticity."""
    sim_a = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        new_price=105.0,
        elasticity=-2.0,
    )
    sim_b = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        new_price=105.0,
        elasticity=-0.5,
    )

    assert sim_a.scenarios["low"].multiplier == pytest.approx(0.7)
    assert sim_a.scenarios["low"].elasticity == pytest.approx(-1.4)
    assert sim_a.scenarios["middle"].multiplier == pytest.approx(1.0)
    assert sim_a.scenarios["middle"].elasticity == pytest.approx(-2.0)
    assert sim_a.scenarios["high"].multiplier == pytest.approx(1.3)
    assert sim_a.scenarios["high"].elasticity == pytest.approx(-2.6)

    assert sim_a.break_even.break_even_units == pytest.approx(sim_b.break_even.break_even_units)
    assert sim_a.break_even.break_even_elasticity == pytest.approx(
        sim_b.break_even.break_even_elasticity
    )


def test_below_cost_and_zero_price_change_edge_cases():
    """Ensure below-cost and zero-change edge cases never raise ZeroDivisionError."""
    at_cost = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        new_price=60.0,
        elasticity=-2.0,
    )
    assert at_cost.break_even.below_cost is True
    assert at_cost.break_even.break_even_volume_change_pct is None
    assert at_cost.break_even.break_even_elasticity is None
    assert at_cost.scenarios["middle"].contribution == pytest.approx(0.0, abs=1e-6)

    below_cost = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        discount_pct=0.50,
        elasticity=-2.0,
    )
    assert below_cost.new_price == pytest.approx(50.0)
    assert below_cost.break_even.below_cost is True
    assert below_cost.break_even.break_even_units is None
    assert below_cost.scenarios["middle"].contribution < 0

    no_change = calculate_break_even(
        old_price=100.0,
        new_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
    )
    assert no_change.below_cost is False
    assert no_change.break_even_volume_change_pct == pytest.approx(0.0)
    assert no_change.break_even_elasticity is None


def test_transparency_steps_and_campaign_cost():
    """Every calculation exposes explicit formulas, substitutions, and campaign cost handling."""
    res = run_price_test(
        current_price=100.0,
        unit_cost=60.0,
        current_units=1000.0,
        discount_pct=0.10,
        elasticity=-2.0,
        campaign_cost=5000.0,
    )
    assert len(res.steps) >= 4
    assert all(step.formula and step.substituted and step.result for step in res.steps)
    for scenario in res.scenarios.values():
        assert len(scenario.steps) == 4

    # Old contribution = 40,000. With campaign_cost = 5,000, new margin = 90 - 60 = 30.
    # Break-even units = (40,000 + 5,000) / 30 = 1,500 (+50% volume).
    assert res.break_even.break_even_units == pytest.approx(1500.0, abs=1e-6)
    assert res.break_even.break_even_volume_change_pct == pytest.approx(0.5, abs=1e-6)
