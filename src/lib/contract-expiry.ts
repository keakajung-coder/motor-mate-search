export type ContractStatus = "active" | "expired" | "inactive" | "missing_expiry" | "upcoming";

export type ContractPeriod = {
  active: boolean;
  startDate: string | null | undefined;
  endDate: string | null | undefined;
};

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidISODate(value: string | null | undefined): value is string {
  if (!value) return false;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidContractPeriod(startDate: string, endDate: string): boolean {
  return isValidISODate(startDate) && isValidISODate(endDate) && endDate >= startDate;
}

export function todayBangkokISO(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return year && month && day ? `${year}-${month}-${day}` : now.toISOString().slice(0, 10);
}

export function getContractStatus(
  contract: ContractPeriod,
  today = todayBangkokISO(),
): ContractStatus {
  if (contract.endDate && isValidISODate(contract.endDate) && isValidISODate(today) && contract.endDate < today) {
    return "expired";
  }
  if (!contract.active) return "inactive";
  if (!isValidISODate(contract.endDate)) return "missing_expiry";
  if (isValidISODate(contract.startDate) && today < contract.startDate) return "upcoming";
  return "active";
}

/** Legacy contracts without an expiry keep their current quota behavior until dated. */
export function canGenerateContractVisit(
  contract: ContractPeriod,
  visitDate: string,
  today = todayBangkokISO(),
): boolean {
  if (!contract.active || !isValidISODate(contract.startDate) || !isValidISODate(visitDate) || !isValidISODate(today)) {
    return false;
  }
  if (visitDate < contract.startDate) return false;
  if (!contract.endDate) return true;
  if (!isValidISODate(contract.endDate)) return false;
  return today <= contract.endDate && visitDate <= contract.endDate;
}