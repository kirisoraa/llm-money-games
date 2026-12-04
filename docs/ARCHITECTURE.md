# Architecture

This document describes how the code is split into layers and how a run is kept deterministic, saved and shown. The game rules themselves are in [RULES.md](RULES.md). Rule numbers such as 2.15 refer to that file.

## 1. Layers

The main application layers live under `src/`. Imports follow dependencies toward the engine; the server and headless CLI also compose the provider and auth services. ESLint enforces the boundaries for the engine, the players layer and the web layer (see `eslint.config.js`). The web layer may import the types of the run layer, but not its values.

1.1 `src/engine` holds the pure rules and state of the game. It has no I/O: no `node:*` built-ins, no file system, no network and no clock. It imports nothing from the other layers.

1.2 `src/players` holds the ways a seat gets its choices. It contains mock strategies, the LLM prompt protocol (which builds each player's prompt from that player's view and parses the reply), and the LLM providers. `src/players/llm/catalog.ts` describes providers, their credential requirements, model-list capabilities and settings for setup and validation. `registry.ts` maps provider IDs to implementations. The run controller and the model-list API use that registry to select a provider. It may use `src/engine` but not `src/run`, `src/server` or `src/web`.

1.3 `src/run` holds the run record, the turn controller and persistence. The run record is the saved state of one run. The turn controller drives discussions, turns, retries and pauses, and asks the players layer for replies. It uses `src/engine` and `src/players`.

1.4 `src/server` holds the HTTP API and the server-sent events stream. It exposes runs and their projected views to clients. It uses `src/run`.

1.5 `src/web` holds the React UI. It talks to `src/server` over HTTP and server-sent events and never reads run files or engine state directly. The app shows a tab per game plus a Visualizations tab, after the Game 5 tab, that charts the banked money and the medals of each player (see docs/DESIGN.md, section 9); no phase opens it, only the user's choice.

1.6 `src/auth` handles subscription OAuth sign-in flows, the loopback callback, token refresh and the local auth store. The server uses it to expose sign-in actions and status to the Setup tab; the CLI can use saved sign-ins without handling the browser flow.

1.7 Providers receive a `CredentialSource` rather than reading the environment or auth file themselves. The server and CLI load `.env` (or `ENV_FILE`) at startup without overriding existing environment variables. `createEnvCredentials` resolves API keys from the environment and uses the auth store for subscription tokens. The browser receives readiness and sign-in status, not credentials. See [Providers](PROVIDERS.md) for the provider contract.

## 2. Determinism

2.1 All randomness in the engine comes from a seeded generator. Its state is part of the game state, so the same seed produces the same random draws.

2.2 The engine never reads the clock or any other source of randomness. The only inputs to a run are the setup, the seed and the replies the game accepts.

2.3 A reply is accepted only after the whole reply passes validation (see RULES.md, section 11). Rejected replies do not change the game state.

2.4 The same seed and the same accepted replies reproduce the same run, including the same draws, medal tie-breaks and outcomes.

## 3. Persistence

3.1 The run record is saved after every step. A step is one accepted reply or one engine transition, such as the end of a discussion or the reveal of secret choices.

3.2 A stopped run can resume from its last saved record. Resuming continues from the saved state, so a run that paused for the user (see RULES.md, section 11) continues from the same point.

3.3 Because the record holds the full game state, including the seeded generator state, a resumed run follows the same path as an uninterrupted run with the same seed and replies.

3.4 API keys and subscription tokens are never stored in run records or JSON exports. They are resolved at call time. API keys remain in the environment or its settings file, and subscription credentials are stored separately in the local auth file.

## 4. Visibility

4.1 Every log entry has an audience: who may see it. The audience is either everyone, one seat, or a named group of seats.

4.2 The full state is held only inside the run layer and the engine. Views are projections of the full state, computed for one audience at a time: each player's view, the gamemaster's view and the spectator view.

4.3 A player's view shows only what that player may see under RULES.md, section 2. For example, with `balanceVisibility` set to `private`, a player's view shows only their own balance, and with `public` it shows all banked balances except the Game 3 stacks.

4.4 Secret submissions and private messages appear only in the views of their audience until the gamemaster reveals them or the run ends.

4.5 When the run ends, every view shows all information. The spectator view always shows everything.
