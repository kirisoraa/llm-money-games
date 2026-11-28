/** A seat's number and name, in the seat's player colour. The colour never appears without the number and name. */

import type { Seat } from "../../engine/seats.js";
import { seatName, seatStyle } from "../format.js";

interface SeatLabelProps {
  seat: Seat;
  names: readonly string[];
}

export function SeatLabel({ seat, names }: SeatLabelProps) {
  return (
    <span className="seat" style={seatStyle(seat)}>
      <span className="seat-mark" aria-hidden="true" />
      {seatName(seat, names)}
    </span>
  );
}
