import { Menu, Moon, Search, Sun } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";
import { useTheme } from "../context/ThemeContext";

interface TopbarProps {
  onMenu: () => void;
}

function sectionKey(pathname: string): string {
  if (pathname === "/") return "home";
  const first = pathname.split("/")[1] ?? "";
  if (first === "laws") return "laws";
  if (first === "articles") return "article";
  if (first === "assistant") return "assistant";
  if (first === "quiz") return "quiz";
  if (first === "claims") return "claims";
  if (first === "search") return "search";
  return "";
}

export function Topbar({ onMenu }: TopbarProps) {
  const { t, lang, toggleLang, dict } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  const key = sectionKey(location.pathname);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (location.pathname === "/search") {
      setQuery(params.get("q") ?? "");
    }
  }, [location.pathname, location.search]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    navigate(`/search?q=${encodeURIComponent(cleaned)}`);
  }

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-xl">
      <div className="container-page flex h-16 items-center gap-3">
        <button
          type="button"
          onClick={onMenu}
          className="rounded-xl border border-line bg-surface p-2.5 text-muted transition hover:text-ink lg:hidden"
          aria-label={t("nav.openMenu")}
        >
          <Menu size={19} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm">
            <span className="hidden text-faint sm:inline">UZ LEGAL</span>
            <span className="hidden text-faint sm:inline">/</span>
            <span className="truncate font-semibold text-ink">
              {key === "article" ? t("common.article") : key ? t(`nav.${key}`) : ""}
            </span>
          </div>
        </div>

        <form onSubmit={onSubmit} className="relative hidden w-[230px] md:block xl:w-[300px]" role="search">
          <Search
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            type="search"
            placeholder={t("search.placeholderShort")}
            aria-label={t("search.title")}
            className="h-10 w-full rounded-xl border border-line bg-surface-2/70 pl-10 pr-3 text-sm text-ink placeholder:text-faint transition focus:border-gold/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/25"
          />
        </form>

        <button
          type="button"
          onClick={toggleLang}
          className="flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs font-bold tracking-wide text-muted transition hover:border-gold/50 hover:text-ink"
          title={t("lang.switchTitle")}
          aria-label={t("lang.switchTitle")}
        >
          <span className={lang === "ru" ? "text-gold" : "text-faint"}>RU</span>
          <span className="h-3.5 w-px bg-line-strong" />
          <span className={lang === "uz" ? "text-gold" : "text-faint"}>UZ</span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-muted transition hover:border-gold/50 hover:text-gold"
          aria-label={theme === "dark" ? t("theme.toLight") : t("theme.toDark")}
          title={theme === "dark" ? t("theme.toLight") : t("theme.toDark")}
        >
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        {/* Keep the dictionary referenced so the language switch re-renders the bar. */}
        <span className="sr-only" data-lang={dict.meta.htmlLang} />
      </div>
    </header>
  );
}
