import type {
  ArticleOut,
  AssistantResponse,
  ClaimResponse,
  GameAnswerInput,
  GameOverview,
  HealthResponse,
  LawDetail,
  LawSummary,
  SearchHistoryItem,
  SearchResponse,
  StatsResponse,
  TestCheckResponse,
  TestHistoryResponse,
  TestSessionResult,
  TestStartResponse,
  TestsOverview,
} from "./types";

export const API_BASE: string = (
  import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  code: "network" | "http";

  constructor(message: string, status = 0, code: "network" | "http" = "http") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface ValidationErrorBody {
  detail?: string | { msg?: string }[];
  errors?: { loc?: (string | number)[]; msg?: string }[];
}

async function parseError(res: Response): Promise<ApiError> {
  let detail = "";
  try {
    const body = (await res.json()) as ValidationErrorBody;
    if (typeof body.detail === "string") {
      detail = body.detail;
    } else if (Array.isArray(body.detail)) {
      detail = body.detail.map((d) => d.msg ?? "").filter(Boolean).join("; ");
    }
    if (body.errors && body.errors.length > 0) {
      const first = body.errors[0];
      if (first?.msg) detail = detail ? `${detail}: ${first.msg}` : first.msg;
    }
  } catch {
    detail = "";
  }
  if (!detail) {
    if (res.status === 404) detail = "Ресурс не найден";
    else if (res.status === 422) detail = "Некорректные данные запроса";
    else if (res.status >= 500) detail = "Внутренняя ошибка сервера. Попробуйте позже.";
    else detail = `Ошибка запроса (${res.status})`;
  }
  return new ApiError(detail, res.status, "http");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(
      "Не удалось подключиться к серверу API. Попробуйте обновить страницу чуть позже.",
      0,
      "network",
    );
  }
  if (!res.ok) {
    throw await parseError(res);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => request<HealthResponse>("/api/health"),
  stats: () => request<StatsResponse>("/api/stats"),

  laws: () => request<LawSummary[]>("/api/laws"),
  law: (id: number) => request<LawDetail>(`/api/laws/${id}`),
  article: (id: number) => request<ArticleOut>(`/api/articles/${id}`),

  search: (q: string, limit = 20, lawId?: number) => {
    const params = new URLSearchParams({ q, limit: String(limit) });
    if (lawId) params.set("law_id", String(lawId));
    return request<SearchResponse>(`/api/search?${params.toString()}`);
  },
  searchHistory: (limit = 10) =>
    request<SearchHistoryItem[]>(`/api/search/history?limit=${limit}`),
  clearSearchHistory: () =>
    request<{ cleared: number }>("/api/search/history", { method: "DELETE" }),

  ask: (question: string) =>
    request<AssistantResponse>("/api/assistant/ask", {
      method: "POST",
      body: JSON.stringify({ question }),
    }),

  checkClaim: (claim: string) =>
    request<ClaimResponse>("/api/claims/check", {
      method: "POST",
      body: JSON.stringify({ claim }),
    }),

  tests: () => request<TestsOverview>("/api/tests"),
  game: () => request<GameOverview>("/api/tests/game"),
  checkAnswer: (questionId: number, optionId?: number | null) =>
    request<TestCheckResponse>("/api/tests/check", {
      method: "POST",
      body: JSON.stringify(
        optionId == null
          ? { question_id: questionId }
          : { question_id: questionId, option_id: optionId },
      ),
    }),
  completeGame: (answers: GameAnswerInput[]) =>
    request<TestSessionResult>("/api/tests/game/complete", {
      method: "POST",
      body: JSON.stringify({ answers }),
    }),
  testSession: (sessionId: number) =>
    request<TestSessionResult>(`/api/tests/history/${sessionId}`),
  startTest: (lawId: number, questionCount: number) =>
    request<TestStartResponse>("/api/tests/start", {
      method: "POST",
      body: JSON.stringify({ law_id: lawId, question_count: questionCount }),
    }),
  submitTest: (sessionId: number, answers: { question_id: number; option_ids: number[] }[]) =>
    request<TestSessionResult>("/api/tests/submit", {
      method: "POST",
      body: JSON.stringify({ session_id: sessionId, answers }),
    }),
  testHistory: (limit = 20) =>
    request<TestHistoryResponse>(`/api/tests/history?limit=${limit}`),
};
