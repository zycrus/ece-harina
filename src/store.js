// Progress persistence.
//  - Signed in  -> Firestore: users/{uid}/progress/{examId}
//  - Signed out -> localStorage (per browser)
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "./firebase.js";

const LS_KEY = (examId) => `ece-harina:progress:${examId}`;
const blank = () => ({ sessions_completed: 0, questions: {} });

function loadLocal(examId) {
  try {
    const raw = localStorage.getItem(LS_KEY(examId));
    return raw ? { ...blank(), ...JSON.parse(raw) } : blank();
  } catch {
    return blank();
  }
}

function saveLocal(examId, data) {
  try {
    localStorage.setItem(LS_KEY(examId), JSON.stringify(data));
  } catch (err) {
    console.warn("Could not save local progress:", err);
  }
}

export async function loadProgress(user, examId) {
  if (user && db) {
    try {
      const snap = await getDoc(doc(db, "users", user.uid, "progress", examId));
      if (snap.exists()) {
        const d = snap.data();
        return { sessions_completed: d.sessions_completed || 0, questions: d.questions || {} };
      }
      return blank();
    } catch (err) {
      console.warn("Cloud load failed, falling back to local:", err);
    }
  }
  return loadLocal(examId);
}

export async function saveProgress(user, examId, data) {
  if (user && db) {
    try {
      await setDoc(
        doc(db, "users", user.uid, "progress", examId),
        { file: examId, ...data, updated_at: new Date().toISOString() },
        { merge: true }
      );
      return;
    } catch (err) {
      console.warn("Cloud save failed, saving locally instead:", err);
    }
  }
  saveLocal(examId, data);
}
