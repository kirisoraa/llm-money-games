/**
 * One seat of the setup: its player type, name and, for an LLM player, the llama.cpp server, the model (with the
 * model list of the server), the thinking level and the system prompt. The fields that do not apply to the type
 * are not shown. Each row keeps its own model list, so one row's request never changes another row. A new server
 * address clears the list, whether the user typed it or the copy action set it, and drops a request still running.
 */

import { useLayoutEffect, useRef, useState } from "react";
import type { Seat } from "../../engine/seats.js";
import type { ModelInfo } from "../../players/llm/provider.js";
import { seatStyle } from "../format.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { listModels } from "../api.js";
import {
  PLAYER_KIND_OPTIONS,
  type PlayerKind,
  type SeatDraft,
  STRATEGY_OPTIONS,
  THINKING_OPTIONS,
} from "./draft.js";
import { fieldId, isServerUrl } from "./validate.js";

interface PlayerRowProps {
  index: number;
  seat: SeatDraft;
  names: readonly string[];
  errors: Record<string, string>;
  defaultPrompt: string;
  onChange: (patch: Partial<SeatDraft>) => void;
  onCopyToLlm: () => void;
}

type ModelState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; count: number }
  | { status: "error"; message: string };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The id of a control of a seat, for example `seat-2-model`. The number is the player-facing 1-based one. */
function idOf(index: number, part: string): string {
  return `seat-${index + 1}-${part}`;
}

/** The ids that a control points to for its help and its error, in the order that screen readers read them. */
function describedBy(
  help: string | null,
  error: string | undefined,
  errorId: string,
): string | undefined {
  const ids = [help, error === undefined ? null : errorId].filter(
    (id): id is string => id !== null,
  );
  return ids.length === 0 ? undefined : ids.join(" ");
}

export function PlayerRow({
  index,
  seat,
  names,
  errors,
  defaultPrompt,
  onChange,
  onCopyToLlm,
}: PlayerRowProps) {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelState, setModelState] = useState<ModelState>({ status: "idle" });
  // The server address that the model list belongs to. A different address clears the list and its status.
  const [listedFor, setListedFor] = useState(seat.serverUrl);
  if (seat.serverUrl !== listedFor) {
    setListedFor(seat.serverUrl);
    setModels([]);
    setModelState({ status: "idle" });
  }
  const pending = useRef<AbortController | null>(null);

  // A model request that is still running is cancelled when the address changes and when the row leaves the
  // screen. The layout effect runs in the same commit as the change, before a late answer can be applied.
  useLayoutEffect(() => () => pending.current?.abort(), [seat.serverUrl]);

  const loadModels = async (): Promise<void> => {
    if (!isServerUrl(seat.serverUrl)) {
      setModelState({ status: "error", message: "Enter a valid server address first." });
      return;
    }
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setModelState({ status: "loading" });
    try {
      const list = await listModels("llamacpp", seat.serverUrl.trim(), request.signal);
      if (request.signal.aborted) {
        return;
      }
      setModels(list);
      setModelState({ status: "ready", count: list.length });
    } catch (error) {
      if (!request.signal.aborted) {
        setModelState({ status: "error", message: messageOf(error) });
      }
    }
  };

  const isLlm = seat.kind === "llm";
  const nameId = fieldId.name(index);
  const serverId = fieldId.serverUrl(index);
  const modelId = fieldId.model(index);
  const modelStatusId = idOf(index, "model-status");

  return (
    <fieldset className="seat-row" style={seatStyle(index as Seat)}>
      <legend className="seat-legend">
        <SeatLabel seat={index as Seat} names={names} />
      </legend>

      <div className="field-grid">
        <div className="field">
          <label htmlFor={idOf(index, "kind")} className="field-label">
            Player type
          </label>
          <select
            id={idOf(index, "kind")}
            className="input"
            value={seat.kind}
            onChange={(event) => onChange({ kind: event.target.value as PlayerKind })}
          >
            {PLAYER_KIND_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor={nameId} className="field-label">
            Player name
          </label>
          <input
            id={nameId}
            className="input"
            type="text"
            autoComplete="off"
            maxLength={40}
            value={seat.name}
            aria-invalid={errors[nameId] !== undefined}
            aria-describedby={describedBy(null, errors[nameId], `${nameId}-error`)}
            onChange={(event) => onChange({ name: event.target.value })}
          />
          <FieldError id={`${nameId}-error`} message={errors[nameId]} />
        </div>

        {isLlm && (
          <div className="field">
            <span className="field-label">Provider</span>
            <p className="fixed-value">llama.cpp (the only provider)</p>
          </div>
        )}

        {seat.kind === "mock" && (
          <div className="field">
            <label htmlFor={idOf(index, "strategy")} className="field-label">
              Strategy
            </label>
            <select
              id={idOf(index, "strategy")}
              className="input"
              value={seat.strategy}
              aria-describedby={idOf(index, "strategy-help")}
              onChange={(event) =>
                onChange({ strategy: event.target.value as SeatDraft["strategy"] })
              }
            >
              {STRATEGY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p id={idOf(index, "strategy-help")} className="help">
              A mock player answers by a fixed rule. Use it to test the setup.
            </p>
          </div>
        )}

        {seat.kind === "human" && (
          <p className="help field--wide">
            A person plays this seat. They should open the app with their own player view, not the
            spectator view.
          </p>
        )}

        {isLlm && (
          <>
            <div className="field">
              <label htmlFor={serverId} className="field-label">
                Server address
              </label>
              <input
                id={serverId}
                className="input"
                type="text"
                inputMode="url"
                autoComplete="off"
                value={seat.serverUrl}
                aria-invalid={errors[serverId] !== undefined}
                aria-describedby={describedBy(
                  idOf(index, "server-help"),
                  errors[serverId],
                  `${serverId}-error`,
                )}
                onChange={(event) => onChange({ serverUrl: event.target.value })}
              />
              <p id={idOf(index, "server-help")} className="help">
                The llama.cpp server, for example http://localhost:33635.
              </p>
              <FieldError id={`${serverId}-error`} message={errors[serverId]} />
            </div>

            <div className="field">
              <label htmlFor={modelId} className="field-label">
                Model name
              </label>
              <input
                id={modelId}
                className="input"
                type="text"
                list={idOf(index, "models")}
                autoComplete="off"
                value={seat.model}
                aria-invalid={errors[modelId] !== undefined}
                aria-describedby={describedBy(
                  idOf(index, "model-help"),
                  errors[modelId],
                  `${modelId}-error`,
                )}
                onChange={(event) => onChange({ model: event.target.value })}
              />
              <datalist id={idOf(index, "models")}>
                {models.map((model) => (
                  <option key={model.id} value={model.id} />
                ))}
              </datalist>
              <div className="field-actions">
                <button
                  type="button"
                  className="button"
                  aria-describedby={modelStatusId}
                  disabled={modelState.status === "loading"}
                  onClick={() => void loadModels()}
                >
                  {modelState.status === "loading" ? "Loading models…" : "Load models"}
                </button>
                <div id={modelStatusId} className="help" aria-live="polite">
                  {modelState.status === "ready" &&
                    (modelState.count === 0
                      ? "The server lists no models. Type the model id."
                      : `${modelState.count} models found. Pick one in the model field.`)}
                  {modelState.status === "error" && (
                    <p role="alert" className="field-error">
                      The models could not be loaded. {modelState.message}
                    </p>
                  )}
                </div>
              </div>
              <p id={idOf(index, "model-help")} className="help">
                Pick a model from the list, or type the model id.
              </p>
              <FieldError id={`${modelId}-error`} message={errors[modelId]} />
            </div>

            <div className="field">
              <label htmlFor={idOf(index, "thinking")} className="field-label">
                Thinking level
              </label>
              <select
                id={idOf(index, "thinking")}
                className="input"
                value={seat.thinking}
                onChange={(event) =>
                  onChange({ thinking: event.target.value as SeatDraft["thinking"] })
                }
              >
                {THINKING_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field field--wide">
              <label htmlFor={idOf(index, "prompt")} className="field-label">
                System prompt
              </label>
              <textarea
                id={idOf(index, "prompt")}
                className="input input--area"
                rows={4}
                spellCheck={false}
                value={seat.systemPrompt}
                aria-describedby={idOf(index, "prompt-help")}
                onChange={(event) => onChange({ systemPrompt: event.target.value })}
              />
              <div className="field-actions">
                <p id={idOf(index, "prompt-help")} className="help">
                  Sent to the model before each of its turns. It starts with the default prompt.
                </p>
                <button
                  type="button"
                  className="button"
                  disabled={seat.systemPrompt === defaultPrompt}
                  onClick={() => onChange({ systemPrompt: defaultPrompt })}
                >
                  Restore the default prompt
                </button>
              </div>
            </div>

            <div className="field field--wide field-actions">
              <p id={idOf(index, "copy-help")} className="help">
                Copies this server address, model and thinking level to every other LLM player.
              </p>
              <button
                type="button"
                className="button"
                aria-describedby={idOf(index, "copy-help")}
                onClick={onCopyToLlm}
              >
                Copy to all LLM players
              </button>
            </div>
          </>
        )}
      </div>
    </fieldset>
  );
}

/** A field error. It has the same text as the check, and no colour of its own. */
function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message === undefined ? null : (
    <p id={id} className="field-error">
      {message}
    </p>
  );
}
