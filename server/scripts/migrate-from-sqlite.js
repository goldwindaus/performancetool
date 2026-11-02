// Guide §7.2 / §7.6. Dry run by default: maps data.db and prints the report without connecting to SQL.
// Usage: node scripts/migrate-from-sqlite.js [path/to/data.db] [--execute]
//   --execute needs SQL_SERVER and SQL_DATABASE, and an empty target schema (001-003 applied).
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { mapLegacy } = require('../data/legacyMapping');

const LEGACY_TABLES = ['Employee', 'Project', 'FTEAllocation', 'FTEActual', 'PerformancePlan', 'Objective'];
const TARGET_ORDER = ['Employee', 'CostCentre', 'FteAllocation', 'FteActual', 'PerformancePlan', 'Objective', 'Feedback', 'EvaluationGrade'];

function readLegacy(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const legacy = {};
  for (const t of LEGACY_TABLES) {
    const exists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    legacy[t] = exists ? db.prepare(`SELECT id, data FROM ${t}`).all().map(r => ({ id: r.id, ...JSON.parse(r.data) })) : [];
  }
  db.close();
  return legacy;
}

function printReport({ rows, skipped, notes, sourceCounts }) {
  console.log('Source rows:', JSON.stringify(sourceCounts));
  console.log('Mapped rows:', JSON.stringify(Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length]))));
  console.log(`Skipped: ${skipped.length}`);
  skipped.forEach(s => console.log(`  - ${s.entity} ${s.id}: ${s.reason}`));
  console.log(`Notes: ${notes.length}`);
  notes.forEach(n => console.log(`  - ${n}`));
}

async function execute(rows) {
  const { sql, getPool, closePool } = require('../data/pool');
  const { appendAudit } = require('../data/audit');
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const table of TARGET_ORDER) {
      const existing = await new sql.Request(tx).query(`SELECT COUNT(*) AS n FROM dbo.${table}`);
      if (existing.recordset[0].n > 0) throw new Error(`dbo.${table} is not empty; migration runs against an empty schema only`);
    }
    // Line managers are set in a second pass so insert order within Employee does not matter.
    const insert = async (table, row) => {
      const request = new sql.Request(tx);
      const cols = Object.keys(row);
      cols.forEach((c, i) => request.input(`p${i}`, row[c]));
      await request.query(`INSERT INTO dbo.${table} (${cols.map(c => `[${c}]`).join(', ')}) VALUES (${cols.map((_, i) => `@p${i}`).join(', ')})`);
    };
    for (const table of TARGET_ORDER) {
      for (const row of rows[table]) {
        const r = { ...row };
        if (table === 'Employee') delete r.line_manager_id;
        if (r.created_at === null) delete r.created_at;
        else if (typeof r.created_at === 'string') r.created_at = new Date(r.created_at);
        await insert(table, r);
      }
    }
    for (const e of rows.Employee.filter(e => e.line_manager_id)) {
      await new sql.Request(tx)
        .input('id', sql.UniqueIdentifier, e.employee_id)
        .input('lm', sql.UniqueIdentifier, e.line_manager_id)
        .query('UPDATE dbo.Employee SET line_manager_id = @lm WHERE employee_id = @id');
    }
    const counts = {};
    for (const table of TARGET_ORDER) {
      const r = await new sql.Request(tx).query(`SELECT COUNT(*) AS n FROM dbo.${table}`);
      counts[table] = r.recordset[0].n;
      if (counts[table] !== rows[table].length) throw new Error(`dbo.${table}: inserted ${counts[table]}, expected ${rows[table].length}`);
    }
    await appendAudit(tx, {
      actor: { oid: 'migration:data.db' }, entityType: 'Migration', entityId: 'sqlite-to-azuresql',
      action: 'migrate', previous: null, next: counts,
    });
    await tx.commit();
    console.log('Committed. Target row counts:', JSON.stringify(counts));
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  } finally {
    await closePool();
  }
}

async function main(argv) {
  const doExecute = argv.includes('--execute');
  const dbPath = path.resolve(argv.find(a => !a.startsWith('--')) || path.join(__dirname, '..', 'data.db'));
  const report = mapLegacy(readLegacy(dbPath));
  printReport(report);
  if (!doExecute) {
    console.log('Dry run only. Re-run with --execute to write to SQL_SERVER/SQL_DATABASE.');
    return;
  }
  await execute(report.rows);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(err => { console.error(err.message); process.exitCode = 1; });
}
