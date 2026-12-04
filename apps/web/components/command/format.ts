// Dates, times, and durations for Command. Everything is shown in Dubai time with Western digits.
const TZ = "Asia/Dubai";

const part = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...options });

const timeFormat = part({ hour: "2-digit", minute: "2-digit", hour12: false });
const dayFormat = part({ day: "numeric", month: "short" });
const dayYearFormat = part({ day: "numeric", month: "short", year: "numeric" });
const weekdayFormat = part({ weekday: "short" });
const keyFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });

export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export const cx = (...names: Array<string | false | null | undefined>) =>
  names.filter(Boolean).join(" ");

export const ms = (iso: string | null | undefined): number | null =>
  iso ? new Date(iso).getTime() : null;

// "14:31"
export const clockTime = (iso: string | number) => timeFormat.format(new Date(iso));
// "9 Nov"
export const shortDay = (iso: string | number) => dayFormat.format(new Date(iso));
// "9 Nov 2026"
export const longDay = (iso: string | number) => dayYearFormat.format(new Date(iso));
// "Tue 10 Nov 2026, 14:30"
export const fullStamp = (iso: string | number) => {
  const date = new Date(iso);
  return `${weekdayFormat.format(date)} ${dayYearFormat.format(date)}, ${timeFormat.format(date)}`;
};
// "8 Nov 2026, 03:12"
export const longStamp = (iso: string | number) =>
  `${dayYearFormat.format(new Date(iso))}, ${timeFormat.format(new Date(iso))}`;
// "8 Nov, 03:12"
export const shortStamp = (iso: string | number) =>
  `${dayFormat.format(new Date(iso))}, ${timeFormat.format(new Date(iso))}`;

export const sameDay = (a: string | number, b: string | number) =>
  keyFormat.format(new Date(a)) === keyFormat.format(new Date(b));

const two = (value: number) => String(value).padStart(2, "0");

// "06:16:22". Hours keep counting past 99.
export function hms(durationMs: number): string {
  const total = Math.max(0, Math.floor(durationMs / 1000));
  return `${two(Math.floor(total / 3600))}:${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
}

export function hoursMinutes(durationMs: number): { hours: number; minutes: number } {
  const total = Math.max(0, Math.round(durationMs / MINUTE));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

export const percent = (value: number) => Math.round(value * 100);

export const oneDecimal = (value: number) => value.toFixed(1);

// Turns a list of rows into a CSV file and hands it to the browser.
export function downloadFile(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function toCsv(rows: Array<Array<string | number | null>>): string {
  const cell = (value: string | number | null) => {
    const text = value === null ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => row.map(cell).join(",")).join("\n");
}
