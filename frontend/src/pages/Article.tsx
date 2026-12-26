import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Copy,
  FileText,
  Info,
  MessageSquareText,
  Scale,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ArticleOut } from "../api/types";
import { CopyTextDialog } from "../components/CopyTextDialog";
import { ErrorState } from "../components/ErrorState";
import { LegalTextNotice } from "../components/LegalTextNotice";
import { Reveal } from "../components/Reveal";
import { Skeleton } from "../components/Skeleton";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { copyToClipboard } from "../lib/clipboard";

export function ArticlePage() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const { id } = useParams();
  const articleId = Number(id);
  const [article, setArticle] = useState<ArticleOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [manualText, setManualText] = useState<string | null>(null);
  const closeManual = useCallback(() => setManualText(null), []);

  const load = useCallback(async () => {
    if (!Number.isFinite(articleId) || articleId <= 0) {
      setError(t("article.notFound"));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setArticle(await api.article(articleId));
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === "network"
          ? t("api.network")
          : err instanceof Error
            ? err.message
            : t("api.generic"),
      );
    } finally {
      setLoading(false);
    }
  }, [articleId, t]);

  useEffect(() => {
    setCopied(false);
    setArticle(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId]);

  async function onCopy() {
    if (!article) return;
    const payload = `${t("article.articleLabel")} ${article.article_number}. ${article.title}\n\n${article.text}\n\n${article.law_short_title} (${article.law_number})`;
    const ok = await copyToClipboard(payload);
    if (ok) {
      setCopied(true);
      toast(t("article.copied"), "success");
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      // The embedded browser may block clipboard writes; let the user copy manually.
      setManualText(payload);
    }
  }

  if (loading && !article) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-44" />
        <div className="card p-7">
          <Skeleton className="mb-4 h-5 w-28 rounded-full" />
          <Skeleton className="mb-3 h-9 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
        </div>
        <div className="card space-y-3 p-7">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className={`h-4 ${i === 5 ? "w-2/3" : "w-full"}`} />
          ))}
        </div>
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="space-y-5">
        <Link to="/laws" className="btn-quiet -ml-2">
          <ArrowLeft size={16} />
          {t("law.back")}
        </Link>
        <ErrorState message={error ?? t("article.notFound")} onRetry={() => void load()} />
      </div>
    );
  }

  const paragraphs = article.paragraphs.filter((p) => p.trim().length > 0);

  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap items-center gap-1.5 text-sm text-muted" aria-label="breadcrumb">
        <Link to="/laws" className="btn-quiet -ml-2 h-9 px-3 py-1.5">
          <ArrowLeft size={15} />
          {t("article.backLaw")}
        </Link>
        <span className="text-faint">/</span>
        <Link
          to={`/laws/${article.law_id}`}
          className="truncate rounded-lg px-2 py-1 transition hover:bg-surface-2 hover:text-ink"
        >
          {article.law_short_title}
        </Link>
        <span className="text-faint">/</span>
        <span className="text-faint">
          {t("article.articleLabel")} {article.article_number}
        </span>
      </nav>

      <Reveal>
        <header className="card relative overflow-hidden p-6 sm:p-8">
          <div className="hero-glow pointer-events-none absolute -right-24 -top-28 h-72 w-72" aria-hidden="true" />
          <div className="relative flex flex-wrap items-center gap-2">
            <Link
              to={`/laws/${article.law_id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold/25 bg-gold-soft px-2.5 py-1 text-xs font-bold tracking-wide text-gold-strong transition hover:border-gold/50"
            >
              <Scale size={13} />
              {article.law_number}
            </Link>
            <span className="badge border border-line bg-surface-2 text-muted">
              <BookOpen size={12} />
              {article.law_short_title}
            </span>
            <span className="badge border border-warning/30 bg-warning-soft text-warning">
              <AlertTriangle size={12} />
              {t("status.unconfirmed")}
            </span>
          </div>

          <p className="relative mt-5 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
            {t("article.articleLabel")} {article.article_number}
          </p>
          <h1 className="relative mt-1.5 max-w-4xl text-balance font-display text-3xl font-extrabold leading-tight text-ink sm:text-4xl">
            {article.title}
          </h1>
          <p className="relative mt-3 text-sm text-muted">
            {t("article.chapterLabel")} {article.chapter_number}. {article.chapter_title}
          </p>
        </header>
      </Reveal>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Norm text */}
        <Reveal delay={0.05}>
          <article className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-2/40 px-5 py-3.5 sm:px-7">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
                <FileText size={16} className="text-gold" />
                {t("article.articleLabel")} {article.article_number}. {article.title}
              </span>
              <button type="button" onClick={() => void onCopy()} className="btn-ghost h-9 px-3 py-1.5 text-xs">
                {copied ? <span className="text-success">✓</span> : <Copy size={14} />}
                {copied ? t("common.copied") : t("article.copyText")}
              </button>
            </div>

            <div className="px-5 py-6 sm:px-8 sm:py-8">
              <LegalTextNotice className="mb-6" />
              <div className="prose-law font-serif">
                {paragraphs.map((paragraph, index) => (
                  <p key={index} className="mb-4 whitespace-pre-line last:mb-0">
                    {paragraph}
                  </p>
                ))}
              </div>
            </div>

            <footer className="flex flex-col gap-3 border-t border-line bg-surface-2/30 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div className="min-w-0 text-xs text-faint">
                <span className="font-mono">{article.source_file}</span>
                <span className="mx-1.5">·</span>
                <span>
                  {t("article.revisionDate")}: {article.revision_date ?? t("article.revisionNotConfirmed")}
                </span>
              </div>
              <Link
                to="/assistant"
                state={{ draft: article.title }}
                className="btn-ghost h-9 w-fit px-3 py-1.5 text-xs"
              >
                <MessageSquareText size={14} />
                {t("article.askAssistant")}
              </Link>
            </footer>
          </article>
        </Reveal>

        {/* Meta sidebar */}
        <aside className="space-y-4 xl:sticky xl:top-24">
          <div className="card space-y-4 p-5 text-sm">
            <div>
              <h2 className="mb-1.5 flex items-center gap-2 font-display text-sm font-bold text-ink">
                <AlertTriangle size={15} className="text-warning" />
                {t("article.revisionTitle")}
              </h2>
              <p className="text-[13px] leading-relaxed text-muted">{article.revision_note}</p>
            </div>
            <div className="border-t border-line pt-4">
              <h2 className="mb-1.5 flex items-center gap-2 font-display text-sm font-bold text-ink">
                <FileText size={15} className="text-gold" />
                {t("article.sourceTitle")}
              </h2>
              <p className="text-[13px] leading-relaxed text-muted">
                {article.law_title} ({article.law_number})
              </p>
              <p className="mt-1.5 break-all font-mono text-[11px] text-faint">{article.source_file}</p>
            </div>
            {article.source_note ? (
              <div className="border-t border-line pt-4">
                <h2 className="mb-1.5 flex items-center gap-2 font-display text-sm font-bold text-ink">
                  <Info size={15} className="text-gold" />
                  {t("article.sourceNoteTitle")}
                </h2>
                <p className="text-[13px] leading-relaxed text-muted">{article.source_note}</p>
              </div>
            ) : null}
          </div>
        </aside>
      </div>

      {/* Prev / next */}
      <nav className="grid gap-4 sm:grid-cols-2" aria-label="pagination">
        {article.prev_article ? (
          <Link
            to={`/articles/${article.prev_article.id}`}
            className="card card-hover group flex items-center gap-4 p-5"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 text-muted transition group-hover:border-gold/50 group-hover:text-gold">
              <ArrowLeft size={18} />
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-faint">
                {t("article.prev")}
              </span>
              <span className="mt-0.5 block truncate text-sm font-semibold text-ink">
                {t("article.articleLabel")} {article.prev_article.article_number}.{" "}
                {article.prev_article.title}
              </span>
            </span>
          </Link>
        ) : (
          <div aria-hidden="true" className="hidden sm:block" />
        )}
        {article.next_article ? (
          <Link
            to={`/articles/${article.next_article.id}`}
            className="card card-hover group flex items-center justify-end gap-4 p-5 text-right"
          >
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-faint">
                {t("article.next")}
              </span>
              <span className="mt-0.5 block truncate text-sm font-semibold text-ink">
                {t("article.articleLabel")} {article.next_article.article_number}.{" "}
                {article.next_article.title}
              </span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 text-muted transition group-hover:border-gold/50 group-hover:text-gold">
              <ArrowRight size={18} />
            </span>
          </Link>
        ) : null}
      </nav>

      {manualText ? <CopyTextDialog text={manualText} onClose={closeManual} /> : null}
    </div>
  );
}
