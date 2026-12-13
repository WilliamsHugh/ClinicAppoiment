import { getVietnamDayRange } from "../../lib/formatting/date-time";

export type AppointmentPeriod = "day" | "week" | "month" | "year";

function movePeriod(start: Date, period: AppointmentPeriod, amount: number): Date {
  const date = new Date(start);
  if (period === "year") date.setUTCFullYear(date.getUTCFullYear() + amount);
  else if (period === "month") date.setUTCMonth(date.getUTCMonth() + amount);
  else date.setUTCDate(date.getUTCDate() + amount * (period === "week" ? 7 : 1));
  return date;
}

export function appointmentPeriod(dateKey: string, period: AppointmentPeriod) {
  // Use UTC calendar arithmetic so a browser's timezone cannot shift the selected date.
  const start = new Date(`${dateKey}T00:00:00Z`);
  if (period === "week") start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (period === "month") start.setUTCDate(1);
  if (period === "year") start.setUTCMonth(0, 1);

  const previous = movePeriod(start, period, -1);
  const next = movePeriod(start, period, 1);
  return {
    from: getVietnamDayRange(start).startUtc,
    to: getVietnamDayRange(next).startUtc,
    previousDate: previous.toISOString().slice(0, 10),
    nextDate: next.toISOString().slice(0, 10),
  };
}
