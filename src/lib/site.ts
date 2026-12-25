// Vercel sets the production domain on every deployment, previews included.
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const url = process.env.SITE_URL || (vercel ? `https://${vercel}` : "http://localhost:3000");

export const SITE = {
  name: "Plainplay",
  tagline: "YouTube without the rabbit hole",
  description:
    "Search and watch YouTube with no feed, no recommendations, no comments and no autoplaying suggestions. Just the video you came for.",
  url: url.replace(/\/$/, ""),
  repo: "https://github.com/Shahryartariq/plainplay",
} as const;
