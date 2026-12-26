import {
  AlertTriangle,
  CheckCircle2,
  Eraser,
  HelpCircle,
  Loader2,
  MessageSquareText,
  Send,
  Sparkles,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { AssistantResponse } from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { LegalTextNotice } from "../components/LegalTextNotice";
import { PageHeader } from "../components/PageHeader";
import { Reveal } from "../components/Reveal";
import { SourceCard } from "../components/SourceCard";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";

interface Turn {
  id: number;
  question: string;
  response: AssistantResponse | null;
  error: string | null;
}

function errorMessage(err: unknown, networkText: string): string {
  if (err instanceof ApiError && err.code === "network") return networkText;
  if (err instanceof Error) return err.message;
  return networkText;
}

function statusStyle(status: AssistantResponse["status"]): string {
  if (status === "answered") return "border-success/35 bg-success-soft text-success";
  if (status === "insufficient") return "border-warning/35 bg-warning-soft text-warning";
  return "border-info/35 bg-info-soft text-info";
}

function StatusIcon({ status }: { status: AssistantResponse["status"] }) {
  if (status === "answered") return <CheckCircle2 size={13} />;
  if (status === "insufficient") return <AlertTriangle size={13} />;
  return <HelpCircle size={13} />;
}

export function AssistantPage() {
  const { t, dict } = useLanguage();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const nextId = useRef(1);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const autoAsked = useRef(false);

  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim();
      if (question.length === 0) {
        toast(t("assistant.errorEmpty"), "error");
        return;
      }
      if (question.length < 2) {
        toast(t("assistant.errorShort"), "error");
        return;
      }
      setInput("");
      setPending(true);
      try {
        const response = await api.ask(question);
        setTurns((prev) => [...prev, { id: nextId.current++, question, response, error: null }]);
      } catch (err) {
        const message = errorMessage(err, t("api.network"));
        setTurns((prev) => [
          ...prev,
          { id: nextId.current++, question, response: null, error: message },
        ]);
      } finally {
        setPending(false);
        textareaRef.current?.focus();
      }
    },
    [t, toast],
  );

  const retry = useCallback(
    async (turnId: number, question: string) => {
      setPending(true);
      try {
        const response = await api.ask(question);
        setTurns((prev) =>
          prev.map((turn) =>
            turn.id === turnId ? { ...turn, response, error: null } : turn,
          ),
        );
      } catch (err) {
        const message = errorMessage(err, t("api.network"));
        setTurns((prev) =>
          prev.map((turn) => (turn.id === turnId ? { ...turn, error: message } : turn)),
        );
        toast(message, "error");
      } finally {
        setPending(false);
      }
    },
    [t, toast],
  );

  // A question passed from another page (?q=...) is asked once on arrival.
  useEffect(() => {
    if (autoAsked.current) return;
    const q = searchParams.get("q");
    if (q && q.trim().length >= 2) {
      autoAsked.current = true;
      setSearchParams({}, { replace: true });
      void ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A draft passed from an article page ("Спросить помощника") is put into the input
  // for the user to review and send — it is not submitted automatically.
  useEffect(() => {
    const state = location.state as { draft?: string } | null;
    if (state?.draft) {
      setInput(state.draft.slice(0, 1000));
      navigate(location.pathname, { replace: true, state: null });
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    void ask(input);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!pending) void ask(input);
    }
  }

  function onClear() {
    setTurns([]);
    setInput("");
    toast(t("assistant.cleared"), "info");
    textareaRef.current?.focus();
  }

  const exampleQuestions = dict.home.examples;

  return (
    <div>
      <PageHeader
        kicker={t("assistant.kicker")}
        title={t("assistant.title")}
        subtitle={t("assistant.subtitle")}
        icon={<MessageSquareText size={17} />}
        actions={
          turns.length > 0 ? (
            <button type="button" className="btn-ghost" onClick={onClear}>
              <Eraser size={15} />
              {t("assistant.clear")}
            </button>
          ) : null
        }
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 space-y-5">
          {/* Dialog */}
          {turns.length === 0 ? (
            <Reveal>
              <div className="card flex flex-col items-center px-6 py-12 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gold-soft text-gold">
                  <Sparkles size={26} />
                </span>
                <h2 className="mt-4 font-display text-xl font-bold text-ink">
                  {t("assistant.emptyTitle")}
                </h2>
                <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
                  {t("assistant.emptyText")}
                </p>
                <div className="mt-6 flex w-full max-w-2xl flex-col gap-2">
                  {exampleQuestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      disabled={pending}
                      onClick={() => void ask(question)}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-left text-sm font-medium text-ink transition hover:border-gold/50 hover:bg-surface-2 disabled:opacity-60"
                    >
                      <span className="leading-snug">{question}</span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-gold-strong">
                        {t("assistant.askThis")}
                        <Send size={13} />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </Reveal>
          ) : (
            <ol className="space-y-5" aria-live="polite">
              {turns.map((turn) => (
                <li key={turn.id} className="space-y-3">
                  {/* User question */}
                  <div className="flex justify-end">
                    <div className="max-w-[92%] rounded-2xl rounded-br-md border border-gold/25 bg-gold-soft px-4 py-3 sm:max-w-[80%]">
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-gold-strong">
                        {t("assistant.you")}
                      </div>
                      <p className="whitespace-pre-line text-[15px] font-medium leading-relaxed text-ink">
                        {turn.question}
                      </p>
                    </div>
                  </div>

                  {/* Assistant answer */}
                  {turn.response ? (
                    <div className="card overflow-hidden">
                      <div className="flex flex-wrap items-center gap-2.5 border-b border-line bg-surface-2/40 px-4 py-3 sm:px-5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#382078] via-gold to-sky text-white">
                          <MessageSquareText size={16} />
                        </span>
                        <span className="text-sm font-semibold text-ink">
                          {t("assistant.assistant")}
                        </span>
                        <span
                          className={`badge ml-auto border ${statusStyle(turn.response.status)}`}
                        >
                          <StatusIcon status={turn.response.status} />
                          {t(`status.${turn.response.status}`)}
                        </span>
                      </div>

                      <div className="space-y-4 px-4 py-5 sm:px-6">
                        {turn.response.status !== "answered" ? (
                          <h3 className="font-display text-base font-bold text-ink">
                            {turn.response.status === "clarify"
                              ? t("assistant.clarifyTitle")
                              : t("assistant.insufficientTitle")}
                          </h3>
                        ) : null}
                        <p className="whitespace-pre-line text-[15px] leading-[1.8] text-ink">
                          {turn.response.answer}
                        </p>

                        {turn.response.sources.length > 0 ? (
                          <div className="space-y-2.5">
                            <h4 className="kicker">
                              {t("assistant.sourcesTitle")} · {turn.response.sources.length}
                            </h4>
                            {turn.response.sources.map((source) => (
                              <SourceCard key={`${turn.id}-${source.article_id}-${source.label}`} source={source} />
                            ))}
                          </div>
                        ) : null}

                        {turn.response.status !== "answered" &&
                        turn.response.suggestions.length > 0 ? (
                          <div>
                            <h4 className="kicker mb-2">{t("assistant.suggestionsTitle")}</h4>
                            <div className="flex flex-wrap gap-2">
                              {turn.response.suggestions.map((suggestion) => (
                                <button
                                  key={suggestion}
                                  type="button"
                                  disabled={pending}
                                  onClick={() => void ask(suggestion)}
                                  className="chip text-left disabled:opacity-60"
                                >
                                  {suggestion}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        <p className="border-t border-line pt-3 text-[11.5px] leading-relaxed text-faint">
                          {turn.response.disclaimer}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <ErrorState
                      message={turn.error ?? t("api.generic")}
                      onRetry={pending ? undefined : () => void retry(turn.id, turn.question)}
                    />
                  )}
                </li>
              ))}
              {pending ? (
                <li className="card flex items-center gap-3 px-5 py-4 text-sm text-muted">
                  <Loader2 size={18} className="animate-spin text-gold" />
                  {t("assistant.thinking")}
                </li>
              ) : null}
            </ol>
          )}

          {/* Input */}
          <form onSubmit={onSubmit} className="card p-3.5 sm:p-4">
            <label htmlFor="assistant-input" className="sr-only">
              {t("assistant.placeholder")}
            </label>
            <textarea
              id="assistant-input"
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              rows={2}
              maxLength={1000}
              placeholder={t("assistant.placeholder")}
              className="input min-h-[72px] resize-y leading-relaxed"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-faint">{t("assistant.enterHint")}</span>
              <button
                type="submit"
                disabled={pending || input.trim().length === 0}
                className="btn-gold"
              >
                {pending ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                {pending ? t("assistant.thinking") : t("assistant.submit")}
              </button>
            </div>
          </form>
        </div>

        {/* Aside */}
        <aside className="space-y-4 xl:sticky xl:top-24">
          <div className="card p-5">
            <div className="mb-2 flex items-center gap-2 text-gold">
              <HelpCircle size={16} />
              <span className="kicker">{t("assistant.disclaimerTitle")}</span>
            </div>
            <p className="text-[13px] leading-relaxed text-muted">{t("assistant.disclaimerText")}</p>
          </div>
          <div className="card p-5">
            <div className="mb-3 flex items-center gap-2 text-gold">
              <Sparkles size={16} />
              <span className="kicker">{t("assistant.suggestionsTitle")}</span>
            </div>
            <div className="flex flex-col gap-2">
              {exampleQuestions.map((question) => (
                <button
                  key={question}
                  type="button"
                  disabled={pending}
                  onClick={() => void ask(question)}
                  className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-left text-[13px] font-medium leading-snug text-ink transition hover:border-gold/50 hover:bg-surface-2 disabled:opacity-60"
                >
                  <Send size={13} className="mt-1 shrink-0 text-gold" />
                  <span>{question}</span>
                </button>
              ))}
            </div>
          </div>
          <LegalTextNotice />
        </aside>
      </div>
    </div>
  );
}
