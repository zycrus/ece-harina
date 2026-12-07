# ECE Harina — Exam Trainer (GitHub Pages)

Adaptive exam-mastery trainer. Static web app (Vite + vanilla JS) hosted on **GitHub Pages**,
with **Firebase Auth** (email/password) and **Firestore** for per-user progress.

## Quick start

```bash
npm install
npm run dev               # http://localhost:5173  (uses .env, pre-filled for ece-harina)
```

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo (branch `main`). `.env` is git-ignored — it is **not** pushed.
2. Repo → **Settings → Pages → Source: GitHub Actions**.
3. Repo → **Settings → Secrets and variables → Actions → Secrets**, add:
   `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`,
   `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
   (values are in your local `.env`).
4. Push to `main` → the **Deploy to GitHub Pages** workflow builds and publishes the site at
   `https://<user>.github.io/<repo>/`.
5. **Firebase console → Authentication → Settings → Authorized domains:** add `<user>.github.io`
   (and your custom domain, if any). Without this, sign-in is blocked on the live site.

### Base path
| Setup | `VITE_BASE_PATH` |
|---|---|
| Project site (`user.github.io/repo/`) | `/repo/` — set automatically by the workflow |
| Custom domain or `user.github.io` repo | `/` — set a repo **Variable** `VITE_BASE_PATH` = `/` |

## Firestore (one-time)
Enable **Authentication → Email/Password** and create a **Firestore** database, then publish the
security rules (each user can only read/write their own progress):

```bash
npm install -g firebase-tools
firebase login
npm run deploy:rules
```
(or paste `firestore.rules` into Firebase console → Firestore → Rules).

## Environment variables (`.env`)

| Variable | Purpose |
|---|---|
| `VITE_FIREBASE_API_KEY` | Web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | e.g. `ece-harina.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project id |
| `VITE_FIREBASE_STORAGE_BUCKET` | Storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Sender id |
| `VITE_FIREBASE_APP_ID` | Web app id |
| `VITE_BASE_PATH` | Path the site is served from (see above) |
| `VITE_USE_EMULATORS` | `true` to use local Auth/Firestore emulators |

Vite only exposes `VITE_*` variables, at **build time**. Firebase web config values are identifiers,
not secrets (access is enforced by Auth + `firestore.rules`), but never put service-account keys in
any `VITE_` variable. If values are missing, the app still works with progress in `localStorage`.

## Exams
Question banks live in `public/exams/*.json`. `npm run dev|build` regenerates
`public/exams/index.json` automatically — drop in a new JSON file and push.

## Progress storage
- Signed in: Firestore `users/{uid}/progress/{examId}`
- Signed out: browser `localStorage`
