import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE.name,
    short_name: SITE.name,
    description: SITE.description,
    start_url: "/",
    display: "standalone",
    // On a phone with Plainplay installed, "Share" in the YouTube app can open the video here.
    share_target: { action: "/search", method: "GET", params: { text: "q" } },
    background_color: "#f6f6f2",
    theme_color: "#2a6a54",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
