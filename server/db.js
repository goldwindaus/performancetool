// Uses Node 22.5+ built-in sqlite (node:sqlite) — no native compilation needed
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DB_PATH = path.join(__dirname, 'data.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

const ENTITIES = ['Employee', 'Project', 'FTEAllocation', 'FTEActual', 'PerformancePlan', 'Objective'];

ENTITIES.forEach(name => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${name} (
      id         TEXT PRIMARY KEY,
      data       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
});

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         TEXT PRIMARY KEY,
    email      TEXT UNIQUE NOT NULL,
    name       TEXT NOT NULL,
    password   TEXT NOT NULL,
    role       TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

function makeEntityStore(name) {
  const listStmt   = db.prepare(`SELECT id, data FROM ${name} ORDER BY created_at ASC`);
  const getStmt    = db.prepare(`SELECT id, data FROM ${name} WHERE id = ?`);
  const insertStmt = db.prepare(`INSERT INTO ${name} (id, data, created_at, updated_at) VALUES (?, ?, datetime('now'), datetime('now'))`);
  const updateStmt = db.prepare(`UPDATE ${name} SET data = ?, updated_at = datetime('now') WHERE id = ?`);
  const deleteStmt = db.prepare(`DELETE FROM ${name} WHERE id = ?`);

  function parse(row) {
    if (!row) return null;
    return { id: row.id, ...JSON.parse(row.data) };
  }

  const store = {
    list() { return listStmt.all().map(parse); },
    get(id) { return parse(getStmt.get(id)); },

    create(data) {
      const id = uuidv4();
      const { id: _drop, ...rest } = data;
      insertStmt.run(id, JSON.stringify(rest));
      return this.get(id);
    },

    update(id, data) {
      const existing = this.get(id);
      if (!existing) return null;
      const { id: _drop, ...rest } = data;
      const merged = { ...existing, ...rest };
      delete merged.id;
      updateStmt.run(JSON.stringify(merged), id);
      return this.get(id);
    },

    delete(id) { deleteStmt.run(id); return { id }; },

    filter(query) {
      return this.list().filter(row =>
        Object.entries(query).every(([k, v]) => row[k] == v)
      );
    },

    bulkCreate(items) {
      const created = [];
      // node:sqlite doesn't have a transaction helper, wrap manually
      db.exec('BEGIN');
      try {
        for (const item of items) created.push(this.create(item));
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return created;
    },
  };

  return store;
}

const entities = {};
ENTITIES.forEach(name => { entities[name] = makeEntityStore(name); });

const userStmts = {
  findByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  findById:    db.prepare('SELECT * FROM users WHERE id = ?'),
  insert:      db.prepare('INSERT INTO users (id, email, name, password, role) VALUES (?, ?, ?, ?, ?)'),
  list:        db.prepare('SELECT id, email, name, role, created_at FROM users'),
};

const users = {
  findByEmail: (email) => userStmts.findByEmail.get(email),
  findById:    (id)    => userStmts.findById.get(id),
  create:      (id, email, name, hashedPassword, role = 'user') =>
    userStmts.insert.run(id, email, name, hashedPassword, role),
  list:        ()      => userStmts.list.all(),
};

module.exports = { db, entities, users };
