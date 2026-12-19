const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSchoolRows } = require('../../dist/db/school-import-parser');

test('school parser carries district headers, classifies names, and generates unique 11 digit codes', () => {
  const schools = parseSchoolRows([
    ['Date', 'School /College name', 'District'],
    ['Nagpur'],
    ['2026-01-01', '  Zilla   Parishad School  ', null],
    ['2026-01-02', 'English Medium Public School', null],
    ['2026-01-03', 'Aided Science College', 'Akola'],
  ]);

  assert.equal(schools.length, 3);
  assert.equal(schools[0].name, 'Zilla Parishad School');
  assert.equal(schools[0].district, 'Nagpur');
  assert.equal(schools[0].type, 'GOVERNMENT');
  assert.equal(schools[1].type, 'PRIVATE');
  assert.equal(schools[2].district, 'Akola');
  assert.equal(schools[2].type, 'AIDED');
  assert.equal(new Set(schools.map((school) => school.udise)).size, 3);
  assert.ok(schools.every((school) => /^\d{11}$/.test(school.udise)));
});

test('school parser skips blanks and falls back for unrecognized districts', () => {
  const schools = parseSchoolRows([[], [null, '', 'Unknown'], ['Unknown'], [null, 'A Local School', null]]);
  assert.equal(schools.length, 1);
  assert.equal(schools[0].district, 'Unknown');
  assert.match(schools[0].udise, /^279901\d{5}$/);
});
