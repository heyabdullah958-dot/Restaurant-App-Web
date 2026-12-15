/**
 * Human-Readable Date & Time Utilities for Admin App (Asia/Karachi PKT-safe)
 */

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Extracts calendar { year, monthIndex, day } in Asia/Karachi (UTC+5) without device-timezone drift.
 */
export const extractPktDateParts = (
  dateStr: string | null | undefined
): { year: number; monthIndex: number; day: number } | null => {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim();
  if (!trimmed) return null;

  const bareMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (bareMatch) {
    return {
      year: Number(bareMatch[1]),
      monthIndex: Number(bareMatch[2]) - 1,
      day: Number(bareMatch[3]),
    };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const pkt = new Date(parsed.getTime() + PKT_OFFSET_MS);
  return {
    year: pkt.getUTCFullYear(),
    monthIndex: pkt.getUTCMonth(),
    day: pkt.getUTCDate(),
  };
};

/**
 * Converts a date or ISO timestamp string into an Asia/Karachi YYYY-MM-DD calendar date.
 */
export const toPktIsoDate = (dateStr: string | null | undefined): string => {
  const parts = extractPktDateParts(dateStr);
  if (!parts) return '';
  return `${parts.year}-${String(parts.monthIndex + 1).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
};

/**
 * Returns YYYY-MM-DD in Asia/Karachi (optionally shifted by offsetDays).
 */
export const getPktTodayIsoDate = (offsetDays: number = 0): string => {
  const pkt = new Date(Date.now() + offsetDays * 86400000 + PKT_OFFSET_MS);
  return `${pkt.getUTCFullYear()}-${String(pkt.getUTCMonth() + 1).padStart(2, '0')}-${String(pkt.getUTCDate()).padStart(2, '0')}`;
};

/**
 * Formats a date or timestamp string into human-readable date & time (e.g. "1 Aug, 8:49 AM" or "15 Aug 2026, 8:49 AM")
 */
export const formatHumanDateTime = (dateStr: string | null | undefined): string => {
  if (!dateStr) return 'N/A';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);

    const day = d.getDate();
    const month = MONTHS[d.getMonth()];
    const year = d.getFullYear();
    const currentYear = new Date().getFullYear();

    let hours = d.getHours();
    const mins = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;

    const timePart = `${hours}:${mins} ${ampm}`;
    return year === currentYear ? `${day} ${month}, ${timePart}` : `${day} ${month} ${year}, ${timePart}`;
  } catch {
    return String(dateStr);
  }
};

/**
 * Formats a date string into human-readable Asia/Karachi calendar date (e.g. "10 Jan 2027" or "No expiry")
 */
export const formatHumanDate = (dateStr: string | null | undefined, fallbackText: string = 'No expiry'): string => {
  if (!dateStr) return fallbackText;
  try {
    const parts = extractPktDateParts(dateStr);
    if (!parts) return String(dateStr);
    const month = MONTHS[parts.monthIndex] || MONTHS[0];
    return `${parts.day} ${month} ${parts.year}`;
  } catch {
    return String(dateStr);
  }
};

/**
 * Formats time string (HH:MM:SS -> 11:00 AM)
 */
export const formatHumanTime = (timeStr: string | null | undefined): string => {
  if (!timeStr) return 'N/A';
  try {
    const parts = timeStr.split(':');
    if (parts.length >= 2) {
      let hours = parseInt(parts[0], 10);
      const mins = parts[1];
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12 || 12;
      return `${hours}:${mins} ${ampm}`;
    }
    return timeStr;
  } catch {
    return timeStr;
  }
};
