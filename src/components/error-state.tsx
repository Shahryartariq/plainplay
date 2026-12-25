import Link from "next/link";
import type { ReactNode } from "react";
import { waitText } from "@/lib/format";
import type { YouTubeErrorCode } from "@/lib/types";

const COPY: Record<YouTubeErrorCode, { title: string; body: string }> = {
  quota: {
    title: "Searching is paused for today",
    body: "Plainplay has used its daily allowance from YouTube. Pasting a link to a video or playlist still works, and searching comes back tomorrow.",
  },
  rateLimited: {
    title: "That's a lot in a short time",
    body: "",
  },
  config: {
    title: "Search isn't set up yet",
    body: "This copy of Plainplay is missing its YouTube API key. Pasting a video link still works.",
  },
  notFound: {
    title: "Nothing here",
    body: "This video or playlist doesn't exist, or it's private.",
  },
  upstream: {
    title: "YouTube didn't answer",
    body: "This is usually brief. Try again in a moment.",
  },
};

interface Props {
  code: YouTubeErrorCode;
  retryHref?: string;
  /** Seconds until a rate-limited visitor can go on. */
  retryAfter?: number;
}

export function ErrorState({ code, retryHref, retryAfter }: Props) {
  const { title, body } = COPY[code];
  return (
    <Message title={title} body={code === "rateLimited" ? `Take a breath and try again ${waitText(retryAfter)}.` : body}>
      {retryHref && (code === "upstream" || code === "rateLimited") && (
        <Link className="button" href={retryHref}>
          Try again
        </Link>
      )}
    </Message>
  );
}

/** A whole page that says one thing, with a way back. */
export function Message({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <main className="page-message">
      <div className="empty-state" role="alert">
        <h1 className="empty-state__title">{title}</h1>
        <p className="empty-state__body">{body}</p>
        <div className="empty-state__actions">
          {children}
          <Link className="button button--ghost" href="/">
            Back to Plainplay
          </Link>
        </div>
      </div>
    </main>
  );
}
