"use strict";
// Calendar schedules use named time zones, not fixed UTC offsets. A missing
// local time is skipped; a repeated local time uses its first occurrence only.
const MINUTE = 60000,
  DAY = 86400000,
  formatters = new Map();
function exact(v, fields) {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).some((k) => !fields.includes(k))
  )
    throw Error("Invalid schedule fields");
}
function zone(value) {
  if (typeof value !== "string" || value.length > 100)
    throw Error("Choose a time zone");
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
  } catch {
    throw Error("Choose a valid named time zone");
  }
  return value;
}
function parts(at, timeZone) {
  let f = formatters.get(timeZone);
  if (!f) {
    if (formatters.size >= 64) formatters.clear();
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, f);
  }
  return Object.fromEntries(
    f
      .formatToParts(at)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  );
}
function local(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))
    throw Error("Choose a local date and time");
  const [year, month, day, hour, minute] = value.split(/\D/).map(Number),
    at = Date.UTC(year, month - 1, day, hour, minute),
    d = new Date(at);
  if (
    year < 2020 ||
    year > 2100 ||
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  )
    throw Error("Invalid local date and time");
  return { year, month, day, hour, minute };
}
const wall = (p) =>
  Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second || 0);
function instants(p, timeZone) {
  const guess = wall(p),
    offsets = new Set(
      [-36, -12, 0, 12, 36].map((h) => {
        const at = guess + h * 3600000;
        return wall(parts(at, timeZone)) - at;
      }),
    );
  return [...offsets]
    .map((o) => guess - o)
    .filter((at) => {
      const a = parts(at, timeZone);
      return ["year", "month", "day", "hour", "minute"].every(
        (k) => a[k] === p[k],
      );
    })
    .sort((a, b) => a - b);
}
function validate(s) {
  exact(s, ["type", "timeZone", "at", "minutes", "anchor", "time", "days"]);
  zone(s.timeZone);
  if (s.type === "once") {
    if (
      Object.keys(s).some((k) => !["type", "timeZone", "at"].includes(k)) ||
      !Number.isSafeInteger(s.at) ||
      s.at < 0 ||
      s.at > Date.UTC(2101, 0, 1)
    )
      throw Error("Choose a reminder date");
    return { ...s };
  }
  if (s.type === "interval") {
    if (
      Object.keys(s).some(
        (k) => !["type", "timeZone", "minutes", "anchor"].includes(k),
      ) ||
      !Number.isSafeInteger(s.minutes) ||
      s.minutes < 5 ||
      s.minutes > 43200 ||
      !Number.isSafeInteger(s.anchor) ||
      s.anchor < 0 ||
      s.anchor > Date.UTC(2101, 0, 1)
    )
      throw Error("Choose an interval from 5 minutes to 30 days");
    return { ...s };
  }
  if (
    !["daily", "weekly"].includes(s.type) ||
    typeof s.time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ||
    Object.keys(s).some(
      (k) => !["type", "timeZone", "time", "days"].includes(k),
    )
  )
    throw Error("Choose once, interval, daily or weekly");
  if (s.type === "daily" && Object.hasOwn(s, "days"))
    throw Error("Weekday selections require type weekly, not daily");
  if (
    s.type === "weekly" &&
    (!Array.isArray(s.days) ||
      !s.days.length ||
      s.days.length > 7 ||
      new Set(s.days).size !== s.days.length ||
      s.days.some((n) => !Number.isInteger(n) || n < 0 || n > 6))
  )
    throw Error("Choose weekdays from Sunday (0) to Saturday (6)");
  return { ...s, ...(s.type === "weekly" ? { days: [...s.days].sort() } : {}) };
}
function next(schedule, after) {
  const s = validate(schedule);
  if (!Number.isSafeInteger(after)) throw Error("Invalid schedule clock");
  if (s.type === "once") return s.at > after ? s.at : null;
  if (s.type === "interval")
    return (
      s.anchor +
      Math.max(0, Math.floor((after - s.anchor) / (s.minutes * MINUTE)) + 1) *
        s.minutes *
        MINUTE
    );
  const p = parts(after, s.timeZone),
    date = Date.UTC(p.year, p.month - 1, p.day),
    [hour, minute] = s.time.split(":").map(Number);
  for (let i = 0; i < 370; i++) {
    const d = new Date(date + i * DAY);
    if (s.type === "weekly" && !s.days.includes(d.getUTCDay())) continue;
    const first = instants(
      {
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        hour,
        minute,
      },
      s.timeZone,
    )[0];
    if (first > after) return first;
  }
  throw Error("No valid scheduled date within one year");
}
function fromLocal(value, timeZone) {
  zone(timeZone);
  const at = instants(local(value), timeZone)[0];
  if (at === undefined)
    throw Error(
      "That local time is skipped by a clock change; choose another time",
    );
  return at;
}
function examples(s, now, count = 3) {
  const out = [];
  let after = now;
  for (let i = 0; i < count; i++) {
    const at = next(s, after);
    if (at === null) break;
    out.push({
      at,
      utc: new Date(at).toISOString(),
      local: new Intl.DateTimeFormat("en", {
        timeZone: s.timeZone,
        dateStyle: "full",
        timeStyle: "long",
      }).format(at),
    });
    after = at;
  }
  return out;
}
function describe(s) {
  s = validate(s);
  return (
    (s.type === "once"
      ? new Date(s.at).toISOString()
      : s.type === "interval"
        ? "Every " + s.minutes + " minutes"
        : s.type === "daily"
          ? "Daily at " + s.time
          : "Weekdays " + s.days.join(", ") + " at " + s.time) +
    " · " +
    s.timeZone
  );
}
module.exports = {
  validate,
  next,
  fromLocal,
  examples,
  describe,
  parts,
  zone,
  MINUTE,
  DAY,
};
