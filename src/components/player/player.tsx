"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatClock } from "@/lib/format";
import { youtubeWatchUrl } from "@/lib/youtube-url";
import { EyeIcon, ExternalIcon, NextIcon, PlayIcon, ReplayIcon } from "../icons";
import { startNavigation } from "../nav-progress";
import { read as readPrefs, usePrefs } from "../use-prefs";
import { markWatched, setLastPlayed } from "./courses";
import { MIN_SECONDS, clearPosition, getPosition, isNearEnd, setPosition } from "./positions";
import { STATE, loadYouTubeApi, playerErrorMessage, type YTPlayer } from "./youtube-api";

export const SEEK_EVENT = "plainplay:seek";

/** Lets other components (like description timestamps) move the player. */
export function seekPlayer(seconds: number) {
  window.dispatchEvent(new CustomEvent<number>(SEEK_EVENT, { detail: seconds }));
}

type Status = "loading" | "ready" | "playing" | "paused" | "ended" | "error" | "blocked";

interface Props {
  id: string;
  title: string;
  embeddable: boolean;
  list?: string;
  /** Start time from the link, in seconds. Overrides the saved position. */
  start?: number;
  next?: { href: string; title: string } | null;
  thumbnail: string;
}

const SHIELD_DELAY = 600;
const AUTOPLAY_SECONDS = 5;
/** A blocked player frame reports nothing at all, so stop waiting at some point. */
const READY_TIMEOUT = 20_000;

export function Player({ id, title, embeddable, list, start, next, thumbnail }: Props) {
  const router = useRouter();
  const [prefs] = usePrefs();
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const shieldTimer = useRef<number | undefined>(undefined);
  const [status, setStatus] = useState<Status>(embeddable ? "loading" : "error");
  const [errorText, setErrorText] = useState(embeddable ? "" : playerErrorMessage(101));
  const [peek, setPeek] = useState(false);
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  }, [next]);

  // The player's methods only exist once it is ready. A jump asked for earlier waits here.
  const ready = useRef(false);
  const pendingSeek = useRef<number | null>(null);
  // Where playback should begin. Until the player gets there it may be showing an
  // ad and reporting 0, which must not replace the saved place.
  const expectedStart = useRef(0);
  const inPlayback = useRef(false);

  const saveNow = useCallback(() => {
    const p = playerRef.current;
    if (!p || !ready.current || !inPlayback.current) return;
    const seconds = p.getCurrentTime();
    const duration = p.getDuration();
    if (seconds < expectedStart.current - 5) return;
    expectedStart.current = 0;
    setPosition(id, seconds, duration);
    if (isNearEnd(seconds, duration) && seconds > duration * 0.9) markWatched(id);
    // A quick look at a video doesn't change where you are in a course.
    if (list && seconds >= MIN_SECONDS) setLastPlayed(list, id);
  }, [id, list]);

  const seek = useCallback((seconds: number) => {
    const p = playerRef.current;
    if (!p || !ready.current) {
      pendingSeek.current = seconds;
      return;
    }
    expectedStart.current = 0;
    p.seekTo(seconds, true);
    p.playVideo();
  }, []);

  // Next.js keeps the page around, hidden, after you leave it. Coming back starts
  // a new player, so nothing about the old one may survive, least of all a countdown.
  useLayoutEffect(() => {
    if (!embeddable) return;
    return () => {
      setStatus("loading");
      setCountdown(null);
      setResumedAt(null);
      setPeek(false);
    };
  }, [embeddable]);

  // Create the player. Re-created only when the video (or a retry) changes.
  useEffect(() => {
    if (!embeddable) return;
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    const mount = document.createElement("div");
    host.appendChild(mount);

    const startAt = start ?? getPosition(id);
    expectedStart.current = startAt ?? 0;
    let readyTimer: number | undefined;

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        readyTimer = window.setTimeout(() => setStatus("blocked"), READY_TIMEOUT);
        playerRef.current = new YT.Player(mount, {
          host: "https://www.youtube-nocookie.com",
          videoId: id,
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 1,
            rel: 0,
            iv_load_policy: 3,
            playsinline: 1,
            modestbranding: 1,
            enablejsapi: 1,
            origin: window.location.origin,
            start: startAt,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              window.clearTimeout(readyTimer);
              ready.current = true;
              e.target.getIframe().setAttribute("title", `${title} (video player)`);
              setStatus("ready");
              if (pendingSeek.current !== null) {
                seek(pendingSeek.current);
                pendingSeek.current = null;
              } else if (startAt && start === undefined) {
                setResumedAt(startAt);
              }
            },
            onStateChange: (e) => {
              if (cancelled) return;
              window.clearTimeout(shieldTimer.current);
              switch (e.data) {
                case STATE.PLAYING:
                case STATE.BUFFERING:
                  inPlayback.current = true;
                  setStatus("playing");
                  setPeek(false);
                  setCountdown(null);
                  break;
                case STATE.PAUSED:
                  saveNow();
                  // A short delay, so seeking (which pauses for a moment) doesn't flash the cover.
                  shieldTimer.current = window.setTimeout(() => setStatus("paused"), SHIELD_DELAY);
                  break;
                case STATE.ENDED:
                  inPlayback.current = false;
                  clearPosition(id);
                  markWatched(id);
                  if (list) setLastPlayed(list, id);
                  setStatus("ended");
                  setResumedAt(null);
                  if (nextRef.current && readPrefs().autoplayNext) setCountdown(AUTOPLAY_SECONDS);
                  break;
              }
            },
            onError: (e) => {
              if (cancelled) return;
              window.clearTimeout(readyTimer);
              setErrorText(playerErrorMessage(e.data));
              setStatus("error");
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) setStatus("blocked");
      });

    return () => {
      cancelled = true;
      window.clearTimeout(shieldTimer.current);
      window.clearTimeout(readyTimer);
      saveNow();
      ready.current = false;
      inPlayback.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        // Already gone.
      }
      playerRef.current = null;
      host.replaceChildren();
    };
    // `title`, `list` and `start` are read once per video on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, embeddable, attempt]);

  // Save the position every few seconds while playing, and when leaving.
  useEffect(() => {
    if (status !== "playing") return;
    const timer = window.setInterval(saveNow, 5000);
    window.addEventListener("pagehide", saveNow);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", saveNow);
      saveNow();
    };
  }, [status, saveNow]);

  // Timestamps in the description jump here.
  useEffect(() => {
    const onSeek = (e: Event) => {
      const seconds = (e as CustomEvent<number>).detail;
      if (typeof seconds !== "number") return;
      seek(seconds);
      const rect = hostRef.current?.getBoundingClientRect();
      if (rect && (rect.top < 0 || rect.bottom > window.innerHeight)) {
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        hostRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
      }
    };
    window.addEventListener(SEEK_EVENT, onSeek);
    return () => window.removeEventListener(SEEK_EVENT, onSeek);
  }, [seek]);

  // A new start time for the same video (a pasted link) moves the player too.
  const appliedStart = useRef(start);
  useEffect(() => {
    if (appliedStart.current === start) return;
    appliedStart.current = start;
    if (start !== undefined) seek(start);
  }, [start, seek]);

  const goNext = useCallback(() => {
    setCountdown(null);
    if (!nextRef.current) return;
    startNavigation();
    router.push(nextRef.current.href);
  }, [router]);

  // Autoplay countdown for the next video in a playlist. Turning autoplay off stops it.
  const counting = countdown !== null && prefs.autoplayNext;
  useEffect(() => {
    if (!counting) return;
    const timer = window.setTimeout(() => (countdown > 1 ? setCountdown(countdown - 1) : goNext()), 1000);
    return () => window.clearTimeout(timer);
  }, [counting, countdown, goNext]);

  // The resume note fades out by itself.
  useEffect(() => {
    if (resumedAt === null) return;
    const timer = window.setTimeout(() => setResumedAt(null), 6000);
    return () => window.clearTimeout(timer);
  }, [resumedAt]);

  const play = () => playerRef.current?.playVideo();
  const replay = () => {
    setCountdown(null);
    seek(0);
  };
  const nextButton = next && (
    <button type="button" className="button" onClick={goNext}>
      <NextIcon width={18} height={18} /> Next in playlist
    </button>
  );

  const showShield = status === "paused" && prefs.pauseShield && !peek;
  const youtubeUrl = youtubeWatchUrl(id, list, start);

  return (
    <section className="player" aria-label="Video player" data-status={status}>
      <div className="player__frame">
        <div ref={hostRef} className="player__host" />

        {status === "loading" && (
          <div className="player__overlay player__overlay--loading">
            <span className="spinner" role="status" aria-label="Loading video" />
          </div>
        )}

        {showShield && (
          <div className="player__overlay player__overlay--shield">
            <button type="button" className="player__big-button" onClick={play} aria-label="Resume video">
              <PlayIcon width={30} height={30} />
            </button>
            <p className="player__overlay-title">Paused</p>
            <button type="button" className="text-button" onClick={() => setPeek(true)}>
              <EyeIcon width={16} height={16} /> Show the frame
            </button>
          </div>
        )}

        {status === "ended" && (
          <div className="player__overlay player__overlay--ended">
            <p className="player__overlay-title">That&apos;s the end of the video.</p>
            <div className="player__actions">
              <button type="button" className="button button--ghost" onClick={replay}>
                <ReplayIcon width={18} height={18} /> Watch again
              </button>
              {nextButton}
            </div>
            {next && (
              <p className="player__next">
                {counting ? (
                  <>
                    <span className="player__next-clock" aria-hidden>
                      Up next in {countdown}s: <strong>{next.title}</strong>
                    </span>{" "}
                    <button type="button" className="text-button" onClick={() => setCountdown(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    Next: <strong>{next.title}</strong>
                  </>
                )}
              </p>
            )}
          </div>
        )}

        {(status === "error" || status === "blocked") && (
          <div className="player__overlay player__overlay--error">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="player__poster" src={thumbnail} alt="" />
            <div className="player__error-box">
              <p className="player__overlay-title">
                {status === "blocked"
                  ? "The YouTube player didn't load. A content blocker or a weak connection can cause this."
                  : errorText}
              </p>
              <div className="player__actions">
                {status === "blocked" && (
                  <button type="button" className="button" onClick={() => {
                    setStatus("loading");
                    setAttempt((a) => a + 1);
                  }}>
                    Try again
                  </button>
                )}
                {nextButton}
                <a className="button button--ghost" href={youtubeUrl} target="_blank" rel="noopener noreferrer">
                  Watch on YouTube <ExternalIcon width={16} height={16} />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Says it once. The visible countdown changes every second. */}
      <p className="visually-hidden player__announce" aria-live="polite">
        {status === "ended" && (next && counting ? `Up next: ${next.title}` : "The video has ended.")}
      </p>

      <p className="player__toast" aria-live="polite" data-visible={resumedAt !== null ? "" : undefined}>
        {resumedAt !== null && (
          <>
            Resumed at {formatClock(resumedAt)}.{" "}
            <button type="button" className="text-button" onClick={() => {
              setResumedAt(null);
              clearPosition(id);
              seek(0);
            }}>
              Start from the beginning
            </button>
          </>
        )}
      </p>
    </section>
  );
}
