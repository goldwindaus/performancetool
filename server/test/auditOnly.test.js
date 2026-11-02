// Guide §14.2 (C-7): no code path, administrative or not, can update or delete an AuditLog row. The
// database refuses it (DENY and trigger, checked by scripts/verify-schema.js); this checks the code never tries.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sources = [];
for (const dir of ['', 'data']) {
  for (const f of fs.readdirSync(path.join(ROOT, dir))) {
    if (f.endsWith('.js')) sources.push(path.join(dir, f));
  }
}
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('no server module updates or deletes AuditLog', () => {
  const offenders = sources.filter(f => /(UPDATE\s+(dbo\.)?AuditLog|DELETE\s+(FROM\s+)?(dbo\.)?AuditLog)/i.test(read(f)));
  assert.deepEqual(offenders, []);
});

test('only data/audit.js inserts into AuditLog', () => {
  const writers = sources.filter(f => /INSERT\s+INTO\s+(dbo\.)?AuditLog/i.test(read(f)));
  assert.deepEqual(writers, [path.join('data', 'audit.js')]);
});

test('every data module that writes a table also writes the audit log', () => {
  const writing = sources.filter(f => f.startsWith('data') && /(INSERT\s+INTO|UPDATE\s+dbo\.|UPDATE \$\{|DELETE\s+FROM)/i.test(read(f)));
  // definitions.js writes only inside onDelete, which repository.remove() audits.
  const silent = writing.filter(f => f !== path.join('data', 'audit.js') && f !== path.join('data', 'definitions.js')
    && !/appendAudit\(/.test(read(f)));
  assert.deepEqual(silent, []);
});

test('the audit report validates its filters (NFR-08)', () => {
  const { planAuditQuery } = require('../data/auditReport');
  const q = planAuditQuery({ entity_type: 'FTEActual', from: '2026-10-01', to: '2026-10-31', limit: '50' });
  assert.equal(q.limit, 50);
  assert.equal(q.where.length, 3);
  assert.throws(() => planAuditQuery({ from: '1 Oct' }), /from must be a date/);
  assert.throws(() => planAuditQuery({ limit: '5000' }), /limit must be/);
  assert.equal(planAuditQuery({}).limit, 200);
});
