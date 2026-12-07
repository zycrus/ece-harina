import { defineConfig, loadEnv } from "vite";

// Only variables prefixed with VITE_ are exposed to the browser bundle.
// They are read from .env / .env.local / .env.production at build time.
//
// VITE_BASE_PATH is the URL path the site is served from:
//   "/"            -> custom domain or <user>.github.io repo (default)
//   "/repo-name/"  -> GitHub Pages project site (<user>.github.io/repo-name/)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  let base = env.VITE_BASE_PATH || "/";
  if (!base.startsWith("/")) base = "/" + base;
  if (!base.endsWith("/")) base += "/";
  return {
    base,
    build: { outDir: "dist", sourcemap: false },
    server: { port: 5173 },
  };
});
