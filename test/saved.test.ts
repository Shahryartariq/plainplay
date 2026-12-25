import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalStore } from "@/lib/local-store";
import { resumeIndex, sanitizeCourses } from "@/components/player/courses";

/** Just enough of localStorage, with switches for the ways it fails. */
class FakeStorage {
  data = new Map<string, string>();
  blocked = false;
  full = false;
  getItem(key: string) {
    if (this.blocked) throw new Error("SecurityError");
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.blocked || this.full) throw new Error("QuotaExceededError");
    this.data.set(key, value);
  }
  removeItem(key: string) {
    if (this.blocked) throw new Error("SecurityError");
    this.data.delete(key);
  }
}

let storage: FakeStorage;
const saved = (key: string) => JSON.parse(storage.data.get(key) ?? "null");

beforeEach(() => {
  storage = new FakeStorage();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", new EventTarget());
  vi.resetModules();
});

const loadPositions = () => import("@/components/player/positions");
const loadCourses = () => import("@/components/player/courses");

describe("local store", () => {
  const make = () => createLocalStore("k", (v) => (Array.isArray(v) ? (v as number[]) : []));

  it("returns the same object until something changes", () => {
    const store = make();
    storage.data.set("k", "[1]");
    const first = store.read();
    expect(first).toEqual([1]);
    expect(store.read()).toBe(first);
    store.write([1, 2]);
    expect(store.read()).toEqual([1, 2]);
  });

  it("survives broken, blocked and full storage", () => {
    const store = make();
    storage.data.set("k", "{not json");
    expect(store.read()).toEqual([]);
    storage.full = true;
    expect(() => store.write([1])).not.toThrow();
    storage.blocked = true;
    expect(store.read()).toEqual([]);
    expect(() => store.clear()).not.toThrow();
  });

  it("tells listeners about changes here and in other tabs", () => {
    const store = make();
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.write([1]);
    expect(listener).toHaveBeenCalledTimes(1);
    const fromOtherTab = (key: string | null) => window.dispatchEvent(Object.assign(new Event("storage"), { key }));
    fromOtherTab("something else");
    expect(listener).toHaveBeenCalledTimes(1);
    fromOtherTab("k");
    fromOtherTab(null);
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    store.write([2]);
    fromOtherTab("k");
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe("saved places", () => {
  it("saves the middle of a video, but not the start or the end", async () => {
    const { getPosition, setPosition } = await loadPositions();
    setPosition("a", 29, 600);
    expect(getPosition("a")).toBeUndefined();
    setPosition("a", 120.7, 600);
    expect(getPosition("a")).toBe(120);
    setPosition("a", 585, 600);
    expect(getPosition("a")).toBeUndefined();
  });

  it("saves in a live stream, which has no length", async () => {
    const { getPosition, setPosition } = await loadPositions();
    setPosition("live", 300, 0);
    expect(getPosition("live")).toBe(300);
  });

  it("keeps the 200 most recent", async () => {
    vi.useFakeTimers();
    const { getPosition, setPosition } = await loadPositions();
    for (let i = 0; i < 205; i++) {
      vi.setSystemTime(1_000_000 + i);
      setPosition(`v${i}`, 60, 600);
    }
    vi.useRealTimers();
    expect(Object.keys(saved("plainplay:positions"))).toHaveLength(200);
    expect(getPosition("v4")).toBeUndefined();
    expect(getPosition("v5")).toBe(60);
  });

  // One bad entry used to stop every later save, silently.
  it.each(["[]", "null", "5", '{"bad":null,"worse":[null],"text":"x"}'])("still saves when storage holds %s", async (raw) => {
    storage.data.set("plainplay:positions", raw);
    const { getPosition, setPosition } = await loadPositions();
    setPosition("a", 100, 600);
    setPosition("b", 200, 600);
    expect(getPosition("a")).toBe(100);
    expect(getPosition("b")).toBe(200);
  });

  it("ignores a time the player can't give", async () => {
    const { getPosition, setPosition } = await loadPositions();
    setPosition("a", 100, 600);
    setPosition("a", Number.NaN, 600);
    expect(getPosition("a")).toBe(100);
  });
});

describe("course progress", () => {
  it("remembers finished videos once each, and the last video of each playlist", async () => {
    const { markWatched, setLastPlayed } = await loadCourses();
    markWatched("a");
    markWatched("b");
    markWatched("a");
    setLastPlayed("L1", "a");
    setLastPlayed("L2", "x");
    setLastPlayed("L1", "b");
    expect(saved("plainplay:courses")).toEqual({ watched: ["a", "b"], last: { L2: "x", L1: "b" } });
  });

  it("stays within its limits by forgetting the oldest", async () => {
    storage.data.set("plainplay:courses", JSON.stringify({
      watched: Array.from({ length: 2000 }, (_, i) => `v${i}`),
      last: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`L${i}`, "x"])),
    }));
    const { markWatched, setLastPlayed } = await loadCourses();
    markWatched("new");
    setLastPlayed("Lnew", "new");
    const after = saved("plainplay:courses");
    expect(after.watched).toHaveLength(2000);
    expect(after.watched[0]).toBe("v1");
    expect(after.watched.at(-1)).toBe("new");
    expect(Object.keys(after.last)).toHaveLength(100);
    expect(after.last).not.toHaveProperty("L0");
    expect(after.last.Lnew).toBe("new");
  });

  it("drops anything unexpected", () => {
    for (const bad of [undefined, null, 5, "x", [], { watched: "a", last: ["b"] }]) {
      expect(sanitizeCourses(bad)).toEqual({ watched: [], last: {} });
    }
    expect(sanitizeCourses({ watched: ["a", 1, null], last: { L: "a", M: 2 } })).toEqual({ watched: ["a"], last: { L: "a" } });
  });

  it("knows where to pick a playlist up again", () => {
    const ids = ["a", "b", "c", "d"];
    const none = new Set<string>();
    expect(resumeIndex(ids, 0, "c", none)).toBe(2);
    // Finished: the next one.
    expect(resumeIndex(ids, 0, "c", new Set(["c"]))).toBe(3);
    // Finished the last one: nothing left.
    expect(resumeIndex(ids, 0, "d", new Set(["d"]))).toBeNull();
    // Already there, or further along.
    expect(resumeIndex(ids, 2, "c", none)).toBeNull();
    expect(resumeIndex(ids, 3, "b", none)).toBeNull();
    // Just finished here: the end screen already offers the next one.
    expect(resumeIndex(ids, 0, "a", new Set(["a"]))).toBeNull();
    // Never opened, or since removed from the playlist.
    expect(resumeIndex(ids, 0, undefined, none)).toBeNull();
    expect(resumeIndex(ids, 0, "gone", none)).toBeNull();
    expect(resumeIndex([], -1, "a", none)).toBeNull();
  });
});
