/**
 * The form of a new run. It loads the defaults first, then shows the five seats and the run options. Errors appear
 * after the first submit, and then as the user fixes them. A valid form creates the run (POST /api/runs), then
 * starts it. The run is opened only after it has started. A start that fails leaves the form in place with a link
 * to the created run. Nothing is sent while a field has an error.
 */

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  type Defaults,
  type ProviderListing,
  controlRun,
  createRun,
  getDefaults,
  getProviders,
} from "../api.js";
import { hashForRun } from "../runHash.js";
import { createDraft, buildSetup, newSeed, type SeatDraft, type SetupDraft } from "./draft.js";
import { PlayerRow } from "./PlayerRow.js";
import { RunOptions } from "./RunOptions.js";
import { validateDraft } from "./validate.js";

interface SetupFormProps {
  providerRevision?: number;
  /** Called with the id of the run once it has started. The run is opened then, and not before. */
  onCreated: (id: string) => void;
  /** Called with the id of the run as soon as it is created, before it starts. The list of runs reloads then. */
  onRunSaved: (id: string) => void;
}

/** A run that was created, but did not start, and the server's reason. */
interface StartFailure {
  id: string;
  message: string;
}

type DefaultsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; defaults: Defaults; providers: ProviderListing[] };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function SetupForm({ onCreated, onRunSaved, providerRevision = 0 }: SetupFormProps) {
  const [state, setState] = useState<DefaultsState>({ status: "loading" });

  const heading = useRef<HTMLHeadingElement>(null);
  const [retry, setRetry] = useState(0);
  const [refreshError, setRefreshError] = useState<string>();

  useEffect(() => {
    let obsolete = false;
    Promise.all([getDefaults(), getProviders()]).then(
      ([defaults, { providers }]) => {
        if (!obsolete) {
          setState({ status: "ready", defaults, providers });
          setRefreshError(undefined);
        }
      },
      (error: unknown) => {
        if (!obsolete) {
          setState((previous) =>
            previous.status === "ready" ? previous : { status: "error", message: messageOf(error) },
          );
          setRefreshError(messageOf(error));
        }
      },
    );
    return () => {
      obsolete = true;
    };
  }, [providerRevision, retry]);

  const load = () => {
    heading.current?.focus();
    setState((previous) => (previous.status === "ready" ? previous : { status: "loading" }));
    setRefreshError(undefined);
    setRetry((value) => value + 1);
  };

  return (
    <section aria-labelledby="new-run-title" className="setup-section">
      <h2 ref={heading} tabIndex={-1} id="new-run-title" className="panel-title">
        New run
      </h2>
      {renderForm()}
    </section>
  );

  function renderForm() {
    if (state.status === "loading") {
      return (
        <p role="status" className="notice">
          Loading the defaults and providers…
        </p>
      );
    }
    if (state.status === "error") {
      return (
        <div>
          <p role="alert" className="notice notice--alert">
            {state.message}
          </p>
          <button type="button" className="button" onClick={load}>
            Try again
          </button>
        </div>
      );
    }
    return (
      <>
        {refreshError && (
          <div>
            <p role="alert" className="notice notice--alert">
              Could not refresh providers: {refreshError}
            </p>
            <button type="button" className="button" onClick={load}>
              Try again
            </button>
          </div>
        )}
        <DraftForm
          defaults={state.defaults}
          providers={state.providers}
          onCreated={onCreated}
          onRunSaved={onRunSaved}
        />
      </>
    );
  }
}

interface DraftFormProps extends SetupFormProps {
  defaults: Defaults;
  providers: ProviderListing[];
}

function DraftForm({ defaults, providers, onCreated, onRunSaved }: DraftFormProps) {
  // The seed of a new form is made once, when the form opens.
  const [draft, setDraft] = useState<SetupDraft>(() => createDraft(defaults, newSeed(), providers));
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [startFailure, setStartFailure] = useState<StartFailure | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const summaryRef = useRef<HTMLDivElement>(null);

  const errors = useMemo(() => validateDraft(draft), [draft]);
  const problemCount = Object.keys(errors.fields).length + errors.general.length;
  // Errors show only after the first submit, and from then on they follow the draft.
  const shownFields = submitted ? errors.fields : {};
  const shownGeneral = submitted ? errors.general : [];
  const names = draft.seats.map((seat) => seat.name);

  // The summary takes the focus after a submit that has problems, so a keyboard user hears them.
  useEffect(() => {
    if (focusRequest > 0) {
      summaryRef.current?.focus();
    }
  }, [focusRequest]);

  const update = (patch: Partial<SetupDraft>): void => {
    setDraft((previous) => ({ ...previous, ...patch }));
  };

  const updateSeat = (index: number, patch: Partial<SeatDraft>): void => {
    setDraft((previous) => ({
      ...previous,
      seats: previous.seats.map((seat, position) =>
        position === index ? { ...seat, ...patch } : seat,
      ),
    }));
  };

  /** Copies the provider, server address, model and settings of one LLM seat to every other LLM seat. */
  const copyToLlm = (index: number): void => {
    setDraft((previous) => {
      const source = previous.seats[index];
      if (source === undefined) {
        return previous;
      }
      return {
        ...previous,
        seats: previous.seats.map((seat, position) =>
          position === index || seat.kind !== "llm"
            ? seat
            : {
                ...seat,
                serverUrl: source.serverUrl,
                model: source.model,
                provider: source.provider,
                settings: { ...source.settings },
              },
        ),
      };
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setSubmitted(true);
    setServerError(null);
    setStartFailure(null);
    if (problemCount > 0) {
      setFocusRequest((count) => count + 1);
      return;
    }
    setSubmitting(true);
    try {
      const { id } = await createRun(buildSetup(draft));
      onRunSaved(id);
      try {
        await controlRun(id, "start");
      } catch (error) {
        setStartFailure({ id, message: messageOf(error) });
        return;
      }
      onCreated(id);
    } catch (error) {
      setServerError(messageOf(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="setup-form" onSubmit={(event) => void submit(event)} noValidate>
      <fieldset className="setup-section">
        <legend className="section-title">Players</legend>
        <p className="help">
          Five seats, in turn order. Seat 1 plays first. Each name must be different.
        </p>
        {draft.seats.map((seat, index) => (
          <PlayerRow
            // The seats never move, so the seat index is a stable key.
            key={index}
            index={index}
            seat={seat}
            providers={providers}
            names={names}
            errors={shownFields}
            defaultPrompt={defaults.DEFAULT_SYSTEM_PROMPT}
            onChange={(patch) => updateSeat(index, patch)}
            onCopyToLlm={() => copyToLlm(index)}
          />
        ))}
      </fieldset>

      <RunOptions draft={draft} names={names} errors={shownFields} onChange={update} />

      <div className="submit-bar">
        {submitted && problemCount > 0 && (
          <div ref={summaryRef} tabIndex={-1} role="alert" className="notice notice--alert">
            {problemCount === 1
              ? "One problem needs fixing before the run can be created."
              : `${problemCount} problems need fixing before the run can be created.`}
          </div>
        )}
        {shownGeneral.map((message) => (
          <p key={message} role="alert" className="notice notice--alert">
            {message}
          </p>
        ))}
        {serverError !== null && (
          <p role="alert" className="notice notice--alert">
            {serverError}
          </p>
        )}
        {startFailure !== null && (
          <p role="alert" className="notice notice--alert">
            The run {startFailure.id} was created, but it did not start. {startFailure.message}{" "}
            <a href={hashForRun(startFailure.id)}>Open run {startFailure.id}</a>
          </p>
        )}
        <button
          type="submit"
          className="button button--primary"
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting ? "Creating the run…" : "Create and start the run"}
        </button>
      </div>
    </form>
  );
}
