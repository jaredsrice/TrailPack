export interface ClockTime {
  hour: number;
  minute: number;
}

export function parseIsoClock(value: string | undefined): ClockTime | null {
  const match = value?.match(/T(\d{2}):(\d{2})/);
  if (!match) {
    return null;
  }

  return validateClock(
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
  );
}

export function parseUserClock(value: string | undefined): ClockTime | null {
  const match = value
    ?.trim()
    .match(/^(\d{1,2})(?::(\d{2})(?::[0-5]\d)?)?\s*(am|pm)?$/i);
  if (!match) {
    return null;
  }

  const minute = match[2] ? Number.parseInt(match[2], 10) : 0;
  const meridiem = match[3]?.toLowerCase();
  let hour = Number.parseInt(match[1], 10);

  if (meridiem) {
    if (hour < 1 || hour > 12) {
      return null;
    }
    hour %= 12;
    if (meridiem === "pm") {
      hour += 12;
    }
  }

  return validateClock(hour, minute);
}

function validateClock(hour: number, minute: number): ClockTime | null {
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  return { hour, minute };
}

export function formatClock({ hour, minute }: ClockTime): string {
  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${hour12}:${minute.toString().padStart(2, "0")} ${period}`;
}
