/**
 * Utility functions for School Year and Academic Cohort calculations.
 */

export interface SchoolYearInfo {
  startYear: number;
  endYear: number;
  seniorGradYear: string;
  msTargetGradYear: string;
  schoolYearLabel: string;
  isPastStartThisYear: boolean;
}

/**
 * Calculates current School Year information based on a configured start date (MM-DD).
 * @param schoolYearStartStr String in 'MM-DD' format (e.g. '08-01')
 * @param refDate Optional reference date (defaults to current date)
 */
export function getSchoolYearInfo(
  schoolYearStartStr: string = '08-01',
  refDate: Date = new Date()
): SchoolYearInfo {
  const parts = (schoolYearStartStr || '08-01').split('-');
  const startMonth = Math.min(12, Math.max(1, parseInt(parts[0], 10) || 8)); // 1-12
  const startDay = Math.min(31, Math.max(1, parseInt(parts[1], 10) || 1));

  const currentCalYear = refDate.getFullYear();
  const currentMonth = refDate.getMonth() + 1; // 1-12
  const currentDay = refDate.getDate();

  // Has the start date occurred in the current calendar year?
  const isPastStartThisYear =
    currentMonth > startMonth || (currentMonth === startMonth && currentDay >= startDay);

  // If past start date in 2026 (e.g. Nov 2026 >= Aug 1): school year started in 2026 and ends in 2027.
  // If before start date (e.g. May 2027 < Aug 1): school year started in 2026 and ends in 2027.
  const startYear = isPastStartThisYear ? currentCalYear : currentCalYear - 1;
  const endYear = startYear + 1;

  // Seniors graduate in spring of endYear (e.g., in school year 2026-2027, graduating seniors are Class of 2027)
  const seniorGradYear = String(endYear);

  // Rising Middle School 8th graders in 2026-2027 enter 9th grade in fall 2027, and graduate high school in 2031 (endYear + 4)
  const msTargetGradYear = String(endYear + 4);

  const schoolYearLabel = `${startYear}–${endYear}`;

  return {
    startYear,
    endYear,
    seniorGradYear,
    msTargetGradYear,
    schoolYearLabel,
    isPastStartThisYear,
  };
}

/**
 * Generates an array of cohort graduation years centered around the detected senior graduation year.
 */
export function getCohortGradYears(seniorGradYear: string, pastYears = 3, futureYears = 6): string[] {
  const base = parseInt(seniorGradYear, 10) || new Date().getFullYear() + 1;
  const years: string[] = [];
  for (let i = -pastYears; i <= futureYears; i++) {
    years.push(String(base + i));
  }
  return years;
}

export interface SchoolYearDateRange {
  startYear: number;
  endYear: number;
  label: string;
  key: string;
  startDateStr: string;
  endDateStr: string;
}

/**
 * Returns the School Year date range and label for any given transaction date.
 */
export function getSchoolYearForDate(
  dateInput: string | Date,
  schoolYearStartStr: string = '08-01'
): SchoolYearDateRange {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const parts = (schoolYearStartStr || '08-01').split('-');
  const startMonth = Math.min(12, Math.max(1, parseInt(parts[0], 10) || 8)); // 1-12
  const startDay = Math.min(31, Math.max(1, parseInt(parts[1], 10) || 1));

  const y = d.getFullYear();
  const m = d.getMonth() + 1; // 1-12
  const day = d.getDate();

  const isPastStartThisYear = m > startMonth || (m === startMonth && day >= startDay);
  const startYear = isPastStartThisYear ? y : y - 1;
  const endYear = startYear + 1;
  const label = `${startYear}–${endYear}`;
  const key = `${startYear}-${endYear}`;

  const pad = (n: number) => String(n).padStart(2, '0');
  const startDateStr = `${startYear}-${pad(startMonth)}-${pad(startDay)}`;

  const nextStartDate = new Date(endYear, startMonth - 1, startDay);
  const endDate = new Date(nextStartDate.getTime() - 86400000);
  const endDateStr = `${endDate.getFullYear()}-${pad(endDate.getMonth() + 1)}-${pad(endDate.getDate())}`;

  return {
    startYear,
    endYear,
    label,
    key,
    startDateStr,
    endDateStr,
  };
}

/**
 * Parses a school year key (e.g. '2026-2027') and returns start/end dates and label.
 */
export function getSchoolYearRangeFromKey(
  key: string,
  schoolYearStartStr: string = '08-01'
): SchoolYearDateRange | null {
  const parts = key.split('-');
  if (parts.length < 2) return null;
  const startYear = parseInt(parts[0], 10);
  if (isNaN(startYear)) return null;

  const syParts = (schoolYearStartStr || '08-01').split('-');
  const startMonth = Math.min(12, Math.max(1, parseInt(syParts[0], 10) || 8));
  const startDay = Math.min(31, Math.max(1, parseInt(syParts[1], 10) || 1));
  const endYear = startYear + 1;

  const pad = (n: number) => String(n).padStart(2, '0');
  const startDateStr = `${startYear}-${pad(startMonth)}-${pad(startDay)}`;
  const nextStartDate = new Date(endYear, startMonth - 1, startDay);
  const endDate = new Date(nextStartDate.getTime() - 86400000);
  const endDateStr = `${endDate.getFullYear()}-${pad(endDate.getMonth() + 1)}-${pad(endDate.getDate())}`;

  return {
    startYear,
    endYear,
    label: `${startYear}–${endYear}`,
    key,
    startDateStr,
    endDateStr,
  };
}

export interface SchoolYearGroup<T = any> {
  key: string;
  label: string;
  startYear: number;
  endYear: number;
  startDateStr: string;
  endDateStr: string;
  isCurrent: boolean;
  transactions: T[];
  totalCredits: number;
  totalDebits: number;
  netChange: number;
  startingBalance: number;
  endingBalance: number;
}
