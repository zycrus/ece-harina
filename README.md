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
   Do **not** add the service-account key to GitHub - it is only used locally for `npm run seed`.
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

## Question banks (private, in Firestore)
The banks are **not** in this repo or the website bundle. They are stored in Firestore and only
readable by signed-in users (`firestore.rules`):

- `examIndex/{id}` → `{ exam, count, order }` (dropdown list)
- `exams/{id}` → `{ exam, questions: [...] }`
- `users/{uid}/progress/{id}` → each user's progress

**Upload / update them** (admin only, from your own computer):
1. Put your exam `*.json` files in `./exams-private/` (git-ignored).
2. Firebase console → Project settings → Service accounts → **Generate new private key** →
   save as `./serviceAccountKey.json` (git-ignored). Never commit it.
3. Run:
   ```bash
   npm run seed:dry   # preview
   npm run seed       # upload
   ```
4. Publish the rules once: `npm run deploy:rules`.

Re-running `seed` overwrites the banks, so editing a question is: change the local JSON → `npm run seed`.
Note: anything the browser can read, a signed-in user can read - this hides the questions from the
repo and from anonymous visitors, not from someone who has an account.

## Progress storage
- Signed in: Firestore `users/{uid}/progress/{examId}`
- Signed out: browser `localStorage`
