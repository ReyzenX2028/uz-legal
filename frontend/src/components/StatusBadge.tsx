import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

export type VerdictStatus = "supported" | "contradicted" | "insufficient";

interface StatusBadgeProps {
  status: VerdictStatus;
  label?: string;
  size?: "sm" | "md" | "lg";
}

const STYLES: Record<VerdictStatus, string> = {
  supported: "border-success/35 bg-success-soft text-success",
  contradicted: "border-danger/35 bg-danger-soft text-danger",
  insufficient: "border-warning/35 bg-warning-soft text-warning",
};

const ICONS: Record<VerdictStatus, typeof CheckCircle2> = {
  supported: CheckCircle2,
  contradicted: XCircle,
  insufficient: AlertTriangle,
};

export function StatusBadge({ status, label, size = "md" }: StatusBadgeProps) {
  const { t } = useLanguage();
  const Icon = ICONS[status];
  const sizing =
    size === "lg"
      ? "gap-2 px-4 py-2 text-xs sm:text-sm"
      : size === "sm"
        ? "gap-1.5 px-2.5 py-1 text-[11px]"
        : "gap-1.5 px-3 py-1.5 text-xs";
  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold leading-none ${STYLES[status]} ${sizing}`}
    >
      <Icon size={size === "lg" ? 17 : 14} />
      <span className="whitespace-nowrap">{label ?? t(`status.${status}`)}</span>
    </span>
  );
}
