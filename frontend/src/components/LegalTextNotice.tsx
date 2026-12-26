import { Info } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

/** Explains that legal texts are shown in the Russian original. */
export function LegalTextNotice({ className = "" }: { className?: string }) {
  const { t } = useLanguage();
  return (
    <p
      className={`flex items-start gap-2 rounded-xl border border-line bg-surface-2/60 px-3.5 py-2.5 text-xs leading-relaxed text-muted ${className}`}
    >
      <Info size={15} className="mt-0.5 shrink-0 text-gold" />
      <span>{t("legalNotice.originalRu")}</span>
    </p>
  );
}
