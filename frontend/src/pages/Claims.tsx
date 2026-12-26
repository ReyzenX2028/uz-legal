import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Info,
  Loader2,
  MessageSquareQuote,
  Quote,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ClaimResponse } from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { LegalTextNotice } from "../components/LegalTextNotice";
import { PageHeader } from "../components/PageHeader";
import { Reveal } from "../components/Reveal";
import { Skeleton } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";

function errorText(err: unknown, networkText: string): string {
  if (err instanceof ApiError && err.code === "network") return networkText;
  if (err instanceof Error) return err.message;
  return networkText;
}

export function ClaimsPage() {
  const { t, dict } = useLanguage();
  const { toast } = useToast();
  const [claim, setClaim] = useState("");
  const [result, setResult] = useState<ClaimResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState("");

  const check = useCallback(
    async (raw: string) => {
      const cleaned = raw.trim();
      if (cleaned.length === 0) {
        toast(t("claims.errorEmpty"), "error");
        return;
      }
      if (cleaned.length < 5) {
        toast(t("claims.errorShort"), "error");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const data = await api.checkClaim(cleaned);
        setResult(data);
        setLastSubmitted(cleaned);
        setClaim(cleaned);
      } catch (err) {
        const message = errorText(err, t("api.network"));
        setError(message);
        toast(message, "error");
      } finally {
        setLoading(false);
      }
    },
    [t, toast],
  );

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    void check(claim);
  }

  return (
    <div>
      <PageHeader
        kicker={t("claims.kicker")}
        title={t("claims.title")}
        subtitle={t("claims.subtitle")}
        icon={<ShieldCheck size={17} />}
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 space-y-6">
          {/* Form */}
          <Reveal>
            <form onSubmit={onSubmit} className="card p-5 sm:p-6">
              <label
                htmlFor="claim-input"
                className="mb-2 block font-display text-sm font-bold text-ink"
              >
                {t("claims.yourClaim")}
              </label>
              <textarea
                id="claim-input"
                value={claim}
                onChange={(e) => setClaim(e.target.value)}
                rows={3}
                maxLength={1000}
                placeholder={t("claims.placeholder")}
                className="input min-h-[96px] resize-y leading-relaxed"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-faint">{claim.trim().length} / 1000</span>
                <button
                  type="submit"
                  disabled={loading || claim.trim().length === 0}
                  className="btn-gold"
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      {t("claims.checking")}
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={16} />
                      {t("claims.submit")}
                    </>
                  )}
                </button>
              </div>
            </form>
          </Reveal>

          {/* Loading */}
          {loading ? (
            <div className="card space-y-4 p-6" role="status" aria-live="polite">
              <div className="flex items-center gap-3 text-sm text-muted">
                <Loader2 size={17} className="animate-spin text-gold" />
                {t("claims.checking")}
              </div>
              <Skeleton className="h-9 w-72 rounded-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
              <div className="grid gap-4 md:grid-cols-2">
                <Skeleton className="h-40 w-full rounded-2xl" />
                <Skeleton className="h-40 w-full rounded-2xl" />
              </div>
            </div>
          ) : null}

          {/* Error */}
          {!loading && error ? (
            <ErrorState message={error} onRetry={() => void check(lastSubmitted || claim)} />
          ) : null}

          {/* Result */}
          {!loading && result ? (
            <Reveal>
              <section className="card overflow-hidden" aria-labelledby="claim-result-title">
                <header className="relative overflow-hidden border-b border-line bg-surface-2/40 p-5 sm:p-6">
                  <div className="hero-glow pointer-events-none absolute -right-16 -top-20 h-56 w-56" aria-hidden="true" />
                  <div className="relative flex flex-wrap items-center justify-between gap-3">
                    <h2
                      id="claim-result-title"
                      className="flex items-center gap-2 font-display text-lg font-bold text-ink"
                    >
                      <MessageSquareQuote size={19} className="text-gold" />
                      {t("claims.resultTitle")}
                    </h2>
                    <StatusBadge
                      status={result.overall_status}
                      label={t(`claims.overall.${result.overall_status}`)}
                      size="lg"
                    />
                  </div>
                  <blockquote className="relative mt-4 rounded-xl border border-line bg-surface px-4 py-3">
                    <Quote size={15} className="mb-1 text-gold/50" aria-hidden="true" />
                    <p className="text-[15px] font-medium leading-relaxed text-ink">«{result.claim}»</p>
                  </blockquote>
                  <p className="relative mt-3 text-sm leading-relaxed text-muted">{result.summary}</p>
                  <p className="relative mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-faint">
                    <Info size={13} className="mt-0.5 shrink-0 text-gold" />
                    {t(`claims.overallHint.${result.overall_status}`)}
                  </p>
                </header>

                <div className="p-5 sm:p-6">
                  <h3 className="kicker mb-3">{t("claims.resultsTitle")}</h3>
                  <div className="grid items-start gap-4 lg:grid-cols-2">
                    {result.results.map((item) => (
                      <article
                        key={item.law_id}
                        className="flex h-full flex-col rounded-2xl border border-line bg-surface-2/40 p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="rounded-lg border border-gold/25 bg-gold-soft px-2 py-0.5 text-[11px] font-bold tracking-wide text-gold-strong">
                              {item.law_number}
                            </span>
                            <span className="truncate text-sm font-semibold text-ink">
                              {item.law_short_title}
                            </span>
                          </div>
                          <StatusBadge
                            status={item.status}
                            label={t(`claims.overall.${item.status}`)}
                            size="sm"
                          />
                        </div>

                        <div className="mt-4">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">
                            {t("claims.reasoning")}
                          </p>
                          <p className="mt-1.5 text-sm leading-relaxed text-ink">{item.reasoning}</p>
                        </div>

                        <div className="mt-4 flex-1">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">
                            {t("claims.norm")}
                          </p>
                          {item.reference ? (
                            <div className="mt-2 rounded-xl border border-gold/25 bg-surface p-4">
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold-strong">
                                  <BookOpen size={13} />
                                  {t("common.article")} {item.reference.article_number}.{" "}
                                  {item.reference.article_title}
                                </span>
                                <Link
                                  to={`/articles/${item.reference.article_id}`}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-gold-strong transition hover:underline"
                                >
                                  {t("common.openArticle")}
                                  <ArrowRight size={13} />
                                </Link>
                              </div>
                              <blockquote className="whitespace-pre-line font-serif text-[15px] leading-relaxed text-ink">
                                «{item.reference.quote}»
                              </blockquote>
                              <p className="mt-2 text-[11px] text-faint">
                                {t("common.chapter")}: {item.reference.chapter_title}
                              </p>
                            </div>
                          ) : (
                            <p className="mt-2 rounded-xl border border-dashed border-line px-4 py-4 text-sm text-muted">
                              {t("claims.noReference")}
                            </p>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                  <p className="mt-5 border-t border-line pt-4 text-[11.5px] leading-relaxed text-faint">
                    {result.disclaimer}
                  </p>
                </div>
              </section>
            </Reveal>
          ) : null}

          {/* Empty state */}
          {!loading && !error && !result ? (
            <Reveal>
              <div className="card flex flex-col items-center px-6 py-10 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gold-soft text-gold">
                  <CheckCircle2 size={26} />
                </span>
                <h2 className="mt-4 font-display text-lg font-bold text-ink">
                  {t("claims.emptyTitle")}
                </h2>
                <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
                  {t("claims.emptyText")}
                </p>
              </div>
            </Reveal>
          ) : null}
        </div>

        {/* Aside */}
        <aside className="space-y-4 xl:sticky xl:top-24">
          <div className="card p-5">
            <div className="mb-3 flex items-center gap-2 text-gold">
              <ShieldCheck size={16} />
              <span className="kicker">{t("claims.examplesTitle")}</span>
            </div>
            <p className="mb-3 text-[13px] leading-relaxed text-muted">
              {t("claims.examplesSubtitle")}
            </p>
            <div className="flex flex-col gap-2">
              {dict.claims.examples.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setClaim(example);
                    void check(example);
                  }}
                  className="flex items-start justify-between gap-2.5 rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-left text-[13px] font-medium leading-snug text-ink transition hover:border-gold/50 hover:bg-surface-2 disabled:opacity-60"
                >
                  <span>{example}</span>
                  <ArrowRight size={14} className="mt-0.5 shrink-0 text-gold" />
                </button>
              ))}
            </div>
          </div>

          <div className="card p-5">
            <div className="mb-2 flex items-center gap-2 text-gold">
              <Info size={16} />
              <span className="kicker">{t("claims.howTitle")}</span>
            </div>
            <p className="text-[13px] leading-relaxed text-muted">{t("claims.howText")}</p>
          </div>

          <LegalTextNotice />
        </aside>
      </div>
    </div>
  );
}
