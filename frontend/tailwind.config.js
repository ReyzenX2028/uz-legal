/** @type {import('tailwindcss').Config} */
const withAlpha = (variable) => `rgb(var(${variable}) / <alpha-value>)`;

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Channel-based colours support opacity modifiers: bg-surface/60, border-gold/40…
        // `gold*` is the historical name of the brand violet accent.
        bg: withAlpha("--c-bg"),
        surface: withAlpha("--c-surface"),
        "surface-2": withAlpha("--c-surface-2"),
        "surface-3": withAlpha("--c-surface-3"),
        ink: withAlpha("--c-ink"),
        muted: withAlpha("--c-muted"),
        faint: withAlpha("--c-faint"),
        gold: withAlpha("--c-gold"),
        accent: withAlpha("--c-gold"),
        "gold-strong": withAlpha("--c-gold-strong"),
        "accent-strong": withAlpha("--c-gold-strong"),
        sky: withAlpha("--c-sky"),
        success: withAlpha("--c-success"),
        danger: withAlpha("--c-danger"),
        warning: withAlpha("--c-warning"),
        info: withAlpha("--c-info"),
        // These variables already include their alpha channel.
        line: "rgb(var(--c-line))",
        "line-strong": "rgb(var(--c-line-strong))",
        "gold-soft": "rgb(var(--c-gold-soft))",
        "accent-soft": "rgb(var(--c-gold-soft))",
        "sky-soft": "rgb(var(--c-sky-soft))",
        "success-soft": "rgb(var(--c-success-soft))",
        "danger-soft": "rgb(var(--c-danger-soft))",
        "warning-soft": "rgb(var(--c-warning-soft))",
        "info-soft": "rgb(var(--c-info-soft))",
        // Deep violet brand shades
        navy: "#2A1560",
        "navy-2": "#1B1140",
      },
      fontFamily: {
        sans: ['"Inter Variable"', "Inter", "system-ui", "Segoe UI", "sans-serif"],
        display: ['"Manrope Variable"', "Manrope", "system-ui", "Segoe UI", "sans-serif"],
        serif: ["Georgia", "Cambria", "Times New Roman", "serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(32,36,58,0.04), 0 12px 32px -18px rgba(56,32,120,0.28)",
        "card-hover": "0 2px 6px rgba(32,36,58,0.05), 0 24px 48px -22px rgba(56,32,120,0.36)",
        gold: "0 10px 30px -12px rgba(109,74,255,0.6)",
      },
      borderRadius: {
        xl2: "1.25rem",
      },
      keyframes: {
        shimmer: {
          "0%": { backgroundPosition: "-400px 0" },
          "100%": { backgroundPosition: "400px 0" },
        },
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        shimmer: "shimmer 1.6s linear infinite",
        "fade-up": "fade-up 0.35s ease-out both",
      },
    },
  },
  plugins: [],
};
