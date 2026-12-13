// Admin-only question bank upload. Writes the layout that banks.js reads:
//   exams/{id}                  -> { exam, title, questionCount }
//   exams/{id}/questions/{qid}  -> { order, type, question, options, answer, ... }
import { doc, collection, getDoc, getDocs, writeBatch } from "firebase/firestore";
import { db } from "./firebase.js";
import { isAdmin } from "./images.js";
import { normalizeExam } from "./engine.js";

let box, onDone;

export function initUpload(el, reload) {
  box = el;
  onDone = reload;
  box.innerHTML = `
    <button type="button" class="btn btn-ghost" id="bankBtn">Upload question bank (admin)</button>
    <input type="file" id="bankFile" accept=".json,application/json" multiple hidden>
    <div class="subtitle" id="bankNote" role="status"></div>`;
  const input = box.querySelector("#bankFile"), note = box.querySelector("#bankNote");
  box.querySelector("#bankBtn").onclick = () => input.click();
  input.onchange = async () => {
    for (const file of input.files) {
      try { note.textContent = await upload(file, note); }
      catch (e) { note.textContent = `${file.name}: not uploaded (${e.code || e.message})`; }
    }
    input.value = "";
    onDone?.();
  };
}

export async function showUpload(user) {
  if (box) box.classList.toggle("hidden", !(user && (await isAdmin(user.uid))));
}

export const bankIdFromName = (name) =>
  name.replace(/\.json$/i, "").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");

export async function bankExists(id) {
  return (await getDoc(doc(db, "exams", id))).exists();
}

// Writes (or replaces) a bank in the layout banks.js reads.
export async function writeBank(id, exam) {
  const ref = doc(db, "exams", id);
  const exists = await bankExists(id);
  const ids = new Set();
  const writes = exam.questions.map((q, i) => {
    const { id: _drop, progress: _p, ...data } = q; // progress belongs to each user
    const qid = String(q.id);
    ids.add(qid);
    return (b) => b.set(doc(db, "exams", id, "questions", qid), { ...data, order: i + 1 });
  });
  if (exists) { // drop questions that are no longer in the file
    for (const d of (await getDocs(collection(db, "exams", id, "questions"))).docs)
      if (!ids.has(d.id)) writes.push((b) => b.delete(d.ref));
  }
  writes.push((b) => b.set(ref, { exam: exam.exam, title: exam.exam, questionCount: exam.questions.length }));
  for (let i = 0; i < writes.length; i += 400) { // Firestore batches hold 500 writes
    const batch = writeBatch(db);
    writes.slice(i, i + 400).forEach((w) => w(batch));
    await batch.commit();
  }
}

async function upload(file, note) {
  const id = bankIdFromName(file.name);
  if (!id) throw new Error("Use a file name with letters or numbers");
  const exam = normalizeExam(JSON.parse(await file.text()), id.toUpperCase());
  const bad = exam.questions.findIndex((q) => !String(q.question || "").trim() || !q.answer.trim());
  if (!exam.questions.length) throw new Error("no questions found");
  if (bad >= 0) throw new Error(`question ${bad + 1} needs "question" and "answer"`);
  const msg = `${(await bankExists(id)) ? "Replace the existing" : "Add the new"} bank "${id}" (${exam.questions.length} questions)?`;
  if (!confirm(msg)) return `${file.name}: cancelled`;
  note.textContent = `Uploading ${id}...`;
  await writeBank(id, exam);
  return `${file.name}: uploaded ${exam.questions.length} questions as "${id}".`;
}
