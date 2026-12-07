// Reads the layout written by the Python seed script:
//   exams/{id}                  -> { exam, title, questionCount }
//   exams/{id}/questions/{qid}  -> { order, type, question, options, answer, ... }
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { db } from "./firebase.js";

// Display order; anything not listed is appended alphabetically.
const PREFERRED = [
  "p4e_de", "p4e_fe", "p4e_re1", "p4e_re2", "p4e_re3",
  "p2_de", "p2_fe", "p2_re1", "geas_we3", "elec_ps01",
];

export async function listBanks() {
  if (!db) throw new Error("Firebase is not configured");
  const snap = await getDocs(collection(db, "exams"));
  const banks = snap.docs.map((d) => {
    const data = d.data();
    return { id: d.id, exam: data.exam || data.title || d.id.toUpperCase(), count: data.questionCount || 0 };
  });
  const rank = (id) => {
    const i = PREFERRED.indexOf(id);
    return i === -1 ? PREFERRED.length : i;
  };
  return banks.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}

export async function fetchBank(id) {
  if (!db) throw new Error("Firebase is not configured");
  const snap = await getDocs(query(collection(db, "exams", id, "questions"), orderBy("order")));
  if (snap.empty) throw new Error(`Question bank "${id}" is empty or not found`);
  // The exam title comes from the list entry, so only questions are needed here.
  return { questions: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
}