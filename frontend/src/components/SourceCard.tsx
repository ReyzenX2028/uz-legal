import { ArrowUpRight, BookOpen, Quote } from "lucide-react";
import { Link } from "react-router-dom";
import type { SourceRef } from "../api/types";
import { useLanguage } from "../context/LanguageContext";

interface SourceCardProps {
  source: SourceRef;
}

export function SourceCard({ source }: SourceCardProps) {
  const { t } = useLanguage();
  return (
    <article className="card overflow-hidden border-gold/25 bg-surface-2/50">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <span className="badge bg-gold-soft text-gold-strong">
          <BookOpen size={12} />
          {source.law_short_title} · {source.law_number}
        </span>
        <span className="badge border border-line bg-surface text-muted">
          {t("common.article")} {source.article_number}
        </span>
        <span className="min-w-0 flex-1 basis-40 truncate text-sm font-semibold text-ink">
          {source.article_title}
        </span>
        <Link
          to={`/articles/${source.article_id}`}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-gold-strong transition hover:bg-gold-soft"
        >
          <span>{t("common.openArticle")}</span>
          <ArrowUpRight size={14} />
        </Link>
      </div>
      <div className="relative px-4 py-3.5">
        <Quote size={16} className="absolute right-4 top-3.5 text-gold/30" aria-hidden="true" />
        <blockquote className="whitespace-pre-line pr-6 font-serif text-[15px] leading-relaxed text-ink">
          {source.quote}
        </blockquote>
        <div className="mt-2.5 text-[11px] text-faint">
          {t("common.chapter")} {source.chapter_number}. {source.chapter_title}
        </div>
      </div>
    </article>
  );
}
