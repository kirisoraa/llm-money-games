/**
 * The options of a run that are not about a seat: the view mode, the balance visibility, the four turn limits, the
 * maximum retries and the random seed. A count field has an Unlimited box. While the box is ticked, the number is
 * not sent, and the server takes it as no limit.
 */

import { SEATS, seatNumber } from "../../engine/seats.js";
import { seatName } from "../format.js";
import {
  type CountDraft,
  LIMIT_KEYS,
  LIMIT_TEXT,
  type SetupDraft,
  newSeed,
  seatOfNumberText,
} from "./draft.js";

interface RunOptionsProps {
  draft: SetupDraft;
  names: readonly string[];
  errors: Record<string, string>;
  onChange: (patch: Partial<SetupDraft>) => void;
}

/** A number field with an Unlimited box, its help text and its error. The ids are derived from `id`. */
interface CountFieldProps {
  id: string;
  label: string;
  help: string;
  count: CountDraft;
  error: string | undefined;
  onChange: (count: CountDraft) => void;
}

function CountField({ id, label, help, count, error, onChange }: CountFieldProps) {
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  return (
    <div className="count-field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="count-controls">
        <input
          id={id}
          className="input input--count num"
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          value={count.text}
          disabled={count.unlimited}
          aria-invalid={error !== undefined}
          aria-describedby={error === undefined ? helpId : `${helpId} ${errorId}`}
          onChange={(event) => onChange({ text: event.target.value, unlimited: false })}
        />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={count.unlimited}
            aria-label={`Unlimited for ${label.toLowerCase()}`}
            onChange={(event) => onChange({ ...count, unlimited: event.target.checked })}
          />
          Unlimited
        </label>
      </div>
      <p id={helpId} className="help">
        {help}
      </p>
      {error !== undefined && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** One radio choice: the input, its title as the label, and its help text, linked by aria-describedby. */
function RadioChoice({
  id,
  name,
  checked,
  title,
  help,
  onSelect,
}: {
  id: string;
  name: string;
  checked: boolean;
  title: string;
  help: string;
  onSelect: () => void;
}) {
  return (
    <div className="choice">
      <input
        id={id}
        type="radio"
        name={name}
        checked={checked}
        aria-describedby={`${id}-help`}
        onChange={onSelect}
      />
      <div>
        <label htmlFor={id} className="choice-title">
          {title}
        </label>
        <p id={`${id}-help`} className="help">
          {help}
        </p>
      </div>
    </div>
  );
}

export function RunOptions({ draft, names, errors, onChange }: RunOptionsProps) {
  return (
    <>
      <fieldset className="setup-section">
        <legend className="section-title">View</legend>
        <div className="choice-group">
          <RadioChoice
            id="view-spectator"
            name="view-mode"
            checked={draft.viewKind === "spectator"}
            title="Spectator"
            help="Shows every secret of the run. Use it for the people who watch."
            onSelect={() => onChange({ viewKind: "spectator" })}
          />
          <RadioChoice
            id="view-player"
            name="view-mode"
            checked={draft.viewKind === "player"}
            title="Player view"
            help="Shows what one seat may see. Human players should use their own player view, not the spectator view. The View control in the header switches the view of a run."
            onSelect={() => onChange({ viewKind: "player" })}
          />
        </div>
        {draft.viewKind === "player" && (
          <div className="field field--inline">
            <label htmlFor="view-seat" className="field-label">
              Seat for the player view
            </label>
            <select
              id="view-seat"
              className="input"
              value={String(seatNumber(draft.viewSeat))}
              onChange={(event) => {
                const seat = seatOfNumberText(event.target.value);
                if (seat !== null) {
                  onChange({ viewSeat: seat });
                }
              }}
            >
              {SEATS.map((seat) => (
                <option key={seat} value={String(seatNumber(seat))}>
                  {seatName(seat, names)}
                </option>
              ))}
            </select>
          </div>
        )}
      </fieldset>

      <fieldset className="setup-section">
        <legend className="section-title">Balance visibility</legend>
        <div className="choice-group">
          <RadioChoice
            id="balance-private"
            name="balance"
            checked={draft.balanceVisibility === "private"}
            title="Private, as in the show"
            help="Each player sees only their own balance until the run ends."
            onSelect={() => onChange({ balanceVisibility: "private" })}
          />
          <RadioChoice
            id="balance-public"
            name="balance"
            checked={draft.balanceVisibility === "public"}
            title="Public, as in the brief"
            help="All banked balances are public, except the Game 3 stacks."
            onSelect={() => onChange({ balanceVisibility: "public" })}
          />
        </div>
      </fieldset>

      <fieldset className="setup-section">
        <legend className="section-title">Turn limits</legend>
        <p className="help">
          The number of turns that each discussion may use. Unlimited lets it run until its own end.
        </p>
        <div className="count-grid">
          {LIMIT_KEYS.map((key) => (
            <CountField
              key={key}
              id={`limit-${key}`}
              label={LIMIT_TEXT[key].label}
              help={LIMIT_TEXT[key].help}
              count={draft.limits[key]}
              error={errors[`limit-${key}`]}
              onChange={(count) => onChange({ limits: { ...draft.limits, [key]: count } })}
            />
          ))}
        </div>
      </fieldset>

      <fieldset className="setup-section">
        <legend className="section-title">Retries and seed</legend>
        <div className="count-grid">
          <CountField
            id="max-retries"
            label="Maximum retries"
            help="How many rejected replies an LLM player may send for one turn before the run stops. A failed call to the server does not count."
            count={draft.maxRetries}
            error={errors["max-retries"]}
            onChange={(count) => onChange({ maxRetries: count })}
          />
          <div className="count-field">
            <label htmlFor="seed" className="field-label">
              Random seed
            </label>
            <div className="count-controls">
              <input
                id="seed"
                className="input input--seed num"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={draft.seed}
                aria-invalid={errors.seed !== undefined}
                aria-describedby={errors.seed === undefined ? "seed-help" : "seed-help seed-error"}
                onChange={(event) => onChange({ seed: event.target.value })}
              />
              <button
                type="button"
                className="button"
                onClick={() => onChange({ seed: newSeed() })}
              >
                New seed
              </button>
            </div>
            <p id="seed-help" className="help">
              The seed fixes the random draws of the game, such as the Game 1 draw and the mock
              players' choices.
            </p>
            {errors.seed !== undefined && (
              <p id="seed-error" className="field-error">
                {errors.seed}
              </p>
            )}
          </div>
        </div>
      </fieldset>
    </>
  );
}
