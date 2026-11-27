/**
 * Engine module: pure game rules for llm-money-games.
 *
 * Code in this directory must stay free of I/O: no `node:*` built-ins and no
 * imports from players, run, server or web modules. It re-exports the money,
 * seat and random number primitives, the state types, the default setup, the
 * log, the ledger, the discussion state machine, the Game 1 to Game 5 rules, the game
 * loop API (createGame, getPendingRequest, applyTurn), the final results (getFinalResults)
 * and the per-viewer projection of the state (getPlayerView).
 */

export * from "./money.js";
export * from "./seats.js";
export * from "./rng.js";
export * from "./types.js";
export * from "./config.js";
export * from "./log.js";
export * from "./ledger.js";
export * from "./discussion.js";
export * from "./rules/game1.js";
export * from "./rules/game2.js";
export * from "./rules/game3.js";
export * from "./rules/game4.js";
export * from "./rules/game5.js";
export * from "./game.js";
export * from "./view.js";
export { getFinalResults, type FinalResult, type SegmentId } from "./results.js";
