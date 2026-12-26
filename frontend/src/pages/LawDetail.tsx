import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  FileText,
  Filter,
  Info,
  Search,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { LawDetail } from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { LegalTextNotice } from "../components/LegalTextNotice";
import { Reveal } from "../components/Reveal";
import { Skeleton, SkeletonList } from "../components/Skeleton";
import { useLanguage } from "../context/LanguageContext";

export function LawDetailPage() {
  const { t } = useLanguage();
  const { id } = useParams();
  const lawId = Number(id);
  const [law, setLaw] = useState<LawDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  const load = useCallback(async () => {
    if (!Number.isFinite(lawId) || lawId <= 0) {
      setError(t("law.notFound"));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setLaw(await api.law(lawId));
    } catch (err) {
      setError(err instanceof ApiError && err.code === "network" ? t("api.network") : err instanceof Error ? err.message : t("api.generic"));
    } finally {
      setLoading(false);
    }
  }, [lawId, t]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lawId]);

  const filteredChapters = useMemo(() => {
    if (!law) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return law.chapters.map((chapter) => ({ chapter, articles: chapter.articles }));
    return law.chapters
      .map((chapter) => ({
        chapter,
        articles: chapter.articles.filter(
          (a) => a.article_number.toLowerCase().includes(q) || a.title.toLowerCase().includes(q),
        ),
      }))
      .filter((item) => item.articles.length > 0);
  }, [law, filter]);

  if (loading && !law) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-5 w-40" />
        <div className="card p-7">
          <Skeleton className="mb-4 h-6 w-28 rounded-full" />
          <Skeleton className="mb-3 h-9 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <SkeletonList rows={3} />
      </div>
    );
  }

  if (error || !law) {
    return (
      <div className="space-y-5">
        <Link to="/laws" className="btn-quiet -ml-2">
          <ArrowLeft size={16} />
          {t("law.back")}
        </Link>
        <ErrorState message={error ?? t("law.notFound")} onRetry={() => void load()} />
      </div>
    );
  }

  const totalFound = filteredChapters.reduce((sum, item) => sum + item.articles.length, 0);

  return (
    <div className="space-y-6">
      <Link to="/laws" className="btn-quiet -ml-2">
        <ArrowLeft size={16} />
        {t("law.back")}
      </Link>

      {/* Law header */}
      <Reveal>
        <section className="card relative overflow-hidden p-6 sm:p-8">
          <div className="hero-glow pointer-events-none absolute -right-20 -top-24 h-72 w-72" aria-hidden="true" />
          <div className="relative flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-gold/25 bg-gold-soft px-2.5 py-1 text-xs font-bold tracking-wide text-gold-strong">
              {law.law_number}
            </span>
            <span className="badge border border-warning/30 bg-warning-soft text-warning">
              <AlertTriangle size={12} />
              {t("status.unconfirmed")}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-faint">
              <CalendarDays size={13} />
              {t("laws.adopted")}: {law.adoption_date_text}
            </span>
          </div>
          <h1 className="relative mt-4 max-w-4xl text-balance font-display text-3xl font-extrabold leading-tight text-ink sm:text-4xl">
            {law.title}
          </h1>
          <div className="relative mt-6 grid max-w-xl grid-cols-3 gap-3">
            <div className="flex flex-col-reverse rounded-xl border border-line bg-surface-2/60 px-4 py-3">
              <dt className="mt-1 text-xs text-faint">{t("laws.chapters")}</dt>
              <dd className="font-display text-2xl font-extrabold text-ink">{law.chapter_count}</dd>
            </div>
            <div className="flex flex-col-reverse rounded-xl border border-line bg-surface-2/60 px-4 py-3">
              <dt className="mt-1 text-xs text-faint">{t("laws.articles")}</dt>
              <dd className="font-display text-2xl font-extrabold text-ink">{law.article_count}</dd>
            </div>
            <div className="flex flex-col-reverse rounded-xl border border-line bg-surface-2/60 px-4 py-3">
              <dt className="mt-1 text-xs text-faint">{t("laws.questions")}</dt>
              <dd className="font-display text-2xl font-extrabold text-ink">{law.question_count}</dd>
            </div>
          </div>
        </section>
      </Reveal>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Chapters and articles */}
        <section aria-labelledby="chapters-title" className="min-w-0">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="chapters-title" className="font-display text-xl font-bold text-ink sm:text-2xl">
              {t("law.chaptersTitle")}
            </h2>
            <div className="relative w-full sm:w-80">
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="input h-11 py-2 pl-10 pr-9 text-sm"
                placeholder={t("law.filterPlaceholder")}
                aria-label={t("law.filterPlaceholder")}
              />
              {filter ? (
                <button
                  type="button"
                  onClick={() => setFilter("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-faint transition hover:text-ink"
                  aria-label={t("law.filterClear")}
                  title={t("law.filterClear")}
                >
                  <X size={15} />
                </button>
              ) : null}
            </div>
          </div>

          <LegalTextNotice className="mb-4" />

          {totalFound === 0 ? (
            <div className="card flex flex-col items-center gap-3 p-10 text-center">
              <Filter size={24} className="text-gold" />
              <p className="text-sm text-muted">{t("law.filterEmpty")}</p>
              <button type="button" className="btn-ghost" onClick={() => setFilter("")}>
                {t("law.filterClear")}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredChapters.map(({ chapter, articles }) => (
                <article key={chapter.id} className="card overflow-hidden">
                  <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-5 py-4">
                    <h3 className="min-w-0 font-display text-[15px] font-bold leading-snug text-ink">
                      <span className="mr-2 text-gold">
                        {t("common.chapter")} {chapter.number}.
                      </span>
                      <span className="uppercase tracking-wide">{chapter.title}</span>
                    </h3>
                    <span className="shrink-0 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-faint">
                      {articles.length} {t("law.articlesCount")}
                    </span>
                  </header>
                  <ul className="divide-y divide-line">
                    {articles.map((art) => (
                      <li key={art.id}>
                        <Link
                          to={`/articles/${art.id}`}
                          className="group flex items-center gap-4 px-5 py-3.5 transition hover:bg-gold-soft"
                        >
                          <span className="flex h-9 min-w-[2.75rem] shrink-0 items-center justify-center rounded-lg border border-gold/25 bg-gold-soft px-2 font-display text-sm font-bold text-gold-strong">
                            {art.article_number}
                          </span>
                          <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-ink">
                            {art.title}
                          </span>
                          <ArrowUpRight
                            size={16}
                            className="shrink-0 text-faint transition group-hover:text-gold"
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Meta */}
        <aside className="space-y-4 xl:sticky xl:top-24">
          <div className="card border-warning/30 bg-warning-soft p-5">
            <h2 className="mb-2.5 flex items-center gap-2 font-display text-sm font-bold text-ink">
              <AlertTriangle size={16} className="text-warning" />
              {t("law.gapsTitle")}
            </h2>
            <ul className="space-y-2">
              {law.content_gaps.map((gap) => (
                <li key={gap} className="flex gap-2 text-[13px] leading-snug text-ink">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                  <span>{gap}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card space-y-4 p-5 text-sm">
            <div>
              <h2 className="mb-1.5 flex items-center gap-2 font-display text-sm font-bold text-ink">
                <BookOpen size={15} className="text-gold" />
                {t("law.revisionTitle")}
              </h2>
              <p className="text-[13px] leading-relaxed text-muted">{law.revision_note}</p>
            </div>
            <div className="border-t border-line pt-4">
              <h2 className="mb-1.5 flex items-center gap-2 font-display text-sm font-bold text-ink">
                <Info size={15} className="text-gold" />
                {t("law.completenessTitle")}
              </h2>
              <p className="text-[13px] leading-relaxed text-muted">{law.completeness_note}</p>
            </div>
            <div className="border-t border-line pt-4">
              <h2 className="mb-1.5 flex items-center gap-2 font-display text-sm font-bold text-ink">
                <FileText size={15} className="text-gold" />
                {t("law.sourceTitle")}
              </h2>
              <p className="text-[13px] leading-relaxed text-muted">{law.source_type}</p>
              <p className="mt-1.5 break-all font-mono text-[11px] text-faint">
                {law.source_file} · {t("laws.hashLabel")}: {law.source_sha256}
              </p>
            </div>
            <div className="border-t border-line pt-4">
              <h2 className="mb-1.5 font-display text-sm font-bold text-ink">{t("law.sourceNoteTitle")}</h2>
              <p className="text-[13px] leading-relaxed text-muted">{law.source_note}</p>
            </div>
            <p className="border-t border-line pt-3 text-[11px] leading-relaxed text-faint">
              {t("law.metaNote")}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
