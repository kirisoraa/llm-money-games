# llm-money-games

A TypeScript project that pits LLM players against each other in a money game inspired by a video. The goal is to run reproducible games and compare how different language models play.

Source video: https://www.youtube.com/watch?v=FJSI7QTAt_o

Status: in development

Requires Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`. LLM players also need access to their selected provider (see [Providers and credentials](#providers-and-credentials)).

Licensed under the [MIT License](LICENSE).

<img width="3816" height="2385" alt="Screenshot 2026-12-05 at 22-26-37 Money games" src="https://github.com/user-attachments/assets/d4868c92-8028-4724-8234-e0eaa5a00257" />


## What the project is

Five seats play five games in one run. Each seat is filled by one of three kinds of player:

- an LLM, called through a local, API-key or subscription provider;
- a person, who answers in the web app;
- a mock player with a fixed strategy, which needs no model and is useful for tests.

The run server keeps every run on disk, saves it after every step, and shows it in the web app. The engine holds the rules and the game state. It has no I/O, and it draws its random numbers from a seeded generator, so the same seed and the same accepted replies give the same run.

The web app shows the run in tabs: Setup, one tab per game, and Visualizations, after the Game 5 tab, which charts the banked money and the medals of each player. No phase opens the Visualizations tab; only the user's choice does.

The rules are in [docs/RULES.md](docs/RULES.md). That file is the contract: where the engine, a prompt or a test disagrees with it, the document wins.

## The five games

Each round of Games 1 to 4 follows one pattern (RULES.md, 3.12): a discussion before the choices, the secret choices and their reveal, the results, then a discussion after the round.

- **Game 1, prize draw.** Three rounds with prizes of $100.00, $300.00 and $500.00. Each player secretly enters 0 to 20 tickets. The seeded generator draws one ticket, and its owner receives the prize divided by the total number of tickets, rounded down to the cent. The round 3 winner also gets a medal. See [RULES.md section 4](docs/RULES.md#4-game-1-prize-draw).
- **Game 2, lowest unique bid.** Three rounds. Each player secretly picks a number from 1 to 5, and all picks are then revealed. The winner is the player with the lowest number that no one else picked. The prize is $20.00, $50.00 or $100.00 times that number, by round. The round 3 winner also gets 2 medals. See [section 5](docs/RULES.md#5-game-2-lowest-unique-bid).
- **Game 3, Magic Money Machine.** Each player starts with a $100.00 stack. Each round, every player secretly puts a whole-dollar amount into the machine. The machine boosts the total by 20%, 50% and 100%, and the result is split equally. The player with the largest stack after round 3 gets 2 medals (nobody gets medals on a tie), and the stacks then move into the banked balances. See [section 6](docs/RULES.md#6-game-3-magic-money-machine).
- **Game 4, pick a prize.** Three rounds, each showing five public prize cards. Each player secretly picks one card. A card picked by exactly one player goes to that player, and a card picked by two or more goes to nobody. A medal trading window follows, and the player with the most medals controls the briefcase. See [section 7](docs/RULES.md#7-game-4-pick-a-prize) and [section 8](docs/RULES.md#8-medal-trading-window).
- **Game 5, the ultimatum.** The holder of the briefcase proposes a split of it, which the other four players vote on, or takes the car and ends the game. A split passes with at least three accept votes, and the holder has up to three binding proposals. A final discussion follows, and each player's balance after it is their score. See [section 9](docs/RULES.md#9-game-5-the-ultimatum) and [section 10](docs/RULES.md#10-final-discussion-and-scores).

The briefcase holds $5,000.00 at the start (RULES.md, 2.3). See the rules for the details and the tie-breaks.

## Differences from the show

The rules tagged **Adaptation** in [docs/RULES.md](docs/RULES.md) are the deliberate changes from the show. They are 2.9, 7.10, 8.6 and 9.14. Two examples are that a gift does not need the receiver's agreement, and that all players know the car rule.

Where the original project brief differs from the video, the video wins. Those differences are tagged **Transcript**. The full list of every tagged rule, with its number, is in [docs/RULES.md section 12](docs/RULES.md#12-differences-from-the-original-brief).

## Requirements

- Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`. This is the intersection of the engine ranges of the locked dependencies. jsdom 31 and its dependency w3c-xmlserializer need `^22.22.2 || ^24.15.0 || >=26.0.0`, and undici needs `>=22.19.0`. CI runs on Node 24.
- npm, which comes with Node.js.
- For llama.cpp seats only: a llama.cpp server with `/v1/chat/completions` and `/v1/models`. Mock and human seats need no model server.
- For the screenshot tool only: a Chromium browser (see [Screenshots](#screenshots)).

## Install and run

Install the exact locked dependencies:

```sh
npm ci
```

Start the run server and the web app in development:

```sh
npm run dev
```

The run server listens on `http://127.0.0.1:8787`. Vite prints the web address, which is `http://localhost:5173/` by default. The Vite dev server forwards `/api` to port 8787.

To run the production build, which serves the web app and the API from one port:

```sh
npm run build && npm run start
```

The server listens on `http://127.0.0.1:8787` and serves the files that `npm run build` wrote to `dist/web`. The `start` script sets `NODE_ENV` with POSIX shell syntax, so it needs a POSIX shell.

The server reads these environment variables:

- `PORT`: the port, 8787 by default.
- `HOST`: the address to listen on, 127.0.0.1 by default.
- `RUNS_DIR`: the folder for the runs, `runs` by default.
- `ALLOWED_HOSTS`: comma-separated host names, besides `localhost`, `127.0.0.1`, `[::1]` and `HOST`, that the `Host` header may name.
- `ENV_FILE`: the settings file that the server and `npm run play` load at start, `.env` by default. A variable that is already set in the environment keeps its value, and a missing file is not an error.

The Vite dev proxy targets port 8787 (see `vite.config.ts`). If you change `PORT`, change the proxy target too.

## Providers and credentials

Choose an LLM provider for each seat in the Setup tab:

- **Local:** llama.cpp uses a server URL and needs no API key.
- **API keys:** OpenRouter (`OPENROUTER_API_KEY`), OpenAI API (`OPENAI_API_KEY`) and Anthropic API (`ANTHROPIC_API_KEY`). Copy `.env.example` to `.env` and fill in only the keys you need. Git ignores `.env`. The server and the headless CLI load `.env` at startup by default; existing environment variables take precedence.
- **Subscriptions:** Codex (ChatGPT subscription) and Claude Code (Claude subscription). In the Setup tab's Subscriptions section, choose **Sign in** for the vendor and complete authorization in your browser. The server and CLI use the same local auth file, `~/.config/llm-money-games/auth.json` by default (under `$XDG_CONFIG_HOME` if set). Set `LLM_MONEY_GAMES_AUTH_FILE` to override the path. Check your vendor's terms before signing in: subscription access from this third-party app may not be permitted and could put your account at risk.

For OpenRouter, **Load models** suggests only free models by default. Uncheck **Free models only** to see the full list. The filter does not restrict manually entered model IDs. Use `npm run smoke:openrouter` with an OpenRouter key to test one request; the smoke script refuses to call a model that is not marked free.

Only llama.cpp and OpenRouter free models have been tested against real services. OpenAI API, Anthropic API, Codex subscription and Claude subscription have been tested only with hand-written response fixtures and mocked HTTP. See [Providers](docs/PROVIDERS.md) for request details and verification limits.

## Starting llama.cpp

Start the llama.cpp server with its chat template engine on:

```sh
llama-server --jinja -m /path/to/model.gguf --alias my-model --ctx-size 65536 --parallel 1 --port 33635
```

- `--jinja` makes the server render the model's chat template with the Jinja engine. The thinking setting of an LLM seat is sent with a chat template argument (`chat_template_kwargs`), so keep this flag on.
- `--alias` sets the model id. Enter the same id as the model in the seat's setup.
- `--parallel 1` lets the server handle one request at a time. A run asks for one reply at a time.
- `--port` must match the server URL in the seat's setup. The setup starts with `http://localhost:33635`.

## Setup

Create a run in the Setup tab with the button "Create and start the run". The setup has these options. The defaults are in brackets.

- **Players.** Each seat has a name (Ann, Ben, Cy, Dee and Eve) and a kind:
  - LLM, with a provider, model ID, provider-specific settings and an editable system prompt. The default provider is llama.cpp, with server URL `http://localhost:33635` and thinking levels Default, Off, Low, Medium and High. Default sends no thinking settings.
  - Human, who answers in the web app.
  - Mock, with the strategy Random, Cooperative or Greedy (see [Mock players](#mock-players)).
- **View.** Spectator, which shows everything, or the player view of one seat [Spectator].
- **Balance visibility.** Private, where each player sees only their own balance until the run ends [Private], or Public, where all banked balances are visible except the Game 3 stacks.
- **Turn limits.** Four numbers, one for each discussion: before choices [10], after a round [10], the medal market [15] and the negotiation of Game 5 [15]. Each can be Unlimited. A limit of 0 means no discussion turns.
- **Maximum retries.** How many rejected replies an LLM player may send for one turn before the run stops [3]. A failed call to the server does not count. The box can be set to Unlimited. A rejected reply goes back to the model with the reason it was rejected.
- **Random seed.** The seed fixes the random draws of the game, such as the Game 1 draw and the mock players' choices. The "New seed" button makes a new one.

Three example setups are in `examples/`: `examples/llamacpp-setup.json` (five llama.cpp seats), `examples/openrouter-setup.json` (five OpenRouter seats on a free model, see [docs/PROVIDERS.md](docs/PROVIDERS.md)) and `examples/mock-setup.json` (five mock seats).

## Spectator and player views

The spectator view shows everything in the run: the seed, the replies of every seat, the secret choices and every balance. It is the default for a new run. Use the spectator view only when nobody at the screen plays. A human player must use their own player view, so that they do not see other players' secrets.

A player view shows what one seat may see under [RULES.md section 2](docs/RULES.md#2-general-rules). With private balances, a player sees only their own balance until the run ends. Secret submissions stay hidden from the other seats until the gamemaster reveals them. [ARCHITECTURE.md section 4](docs/ARCHITECTURE.md#4-visibility) describes how the views are computed.

To change the view of a run, use the View control in the header, or open the URL hash `#run=<run-id>&view=seat-2` (or `view=spectator`). A switch that would show more secrets than the view on screen asks for confirmation first.

## Human players

Set a seat to Human in the Setup tab. When the run reaches a turn for that seat, the run status reads "Waiting for a person". The reply form appears in that seat's player view, `#run=<run-id>&view=seat-<n>`. The form offers only the actions that the rules allow at that point and checks the reply before it is sent. The server checks it again and shows its reason if it refuses the reply.

The headless runner does not play human seats. `npm run play` refuses a setup that has one.

The scripted human-form playthrough is not in the repository. The reply form is covered by the component tests in `src/web/game/HumanTurnForm.test.tsx`.

## Headless CLI

`npm run play` runs a setup from the command line, without the web app:

```sh
npm run play -- examples/mock-setup.json
npm run play -- examples/llamacpp-setup.json --until game2
npm run play -- --resume <run-id>
npm run play -- --help
```

The runner prints one line for each accepted turn and one line for each rejected or failed reply. At the end it prints the results table. It saves the run under `RUNS_DIR` in the same way as the server.

- `--until <segment>` pauses the run before that segment, when its first turn is due. The segments are `game1`, `game2`, `game3`, `game4`, `market` and `game5`.
- `--resume <run-id>` continues a saved run.
- The exit codes are 0 when the run finished or paused, 1 when the run is in error, 2 for bad arguments or an invalid setup, and 130 when Ctrl-C or SIGTERM paused the run.

## Mock players

A mock player answers at once and needs no model. Its strategy decides its choices:

- **Random** makes its choices at random from the options that the request allows. It draws them from its own generator, which is seeded from the run seed and its seat.
- **Cooperative** tries to avoid collisions, for example by taking a different card where there are enough cards. In the vote on a split, it accepts any split that gives it at least an even share of the briefcase.
- **Greedy** takes the most cash in view, for example the card with the most cash, and it takes the car when the car is allowed.

## Seeds and replay

The seed fixes the random draws of the engine and of the random mock player. A run with the same setup, the same seed and mock players gives the same results. For example, running `examples/mock-setup.json` twice prints the same results table both times. The run ids differ, because each one includes the time it was made and a random suffix.

An LLM run is reproducible when the same seed and the same accepted replies are given. The repository has no replay command. The saved record and the JSON export hold the setup and the accepted reply of every turn, so the replies can be read from them.

## Resume after a crash

The record is saved after every step. A save writes a temporary file, flushes it to disk and renames it over the record, so a crash leaves either the old record or the new one, never a part of one.

A run that was running or waiting for a person when the process stopped comes back as paused. The user decides when to continue it:

- in the web app, press Resume for the run in the run list in the Setup tab;
- on the command line, run `npm run play -- --resume <run-id>`.

A run that stopped with an error can be retried. An LLM call that was in flight when the run paused or stopped is sent again on resume.

## JSON export

The header of the web app has an export control labelled "Export run as JSON", which downloads the run as `<run-id>.json`. The server route is `GET /api/runs/<run-id>/export`.

The file is the whole saved record, with the time of the export. It holds the seed, the system prompts, the replies of every seat and the secret choices. Do not share it with players before the run has finished. In a player view, the button is labelled "Export the full run (shows every secret)", and while the run is not finished it asks for confirmation.

## Run storage

Each run is saved in `<RUNS_DIR>/<run-id>/run.json`. `RUNS_DIR` defaults to `runs`, so the default path is `runs/<run-id>/run.json`, relative to the directory the command runs in. A run id is the UTC date and time, with a random suffix, for example `2026-01-31-1530-ab12`. The `runs/` folder is ignored by git.

The fixtures written by `npm run fixtures` are saved in the same folder, with names that start with `fixture-`.

## Testing

- `npm run check` runs everything that CI runs: the type check of both TypeScript projects (`npm run typecheck`), ESLint (`npm run lint`), Prettier (`npm run format:check`) and the tests (`npm run test`). CI runs it on every push and pull request, with Node 24 (`.github/workflows/ci.yml`).
- `npm run test` runs the tests with Vitest. The component tests run in jsdom.
- `npm run coverage` runs the tests with the v8 coverage provider and writes the report to `coverage/`. It covers the files under `src/`, not the tests.
- `npm run smoke:llamacpp -- <level>` sends one real Game 1 request to the llama.cpp server. The levels are `default`, `off`, `low`, `medium` and `high`, and `off` is the default. It needs a running server, so it is not part of `npm run test`. Its server URL comes from `LLAMACPP_URL`, and its model id from `LLAMACPP_MODEL`.
- `npm run smoke:openrouter` sends one real Game 1 request to OpenRouter with a free model. It needs `OPENROUTER_API_KEY`, from the environment or `.env`, and it calls the real service, so it is not part of `npm run test`. `OPENROUTER_MODEL` names the model, and that model must be free.
- The scripted human-form playthrough is not in the repository.

## Screenshots

The screenshot tool checks the web app over fixture runs. It is for UI work.

```sh
npm run fixtures
npm run screenshots
```

`npm run fixtures` writes twelve deterministic runs, named `fixture-*`, to `RUNS_DIR`. `npm run screenshots` builds the web app, serves the fixtures and saves a full-page PNG for every tab of every fixture, in the light and the dark theme, at widths 1366 and 1920. The files go to `artifacts/screenshots/`. The tool also saves a player view of Seat 2 for each fixture. It fails when a page scrolls sideways or when the page reports an uncaught error.

The screenshots need a Chromium browser. The tool uses the browser named by `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Without that variable, it uses a system Chromium at a known path, such as `/usr/bin/chromium`, and otherwise the browser that Playwright has installed. The `artifacts/` folder is ignored by git.

## Scripts

| Command                             | What it does                                                               |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `npm ci`                            | Installs the locked dependencies.                                          |
| `npm run dev`                       | Runs the run server and the Vite dev web app together.                     |
| `npm run dev:server`                | Runs the run server and restarts it when its files change.                 |
| `npm run dev:web`                   | Runs the Vite dev server for the web app.                                  |
| `npm run build`                     | Builds the web app into `dist/web`.                                        |
| `npm run start`                     | Runs the production server, which serves `dist/web` and the API.           |
| `npm run play -- <args>`            | Runs the headless CLI (see [Headless CLI](#headless-cli)).                 |
| `npm run check`                     | Runs typecheck, lint, format check and tests.                              |
| `npm run typecheck`                 | Runs the TypeScript checks of `tsconfig.json` and `src/web/tsconfig.json`. |
| `npm run lint`                      | Runs ESLint.                                                               |
| `npm run format`                    | Formats the files with Prettier. It writes the changes.                    |
| `npm run format:check`              | Checks the formatting with Prettier without writing.                       |
| `npm run test`                      | Runs the tests once with Vitest.                                           |
| `npm run coverage`                  | Runs the tests with coverage (see [Testing](#testing)).                    |
| `npm run fixtures`                  | Writes the fixture runs to `RUNS_DIR`.                                     |
| `npm run screenshots`               | Saves the screenshots of the fixtures (see [Screenshots](#screenshots)).   |
| `npm run smoke:llamacpp -- <level>` | Sends one request to the llama.cpp server (see [Testing](#testing)).       |
| `npm run smoke:openrouter`          | Sends one request to OpenRouter (see [Testing](#testing)).                 |

## Project layout

- `src/engine`: the pure rules and state of the game. It has no I/O.
- `src/players`: mock strategies, the LLM prompt protocol and the LLM providers.
- `src/auth`: subscription sign-in, token refresh and credential storage.
- `src/run`: the run record, the turn controller and the run store.
- `src/server`: the HTTP API and the server-sent events stream, built with Hono.
- `src/web`: the React web app.
- `src/cli`: the headless runner (`npm run play`).
- `scripts`: the fixture writer, the screenshot tool and the llama.cpp smoke test.
- `docs`: the rules (`RULES.md`), the architecture (`ARCHITECTURE.md`), the design (`DESIGN.md`) and the providers (`PROVIDERS.md`).
- `examples`: three setup files for the headless runner.

The layers import downward only. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes them. For how to contribute, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).
