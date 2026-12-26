import { AlertTriangle, ArrowRight, BookOpen, CalendarDays, FileText, Gavel, ListChecks, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import type { LawSummary } from "../api/types";
import { useLanguage } from "../context/LanguageContext";

interface LawCardProps {
  law: LawSummary;
  detailed?: boolean;
  index?: number;
}

export function LawCard({ law, detailed = false, index = 0 }: LawCardProps) {
  const { t } = useLanguage();
  return (
    <article className="card card-hover relative flex flex-col overflow-hidden p-6">
      <div
        className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-gold-soft blur-2xl"
        aria-hidden="true"
      />
      <div className="relative flex items-start justify-between gap-3">
        <span
          className={[
            "flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-gold",
            index === 0
              ? "bg-gradient-to-br from-[#382078] via-gold to-[#8B7BFF]"
              : "bg-gradient-to-br from-[#0EA5E9] via-sky to-gold",
          ].join(" ")}
        >
          {index === 0 ? <Gavel size={22} /> : <ShieldAlert size={22} />}
        </span>
        <span className="badge border border-warning/30 bg-warning-soft text-warning">
          <AlertTriangle size={12} />
          {t("status.unconfirmed")}
        </span>
      </div>

      <div className="relative mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg border border-gold/25 bg-gold-soft px-2.5 py-1 text-xs font-bold tracking-wide text-gold-strong">
            {law.law_number}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-faint">
            <CalendarDays size={13} />
            {t("laws.adopted")}: {law.adoption_date_text}
          </span>
        </div>
        <h3 className="mt-3 text-balance font-display text-xl font-bold leading-snug text-ink">
          {law.title}
        </h3>
      </div>

      <dl className="relative mt-5 grid grid-cols-3 gap-2 text-center">
        <div className="flex flex-col-reverse rounded-xl border border-line bg-surface-2/60 px-2 py-3">
          <dt className="mt-1 text-[11px] text-faint">{t("laws.chapters")}</dt>
          <dd className="font-display text-xl font-extrabold text-ink">{law.chapter_count}</dd>
        </div>
        <div className="flex flex-col-reverse rounded-xl border border-line bg-surface-2/60 px-2 py-3">
          <dt className="mt-1 text-[11px] text-faint">{t("laws.articles")}</dt>
          <dd className="font-display text-xl font-extrabold text-ink">{law.article_count}</dd>
        </div>
        <div className="flex flex-col-reverse rounded-xl border border-line bg-surface-2/60 px-2 py-3">
          <dt className="mt-1 text-[11px] text-faint">{t("laws.questions")}</dt>
          <dd className="font-display text-xl font-extrabold text-ink">{law.question_count}</dd>
        </div>
      </dl>

      {detailed ? (
        <div className="relative mt-5 space-y-3 text-sm">
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-faint">
              <ShieldAlert size={13} /> {t("laws.gapsTitle")}
            </p>
            <ul className="space-y-1.5">
              {law.content_gaps.map((gap) => (
                <li key={gap} className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] leading-snug text-ink">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" />
                  <span>{gap}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-faint">
              {t("laws.completenessTitle")}
            </p>
            <p className="text-[13px] leading-relaxed text-muted">{law.completeness_note}</p>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-faint">
              {t("laws.revisionTitle")}
            </p>
            <p className="text-[13px] leading-relaxed text-muted">{law.revision_note}</p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
              <FileText size={13} /> {t("laws.sourceTitle")}: {law.source_file}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{law.source_type}</p>
            <p className="mt-2 break-all font-mono text-[11px] text-faint">
              {t("laws.hashLabel")}: {law.source_sha256}
            </p>
          </div>
        </div>
      ) : (
        <p className="relative mt-4 line-clamp-2 text-[13px] leading-relaxed text-muted">
          {law.source_note}
        </p>
      )}

      <div className="relative mt-5 flex items-center justify-between gap-3 pt-1">
        <Link to={`/laws/${law.id}`} className="btn-gold flex-1 sm:flex-none">
          <BookOpen size={16} />
          {t("laws.open")}
          <ArrowRight size={15} />
        </Link>
        {!detailed ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-faint">
            <ListChecks size={14} />
            {law.question_count} {t("common.questionsShort")}
          </span>
        ) : null}
      </div>
    </article>
  );
}
