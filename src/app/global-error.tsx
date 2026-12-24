"use client";

/** Replaces the whole document, styles included, so it follows the device's light or dark setting. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <title>Plainplay hit a problem</title>
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <main style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 22 }}>Plainplay hit a problem</h1>
          <p>Trying again usually fixes it.</p>
          <button type="button" onClick={() => retry()} style={{ padding: "10px 18px", borderRadius: 999, border: "1px solid #ccc", cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
