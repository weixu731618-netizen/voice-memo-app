/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "media",
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"SF Pro Text"',
          '"Segoe UI"',
          "Roboto",
          "sans-serif",
        ],
      },
      spacing: {
        safe: "env(safe-area-inset-bottom)",
        "safe-top": "env(safe-area-inset-top)",
      },
      animation: {
        "pulse-soft": "pulse-soft 1.5s ease-in-out infinite",
        "memo-in": "memo-in 0.45s cubic-bezier(0.22, 1, 0.36, 1) both",
        "mic-pulse": "mic-pulse 0.9s ease-in-out infinite",
        "mic-ripple": "mic-ripple 1.35s cubic-bezier(0.22, 1, 0.36, 1) infinite",
        "mic-glow": "mic-glow 1.1s ease-in-out infinite",
      },
      keyframes: {
        "pulse-soft": {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.92", transform: "scale(1.03)" },
        },
        "memo-in": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "mic-pulse": {
          "0%, 100%": {
            transform: "scale(1)",
            boxShadow:
              "0 0 0 0 rgba(220, 38, 38, 0.55), 0 16px 40px rgba(0, 0, 0, 0.28)",
          },
          "50%": {
            transform: "scale(1.06)",
            boxShadow:
              "0 0 0 14px rgba(220, 38, 38, 0), 0 20px 48px rgba(0, 0, 0, 0.32)",
          },
        },
        "mic-ripple": {
          "0%": { transform: "scale(1)", opacity: "0.55" },
          "70%": { transform: "scale(1.45)", opacity: "0" },
          "100%": { transform: "scale(1.45)", opacity: "0" },
        },
        "mic-glow": {
          "0%, 100%": { opacity: "0.35" },
          "50%": { opacity: "0.9" },
        },
      },
    },
  },
  plugins: [],
};
