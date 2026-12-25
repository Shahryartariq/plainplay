import "server-only";
import { cacheLife } from "next/cache";
import { cutText, parseIsoDuration } from "./format";
import { samplePlaylist, sampleSearch, sampleVideo } from "./samples";
import type { Playlist, PlaylistItem, SearchInput, SearchResult, VideoDetail, VideoSummary, YouTubeErrorCode } from "./types";
import { YouTubeError, errorCode } from "./types";

const API = "https://www.googleapis.com/youtube/v3";
const PAGE_SIZE = 20;
const MAX_PLAYLIST_PAGES = 10; // 500 videos

let warnedAboutSamples = false;

/** Sample data in tests, or in development when no key is set. */
export function usingSampleData(): boolean {
  if (process.env.PLAINPLAY_SAMPLE_DATA === "1") return true;
  if (!process.env.YOUTUBE_API_KEY && process.env.NODE_ENV !== "production") {
    if (!warnedAboutSamples) {
      warnedAboutSamples = true;
      console.warn("[plainplay] YOUTUBE_API_KEY is not set, so sample data is used.");
    }
    return true;
  }
  return false;
}

// ------------------------------------------------------------ cache results

/**
 * Cached functions return an outcome instead of throwing. In production
 * builds Next.js replaces the message of an error thrown inside a cached
 * function, which would turn "quota used up" into a generic failure.
 * Successes are cached for hours; failures only for seconds.
 */
type Outcome<T> = { ok: true; value: T } | { ok: false; code: YouTubeErrorCode; detail: string };

async function capture<T>(work: () => Promise<T>): Promise<Outcome<T>> {
  try {
    const value = await work();
    cacheLife("hours");
    return { ok: true, value };
  } catch (error) {
    cacheLife("seconds");
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, code: errorCode(error), detail: message.replace(/^youtube:\w+\s*/, "") };
  }
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.ok) return outcome.value;
  throw new YouTubeError(outcome.code, outcome.detail || undefined);
}

function requireKey() {
  if (!process.env.YOUTUBE_API_KEY) throw new YouTubeError("config", "YOUTUBE_API_KEY is not set");
}

// ---------------------------------------------------------------- API calls

interface ApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: { reason?: string }[];
    details?: { reason?: string }[];
  };
}

/** Google reports the same problem in an old and a new format, so read both. */
function apiError(status: number, body: ApiErrorBody): YouTubeError {
  const old = body.error?.errors?.[0]?.reason ?? "";
  const reasons = [old, ...(body.error?.details ?? []).map((d) => d.reason ?? "")].join(" ").trim();

  if (/quotaExceeded|dailyLimitExceeded/.test(reasons)) return new YouTubeError("quota");
  if (/rateLimitExceeded|RATE_LIMIT_EXCEEDED/i.test(reasons)) {
    // Used for both the daily allowance and short bursts. A burst is over in a minute.
    const burst = /per ?minute/i.test(JSON.stringify(body.error));
    return burst ? new YouTubeError("upstream", reasons) : new YouTubeError("quota");
  }
  if (status === 404 || /NotFound|playlistItemsNotAccessible/.test(reasons)) return new YouTubeError("notFound");
  if (/keyInvalid|keyExpired|accessNotConfigured|forbidden|ipRefererBlocked|API_KEY_|SERVICE_DISABLED/.test(reasons) || status === 401) {
    return new YouTubeError("config", reasons || `HTTP ${status}`);
  }
  return new YouTubeError("upstream", reasons || `HTTP ${status}`);
}

async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new YouTubeError("config", "YOUTUBE_API_KEY is not set");

  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("key", key);

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new YouTubeError("upstream", "YouTube did not answer");
  }

  if (!res.ok) {
    throw apiError(res.status, (await res.json().catch(() => ({}))) as ApiErrorBody);
  }
  return (await res.json()) as T;
}

interface ApiVideo {
  id: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    publishedAt?: string;
    description?: string;
    liveBroadcastContent?: string;
    thumbnails?: Record<string, { url?: string } | undefined>;
  };
  contentDetails?: { duration?: string };
  status?: { embeddable?: boolean; privacyStatus?: string };
}

const VIDEO_FIELDS =
  "items(id,snippet(title,channelTitle,publishedAt,description,liveBroadcastContent,thumbnails(medium/url,high/url)),contentDetails/duration,status(embeddable,privacyStatus))";

function firstLines(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 180 ? `${cutText(flat, 177)}…` : flat;
}

export function toSummary(v: ApiVideo): VideoSummary | null {
  const s = v.snippet;
  if (!s?.title) return null;
  // Scheduled premieres have nothing to watch yet.
  if (s.liveBroadcastContent === "upcoming") return null;
  const live = s.liveBroadcastContent === "live";
  const duration = parseIsoDuration(v.contentDetails?.duration);
  return {
    id: v.id,
    title: s.title,
    channelTitle: s.channelTitle ?? "",
    publishedAt: s.publishedAt ?? "",
    durationSec: live || !duration ? null : duration,
    live,
    thumbnail: s.thumbnails?.medium?.url ?? s.thumbnails?.high?.url ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    snippet: firstLines(s.description ?? ""),
  };
}

/** Only what the playlist panel shows, so a long course stays a small download. */
function toPlaylistItem({ id, title, durationSec, live, thumbnail }: VideoSummary): PlaylistItem {
  return { id, title, durationSec, live, thumbnail };
}

async function videosById(ids: string[]): Promise<ApiVideo[]> {
  if (ids.length === 0) return [];
  const data = await api<{ items?: ApiVideo[] }>("/videos", {
    part: "snippet,contentDetails,status",
    id: ids.join(","),
    maxResults: "50",
    fields: VIDEO_FIELDS,
  });
  return data.items ?? [];
}

// ------------------------------------------------------------------ search

async function searchCached(
  q: string,
  length: SearchInput["length"],
  sort: SearchInput["sort"],
  pageToken: string,
): Promise<Outcome<SearchResult>> {
  "use cache: remote";
  return capture(async () => {
    const params: Record<string, string> = {
      part: "id",
      type: "video",
      videoEmbeddable: "true",
      q,
      maxResults: String(PAGE_SIZE),
      order: sort,
      fields: "nextPageToken,items/id/videoId",
    };
    if (length !== "any") params.videoDuration = length;
    if (pageToken) params.pageToken = pageToken;

    const found = await api<{ nextPageToken?: string; items?: { id?: { videoId?: string } }[] }>("/search", params);
    const ids = (found.items ?? []).map((i) => i.id?.videoId).filter((id): id is string => !!id);
    const details = await videosById(ids);
    const byId = new Map(details.map((v) => [v.id, v]));
    const items = ids
      .map((id) => byId.get(id))
      .filter((v): v is ApiVideo => !!v && v.status?.embeddable !== false)
      .map(toSummary)
      .filter((v): v is VideoSummary => v !== null);

    return { items, nextPageToken: found.nextPageToken ?? null };
  });
}

export async function searchVideos(input: SearchInput): Promise<SearchResult> {
  if (usingSampleData()) return sampleSearch(input);
  requireKey();
  return unwrap(await searchCached(input.q.toLowerCase(), input.length, input.sort, input.pageToken ?? ""));
}

// ------------------------------------------------------------------- video

async function videoCached(id: string): Promise<Outcome<VideoDetail>> {
  "use cache: remote";
  return capture(async () => {
    const [v] = await videosById([id]);
    if (!v || v.status?.privacyStatus === "private") throw new YouTubeError("notFound");
    const summary = toSummary({
      ...v,
      snippet: {
        ...v.snippet,
        liveBroadcastContent: v.snippet?.liveBroadcastContent === "upcoming" ? "none" : v.snippet?.liveBroadcastContent,
      },
    });
    if (!summary) throw new YouTubeError("notFound");
    const { snippet: _snippet, ...rest } = summary;
    void _snippet;
    return {
      ...rest,
      thumbnail: v.snippet?.thumbnails?.high?.url ?? rest.thumbnail,
      description: v.snippet?.description ?? "",
      embeddable: v.status?.embeddable !== false,
    };
  });
}

/** oEmbed needs no API key or quota, so it backs up the API. */
async function videoFromOEmbed(id: string): Promise<VideoDetail | null> {
  "use cache: remote";
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const data = res.ok ? ((await res.json()) as { title?: string; author_name?: string }) : null;
    if (!data?.title) {
      cacheLife("seconds");
      return null;
    }
    cacheLife("hours");
    return {
      id,
      title: data.title,
      channelTitle: data.author_name ?? "",
      publishedAt: "",
      durationSec: null,
      live: false,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      description: "",
      embeddable: true,
      partial: true,
    };
  } catch {
    cacheLife("seconds");
    return null;
  }
}

/**
 * Video details. If the API is unavailable (no key, quota used up, outage),
 * falls back to oEmbed, then to a bare record, so the video still plays.
 */
export async function getVideo(id: string): Promise<VideoDetail> {
  if (usingSampleData()) return sampleVideo(id);
  if (process.env.YOUTUBE_API_KEY) {
    const outcome = await videoCached(id);
    if (outcome.ok) return outcome.value;
    if (outcome.code === "notFound") throw new YouTubeError("notFound");
  }
  return (
    (await videoFromOEmbed(id)) ?? {
      id,
      title: "YouTube video",
      channelTitle: "",
      publishedAt: "",
      durationSec: null,
      live: false,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      description: "",
      embeddable: true,
      partial: true,
    }
  );
}

// ---------------------------------------------------------------- playlist

type PlaylistInfo = { items?: { snippet?: { title?: string } }[] };
type PlaylistPage = { nextPageToken?: string; items?: { contentDetails?: { videoId?: string } }[] };

/**
 * Every video in a playlist, in order. Pages have to be read one after another,
 * but the details of each page are fetched while the next page loads.
 */
async function playlistVideos(id: string): Promise<{ ids: string[]; details: ApiVideo[]; truncated: boolean }> {
  const ids: string[] = [];
  const batches: Promise<ApiVideo[]>[] = [];
  let pageToken = "";
  for (let page = 0; page < MAX_PLAYLIST_PAGES; page++) {
    const params: Record<string, string> = {
      part: "contentDetails",
      playlistId: id,
      maxResults: "50",
      fields: "nextPageToken,items/contentDetails/videoId",
    };
    if (pageToken) params.pageToken = pageToken;
    const data = await api<PlaylistPage>("/playlistItems", params);
    const found = (data.items ?? []).map((i) => i.contentDetails?.videoId).filter((v): v is string => !!v);
    ids.push(...found);
    const batch = videosById(found);
    batch.catch(() => {}); // Reported by Promise.all below, unless a later page fails first.
    batches.push(batch);
    pageToken = data.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return { ids, details: (await Promise.all(batches)).flat(), truncated: pageToken !== "" };
}

async function playlistCached(id: string): Promise<Outcome<Playlist>> {
  "use cache: remote";
  return capture(async () => {
    const [meta, { ids, details, truncated }] = await Promise.all([
      api<PlaylistInfo>("/playlists", { part: "snippet", id, fields: "items/snippet/title" }),
      playlistVideos(id),
    ]);
    const info = meta.items?.[0]?.snippet;
    if (!info) throw new YouTubeError("notFound");
    const byId = new Map(details.map((v) => [v.id, v]));

    const items: PlaylistItem[] = [];
    const seen = new Set<string>();
    for (const vid of ids) {
      const v = byId.get(vid);
      // Deleted and private videos come back without details; skip them.
      if (!v || seen.has(vid) || v.status?.privacyStatus === "private") continue;
      const summary = toSummary(v);
      if (!summary) continue;
      seen.add(vid);
      items.push(toPlaylistItem(summary));
    }
    if (items.length === 0) throw new YouTubeError("notFound");

    return {
      id,
      title: info.title ?? "Playlist",
      items,
      totalSec: items.reduce((sum, v) => sum + (v.durationSec ?? 0), 0),
      truncated,
    };
  });
}

export async function getPlaylist(id: string): Promise<Playlist> {
  if (usingSampleData()) return samplePlaylist(id);
  requireKey();
  return unwrap(await playlistCached(id));
}
