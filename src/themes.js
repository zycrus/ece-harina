// Theme templates. Each one sets every color variable the app uses.
const dark = { green: "#22c55e", "green-bg": "rgba(34,197,94,0.14)", red: "#ef4444", "red-bg": "rgba(239,68,68,0.14)", amber: "#f59e0b", "amber-bg": "rgba(245,158,11,0.14)" };

export const TEMPLATES = {
  paper: { name: "Paper (beige and ink)", vars: {
    bg: "#f1e8d4", surface: "#faf4e6", "surface-2": "#e9dfc8", border: "#1c1a17", text: "#1c1a17", muted: "#6a6250",
    accent: "#b84a32", "accent-hover": "#9a3b26", "accent-soft": "rgba(184,74,50,0.14)", "accent-text": "#fffaf0",
    green: "#2f7d4f", "green-bg": "rgba(47,125,79,0.16)", red: "#b3261e", "red-bg": "rgba(179,38,30,0.12)",
    amber: "#b7791f", "amber-bg": "rgba(183,121,31,0.18)", pink: "#7a4f2a" } },
  mono: { name: "Mono (white and black)", vars: {
    bg: "#ffffff", surface: "#ffffff", "surface-2": "#f0f0f0", border: "#111111", text: "#111111", muted: "#5c5c5c",
    accent: "#1d4ed8", "accent-hover": "#1e40af", "accent-soft": "rgba(29,78,216,0.12)", "accent-text": "#ffffff",
    green: "#15803d", "green-bg": "rgba(21,128,61,0.14)", red: "#b91c1c", "red-bg": "rgba(185,28,28,0.12)",
    amber: "#a16207", "amber-bg": "rgba(161,98,7,0.16)", pink: "#475569" } },
  flat: { name: "Flat dark", vars: { ...dark,
    bg: "#14121c", surface: "#1d1a28", "surface-2": "#262235", border: "#363149", text: "#f2f0f7", muted: "#9d98b0",
    accent: "#8b5cf6", "accent-hover": "#7c3aed", "accent-soft": "rgba(139,92,246,0.16)", "accent-text": "#ffffff", pink: "#c4a8f8" } },
  midnight: { name: "Midnight purple", vars: { ...dark,
    bg: "#0f0a1f", surface: "#1a1230", "surface-2": "#251a42", border: "#3b2a63", text: "#f5f0ff", muted: "#a79bc7",
    accent: "#a855f7", "accent-hover": "#9333ea", "accent-soft": "rgba(168,85,247,0.18)", "accent-text": "#ffffff", pink: "#e879f9" } },
  ocean: { name: "Ocean", vars: { ...dark,
    bg: "#0b1b2b", surface: "#112a40", "surface-2": "#183652", border: "#2b4f72", text: "#e8f3fb", muted: "#8fb0c9",
    accent: "#22a6d6", "accent-hover": "#1a8db8", "accent-soft": "rgba(34,166,214,0.18)", "accent-text": "#04131f", pink: "#7dd3fc" } },
  forest: { name: "Forest", vars: { ...dark,
    bg: "#0f1a14", surface: "#16251c", "surface-2": "#1e3226", border: "#335441", text: "#eaf5ee", muted: "#93b5a0",
    accent: "#3fae6a", "accent-hover": "#329458", "accent-soft": "rgba(63,174,106,0.18)", "accent-text": "#05140b", pink: "#a3d9b5" } },
};

// Palettes used as defaults in earlier versions; they migrate to the paper theme.
export const OLD_DEFAULTS = [
  { bg: "#0f0a1f", surface: "#1a1230", accent: "#a855f7", text: "#f5f0ff" },
  { bg: "#14121c", surface: "#1d1a28", accent: "#8b5cf6", text: "#f2f0f7" },
  { bg: "#f1e8d4", surface: "#faf4e6", accent: "#b84a32", text: "#1c1a17" },
];
