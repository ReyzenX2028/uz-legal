import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  Clock,
  Gauge,
  GraduationCap,
  History,
  Lock,
  Landmark,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  Loader2,
  MousePointerClick,
  Play,
  RotateCcw,
  Scale,
  Target,
  Trophy,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type {
  GameAnswerInput,
  GameOverview,
  GameQuestion,
  TestCheckResponse,
  TestHistoryItem,
  TestQuestionResult,
  TestSessionResult,
  TestsOverview,
} from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { Reveal } from "../components/Reveal";
import { Skeleton } from "../components/Skeleton";
import {
  QuestionDialog,
  type AnswerView,
  type DialogQuestion,
} from "../components/quiz/QuestionDialog";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { formatDateTime } from "../lib/format";
import {
  type CardState,
  type ProgressSummary,
  type StoredProgress,
  cardState,
  createProgress,
  readProgress,
  reconcileProgress,
  summarizeProgress,
  writeProgress,
} from "../utils/quizProgress";
import {
  LEVEL_BADGE_STYLES,
  LEVEL_KEY,
  SESSION_STAGES,
  questionDifficulty,
  stageIndexOf,
  type Difficulty,
} from "../utils/difficulty";

type Screen = "overview" | "game" | "result" | "history";
type Busy = "check" | "reveal" | null;

const STATE_KEY: Record<CardState, string> = {
  new: "stateNew",
  selected: "stateSelected",
  correct: "stateCorrect",
  wrong: "stateWrong",
  revealed: "stateRevealed",
};

const STATE_HINT_KEY: Record<CardState, string> = {
  new: "stateNewHint",
  selected: "stateSelectedHint",
  correct: "stateCorrectHint",
  wrong: "stateWrongHint",
  revealed: "stateRevealedHint",
};

const STATE_ORDER: CardState[] = ["new", "selected", "correct", "wrong", "revealed"];

const CARD_STYLES: Record<CardState, string> = {
  new: "border-line bg-surface text-ink hover:border-gold/60 hover:bg-surface-2",
  selected: "border-gold bg-gold-soft text-ink ring-2 ring-gold/30",
  correct: "border-success/50 bg-success-soft text-ink",
  wrong: "border-danger/50 bg-danger-soft text-ink",
  revealed: "border-info/50 bg-info-soft text-ink",
};

const CARD_NUMBER_STYLES: Record<CardState, string> = {
  new: "text-ink",
  selected: "text-gold-strong",
  correct: "text-success",
  wrong: "text-danger",
  revealed: "text-info",
};

const CARD_LABEL_STYLES: Record<CardState, string> = {
  new: "text-faint",
  selected: "text-gold-strong",
  correct: "text-success",
  wrong: "text-danger",
  revealed: "text-info",
};

const LEGEND_DOT_STYLES: Record<CardState, string> = {
  new: "border-line bg-surface-2",
  selected: "border-gold bg-gold-soft",
  correct: "border-success/50 bg-success-soft",
  wrong: "border-danger/50 bg-danger-soft",
  revealed: "border-info/50 bg-info-soft",
};

const OVERVIEW_TILE_STYLES: Record<CardState, string> = {
  new: "bg-white/10 text-white/45",
  selected: "bg-[#A78BFA] text-[#241155] shadow-lg",
  correct: "bg-emerald-400 text-emerald-950 shadow-lg",
  wrong: "bg-rose-400 text-rose-950 shadow-lg",
  revealed: "bg-[#38BDF8] text-[#082F49] shadow-lg",
};

function errorText(err: unknown, fallback: string, network: string): string {
  if (err instanceof ApiError && err.code === "network") return network;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

function pad(number: number): string {
  return String(number).padStart(2, "0");
}

interface StageGroup {
  stage: (typeof SESSION_STAGES)[number];
  questions: GameQuestion[];
}

function stageGroupsOf(questions: GameQuestion[]): StageGroup[] {
  return SESSION_STAGES.map((stage) => ({
    stage,
    questions: questions.filter((q) => questionDifficulty(q) === stage.level),
  })).filter((group) => group.questions.length > 0);
}

/** Index of the first unfinished stage; groups.length when everything is answered. */
function currentStageIndexOf(
  groups: StageGroup[],
  progress: StoredProgress | null,
): number {
  const index = groups.findIndex(
    (group) => !group.questions.every((q) => Boolean(progress?.results[q.id])),
  );
  return index === -1 ? groups.length : index;
}

function StateIcon({ state, size = 14 }: { state: CardState; size?: number }) {
  if (state === "selected") return <CircleDot size={size} aria-hidden="true" />;
  if (state === "correct") return <CheckCircle2 size={size} aria-hidden="true" />;
  if (state === "wrong") return <XCircle size={size} aria-hidden="true" />;
  if (state === "revealed") return <Lightbulb size={size} aria-hidden="true" />;
  return null;
}

function answerFromResultQuestion(q: TestQuestionResult, lawTitle: string): AnswerView {
  const correct =
    q.options.find((o) => o.is_correct) ??
    q.options.find((o) => o.id === q.correct_option_ids[0]);
  const selected = q.options.find((o) => o.selected) ?? null;
  return {
    selected_option_id: selected ? selected.id : null,
    correct_option_id: correct?.id ?? q.correct_option_ids[0] ?? 0,
    is_correct: q.revealed ? null : q.is_correct,
    revealed: q.revealed,
    explanation: q.explanation,
    wrong_explanation: selected && !selected.is_correct ? selected.feedback : null,
    source_quote: q.source_quote,
    article_id: q.article_id,
    article_number: q.article_number,
    article_title: q.article_title,
    law_id: q.law_id,
    law_short_title: q.law_short_title,
    law_number: q.law_number,
    law_title: lawTitle,
  };
}

function dialogQuestionFromResult(q: TestQuestionResult): DialogQuestion {
  return {
    id: q.id,
    number: q.number,
    prompt: q.prompt,
    topic: q.topic,
    difficulty: q.difficulty,
    kind: q.kind,
    options: q.options.map((o) => ({ id: o.id, label: o.label, text: o.text })),
  };
}

/* ------------------------------------------------------------------ ScoreRing */

function ScoreRing({ percent }: { percent: number }) {
  const { t } = useLanguage();
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const safe = Math.min(100, Math.max(0, percent));
  const offset = circumference * (1 - safe / 100);
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="quiz-score-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="55%" stopColor="#BAE6FD" />
            <stop offset="100%" stopColor="#FFFFFF" />
          </linearGradient>
        </defs>
        <circle cx="64" cy="64" r={radius} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="10" />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="url(#quiz-score-gradient)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-4xl font-extrabold leading-none text-white">{safe}%</span>
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-100/80">
          {t("quiz.resultPercentLabel")}
        </span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Overview */

interface OverviewProps {
  tests: TestsOverview | null;
  questions: GameQuestion[];
  history: TestHistoryItem[] | null;
  historyBusyId: number | null;
  progress: StoredProgress | null;
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onViewResult: () => void;
  onOpenHistory: (item: TestHistoryItem) => void;
}

const RULE_ICONS = [LayoutGrid, MousePointerClick, CheckCircle2, BookOpenCheck, ListChecks] as const;

function OverviewView({
  tests,
  questions: gameQuestions,
  history,
  historyBusyId,
  progress,
  onStart,
  onResume,
  onRestart,
  onViewResult,
  onOpenHistory,
}: OverviewProps) {
  const { t, dict, lang } = useLanguage();
  const summary = summarizeProgress(progress);
  const hasActive = Boolean(progress?.started && !progress.completed);
  const hasResult = Boolean(progress?.completed && progress.result);
  const fieldTiles = useMemo(
    () =>
      gameQuestions.length > 0
        ? gameQuestions.map((q) => ({ number: q.number, state: cardState(q.id, progress) }))
        : Array.from({ length: 30 }, (_, index) => ({
            number: index + 1,
            state: "new" as CardState,
          })),
    [gameQuestions, progress],
  );

  return (
    <div className="space-y-10 lg:space-y-12">
      {/* Hero */}
      <section className="brand-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-card sm:p-9 lg:p-11">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -right-20 -top-24 h-[420px] w-[420px] rounded-full bg-sky/30 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative grid items-center gap-9 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-sky-100 backdrop-blur-sm">
              <GraduationCap size={14} />
              {t("quiz.kicker")}
            </span>
            <h1 className="mt-4 text-balance font-display text-[32px] font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
              {t("quiz.title")}
            </h1>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-sky-50/90">{t("quiz.subtitle")}</p>

            <div className="mt-5 flex flex-wrap gap-2 text-xs font-medium text-white/90">
              {[t("quiz.badgeCards"), t("quiz.badgeLaws"), t("quiz.badgeOptions"), t("quiz.badgeSource")].map(
                (label) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 backdrop-blur-sm"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-sky" aria-hidden="true" />
                    {label}
                  </span>
                ),
              )}
            </div>

            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
              {hasResult && progress?.result ? (
                <>
                  <button
                    type="button"
                    onClick={onViewResult}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-bold text-[#382078] shadow-lg transition hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#382078]"
                  >
                    <Trophy size={17} />
                    {t("quiz.viewResult")}
                  </button>
                  <button
                    type="button"
                    onClick={onRestart}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <RotateCcw size={16} />
                    {t("quiz.restart")}
                  </button>
                </>
              ) : hasActive ? (
                <>
                  <button
                    type="button"
                    onClick={onResume}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-bold text-[#382078] shadow-lg transition hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#382078]"
                  >
                    <Play size={17} />
                    {t("quiz.resume")}
                  </button>
                  <button
                    type="button"
                    onClick={onRestart}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <RotateCcw size={16} />
                    {t("quiz.restart")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onStart}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-7 text-sm font-bold text-[#382078] shadow-lg transition hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#382078]"
                >
                  <Play size={17} />
                  {t("quiz.start")}
                </button>
              )}
            </div>

            {hasResult && progress?.result ? (
              <p className="mt-4 text-sm font-medium text-sky-100">
                {t("quiz.lastResult", {
                  score: progress.result.score,
                  max: progress.result.max_score,
                  percent: progress.result.percentage,
                })}
              </p>
            ) : hasActive ? (
              <div className="mt-5 max-w-md">
                <p className="text-sm font-medium text-sky-100">
                  {t("quiz.inProgress", { answered: summary.answered, total: summary.total })}
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#BAE6FD] to-[#38BDF8] transition-all duration-500"
                    style={{ width: `${summary.percent}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-sky-100/80">{t("quiz.startGameHint")}</p>
            )}
          </div>

          {/* Decorative 5 × 6 field */}
          <div className="relative mx-auto w-full max-w-[300px]" aria-hidden="true">
            <div className="rounded-3xl border border-white/15 bg-white/10 p-4 shadow-2xl backdrop-blur-md sm:p-5">
              <div className="mb-3 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-100/80">
                <span>UZ LEGAL</span>
                <span>5 × 6</span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {fieldTiles.map((tile) => (
                  <span
                    key={tile.number}
                    className={[
                      "flex aspect-square items-center justify-center rounded-lg text-[10px] font-bold transition-colors",
                      OVERVIEW_TILE_STYLES[tile.state],
                    ].join(" ")}
                  >
                    {pad(tile.number)}
                  </span>
                ))}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-sky-100/80">
                {t("quiz.badgeCards")} · {t("quiz.badgeLaws")} · {summary.answered}/{summary.total}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Rules */}
      <section aria-labelledby="quiz-rules-title">
        <Reveal>
          <div className="mb-5 max-w-3xl">
            <span className="kicker">{t("quiz.kicker")}</span>
            <h2
              id="quiz-rules-title"
              className="mt-1.5 font-display text-2xl font-bold text-ink sm:text-3xl"
            >
              {t("quiz.rulesTitle")}
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{t("quiz.rulesSubtitle")}</p>
          </div>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {dict.quiz.rules.map((rule, index) => {
            const Icon = RULE_ICONS[index] ?? CheckCircle2;
            return (
              <Reveal key={rule.title} delay={index * 0.04}>
                <div className="card card-hover flex h-full flex-col p-5">
                  <div className="flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold-soft text-gold">
                      <Icon size={20} />
                    </span>
                    <span className="font-display text-2xl font-extrabold text-line-strong">
                      {pad(index + 1)}
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-[15px] font-bold leading-snug text-ink">
                    {rule.title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-muted">{rule.text}</p>
                </div>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* Two laws */}
      <section aria-labelledby="quiz-laws-title">
        <Reveal>
          <div className="mb-5 max-w-3xl">
            <span className="kicker">{t("nav.laws")}</span>
            <h2
              id="quiz-laws-title"
              className="mt-1.5 font-display text-2xl font-bold text-ink sm:text-3xl"
            >
              {t("quiz.lawsTitle")}
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{t("quiz.lawsSubtitle")}</p>
          </div>
        </Reveal>
        <div className="grid gap-4 lg:grid-cols-2">
          {(
            [
              {
                slug: "o-sudah",
                title: t("quiz.law1Title"),
                text: t("quiz.law1Text"),
                icon: Scale,
                chip: "from-gold to-[#5B36F0]",
              },
              {
                slug: "o-vss",
                title: t("quiz.law2Title"),
                text: t("quiz.law2Text"),
                icon: Landmark,
                chip: "from-sky to-[#2563EB]",
              },
            ] as const
          ).map((law, index) => {
            const overviewLaw = tests?.laws.find((l) => l.law_slug === law.slug) ?? null;
            const Icon = law.icon;
            return (
              <Reveal key={law.slug} delay={index * 0.05}>
                <article className="card card-hover relative flex h-full flex-col overflow-hidden p-6">
                  <div
                    className="pointer-events-none absolute -right-14 -top-14 h-40 w-40 rounded-full bg-gold-soft blur-2xl"
                    aria-hidden="true"
                  />
                  <div className="relative flex items-start justify-between gap-3">
                    <span
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${law.chip} text-white shadow-gold`}
                    >
                      <Icon size={22} />
                    </span>
                    <span className="num-chip">
                      {overviewLaw?.question_count ?? 15} {t("common.questionsShort")}
                    </span>
                  </div>
                  <h3 className="relative mt-4 font-display text-xl font-bold text-ink">{law.title}</h3>
                  <p className="relative mt-2 flex-1 text-sm leading-relaxed text-muted">{law.text}</p>
                  <div className="relative mt-5 flex flex-wrap items-center gap-3">
                    <Link
                      to={overviewLaw ? `/laws/${overviewLaw.law_id}` : "/laws"}
                      className="btn-soft"
                    >
                      <BookOpen size={16} />
                      {t("quiz.lawOpen")}
                      <ArrowRight size={15} />
                    </Link>
                    {overviewLaw ? (
                      <span className="text-xs font-medium text-faint">
                        {overviewLaw.law_number}
                      </span>
                    ) : null}
                  </div>
                </article>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* History */}
      <section aria-labelledby="quiz-history-title">
        <Reveal>
          <div className="card p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2
                id="quiz-history-title"
                className="flex items-center gap-2 font-display text-xl font-bold text-ink sm:text-2xl"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-soft text-gold">
                  <History size={18} />
                </span>
                {t("quiz.historyTitle")}
              </h2>
            </div>

            {history === null ? (
              <div className="space-y-2.5" aria-hidden="true">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-2xl" />
                ))}
              </div>
            ) : history.length === 0 ? (
              <div className="flex flex-col items-start gap-2 rounded-2xl border border-dashed border-line bg-surface-2/40 p-5 sm:flex-row sm:items-center sm:gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-faint">
                  <Award size={19} />
                </span>
                <p className="text-sm leading-relaxed text-muted">{t("quiz.historyEmpty")}</p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {history.map((item) => (
                  <li
                    key={item.session_id}
                    className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-2/40 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={[
                            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold",
                            item.percentage >= 90
                              ? "bg-success-soft text-success"
                              : item.percentage >= 60
                                ? "bg-gold-soft text-gold-strong"
                                : "bg-warning-soft text-warning",
                          ].join(" ")}
                        >
                          <Trophy size={12} />
                          {item.score} / {item.max_score} · {item.percentage}%
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-xs text-faint">
                          <Clock size={12} />
                          {formatDateTime(item.completed_at, lang)}
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-1 text-sm font-semibold text-ink">
                        {item.law_title}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenHistory(item)}
                      disabled={historyBusyId !== null}
                      className="btn-ghost shrink-0 justify-center disabled:cursor-wait"
                    >
                      {historyBusyId === item.session_id ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <BookOpenCheck size={15} />
                      )}
                      {historyBusyId === item.session_id
                        ? t("quiz.historyLoading")
                        : t("quiz.historyAction")}
                      <ChevronRight size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Reveal>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- GameField */

interface GameFieldProps {
  questions: GameQuestion[];
  progress: StoredProgress | null;
  summary: ProgressSummary;
  onOpen: (questionId: number) => void;
  onRestart: () => void;
}

function GameField({ questions, progress, summary, onOpen, onRestart }: GameFieldProps) {
  const { t } = useLanguage();

  const tiles = [
    { label: t("quiz.progressTotal"), value: summary.total, className: "text-ink" },
    { label: t("quiz.progressAnswered"), value: summary.answered, className: "text-gold-strong" },
    { label: t("quiz.progressCorrect"), value: summary.correct, className: "text-success" },
    { label: t("quiz.progressWrong"), value: summary.wrong, className: "text-danger" },
    { label: t("quiz.progressLeft"), value: summary.left, className: "text-muted" },
    { label: t("quiz.progressPercent"), value: `${summary.percent}%`, className: "text-info" },
  ];

  const stageGroups = stageGroupsOf(questions);
  const currentStage = currentStageIndexOf(stageGroups, progress);
  const currentLevel: Difficulty =
    SESSION_STAGES[Math.min(currentStage, SESSION_STAGES.length - 1)].level;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-soft text-gold">
              <LayoutGrid size={17} />
            </span>
            <span className="kicker">{t("quiz.fieldKicker")}</span>
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight text-ink sm:text-4xl">
            {t("quiz.fieldTitle")}
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">{t("quiz.fieldSubtitle")}</p>
        </div>
        <button type="button" onClick={onRestart} className="btn-ghost w-fit shrink-0">
          <RotateCcw size={16} />
          {t("quiz.restart")}
        </button>
      </div>

      {/* Progress block */}
      <section aria-labelledby="quiz-progress-title" className="card overflow-hidden">
        <div className="border-b border-line bg-gradient-to-r from-gold-soft via-transparent to-sky-soft px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="quiz-progress-title"
              className="flex items-center gap-2 font-display text-lg font-bold text-ink"
            >
              <Target size={18} className="text-gold" />
              {t("quiz.progressTitle")}
            </h2>
            <span className="flex flex-wrap items-center gap-2">
              <span
                className={`badge inline-flex items-center gap-1 border ${LEVEL_BADGE_STYLES[currentLevel]}`}
              >
                <Gauge size={12} aria-hidden="true" />
                {t("quiz.levelCurrent", { level: t(LEVEL_KEY[currentLevel]) })}
              </span>
              <span className="text-sm font-semibold text-muted">
                {t("quiz.progressOf", { answered: summary.answered, total: summary.total })}
              </span>
            </span>
          </div>
          <div
            className="mt-3 h-3 overflow-hidden rounded-full bg-surface-2"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={summary.total}
            aria-valuenow={summary.answered}
            aria-label={t("quiz.progressPercent")}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-gold via-[#8B7BFF] to-sky transition-all duration-500"
              style={{ width: `${summary.percent}%` }}
            />
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:p-5 xl:grid-cols-6">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className="flex flex-col-reverse rounded-2xl border border-line bg-surface-2/50 px-4 py-3"
            >
              <dt className="mt-1 text-[11px] font-medium leading-tight text-muted sm:text-xs">
                {tile.label}
              </dt>
              <dd className={`font-display text-2xl font-extrabold leading-none ${tile.className}`}>
                {tile.value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="px-5 pb-4 text-xs leading-relaxed text-faint sm:px-6">
          {t("quiz.revealedNote")}
        </p>
      </section>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-label={t("quiz.legendTitle")}>
        <span className="text-xs font-semibold uppercase tracking-wider text-faint">
          {t("quiz.legendTitle")}
        </span>
        {STATE_ORDER.map((state) => (
          <span key={state} className="inline-flex items-center gap-1.5 text-xs text-muted" title={t(`quiz.${STATE_HINT_KEY[state]}`)}>
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-md border ${LEGEND_DOT_STYLES[state]} ${CARD_LABEL_STYLES[state]}`}
              aria-hidden="true"
            >
              <StateIcon state={state} size={11} />
            </span>
            {t(`quiz.${STATE_KEY[state]}`)}
          </span>
        ))}
      </div>

      {/* 30 cards in four difficulty stages: easy -> medium -> hard -> expert */}
      <div className="space-y-7">
        {stageGroups.map((group, groupIndex) => {
          const locked = groupIndex > currentStage;
          const doneCount = group.questions.filter((q) => progress?.results[q.id]).length;
          const level = group.stage.level;
          return (
            <section key={level} aria-label={t(LEVEL_KEY[level])}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`badge inline-flex items-center gap-1 border ${LEVEL_BADGE_STYLES[level]}`}
                  >
                    <Gauge size={12} aria-hidden="true" />
                    {t(LEVEL_KEY[level])}
                  </span>
                  <span className="text-xs font-semibold text-muted">
                    {t("quiz.levelUpText", {
                      level: t(LEVEL_KEY[level]),
                      from: group.stage.from,
                      to: group.stage.to,
                    })}
                  </span>
                </div>
                <span className="text-xs font-semibold text-muted">
                  {t("quiz.stageProgress", {
                    done: doneCount,
                    total: group.questions.length,
                  })}
                </span>
              </div>
              <div
                role="group"
                aria-label={t("quiz.gridLabel")}
                className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-3"
              >
                {group.questions.map((question) => {
                  const state = cardState(question.id, progress);
                  return (
                    <button
                      key={question.id}
                      type="button"
                      disabled={locked}
                      onClick={() => onOpen(question.id)}
                      aria-label={
                        locked
                          ? t("quiz.cardAria", {
                              n: question.number,
                              state: t("quiz.stageLocked"),
                            })
                          : t("quiz.cardAria", {
                              n: question.number,
                              state: t(`quiz.${STATE_KEY[state]}`),
                            })
                      }
                      className={[
                        "group relative flex min-h-[96px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-2 text-center shadow-card transition duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:min-h-[112px] sm:p-3",
                        locked
                          ? "cursor-not-allowed border-line bg-surface-2/40 opacity-60"
                          : "hover:-translate-y-0.5",
                        CARD_STYLES[state],
                      ].join(" ")}
                    >
                      <span
                        className={`font-display text-[26px] font-extrabold leading-none sm:text-3xl ${CARD_NUMBER_STYLES[state]}`}
                      >
                        {pad(question.number)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold leading-tight sm:text-[11px] ${locked ? "text-faint" : CARD_LABEL_STYLES[state]}`}
                      >
                        {locked ? (
                          <>
                            <Lock size={12} aria-hidden="true" />
                            {t("quiz.stageLocked")}
                          </>
                        ) : (
                          <>
                            <StateIcon state={state} size={12} />
                            {t(`quiz.${STATE_KEY[state]}`)}
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- ResultView */

interface ResultViewProps {
  result: TestSessionResult;
  mode: "game" | "history";
  onRestart: () => void;
  onBack: () => void;
  onOpenQuestion: (question: TestQuestionResult, total: number) => void;
}

function ResultView({ result, mode, onRestart, onBack, onOpenQuestion }: ResultViewProps) {
  const { t, lang } = useLanguage();
  const questions = useMemo(
    () => [...result.questions].sort((a, b) => a.number - b.number),
    [result.questions],
  );
  const total = questions.length || result.max_score;
  const revealedCount = questions.filter((q) => q.revealed).length;
  const wrongCount = questions.filter((q) => !q.is_correct && !q.revealed).length;
  const correctCount = questions.filter((q) => q.is_correct).length;
  const message =
    result.percentage >= 90
      ? t("quiz.resultExcellent")
      : result.percentage >= 60
        ? t("quiz.resultGood")
        : t("quiz.resultLow");

  const summaryTiles = [
    {
      label: t("quiz.resultScoreLabel"),
      value: correctCount,
      icon: CheckCircle2,
      box: "border-success/30 bg-success-soft",
      iconClass: "text-success",
      valueClass: "text-success",
    },
    {
      label: t("quiz.resultWrongLabel"),
      value: wrongCount,
      icon: XCircle,
      box: "border-danger/30 bg-danger-soft",
      iconClass: "text-danger",
      valueClass: "text-danger",
    },
    {
      label: t("quiz.resultRevealedLabel"),
      value: revealedCount,
      icon: Lightbulb,
      box: "border-info/30 bg-info-soft",
      iconClass: "text-info",
      valueClass: "text-info",
    },
  ];

  return (
    <div className="space-y-7">
      {/* Summary */}
      <section className="card overflow-hidden">
        <div className="brand-gradient relative overflow-hidden p-6 text-white sm:p-8">
          <div className="hero-grid pointer-events-none absolute inset-0 opacity-45" aria-hidden="true" />
          <div
            className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-sky/30 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative flex flex-col items-start gap-7 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-sky-100 backdrop-blur-sm">
                  {mode === "game" ? <Trophy size={14} /> : <Award size={14} />}
                  {mode === "game" ? t("quiz.kicker") : t("quiz.historyReviewTitle")}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/90">
                  <Clock size={12} />
                  {formatDateTime(result.completed_at, lang)}
                </span>
              </div>
              <h1 className="mt-4 text-balance font-display text-3xl font-extrabold leading-tight sm:text-4xl">
                {mode === "game" ? t("quiz.resultTitle") : t("quiz.historyReviewTitle")}
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-sky-50/90">
                {mode === "game" ? t("quiz.resultSubtitle") : result.law_title}
              </p>
              {mode === "game" ? (
                <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-sm font-semibold text-white backdrop-blur-sm">
                  <Scale size={15} className="text-sky-200" />
                  {result.law_title}
                </p>
              ) : null}
              <p className="mt-3 max-w-xl text-sm font-medium text-sky-100">{message}</p>
            </div>
            <ScoreRing percent={result.percentage} />
          </div>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-6">
          {summaryTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <div key={tile.label} className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 ${tile.box}`}>
                <Icon size={22} className={`shrink-0 ${tile.iconClass}`} />
                <div className="min-w-0">
                  <div className={`font-display text-2xl font-extrabold leading-none ${tile.valueClass}`}>
                    {tile.value}
                  </div>
                  <div className="mt-1.5 text-xs leading-tight text-muted">{tile.label}</div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-sm font-semibold text-ink">
            {t("quiz.resultScoreLabel")}: <span className="text-gold-strong">{result.score}</span> /{" "}
            {result.max_score}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {mode === "game" ? (
              <button type="button" onClick={onBack} className="btn-ghost justify-center">
                <ArrowLeft size={16} />
                {t("quiz.toOverview")}
              </button>
            ) : (
              <button type="button" onClick={onBack} className="btn-ghost justify-center">
                <ArrowLeft size={16} />
                {t("quiz.historyBack")}
              </button>
            )}
            <button type="button" onClick={onRestart} className="btn-gold justify-center">
              <RotateCcw size={16} />
              {t("quiz.retry")}
            </button>
          </div>
        </div>
      </section>

      {/* Review list */}
      <section aria-labelledby="quiz-review-title">
        <div className="mb-4 max-w-3xl">
          <h2
            id="quiz-review-title"
            className="flex items-center gap-2 font-display text-2xl font-bold text-ink"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-soft text-gold">
              <ListChecks size={18} />
            </span>
            {t("quiz.reviewTitle")}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{t("quiz.reviewHint")}</p>
        </div>

        <div className="grid gap-2.5 lg:grid-cols-2">
          {questions.map((q) => {
            const state: CardState = q.revealed ? "revealed" : q.is_correct ? "correct" : "wrong";
            const label = t(`quiz.${STATE_KEY[state]}`);
            return (
              <button
                key={`${q.number}-${q.id}`}
                type="button"
                onClick={() => onOpenQuestion(q, total)}
                className="group flex w-full items-start gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-gold/40 hover:shadow-card-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
              >
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-display text-sm font-extrabold ${CARD_STYLES[state]} ${CARD_NUMBER_STYLES[state]}`}
                >
                  {pad(q.number)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block text-[13.5px] font-medium leading-snug text-ink">
                    {q.prompt}
                  </span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                    <span className={`inline-flex items-center gap-1 font-bold ${CARD_LABEL_STYLES[state]}`}>
                      <StateIcon state={state} size={12} />
                      {label}
                    </span>
                    <span
                      className={`badge inline-flex items-center gap-1 border ${LEVEL_BADGE_STYLES[questionDifficulty(q)]}`}
                    >
                      <Gauge size={11} aria-hidden="true" />
                      {t(LEVEL_KEY[questionDifficulty(q)])}
                    </span>
                    <span className="text-faint">·</span>
                    <span className="text-faint">
                      {q.law_short_title} · {t("quiz.articleRef", { n: q.article_number })}
                    </span>
                  </span>
                </span>
                <ChevronRight
                  size={17}
                  className="mt-1.5 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-gold"
                />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ Page */

export function QuizPage() {
  const { t, lang } = useLanguage();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const autoStartRef = useRef(new URLSearchParams(location.search).get("play") === "1");
  const tRef = useRef(t);
  tRef.current = t;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [game, setGame] = useState<GameOverview | null>(null);
  const [tests, setTests] = useState<TestsOverview | null>(null);
  const [history, setHistory] = useState<TestHistoryItem[] | null>(null);
  const [historyBusyId, setHistoryBusyId] = useState<number | null>(null);
  const [historyDetail, setHistoryDetail] = useState<{
    item: TestHistoryItem;
    result: TestSessionResult;
  } | null>(null);

  const [progress, setProgress] = useState<StoredProgress | null>(null);
  const [screen, setScreen] = useState<Screen>("overview");

  const [activeId, setActiveId] = useState<number | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [review, setReview] = useState<{
    question: DialogQuestion;
    answer: AnswerView;
    total: number;
  } | null>(null);

  const gameRef = useRef<GameOverview | null>(null);
  const progressRef = useRef<StoredProgress | null>(null);
  const completingRef = useRef(false);

  const applyProgress = useCallback((next: StoredProgress) => {
    progressRef.current = next;
    setProgress(next);
    writeProgress(next);
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const data = await api.testHistory(20);
      setHistory(data.items);
    } catch {
      setHistory((prev) => prev ?? []);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [gameData, testsData] = await Promise.all([
        api.game(),
        api.tests().catch(() => null),
      ]);
      gameRef.current = gameData;
      setGame(gameData);
      setTests(testsData);

      const stored = readProgress();
      let initial = stored ? reconcileProgress(stored, gameData.questions) : null;
      const autoStart = autoStartRef.current;
      autoStartRef.current = false;
      if (autoStart && (!initial || (initial.completed && initial.result))) {
        // «Начать игру» from the home page: an unfinished game is resumed,
        // a finished one is replaced by a fresh attempt.
        initial = createProgress(gameData.total);
        writeProgress(initial);
      }
      progressRef.current = initial;
      setProgress(initial);
      if (autoStart) navigate("/quiz", { replace: true });

      if (initial?.completed && initial.result) setScreen("result");
      else if (initial?.started) setScreen("game");
      else setScreen("overview");
      void loadHistory();
    } catch (err) {
      setLoadError(errorText(err, tRef.current("api.generic"), tRef.current("api.network")));
    } finally {
      setLoading(false);
    }
  }, [loadHistory, navigate]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goScreen = useCallback((next: Screen) => {
    setScreen(next);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const startFresh = useCallback(() => {
    if (!gameRef.current) return;
    const fresh = createProgress(gameRef.current.total);
    applyProgress(fresh);
    setActiveId(null);
    setReview(null);
    setHistoryDetail(null);
    setSaveError(null);
    setDialogError(null);
    setBusy(null);
    setConfirmRestart(false);
    goScreen("game");
  }, [applyProgress, goScreen]);

  const requestRestart = useCallback(() => {
    const current = progressRef.current;
    if (current?.started && !current.completed) {
      setConfirmRestart(true);
    } else {
      startFresh();
    }
  }, [startFresh]);

  const startGame = useCallback(() => {
    startFresh();
  }, [startFresh]);

  const resumeGame = useCallback(() => {
    goScreen("game");
  }, [goScreen]);

  /* ------------------------------------------------------- game completion */

  const finishGame = useCallback(async () => {
    const currentGame = gameRef.current;
    const currentProgress = progressRef.current;
    if (!currentGame || !currentProgress || completingRef.current) return;
    const answers: GameAnswerInput[] = [];
    for (const question of currentGame.questions) {
      const result = currentProgress.results[question.id];
      if (!result) return;
      answers.push({
        question_id: question.id,
        option_id: result.selected_option_id ?? null,
        revealed: result.revealed,
      });
    }
    if (answers.length === 0) return;
    completingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await api.completeGame(answers);
      const latest = progressRef.current ?? currentProgress;
      applyProgress({
        ...latest,
        completed: true,
        session_id: result.session_id,
        result,
        drafts: {},
      });
      toast(tRef.current("quiz.historyUpdated"), "success");
      setActiveId(null);
      setReview(null);
      goScreen("result");
      void loadHistory();
    } catch (err) {
      setSaveError(
        errorText(err, tRef.current("api.generic"), tRef.current("api.network")),
      );
    } finally {
      completingRef.current = false;
      setSaving(false);
    }
  }, [applyProgress, goScreen, loadHistory, toast]);

  const activeQuestion = useMemo(
    () => (activeId == null ? null : game?.questions.find((q) => q.id === activeId) ?? null),
    [activeId, game],
  );

  const allAnswered = useMemo(
    () =>
      Boolean(
        game &&
          game.questions.length > 0 &&
          progress &&
          game.questions.every((q) => Boolean(progress.results[q.id])),
      ),
    [game, progress],
  );

  // Finish the game automatically once all cards are answered and the last
  // explanation has been closed by the player.
  useEffect(() => {
    if (screen !== "game" || !game || !progress) return;
    if (progress.completed || progress.result) return;
    if (!allAnswered || activeId !== null || saveError || completingRef.current) return;
    void finishGame();
  }, [screen, game, progress, allAnswered, activeId, saveError, finishGame]);

  /* ------------------------------------------------------------ dialog flow */

  const openQuestion = useCallback(
    (questionId: number) => {
      const deck = gameRef.current?.questions ?? [];
      const question = deck.find((q) => q.id === questionId);
      if (question) {
        const groups = stageGroupsOf(deck);
        const current = currentStageIndexOf(groups, progressRef.current);
        if (stageIndexOf(questionDifficulty(question)) > current) {
          toast(tRef.current("quiz.stageLocked"), "info");
          return;
        }
      }
      setDialogError(null);
      setBusy(null);
      setActiveId(questionId);
    },
    [toast],
  );

  const closeDialog = useCallback(() => {
    setActiveId(null);
    setBusy(null);
    setDialogError(null);
  }, []);

  const handleSelect = useCallback(
    (optionId: number) => {
      if (activeId == null || busy !== null) return;
      const current = progressRef.current;
      const question = gameRef.current?.questions.find((q) => q.id === activeId);
      if (!current || !question) return;
      if (current.results[activeId]) return;
      if (!question.options.some((o) => o.id === optionId)) return;
      if (current.drafts[activeId] === optionId) return;
      applyProgress({ ...current, drafts: { ...current.drafts, [activeId]: optionId } });
    },
    [activeId, applyProgress, busy],
  );

  const storeChecked = useCallback(
    (questionId: number, response: TestCheckResponse) => {
      const current = progressRef.current;
      if (!current) return;
      const drafts = { ...current.drafts };
      delete drafts[questionId];
      applyProgress({
        ...current,
        results: { ...current.results, [questionId]: response },
        drafts,
      });
    },
    [applyProgress],
  );

  const handleConfirm = useCallback(async () => {
    if (activeId == null || busy !== null) return;
    const questionId = activeId;
    const optionId = progressRef.current?.drafts[questionId] ?? null;
    if (optionId == null) return;
    setBusy("check");
    setDialogError(null);
    try {
      const response = await api.checkAnswer(questionId, optionId);
      storeChecked(questionId, response);
    } catch (err) {
      setDialogError(
        errorText(err, tRef.current("quiz.errorCheck"), tRef.current("api.network")),
      );
    } finally {
      setBusy(null);
    }
  }, [activeId, busy, storeChecked]);

  const handleReveal = useCallback(async () => {
    if (activeId == null || busy !== null) return;
    const questionId = activeId;
    if (progressRef.current?.drafts[questionId] == null) return;
    setBusy("reveal");
    setDialogError(null);
    try {
      const response = await api.checkAnswer(questionId, null);
      storeChecked(questionId, response);
    } catch (err) {
      setDialogError(
        errorText(err, tRef.current("quiz.errorCheck"), tRef.current("api.network")),
      );
    } finally {
      setBusy(null);
    }
  }, [activeId, busy, storeChecked]);

  const hasNextQuestion = useMemo(() => {
    if (!game || activeId == null) return false;
    return game.questions.some(
      (q) => q.id !== activeId && !progress?.results[q.id],
    );
  }, [game, activeId, progress]);

  const handleNext = useCallback(() => {
    const questions = gameRef.current?.questions ?? [];
    const currentProgress = progressRef.current;
    const index = questions.findIndex((q) => q.id === activeId);
    const ordered =
      index >= 0
        ? [...questions.slice(index + 1), ...questions.slice(0, index)]
        : questions;
    const next = ordered.find((q) => !currentProgress?.results[q.id]);
    setDialogError(null);
    setBusy(null);
    if (next) {
      setActiveId(next.id);
    } else {
      setActiveId(null);
    }
  }, [activeId]);

  /* ----------------------------------------------------------- history flow */

  const openHistoryItem = useCallback(
    async (item: TestHistoryItem) => {
      setHistoryBusyId(item.session_id);
      try {
        const result = await api.testSession(item.session_id);
        setHistoryDetail({ item, result });
        setReview(null);
        goScreen("history");
      } catch (err) {
        toast(
          errorText(err, tRef.current("quiz.historyError"), tRef.current("api.network")),
          "error",
        );
      } finally {
        setHistoryBusyId(null);
      }
    },
    [goScreen, toast],
  );

  const openResultQuestion = useCallback(
    (question: TestQuestionResult, total: number, lawTitle: string) => {
      setReview({
        question: dialogQuestionFromResult(question),
        answer: answerFromResultQuestion(question, lawTitle),
        total,
      });
    },
    [],
  );

  /* ------------------------------------------------------------ escape etc. */

  useEffect(() => {
    if (!confirmRestart) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setConfirmRestart(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmRestart]);

  useEffect(() => {
    if (screen === "game") setConfirmRestart(false);
  }, [screen]);

  const summary = useMemo(
    () => summarizeProgress(progress, game?.total),
    [progress, game],
  );

  /* Stage transition banner: shown when a difficulty stage is completed. */
  const [stageBanner, setStageBanner] = useState<Difficulty | null>(null);
  const prevStageRef = useRef(0);

  useEffect(() => {
    if (screen !== "game" || !game || !progress) return;
    const groups = stageGroupsOf(game.questions);
    const index = currentStageIndexOf(groups, progress);
    if (index > prevStageRef.current && index < groups.length) {
      setStageBanner(groups[index].stage.level);
    }
    prevStageRef.current = index;
  }, [screen, game, progress]);

  useEffect(() => {
    if (!stageBanner) return;
    const timer = window.setTimeout(() => setStageBanner(null), 2600);
    return () => window.clearTimeout(timer);
  }, [stageBanner]);

  /* ---------------------------------------------------------------- render */

  if (loading && !game) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="card p-6 sm:p-8">
          <Skeleton className="h-5 w-32 rounded-full" />
          <Skeleton className="mt-4 h-9 w-2/3 max-w-md" />
          <Skeleton className="mt-3 h-4 w-full max-w-xl" />
          <Skeleton className="mt-2 h-4 w-4/5 max-w-lg" />
          <div className="mt-6 flex flex-wrap gap-2">
            <Skeleton className="h-11 w-40 rounded-xl" />
            <Skeleton className="h-11 w-40 rounded-xl" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-3">
          {Array.from({ length: 30 }).map((_, index) => (
            <Skeleton key={index} className="h-[100px] rounded-2xl sm:h-[112px]" />
          ))}
        </div>
      </div>
    );
  }

  if (loadError && !game) {
    return (
      <div className="space-y-6">
        <div>
          <span className="kicker">{t("quiz.kicker")}</span>
          <h1 className="mt-2 font-display text-3xl font-extrabold text-ink sm:text-4xl">
            {t("quiz.title")}
          </h1>
        </div>
        <ErrorState
          title={t("quiz.loadError")}
          message={loadError}
          onRetry={() => void load()}
        />
      </div>
    );
  }

  if (!game) return null;

  const answeredAll = allAnswered;

  let dialogNode: ReactNode = null;
  if (screen === "game" && activeQuestion && progress) {
    dialogNode = (
      <QuestionDialog
        key={`game-${activeQuestion.id}`}
        question={activeQuestion}
        total={game.questions.length}
        result={progress.results[activeQuestion.id] ?? null}
        chosenOptionId={progress.drafts[activeQuestion.id] ?? null}
        review={false}
        busy={busy}
        error={dialogError}
        hasNext={hasNextQuestion}
        onSelect={handleSelect}
        onConfirm={() => void handleConfirm()}
        onReveal={() => void handleReveal()}
        onClose={closeDialog}
        onNext={handleNext}
      />
    );
  } else if (review) {
    dialogNode = (
      <QuestionDialog
        key={`review-${review.question.number}-${review.question.id}`}
        question={review.question}
        total={review.total}
        result={review.answer}
        chosenOptionId={null}
        review
        busy={null}
        error={null}
        hasNext={false}
        onSelect={() => undefined}
        onConfirm={() => undefined}
        onReveal={() => undefined}
        onClose={() => setReview(null)}
        onNext={() => setReview(null)}
      />
    );
  }

  const showSaving = screen === "game" && answeredAll && activeId === null;
  const activeResult = progress?.result ?? null;

  return (
    <>
      {screen === "overview" ? (
        <OverviewView
          tests={tests}
          questions={game.questions}
          history={history}
          historyBusyId={historyBusyId}
          progress={progress}
          onStart={startGame}
          onResume={resumeGame}
          onRestart={requestRestart}
          onViewResult={() => goScreen("result")}
          onOpenHistory={(item) => void openHistoryItem(item)}
        />
      ) : null}

      {screen === "game" ? (
        showSaving ? (
          <div className="mx-auto max-w-xl py-6">
            <div className="card p-8 text-center">
              {saving || !saveError ? (
                <>
                  <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gold-soft text-gold">
                    <Loader2 size={30} className="animate-spin" />
                  </span>
                  <h1 className="mt-4 font-display text-2xl font-bold text-ink">
                    {t("quiz.savingTitle")}
                  </h1>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{t("quiz.savingText")}</p>
                </>
              ) : (
                <>
                  <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-danger-soft text-danger">
                    <AlertCircle size={30} />
                  </span>
                  <h1 className="mt-4 font-display text-2xl font-bold text-ink">
                    {t("quiz.saveErrorTitle")}
                  </h1>
                  <p className="mt-2 text-sm leading-relaxed text-danger">{saveError}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">
                    {t("quiz.saveErrorText")}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSaveError(null);
                      void finishGame();
                    }}
                    disabled={saving}
                    className="btn-gold mx-auto mt-5"
                  >
                    {saving ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <RotateCcw size={16} />
                    )}
                    {t("quiz.saveRetry")}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <GameField
            questions={game.questions}
            progress={progress}
            summary={summary}
            onOpen={openQuestion}
            onRestart={requestRestart}
          />
        )
      ) : null}

      {screen === "result" && activeResult ? (
        <ResultView
          result={activeResult}
          mode="game"
          onRestart={startFresh}
          onBack={() => {
            setReview(null);
            goScreen("overview");
          }}
          onOpenQuestion={(question, total) =>
            openResultQuestion(question, total, activeResult.law_title)
          }
        />
      ) : null}

      {screen === "history" && historyDetail ? (
        <ResultView
          result={historyDetail.result}
          mode="history"
          onRestart={startFresh}
          onBack={() => {
            setReview(null);
            goScreen("overview");
          }}
          onOpenQuestion={(question, total) =>
            openResultQuestion(question, total, historyDetail.result.law_title)
          }
        />
      ) : null}

      {/* The overview is also the fallback when a result screen has no data. */}
      {screen === "result" && !activeResult ? (
        <OverviewView
          tests={tests}
          questions={game.questions}
          history={history}
          historyBusyId={historyBusyId}
          progress={progress}
          onStart={startGame}
          onResume={resumeGame}
          onRestart={requestRestart}
          onViewResult={() => goScreen("result")}
          onOpenHistory={(item) => void openHistoryItem(item)}
        />
      ) : null}

      <AnimatePresence>
        {stageBanner && screen === "game" ? (
          <motion.div
            key={stageBanner}
            className="pointer-events-none fixed inset-0 z-[75] flex items-center justify-center p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="card flex flex-col items-center gap-1.5 px-8 py-6 text-center shadow-card-hover"
              initial={{ scale: 0.85, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: -8 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold-soft text-gold">
                <Gauge size={22} aria-hidden="true" />
              </span>
              <p className="kicker mt-1">{t("quiz.levelUpTitle")}</p>
              <p
                className={`font-display text-3xl font-extrabold ${LEVEL_BADGE_STYLES[stageBanner].split(" ").pop()}`}
              >
                {t(LEVEL_KEY[stageBanner])}
              </p>
              <p className="text-sm font-semibold text-muted">
                {t("quiz.levelUpText", {
                  level: t(LEVEL_KEY[stageBanner]),
                  from: SESSION_STAGES[stageIndexOf(stageBanner)].from,
                  to: SESSION_STAGES[stageIndexOf(stageBanner)].to,
                })}
              </p>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>{dialogNode}</AnimatePresence>

      {confirmRestart ? (
        <motion.div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-[#0B0720]/70 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmRestart(false);
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quiz-restart-title"
            className="card w-full max-w-md p-6"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-warning-soft text-warning">
              <RotateCcw size={20} />
            </span>
            <h2 id="quiz-restart-title" className="mt-3 font-display text-lg font-bold text-ink">
              {t("quiz.restartConfirmTitle")}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {t("quiz.restartConfirmText")}
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirmRestart(false)}
                className="btn-ghost justify-center"
                autoFocus
              >
                {t("quiz.cancel")}
              </button>
              <button type="button" onClick={startFresh} className="btn-gold justify-center">
                <RotateCcw size={16} />
                {t("quiz.restartConfirmYes")}
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}

      {/* Keep the active language referenced so the page re-renders on switch. */}
      <span className="sr-only" data-quiz-lang={lang} />
    </>
  );
}
