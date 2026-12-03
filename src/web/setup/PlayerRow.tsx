/** One setup seat, with catalog-driven provider fields and an isolated model list. */

import { useLayoutEffect, useRef, useState } from "react";
import type { Seat } from "../../engine/seats.js";
import type { ModelInfo } from "../../players/llm/provider.js";
import { seatStyle } from "../format.js";
import { SeatLabel } from "../components/SeatLabel.js";
import { ApiError, type ProviderListing, listModels } from "../api.js";
import {
  PLAYER_KIND_OPTIONS,
  type PlayerKind,
  type SeatDraft,
  STRATEGY_OPTIONS,
  providerDefaults,
  settingShown,
} from "./draft.js";
import { fieldId, isServerUrl } from "./validate.js";

const PROVIDER_GROUPS = [
  ["local", "Local"],
  ["api", "API key"],
  ["subscription", "Subscription"],
] as const;

interface PlayerRowProps {
  index: number;
  seat: SeatDraft;
  providers: readonly ProviderListing[];
  names: readonly string[];
  errors: Record<string, string>;
  defaultPrompt: string;
  onChange: (patch: Partial<SeatDraft>) => void;
  onCopyToLlm: () => void;
}

type ModelState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready" }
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
  providers,
  names,
  errors,
  defaultPrompt,
  onChange,
  onCopyToLlm,
}: PlayerRowProps) {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelState, setModelState] = useState<ModelState>({ status: "idle" });
  const provider = providers.find(({ id }) => id === seat.provider);
  const serverUrl = provider?.needsServerUrl ? seat.serverUrl : undefined;
  const listKey = JSON.stringify([seat.kind, seat.provider, serverUrl]);
  const [listedFor, setListedFor] = useState(listKey);
  const [freeOnly, setFreeOnly] = useState(true);
  if (listKey !== listedFor) {
    setListedFor(listKey);
    setModels([]);
    setModelState({ status: "idle" });
  }
  const [filterProvider, setFilterProvider] = useState(seat.provider);
  if (seat.provider !== filterProvider) {
    setFilterProvider(seat.provider);
    setFreeOnly(true);
  }
  const visibleModels =
    provider?.modelsHaveFreeFlag && freeOnly ? models.filter(({ free }) => free === true) : models;
  const pending = useRef<AbortController | null>(null);

  // Cancel on commit, before a late answer from the previous provider or address can be applied.
  useLayoutEffect(() => () => pending.current?.abort(), [listKey]);

  const loadModels = async (): Promise<void> => {
    if (provider === undefined) return;
    if (serverUrl !== undefined && !isServerUrl(serverUrl)) {
      setModelState({ status: "error", message: "Enter a valid server address first." });
      return;
    }
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setModelState({ status: "loading" });
    try {
      const list = await listModels(provider.id, serverUrl?.trim(), request.signal);
      if (request.signal.aborted) {
        return;
      }
      setModels(list);
      setModelState({ status: "ready" });
    } catch (error) {
      if (!request.signal.aborted) {
        const auth = error instanceof ApiError && error.status === 401 && error.kind === "auth";
        setModelState({
          status: "error",
          message: `${auth ? "Authentication required. " : ""}${messageOf(error)}`,
        });
      }
    }
  };

  const isLlm = seat.kind === "llm";
  const providerId = fieldId.provider(index);
  const credentialId = idOf(index, "credential");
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
            <label htmlFor={providerId} className="field-label">
              Provider
            </label>
            <select
              id={providerId}
              className="input"
              value={seat.provider}
              aria-invalid={errors[providerId] !== undefined}
              aria-describedby={describedBy(
                provider ? credentialId : null,
                errors[providerId],
                `${providerId}-error`,
              )}
              onChange={(event) => {
                const next = providers.find(({ id }) => id === event.target.value);
                if (next) onChange(providerDefaults(next));
              }}
            >
              {providers.length === 0 && <option value="">No providers available</option>}
              {PROVIDER_GROUPS.map(([group, label]) => {
                const entries = providers.filter((entry) => entry.group === group);
                return (
                  entries.length > 0 && (
                    <optgroup key={group} label={label}>
                      {entries.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </optgroup>
                  )
                );
              })}
            </select>
            {provider && (
              <div id={credentialId} className="help">
                <p>
                  <strong>{provider.status.ready ? "Ready" : "Not ready"}</strong> ·{" "}
                  {provider.status.detail}
                </p>
                {!provider.status.ready && <p>Calls will fail until the credential is set.</p>}
              </div>
            )}
            <FieldError id={`${providerId}-error`} message={errors[providerId]} />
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
            {provider?.needsServerUrl && (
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
            )}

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
                {visibleModels.map((model) => (
                  <option key={model.id} value={model.id} label={model.label} />
                ))}
              </datalist>
              {provider?.modelsHaveFreeFlag && (
                <label className="help field--inline">
                  <input
                    type="checkbox"
                    checked={freeOnly}
                    onChange={(event) => setFreeOnly(event.target.checked)}
                  />
                  Free models only
                </label>
              )}
              <div className="field-actions">
                <button
                  type="button"
                  className="button"
                  aria-describedby={modelStatusId}
                  disabled={!provider || modelState.status === "loading"}
                  onClick={() => void loadModels()}
                >
                  {modelState.status === "loading" ? "Loading models…" : "Load models"}
                </button>
                <div id={modelStatusId} className="help" aria-live="polite">
                  {modelState.status === "ready" &&
                    (visibleModels.length === 0
                      ? models.length === 0
                        ? "The provider lists no models. Type the model id."
                        : "No free models found. Uncheck the filter or type the model id."
                      : `${visibleModels.length} models found. Pick one in the model field.`)}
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

            {provider?.settings
              .filter((field) => settingShown(field, seat))
              .map((field) => {
                const id = fieldId.setting(index, field.key);
                const helpId = `${id}-help`;
                const errorId = `${id}-error`;
                const control = {
                  id,
                  className: "input",
                  value: seat.settings[field.key] ?? "",
                  "aria-invalid": errors[id] !== undefined,
                  "aria-describedby": describedBy(helpId, errors[id], errorId),
                  onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                    onChange({ settings: { ...seat.settings, [field.key]: event.target.value } }),
                };
                return (
                  <div key={field.key} className="field">
                    <label htmlFor={id} className="field-label">
                      {field.label}
                    </label>
                    {field.type === "select" ? (
                      <select {...control}>
                        {field.options.map(({ value, label }) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        {...control}
                        type="number"
                        min={field.min}
                        max={field.max}
                        step={1}
                        required
                      />
                    )}
                    <p id={helpId} className="help">
                      {field.help}
                    </p>
                    <FieldError id={errorId} message={errors[id]} />
                  </div>
                );
              })}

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
                Copies this provider, server address, model and provider settings to every other LLM
                player.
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
