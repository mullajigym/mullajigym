export const automaticCheckoutMinutes = 90;
export function attendanceDay(value: string | Date) {
  return new Date(new Date(value).getTime() + 330 * 60000)
    .toISOString()
    .slice(0, 10);
}
export function attendanceDayBounds(value: string | Date) {
  const start = new Date(attendanceDay(value) + "T00:00:00+05:30");
  return { start, end: new Date(start.getTime() + 86400000) };
}
export function attendedOnDay(
  visits: TimedVisit[],
  value: string | Date = new Date()
) {
  return visits.some(v => attendanceDay(v.checkIn) === attendanceDay(value));
}
export function automaticCheckoutAt(checkIn: string | Date) {
  return new Date(
    new Date(checkIn).getTime() + automaticCheckoutMinutes * 60000
  ).toISOString();
}
export type TimedVisit = {
  id: number;
  checkIn: string;
  checkOut: string | null;
  autoCheckoutAt?: string;
};
export function dueAutomaticCheckout<T extends TimedVisit>(
  visits: T[],
  now: number
) {
  return (
    visits.find(
      v =>
        !v.checkOut &&
        v.autoCheckoutAt &&
        Number.isFinite(Date.parse(v.checkIn)) &&
        v.autoCheckoutAt === automaticCheckoutAt(v.checkIn) &&
        Date.parse(v.autoCheckoutAt) <= now
    ) || null
  );
}
