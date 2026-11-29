import { Fragment } from "react";

export type ReserveWizardStep = 1 | 2 | 3 | 4 | 5;

const STEPS: { step: ReserveWizardStep; label: string }[] = [
  { step: 1, label: "メニュー" },
  { step: 2, label: "日付" },
  { step: 3, label: "時間" },
  { step: 4, label: "お名前" },
  { step: 5, label: "完了" }
];

type Props = {
  current: ReserveWizardStep;
  /** 到達済みの最大ステップ（これより先へは進めない） */
  maxReachable: ReserveWizardStep;
  onGoToStep?: (step: ReserveWizardStep) => void;
};

function StepConnector({ active }: { active: boolean }) {
  return (
    <li
      className="flex h-7 w-4 shrink-0 items-center sm:h-8 sm:w-6"
      aria-hidden
    >
      <div
        className={[
          "h-0.5 w-full",
          active ? "bg-slate-900" : "bg-slate-200"
        ].join(" ")}
      />
    </li>
  );
}

export function ReserveWizardStepIndicator({ current, maxReachable, onGoToStep }: Props) {
  return (
    <nav aria-label="予約の進捗" className="rounded-xl bg-white p-3 shadow-sm sm:p-4">
      <ol className="mx-auto flex max-w-md items-start justify-center">
        {STEPS.map(({ step, label }, index) => {
          const done = step < current;
          const active = step === current;
          const reachable = step <= maxReachable;
          const canNavigate = reachable && step < current && onGoToStep;
          const connectorActive = step <= current;

          return (
            <Fragment key={step}>
              {index > 0 ? <StepConnector active={connectorActive} /> : null}
              <li className="flex w-[3.25rem] shrink-0 flex-col items-center gap-1 sm:w-[3.75rem]">
                {canNavigate ? (
                  <button
                    type="button"
                    onClick={() => onGoToStep(step)}
                    className={[
                      "flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold transition sm:h-8 sm:w-8 sm:text-sm",
                      done ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-700"
                    ].join(" ")}
                  >
                    {step}
                  </button>
                ) : (
                  <span
                    className={[
                      "flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold sm:h-8 sm:w-8 sm:text-sm",
                      active
                        ? "bg-slate-900 text-white ring-2 ring-slate-900 ring-offset-2"
                        : done
                          ? "bg-slate-900 text-white"
                          : reachable
                            ? "bg-slate-200 text-slate-700"
                            : "bg-slate-100 text-slate-400"
                    ].join(" ")}
                    aria-current={active ? "step" : undefined}
                  >
                    {step}
                  </span>
                )}
                <span
                  className={[
                    "w-full truncate text-center text-[9px] font-bold sm:text-[10px]",
                    active ? "text-slate-900" : "text-slate-500"
                  ].join(" ")}
                >
                  {label}
                </span>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
