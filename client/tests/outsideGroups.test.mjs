import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOutsidePasses, outsideDepartment, outsideYear, outsideDrilldownEnabled, UNSPECIFIED } from '../src/pages/gatepass/outsideGroups.js';

const pass = (id, department, year) => ({ _id: id, student: { _id: `student-${id}`, department, year } });

test('outside drilldown is limited to the five approved roles and live outside card', () => {
  for (const role of ['admin', 'chairman', 'dean', 'ao', 'principal']) {
    assert.equal(outsideDrilldownEnabled(role, 'outside', false), true);
    assert.equal(outsideDrilldownEnabled(role, 'outside', true), false);
    for (const type of ['pending', 'exits', 'returns', null]) {
      assert.equal(outsideDrilldownEnabled(role, type, false), false);
    }
  }
  for (const role of ['faculty', 'hod', 'security', 'warden', 'student', 'super_admin', undefined]) {
    assert.equal(outsideDrilldownEnabled(role, 'outside', false), false);
  }
});

test('empty list shows all eight student departments and all four years with zero counts', () => {
  const groups = groupOutsidePasses([]);
  assert.deepEqual(groups.map((g) => g.department), ['Agri', 'AI & DS', 'Bio Medical', 'CSE', 'CSE (Cyber Security)', 'ECE', 'Robotics', 'VLSI']);
  for (const group of groups) {
    assert.equal(group.count, 0);
    assert.deepEqual(group.years, [1, 2, 3, 4].map((year) => ({ year, count: 0 })));
  }
});

test('department and year totals match the original outside list and selected student records', () => {
  const passes = [pass('1', 'CSE', 1), pass('2', 'CSE', 1), pass('3', 'CSE', 3), pass('4', 'ECE', 4), pass('5', 'AI & DS', '2')];
  const groups = groupOutsidePasses(passes);
  assert.equal(groups.reduce((sum, g) => sum + g.count, 0), passes.length);
  assert.equal(groups.find((g) => g.department === 'CSE').count, 3);
  for (const group of groups) {
    assert.equal(group.years.reduce((sum, g) => sum + g.count, 0), group.count);
    for (const { year, count } of group.years) {
      assert.equal(passes.filter((p) => outsideDepartment(p) === group.department && outsideYear(p) === year).length, count);
    }
  }
});

test('missing and nonstandard placement stays visible and department fallback is honored', () => {
  const passes = [
    { _id: '1', student: null, department: 'ECE' },
    { _id: '2', student: { department: '  ', year: null }, department: 'CSE' },
    pass('3', '', 9), pass('4', 'New Branch', 2), pass('5', 'Science & Humanities', 1),
  ];
  const groups = groupOutsidePasses(passes);
  assert.equal(groups.reduce((sum, g) => sum + g.count, 0), passes.length);
  assert.equal(groups.find((g) => g.department === UNSPECIFIED).count, 1);
  assert.equal(groups.find((g) => g.department === 'ECE').years.at(-1).count, 1);
  assert.equal(groups.find((g) => g.department === 'CSE').years.at(-1).year, UNSPECIFIED);
  assert.equal(groups.find((g) => g.department === 'New Branch').count, 1);
  assert.equal(groups.find((g) => g.department === 'Science & Humanities').count, 1);
});

test('refreshed outside records update totals without mutating the input', () => {
  const passes = [pass('1', 'CSE', 1), pass('2', 'CSE', 2)];
  const original = structuredClone(passes);
  assert.equal(groupOutsidePasses(passes).find((g) => g.department === 'CSE').count, 2);
  assert.equal(groupOutsidePasses(passes.slice(1)).find((g) => g.department === 'CSE').count, 1);
  assert.deepEqual(passes, original);
});

test('departments sort by outside count descending, alphabetically on ties, while years stay chronological', () => {
  const groups = groupOutsidePasses([
    pass('1', 'ECE', 4), pass('2', 'ECE', 4),
    pass('3', 'CSE', 3), pass('4', 'AI & DS', 2),
  ]);
  assert.deepEqual(groups.map((g) => g.department), ['ECE', 'AI & DS', 'CSE', 'Agri', 'Bio Medical', 'CSE (Cyber Security)', 'Robotics', 'VLSI']);
  assert.deepEqual(groups.map((g) => g.count), [2, 1, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(groups[0].years.map((g) => g.year), [1, 2, 3, 4]);
});
