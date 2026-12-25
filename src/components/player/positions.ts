/** Remembers where you stopped in each video (this browser only). */
import { createLocalStore } from "@/lib/local-store";

const MAX_ENTRIES = 200;
export const MIN_SECONDS = 30;
const END_MARGIN = 20;

type Positions = Record<string, [seconds: number, savedAt: number]>;

function sanitize(value: unknown): Positions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, [number, number]] =>
        Array.isArray(entry[1]) && Number.isFinite(entry[1][0]) && Number.isFinite(entry[1][1]),
    ),
  );
}

const store = createLocalStore("plainplay:positions", sanitize);

export function getPosition(id: string): number | undefined {
  const seconds = store.read()[id]?.[0];
  return seconds !== undefined && seconds >= MIN_SECONDS ? Math.floor(seconds) : undefined;
}

/** Saves a place. The first seconds and the closing credits aren't worth coming back to. */
export function setPosition(id: string, seconds: number, duration: number) {
  if (!Number.isFinite(seconds)) return;
  if (seconds < MIN_SECONDS || isNearEnd(seconds, duration)) {
    clearPosition(id);
    return;
  }
  const all: Positions = { ...store.read(), [id]: [Math.floor(seconds), Date.now()] };
  const newest = Object.entries(all).sort((a, b) => b[1][1] - a[1][1]).slice(0, MAX_ENTRIES);
  store.write(Object.fromEntries(newest));
}

export function clearPosition(id: string) {
  const { [id]: removed, ...rest } = store.read();
  if (removed) store.write(rest);
}

export function clearAllPositions() {
  store.clear();
}

export function isNearEnd(seconds: number, duration: number): boolean {
  return duration > 0 && duration - seconds < END_MARGIN;
}
