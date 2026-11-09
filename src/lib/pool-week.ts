export interface WeekReference {
  week: number;
  year: number;
}

function getIsoWeeksInYear(year: number) {
  const december28 = new Date(Date.UTC(year, 11, 28));
  const dayOfWeek = december28.getUTCDay() || 7;
  december28.setUTCDate(december28.getUTCDate() + 4 - dayOfWeek);
  const yearStart = new Date(Date.UTC(december28.getUTCFullYear(), 0, 1));
  return Math.ceil(((december28.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function getPreviousWeek(reference: WeekReference): WeekReference {
  if (reference.week > 1) {
    return { year: reference.year, week: reference.week - 1 };
  }

  const previousYear = reference.year - 1;
  return { year: previousYear, week: getIsoWeeksInYear(previousYear) };
}

export function getNextWeek(reference: WeekReference): WeekReference {
  const maxWeek = getIsoWeeksInYear(reference.year);
  if (reference.week < maxWeek) {
    return { year: reference.year, week: reference.week + 1 };
  }

  return { year: reference.year + 1, week: 1 };
}

export function isSameWeek(a: WeekReference | null, b: WeekReference | null) {
  return a !== null && b !== null && a.year === b.year && a.week === b.week;
}

export function getCurrentWeekRefFromRegions(
  regions: Array<{ week: number; year: number }>
): WeekReference | null {
  if (regions.length === 0) return null;
  return {
    year: regions[0].year,
    week: regions[0].week,
  };
}

