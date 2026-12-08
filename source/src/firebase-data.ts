import { getApps, initializeApp } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import {
  collection, doc, getDocFromServer, getDocsFromServer, getFirestore,
  limit, orderBy, query, runTransaction, serverTimestamp, where,
  type DocumentData, type Firestore,
} from "firebase/firestore";
import config from "./firebase-config.json";
import content from "../content.json";
import { cleanLabel, InputError, normalizedAnswer, parseAttempt, parseMode, type Mode } from "./rules";

const roomLimit = 2_000;
const appName = "dictation-quest-github";
type Services = { db: Firestore; uid: string };
let servicesPromise: Promise<Services> | undefined;

export type SavedAttempt = {
  attemptId: string; name: string; roomCode: string; mode: Mode;
  correct: number; total: number; accuracy: number; elapsedMs: number; createdAt: string;
};
type StoredAttempt = SavedAttempt & {
  uid: string; nameKey: string; answers: Record<string, string>; submissionHash: string;
};

async function services(): Promise<Services> {
  if (!servicesPromise) {
    servicesPromise = (async () => {
      if (!config.apiKey || config.projectId !== "moman-dictation-quest-26") {
        throw new Error("The separate class-results database is not configured yet.");
      }
      const app = getApps().find((candidate) => candidate.name === appName) ?? initializeApp(config, appName);
      const auth = getAuth(app);
      await auth.authStateReady();
      const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
      return { db: getFirestore(app), uid: user.uid };
    })().catch((error) => { servicesPromise = undefined; throw error; });
  }
  return servicesPromise;
}

export function canonicalRoom(value: unknown) {
  return cleanLabel(value, "class code").toLocaleUpperCase("en");
}

// Hex-encoded UTF-8 is reversible, has no path separators, and is verifiable in Rules.
export function roomDocumentId(roomCode: string) {
  return [...new TextEncoder().encode(canonicalRoom(roomCode))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicAttempt(data: DocumentData): SavedAttempt {
  const createdAt = data.createdAt?.toDate?.();
  if (!(createdAt instanceof Date) || Number.isNaN(createdAt.getTime())) {
    throw new Error("A class result has an invalid completion date.");
  }
  return {
    attemptId: data.attemptId, name: data.name, roomCode: data.roomCode, mode: data.mode,
    correct: data.correct, total: data.total, accuracy: data.accuracy,
    elapsedMs: data.elapsedMs, createdAt: createdAt.toISOString(),
  };
}

async function submissionHash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function saveAttempt(body: unknown) {
  const parsed = parseAttempt(body, content);
  const { db, uid } = await services();
  // Rules independently score these normalized answers against the fixed answer key.
  const answers = Object.fromEntries(parsed.results.map((item) => [item.id, normalizedAnswer(item.submitted)]));
  const hash = await submissionHash(JSON.stringify([
    parsed.nameKey, parsed.roomCode, parsed.mode, parsed.elapsedMs, Object.entries(answers),
  ]));
  const ref = doc(db, "rooms", roomDocumentId(parsed.roomCode), "attempts", parsed.attemptId);
  let duplicate = false;
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(ref);
    duplicate = existing.exists();
    if (existing.exists()) {
      const data = existing.data();
      if (data.submissionHash !== hash || data.nameKey !== parsed.nameKey ||
          data.roomCode !== parsed.roomCode || data.mode !== parsed.mode) {
        throw new InputError("This attempt was already saved with different answers. Please start a new round.");
      }
      return;
    }
    transaction.set(ref, {
      attemptId: parsed.attemptId, uid, roomCode: parsed.roomCode,
      name: parsed.name, nameKey: parsed.nameKey, mode: parsed.mode,
      answers, correct: parsed.correct, total: parsed.total, accuracy: parsed.accuracy,
      elapsedMs: parsed.elapsedMs, createdAt: serverTimestamp(), submissionHash: hash,
    });
  });
  // Require an acknowledged server timestamp before reporting a successful class upload.
  const saved = await getDocFromServer(ref);
  if (!saved.exists()) throw new Error("The saved result could not be read. Please retry uploading it.");
  return { ...publicAttempt(saved.data()), results: parsed.results, duplicate };
}

async function matchingAttempts(roomCode: string, field: "mode" | "nameKey", value: string, max: number): Promise<StoredAttempt[]> {
  const { db } = await services();
  const result = await getDocsFromServer(query(
    collection(db, "rooms", roomDocumentId(roomCode), "attempts"),
    where(field, "==", value), orderBy("createdAt", "desc"), limit(max),
  ));
  return result.docs.map((snapshot) => {
    const data = snapshot.data();
    return { ...publicAttempt(data), uid: data.uid, nameKey: data.nameKey,
      answers: data.answers, submissionHash: data.submissionHash };
  });
}

function chronology(a: SavedAttempt, b: SavedAttempt) {
  return a.createdAt.localeCompare(b.createdAt) || a.attemptId.localeCompare(b.attemptId);
}
function ranking(a: SavedAttempt, b: SavedAttempt) {
  return b.correct / b.total - a.correct / a.total || a.elapsedMs - b.elapsedMs ||
    chronology(a, b) || a.name.localeCompare(b.name);
}

export function aggregateLeaderboard(rows: StoredAttempt[], mode: Mode) {
  const byName = new Map<string, StoredAttempt[]>();
  for (const row of rows) {
    if (row.mode !== mode) continue;
    const attempts = byName.get(row.nameKey) ?? [];
    attempts.push(row);
    byName.set(row.nameKey, attempts);
  }
  return [...byName.values()].map((attempts) => {
    const ordered = [...attempts].sort(chronology);
    const best = [...attempts].sort(ranking)[0];
    return { name: best.name, correct: best.correct, total: best.total, accuracy: best.accuracy,
      elapsedMs: best.elapsedMs, createdAt: best.createdAt, attempts: attempts.length,
      improvement: ordered.at(-1)!.accuracy - ordered[0].accuracy };
  }).sort((a, b) => ranking({ ...a, attemptId: "", roomCode: "", mode }, { ...b, attemptId: "", roomCode: "", mode }));
}

function readableError(error: unknown): Error {
  if (error instanceof InputError) return error;
  const code = (error as { code?: string })?.code;
  if (code === "permission-denied") return new Error("Class results could not be saved or read. Please try again or tell your teacher.");
  if (code === "resource-exhausted" || code === "auth/quota-exceeded") {
    return new Error("The class scoreboard has reached its daily allowance. Your game result can stay on this device; try the class upload later.");
  }
  if (code === "auth/operation-not-allowed" || code === "auth/configuration-not-found") {
    return new Error("The class scoreboard is still being set up. Please tell your teacher.");
  }
  if (code) return new Error("The class scoreboard could not connect. Please check your connection and retry.");
  return error instanceof Error ? error : new Error("Class results are temporarily unavailable. Please retry.");
}

/** API-shaped adapter so the same game UI runs entirely on GitHub Pages. */
export async function gameApi<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    const url = new URL(path, "https://dictation.invalid");
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.pathname === "/api/attempts" && method === "POST") {
      if (typeof init?.body !== "string" || init.body.length > 20_000) {
        throw new InputError("This attempt could not be read. Please retry.");
      }
      let body: unknown;
      try { body = JSON.parse(init.body); } catch { throw new InputError("This attempt could not be read. Please retry."); }
      return await saveAttempt(body) as T;
    }
    if (method !== "GET" || !["/api/leaderboard", "/api/progress"].includes(url.pathname)) {
      throw new InputError("That class-results action is unavailable.");
    }
    const roomCode = canonicalRoom(url.searchParams.get("roomCode"));
    if (url.pathname === "/api/leaderboard") {
      const mode = parseMode(url.searchParams.get("mode"));
      const rows = await matchingAttempts(roomCode, "mode", mode, roomLimit);
      const allEntries = aggregateLeaderboard(rows, mode);
      return { roomCode, mode, entries: allEntries.slice(0, 100), participants: allEntries.length,
        roomLimit, roundLimit: roomLimit, truncated: rows.length === roomLimit,
        ranking: "Highest accuracy first, then shortest time. One best result per nickname." } as T;
    }
    const name = cleanLabel(url.searchParams.get("name"), "nickname");
    const nameKey = name.toLocaleLowerCase("en");
    const rows = await matchingAttempts(roomCode, "nameKey", nameKey, 60);
    const attempts = rows.filter((row) => row.nameKey === nameKey).sort(chronology).slice(-60)
      .map(({ uid: _uid, nameKey: _nameKey, answers: _answers, submissionHash: _hash, ...attempt }) => attempt);
    return { name, roomCode, attempts, historyLimit: 60 } as T;
  } catch (error) { throw readableError(error); }
}
