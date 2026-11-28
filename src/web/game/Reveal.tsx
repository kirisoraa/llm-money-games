/**
 * The reveal: a short sequence that shows an ordered list of items (the pick of each seat, one at a time), then the
 * result line. The whole sequence takes at most 2.5 seconds. Its pace comes from the motion token of tokens.css, so
 * the reduced-motion setting, which sets the token to zero, also turns the sequence off.
 *
 * A reveal plays once per id in the browser session, and the played ids are kept in sessionStorage. A reveal that is
 * skipped, shown without motion, or opened again later shows its final state at once.
 *
 * The reveal does not announce its result itself. The shared announcer (Announcer.tsx) reads the gamemaster entry with
 * tag 'reveal' once. Skip moves focus to the result, and so does Escape when focus is in the reveal or on the document
 * body. The result then reads its text once, and the sequence never moves focus after that.
 */

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Seat } from "../../engine/seats.js";
import { SeatText } from "../components/SeatLabel.js";

/** One item of the reveal: the seat that made it and the value to show, already rendered. */
export interface RevealItem {
  seat: Seat;
  value: ReactNode;
}

export interface RevealProps {
  /**
   * Identifies the reveal. It plays once per id in the browser session, so callers pass `<runId>:<logEntryId>`. A log
   * entry id alone is not unique: two runs in one session can both use the same log entry id, and each must play.
   */
  id: string;
  /** The items in the order they are shown, one after another. */
  items: readonly RevealItem[];
  /** The result line, shown last. A node, so that a caller can put a mark in front of the text. */
  result: ReactNode;
  /** The names of the players, for the seat labels. */
  names: readonly string[];
}

/** The longest that a whole reveal may take, in milliseconds. */
const MAX_TOTAL_MS = 2500;

const STORAGE_PREFIX = "reveal:";
/** The stored value of a reveal that has played. It is written when the reveal starts. */
const PLAYED = "played";

function hasPlayed(id: string): boolean {
  try {
    return sessionStorage.getItem(`${STORAGE_PREFIX}${id}`) === PLAYED;
  } catch {
    // Storage can be unavailable (for example in some private modes). Then a reveal plays once per mount.
    return false;
  }
}

function markPlayed(id: string): void {
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${id}`, PLAYED);
  } catch {
    // Without storage the play-once rule holds only for the life of this mount (see hasPlayed).
  }
}

/** A time from a CSS custom property, in milliseconds, or null when the property has no readable time. */
function motionMs(name: string): number | null {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const match = /^(\d*\.?\d+)(ms|s)$/.exec(raw);
  if (match === null) {
    return null;
  }
  const value = Number(match[1]);
  return match[2] === "s" ? value * 1000 : value;
}

/**
 * The time between two steps of the sequence, in milliseconds, or null when the sequence must not animate. It is the
 * base motion token, cut down so that the whole sequence fits in MAX_TOTAL_MS. A user who prefers reduced motion,
 * a zero token and a token that cannot be read all mean no animation.
 */
function stepPace(steps: number): number | null {
  const base = motionMs("--motion-base");
  if (base === null || base <= 0) {
    return null;
  }
  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return null;
  }
  return Math.min(base, MAX_TOTAL_MS / steps);
}

/**
 * What one Escape press looked like when the first reveal saw it. Every reveal reads the focus from this record, not
 * from the live document: the first reveal to skip may already have moved focus to its result.
 */
interface EscapePress {
  /** The element that had focus when the press began, or null. */
  focus: Element | null;
  /** Set once a reveal has moved focus to its result for this press. Only the first reveal to skip takes focus. */
  focusMoved: boolean;
}

const escapePresses = new WeakMap<Event, EscapePress>();

/** The record of an Escape press. The first reveal that sees the press creates it, before any focus moves. */
function escapePressOf(event: KeyboardEvent): EscapePress {
  let press = escapePresses.get(event);
  if (press === undefined) {
    press = { focus: document.activeElement, focusMoved: false };
    escapePresses.set(event, press);
  }
  return press;
}

/** The reveal of one id. The outer component keys it by id, so a new id starts a new sequence. */
function RevealSequence({ id, items, result, names }: RevealProps) {
  // The steps are one per item, then the result line.
  const steps = items.length + 1;
  const [played] = useState(() => hasPlayed(id));
  const [pace] = useState(() => (played ? null : stepPace(steps)));
  // How many steps are on screen. The reveal is complete when every step is.
  const [shown, setShown] = useState(() => (!played && pace !== null ? 0 : steps));
  const done = shown >= steps;

  const containerRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set when the focus must move to the result once it is on screen.
  const focusResult = useRef(false);

  /** Shows the final state at once. Focus moves to the result when asked, or when it is inside the reveal. */
  function complete(moveFocus: boolean): void {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const focusInside = containerRef.current?.contains(document.activeElement) ?? false;
    focusResult.current = moveFocus || focusInside;
    setShown(steps);
  }

  // Start the sequence on the first mount for this id. A reveal that has played, including one that was skipped or
  // cut short by an unmount, shows its final state at once. The play is recorded when it starts, so a remount in the
  // middle of the sequence does not start it again.
  useEffect(() => {
    if (played) {
      return;
    }
    markPlayed(id);
    if (pace === null) {
      // Already shown in full by the initial state.
      return;
    }
    let count = 0;
    const tick = () => {
      count += 1;
      setShown(count);
      if (count < steps) {
        timer.current = setTimeout(tick, pace);
      } else {
        timer.current = null;
        complete(false);
      }
    };
    timer.current = setTimeout(tick, pace);
    return () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
    // The sequence is set up once, on mount. `key` in the outer component starts a new one for a new id.
  }, []);

  // Skip shows the final state at once. Its focus move is explicit, so it always moves focus to the result.
  function skip(moveFocus: boolean): void {
    if (done) {
      return;
    }
    complete(moveFocus);
  }

  // Escape skips this reveal only when the press is not already handled (defaultPrevented), and when focus was inside
  // this reveal or on the document body. When focus is on the body, every reveal skips, but only the first takes focus.
  useEffect(() => {
    if (done) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      const press = escapePressOf(event);
      const focusInside =
        press.focus !== null && (containerRef.current?.contains(press.focus) ?? false);
      const focusOnBody = press.focus === null || press.focus === document.body;
      if (!focusInside && !focusOnBody) {
        return;
      }
      const moveFocus = !press.focusMoved;
      if (moveFocus) {
        press.focusMoved = true;
      }
      skip(moveFocus);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [done]);

  useEffect(() => {
    if (done && focusResult.current) {
      focusResult.current = false;
      resultRef.current?.focus();
    }
  }, [done]);

  // data-complete turns the item fade off: a complete reveal shows its items at once (see game.css).
  return (
    <div ref={containerRef} className="reveal" data-complete={done ? "true" : undefined}>
      {done ? null : (
        <div className="reveal-actions">
          <button type="button" className="button" onClick={() => skip(true)}>
            Skip
          </button>
        </div>
      )}
      <ol className="reveal-items">
        {items.map((item, index) =>
          index < shown ? (
            <li key={index} className="reveal-item">
              <span className="reveal-seat">
                <SeatText seat={item.seat} names={names} />
              </span>
              <span className="reveal-value">{item.value}</span>
            </li>
          ) : null,
        )}
      </ol>
      {done ? (
        <p ref={resultRef} tabIndex={-1} className="reveal-result">
          {result}
        </p>
      ) : null}
    </div>
  );
}

export function Reveal(props: RevealProps) {
  return <RevealSequence key={props.id} {...props} />;
}
