/**
 * The run controls: Pause, Resume and Stop, and the error panel. The buttons offered follow the statuses in which the
 * controller accepts each action (see src/run/controller.ts). An error shows its kind, the seat and the message, with
 * Retry and Stop; the controls strip leaves those two to the panel, so they are never shown twice.
 */

import { useId, useState } from "react";
import type { RunView } from "../../run/projection.js";
import type { RunError, RunStatus } from "../../run/types.js";
import { type ControlAction, controlRun } from "../api.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { statusLabel } from "../format.js";

const PAUSABLE: readonly RunStatus[] = ["running", "waiting-human"];
const RESUMABLE: readonly RunStatus[] = ["paused", "stopped"];
const STOPPABLE: readonly RunStatus[] = ["running", "waiting-human", "paused"];

/** The readable kind of an error, for the error panel. */
const ERROR_KIND_LABELS: Record<RunError["kind"], string> = {
  "invalid-reply": "A reply was rejected",
  provider: "The model call failed",
  internal: "The run loop failed",
};

/** What the strip says when no action applies: an idle run is started in the Setup tab. */
function idleOrFinishedText(status: RunStatus): string {
  if (status === "idle") {
    return "Start the run in the Setup tab to begin it.";
  }
  return `No control applies while the run is ${statusLabel(status).toLowerCase()}.`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One control action at a time: the action in progress, and the failure of the last one. */
function useControlAction(runId: string) {
  const [busy, setBusy] = useState<ControlAction | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const act = async (action: ControlAction): Promise<void> => {
    setBusy(action);
    setFailure(null);
    try {
      await controlRun(runId, action);
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(null);
    }
  };
  return { busy, failure, act };
}

interface ErrorPanelProps {
  error: RunError;
  names: readonly string[];
  busy: ControlAction | null;
  failure: string | null;
  onAction: (action: ControlAction) => void;
}

/** The error of the run: its kind, the seat, the message, and the two actions that answer it. */
export function ErrorPanel({ error, names, busy, failure, onAction }: ErrorPanelProps) {
  const titleId = useId();
  return (
    <section className="error-panel" role="alert" aria-labelledby={titleId}>
      <h2 id={titleId} className="game-heading">
        The run stopped with an error
      </h2>
      <dl className="error-facts">
        <div>
          <dt>Kind</dt>
          <dd>{ERROR_KIND_LABELS[error.kind]}</dd>
        </div>
        <div>
          <dt>Seat</dt>
          <dd>
            <SeatLabel seat={error.seat} names={names} />
          </dd>
        </div>
      </dl>
      <p className="error-message">{error.message}</p>
      {failure !== null && <p className="notice notice--alert">{failure}</p>}
      <div className="run-control-buttons">
        <button
          type="button"
          className="button button--primary"
          disabled={busy !== null}
          onClick={() => onAction("retry")}
        >
          Retry
        </button>
        <button
          type="button"
          className="button"
          disabled={busy !== null}
          onClick={() => onAction("stop")}
        >
          Stop
        </button>
      </div>
    </section>
  );
}

interface RunControlsProps {
  run: RunView;
}

export function RunControls({ run }: RunControlsProps) {
  const { busy, failure, act } = useControlAction(run.id);
  const failed = run.status === "error" ? run.error : null;

  if (failed !== null) {
    return (
      <ErrorPanel
        error={failed}
        names={run.game.names}
        busy={busy}
        failure={failure}
        onAction={(action) => void act(action)}
      />
    );
  }

  const canPause = PAUSABLE.includes(run.status);
  const canResume = RESUMABLE.includes(run.status);
  const canStop = STOPPABLE.includes(run.status);
  const offers = canPause || canResume || canStop;

  return (
    <section className="run-controls" aria-label="Run controls">
      {offers ? (
        <div className="run-control-buttons">
          {canPause && (
            <button
              type="button"
              className="button"
              disabled={busy !== null}
              onClick={() => void act("pause")}
            >
              Pause
            </button>
          )}
          {canResume && (
            <button
              type="button"
              className="button"
              disabled={busy !== null}
              onClick={() => void act("resume")}
            >
              Resume
            </button>
          )}
          {canStop && (
            <button
              type="button"
              className="button"
              disabled={busy !== null}
              onClick={() => void act("stop")}
            >
              Stop
            </button>
          )}
        </div>
      ) : (
        <p className="empty-state">{idleOrFinishedText(run.status)}</p>
      )}
      {failure !== null && (
        <p role="alert" className="notice notice--alert">
          {failure}
        </p>
      )}
    </section>
  );
}
