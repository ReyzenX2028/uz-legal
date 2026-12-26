import type { GameQuestion, TestCheckResponse, TestSessionResult } from "../api/types";

/** localStorage key holding the in-progress / completed state of the 30-card game. */
export const QUIZ_PROGRESS_KEY = "uzlegal-quiz-progress-v1";
export const QUIZ_TOTAL_FALLBACK = 30;

export interface StoredProgress {
  version: 1;
  started: true;
  total: number;
  /** Confirmed answers keyed by question id (full server check payload). */
  results: Record<number, TestCheckResponse>;
  /** Chosen but not yet confirmed options keyed by question id. */
  drafts: Record<number, number>;
  completed: boolean;
  session_id: number | null;
  result: TestSessionResult | null;
}

export type CardState = "new" | "selected" | "correct" | "wrong" | "revealed";

export interface ProgressSummary {
  total: number;
  answered: number;
  correct: number;
  wrong: number;
  revealed: number;
  left: number;
  selected: number;
  percent: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createProgress(total: number): StoredProgress {
  return {
    version: 1,
    started: true,
    total: total > 0 ? total : QUIZ_TOTAL_FALLBACK,
    results: {},
    drafts: {},
    completed: false,
    session_id: null,
    result: null,
  };
}

export function sanitizeProgress(raw: unknown): StoredProgress | null {
  if (!isRecord(raw) || raw.version !== 1 || raw.started !== true) return null;
  const total =
    typeof raw.total === "number" && raw.total > 0
      ? Math.floor(raw.total)
      : QUIZ_TOTAL_FALLBACK;

  const results: Record<number, TestCheckResponse> = {};
  if (isRecord(raw.results)) {
    for (const [key, value] of Object.entries(raw.results)) {
      const id = Number(key);
      if (!Number.isInteger(id) || id <= 0) continue;
      if (
        isRecord(value) &&
        typeof value.question_id === "number" &&
        typeof value.correct_option_id === "number" &&
        typeof value.explanation === "string" &&
        typeof value.source_quote === "string" &&
        typeof value.law_id === "number" &&
        typeof value.article_id === "number" &&
        typeof value.article_number === "string"
      ) {
        results[id] = value as unknown as TestCheckResponse;
      }
    }
  }

  const drafts: Record<number, number> = {};
  if (isRecord(raw.drafts)) {
    for (const [key, value] of Object.entries(raw.drafts)) {
      const id = Number(key);
      if (!Number.isInteger(id) || id <= 0) continue;
      if (typeof value === "number" && Number.isInteger(value) && !(id in results)) {
        drafts[id] = value;
      }
    }
  }

  const result =
    isRecord(raw.result) && Array.isArray(raw.result.questions)
      ? (raw.result as unknown as TestSessionResult)
      : null;
  const completed = raw.completed === true && result !== null;

  return {
    version: 1,
    started: true,
    total,
    results,
    drafts,
    completed,
    session_id:
      completed && typeof raw.session_id === "number" ? raw.session_id : completed ? result?.session_id ?? null : null,
    result: completed ? result : null,
  };
}

export function readProgress(): StoredProgress | null {
  try {
    const raw = window.localStorage.getItem(QUIZ_PROGRESS_KEY);
    if (!raw) return null;
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeProgress(progress: StoredProgress): void {
  try {
    window.localStorage.setItem(QUIZ_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Storage may be unavailable (private mode / quota) — the game keeps working in memory.
  }
}

export function clearProgress(): void {
  try {
    window.localStorage.removeItem(QUIZ_PROGRESS_KEY);
  } catch {
    // ignore storage errors
  }
}

/** Drop stored answers/drafts that no longer match the loaded deck. */
export function reconcileProgress(progress: StoredProgress, questions: GameQuestion[]): StoredProgress {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const results: Record<number, TestCheckResponse> = {};
  for (const [key, value] of Object.entries(progress.results)) {
    const id = Number(key);
    const question = byId.get(id);
    if (!question) continue;
    const optionIds = new Set(question.options.map((o) => o.id));
    if (!optionIds.has(value.correct_option_id)) continue;
    if (value.selected_option_id != null && !optionIds.has(value.selected_option_id)) continue;
    results[id] = value;
  }
  const drafts: Record<number, number> = {};
  for (const [key, value] of Object.entries(progress.drafts)) {
    const id = Number(key);
    const question = byId.get(id);
    if (!question || id in results) continue;
    if (question.options.some((o) => o.id === value)) drafts[id] = value;
  }
  return {
    ...progress,
    total: questions.length > 0 ? questions.length : progress.total,
    results,
    drafts,
  };
}

export function cardState(questionId: number, progress: StoredProgress | null): CardState {
  if (!progress) return "new";
  const result = progress.results[questionId];
  if (result) {
    if (result.revealed) return "revealed";
    return result.is_correct ? "correct" : "wrong";
  }
  return progress.drafts[questionId] != null ? "selected" : "new";
}

export function summarizeProgress(progress: StoredProgress | null, total?: number): ProgressSummary {
  const safeTotal = Math.max(1, total ?? progress?.total ?? QUIZ_TOTAL_FALLBACK);
  const results = progress ? Object.values(progress.results) : [];
  const answered = Math.min(results.length, safeTotal);
  const correct = Math.min(results.filter((r) => r.is_correct === true).length, answered);
  const revealed = results.filter((r) => r.revealed === true).length;
  const drafts = progress ? Object.keys(progress.drafts).length : 0;
  return {
    total: safeTotal,
    answered,
    correct,
    wrong: answered - correct,
    revealed,
    left: Math.max(0, safeTotal - answered),
    selected: drafts,
    percent: Math.round((answered / safeTotal) * 100),
  };
}
