# PricingPulse Project Rules

> **PricingPulse** — *"Before the price goes live, put it to the test."*

## Architecture & Stack
- **Backend:** Python 3.11 + FastAPI on port `8000`, SQLite (via SQLAlchemy), `pytest`.
- **Frontend:** React + TypeScript + Vite on port `5173`, Tailwind CSS, Recharts.

## Transparency Rule
- Never hide calculations behind a mystery score. Always return and display the exact formulas and step-by-step working.

## Core Formulas
- `New sales = Current sales * (New price / Current price) ** elasticity`
- `Revenue = Price * units_sold`
- `Contribution = (Price - Cost per unit) * units_sold - campaign_cost`
- `Price after discount = Original price * (1 - discount_pct)`
- `Break-even volume change = ((Old price - Cost) / (New price - Cost)) - 1`
- `Break-even elasticity = ln((Old price - Cost) / (New price - Cost)) / ln(New price / Old price)`
- `SaaS break-even churn = Old churn * (New price / Old price)`
