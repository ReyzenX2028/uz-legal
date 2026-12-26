import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useToast, type ToastKind } from "../context/ToastContext";
import { useLanguage } from "../context/LanguageContext";

const ICONS: Record<ToastKind, typeof Info> = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
};

const COLORS: Record<ToastKind, string> = {
  success: "border-success/40 text-success bg-success-soft",
  error: "border-danger/40 text-danger bg-danger-soft",
  info: "border-gold/40 text-gold bg-gold-soft",
};

export function ToastHost() {
  const { toasts, dismiss } = useToast();
  const { t } = useLanguage();

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[80] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-6 sm:items-end"
      aria-live="polite"
      role="status"
    >
      <AnimatePresence initial={false}>
        {toasts.map((item) => {
          const Icon = ICONS[item.kind];
          return (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.22 }}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-line bg-surface p-3.5 pr-2.5 shadow-card-hover"
            >
              <span
                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${COLORS[item.kind]}`}
              >
                <Icon size={16} />
              </span>
              <p className="min-w-0 flex-1 pt-1 text-sm leading-snug text-ink">{item.message}</p>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-ink"
                aria-label={t("common.close")}
              >
                <X size={15} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
