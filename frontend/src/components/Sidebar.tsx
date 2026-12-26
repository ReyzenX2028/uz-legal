import { AnimatePresence, motion } from "framer-motion";
import {
  ClipboardCheck,
  GraduationCap,
  Home,
  Library,
  MessageSquareText,
  Search,
  Scale,
  ShieldCheck,
  X,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

const NAV_ITEMS = [
  { to: "/", key: "home", icon: Home, end: true },
  { to: "/laws", key: "laws", icon: Library, end: false },
  { to: "/assistant", key: "assistant", icon: MessageSquareText, end: false },
  { to: "/quiz", key: "quiz", icon: GraduationCap, end: false },
  { to: "/claims", key: "claims", icon: ShieldCheck, end: false },
  { to: "/search", key: "search", icon: Search, end: false },
] as const;

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="relative flex h-full flex-col overflow-y-auto px-5 pb-5 pt-6">
      {/* Soft violet-sky glow behind the brand block */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-gradient-to-b from-gold-soft via-sky-soft to-transparent opacity-80"
        aria-hidden="true"
      />

      <NavLink
        to="/"
        onClick={onNavigate}
        className="group relative flex items-center gap-3 rounded-xl px-1 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70"
      >
        <span className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#382078] via-gold to-sky text-white shadow-gold transition group-hover:scale-[1.04]">
          <Scale size={22} strokeWidth={2.2} />
        </span>
        <span className="leading-tight">
          <span className="block font-display text-[19px] font-extrabold tracking-tight text-ink">
            UZ <span className="bg-gradient-to-r from-gold to-sky bg-clip-text text-transparent">LEGAL</span>
          </span>
          <span className="block text-[11px] font-medium uppercase tracking-[0.14em] text-faint">
            {t("sidebar.tagline")}
          </span>
        </span>
      </NavLink>

      <div className="relative mt-8 px-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-faint">
        {t("sidebar.sectionMain")}
      </div>
      <nav className="relative mt-2 space-y-1" aria-label={t("nav.primary")}>
        {NAV_ITEMS.map(({ to, key, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              [
                "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/70",
                isActive
                  ? "bg-gradient-to-r from-gold-soft via-gold-soft to-sky-soft text-ink shadow-card"
                  : "text-muted hover:bg-surface-2 hover:text-ink",
              ].join(" ")
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={[
                    "absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-gold to-sky transition-opacity",
                    isActive ? "opacity-100" : "opacity-0",
                  ].join(" ")}
                />
                <Icon
                  size={18}
                  className={
                    isActive ? "text-gold" : "text-faint transition group-hover:text-gold"
                  }
                />
                <span className={isActive ? "truncate font-semibold" : "truncate"}>
                  {t(`nav.${key}`)}
                </span>
                {isActive ? (
                  <span
                    className="ml-auto h-1.5 w-1.5 rounded-full bg-gradient-to-br from-gold to-sky"
                    aria-hidden="true"
                  />
                ) : null}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="relative mt-auto pt-8">
        <div className="relative overflow-hidden rounded-2xl border border-line bg-surface-2/60 p-4">
          <div
            className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-sky/20 blur-2xl"
            aria-hidden="true"
          />
          <div className="relative mb-2 flex items-center gap-2 text-gold">
            <ClipboardCheck size={16} />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">
              {t("sidebar.sectionInfo")}
            </span>
          </div>
          <p className="relative text-[13px] font-semibold leading-snug text-ink">
            {t("sidebar.infoTitle")}
          </p>
          <p className="relative mt-1.5 text-xs leading-relaxed text-muted">
            {t("sidebar.infoText")}
          </p>
          <div className="relative mt-3 border-t border-line pt-3 text-[11px] text-faint">
            {t("sidebar.version")}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({ open, onClose }: SidebarProps) {
  const { t } = useLanguage();
  return (
    <>
      {/* Desktop */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[272px] border-r border-line bg-surface/95 backdrop-blur-xl lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {open ? (
          <>
            <motion.div
              key="overlay"
              className="fixed inset-0 z-50 bg-[#0B0720]/70 backdrop-blur-sm lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onClose}
              aria-hidden="true"
            />
            <motion.aside
              key="drawer"
              role="dialog"
              aria-modal="true"
              aria-label={t("nav.primary")}
              className="fixed inset-y-0 left-0 z-[60] w-[290px] max-w-[86vw] border-r border-line bg-surface shadow-2xl lg:hidden"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <button
                type="button"
                onClick={onClose}
                aria-label={t("nav.closeMenu")}
                className="absolute right-3 top-5 z-10 rounded-xl border border-line bg-surface-2 p-2 text-muted transition hover:text-ink"
              >
                <X size={18} />
              </button>
              <SidebarContent onNavigate={onClose} />
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>
    </>
  );
}
