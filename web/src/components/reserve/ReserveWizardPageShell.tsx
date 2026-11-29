import {
  ReserveWizardStepIndicator,
  type ReserveWizardStep
} from "@/components/reserve/ReserveWizardStepIndicator";

type Props = {
  step: ReserveWizardStep;
  children: React.ReactNode;
};

/** 名前・完了など `/reserve` 以外の予約フロー画面用 */
export function ReserveWizardPageShell({ step, children }: Props) {
  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-md mx-auto space-y-6">
        <ReserveWizardStepIndicator current={step} maxReachable={step} />
        {children}
      </div>
    </div>
  );
}
