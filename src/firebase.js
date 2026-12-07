import { initializeApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
} from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";

// All config comes from .env (VITE_* variables, injected at build time).
const env = import.meta.env;

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const required = ["apiKey", "authDomain", "projectId", "appId"];
const missing = required.filter((k) => !firebaseConfig[k] || /^(your-|YOUR_)/.test(firebaseConfig[k]));

export let auth = null;
export let db = null;
export const firebaseEnabled = missing.length === 0;

if (firebaseEnabled) {
  try {
    const app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    if (env.VITE_USE_EMULATORS === "true") {
      connectAuthEmulator(auth, "http://localhost:9099", { disableWarnings: true });
      connectFirestoreEmulator(db, "localhost", 8081);
    }
  } catch (err) {
    console.warn("Firebase initialization failed:", err);
    auth = null;
    db = null;
  }
} else {
  console.warn(
    `Firebase disabled - missing/placeholder .env values: ${missing.map((k) => "VITE_FIREBASE_" + k.replace(/[A-Z]/g, (c) => "_" + c).toUpperCase()).join(", ")}. Progress is stored locally.`
  );
}
