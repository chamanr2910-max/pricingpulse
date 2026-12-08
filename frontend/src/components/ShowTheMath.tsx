import { useState } from "react";
import { Calculator, ChevronDown, ChevronUp } from "lucide-react";
import type { FormulaStep } from "../types/pricing";

interface ShowTheMathProps {
  title?: string;
  steps: FormulaStep[];
  breakdowns?: string[];
  defaultOpen?: boolean;
}

export function ShowTheMath({
  title = "Show the Math",
  steps,
  breakdowns,
  defaultOpen = false,
}: ShowTheMathProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left transition hover:bg-slate-50"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Calculator className="h-4 w-4" />
          </span>
          <div>
            <span className="text-sm font-semibold text-slate-900">{title}</span>
            <span className="ml-2 text-xs text-slate-500">
              Exact formulas &amp; substituted working ({steps.length} steps)
            </span>
          </div>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-500" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500" />
        )}
      </button>

      {open && (
        <div className="border-t border-slate-200 px-5 py-4">
          <div className="space-y-3">
            {steps.map((step, index) => (
              <div
                key={`${step.name}-${index}`}
                className="rounded-lg border border-slate-100 bg-slate-50/80 p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                    {index + 1}. {step.name}
                  </span>
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white tabular-nums">
                    = {step.result}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-slate-600">{step.formula}</p>
                <p className="mt-1 font-mono text-xs text-slate-800">
                  → {step.substituted}
                </p>
              </div>
            ))}
          </div>

          {breakdowns && breakdowns.length > 0 && (
            <details className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-xs font-medium text-slate-600 hover:text-slate-900">
                Raw API Formula Breakdown Strings ({breakdowns.length})
              </summary>
              <ul className="mt-2 space-y-1 font-mono text-[11px] text-slate-700">
                {breakdowns.map((line, i) => (
                  <li key={i} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
