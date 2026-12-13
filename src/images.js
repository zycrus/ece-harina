// Question images. Anyone signed in can view; only admins (admins/{uid}) can change them.
import { doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";
import { db, auth } from "./firebase.js";

const adminCache = {};
export async function isAdmin(uid) {
  try { return (adminCache[uid] ??= (await getDoc(doc(db, "admins", uid))).exists()); }
  catch { return false; }
}

// Longest side 1000px, kept under Firestore's 1 MB document limit.
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1000 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; // keep transparent diagrams readable as JPEG
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const data = c.toDataURL("image/jpeg", 0.85);
  if (data.length > 900000) throw new Error("Image is too large. Crop it and try again.");
  return data;
}

export async function questionImage(box, fileId, qid, onSkip) {
  const key = `${encodeURIComponent(fileId)}__${qid}`;
  box.dataset.key = key;
  box.innerHTML = "";
  const user = auth?.currentUser;
  if (!db || !user) return;
  const ref = doc(db, "questionImages", key);
  let data = "", failed = false;
  try { data = (await getDoc(ref)).data()?.data || ""; } catch (e) { failed = true; console.warn("Image not loaded:", e); }
  const admin = onSkip && (await isAdmin(user.uid));
  if (box.dataset.key !== key) return; // moved on to another question

  const img = document.createElement("img");
  img.className = "q-image";
  img.alt = "Question illustration";
  const show = (src) => { img.src = src; img.hidden = !src; };
  show(data);
  box.append(img);
  if (!admin) return;

  const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
  const icon = (text, title) => Object.assign(document.createElement("button"),
    { type: "button", className: "admin-icon", textContent: text, title, ariaLabel: title });
  const add = icon("📷", "Add or replace image");
  const remove = icon("🗑", "Remove image");
  const skip = icon("⏭", "Skip to next question");
  const note = Object.assign(document.createElement("span"), { className: "subtitle" });
  const bar = Object.assign(document.createElement("div"), { className: "admin-bar" });
  if (failed) note.textContent = "Could not load the current image.";
  remove.hidden = !data;
  add.onclick = () => input.click();
  skip.onclick = () => onSkip();
  bar.append(note, add, remove, skip, input);
  box.append(bar);

  input.onchange = async () => {
    if (!input.files[0]) return;
    note.textContent = "Saving...";
    try {
      const next = await shrink(input.files[0]);
      await setDoc(ref, { data: next, by: user.uid });
      show(next);
      remove.hidden = false;
      note.textContent = "Image saved.";
    } catch (e) { note.textContent = `Not saved: ${e.code || e.message}`; }
  };
  remove.onclick = async () => {
    try {
      await deleteDoc(ref);
      show("");
      remove.hidden = true;
      input.value = "";
      note.textContent = "Image removed.";
    } catch (e) { note.textContent = `Not removed: ${e.code || e.message}`; }
  };
}
