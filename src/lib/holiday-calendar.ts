export type HolidayCalendarEntry = {
  id?: string;
  date: string;
  title: string;
  note?: string;
  color?: "rose" | "amber" | "purple" | "blue" | "emerald";
  created_at?: string;
};

export const DEFAULT_HOLIDAYS = [
  {
    id: "def-newyear",
    date: "2026-01-01",
    title: "วันขึ้นปีใหม่",
    note: "หยุดทำการเนื่องในวันขึ้นปีใหม่",
    color: "rose",
  },
  {
    id: "def-songkran-1",
    date: "2026-04-13",
    title: "วันสงกรานต์",
    note: "หยุดเทศกาลสงกรานต์ประจำปี",
    color: "rose",
  },
  {
    id: "def-songkran-2",
    date: "2026-04-14",
    title: "วันสงกรานต์",
    note: "หยุดเทศกาลสงกรานต์ประจำปี",
    color: "rose",
  },
  {
    id: "def-songkran-3",
    date: "2026-04-15",
    title: "วันสงกรานต์",
    note: "หยุดเทศกาลสงกรานต์ประจำปี",
    color: "rose",
  },
  {
    id: "def-labor",
    date: "2026-05-01",
    title: "วันแรงงานแห่งชาติ",
    note: "หยุดทำการเนื่องในวันแรงงาน",
    color: "amber",
  },
] satisfies readonly HolidayCalendarEntry[];

function isValidIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function isHolidayCalendarEntry(value: unknown): value is HolidayCalendarEntry {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record["date"] === "string"
    && isValidIsoDate(record["date"])
    && (typeof record["title"] === "string" || record["title"] == null);
}

/** Use the stored calendar when present; mirror the planner's defaults when it is absent or invalid. */
export function parseHolidayCalendar(value: unknown): HolidayCalendarEntry[] {
  if (typeof value !== "string" || !value.trim()) return DEFAULT_HOLIDAYS.map((holiday) => ({ ...holiday }));

  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return DEFAULT_HOLIDAYS.map((holiday) => ({ ...holiday }));
    return parsed.filter(isHolidayCalendarEntry);
  } catch {
    return DEFAULT_HOLIDAYS.map((holiday) => ({ ...holiday }));
  }
}

/** Return the configured holiday name or Sunday label for a Bangkok ISO date. */
export function agendaHolidayName(date: string, holidays: readonly HolidayCalendarEntry[]): string | null {
  const configuredHoliday = holidays.find((holiday) => holiday.date === date);
  if (configuredHoliday) return configuredHoliday.title?.trim() || "วันหยุด";
  if (!isValidIsoDate(date)) return null;
  return new Date(`${date}T00:00:00.000Z`).getUTCDay() === 0 ? "วันอาทิตย์" : null;
}