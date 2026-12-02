import { DEPARTMENTS, FIRST_YEAR_HOD_DEPT, YEAR_LABELS } from '../../utils/constants.js';

const ROLES = ['admin', 'chairman', 'dean', 'ao', 'principal'];
export const UNSPECIFIED = 'Unspecified';
export const outsideDrilldownEnabled = (role, type, inHistory) =>
  ROLES.includes(role) && type === 'outside' && !inHistory;

export const outsideDepartment = (pass) =>
  pass.student?.department?.trim() || pass.department?.trim() || UNSPECIFIED;
export function outsideYear(pass) {
  const year = Number(pass.student?.year);
  return [1, 2, 3, 4].includes(year) ? year : UNSPECIFIED;
}
export const outsideYearLabel = (year) => YEAR_LABELS[year] || UNSPECIFIED;

// Count the same authorized records as the dashboard. Include zero-count
// branches, and preserve unexpected/missing placement instead of dropping it.
export function groupOutsidePasses(passes) {
  const names = new Set(DEPARTMENTS.filter((name) => name !== FIRST_YEAR_HOD_DEPT));
  passes.forEach((pass) => names.add(outsideDepartment(pass)));
  return [...names].sort((a, b) => a === UNSPECIFIED ? 1 : b === UNSPECIFIED ? -1 : a.localeCompare(b)).map((department) => {
    const students = passes.filter((pass) => outsideDepartment(pass) === department);
    const years = [1, 2, 3, 4];
    if (students.some((pass) => outsideYear(pass) === UNSPECIFIED)) years.push(UNSPECIFIED);
    return {
      department,
      count: students.length,
      years: years.map((year) => ({ year, count: students.filter((pass) => outsideYear(pass) === year).length })),
    };
  });
}
