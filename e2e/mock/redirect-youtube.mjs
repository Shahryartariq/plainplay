// Loaded into `next start` with NODE_OPTIONS=--import. Sends every call to
// YouTube to the local stand-in (youtube-server.mjs), so the real server code
// runs end to end without touching YouTube or spending quota.
const target = process.env.MOCK_YOUTUBE_URL;
const realFetch = globalThis.fetch;

if (target) {
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "www.googleapis.com" || url.hostname === "www.youtube.com") {
      return realFetch(new URL(url.pathname + url.search, target), init);
    }
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      return Promise.reject(new Error(`Tests must not call ${url.hostname}`));
    }
    return realFetch(input, init);
  };
}
