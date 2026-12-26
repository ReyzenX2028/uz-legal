import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  Clock,
  Filter,
  History,
  Loader2,
  Search,
  SearchX,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { LawSummary, SearchHistoryItem, SearchResponse } from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { PageHeader } from "../components/PageHeader";
import { Reveal } from "../components/Reveal";
import { SkeletonList } from "../components/Skeleton";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { formatDateTime } from "../lib/format";

interface Piece {
  text: string;
  hit: boolean;
}

function splitHighlight(text: string, terms: string[]): Piece[] {
  const alternatives = Array.from(new Set(terms.map((term) => term.trim())))
    .filter((term) => term.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (alternatives.length === 0) return [{ text, hit: false }];
  let pattern: RegExp;
  try {
    pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${alternatives.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  } catch {
    return [{ text, hit: false }];
  }
  const pieces = text.split(pattern);
  const result: Piece[] = [];
  pieces.forEach((piece, index) => {
    if (piece === "") return;
    result.push({ text: piece, hit: index % 2 === 1 });
  });
  return result.length > 0 ? result : [{ text, hit: false }];
}

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  const pieces = useMemo(() => splitHighlight(text, terms), [text, terms]);
  return (
    <>
      {pieces.map((piece, index) =>
        piece.hit ? (
          <mark key={index} className="hit">
            {piece.text}
          </mark>
        ) : (
          <span key={index}>{piece.text}</span>
        ),
      )}
    </>
  );
}

function errorText(err: unknown, networkText: string): string {
  if (err instanceof ApiError && err.code === "network") return networkText;
  if (err instanceof Error) return err.message;
  return networkText;
}

export function SearchPage() {
  const { t, dict, lang } = useLanguage();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const lawParam = searchParams.get("law");
  const lawFilter = lawParam && /^\d+$/.test(lawParam) ? Number(lawParam) : undefined;

  const [input, setInput] = useState(q);
  const [laws, setLaws] = useState<LawSummary[]>([]);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [history, setHistory] = useState<SearchHistoryItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const requestId = useRef(0);

  const loadHistory = useCallback(async () => {
    try {
      const items = await api.searchHistory(10);
      setHistory(items);
    } catch {
      setHistory((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .laws()
      .then((items) => {
        if (!cancelled) setLaws(items);
      })
      .catch(() => {
        if (!cancelled) setLaws([]);
      });
    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [loadHistory]);

  useEffect(() => {
    setInput(q);
    const id = ++requestId.current;
    if (!q) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .search(q, 30, lawFilter)
      .then((response) => {
        if (requestId.current !== id) return;
        setData(response);
        setLoading(false);
        void loadHistory();
      })
      .catch((err: unknown) => {
        if (requestId.current !== id) return;
        setError(errorText(err, t("api.network")));
        setData(null);
        setLoading(false);
      });
  }, [q, lawFilter, loadHistory, t, reloadTick]);

  const applyParams = useCallback(
    (nextQ: string, nextLaw: number | undefined) => {
      const next: Record<string, string> = { q: nextQ };
      if (nextLaw) next.law = String(nextLaw);
      setSearchParams(next);
    },
    [setSearchParams],
  );

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = input.trim();
    if (!cleaned) {
      toast(t("search.errorEmpty"), "error");
      return;
    }
    if (cleaned === q) {
      // Same query and filter submitted again: re-run explicitly.
      setReloadTick((value) => value + 1);
      return;
    }
    applyParams(cleaned, lawFilter);
  }

  function onFilterChange(value: string) {
    const nextLaw = value === "" ? undefined : Number(value);
    if (q) applyParams(q, nextLaw);
    else {
      const next: Record<string, string> = {};
      if (nextLaw) next.law = String(nextLaw);
      setSearchParams(next);
    }
  }

  function pickExample(example: string) {
    setInput(example);
    applyParams(example, lawFilter);
  }

  function pickHistoryItem(item: SearchHistoryItem) {
    setInput(item.query);
    applyParams(item.query, lawFilter);
  }

  async function onClearHistory() {
    setClearing(true);
    try {
      await api.clearSearchHistory();
      setHistory([]);
      setConfirmClear(false);
      toast(t("search.cleared"), "success");
    } catch (err) {
      toast(errorText(err, t("api.network")), "error");
    } finally {
      setClearing(false);
    }
  }

  return (
    <div>
      <PageHeader
        kicker={t("search.kicker")}
        title={t("search.title")}
        subtitle={t("search.subtitle")}
        icon={<Search size={17} />}
      />

      {/* Search form */}
      <Reveal className="mb-6">
        <form onSubmit={onSubmit} className="card p-4 sm:p-5" role="search">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search
                size={18}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-faint"
              />
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                type="search"
                maxLength={200}
                className="input h-[50px] pl-11 pr-10"
                placeholder={t("search.placeholder")}
                aria-label={t("search.title")}
              />
              {input ? (
                <button
                  type="button"
                  onClick={() => setInput("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-faint transition hover:bg-surface-2 hover:text-ink"
                  aria-label={t("law.filterClear")}
                >
                  <X size={15} />
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative">
                <Filter
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint"
                />
                <select
                  value={lawFilter ? String(lawFilter) : ""}
                  onChange={(e) => onFilterChange(e.target.value)}
                  aria-label={t("search.filterLabel")}
                  className="input h-[50px] cursor-pointer appearance-none py-2 pl-9 pr-9 text-sm"
                >
                  <option value="">{t("search.filterAll")}</option>
                  {laws.map((law) => (
                    <option key={law.id} value={String(law.id)}>
                      {law.short_title}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={15}
                  className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-faint"
                />
              </div>
              <button type="submit" className="btn-gold h-[50px] px-6">
                <Search size={16} />
                {t("search.submit")}
              </button>
            </div>
          </div>
        </form>
      </Reveal>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
        {/* Results */}
        <div className="min-w-0">
          {loading ? (
            <div className="space-y-4" role="status" aria-live="polite">
              <p className="flex items-center gap-2 text-sm text-muted">
                <Loader2 size={16} className="animate-spin text-gold" />
                {t("search.searching")}
              </p>
              <SkeletonList rows={3} />
            </div>
          ) : error ? (
            <ErrorState message={error} onRetry={() => setReloadTick((value) => value + 1)} />
          ) : !q ? (
            <div className="card flex flex-col items-center px-6 py-12 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gold-soft text-gold">
                <Search size={26} />
              </span>
              <h2 className="mt-4 font-display text-xl font-bold text-ink">{t("search.emptyTitle")}</h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
                {t("search.emptyText")}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <span className="text-xs text-faint">{t("search.tryExamples")}</span>
                {dict.search.examples.map((example) => (
                  <button
                    key={example}
                    type="button"
                    className="chip"
                    onClick={() => pickExample(example)}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          ) : data && data.items.length === 0 ? (
            <div className="card flex flex-col items-center px-6 py-12 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-warning-soft text-warning">
                <SearchX size={26} />
              </span>
              <h2 className="mt-4 font-display text-xl font-bold text-ink">
                {t("search.noResultsTitle")}
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
                {t("search.noResultsText")}
              </p>
              {data.notice ? (
                <p className="mt-3 max-w-lg rounded-xl border border-line bg-surface-2/50 px-3.5 py-2 text-xs leading-relaxed text-muted">
                  {data.notice}
                </p>
              ) : null}
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <span className="text-xs text-faint">{t("search.tryExamples")}</span>
                {dict.search.examples.map((example) => (
                  <button
                    key={example}
                    type="button"
                    className="chip"
                    onClick={() => pickExample(example)}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          ) : data ? (
            <div>
              <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-semibold text-ink">
                  {t("search.resultsCount", { n: data.total })}
                </span>
                <span className="text-faint">{t("search.resultsFor")}:</span>
                <span className="rounded-lg bg-gold-soft px-2 py-0.5 font-medium text-gold-strong">
                  «{data.query}»
                </span>
              </div>
              <ol className="space-y-4">
                {data.items.map((item, index) => (
                  <li key={item.article_id}>
                    <Reveal delay={Math.min(index, 5) * 0.03}>
                      <article className="card card-hover p-5 sm:p-6">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="badge bg-gold-soft text-gold-strong">
                            <BookOpen size={12} />
                            {item.law_short_title} · {item.law_number}
                          </span>
                          <span className="badge border border-line bg-surface-2 text-muted">
                            {t("common.chapter")}: {item.chapter_title}
                          </span>
                        </div>

                        <Link
                          to={`/articles/${item.article_id}`}
                          className="group mt-3 inline-flex items-baseline gap-2 font-display text-lg font-bold leading-snug text-ink transition hover:text-gold-strong"
                        >
                          <span>
                            {t("common.article")} {item.article_number}. {item.article_title}
                          </span>
                          <ArrowUpRight
                            size={16}
                            className="shrink-0 text-faint transition group-hover:text-gold"
                          />
                        </Link>

                        <p className="mt-2.5 text-sm leading-relaxed text-muted">
                          <Highlighted text={item.snippet} terms={item.matched_terms} />
                        </p>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.matched_terms.map((term) => (
                              <span
                                key={term}
                                className="rounded-md border border-gold/25 bg-gold-soft px-2 py-0.5 text-[11px] font-medium text-gold-strong"
                              >
                                {term}
                              </span>
                            ))}
                          </div>
                          <Link
                            to={`/articles/${item.article_id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-gold-strong transition hover:bg-gold-soft"
                          >
                            {t("common.openArticle")}
                            <ArrowUpRight size={14} />
                          </Link>
                        </div>
                      </article>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>

        {/* History */}
        <aside className="space-y-4 xl:sticky xl:top-24">
          <div className="card overflow-hidden">
            <header className="flex items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-5 py-4">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink">
                <History size={17} className="text-gold" />
                {t("search.historyTitle")}
              </h2>
              {history && history.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-muted transition hover:bg-danger-soft hover:text-danger"
                  title={t("search.historyRemoveTitle")}
                >
                  <Trash2 size={14} />
                  {t("search.clearHistory")}
                </button>
              ) : null}
            </header>

            {confirmClear ? (
              <div className="border-b border-line bg-danger-soft px-5 py-4" role="alertdialog" aria-label={t("search.confirmClear")}>
                <p className="text-sm font-medium text-ink">{t("search.confirmClear")}</p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => void onClearHistory()}
                    className="btn-danger h-9 px-3.5 py-1.5 text-xs"
                  >
                    {clearing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    {t("common.yes")}
                  </button>
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => setConfirmClear(false)}
                    className="btn-ghost h-9 px-3.5 py-1.5 text-xs"
                  >
                    {t("common.no")}
                  </button>
                </div>
              </div>
            ) : null}

            {history === null ? (
              <div className="space-y-2 p-4">
                <div className="skeleton h-9 w-full" />
                <div className="skeleton h-9 w-full" />
                <div className="skeleton h-9 w-2/3" />
              </div>
            ) : history.length === 0 ? (
              <p className="px-5 py-6 text-sm leading-relaxed text-muted">{t("search.historyEmpty")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {history.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => pickHistoryItem(item)}
                      className={[
                        "flex w-full items-start gap-3 px-5 py-3 text-left transition hover:bg-gold-soft",
                        item.query === q ? "bg-gold-soft" : "",
                      ].join(" ")}
                    >
                      <Clock size={14} className="mt-1 shrink-0 text-faint" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">{item.query}</span>
                        <span className="mt-0.5 block text-[11px] text-faint">
                          {formatDateTime(item.created_at, lang)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card p-5">
            <div className="mb-3 flex items-center gap-2 text-gold">
              <Search size={16} />
              <span className="kicker">{t("search.tryExamples")}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {dict.search.examples.map((example) => (
                <button key={example} type="button" className="chip" onClick={() => pickExample(example)}>
                  {example}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
