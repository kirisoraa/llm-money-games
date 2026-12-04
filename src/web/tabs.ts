/**
 * The tabs of the web app and the tab that shows each phase of the game. Pure data, so it can be tested
 * without the browser.
 */

import type { GameId } from "../engine/types.js";

export type TabId = "setup" | "game1" | "game2" | "game3" | "game4" | "game5" | "visualizations";

export interface TabDef {
  id: TabId;
  label: string;
}

export const TABS: readonly TabDef[] = [
  { id: "setup", label: "Setup" },
  { id: "game1", label: "Game 1 Prize draw" },
  { id: "game2", label: "Game 2 Lowest unique bid" },
  { id: "game3", label: "Game 3 Magic Money Machine" },
  { id: "game4", label: "Game 4 Pick a prize" },
  { id: "game5", label: "Game 5 The ultimatum" },
  { id: "visualizations", label: "Visualizations" },
];

/** The tab of a game phase. The medal market belongs to Game 4, and the final results show Game 5. */
const TAB_OF_PHASE: Record<GameId, TabId> = {
  game1: "game1",
  game2: "game2",
  game3: "game3",
  game4: "game4",
  market: "game4",
  game5: "game5",
  final: "game5",
};

/**
 * The tab that shows the current phase. With no run, the setup tab is shown. It never returns the
 * visualizations tab: that tab shows the whole run and is openable only by the user's choice.
 */
export function tabForPhase(game: GameId | null): TabId {
  return game === null ? "setup" : TAB_OF_PHASE[game];
}
