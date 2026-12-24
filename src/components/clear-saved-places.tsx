"use client";

import { useState } from "react";
import { clearCourses } from "./player/courses";
import { clearAllPositions } from "./player/positions";

/** Forgets saved places and finished videos. Settings are kept. */
export function ClearSavedPlaces() {
  const [step, setStep] = useState<"idle" | "confirm" | "done">("idle");

  return (
    <div className="saved-data">
      {step === "confirm" ? (
        <>
          <span>This can&apos;t be undone.</span>
          <button
            type="button"
            className="button button--small"
            autoFocus
            onClick={() => {
              clearAllPositions();
              clearCourses();
              setStep("done");
            }}
          >
            Forget them
          </button>
          <button type="button" className="button button--ghost button--small" onClick={() => setStep("idle")}>
            Keep them
          </button>
        </>
      ) : (
        <button type="button" className="button button--ghost button--small" onClick={() => setStep("confirm")}>
          Forget my places and finished videos
        </button>
      )}
      <span role="status">{step === "done" && "Done. Nothing is saved now."}</span>
    </div>
  );
}
