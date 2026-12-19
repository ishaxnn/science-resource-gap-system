import path from 'path';
import bcrypt from 'bcryptjs';
import { readSheet } from 'read-excel-file/node';
import { pool } from './pool';
import { parseSchoolRows } from './school-import-parser';

export async function importExcelSchools() {
  console.log('🚀 Starting import of schools from Excel to Supabase...\n');

  const excelPath = path.resolve(process.cwd(), '../SoW_Scheduled_Complete.xlsx');
  const rows = await readSheet(excelPath, 'Sheet1');
  const parsedSchools = parseSchoolRows(rows);

  console.log(`📊 Found ${parsedSchools.length} schools in Excel.\n`);

  const importPassword = process.env.SCHOOL_IMPORT_PASSWORD;
  if (!importPassword || /replace-with/i.test(importPassword) || importPassword.length < 12 || !/[A-Za-z]/.test(importPassword) || !/[0-9]/.test(importPassword)) {
    throw new Error('Set SCHOOL_IMPORT_PASSWORD to a unique temporary password with at least 12 characters, including a letter and a digit.');
  }
  const passwordHash = await bcrypt.hash(importPassword, 12);
  let insertedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < parsedSchools.length; i++) {
    const s = parsedSchools[i];

    // Check if school already exists by name or UDISE
    const existing = await pool.query(
      'SELECT school_id FROM schools WHERE LOWER(school_name) = LOWER($1) OR udise_code = $2',
      [s.name, s.udise]
    );

    if (existing.rowCount && existing.rowCount > 0) {
      skippedCount++;
      continue;
    }

    // Create school official user
    const emailNum = String(i + 1).padStart(3, '0');
    const safeDist = s.district.toLowerCase().replace(/[^a-z0-9]/g, '');
    const userEmail = `school.${safeDist}${emailNum}@example.com`;

    let userId: string;
    const existingUser = await pool.query('SELECT user_id FROM users WHERE LOWER(email) = LOWER($1)', [userEmail]);

    if (existingUser.rowCount && existingUser.rowCount > 0) {
      userId = existingUser.rows[0].user_id;
    } else {
      const userRes = await pool.query(
        `INSERT INTO users(email, password_hash, role, full_name, phone)
         VALUES($1, $2, 'SCHOOL', $3, '+919876543210')
         RETURNING user_id`,
        [userEmail, passwordHash, `${s.name} Official`]
      );
      userId = userRes.rows[0].user_id;
    }

    // Insert school
    await pool.query(
      `INSERT INTO schools(
         user_id, school_name, udise_code, school_type,
         district, state, address, student_strength_total,
         verification_status
       )
       VALUES($1, $2, $3, $4, $5, 'Maharashtra', $6, $7, 'VERIFIED')`,
      [userId, s.name, s.udise, s.type, s.district, s.address, s.strength]
    );

    insertedCount++;
    if (insertedCount % 20 === 0 || insertedCount === parsedSchools.length) {
      console.log(`  ✓ Inserted ${insertedCount}/${parsedSchools.length} schools...`);
    }
  }

  console.log(`\n🎉 Import Complete!`);
  console.log(`  - Newly Inserted: ${insertedCount}`);
  console.log(`  - Existing/Skipped: ${skippedCount}`);
  console.log(`  - Total in Excel: ${parsedSchools.length}`);

  const totalInDb = await pool.query('SELECT COUNT(*) FROM schools');
  console.log(`  - Total Schools now in Supabase: ${totalInDb.rows[0].count}\n`);
}

if (require.main === module) {
  importExcelSchools()
    .then(() => pool.end())
    .catch(async (err) => {
      console.error('Import failed:', err);
      await pool.end();
      process.exitCode = 1;
    });
}
