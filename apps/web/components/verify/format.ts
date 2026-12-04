// Dates and evidence strings for Verify. Dubai time and Western digits in both languages.
const TIME_ZONE = "Asia/Dubai";

function intlLocale(locale: string): string {
  return locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB";
}

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(iso: string | null | undefined, locale: string): string | null {
  const date = parse(iso);
  if (!date) return null;
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: TIME_ZONE,
  }).format(date);
}

export function formatTime(iso: string | null | undefined, locale: string): string | null {
  const date = parse(iso);
  if (!date) return null;
  return new Intl.DateTimeFormat(intlLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: TIME_ZONE,
  }).format(date);
}

function dubaiDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: TIME_ZONE,
  }).format(date);
}

export function isTodayInDubai(iso: string | null | undefined): boolean {
  const date = parse(iso);
  if (!date) return false;
  return dubaiDay(date) === dubaiDay(new Date());
}

// "https://fujairah.ae/" becomes "fujairah.ae": the form people read and type.
export function displayUrl(value: string): string {
  return value.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

export function toHref(value: string): string {
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

export function hostOf(value: string): string {
  return displayUrl(value).split(/[/?#]/)[0] ?? value;
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function pick(value: { en: string; ar: string }, locale: string): string {
  return locale === "ar" ? value.ar : value.en;
}
