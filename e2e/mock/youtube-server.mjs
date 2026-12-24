// A small stand-in for the YouTube Data API and oEmbed: `node youtube-server.mjs <port>`.
// The search words, video id or playlist id decide how it answers.
// GET /__calls?match=text lists the calls it received, so tests can count them.
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 3102);
const calls = [];

const error = (status, reason, extra = {}) => ({
  status,
  body: { error: { code: status, errors: [{ reason, domain: "youtube" }], ...extra } },
});

/** Errors by keyword. The shapes are copied from real YouTube answers. */
const ERRORS = {
  quota: error(403, "quotaExceeded"),
  busy: error(403, "rateLimitExceeded", {
    message: "Quota exceeded for quota metric 'Queries' and limit 'Queries per minute' of service 'youtube.googleapis.com'.",
  }),
  badkey: error(400, "badRequest", { status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] }),
  outage: error(500, "backendError"),
  html: { status: 200, raw: "<html>Service unavailable</html>" },
};

function errorFor(text) {
  const key = Object.keys(ERRORS).find((k) => text.toLowerCase().includes(k));
  return key ? ERRORS[key] : null;
}

function video(id) {
  const upcoming = id.startsWith("upcoming");
  return {
    id,
    snippet: {
      title: `Mock video ${id}`,
      channelTitle: "Mock channel",
      publishedAt: "2025-01-01T00:00:00Z",
      description: "0:00 Start\n1:30 Middle",
      liveBroadcastContent: upcoming ? "upcoming" : "none",
      thumbnails: { medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } },
    },
    contentDetails: { duration: upcoming ? "P0D" : "PT10M" },
    status: { embeddable: true, privacyStatus: "public" },
  };
}

const pad = (prefix, n) => prefix + String(n).padStart(11 - prefix.length, "0");

function search(params) {
  const q = params.get("q") ?? "";
  const failure = errorFor(q);
  if (failure) return failure;
  const page = Number(params.get("pageToken")?.replace("PAGE", "") || 1);
  // "premieres": the first page holds nothing playable, the second page does.
  const prefix = q.includes("premieres") && page === 1 ? "upcoming" : `s${page}`;
  const items = Array.from({ length: 20 }, (_, i) => ({ id: { videoId: pad(prefix, i) } }));
  return { body: { items, ...(page < 3 ? { nextPageToken: `PAGE${page + 1}` } : {}) } };
}

function playlistItems(params) {
  const id = params.get("playlistId") ?? "";
  if (id.includes("Private")) return error(403, "playlistItemsNotAccessible");
  const total = Number(/(\d+)$/.exec(id)?.[1] ?? 3);
  const page = Number(params.get("pageToken")?.replace("PAGE", "") || 1);
  const from = (page - 1) * 50;
  const items = Array.from({ length: Math.max(0, Math.min(50, total - from)) }, (_, i) => ({
    contentDetails: { videoId: pad("p", from + i) },
  }));
  return { body: { items, ...(from + 50 < total ? { nextPageToken: `PAGE${page + 1}` } : {}) } };
}

function answer(url) {
  const p = url.searchParams;
  switch (url.pathname) {
    case "/youtube/v3/search":
      return search(p);
    case "/youtube/v3/videos": {
      const ids = (p.get("id") ?? "").split(",").filter(Boolean);
      const failure = ids.length === 1 && errorFor(ids[0]);
      return failure || { body: { items: ids.filter((id) => !id.startsWith("gone")).map(video) } };
    }
    case "/youtube/v3/playlists": {
      const id = p.get("id") ?? "";
      if (id.includes("Missing")) return { body: { items: [] } };
      return errorFor(id) ?? { body: { items: [{ snippet: { title: `Mock course ${id}`, channelTitle: "Mock channel" } }] } };
    }
    case "/youtube/v3/playlistItems":
      return playlistItems(p);
    case "/oembed":
      return { body: { title: "Title from oEmbed", author_name: "Mock channel" } };
    default:
      return { status: 404, body: {} };
  }
}

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const send = (status, body, type = "application/json") => {
    res.writeHead(status, { "Content-Type": type });
    res.end(body);
  };
  if (url.pathname === "/__calls") {
    const match = url.searchParams.get("match") ?? "";
    return send(200, JSON.stringify(calls.filter((c) => c.includes(match))));
  }
  if (url.pathname === "/") return send(200, "ok", "text/plain");
  url.searchParams.delete("key");
  calls.push(decodeURIComponent(url.pathname + url.search));
  const { status = 200, body, raw } = answer(url);
  // A realistic wait, so sequential and parallel calls can be told apart.
  setTimeout(() => send(status, raw ?? JSON.stringify(body), raw ? "text/html" : undefined), 60);
}).listen(port, () => console.log(`Mock YouTube on ${port}`));
