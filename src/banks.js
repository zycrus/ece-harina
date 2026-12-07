// Question banks live in Firestore (not in the repo / website bundle):
//   examIndex/{id}  -> { exam, count, order }          (small; used for the dropdown)
//   exams/{id}      -> { exam, questions: [ ... ] }    (one read per bank)
// Reads require a signed-in user (see firestore.rules).
import { collection, doc, getDoc, getDocs, orderBy, query } from "firebase/firestore";
import { db } from "./firebase.js";

export async function listBanks() {
  if (!db) throw new Error("Firebase is not configured");
  const snap = await getDocs(query(collection(db, "examIndex"), orderBy("order")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function fetchBank(id) {
  if (!db) throw new Error("Firebase is not configured");
  const snap = await getDoc(doc(db, "exams", id));
  if (!snap.exists()) throw new Error(`Question bank "${id}" not found`);
  return snap.data();
}
