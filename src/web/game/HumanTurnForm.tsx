/**
 * The reply form of a person. The projection names the pending request to the spectator and to the seat that it asks, so
 * the form appears for both (see personRequestOf in model.ts). It offers only what the request allows (PendingRequest.allow),
 * and it checks the reply with the engine's rules before anything is sent (forms/reply.ts). The server checks the reply
 * again, and its reason is shown next to the form when it refuses one. The form takes a reply only while the run waits for
 * a person. In any other status it is shown with its controls disabled, so no reply is claimed to be expected.
 */

import { useEffect, useId, useRef, useState } from "react";
import type { PendingRequest } from "../../engine/types.js";
import type { RunView } from "../../run/projection.js";
import { submitTurn } from "../api.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { statusLabel } from "../format.js";
import { MedalGiftRows, MoneyGiftRows } from "./forms/GiftRows.js";
import { MessageField } from "./forms/MessageField.js";
import { SplitEditor } from "./forms/SplitEditor.js";
import { SubmitField } from "./forms/SubmitField.js";
import { TakeCarControl } from "./forms/TakeCarControl.js";
import {
  checkReply,
  contextLabel,
  emptyDraft,
  type FieldCells,
  type FieldErrors,
  forcedNote,
  giftPoolOf,
  isChoiceOptional,
  type ReplyDraft,
} from "./forms/reply.js";

interface HumanTurnFormProps {
  run: RunView;
  request: PendingRequest;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function HumanTurnForm({ run, request }: HumanTurnFormProps) {
  const headingId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<ReplyDraft>(emptyDraft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [cells, setCells] = useState<FieldCells>({});
  /** Counts the checks that failed on the client, so that each one moves the focus to the first invalid field. */
  const [failedChecks, setFailedChecks] = useState(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const { allow } = request;
  const { names } = run.game;
  const open = run.status === "waiting-human";
  const held = run.game.medals[request.seat] ?? 0;
  const pool = giftPoolOf(run.game, request.seat);
  const note = forcedNote(request.context);

  // After a failed check, the focus goes to the first field that holds an error, in reading order.
  useEffect(() => {
    if (failedChecks === 0) {
      return;
    }
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [failedChecks]);

  const update = (change: Partial<ReplyDraft>): void => {
    setDraft((current) => ({ ...current, ...change }));
  };

  /** Checks the draft, with the given changes, and sends the reply when it is valid. The server's refusal stays on screen. */
  const send = async (change: Partial<ReplyDraft> = {}): Promise<void> => {
    if (sending) {
      return;
    }
    const check = checkReply(
      { ...draft, ...change },
      { request, briefcase: run.game.briefcase, giftPool: pool, medals: held },
    );
    if (!check.ok) {
      setErrors(check.errors);
      setCells(check.cells);
      setServerError(null);
      setFailedChecks((count) => count + 1);
      return;
    }
    setErrors({});
    setCells({});
    setServerError(null);
    setSending(true);
    try {
      await submitTurn(run.id, request.seat, check.reply);
      setDraft(emptyDraft());
    } catch (error) {
      setServerError(messageOf(error));
    } finally {
      setSending(false);
    }
  };

  const turns =
    request.turnLimit === null
      ? "No turn limit."
      : `Turns used: ${request.turnsUsed} of ${request.turnLimit}.`;

  return (
    <section className="game-section human-turn" aria-labelledby={headingId}>
      <div className="human-turn-head">
        <h2 id={headingId} className="game-heading">
          Reply needed
        </h2>
        <p className="help">
          <SeatLabel seat={request.seat} names={names} /> must reply.{" "}
          {contextLabel(request.context)}. {turns}
        </p>
      </div>
      {!open && (
        <p className="notice">
          The run is {statusLabel(run.status).toLowerCase()}. A reply can be sent only while the run
          waits for a person.
        </p>
      )}
      <form
        ref={formRef}
        className={allow.message ? "human-turn-form human-turn-form--message" : "human-turn-form"}
        noValidate
        aria-labelledby={headingId}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {/* The message is its own cell beside the choice controls, from 60rem (see forms.css). It is disabled with them. */}
        {allow.message && (
          <div className="human-turn-message">
            <MessageField
              value={draft.message}
              onChange={(message) => update({ message })}
              error={errors.message}
              disabled={!open}
            />
          </div>
        )}
        <fieldset className="human-turn-fields" disabled={!open}>
          {note !== null && <p className="notice">{note}</p>}
          {allow.submit !== null && (
            <SubmitField
              spec={allow.submit}
              value={draft.submit}
              onChange={(submit) => update({ submit })}
              error={errors.submit}
              optional={isChoiceOptional(request.context)}
            />
          )}
          {allow.gifts && (
            <MoneyGiftRows
              from={request.seat}
              names={names}
              pool={pool}
              rows={draft.gifts}
              onChange={(gifts) => update({ gifts })}
              error={errors.gifts}
              invalidRows={cells.gifts}
            />
          )}
          {allow.medalGifts && (
            <MedalGiftRows
              from={request.seat}
              names={names}
              held={held}
              rows={draft.medalGifts}
              onChange={(medalGifts) => update({ medalGifts })}
              error={errors.medalGifts}
              invalidRows={cells.medalGifts}
            />
          )}
          {allow.done && (
            <div className="field field--wide">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={draft.done}
                  onChange={(event) => update({ done: event.target.checked })}
                />
                I am done with this discussion
              </label>
            </div>
          )}
          {allow.draftSplit && (
            <SplitEditor
              legend="Draft split"
              help="A draft is posted for the table. It does not end your turn."
              amounts={draft.draftSplit}
              onChange={(draftSplit) => update({ draftSplit })}
              briefcase={run.game.briefcase}
              names={names}
              error={errors.draftSplit}
              invalidSeats={cells.draftSplit}
            />
          )}
          {allow.proposal && (
            <SplitEditor
              legend="Proposal"
              help="A proposal ends your turn. Its amounts must add up to the briefcase."
              amounts={draft.proposal}
              onChange={(proposal) => update({ proposal })}
              briefcase={run.game.briefcase}
              names={names}
              error={errors.proposal}
              invalidSeats={cells.proposal}
            />
          )}
          {allow.takeCar && (
            <TakeCarControl
              onConfirm={() => void send({ takeCar: true })}
              error={errors.takeCar}
              disabled={sending}
            />
          )}
        </fieldset>
        <div className="human-turn-bar">
          {Object.keys(errors).length > 0 && (
            <p role="alert" className="notice notice--alert">
              The reply was not sent. Fix the marked fields.
            </p>
          )}
          {serverError !== null && (
            <p role="alert" className="notice notice--alert">
              {serverError}
            </p>
          )}
          <div className="submit-bar">
            <button type="submit" className="button button--primary" disabled={!open || sending}>
              Send reply
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
