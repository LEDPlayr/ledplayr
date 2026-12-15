/** What a clock in `zone` reads at `at`, such as 2026-12-14T17:00:00, without a zone */
export function wallClock(at: Date, zone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

/**
 * An RFC 3339 time, such as LEDPlayr's clock gives, as a date and time on the clock in
 * `zone`. If the zone isn't one the browser knows, as the time was given.
 */
export function showClock(rfc3339: string, zone?: string): string {
  const at = new Date(rfc3339);
  if (Number.isNaN(at.getTime())) return rfc3339;
  try {
    return at.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: zone,
    });
  } catch {
    return rfc3339.slice(0, 19).replace("T", " ");
  }
}
