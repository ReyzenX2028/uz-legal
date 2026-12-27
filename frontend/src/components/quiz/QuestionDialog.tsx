import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  CircleDot,
  Gauge,
  Lightbulb,
  Loader2,
  Quote,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import type { GameOption } from "../../api/types";
import {
  LEVEL_BADGE_STYLES,
  LEVEL_KEY,
  questionDifficulty,
} from "../../utils/difficulty";
import { useLanguage } from "../../context/LanguageContext";

/** Everything shown after an answer: explanation, wrong-option feedback and source. */
export interface AnswerView {
  selected_option_id: number | null;
  correct_option_id: number;
  is_correct: boolean | null;
  revealed: boolean;
  explanation: string;
  wrong_explanation: string | null;
  source_quote: string;
  article_id: number;
  article_number: string;
  article_title: string;
  law_id: number;
  law_short_title: string;
  law_number: string;
  law_title: string;
}

export interface DialogQuestion {
  id: number;
  number: number;
  prompt: string;
  topic: string;
  difficulty?: string;
  kind?: string;
  options: GameOption[];
}

const KIND_KEYS: Record<string, string> = {
  standard: "quiz.kindStandard",
  find_true: "quiz.kindFindTrue",
  situation: "quiz.kindSituation",
  comparison: "quiz.kindComparison",
};

interface QuestionDialogProps {
  question: DialogQuestion;
  total: number;
  /** Confirmed answer (playing mode after check, or stored result in review mode). */
  result: AnswerView | null;
  /** Chosen option before confirmation. */
  chosenOptionId: number | null;
  /** True when the dialog only displays an already stored answer. */
  review: boolean;
  busy: "check" | "reveal" | null;
  error: string | null;
  hasNext: boolean;
  onSelect: (optionId: number) => void;
  onConfirm: () => void;
  onReveal: () => void;
  onClose: () => void;
  onNext: () => void;
}

type OptionState = "idle" | "picked" | "correct" | "wrong" | "info";

/** Question topics are stored in Russian in the database; UI labels are localised. */
const TOPIC_KEYS: Record<string, string> = {
  "Понимание содержания": "understanding",
  "Полномочия и обязанности": "powers",
  "Условия и требования": "requirements",
  "Практическая ситуация": "situation",
};

const OPTION_STYLES: Record<OptionState, string> = {
  idle: "border-line bg-surface-2/50 text-ink",
  picked: "border-gold bg-gold-soft text-ink ring-2 ring-gold/30",
  correct: "border-success/60 bg-success-soft text-ink",
  wrong: "border-danger/60 bg-danger-soft text-ink",
  info: "border-info/60 bg-info-soft text-ink",
};

const BADGE_STYLES: Record<OptionState, string> = {
  idle: "border border-line bg-surface text-muted",
  picked: "border border-gold bg-gold text-white",
  correct: "border border-success/40 bg-surface text-success",
  wrong: "border border-danger/40 bg-surface text-danger",
  info: "border border-info/40 bg-surface text-info",
};

export function QuestionDialog({
  question,
  total,
  result,
  chosenOptionId,
  review,
  busy,
  error,
  hasNext,
  onSelect,
  onConfirm,
  onReveal,
  onClose,
  onNext,
}: QuestionDialogProps) {
  const { t } = useLanguage();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = `quiz-dialog-title-${question.id}`;
  const checked = result !== null;
  const interactive = !checked && !review && busy === null;
  const correctOption = result
    ? question.options.find((o) => o.id === result.correct_option_id) ?? null
    : null;
  const chosenOption = !result && chosenOptionId != null
    ? question.options.find((o) => o.id === chosenOptionId) ?? null
    : null;

  // Lock scrolling, move focus into the dialog and restore it to the card on close.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (busy === null) {
          event.preventDefault();
          onClose();
        }
        return;
      }
      if (event.key !== "Tab") return;
      const root = panelRef.current;
      if (!root) return;
      const nodes = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === root)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  function optionState(option: GameOption): OptionState {
    if (!result) {
      return chosenOptionId === option.id ? "picked" : "idle";
    }
    const isCorrect = option.id === result.correct_option_id;
    if (result.revealed) return isCorrect ? "info" : "idle";
    if (isCorrect) return "correct";
    if (option.id === result.selected_option_id) return "wrong";
    return "idle";
  }

  const banner = result
    ? result.revealed
      ? {
          box: "border-info/35 bg-info-soft",
          icon: <Lightbulb size={20} className="text-info" />,
          title: t("quiz.resultRevealed"),
          titleClass: "text-info",
        }
      : result.is_correct
        ? {
            box: "border-success/35 bg-success-soft",
            icon: <CheckCircle2 size={20} className="text-success" />,
            title: t("quiz.resultCorrect"),
            titleClass: "text-success",
          }
        : {
            box: "border-danger/35 bg-danger-soft",
            icon: <XCircle size={20} className="text-danger" />,
            title: t("quiz.resultWrong"),
            titleClass: "text-danger",
          }
    : null;

  return (
    <motion.div
      className="fixed inset-0 z-[80] flex items-end justify-center overflow-y-auto bg-[#0B0720]/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && busy === null) onClose();
      }}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-line bg-surface p-5 shadow-card-hover outline-none sm:rounded-3xl sm:p-7"
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.98 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-gold/10 to-transparent"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold-soft px-3 py-1 text-xs font-bold text-gold-strong">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gold text-[11px] text-white">
                  {question.number}
                </span>
                {t("quiz.dialogKicker", { n: question.number, total })}
              </span>
              {question.topic ? (
                <span className="badge border border-line bg-surface-2 text-muted">
                  {TOPIC_KEYS[question.topic]
                    ? t(`quiz.topics.${TOPIC_KEYS[question.topic]}`)
                    : question.topic}
                </span>
              ) : null}
              {(() => {
                const level = questionDifficulty(question);
                return (
                  <span
                    className={`badge inline-flex items-center gap-1 border ${LEVEL_BADGE_STYLES[level]}`}
                  >
                    <Gauge size={12} aria-hidden="true" />
                    {t(LEVEL_KEY[level])}
                  </span>
                );
              })()}
              {question.kind && KIND_KEYS[question.kind] ? (
                <span className="badge border border-line bg-surface-2 text-muted">
                  {t(KIND_KEYS[question.kind])}
                </span>
              ) : null}
            </div>
            <h2
              id={titleId}
              className="mt-3 text-pretty font-display text-lg font-bold leading-snug text-ink sm:text-[22px]"
            >
              {question.prompt}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy !== null}
            aria-label={t("quiz.dialogClose")}
            className="shrink-0 rounded-xl border border-line bg-surface-2/70 p-2 text-muted transition hover:border-gold/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Options */}
        <div className="relative mt-5 space-y-2.5" role="group" aria-labelledby={titleId}>
          {question.options.map((option) => {
            const state = optionState(option);
            const isWrongSelected =
              state === "wrong" && result?.selected_option_id === option.id;
            const muted = checked && state === "idle";
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={state === "picked" || isWrongSelected}
                disabled={!interactive}
                onClick={() => onSelect(option.id)}
                className={[
                  "flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition sm:p-4",
                  OPTION_STYLES[state],
                  muted ? "opacity-70" : "",
                  interactive
                    ? "cursor-pointer hover:border-gold/60 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
                    : "cursor-default",
                ].join(" ")}
              >
                <span
                  className={[
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold",
                    BADGE_STYLES[state],
                  ].join(" ")}
                  aria-hidden="true"
                >
                  {option.label}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-medium leading-relaxed text-ink sm:text-[15px]">
                    {option.text}
                  </span>
                </span>
                <span className="mt-1 shrink-0" aria-hidden="true">
                  {state === "picked" ? (
                    <CircleDot size={19} className="text-gold" />
                  ) : state === "correct" ? (
                    <CheckCircle2 size={19} className="text-success" />
                  ) : state === "wrong" ? (
                    <XCircle size={19} className="text-danger" />
                  ) : state === "info" ? (
                    <Lightbulb size={19} className="text-info" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm text-danger"
          >
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {/* Result + analysis */}
        {result && banner ? (
          <div className="mt-5 space-y-3">
            <div className={`flex items-start gap-3 rounded-2xl border p-4 ${banner.box}`}>
              <span className="mt-0.5 shrink-0">{banner.icon}</span>
              <div className="min-w-0">
                <p className={`font-display text-base font-bold ${banner.titleClass}`}>
                  {banner.title}
                </p>
                {result.revealed ? (
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    {t("quiz.revealedNote")}
                  </p>
                ) : result.is_correct ? (
                  <p className="mt-1 text-sm leading-relaxed text-ink">
                    <span className="font-semibold">{t("quiz.yourAnswer")}:</span>{" "}
                    {correctOption ? `${correctOption.label} — ${correctOption.text}` : "—"}
                  </p>
                ) : (
                  <p className="mt-1 text-sm leading-relaxed text-ink">
                    <span className="font-semibold">{t("quiz.correctAnswer")}:</span>{" "}
                    {correctOption ? `${correctOption.label} — ${correctOption.text}` : "—"}
                  </p>
                )}
              </div>
            </div>

            {!result.revealed && !result.is_correct && result.wrong_explanation ? (
              <section className="rounded-2xl border border-danger/25 bg-danger-soft p-4">
                <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-danger">
                  <AlertCircle size={14} />
                  {t("quiz.wrongWhyTitle")}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink">
                  {result.wrong_explanation}
                </p>
              </section>
            ) : null}

            <section className="rounded-2xl border border-success/25 bg-success-soft p-4">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-success">
                <CheckCircle2 size={14} />
                {t("quiz.whyCorrectTitle")}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink">{result.explanation}</p>
            </section>

            <section className="rounded-2xl border border-line bg-surface-2/50 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="badge bg-gold-soft text-gold-strong"
                  title={result.law_title}
                >
                  <BookOpen size={12} />
                  {result.law_short_title} · {result.law_number}
                </span>
                <span className="badge border border-line bg-surface text-muted">
                  {t("quiz.articleRef", { n: result.article_number })}
                </span>
                <span className="min-w-0 flex-1 basis-40 truncate text-sm font-semibold text-ink">
                  {result.article_title}
                </span>
              </div>
              <h3 className="mt-3 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                <Quote size={13} className="text-gold" />
                {t("quiz.sourceTitle")}
              </h3>
              <blockquote className="mt-1.5 whitespace-pre-line border-l-2 border-gold/50 pl-3 font-serif text-[15px] leading-relaxed text-ink">
                {result.source_quote}
              </blockquote>
              <div className="mt-3">
                <Link
                  to={`/articles/${result.article_id}`}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gold-strong transition hover:bg-gold-soft"
                >
                  <span>{t("quiz.openArticle")}</span>
                  <ArrowUpRight size={14} />
                </Link>
              </div>
            </section>
          </div>
        ) : null}

        {/* Footer actions */}
        {review ? (
          <div className="mt-6 flex justify-end border-t border-line pt-5">
            <button type="button" onClick={onClose} className="btn-ghost w-full justify-center sm:w-auto">
              {t("quiz.backToField")}
            </button>
          </div>
        ) : !checked ? (
          <div className="mt-6 border-t border-line pt-5">
            <p className="mb-3 text-xs leading-relaxed text-faint" aria-live="polite">
              {chosenOption
                ? `${t("quiz.yourAnswer")}: ${chosenOption.label} — ${chosenOption.text}. ${t("quiz.revealHint")}`
                : t("quiz.chooseHint")}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={onReveal}
                disabled={!chosenOptionId || busy !== null}
                title={!chosenOptionId ? t("quiz.chooseHint") : t("quiz.revealHint")}
                className="btn-ghost justify-center"
              >
                {busy === "reveal" ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Lightbulb size={16} />
                )}
                {busy === "reveal" ? t("quiz.revealing") : t("quiz.reveal")}
              </button>
              <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy !== null}
                  className="btn-quiet justify-center"
                >
                  {t("quiz.backToField")}
                </button>
                <button
                  type="button"
                  onClick={onConfirm}
                  disabled={!chosenOptionId || busy !== null}
                  className="btn-gold justify-center"
                >
                  {busy === "check" ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={16} />
                  )}
                  {busy === "check" ? t("quiz.checking") : t("quiz.confirm")}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-6 flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" onClick={onClose} className="btn-ghost justify-center">
              {t("quiz.backToField")}
            </button>
            <button type="button" onClick={onNext} className="btn-gold justify-center">
              {hasNext ? t("quiz.nextQuestion") : t("quiz.toSummary")}
              <ArrowRight size={16} />
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
