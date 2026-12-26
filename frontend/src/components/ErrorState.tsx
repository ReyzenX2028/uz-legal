import { AlertTriangle, RotateCcw } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
  title?: string;
}

export function ErrorState({ message, onRetry, title }: ErrorStateProps) {
  const { t } = useLanguage();
  return (
    <div
      role="alert"
      className="card flex flex-col items-start gap-4 border-danger/30 bg-danger-soft p-6 sm:flex-row sm:items-center"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-danger-soft text-danger">
        <AlertTriangle size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">{title ?? t("common.errorTitle")}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">{message}</p>
      </div>
      {onRetry ? (
        <button type="button" className="btn-ghost shrink-0" onClick={onRetry}>
          <RotateCcw size={16} />
          {t("common.retry")}
        </button>
      ) : null}
    </div>
  );
}
