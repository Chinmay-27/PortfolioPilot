/**
 * NSE trading days. Weekends are always closed. NSE blocks automated access to its holiday list,
 * so holidays are kept here by hand from its annual circular (nseindia.com → Resources → Exchange
 * Communication → Holidays). The fixed-date national holidays apply every year; festival dates
 * (Holi, Eid, Diwali and so on) move, so add each year's from the circular, published in December.
 */

/** Closed every year: Republic Day, Maharashtra Day, Independence Day, Gandhi Jayanti, Christmas. */
const FIXED_HOLIDAYS = ["01-26", "05-01", "08-15", "10-02", "12-25"];

/** Movable holidays as YYYY-MM-DD, from NSE's circular for each year. */
const HOLIDAYS: string[] = [];

/** Why NSE is closed on an IST date (YYYY-MM-DD), or null on a trading day. */
export function marketClosedReason(date: string): "weekend" | "holiday" | null {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (weekday === 0 || weekday === 6) return "weekend";
  if (FIXED_HOLIDAYS.includes(date.slice(5)) || HOLIDAYS.includes(date)) return "holiday";
  return null;
}
