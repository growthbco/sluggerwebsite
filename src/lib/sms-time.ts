// Shop wall time is independent of both the browser and server time zones.
const timeZone = "America/New_York";
const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function shopMinute(date: Date) {
  const p = Object.fromEntries(parts.formatToParts(date).map(({ type, value }) => [type, value]));
  return p.year + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute;
}

export function shopDate(input: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input)) return null;
  // Eastern daylight and standard offsets. Reject nonexistent spring times,
  // repeated fall times and dates normalized by the JS date parser.
  const matches = ["-04:00", "-05:00"].map(offset => new Date(input + offset))
    .filter(date => Number.isFinite(date.getTime()) && shopMinute(date) === input);
  return matches.length === 1 ? matches[0] : null;
}

export function smsTimeLabel(date: Date) {
  return date.toLocaleString("en-US", {
    timeZone, month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}
