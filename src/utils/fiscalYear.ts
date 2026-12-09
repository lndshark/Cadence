export interface FiscalYearOption {
  year: number;
  label: string;
  shortLabel: string;
  isCurrent: boolean;
  isNext: boolean;
  isPrevious: boolean;
  isDateDefault: boolean;
}

export function parseFiscalYearStart(fiscalYearStart: string = '07-01'): {
  startMonth: number;
  startDay: number;
} {
  const [mStr, dStr] = (fiscalYearStart || '07-01').split('-');
  let startMonth = parseInt(mStr, 10);
  let startDay = parseInt(dStr, 10);
  if (isNaN(startMonth) || startMonth < 1 || startMonth > 12) startMonth = 7;
  if (isNaN(startDay) || startDay < 1 || startDay > 31) startDay = 1;
  return { startMonth, startDay };
}

/**
 * Determine the fiscal year start calendar year for a given date.
 * Handles YYYY-MM-DD / YYYY-MM-DDTHH:mm strings without UTC-shift off-by-one bugs.
 */
export function getFiscalYearStartYearForDate(
  dateInput: Date | string | null | undefined,
  fiscalYearStart: string = '07-01'
): number {
  const { startMonth, startDay } = parseFiscalYearStart(fiscalYearStart);

  let y: number;
  let mo: number;
  let day: number;

  if (typeof dateInput === 'string' && dateInput.trim()) {
    const trimmed = dateInput.trim();
    // If string has explicit calendar date prefix without Z (e.g. datetime-local "2026-06-30T14:00" or "2026-06-30")
    const plainMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$)/);
    if (plainMatch) {
      y = parseInt(plainMatch[1], 10);
      mo = parseInt(plainMatch[2], 10);
      day = parseInt(plainMatch[3], 10);
    } else {
      const parsed = new Date(trimmed);
      if (!isNaN(parsed.getTime())) {
        y = parsed.getFullYear();
        mo = parsed.getMonth() + 1;
        day = parsed.getDate();
      } else {
        const now = new Date();
        y = now.getFullYear();
        mo = now.getMonth() + 1;
        day = now.getDate();
      }
    }
  } else if (dateInput instanceof Date && !isNaN(dateInput.getTime())) {
    y = dateInput.getFullYear();
    mo = dateInput.getMonth() + 1;
    day = dateInput.getDate();
  } else {
    const now = new Date();
    y = now.getFullYear();
    mo = now.getMonth() + 1;
    day = now.getDate();
  }

  let fyStartYear = y;
  if (mo < startMonth || (mo === startMonth && day < startDay)) {
    fyStartYear--;
  }
  return fyStartYear;
}

export function getCurrentFiscalYearStartYear(
  fiscalYearStart: string = '07-01',
  refDate: Date = new Date()
): number {
  return getFiscalYearStartYearForDate(refDate, fiscalYearStart);
}

/**
 * Returns the effective fiscal year start year for a transaction:
 * uses the explicit manual override if set, otherwise computes from transaction date.
 */
export function getEffectiveFiscalYear(
  tx: { date?: string; fiscalYear?: number | null },
  fiscalYearStart: string = '07-01'
): number {
  if (
    tx.fiscalYear !== undefined &&
    tx.fiscalYear !== null &&
    Number.isInteger(Number(tx.fiscalYear)) &&
    Number(tx.fiscalYear) >= 1990 &&
    Number(tx.fiscalYear) <= 2150
  ) {
    return Number(tx.fiscalYear);
  }
  return getFiscalYearStartYearForDate(tx.date, fiscalYearStart);
}

export function formatFiscalYearLabel(
  fyStartYear: number,
  fiscalYearStart: string = '07-01'
): string {
  const { startMonth, startDay } = parseFiscalYearStart(fiscalYearStart);
  if (startMonth === 1 && startDay === 1) {
    return `FY ${fyStartYear}`;
  }
  return `FY ${fyStartYear}–${fyStartYear + 1}`;
}

export function formatShortFiscalYearLabel(
  fyStartYear: number,
  fiscalYearStart: string = '07-01'
): string {
  const { startMonth, startDay } = parseFiscalYearStart(fiscalYearStart);
  if (startMonth === 1 && startDay === 1) {
    return `FY ${fyStartYear}`;
  }
  return `FY ${fyStartYear}–${String(fyStartYear + 1).slice(-2)}`;
}

/**
 * Generates dropdown options covering previous fiscal years, the current fiscal year,
 * and the next fiscal year (plus any older year present in existing data or the selected date).
 */
export function getFiscalYearOptions(params: {
  fiscalYearStart?: string;
  dateDefaultFy: number;
  selectedFy?: number | null;
  existingTransactions?: Array<{ date?: string; fiscalYear?: number | null }>;
  previousYearsCount?: number;
}): FiscalYearOption[] {
  const {
    fiscalYearStart = '07-01',
    dateDefaultFy,
    selectedFy,
    existingTransactions = [],
    previousYearsCount = 5,
  } = params;

  const currentFy = getCurrentFiscalYearStartYear(fiscalYearStart);
  const nextFy = currentFy + 1;

  const yearsSet = new Set<number>();
  yearsSet.add(nextFy);
  yearsSet.add(currentFy);
  for (let i = 1; i <= previousYearsCount; i++) {
    yearsSet.add(currentFy - i);
  }
  yearsSet.add(dateDefaultFy);
  if (selectedFy !== undefined && selectedFy !== null && Number.isInteger(selectedFy)) {
    yearsSet.add(selectedFy);
  }

  for (const tx of existingTransactions) {
    const fy = getEffectiveFiscalYear(tx, fiscalYearStart);
    if (fy <= nextFy) {
      yearsSet.add(fy);
    }
  }

  const sortedYears = Array.from(yearsSet).sort((a, b) => b - a);

  return sortedYears.map(year => {
    const isNext = year === nextFy;
    const isCurrent = year === currentFy;
    const isPrevious = year < currentFy;
    const isDateDefault = year === dateDefaultFy;

    const baseLabel = formatFiscalYearLabel(year, fiscalYearStart);
    const shortLabel = formatShortFiscalYearLabel(year, fiscalYearStart);

    const tags: string[] = [];
    if (isNext) tags.push('Next FY');
    else if (isCurrent) tags.push('Current FY');
    else if (isPrevious) tags.push('Previous FY');
    if (isDateDefault) tags.push('Default');

    const label = tags.length > 0 ? `${baseLabel} (${tags.join(' • ')})` : baseLabel;

    return {
      year,
      label,
      shortLabel,
      isCurrent,
      isNext,
      isPrevious,
      isDateDefault,
    };
  });
}
