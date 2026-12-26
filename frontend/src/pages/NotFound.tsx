import { ArrowLeft, Compass, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";

export function NotFoundPage() {
  const { t } = useLanguage();
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="card relative w-full max-w-2xl overflow-hidden p-8 text-center sm:p-12">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div className="hero-glow pointer-events-none absolute -right-20 -top-24 h-72 w-72" aria-hidden="true" />
        <div className="relative">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gold-soft text-gold">
            <Compass size={26} />
          </span>
          <div className="mt-5 font-display text-7xl font-extrabold leading-none tracking-tight text-gold sm:text-8xl">
            {t("notFound.code")}
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-ink sm:text-3xl">
            {t("notFound.title")}
          </h1>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-muted">
            {t("notFound.text")}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link to="/" className="btn-gold">
              <ArrowLeft size={16} />
              {t("notFound.home")}
            </Link>
            <Link to="/search" className="btn-ghost">
              <Search size={16} />
              {t("notFound.search")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
