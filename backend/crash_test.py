"""PricingPulse Price Crash Test stress-testing module.

Stresses a proposed price change against three downside shocks:
1. Harsher demand drop (steeper elasticity, default +35% harsher)
2. Unit cost rise (configurable cost increase, default +15%, e.g. 10%-20%)
3. Competitor price cut (configurable rival price drop causing an additional demand hit)

Every shock is evaluated individually and combined, ranked from highest to
lowest contribution impact, and paired with a plain-English flip verdict.
"""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field

from backend.engine import (
    FormulaStep,
    calculate_contribution,
    calculate_new_sales,
    calculate_revenue,
    run_price_test,
)


class ShockConfig(BaseModel):
    """Configurable stress-test shock parameters."""

    harsher_demand_pct: float = Field(default=0.35, ge=0.0, le=5.0)
    cost_increase_pct: float = Field(default=0.15, ge=0.0, le=2.0)
    competitor_cut_pct: float = Field(default=0.10, ge=0.0, lt=1.0)
    competitor_cross_elasticity: float = Field(default=1.0, ge=0.0, le=10.0)


class ShockResult(BaseModel):
    """Impact of a single downside shock relative to expected and baseline profit."""

    key: str
    name: str
    assumption_summary: str
    rank: int = 0
    units_sold: float
    unit_cost: float
    revenue: float
    contribution: float
    below_cost: bool
    impact_vs_expected: float
    contribution_drop: float
    delta_vs_baseline: float
    flips_to_loss: bool
    flips_to_negative_profit: bool
    steps: list[FormulaStep] = Field(default_factory=list)


class CombinedShockResult(BaseModel):
    """Combined impact when all three shocks occur simultaneously."""

    units_sold: float
    unit_cost: float
    stressed_elasticity: float
    revenue: float
    contribution: float
    below_cost: bool
    impact_vs_expected: float
    contribution_drop: float
    delta_vs_baseline: float
    flips_to_loss: bool
    flips_to_negative_profit: bool
    steps: list[FormulaStep] = Field(default_factory=list)


class CrashTestResult(BaseModel):
    """Full Price Crash Test output with ranked assumptions and plain-English verdict."""

    old_price: float
    new_price: float
    base_unit_cost: float
    current_units: float
    base_elasticity: float
    campaign_cost: float
    shock_config: ShockConfig
    baseline_contribution: float
    expected_units: float
    expected_revenue: float
    expected_contribution: float
    expected_delta_vs_baseline: float
    expected_is_profitable_vs_baseline: bool
    shocks: list[ShockResult]
    combined_shock: CombinedShockResult
    top_flip_assumption: str
    top_flip_assumption_key: str
    decision_flips_on_top_shock: bool
    decision_flips_on_combined: bool
    verdict: str
    steps: list[FormulaStep] = Field(default_factory=list)


def _fmt_currency(value: float) -> str:
    sign = "-" if value < 0 else ""
    return f"{sign}${abs(value):,.2f}"


def _stressed_demand_elasticity(
    elasticity: float,
    old_price: float,
    new_price: float,
    harsher_demand_pct: float,
) -> tuple[float, FormulaStep]:
    """Compute downside demand elasticity for price hikes vs. price cuts."""
    if new_price >= old_price:
        stressed = elasticity * (1.0 + harsher_demand_pct)
        step = FormulaStep(
            name="Harsher demand elasticity (price hike)",
            formula="Stressed elasticity = Base elasticity * (1 + harsher_demand_pct)",
            substituted=f"{elasticity:.4g} * (1 + {harsher_demand_pct:.4g})",
            result=f"{stressed:.4f}",
        )
        return stressed, step

    dampen_factor = max(0.0, 1.0 - harsher_demand_pct)
    stressed = elasticity * dampen_factor
    step = FormulaStep(
        name="Harsher demand elasticity (price cut)",
        formula="Stressed elasticity = Base elasticity * max(0, 1 - harsher_demand_pct)",
        substituted=f"{elasticity:.4g} * max(0, 1 - {harsher_demand_pct:.4g})",
        result=f"{stressed:.4f}",
    )
    return stressed, step


def _build_verdict(
    top_shock: ShockResult,
    combined: CombinedShockResult,
    expected_contribution: float,
    baseline_contribution: float,
) -> tuple[str, bool, bool]:
    """Generate a transparent plain-English verdict identifying the #1 flip risk."""
    expected_profitable = expected_contribution >= baseline_contribution
    flips_on_top = expected_profitable and top_shock.flips_to_loss
    flips_on_combined = expected_profitable and combined.flips_to_loss

    cushion = expected_contribution - baseline_contribution
    if flips_on_top:
        verdict = (
            f"The #1 assumption most likely to flip this decision from profitable to losing money "
            f"is {top_shock.name} ({top_shock.assumption_summary}): it cuts contribution by "
            f"{_fmt_currency(top_shock.contribution_drop)}, turning a "
            f"{_fmt_currency(cushion)} expected gain into a "
            f"{_fmt_currency(abs(top_shock.delta_vs_baseline))} loss vs. baseline."
        )
    elif expected_profitable and flips_on_combined:
        verdict = (
            f"No single shock flips the decision on its own, but {top_shock.name} "
            f"({top_shock.assumption_summary}) is the #1 vulnerability—erasing "
            f"{_fmt_currency(top_shock.contribution_drop)} of the {_fmt_currency(cushion)} cushion—"
            f"and combined shocks flip the decision to {_fmt_currency(combined.delta_vs_baseline)} vs. baseline."
        )
    elif expected_profitable:
        verdict = (
            f"The #1 assumption with the largest downside impact is {top_shock.name} "
            f"({top_shock.assumption_summary}), reducing contribution by "
            f"{_fmt_currency(top_shock.contribution_drop)}, though the decision remains profitable "
            f"vs. baseline even under all shocks combined ({_fmt_currency(combined.delta_vs_baseline)})."
        )
    else:
        verdict = (
            f"The proposed price change already loses {_fmt_currency(abs(cushion))} vs. baseline "
            f"before shocks; {top_shock.name} ({top_shock.assumption_summary}) poses the #1 "
            f"additional risk, cutting contribution by a further "
            f"{_fmt_currency(top_shock.contribution_drop)}."
        )

    return verdict, flips_on_top, flips_on_combined


def run_crash_test(
    current_price: float,
    unit_cost: float,
    current_units: float,
    elasticity: float,
    new_price: Optional[float] = None,
    discount_pct: Optional[float] = None,
    price_change_pct: Optional[float] = None,
    campaign_cost: float = 0.0,
    harsher_demand_pct: float = 0.35,
    cost_increase_pct: float = 0.15,
    competitor_cut_pct: float = 0.10,
    competitor_cross_elasticity: float = 1.0,
) -> CrashTestResult:
    """Run a 3-shock Price Crash Test on a proposed pricing change."""
    config = ShockConfig(
        harsher_demand_pct=harsher_demand_pct,
        cost_increase_pct=cost_increase_pct,
        competitor_cut_pct=competitor_cut_pct,
        competitor_cross_elasticity=competitor_cross_elasticity,
    )

    base_sim = run_price_test(
        current_price=current_price,
        unit_cost=unit_cost,
        current_units=current_units,
        elasticity=elasticity,
        new_price=new_price,
        discount_pct=discount_pct,
        price_change_pct=price_change_pct,
        campaign_cost=campaign_cost,
    )

    resolved_new_price = base_sim.new_price
    baseline_contrib = base_sim.baseline.contribution
    middle = base_sim.scenarios["middle"]
    expected_units = middle.units_sold
    expected_rev = middle.revenue
    expected_contrib = middle.contribution
    expected_delta = expected_contrib - baseline_contrib
    expected_profitable = expected_contrib >= baseline_contrib

    # Shock A: Harsher demand drop
    stressed_elast, elast_step = _stressed_demand_elasticity(
        elasticity=elasticity,
        old_price=current_price,
        new_price=resolved_new_price,
        harsher_demand_pct=config.harsher_demand_pct,
    )
    shock_a_units, shock_a_sales_step = calculate_new_sales(
        current_sales=current_units,
        current_price=current_price,
        new_price=resolved_new_price,
        elasticity=stressed_elast,
    )
    shock_a_rev, shock_a_rev_step = calculate_revenue(resolved_new_price, shock_a_units)
    shock_a_contrib, shock_a_contrib_step = calculate_contribution(
        price=resolved_new_price,
        unit_cost=unit_cost,
        units_sold=shock_a_units,
        campaign_cost=campaign_cost,
    )
    shock_a = ShockResult(
        key="harsher_demand",
        name="Harsher demand drop",
        assumption_summary=f"+{config.harsher_demand_pct * 100:.0f}% harsher elasticity ({elasticity:.2f} -> {stressed_elast:.2f})",
        units_sold=shock_a_units,
        unit_cost=unit_cost,
        revenue=shock_a_rev,
        contribution=shock_a_contrib,
        below_cost=resolved_new_price <= unit_cost,
        impact_vs_expected=shock_a_contrib - expected_contrib,
        contribution_drop=expected_contrib - shock_a_contrib,
        delta_vs_baseline=shock_a_contrib - baseline_contrib,
        flips_to_loss=expected_profitable and (shock_a_contrib < baseline_contrib),
        flips_to_negative_profit=(expected_contrib >= 0) and (shock_a_contrib < 0),
        steps=[elast_step, shock_a_sales_step, shock_a_rev_step, shock_a_contrib_step],
    )

    # Shock B: Unit cost rise
    stressed_cost = unit_cost * (1.0 + config.cost_increase_pct)
    cost_step = FormulaStep(
        name="Stressed unit cost",
        formula="Stressed unit cost = Unit cost * (1 + cost_increase_pct)",
        substituted=f"{unit_cost:.4g} * (1 + {config.cost_increase_pct:.4g})",
        result=f"{stressed_cost:.4f}",
    )
    shock_b_contrib, shock_b_contrib_step = calculate_contribution(
        price=resolved_new_price,
        unit_cost=stressed_cost,
        units_sold=expected_units,
        campaign_cost=campaign_cost,
    )
    shock_b = ShockResult(
        key="unit_cost_rise",
        name="Unit cost rise",
        assumption_summary=f"+{config.cost_increase_pct * 100:.0f}% unit cost ({unit_cost:.2f} -> {stressed_cost:.2f})",
        units_sold=expected_units,
        unit_cost=stressed_cost,
        revenue=expected_rev,
        contribution=shock_b_contrib,
        below_cost=resolved_new_price <= stressed_cost,
        impact_vs_expected=shock_b_contrib - expected_contrib,
        contribution_drop=expected_contrib - shock_b_contrib,
        delta_vs_baseline=shock_b_contrib - baseline_contrib,
        flips_to_loss=expected_profitable and (shock_b_contrib < baseline_contrib),
        flips_to_negative_profit=(expected_contrib >= 0) and (shock_b_contrib < 0),
        steps=[cost_step, shock_b_contrib_step],
    )

    # Shock C: Competitor price cut
    rival_multiplier = (1.0 - config.competitor_cut_pct) ** config.competitor_cross_elasticity
    rival_mult_step = FormulaStep(
        name="Competitor price-cut demand multiplier",
        formula="Rival demand multiplier = (1 - competitor_cut_pct) ** competitor_cross_elasticity",
        substituted=f"(1 - {config.competitor_cut_pct:.4g}) ** {config.competitor_cross_elasticity:.4g}",
        result=f"{rival_multiplier:.4f}",
    )
    shock_c_units = expected_units * rival_multiplier
    shock_c_units_step = FormulaStep(
        name="Units after competitor price cut",
        formula="Stressed units = Expected units * Rival demand multiplier",
        substituted=f"{expected_units:.4f} * {rival_multiplier:.4f}",
        result=f"{shock_c_units:.4f}",
    )
    shock_c_rev, shock_c_rev_step = calculate_revenue(resolved_new_price, shock_c_units)
    shock_c_contrib, shock_c_contrib_step = calculate_contribution(
        price=resolved_new_price,
        unit_cost=unit_cost,
        units_sold=shock_c_units,
        campaign_cost=campaign_cost,
    )
    shock_c = ShockResult(
        key="competitor_price_cut",
        name="Competitor price cut",
        assumption_summary=(
            f"-{config.competitor_cut_pct * 100:.0f}% rival price cut "
            f"({(rival_multiplier - 1.0) * 100:.1f}% demand hit)"
        ),
        units_sold=shock_c_units,
        unit_cost=unit_cost,
        revenue=shock_c_rev,
        contribution=shock_c_contrib,
        below_cost=resolved_new_price <= unit_cost,
        impact_vs_expected=shock_c_contrib - expected_contrib,
        contribution_drop=expected_contrib - shock_c_contrib,
        delta_vs_baseline=shock_c_contrib - baseline_contrib,
        flips_to_loss=expected_profitable and (shock_c_contrib < baseline_contrib),
        flips_to_negative_profit=(expected_contrib >= 0) and (shock_c_contrib < 0),
        steps=[rival_mult_step, shock_c_units_step, shock_c_rev_step, shock_c_contrib_step],
    )

    # Combined shock: steeper demand + higher cost + competitor cut together
    combined_units = shock_a_units * rival_multiplier
    combined_units_step = FormulaStep(
        name="Combined shock units",
        formula="Combined units = Current units * (New price / Current price) ** Stressed elasticity * Rival demand multiplier",
        substituted=f"{shock_a_units:.4f} * {rival_multiplier:.4f}",
        result=f"{combined_units:.4f}",
    )
    combined_rev, combined_rev_step = calculate_revenue(resolved_new_price, combined_units)
    combined_contrib, combined_contrib_step = calculate_contribution(
        price=resolved_new_price,
        unit_cost=stressed_cost,
        units_sold=combined_units,
        campaign_cost=campaign_cost,
    )
    combined = CombinedShockResult(
        units_sold=combined_units,
        unit_cost=stressed_cost,
        stressed_elasticity=stressed_elast,
        revenue=combined_rev,
        contribution=combined_contrib,
        below_cost=resolved_new_price <= stressed_cost,
        impact_vs_expected=combined_contrib - expected_contrib,
        contribution_drop=expected_contrib - combined_contrib,
        delta_vs_baseline=combined_contrib - baseline_contrib,
        flips_to_loss=expected_profitable and (combined_contrib < baseline_contrib),
        flips_to_negative_profit=(expected_contrib >= 0) and (combined_contrib < 0),
        steps=[elast_step, cost_step, rival_mult_step, combined_units_step, combined_rev_step, combined_contrib_step],
    )

    # Rank from highest to lowest negative impact on contribution.
    ranked = sorted(
        [shock_a, shock_b, shock_c],
        key=lambda s: s.contribution_drop,
        reverse=True,
    )
    for idx, shock in enumerate(ranked, start=1):
        shock.rank = idx

    top_shock = ranked[0]
    verdict, flips_on_top, flips_on_combined = _build_verdict(
        top_shock=top_shock,
        combined=combined,
        expected_contribution=expected_contrib,
        baseline_contribution=baseline_contrib,
    )

    top_steps = [
        *base_sim.steps,
        *middle.steps,
        FormulaStep(
            name="Combined shock contribution",
            formula="Combined contribution = (New price - Stressed unit cost) * Combined units - campaign_cost",
            substituted=(
                f"({resolved_new_price:.4g} - {stressed_cost:.4g}) * {combined_units:.4f} - {campaign_cost:.4g}"
            ),
            result=f"{combined_contrib:.2f}",
        ),
    ]

    return CrashTestResult(
        old_price=current_price,
        new_price=resolved_new_price,
        base_unit_cost=unit_cost,
        current_units=current_units,
        base_elasticity=elasticity,
        campaign_cost=campaign_cost,
        shock_config=config,
        baseline_contribution=baseline_contrib,
        expected_units=expected_units,
        expected_revenue=expected_rev,
        expected_contribution=expected_contrib,
        expected_delta_vs_baseline=expected_delta,
        expected_is_profitable_vs_baseline=expected_profitable,
        shocks=ranked,
        combined_shock=combined,
        top_flip_assumption=top_shock.name,
        top_flip_assumption_key=top_shock.key,
        decision_flips_on_top_shock=flips_on_top,
        decision_flips_on_combined=flips_on_combined,
        verdict=verdict,
        steps=top_steps,
    )
