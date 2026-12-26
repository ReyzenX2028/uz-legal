export type Difficulty = "easy" | "medium" | "hard" | "expert";

export interface StageDefinition {
  level: Difficulty;
  from: number;
  to: number;
}

/** Difficulty ladder of one 30-question session: 5 / 7 / 10 / 8. */
export const SESSION_STAGES: StageDefinition[] = [
  { level: "easy", from: 1, to: 5 },
  { level: "medium", from: 6, to: 12 },
  { level: "hard", from: 13, to: 22 },
  { level: "expert", from: 23, to: 30 },
];

export const DIFFICULTY_ORDER: Difficulty[] = ["easy", "medium", "hard", "expert"];

export const LEVEL_KEY: Record<Difficulty, string> = {
  easy: "quiz.levelEasy",
  medium: "quiz.levelMedium",
  hard: "quiz.levelHard",
  expert: "quiz.levelExpert",
};

export const LEVEL_BADGE_STYLES: Record<Difficulty, string> = {
  easy: "border-info/40 bg-info-soft text-info",
  medium: "border-[#8B7BFF]/40 bg-[#8B7BFF]/10 text-[#8B7BFF]",
  hard: "border-gold/40 bg-gold-soft text-gold-strong",
  expert: "border-danger/40 bg-danger-soft text-danger",
};

const LEVEL_SET = new Set<string>(DIFFICULTY_ORDER);

/** Difficulty of a deck question, falling back to its session position. */
export function questionDifficulty(question: {
  difficulty?: string | null;
  number: number;
}): Difficulty {
  const level = String(question.difficulty ?? "");
  if (LEVEL_SET.has(level)) return level as Difficulty;
  const stage = SESSION_STAGES.find((s) => question.number >= s.from && question.number <= s.to);
  return stage ? stage.level : "medium";
}

export function stageIndexOf(level: Difficulty): number {
  return DIFFICULTY_ORDER.indexOf(level);
}
