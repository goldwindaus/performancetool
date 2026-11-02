const sql = require('mssql');

const RESUME_WINDOW_MS = 90_000;
// 40613: database unavailable (serverless resume in progress); 40197/40501: service busy/reconfiguring.
const TRANSIENT_CODES = new Set(['ESOCKET', 'ETIMEOUT', 'ECONNCLOSED', 'ELOGIN']);
const TRANSIENT_NUMBERS = new Set([40613, 40197, 40501, 49918, 49919, 49920]);

function configFromEnv(env = process.env) {
  if (!env.SQL_SERVER || !env.SQL_DATABASE) {
    throw new Error('SQL_SERVER and SQL_DATABASE must be set');
  }
  return {
    server: env.SQL_SERVER,
    database: env.SQL_DATABASE,
    // Managed identity on App Service (AZURE_CLIENT_ID selects the user-assigned one); az CLI login locally.
    authentication: {
      type: 'azure-active-directory-default',
      options: env.AZURE_CLIENT_ID ? { clientId: env.AZURE_CLIENT_ID } : {},
    },
    options: { encrypt: true, trustServerCertificate: false },
    pool: { max: 10, min: 0, idleTimeoutMillis: 30_000 },
    connectionTimeout: 30_000,
    requestTimeout: 30_000,
  };
}

function isTransient(err) {
  if (!err) return false;
  if (TRANSIENT_CODES.has(err.code)) return true;
  const number = err.number ?? err.originalError?.info?.number;
  return TRANSIENT_NUMBERS.has(number);
}

async function connectWithRetry(config, { windowMs = RESUME_WINDOW_MS, sleep = ms => new Promise(r => setTimeout(r, ms)), connect } = {}) {
  const open = connect || (cfg => new sql.ConnectionPool(cfg).connect());
  const deadline = Date.now() + windowMs;
  let delay = 1_000;
  for (;;) {
    try {
      return await open(config);
    } catch (err) {
      if (!isTransient(err) || Date.now() + delay > deadline) throw err;
      await sleep(delay);
      delay = Math.min(delay * 2, 15_000);
    }
  }
}

let poolPromise = null;

function getPool() {
  if (!poolPromise) {
    poolPromise = connectWithRetry(configFromEnv()).catch(err => {
      poolPromise = null;
      throw err;
    });
  }
  return poolPromise;
}

async function closePool() {
  if (!poolPromise) return;
  const pool = await poolPromise.catch(() => null);
  poolPromise = null;
  if (pool) await pool.close();
}

module.exports = { sql, getPool, closePool, connectWithRetry, configFromEnv, isTransient };
