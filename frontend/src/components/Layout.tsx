import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";
import { Sidebar } from "./Sidebar";
import { ToastHost } from "./ToastHost";
import { Topbar } from "./Topbar";

function Footer() {
  const { t } = useLanguage();
  return (
    <footer className="mt-10 border-t border-line bg-surface/60">
      <div className="container-page flex flex-col gap-2 py-6 text-xs leading-relaxed text-faint sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl">
          <span className="font-semibold text-muted">UZ LEGAL.</span> {t("footer.note")}{" "}
          {t("footer.revision")}
        </p>
        <p className="shrink-0">{t("footer.local")}</p>
      </div>
    </footer>
  );
}

export function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const { t } = useLanguage();

  useEffect(() => {
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!sidebarOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setSidebarOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen]);

  return (
    <div className="min-h-screen bg-bg text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-gradient-to-r focus:from-gold focus:to-sky focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t("nav.home")}
      </a>
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-h-screen flex-col lg:pl-[272px]">
        <Topbar onMenu={() => setSidebarOpen(true)} />
        <main id="main-content" className="container-page flex-1 py-6 sm:py-8 lg:py-10">
          <Outlet />
        </main>
        <Footer />
      </div>
      <ToastHost />
    </div>
  );
}
