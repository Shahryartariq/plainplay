/** Remembers what you finished, and where you are in each playlist (this browser only). */
import { useSyncExternalStore } from "react";
import { createLocalStore } from "@/lib/local-store";

const MAX_WATCHED = 2000;
const MAX_PLAYLISTS = 100;

export interface Courses {
  /** Finished videos, newest last. */
  watched: string[];
  /** The last video watched for a while in each playlist, newest last. */
  last: Record<string, string>;
}

const EMPTY: Courses = { watched: [], last: {} };

export function sanitizeCourses(value: unknown): Courses {
  const v = (value && typeof value === "object" ? value : {}) as { watched?: unknown; last?: unknown };
  const isText = (x: unknown): x is string => typeof x === "string";
  const last = v.last && typeof v.last === "object" && !Array.isArray(v.last) ? Object.entries(v.last) : [];
  return {
    watched: Array.isArray(v.watched) ? v.watched.filter(isText) : [],
    last: Object.fromEntries(last.filter((entry): entry is [string, string] => isText(entry[1]))),
  };
}

const store = createLocalStore("plainplay:courses", sanitizeCourses);

export function markWatched(id: string) {
  const { watched, last } = store.read();
  if (watched.includes(id)) return;
  store.write({ last, watched: [...watched, id].slice(-MAX_WATCHED) });
}

export function setLastPlayed(list: string, id: string) {
  const { watched, last } = store.read();
  if (last[list] === id) return;
  const { [list]: _old, ...others } = last;
  void _old;
  store.write({ watched, last: Object.fromEntries([...Object.entries(others), [list, id]].slice(-MAX_PLAYLISTS)) });
}

export function clearCourses() {
  store.clear();
}

export function useCourses(): Courses {
  return useSyncExternalStore(store.subscribe, store.read, () => EMPTY);
}

/**
 * Where to pick a playlist up again, as an index: the last video watched, or the
 * one after it if that one was finished. Only points forward from `current`, and
 * stays quiet about the video on screen, whose end screen offers the next one.
 */
export function resumeIndex(ids: string[], current: number, last: string | undefined, watched: Set<string>): number | null {
  if (!last) return null;
  const at = ids.indexOf(last);
  if (at < 0 || at === current) return null;
  const target = watched.has(last) ? at + 1 : at;
  return target > current && target < ids.length ? target : null;
}
