// Usage: SQL_SERVER=... SQL_DATABASE=... node scripts/apply-sql.js sql/001_schema.sql [sql/002_app_role.sql ...]
// Runs as whoever DefaultAzureCredential resolves to (az login locally), which must be the Entra administrator.
const fs = require('fs');
const path = require('path');
const { sql, getPool, closePool } = require('../data/pool');

function splitBatches(script) {
  return script
    .split(/^\s*GO\s*;?\s*$/im)
    .map(b => b.trim())
    .filter(b => b && !/^(--[^\n]*\n?\s*)*$/.test(b));
}

async function main(files) {
  if (!files.length) throw new Error('Pass one or more .sql files');
  const pool = await getPool();
  for (const file of files) {
    const batches = splitBatches(fs.readFileSync(path.resolve(file), 'utf8'));
    console.log(`${file}: ${batches.length} batch(es)`);
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      for (const [i, batch] of batches.entries()) {
        try {
          await new sql.Request(tx).batch(batch);
        } catch (err) {
          err.message = `${file} batch ${i + 1}: ${err.message}`;
          throw err;
        }
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  }
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(() => console.log('Done'))
    .catch(err => { console.error(err.message); process.exitCode = 1; })
    .finally(closePool);
}

module.exports = { splitBatches };
