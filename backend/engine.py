"""PricingPulse transparent pricing & unit-economics calculation engine.

All calculations follow the Transparency Rule: never hide results behind a
mystery score; always return exact formulas and step-by-step working.
"""

from __future__ import annotations

import math
from typing import Optional

from pydantic import BaseModel, Field


class FormulaStep(BaseModel):
    """One transparent calculation step with symbolic formula and substituted values."""

    name: str
    formula: str
    substituted: str
    result: str


class BaselineMetrics(BaseModel):
    """Current baseline unit-economics metrics before the price change."""

    price: float
    unit_cost: float
    units_sold: float
    unit_margin: float
    revenue: float
    contribution: float
    steps: list[FormulaStep] = Field(default_factory=list)


class BreakEvenAnalysis(BaseModel):
    """Break-even analysis that NEVER depends on any demand/elasticity guess."""

    old_unit_margin: float
    new_unit_margin: float
    below_cost: bool
    old_below_cost: bool
    break_even_units: Optional[float] = None
    break_even_volume_change_pct: Optional[float] = None
    break_even_elasticity: Optional[float] = None
    note: Optional[str] = None
    steps: list[FormulaStep] = Field(default_factory=list)


class ScenarioResult(BaseModel):
    """Projected outcome for a single elasticity sensitivity scenario."""

    label: str
    multiplier: float
    elasticity: float
    units_sold: float
    units_change_pct: float
    revenue: float
    revenue_change_pct: float
    contribution: float
    contribution_change_abs: float
    contribution_change_pct: Optional[float] = None
    beats_break_even: Optional[bool] = None
    steps: list[FormulaStep] = Field(default_factory=list)


class PriceTestResult(BaseModel):
    """Complete unit-economics simulation comparing baseline, break-even, and scenarios."""

    old_price: float
    new_price: float
    price_change_pct: float
    discount_pct: Optional[float] = None
    campaign_cost: float
    baseline: BaselineMetrics
    break_even: BreakEvenAnalysis
    base_elasticity: float
    scenarios: dict[str, ScenarioResult]
    steps: list[FormulaStep] = Field(default_factory=list)


class DemandConversionResult(BaseModel):
    """Result of converting a plain-language demand expectation into elasticity."""

    price_change_pct: float
    volume_change_pct: float
    customers_leaving: Optional[float] = None
    total_customers: Optional[float] = None
    elasticity: float
    steps: list[FormulaStep] = Field(default_factory=list)


class SaaSScenarioResult(BaseModel):
    """Projected SaaS LTV outcome for a candidate post-change monthly churn rate."""

    label: str
    new_monthly_churn: float
    new_ltv: float
    ltv_change_abs: float
    ltv_change_pct: float
    beats_break_even: bool
    steps: list[FormulaStep] = Field(default_factory=list)


class SaaSBreakEvenResult(BaseModel):
    """SaaS pricing simulation separating break-even churn from churn scenarios."""

    old_price: float
    new_price: float
    price_change_pct: float
    old_monthly_churn: float
    break_even_churn: float
    old_ltv: float
    gross_margin_pct: float
    break_even_steps: list[FormulaStep] = Field(default_factory=list)
    scenarios: list[SaaSScenarioResult] = Field(default_factory=list)
    steps: list[FormulaStep] = Field(default_factory=list)


def _fmt_pct(value: float, decimals: int = 2) -> str:
    """Format a decimal fraction as a signed or unsigned percentage string."""
    return f"{value * 100:.{decimals}f}%"


def calculate_price_after_discount(
    original_price: float,
    discount_pct: float,
) -> tuple[float, FormulaStep]:
    """Compute discounted price using: Original price * (1 - discount_pct)."""
    if original_price <= 0:
        raise ValueError("original_price must be greater than 0.")
    if discount_pct < 0 or discount_pct >= 1:
        raise ValueError("discount_pct must be in [0, 1).")

    new_price = original_price * (1.0 - discount_pct)
    step = FormulaStep(
        name="Price after discount",
        formula="Price after discount = Original price * (1 - discount_pct)",
        substituted=f"{original_price:.4g} * (1 - {discount_pct:.4g})",
        result=f"{new_price:.4f}",
    )
    return new_price, step


def calculate_new_sales(
    current_sales: float,
    current_price: float,
    new_price: float,
    elasticity: float,
) -> tuple[float, FormulaStep]:
    """Compute projected units using: Current sales * (New price / Current price) ** elasticity."""
    if current_sales < 0:
        raise ValueError("current_sales cannot be negative.")
    if current_price <= 0:
        raise ValueError("current_price must be greater than 0.")
    if new_price <= 0:
        raise ValueError("new_price must be greater than 0.")

    new_sales = current_sales * ((new_price / current_price) ** elasticity)
    step = FormulaStep(
        name="New sales",
        formula="New sales = Current sales * (New price / Current price) ** elasticity",
        substituted=(
            f"{current_sales:.4g} * ({new_price:.4g} / {current_price:.4g}) "
            f"** {elasticity:.4g}"
        ),
        result=f"{new_sales:.4f}",
    )
    return new_sales, step


def calculate_revenue(price: float, units_sold: float) -> tuple[float, FormulaStep]:
    """Compute revenue using: Revenue = Price * units_sold."""
    revenue = price * units_sold
    step = FormulaStep(
        name="Revenue",
        formula="Revenue = Price * units_sold",
        substituted=f"{price:.4g} * {units_sold:.4f}",
        result=f"{revenue:.2f}",
    )
    return revenue, step


def calculate_contribution(
    price: float,
    unit_cost: float,
    units_sold: float,
    campaign_cost: float = 0.0,
) -> tuple[float, FormulaStep]:
    """Compute contribution using: (Price - Cost per unit) * units_sold - campaign_cost."""
    contribution = (price - unit_cost) * units_sold - campaign_cost
    step = FormulaStep(
        name="Contribution",
        formula="Contribution = (Price - Cost per unit) * units_sold - campaign_cost",
        substituted=(
            f"({price:.4g} - {unit_cost:.4g}) * {units_sold:.4f} - {campaign_cost:.4g}"
        ),
        result=f"{contribution:.2f}",
    )
    return contribution, step


def calculate_break_even(
    old_price: float,
    new_price: float,
    unit_cost: float,
    current_units: float,
    campaign_cost: float = 0.0,
) -> BreakEvenAnalysis:
    """Compute break-even volume change and elasticity without any demand guess.

    Handles edge cases safely:
    - If new_price <= unit_cost, sets below_cost = True and avoids division by zero.
    - If new_price == old_price or margin ratio <= 0, avoids ln(<=0) or division by zero.
    """
    if old_price <= 0:
        raise ValueError("old_price must be greater than 0.")
    if unit_cost < 0:
        raise ValueError("unit_cost cannot be negative.")
    if current_units < 0:
        raise ValueError("current_units cannot be negative.")

    old_margin = old_price - unit_cost
    new_margin = new_price - unit_cost
    old_below_cost = old_margin <= 0
    below_cost = new_margin <= 0

    steps: list[FormulaStep] = [
        FormulaStep(
            name="Unit margins",
            formula="Old margin = Old price - Cost; New margin = New price - Cost",
            substituted=(
                f"Old margin = {old_price:.4g} - {unit_cost:.4g} = {old_margin:.4g}; "
                f"New margin = {new_price:.4g} - {unit_cost:.4g} = {new_margin:.4g}"
            ),
            result=f"old={old_margin:.4g}, new={new_margin:.4g}",
        )
    ]

    if below_cost:
        steps.append(
            FormulaStep(
                name="Below-cost guard",
                formula="Break-even requires New price - Cost > 0",
                substituted=f"{new_price:.4g} - {unit_cost:.4g} = {new_margin:.4g} <= 0",
                result="below_cost = True (no positive break-even volume)",
            )
        )
        return BreakEvenAnalysis(
            old_unit_margin=old_margin,
            new_unit_margin=new_margin,
            below_cost=True,
            old_below_cost=old_below_cost,
            break_even_units=None,
            break_even_volume_change_pct=None,
            break_even_elasticity=None,
            note="New price is at or below unit cost (below_cost = True); break-even cannot be reached by increasing volume.",
            steps=steps,
        )

    if old_below_cost:
        steps.append(
            FormulaStep(
                name="Baseline margin guard",
                formula="Old margin = Old price - Cost",
                substituted=f"{old_price:.4g} - {unit_cost:.4g} = {old_margin:.4g} <= 0",
                result="old_below_cost = True",
            )
        )

    # When campaign_cost == 0, this reduces identically to ((old_margin / new_margin) - 1).
    if campaign_cost == 0:
        margin_ratio = old_margin / new_margin
        break_even_volume_change = margin_ratio - 1.0
        break_even_units = current_units * margin_ratio
        steps.append(
            FormulaStep(
                name="Break-even volume change",
                formula="Break-even volume change = ((Old price - Cost) / (New price - Cost)) - 1",
                substituted=f"(({old_price:.4g} - {unit_cost:.4g}) / ({new_price:.4g} - {unit_cost:.4g})) - 1",
                result=_fmt_pct(break_even_volume_change),
            )
        )
    else:
        if current_units == 0:
            return BreakEvenAnalysis(
                old_unit_margin=old_margin,
                new_unit_margin=new_margin,
                below_cost=False,
                old_below_cost=old_below_cost,
                break_even_units=campaign_cost / new_margin,
                break_even_volume_change_pct=None,
                break_even_elasticity=None,
                note="Cannot compute relative volume change when current_units is 0.",
                steps=steps,
            )
        old_contribution = old_margin * current_units
        break_even_units = (old_contribution + campaign_cost) / new_margin
        margin_ratio = break_even_units / current_units
        break_even_volume_change = margin_ratio - 1.0
        steps.append(
            FormulaStep(
                name="Break-even units (with campaign cost)",
                formula="Break-even units = ((Old price - Cost) * Current units + campaign_cost) / (New price - Cost)",
                substituted=(
                    f"(({old_price:.4g} - {unit_cost:.4g}) * {current_units:.4g} + {campaign_cost:.4g}) "
                    f"/ ({new_price:.4g} - {unit_cost:.4g})"
                ),
                result=f"{break_even_units:.4f} ({_fmt_pct(break_even_volume_change)})",
            )
        )

    break_even_elasticity: Optional[float] = None
    note: Optional[str] = None

    if new_price <= 0:
        note = "New price <= 0; logarithmic break-even elasticity is undefined."
    elif math.isclose(new_price, old_price, rel_tol=1e-12, abs_tol=1e-12):
        note = "New price equals old price; break-even elasticity is undefined (ln(1) = 0)."
    elif margin_ratio <= 0:
        note = "Non-positive break-even unit ratio; break-even elasticity is undefined."
    else:
        break_even_elasticity = math.log(margin_ratio) / math.log(new_price / old_price)
        if campaign_cost == 0:
            formula = (
                "Break-even elasticity = "
                "ln((Old price - Cost) / (New price - Cost)) / ln(New price / Old price)"
            )
            substituted = (
                f"ln(({old_price:.4g} - {unit_cost:.4g}) / ({new_price:.4g} - {unit_cost:.4g})) "
                f"/ ln({new_price:.4g} / {old_price:.4g})"
            )
        else:
            formula = "Break-even elasticity = ln(Break-even units / Current units) / ln(New price / Old price)"
            substituted = (
                f"ln({break_even_units:.4f} / {current_units:.4g}) "
                f"/ ln({new_price:.4g} / {old_price:.4g})"
            )
        steps.append(
            FormulaStep(
                name="Break-even elasticity",
                formula=formula,
                substituted=substituted,
                result=f"{break_even_elasticity:.4f}",
            )
        )

    return BreakEvenAnalysis(
        old_unit_margin=old_margin,
        new_unit_margin=new_margin,
        below_cost=False,
        old_below_cost=old_below_cost,
        break_even_units=break_even_units,
        break_even_volume_change_pct=break_even_volume_change,
        break_even_elasticity=break_even_elasticity,
        note=note,
        steps=steps,
    )


def volume_change_to_elasticity(
    price_change_pct: float,
    volume_change_pct: float,
) -> DemandConversionResult:
    """Convert percentage price and volume changes into constant price elasticity."""
    if price_change_pct <= -1.0:
        raise ValueError("price_change_pct must be greater than -1.0 (-100%).")
    if math.isclose(price_change_pct, 0.0, abs_tol=1e-12):
        raise ValueError("price_change_pct cannot be 0 when deriving elasticity.")
    if volume_change_pct <= -1.0:
        raise ValueError("volume_change_pct must be greater than -1.0 (-100%).")

    elasticity = math.log(1.0 + volume_change_pct) / math.log(1.0 + price_change_pct)
    step = FormulaStep(
        name="Elasticity from percentage changes",
        formula="Elasticity = ln(1 + volume_change_pct) / ln(1 + price_change_pct)",
        substituted=f"ln(1 + {volume_change_pct:.4g}) / ln(1 + {price_change_pct:.4g})",
        result=f"{elasticity:.4f}",
    )
    return DemandConversionResult(
        price_change_pct=price_change_pct,
        volume_change_pct=volume_change_pct,
        elasticity=elasticity,
        steps=[step],
    )


def demand_to_elasticity(
    price_hike_pct: float,
    customers_leaving: float,
    total_customers: float = 100.0,
) -> DemandConversionResult:
    """Convert plain-language churn response into price elasticity.

    Example: "If you raised the price 10%, how many of 100 customers would leave?"
    With price_hike_pct=0.10, customers_leaving=15, total_customers=100:
    drop_pct = 0.15 -> elasticity = ln(1 - 0.15) / ln(1 + 0.10) = -1.7052.
    """
    if total_customers <= 0:
        raise ValueError("total_customers must be greater than 0.")
    if customers_leaving < 0:
        raise ValueError("customers_leaving cannot be negative.")
    if customers_leaving >= total_customers:
        raise ValueError(
            "customers_leaving must be strictly less than total_customers (drop_pct < 1.0)."
        )
    if price_hike_pct <= -1.0 or math.isclose(price_hike_pct, 0.0, abs_tol=1e-12):
        raise ValueError("price_hike_pct must be non-zero and greater than -1.0.")

    drop_pct = customers_leaving / total_customers
    elasticity = math.log(1.0 - drop_pct) / math.log(1.0 + price_hike_pct)

    steps = [
        FormulaStep(
            name="Customer drop percentage",
            formula="drop_pct = customers_leaving / total_customers",
            substituted=f"{customers_leaving:.4g} / {total_customers:.4g}",
            result=_fmt_pct(drop_pct),
        ),
        FormulaStep(
            name="Plain-language elasticity",
            formula="Elasticity = ln(1 - drop_pct) / ln(1 + price_hike_pct)",
            substituted=f"ln(1 - {drop_pct:.4g}) / ln(1 + {price_hike_pct:.4g})",
            result=f"{elasticity:.4f}",
        ),
    ]
    return DemandConversionResult(
        price_change_pct=price_hike_pct,
        volume_change_pct=-drop_pct,
        customers_leaving=customers_leaving,
        total_customers=total_customers,
        elasticity=elasticity,
        steps=steps,
    )


def _resolve_target_price(
    current_price: float,
    new_price: Optional[float],
    discount_pct: Optional[float],
    price_change_pct: Optional[float],
) -> tuple[float, Optional[float], FormulaStep]:
    """Resolve the new price from exactly one price-change specification."""
    provided = sum(x is not None for x in (new_price, discount_pct, price_change_pct))
    if provided != 1:
        raise ValueError(
            "Provide exactly one of new_price, discount_pct, or price_change_pct."
        )

    if discount_pct is not None:
        resolved_price, step = calculate_price_after_discount(current_price, discount_pct)
        return resolved_price, discount_pct, step

    if price_change_pct is not None:
        if price_change_pct <= -1.0:
            raise ValueError("price_change_pct must be greater than -1.0.")
        resolved_price = current_price * (1.0 + price_change_pct)
        step = FormulaStep(
            name="New price from percentage change",
            formula="New price = Current price * (1 + price_change_pct)",
            substituted=f"{current_price:.4g} * (1 + {price_change_pct:.4g})",
            result=f"{resolved_price:.4f}",
        )
        return resolved_price, None, step

    assert new_price is not None
    if new_price <= 0:
        raise ValueError("new_price must be greater than 0.")
    pct = (new_price / current_price) - 1.0
    step = FormulaStep(
        name="Price change percentage",
        formula="Price change % = (New price / Current price) - 1",
        substituted=f"({new_price:.4g} / {current_price:.4g}) - 1",
        result=_fmt_pct(pct),
    )
    return new_price, None, step


def _evaluate_scenario(
    label: str,
    multiplier: float,
    elasticity: float,
    current_price: float,
    new_price: float,
    unit_cost: float,
    current_units: float,
    campaign_cost: float,
    baseline_revenue: float,
    baseline_contribution: float,
) -> ScenarioResult:
    """Compute one demand scenario with full formula steps."""
    units_sold, sales_step = calculate_new_sales(
        current_sales=current_units,
        current_price=current_price,
        new_price=new_price,
        elasticity=elasticity,
    )
    revenue, rev_step = calculate_revenue(new_price, units_sold)
    contribution, contrib_step = calculate_contribution(
        price=new_price,
        unit_cost=unit_cost,
        units_sold=units_sold,
        campaign_cost=campaign_cost,
    )

    units_change_pct = ((units_sold / current_units) - 1.0) if current_units > 0 else 0.0
    revenue_change_pct = (
        ((revenue / baseline_revenue) - 1.0) if baseline_revenue > 0 else 0.0
    )
    contribution_change_abs = contribution - baseline_contribution
    contribution_change_pct = (
        (contribution_change_abs / abs(baseline_contribution))
        if not math.isclose(baseline_contribution, 0.0, abs_tol=1e-12)
        else None
    )
    beats_break_even = contribution >= baseline_contribution

    elasticity_step = FormulaStep(
        name=f"{label.capitalize()} scenario elasticity",
        formula="Scenario elasticity = Base elasticity * multiplier",
        substituted=f"{elasticity / multiplier if multiplier != 0 else 0:.4g} * {multiplier:.2g}",
        result=f"{elasticity:.4f}",
    )

    return ScenarioResult(
        label=label,
        multiplier=multiplier,
        elasticity=elasticity,
        units_sold=units_sold,
        units_change_pct=units_change_pct,
        revenue=revenue,
        revenue_change_pct=revenue_change_pct,
        contribution=contribution,
        contribution_change_abs=contribution_change_abs,
        contribution_change_pct=contribution_change_pct,
        beats_break_even=beats_break_even,
        steps=[elasticity_step, sales_step, rev_step, contrib_step],
    )


def run_price_test(
    current_price: float,
    unit_cost: float,
    current_units: float,
    elasticity: float,
    new_price: Optional[float] = None,
    discount_pct: Optional[float] = None,
    price_change_pct: Optional[float] = None,
    campaign_cost: float = 0.0,
    scenario_multipliers: tuple[float, float, float] = (0.7, 1.0, 1.3),
) -> PriceTestResult:
    """Run a transparent price change test with separate break-even and demand scenarios."""
    if current_price <= 0:
        raise ValueError("current_price must be greater than 0.")
    if unit_cost < 0:
        raise ValueError("unit_cost cannot be negative.")
    if current_units < 0:
        raise ValueError("current_units cannot be negative.")
    if campaign_cost < 0:
        raise ValueError("campaign_cost cannot be negative.")

    resolved_new_price, resolved_discount_pct, price_step = _resolve_target_price(
        current_price=current_price,
        new_price=new_price,
        discount_pct=discount_pct,
        price_change_pct=price_change_pct,
    )
    if resolved_new_price <= 0:
        raise ValueError("new_price must be greater than 0.")

    resolved_price_change_pct = (resolved_new_price / current_price) - 1.0

    # Baseline metrics (before the price test, no campaign cost).
    baseline_rev, base_rev_step = calculate_revenue(current_price, current_units)
    baseline_contrib, base_contrib_step = calculate_contribution(
        price=current_price,
        unit_cost=unit_cost,
        units_sold=current_units,
        campaign_cost=0.0,
    )
    baseline = BaselineMetrics(
        price=current_price,
        unit_cost=unit_cost,
        units_sold=current_units,
        unit_margin=current_price - unit_cost,
        revenue=baseline_rev,
        contribution=baseline_contrib,
        steps=[base_rev_step, base_contrib_step],
    )

    # Break-even is computed independently of elasticity or any demand guess.
    break_even = calculate_break_even(
        old_price=current_price,
        new_price=resolved_new_price,
        unit_cost=unit_cost,
        current_units=current_units,
        campaign_cost=campaign_cost,
    )

    labels = ("low", "middle", "high")
    scenarios: dict[str, ScenarioResult] = {}
    for label, mult in zip(labels, scenario_multipliers):
        scenarios[label] = _evaluate_scenario(
            label=label,
            multiplier=mult,
            elasticity=elasticity * mult,
            current_price=current_price,
            new_price=resolved_new_price,
            unit_cost=unit_cost,
            current_units=current_units,
            campaign_cost=campaign_cost,
            baseline_revenue=baseline_rev,
            baseline_contribution=baseline_contrib,
        )

    top_steps = [price_step, *baseline.steps, *break_even.steps]

    return PriceTestResult(
        old_price=current_price,
        new_price=resolved_new_price,
        price_change_pct=resolved_price_change_pct,
        discount_pct=resolved_discount_pct,
        campaign_cost=campaign_cost,
        baseline=baseline,
        break_even=break_even,
        base_elasticity=elasticity,
        scenarios=scenarios,
        steps=top_steps,
    )


def run_saas_price_test(
    old_price: float,
    old_monthly_churn: float,
    new_price: Optional[float] = None,
    price_change_pct: Optional[float] = None,
    discount_pct: Optional[float] = None,
    new_monthly_churns: Optional[list[float]] = None,
    gross_margin_pct: float = 1.0,
) -> SaaSBreakEvenResult:
    """Run a transparent SaaS break-even churn and LTV simulation.

    Break-even churn depends strictly on old_monthly_churn * (new_price / old_price)
    and never on any assumed new churn rate.
    """
    if old_price <= 0:
        raise ValueError("old_price must be greater than 0.")
    if old_monthly_churn <= 0 or old_monthly_churn >= 1:
        raise ValueError("old_monthly_churn must be in (0, 1).")
    if gross_margin_pct <= 0 or gross_margin_pct > 1:
        raise ValueError("gross_margin_pct must be in (0, 1].")

    resolved_new_price, _, price_step = _resolve_target_price(
        current_price=old_price,
        new_price=new_price,
        discount_pct=discount_pct,
        price_change_pct=price_change_pct,
    )
    if resolved_new_price <= 0:
        raise ValueError("new_price must be greater than 0.")

    resolved_price_change_pct = (resolved_new_price / old_price) - 1.0
    break_even_churn = old_monthly_churn * (resolved_new_price / old_price)
    old_ltv = (old_price * gross_margin_pct) / old_monthly_churn

    break_even_steps = [
        price_step,
        FormulaStep(
            name="SaaS break-even churn",
            formula="SaaS break-even churn = Old churn * (New price / Old price)",
            substituted=(
                f"{old_monthly_churn:.4g} * ({resolved_new_price:.4g} / {old_price:.4g})"
            ),
            result=_fmt_pct(break_even_churn),
        ),
        FormulaStep(
            name="Baseline LTV",
            formula="LTV = (Price * gross_margin_pct) / monthly_churn",
            substituted=(
                f"({old_price:.4g} * {gross_margin_pct:.4g}) / {old_monthly_churn:.4g}"
            ),
            result=f"{old_ltv:.2f}",
        ),
    ]

    scenarios: list[SaaSScenarioResult] = []
    for idx, candidate_churn in enumerate(new_monthly_churns or []):
        if candidate_churn <= 0 or candidate_churn >= 1:
            raise ValueError("Each candidate new_monthly_churn must be in (0, 1).")
        new_ltv = (resolved_new_price * gross_margin_pct) / candidate_churn
        ltv_change_abs = new_ltv - old_ltv
        ltv_change_pct = (new_ltv / old_ltv) - 1.0
        beats_break_even = candidate_churn <= break_even_churn
        label = f"churn_{_fmt_pct(candidate_churn, decimals=1)}"
        scenario_steps = [
            FormulaStep(
                name=f"Scenario {idx + 1} LTV",
                formula="New LTV = (New price * gross_margin_pct) / new_monthly_churn",
                substituted=(
                    f"({resolved_new_price:.4g} * {gross_margin_pct:.4g}) / {candidate_churn:.4g}"
                ),
                result=f"{new_ltv:.2f}",
            ),
            FormulaStep(
                name=f"Scenario {idx + 1} LTV change",
                formula="LTV change % = (New LTV / Old LTV) - 1",
                substituted=f"({new_ltv:.4f} / {old_ltv:.4f}) - 1",
                result=_fmt_pct(ltv_change_pct),
            ),
        ]
        scenarios.append(
            SaaSScenarioResult(
                label=label,
                new_monthly_churn=candidate_churn,
                new_ltv=new_ltv,
                ltv_change_abs=ltv_change_abs,
                ltv_change_pct=ltv_change_pct,
                beats_break_even=beats_break_even,
                steps=scenario_steps,
            )
        )

    all_steps = [*break_even_steps]
    for s in scenarios:
        all_steps.extend(s.steps)

    return SaaSBreakEvenResult(
        old_price=old_price,
        new_price=resolved_new_price,
        price_change_pct=resolved_price_change_pct,
        old_monthly_churn=old_monthly_churn,
        break_even_churn=break_even_churn,
        old_ltv=old_ltv,
        gross_margin_pct=gross_margin_pct,
        break_even_steps=break_even_steps,
        scenarios=scenarios,
        steps=all_steps,
    )
