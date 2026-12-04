/**
 * Short money labels for chart axes and tooltips: the engine's formatMoney without the
 * trailing ".00", so $250.00 reads as $250 while $495.50 keeps its cents. This file
 * imports only pure engine helpers, which are safe in the browser.
 */

import { formatMoney, type Cents } from "../../engine/money.js";

/**
 * formatMoney without the ".00" suffix: 25000 becomes "$250", 49550 stays "$495.50"
 * and 100000 becomes "$1,000". Values that are not whole cents are rejected by
 * formatMoney with a RangeError.
 */
export function formatMoneyShort(cents: Cents): string {
  return formatMoney(cents).replace(/\.00$/, "");
}
