import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  CircleDot,
  FileText,
  GraduationCap,
  Library,
  Lightbulb,
  ListChecks,
  MessageSquareText,
  Play,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { GameOverview, LawSummary, StatsResponse } from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { LawCard } from "../components/LawCard";
import { LegalTextNotice } from "../components/LegalTextNotice";
import { Reveal } from "../components/Reveal";
import { Skeleton, SkeletonCard } from "../components/Skeleton";
import { useLanguage } from "../context/LanguageContext";
import {
  type CardState,
  type StoredProgress,
  cardState,
  readProgress,
  summarizeProgress,
} from "../utils/quizProgress";

const FEATURES = [
  { key: "library", to: "/laws", icon: Library, tone: "from-[#382078] via-[#6D4AFF] to-[#8B7BFF]" },
  { key: "assistant", to: "/assistant", icon: MessageSquareText, tone: "from-[#6D4AFF] to-[#A78BFA]" },
  { key: "claims", to: "/claims", icon: ShieldCheck, tone: "from-[#0284C7] to-[#38BDF8]" },
  { key: "quiz", to: "/quiz?play=1", icon: GraduationCap, tone: "from-[#6D4AFF] to-[#38BDF8]" },
  { key: "search", to: "/search", icon: Search, tone: "from-[#4C2EC8] to-[#6D4AFF]" },
] as const;

const MINI_TILE: Record<CardState, string> = {
  new: "bg-white/10 text-white/50",
  selected: "bg-[#A78BFA] text-[#241155] shadow-lg",
  correct: "bg-emerald-400 text-emerald-950 shadow-lg",
  wrong: "bg-rose-400 text-rose-950 shadow-lg",
  revealed: "bg-[#38BDF8] text-[#082F49] shadow-lg",
};

const MINI_ICON: Record<CardState, typeof CheckCircle2 | null> = {
  new: null,
  selected: CircleDot,
  correct: CheckCircle2,
  wrong: XCircle,
  revealed: Lightbulb,
};

function progressOverview(
  game: GameOverview | null,
  progress: StoredProgress | null,
): Array<{ number: number; state: CardState }> {
  if (game && game.questions.length > 0) {
    return game.questions.map((q) => ({
      number: q.number,
      state: cardState(q.id, progress),
    }));
  }
  return Array.from({ length: 30 }, (_, index) => ({ number: index + 1, state: "new" as CardState }));
}

export function HomePage() {
  const { t, dict } = useLanguage();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [laws, setLaws] = useState<LawSummary[] | null>(null);
  const [game, setGame] = useState<GameOverview | null>(null);
  const [progress, setProgress] = useState<StoredProgress | null>(() => readProgress());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsData, lawsData, gameData] = await Promise.all([
        api.stats(),
        api.laws(),
        api.game().catch(() => null),
      ]);
      setStats(statsData);
      setLaws(lawsData);
      setGame(gameData);
    } catch (err) {
      const message =
        err instanceof ApiError && err.code === "network"
          ? t("api.network")
          : err instanceof Error
            ? err.message
            : t("api.generic");
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh the game progress when the player returns from another tab.
  useEffect(() => {
    const sync = () => setProgress(readProgress());
    window.addEventListener("focus", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function onSearch(event: FormEvent) {
    event.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    navigate(`/search?q=${encodeURIComponent(cleaned)}`);
  }

  const summary = useMemo(() => summarizeProgress(progress, game?.total), [progress, game]);
  const hasActive = Boolean(progress?.started && !progress.completed);
  const hasResult = Boolean(progress?.completed && progress.result);
  const tiles = useMemo(() => progressOverview(game, progress), [game, progress]);

  const gameRoute = hasActive ? "/quiz" : hasResult ? "/quiz" : "/quiz?play=1";
  const gameCta = hasActive
    ? t("quiz.resume")
    : hasResult
      ? t("quiz.viewResult")
      : t("home.startGame");
  const GameCtaIcon = hasActive ? Play : hasResult ? Trophy : Play;

  const gameStatus = hasResult && progress?.result
    ? {
        text: t("quiz.lastResult", {
          score: progress.result.score,
          max: progress.result.max_score,
          percent: progress.result.percentage,
        }),
        tone: "text-emerald-100",
      }
    : hasActive
      ? {
          text: t("quiz.inProgress", { answered: summary.answered, total: summary.total }),
          tone: "text-sky-100",
        }
      : { text: t("home.startGameHint"), tone: "text-sky-100/85" };

  const statTiles = useMemo(() => {
    if (!stats) return [];
    const progressSub = hasResult && progress?.result
      ? t("home.gameProgressDone", {
          score: progress.result.score,
          max: progress.result.max_score,
        })
      : hasActive
        ? `${summary.percent}% · ${t("quiz.progressLeft").toLowerCase()} ${summary.left}`
        : t("home.gameProgressEmpty");
    return [
      { icon: Library, label: t("home.stats.laws"), value: String(stats.law_count), sub: null as string | null, chip: "from-[#382078] via-[#6D4AFF] to-[#8B7BFF]" },
      { icon: FileText, label: t("home.stats.articles"), value: String(stats.article_count), sub: null as string | null, chip: "from-[#4C2EC8] via-[#6D4AFF] to-[#A78BFA]" },
      { icon: ListChecks, label: t("home.stats.questions"), value: String(stats.question_count), sub: null as string | null, chip: "from-[#0284C7] to-[#38BDF8]" },
      { icon: Target, label: t("home.stats.progress"), value: `${summary.answered}/${summary.total}`, sub: progressSub, chip: "from-[#6D4AFF] to-[#38BDF8]" },
    ];
  }, [stats, t, hasResult, hasActive, progress, summary]);

  const liveTiles = useMemo(() => {
    if (!stats) return [];
    return [
      { icon: Trophy, label: t("home.stats.completed"), value: stats.completed_tests },
      { icon: Search, label: t("home.stats.searches"), value: stats.search_count },
      { icon: MessageSquareText, label: t("home.stats.assistant"), value: stats.assistant_count },
      { icon: ShieldCheck, label: t("home.stats.claims"), value: stats.claim_count },
    ];
  }, [stats, t]);

  return (
    <div className="space-y-10 lg:space-y-14">
      {/* ------------------------------------------- WELCOME + GAME LAUNCHER */}
      <section className="brand-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-card sm:p-9 lg:p-12">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -right-24 -top-28 h-[460px] w-[460px] rounded-full bg-sky/30 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 -left-20 h-[360px] w-[360px] rounded-full bg-[#A78BFA]/25 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-sky-100 backdrop-blur-sm">
              <Sparkles size={14} className="text-[#BAE6FD]" />
              {t("home.greeting")}
            </span>

            <h1 className="mt-5 text-balance font-display text-[32px] font-extrabold leading-[1.08] tracking-tight sm:text-5xl xl:text-[54px]">
              {t("home.titleLine1")}{" "}
              <span className="brand-text-gradient">{t("home.titleAccent")}</span>
            </h1>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-sky-50/90 sm:text-base">
              {t("home.greetingText")}
            </p>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-sky-100/80">{t("home.subtitle")}</p>

            <form
              onSubmit={onSearch}
              className="mt-7 flex flex-col gap-2 rounded-2xl bg-white p-2 shadow-2xl shadow-[#1B1140]/40 sm:flex-row sm:items-center"
              role="search"
            >
              <div className="relative flex-1">
                <Search
                  size={18}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#747B95]"
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="h-11 w-full rounded-xl bg-transparent pl-10 pr-3 text-[15px] text-[#20243A] placeholder:text-[#747B95]/80 focus:outline-none"
                  placeholder={t("home.searchPlaceholder")}
                  aria-label={t("search.title")}
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#382078] via-[#6D4AFF] to-[#38BDF8] px-6 text-sm font-bold text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2"
              >
                {t("home.searchButton")}
                <ArrowRight size={17} />
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-xs text-sky-100/75">{t("home.heroChipsLabel")}</span>
              {dict.home.heroChips.map((chip) => (
                <Link
                  key={chip}
                  to={`/search?q=${encodeURIComponent(chip)}`}
                  className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-sky-50 backdrop-blur-sm transition hover:border-white/40 hover:bg-white/20"
                >
                  {chip}
                </Link>
              ))}
            </div>

            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                to={gameRoute}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-bold text-[#382078] shadow-lg transition hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#382078]"
              >
                <GameCtaIcon size={17} />
                {gameCta}
              </Link>
              <Link
                to="/laws"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <BookOpen size={17} />
                {t("nav.laws")}
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          {/* Game progress panel: real state of the 30-card game */}
          <div className="relative mx-auto w-full max-w-[360px]">
            <div className="rounded-3xl border border-white/15 bg-white/10 p-4 shadow-2xl backdrop-blur-md sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-100/85">
                <span className="inline-flex items-center gap-1.5">
                  <GraduationCap size={14} />
                  {t("home.startGameKicker")}
                </span>
                <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5">
                  5 × 6
                </span>
              </div>

              <div className="grid grid-cols-5 gap-2" aria-hidden="true">
                {tiles.map((tile) => {
                  const Icon = MINI_ICON[tile.state];
                  return (
                    <span
                      key={tile.number}
                      className={[
                        "flex aspect-square items-center justify-center gap-0.5 rounded-lg text-[11px] font-bold transition-colors",
                        MINI_TILE[tile.state],
                      ].join(" ")}
                    >
                      {String(tile.number).padStart(2, "0")}
                      {Icon ? <Icon size={9} /> : null}
                    </span>
                  );
                })}
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between text-xs font-medium text-sky-100">
                  <span>{t("home.startGameTitle")}</span>
                  <span className="font-bold text-white">{summary.percent}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#BAE6FD] to-[#38BDF8] transition-all duration-500"
                    style={{ width: `${summary.percent}%` }}
                  />
                </div>
              </div>

              <p className={`mt-3 text-xs leading-relaxed ${gameStatus.tone}`}>{gameStatus.text}</p>
            </div>

            {/* Floating brand chip */}
            <div className="absolute -bottom-5 -left-3 flex items-center gap-2 rounded-2xl border border-white/20 bg-[#171331]/90 px-3.5 py-2.5 shadow-card-hover backdrop-blur-md sm:-left-5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#6D4AFF] to-[#38BDF8] text-white">
                <Scale size={16} />
              </span>
              <div className="leading-tight">
                <div className="text-xs font-bold text-white">UZ LEGAL</div>
                <div className="text-[10px] text-sky-100/75">{t("home.badge")}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <LegalTextNotice className="max-w-3xl" />

      {/* ------------------------------------------------------------ STATS */}
      <section aria-labelledby="stats-title">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <span className="kicker">{t("home.kicker")}</span>
            <h2 id="stats-title" className="mt-1.5 font-display text-2xl font-bold text-ink sm:text-3xl">
              {t("home.statsTitle")}
            </h2>
            <p className="mt-2 text-[15px] text-muted">{t("home.statsLive")}</p>
          </div>
        </div>

        {error && !stats ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : loading && !stats ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="card p-5">
                <Skeleton className="mb-4 h-11 w-11 rounded-xl" />
                <Skeleton className="mb-2 h-8 w-20" />
                <Skeleton className="h-3.5 w-28" />
              </div>
            ))}
          </div>
        ) : stats ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {statTiles.map(({ icon: Icon, label, value, sub, chip }, index) => (
                <Reveal key={label} delay={index * 0.05}>
                  <div className="card card-hover relative flex h-full flex-col overflow-hidden p-5">
                    <div
                      className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-gold-soft blur-2xl"
                      aria-hidden="true"
                    />
                    <div className="relative flex items-center gap-4">
                      <span
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${chip} text-white shadow-gold`}
                      >
                        <Icon size={22} />
                      </span>
                      <div className="min-w-0">
                        <div className="font-display text-3xl font-extrabold leading-none text-ink">
                          {value}
                        </div>
                        <div className="mt-1.5 truncate text-sm text-muted">{label}</div>
                      </div>
                    </div>
                    {sub ? (
                      <p className="relative mt-3 border-t border-line pt-3 text-xs leading-relaxed text-faint">
                        {sub}
                      </p>
                    ) : null}
                  </div>
                </Reveal>
              ))}
            </div>
            <div className="mt-4 grid gap-3 rounded-2xl border border-line bg-surface-2/40 p-3 sm:grid-cols-2 xl:grid-cols-4">
              {liveTiles.map(({ icon: Icon, label, value }) => (
                <div key={label} className="flex items-center gap-3 rounded-xl px-3 py-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold-soft text-gold">
                    <Icon size={16} />
                  </span>
                  <span className="font-display text-lg font-bold text-ink">{value}</span>
                  <span className="min-w-0 truncate text-xs text-muted">{label}</span>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </section>

      {/* --------------------------------------------------------- FEATURES */}
      <section aria-labelledby="features-title">
        <Reveal>
          <div className="mb-5 max-w-2xl">
            <span className="kicker">{t("home.featuresKicker")}</span>
            <h2 id="features-title" className="mt-1.5 font-display text-2xl font-bold text-ink sm:text-3xl">
              {t("home.featuresTitle")}
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{t("home.featuresSubtitle")}</p>
          </div>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {FEATURES.map(({ key, to, icon: Icon, tone }, index) => (
            <Reveal key={key} delay={index * 0.04}>
              <Link
                to={to}
                className="card card-hover group relative flex h-full flex-col overflow-hidden p-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
              >
                <div
                  className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-gold-soft opacity-0 blur-2xl transition group-hover:opacity-100"
                  aria-hidden="true"
                />
                <span
                  className={`relative mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${tone} text-white shadow-gold transition group-hover:scale-105`}
                >
                  <Icon size={21} />
                </span>
                <h3 className="relative font-display text-base font-bold text-ink">
                  {t(`home.features.${key}.title`)}
                </h3>
                <p className="relative mt-2 flex-1 text-[13px] leading-relaxed text-muted">
                  {t(`home.features.${key}.text`)}
                </p>
                <span className="relative mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-gold-strong">
                  {t(`home.features.${key}.cta`)}
                  <ArrowUpRight
                    size={14}
                    className="transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  />
                </span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------ LAWS */}
      <section aria-labelledby="laws-title">
        <Reveal>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div className="max-w-2xl">
              <span className="kicker">{t("nav.laws")}</span>
              <h2 id="laws-title" className="mt-1.5 font-display text-2xl font-bold text-ink sm:text-3xl">
                {t("home.lawsTitle")}
              </h2>
              <p className="mt-2 text-[15px] text-muted">{t("home.lawsSubtitle")}</p>
            </div>
            <Link to="/laws" className="btn-ghost">
              <BookOpen size={16} />
              {t("nav.laws")}
              <ArrowRight size={15} />
            </Link>
          </div>
        </Reveal>
        {laws ? (
          <div className="grid gap-5 lg:grid-cols-2">
            {laws.map((law, index) => (
              <Reveal key={law.id} delay={index * 0.06}>
                <LawCard law={law} index={index} />
              </Reveal>
            ))}
          </div>
        ) : loading ? (
          <div className="grid gap-5 lg:grid-cols-2">
            <SkeletonCard lines={4} />
            <SkeletonCard lines={4} />
          </div>
        ) : null}
      </section>

      {/* -------------------------------------------------- EXAMPLES + CTA */}
      <section className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <Reveal>
          <div className="card h-full p-6">
            <div className="mb-1 flex items-center gap-2 text-gold">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-soft">
                <Sparkles size={16} />
              </span>
              <span className="kicker">{t("nav.assistant")}</span>
            </div>
            <h2 className="mt-2 font-display text-xl font-bold text-ink sm:text-2xl">
              {t("home.examplesTitle")}
            </h2>
            <p className="mt-1.5 text-sm text-muted">{t("home.examplesSubtitle")}</p>
            <div className="mt-4 space-y-2">
              {dict.home.examples.map((question) => (
                <Link
                  key={question}
                  to={`/assistant?q=${encodeURIComponent(question)}`}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-left text-sm font-medium text-ink transition hover:border-gold/50 hover:bg-surface-2"
                >
                  <span className="leading-snug">{question}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-gold-strong">
                    {t("home.exampleCta")}
                    <ArrowRight size={14} className="transition group-hover:translate-x-0.5" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="brand-gradient relative flex h-full flex-col justify-between overflow-hidden rounded-2xl p-6 text-white shadow-card sm:p-7">
            <div className="hero-grid pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />
            <div
              className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-sky/30 blur-3xl"
              aria-hidden="true"
            />
            <div className="relative">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-white backdrop-blur-sm">
                <ShieldCheck size={21} />
              </span>
              <h2 className="mt-4 font-display text-xl font-bold sm:text-2xl">{t("home.ctaTitle")}</h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-sky-50/90">{t("home.ctaText")}</p>
            </div>
            <Link
              to="/claims"
              className="relative mt-6 inline-flex h-11 w-fit items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-[#382078] shadow-lg transition hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#382078]"
            >
              {t("home.ctaButton")}
              <ArrowRight size={16} />
            </Link>
          </div>
        </Reveal>
      </section>

      {/* --------------------------------------------------------- SOURCES */}
      <section aria-labelledby="sources-title">
        <Reveal>
          <div className="card p-6">
            <h2 id="sources-title" className="font-display text-xl font-bold text-ink sm:text-2xl">
              {t("home.sourcesTitle")}
            </h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{t("home.sourcesNote")}</p>
            {laws ? (
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {laws.map((law) => (
                  <div key={law.id} className="rounded-xl border border-line bg-surface-2/50 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg border border-gold/25 bg-gold-soft px-2 py-0.5 text-xs font-bold text-gold-strong">
                        {law.law_number}
                      </span>
                      <span className="text-sm font-semibold text-ink">{law.short_title}</span>
                    </div>
                    <dl className="mt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-faint">{t("home.sourceFile")}</dt>
                        <dd className="font-mono text-muted">{law.source_file}</dd>
                      </div>
                      <div>
                        <dt className="mb-1 text-faint">{t("home.sourceHash")}</dt>
                        <dd className="break-all font-mono text-[11px] leading-relaxed text-muted">
                          {law.source_sha256}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            ) : loading ? (
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                <Skeleton className="h-28 w-full" />
                <Skeleton className="h-28 w-full" />
              </div>
            ) : null}
          </div>
        </Reveal>
      </section>
    </div>
  );
}
