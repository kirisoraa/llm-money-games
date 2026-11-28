/**
 * The phase banner: the game and round, the discussion kind with its turns used out of the limit, and whose turn it
 * is. The turn is in large type, so it can be read from across a room. While a model thinks, the banner shows the
 * elapsed time since the run was last updated (the projection has no start time of the request).
 *
 * A viewer outside the open discussion (the holder during a Game 5 vote) sees neither the turns used nor the speaker:
 * the banner says that the other players are voting, or talking, instead.
 */

import { type ReactNode, useEffect, useId, useState } from "react";
import type { RunView } from "../../run/projection.js";
import { SeatText } from "../components/SeatLabel.js";
import {
  discussionLabel,
  formatElapsed,
  isWaitingForPerson,
  outsideDiscussionOf,
  phaseTitle,
} from "./model.js";

interface PhaseBannerProps {
  run: RunView;
}

/** The elapsed time since a moment, counted up once a second. Nothing is shown for a time that cannot be read. */
export function Elapsed({ since }: { since: string }) {
  const start = Date.parse(since);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (Number.isNaN(start)) {
    return null;
  }
  return <span className="num elapsed">{formatElapsed(now - start)}</span>;
}

export function PhaseBanner({ run }: PhaseBannerProps) {
  const titleId = useId();
  const { game, activeSeat } = run;
  const { phase } = game;
  const discussion = phase.discussion;
  const outside = outsideDiscussionOf(run);

  let turn: ReactNode;
  if (run.game.finished) {
    turn = "The run has finished.";
  } else if (run.status === "idle") {
    turn = "The run has not started.";
  } else if (outside !== null) {
    turn = outside.kind === "vote" ? "The other players are voting." : "Other players are talking.";
  } else if (activeSeat === null) {
    turn = "Nobody is asked to speak.";
  } else if (isWaitingForPerson(run, activeSeat)) {
    turn = (
      <>
        <SeatText seat={activeSeat} names={game.names} /> is waiting for a person.
      </>
    );
  } else {
    turn = (
      <>
        <SeatText seat={activeSeat} names={game.names} />{" "}
        {run.status === "running" ? (
          <>
            is thinking · <Elapsed since={run.updatedAt} />
          </>
        ) : (
          "is up"
        )}
      </>
    );
  }

  return (
    <section className="phase-banner" aria-labelledby={titleId}>
      {/* A phase with no round (the final results, for one) has no round label, so no label is shown for it. */}
      {phase.round !== null && <p className="eyebrow">Round {phase.round}</p>}
      <h2 id={titleId} className="phase-title">
        {phaseTitle(phase)}
      </h2>
      <dl className="phase-facts">
        <div>
          <dt>Discussion</dt>
          <dd>
            {discussion === null ? "No discussion is open" : discussionLabel(discussion.kind)}
          </dd>
        </div>
        {discussion !== null && outside === null && (
          <div>
            <dt>Turns used</dt>
            <dd className="num">
              {discussion.turnsUsed}
              {" of "}
              {discussion.turnLimit === null ? "no limit" : discussion.turnLimit}
            </dd>
          </div>
        )}
        <div className="phase-turn">
          <dt>Whose turn</dt>
          <dd className="phase-speaker">{turn}</dd>
        </div>
      </dl>
    </section>
  );
}
