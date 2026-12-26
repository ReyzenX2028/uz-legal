import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useLanguage } from "../context/LanguageContext";

interface CopyTextDialogProps {
  text: string;
  onClose: () => void;
}

/**
 * Fallback shown when the browser blocks programmatic clipboard access:
 * the text is pre-selected so the user can copy it with Ctrl+C / ⌘+C.
 */
export function CopyTextDialog({ text, onClose }: CopyTextDialogProps) {
  const { t } = useLanguage();
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const area = areaRef.current;
    if (area) {
      area.focus();
      area.select();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="copy-dialog-title"
        className="card w-full max-w-xl p-6 shadow-card-hover"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="copy-dialog-title" className="font-display text-lg font-bold text-ink">
            {t("article.copyManualTitle")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-ink"
            aria-label={t("common.close")}
          >
            <X size={18} />
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t("article.copyManualText")}</p>
        <textarea
          ref={areaRef}
          readOnly
          value={text}
          rows={8}
          onFocus={(event) => event.currentTarget.select()}
          aria-label={t("article.copyManualTitle")}
          className="input mt-4 min-h-[170px] resize-y font-serif text-sm leading-relaxed"
        />
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className="btn-ghost">
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
