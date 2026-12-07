// Uploads the private question banks to Firestore using the Admin SDK.
//
//   npm run seed:dry     -> preview only (no credentials needed)
//   npm run seed         -> upload
//
// Config (env vars, or put them in .env.seed which is git-ignored):
//   FIREBASE_SERVICE_ACCOUNT_PATH  path to service-account JSON  (default ./serviceAccountKey.json)
//   EXAMS_SOURCE_DIR               folder holding the exam *.json (default ./exams-private)
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

// minimal .env.seed loader
if (existsSync(".env.seed")) {
  for (const line of readFileSync(".env.seed", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const dryRun = process.argv.includes("--dry-run");
const dir = resolve(process.env.EXAMS_SOURCE_DIR || "./exams-private");
const keyPath = resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "./serviceAccountKey.json");

// Display order (same as the original app); anything else is appended alphabetically.
const PREFERRED = [
  "p4e_de", "p4e_fe", "p4e_re1", "p4e_re2", "p4e_re3",
  "p2_de", "p2_fe", "p2_re1", "geas_we3", "elec_ps01",
];

if (!existsSync(dir)) {
  console.error(`Exam folder not found: ${dir}\nCopy your exam *.json files there (or set EXAMS_SOURCE_DIR).`);
  process.exit(1);
}

const ids = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
const ordered = [
  ...PREFERRED.filter((id) => ids.includes(id)),
  ...ids.filter((id) => !PREFERRED.includes(id)).sort(),
];

const banks = ordered.map((id, i) => {
  const raw = JSON.parse(readFileSync(join(dir, `${id}.json`), "utf8"));
  const list = Array.isArray(raw) ? raw : raw.questions || [];
  const exam = (!Array.isArray(raw) && (raw.exam || raw.title)) || id.toUpperCase();
  // strip any old per-question progress; progress is stored per user, not in the bank
  const questions = list.map((q, n) => {
    const { progress, ...rest } = q;
    return { ...rest, id: rest.id ?? n + 1 };
  });
  return { id, exam, order: i + 1, count: questions.length, questions };
});

console.log(`${banks.length} banks from ${dir}`);
for (const b of banks) console.log(`  ${String(b.order).padStart(2)}. ${b.id.padEnd(10)} ${String(b.count).padStart(3)} questions  ${b.exam}`);

if (dryRun) {
  console.log("\nDry run - nothing uploaded.");
  process.exit(0);
}

if (!existsSync(keyPath)) {
  console.error(`\nService account key not found: ${keyPath}\nFirebase console -> Project settings -> Service accounts -> Generate new private key.`);
  process.exit(1);
}

const { default: admin } = await import("firebase-admin");
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(keyPath, "utf8"))) });
const db = admin.firestore();

for (const b of banks) {
  const batch = db.batch();
  batch.set(db.collection("examIndex").doc(b.id), { exam: b.exam, count: b.count, order: b.order });
  batch.set(db.collection("exams").doc(b.id), { exam: b.exam, questions: b.questions });
  await batch.commit();
  console.log(`uploaded ${b.id}`);
}
console.log("\nDone.");
