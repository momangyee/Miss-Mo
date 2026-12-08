export const modes = ["a", "b", "bs", "c"] as const;
export type Mode = typeof modes[number];
export type AnswerItem = { id: string; answer: string };
export type GameContent = {
  a: AnswerItem[];
  b: { gaps: AnswerItem[] };
  bs: AnswerItem[];
  c: { gaps: AnswerItem[] };
};

export class InputError extends Error {}

export function normalizedAnswer(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ");
}

export function cleanLabel(value: unknown, label: string) {
  if (typeof value !== "string") throw new InputError(`Please enter your ${label}.`);
  const clean = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!clean || clean.length > 32 || /[\u0000-\u001f\u007f]/.test(clean)) {
    throw new InputError(`Your ${label} must contain 1–32 visible characters.`);
  }
  return clean;
}

export function parseMode(value: unknown): Mode {
  if (typeof value !== "string" || !modes.includes(value as Mode)) {
    throw new InputError("Please choose a valid game round.");
  }
  return value as Mode;
}

export function itemsFor(mode: Mode, content: GameContent): AnswerItem[] {
  return mode === "a" || mode === "bs" ? content[mode] : content[mode].gaps;
}

export function scoreAnswers(mode: Mode, answers: unknown, content: GameContent) {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    throw new InputError("The answers could not be read. Please try again.");
  }
  const items = itemsFor(mode, content);
  const allowed = new Set(items.map((item) => item.id));
  const entries = Object.entries(answers);
  if (entries.length > items.length || entries.some(([id, value]) =>
    !allowed.has(id) || typeof value !== "string" || value.length > 100)) {
    throw new InputError("The answers do not match this game round.");
  }
  const given = Object.fromEntries(entries) as Record<string, string>;
  const results = items.map((item) => ({
    id: item.id,
    submitted: given[item.id] ?? "",
    answer: item.answer,
    correct: normalizedAnswer(given[item.id] ?? "") === normalizedAnswer(item.answer),
  }));
  const correct = results.filter((item) => item.correct).length;
  const total = results.length;
  return { correct, total, accuracy: Math.round(100 * correct / total), results };
}

export function parseAttempt(body: unknown, content: GameContent) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new InputError("This attempt could not be read. Please try again.");
  }
  const input = body as Record<string, unknown>;
  const name = cleanLabel(input.name, "nickname");
  const roomCode = cleanLabel(input.roomCode, "class code").toLocaleUpperCase("en");
  const mode = parseMode(input.mode);
  if (typeof input.attemptId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.attemptId)) {
    throw new InputError("This attempt needs a valid ID. Please start a new round.");
  }
  if (typeof input.elapsedMs !== "number" || !Number.isInteger(input.elapsedMs) ||
    input.elapsedMs < 1 || input.elapsedMs > 7_200_000) {
    throw new InputError("A round must last between a moment and two hours.");
  }
  const score = scoreAnswers(mode, input.answers, content);
  return {
    attemptId: input.attemptId.toLowerCase(), name, nameKey: name.toLocaleLowerCase("en"),
    roomCode, mode, elapsedMs: input.elapsedMs, ...score,
  };
}
