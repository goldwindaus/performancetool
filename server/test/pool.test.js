const test = require('node:test');
const assert = require('node:assert/strict');
const { connectWithRetry, isTransient, configFromEnv } = require('../data/pool');
const { splitBatches } = require('../scripts/apply-sql');

test('isTransient recognises a paused serverless database and socket errors', () => {
  assert.equal(isTransient({ number: 40613 }), true);
  assert.equal(isTransient({ originalError: { info: { number: 40613 } } }), true);
  assert.equal(isTransient({ code: 'ESOCKET' }), true);
  assert.equal(isTransient({ number: 18456 }), false);
});

test('connectWithRetry retries transient failures until the database resumes', async () => {
  let calls = 0;
  const pool = await connectWithRetry({}, {
    sleep: async () => {},
    connect: async () => { calls++; if (calls < 3) throw Object.assign(new Error('paused'), { number: 40613 }); return 'pool'; },
  });
  assert.equal(pool, 'pool');
  assert.equal(calls, 3);
});

test('connectWithRetry does not retry a non-transient failure', async () => {
  let calls = 0;
  await assert.rejects(connectWithRetry({}, {
    sleep: async () => {},
    connect: async () => { calls++; throw Object.assign(new Error('login failed'), { number: 18456 }); },
  }), /login failed/);
  assert.equal(calls, 1);
});

test('connectWithRetry gives up once the resume window is spent', async () => {
  await assert.rejects(connectWithRetry({}, {
    windowMs: 0,
    sleep: async () => {},
    connect: async () => { throw Object.assign(new Error('still paused'), { number: 40613 }); },
  }), /still paused/);
});

test('configFromEnv requires the server and database and uses Entra authentication', () => {
  assert.throws(() => configFromEnv({}), /SQL_SERVER/);
  const cfg = configFromEnv({ SQL_SERVER: 's', SQL_DATABASE: 'd', AZURE_CLIENT_ID: 'c' });
  assert.equal(cfg.authentication.type, 'azure-active-directory-default');
  assert.equal(cfg.authentication.options.clientId, 'c');
  assert.equal(cfg.options.encrypt, true);
});

test('splitBatches splits on GO lines only', () => {
  const batches = splitBatches('CREATE TABLE a (x INT);\nGO\n-- only a comment\nGO\nCREATE VIEW v AS SELECT 1 AS GOAL;\ngo\n');
  assert.deepEqual(batches, ['CREATE TABLE a (x INT);', 'CREATE VIEW v AS SELECT 1 AS GOAL;']);
});
