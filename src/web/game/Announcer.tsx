/**
 * The announcer: a polite live region, out of sight, that reads each new submission, reveal, result and transfer once.
 * The first projection that loads is the baseline, so the entries already in the log are not read out. The baseline
 * starts again whenever the view changes, so a switch of view that reveals older entries reads none of them. The app
 * renders one announcer for the open run, keyed by the run id, so a new run starts a new baseline.
 *
 * Each batch of text is a new node in the region, so a text that repeats an earlier one is still read out.
 */

import { useEffect, useRef, useState } from "react";
import type { RunView } from "../../run/projection.js";
import { announcementsAfter } from "./model.js";

interface AnnouncerProps {
  run: RunView | null;
}

/** The message on screen: its id, which makes each one a new node, and its text. */
interface Message {
  id: number;
  text: string;
}

/** The run and the view that a projection shows. A change of either starts a new baseline. */
function viewKeyOf(run: RunView): string {
  const { view } = run;
  return `${run.id}|${view.kind === "spectator" ? "spectator" : `seat-${view.seat}`}`;
}

export function Announcer({ run }: AnnouncerProps) {
  const [message, setMessage] = useState<Message>({ id: 0, text: "" });
  // The id of the last entry that was read out, or null before the baseline is set.
  const watermark = useRef<number | null>(null);
  // The run and view of the baseline that the watermark belongs to.
  const baselineKey = useRef<string | null>(null);
  const log = run?.game.log ?? null;
  const names = run?.game.names ?? [];
  const viewKey = run === null ? null : viewKeyOf(run);

  useEffect(() => {
    if (log === null || viewKey === null) {
      return;
    }
    if (baselineKey.current !== viewKey) {
      baselineKey.current = viewKey;
      watermark.current = null;
    }
    const next = announcementsAfter(log, names, watermark.current);
    watermark.current = next.watermark;
    if (next.messages.length > 0) {
      const text = next.messages.join(" ");
      setMessage((previous) => ({ id: previous.id + 1, text }));
    }
  }, [log, names, viewKey]);

  return (
    <div className="visually-hidden" aria-live="polite" aria-atomic="true">
      {message.text === "" ? null : <span key={message.id}>{message.text}</span>}
    </div>
  );
}
