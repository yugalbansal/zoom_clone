import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        zoom: {
          blue: "#0B5CFF",
          dark: "#232333",
          grey: "#747487",
          light: "#F7F7FA",
          border: "#E6E6EB",
          "work-bg": "#F1F4F6",
          "work-rail": "#F0F3F5",
          "work-ink": "#171B26",
          "work-muted": "#58616C",
          "work-line": "#E1E5E9",
          "work-field": "#F1F3F5",
          "work-orange": "#FF6B24",
          "work-red": "#E02828",
          "meeting-panel": "#1F1F1F",
          "meeting-black": "#111111",
          "calendar-line": "#E4E8EC",
          "link-blue": "#0E72ED",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
