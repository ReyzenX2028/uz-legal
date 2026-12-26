import { ru } from "./ru";
import { uz } from "./uz";

export type Lang = "ru" | "uz";

type DeepStringify<T> = {
  [K in keyof T]: T[K] extends string
    ? string
    : T[K] extends readonly (infer U)[]
      ? (U extends string ? string : DeepStringify<U>)[]
      : DeepStringify<T[K]>;
};

export type Dict = DeepStringify<typeof ru>;

export const dictionaries: Record<Lang, Dict> = {
  ru: ru as unknown as Dict,
  uz,
};

export function isLang(value: string | null | undefined): value is Lang {
  return value === "ru" || value === "uz";
}

export function translate(
  lang: Lang,
  path: string,
  vars?: Record<string, string | number>,
): string {
  const parts = path.split(".");
  let node: unknown = dictionaries[lang];
  for (const part of parts) {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[part];
    } else {
      node = undefined;
      break;
    }
  }
  let text = typeof node === "string" ? node : path;
  if (vars) {
    for (const [key, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${key}}`, String(value));
    }
  }
  return text;
}
