/**
 * A seat's number and name. The number is set in the mono face (the `num` class), and the colour is the
 * seat's token. The colour never appears without the number and name. SeatText is the same text without
 * the colour, for places that have their own colour.
 */

import type { Seat } from "../../engine/seats.js";
import { seatNumber } from "../../engine/seats.js";
import { seatStyle } from "../format.js";

interface SeatTextProps {
  seat: Seat;
  names: readonly string[];
}

/** The seat's number in the mono face, then its name when it has one, for example "Seat 2 · Ben". */
export function SeatText({ seat, names }: SeatTextProps) {
  const name = (names[seat] ?? "").trim();
  return (
    <>
      Seat <span className="num">{seatNumber(seat)}</span>
      {name === "" ? null : ` · ${name}`}
    </>
  );
}

interface SeatLabelProps {
  seat: Seat;
  names: readonly string[];
}

export function SeatLabel({ seat, names }: SeatLabelProps) {
  return (
    <span className="seat" style={seatStyle(seat)}>
      <span className="seat-mark" aria-hidden="true" />
      <SeatText seat={seat} names={names} />
    </span>
  );
}
