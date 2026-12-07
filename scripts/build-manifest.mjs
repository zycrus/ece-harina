// Generates public/exams/index.json from the exam JSON files.
// Runs automatically before `npm run dev` and `npm run build`.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "public", "exams");

// Display order (same as the original Rust PREFERRED_FILES); others are appended alphabetically.
const PREFERRED = [
  "p4e_de", "p4e_fe", "p4e_re1", "p4e_re2", "p4e_re3",
  "p2_de", "p2_fe", "p2_re1", "geas_we3", "elec_ps01",
];

const ids = readdirSync(dir)
  .filter((f) => f.endsWith(".json") && f !== "index.json")
  .map((f) => f.replace(/\.json$/, ""));

const ordered = [
  ...PREFERRED.filter((id) => ids.includes(id)),
  ...ids.filter((id) => !PREFERRED.includes(id)).sort(),
];

const exams = ordered.map((id) => {
  const data = JSON.parse(readFileSync(join(dir, `${id}.json`), "utf8"));
  const list = Array.isArray(data) ? data : data.questions || [];
  const title = (!Array.isArray(data) && (data.exam || data.title)) || id.toUpperCase();
  return { id, exam: title, count: list.length };
});

writeFileSync(join(dir, "index.json"), JSON.stringify({ exams }, null, 2));
console.log(`Exam manifest: ${exams.length} exams`);
