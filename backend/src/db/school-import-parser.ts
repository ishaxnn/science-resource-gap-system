export type ParsedSchool = {
  name: string;
  district: string;
  type: 'GOVERNMENT' | 'AIDED' | 'PRIVATE';
  udise: string;
  strength: number;
  address: string;
};

const districtCodes: Record<string, string> = {
  Buldhana: '2704', Akola: '2705', Washim: '2706', Amravati: '2707', Wardha: '2708',
  Nagpur: '2709', Bhandara: '2710', Gondia: '2711', Gadchiroli: '2712',
  Chandrapur: '2713', Yavatmal: '2714',
};

export function parseSchoolRows(rows: readonly unknown[][]): ParsedSchool[] {
  let currentDistrict = '';
  const parsedSchools: ParsedSchool[] = [];
  let idCounter = 1;

  for (const row of rows) {
    if (!row || row.length === 0) continue;
    if (row.length === 1 && typeof row[0] === 'string' && !row[0].includes('/')) {
      currentDistrict = row[0].trim();
      continue;
    }
    if (row[0] === 'Date' || row[1] === 'School /College name') continue;

    const nameVal = row[1];
    const distVal = row[2] || currentDistrict;
    if (typeof nameVal !== 'string' || !nameVal.trim()) continue;

    const name = nameVal.trim().replace(/\s+/g, ' ');
    const district = String(distVal || currentDistrict || 'Wardha').trim();
    const districtCode = districtCodes[district] || '2799';
    const udise = `${districtCode}01${String(idCounter).padStart(5, '0')}`;
    const lowerName = name.toLowerCase();
    const type: ParsedSchool['type'] = lowerName.includes('public school') || lowerName.includes('convent') || lowerName.includes('english medium')
      ? 'PRIVATE'
      : lowerName.includes('college') || lowerName.includes('aided') || lowerName.includes('vidyalay') || lowerName.includes('shikshan') || lowerName.includes('mandal')
        ? 'AIDED'
        : 'GOVERNMENT';

    parsedSchools.push({ name, district, type, udise, strength: 320 + ((idCounter * 37) % 580), address: `${name}, ${district}, Maharashtra` });
    idCounter++;
  }

  return parsedSchools;
}
