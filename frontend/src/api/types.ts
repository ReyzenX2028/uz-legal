export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  database: "ok" | "error";
  laws: number;
  articles: number;
}

export interface LawStats {
  law_id: number;
  slug: string;
  short_title: string;
  law_number: string;
  chapter_count: number;
  article_count: number;
  question_count: number;
  content_gaps: string[];
}

export interface StatsResponse {
  law_count: number;
  chapter_count: number;
  article_count: number;
  question_count: number;
  completed_tests: number;
  search_count: number;
  assistant_count: number;
  claim_count: number;
  laws: LawStats[];
}

export interface LawSummary {
  id: number;
  slug: string;
  title: string;
  short_title: string;
  law_number: string;
  adoption_date_text: string;
  chamber_info: string | null;
  source_file: string;
  source_sha256: string;
  source_type: string;
  source_note: string;
  revision_status: string;
  revision_note: string;
  completeness_note: string;
  content_gaps: string[];
  order_index: number;
  article_count: number;
  chapter_count: number;
  question_count: number;
}

export interface ArticleBrief {
  id: number;
  law_id: number;
  chapter_id: number;
  article_number: string;
  title: string;
  order_index: number;
}

export interface ChapterOut {
  id: number;
  number: string;
  title: string;
  order_index: number;
  is_appendix: boolean;
  articles: ArticleBrief[];
}

export interface LawDetail extends LawSummary {
  chapters: ChapterOut[];
}

export interface ArticleOut {
  id: number;
  law_id: number;
  law_title: string;
  law_short_title: string;
  law_number: string;
  law_slug: string;
  chapter_id: number;
  chapter_number: string;
  chapter_title: string;
  article_number: string;
  title: string;
  text: string;
  paragraphs: string[];
  order_index: number;
  source_file: string;
  source_note: string | null;
  revision_date: string | null;
  revision_note: string;
  prev_article: ArticleBrief | null;
  next_article: ArticleBrief | null;
}

export interface SearchResultItem {
  article_id: number;
  law_id: number;
  law_slug: string;
  law_short_title: string;
  law_number: string;
  article_number: string;
  article_title: string;
  chapter_title: string;
  snippet: string;
  score: number;
  matched_terms: string[];
}

export interface SearchResponse {
  query: string;
  total: number;
  items: SearchResultItem[];
  notice: string | null;
}

export interface SearchHistoryItem {
  id: number;
  query: string;
  created_at: string;
}

export interface SourceRef {
  law_id: number;
  law_slug: string;
  law_title: string;
  law_short_title: string;
  law_number: string;
  article_id: number;
  article_number: string;
  article_title: string;
  chapter_number: string;
  chapter_title: string;
  label: string;
  quote: string;
}

export interface AssistantResponse {
  question: string;
  status: "answered" | "insufficient" | "clarify";
  answer: string;
  sources: SourceRef[];
  suggestions: string[];
  disclaimer: string;
}

export interface ClaimReference {
  article_id: number;
  article_number: string;
  article_title: string;
  chapter_title: string;
  quote: string;
}

export type ClaimStatus = "supported" | "contradicted" | "insufficient";

export interface ClaimLawResult {
  law_id: number;
  law_slug: string;
  law_title: string;
  law_short_title: string;
  law_number: string;
  status: ClaimStatus;
  reasoning: string;
  reference: ClaimReference | null;
}

export interface ClaimResponse {
  claim: string;
  overall_status: ClaimStatus;
  summary: string;
  results: ClaimLawResult[];
  disclaimer: string;
}

export interface TestLawOverview {
  law_id: number;
  law_title: string;
  law_short_title: string;
  law_slug: string;
  law_number: string;
  question_count: number;
  single_count: number;
  multiple_count: number;
  available_counts: number[];
}

export interface TestsOverview {
  laws: TestLawOverview[];
  total_questions: number;
  game_question_count: number;
}

export interface GameOption {
  id: number;
  label: string;
  text: string;
}

export interface GameQuestion {
  id: number;
  number: number;
  prompt: string;
  topic: string;
  difficulty: string;
  kind: string;
  options: GameOption[];
}

export interface GameOverview {
  total: number;
  questions: GameQuestion[];
}

export interface TestCheckResponse {
  question_id: number;
  difficulty: string;
  kind: string;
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
  law_slug: string;
  law_title: string;
  law_short_title: string;
  law_number: string;
}

export interface GameAnswerInput {
  question_id: number;
  option_id: number | null;
  revealed: boolean;
}

export interface TestOptionPublic {
  id: number;
  text: string;
}

export interface TestQuestionPublic {
  id: number;
  prompt: string;
  topic?: string;
  difficulty?: string;
  kind?: string;
  question_type: "single" | "multiple";
  options: TestOptionPublic[];
}

export interface TestStartResponse {
  session_id: number;
  law_id: number;
  law_title: string;
  question_count: number;
  questions: TestQuestionPublic[];
}

export interface TestOptionResult {
  id: number;
  label: string;
  text: string;
  is_correct: boolean;
  selected: boolean;
  feedback: string | null;
}

export interface TestQuestionResult {
  id: number;
  number: number;
  prompt: string;
  question_type: "single" | "multiple";
  topic: string;
  difficulty: string;
  kind: string;
  is_correct: boolean;
  revealed: boolean;
  options: TestOptionResult[];
  correct_option_ids: number[];
  selected_option_ids: number[];
  explanation: string;
  source_quote: string;
  article_id: number;
  article_number: string;
  article_title: string;
  law_id: number;
  law_short_title: string;
  law_number: string;
}

export interface TestSessionResult {
  session_id: number;
  law_id: number | null;
  law_title: string;
  status: "completed";
  score: number;
  max_score: number;
  percentage: number;
  started_at: string;
  completed_at: string;
  questions: TestQuestionResult[];
}

export interface TestHistoryItem {
  session_id: number;
  law_id: number | null;
  law_title: string;
  law_short_title: string;
  score: number;
  max_score: number;
  percentage: number;
  question_count: number;
  started_at: string;
  completed_at: string;
}

export interface TestHistoryResponse {
  items: TestHistoryItem[];
}
