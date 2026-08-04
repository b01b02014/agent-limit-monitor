import type { Locale } from "../shared/types";
import { localeTag, translate } from "./i18n";

export function formatReset(iso: string | null, locale: Locale, nowMs = Date.now()): string {
  if (!iso) return translate(locale, "unknown");
  const resetMs = Date.parse(iso);
  if (!Number.isFinite(resetMs)) return translate(locale, "unknown");
  const diff = resetMs - nowMs;
  if (diff <= 0) return translate(locale, "ready");
  const absolute = new Intl.DateTimeFormat(localeTag(locale), {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(resetMs);
  return `${formatDuration(diff, locale)} (${absolute})`;
}

export function formatRelative(iso: string | null, locale: Locale, nowMs = Date.now()): string {
  if (!iso) return translate(locale, "never");
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return translate(locale, "never");
  return `${formatDuration(Math.max(0, nowMs - value), locale)} ${translate(locale, "ago")}`;
}

/** Ticking countdown for the desktop widget: 3d 04h, 4:12:09 or 12:09. */
export function formatCountdown(ms: number, locale: Locale): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1_000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) {
    return `${days}${translate(locale, "dayShort")} ${pad(hours)}${translate(locale, "hourShort")}`;
  }
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatClock(ms: number, locale: Locale): string {
  return new Intl.DateTimeFormat(localeTag(locale), { hour: "2-digit", minute: "2-digit" }).format(ms);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatDuration(ms: number, locale: Locale): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1_000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  if (days > 0) return `${days}${translate(locale, "dayShort")} ${hours}${translate(locale, "hourShort")}`;
  if (hours > 0) return `${hours}${translate(locale, "hourShort")} ${minutes}${translate(locale, "minuteShort")}`;
  if (minutes > 0) return `${minutes}${translate(locale, "minuteShort")}`;
  return `${Math.max(1, totalSeconds)}${translate(locale, "secondShort")}`;
}
