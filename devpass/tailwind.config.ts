import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { 950: "#080D16", 900: "#0B1220", 800: "#101A2C", 700: "#17233A" },
        mint: { DEFAULT: "#53E6B5", dim: "#2FB48A" },
        sky: { DEFAULT: "#38BDF8", dim: "#1E8DC0" },
      },
      fontFamily: {
        display: ["var(--font-display)", "ui-sans-serif", "sans-serif"],
        sans: ["var(--font-body)", "ui-sans-serif", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "Menlo", "monospace"],
      },
      boxShadow: {
        glow: "0 0 40px -10px rgba(83,230,181,0.35)",
        glowSky: "0 0 40px -10px rgba(56,189,248,0.35)",
      },
    },
  },
  plugins: [],
};
export default config;
