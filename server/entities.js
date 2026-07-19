const express = require('express');
const { entities } = require('./db');
const { requireAuth } = require('./auth');

const router = express.Router();

// All entity routes require auth
router.use(requireAuth);

// Build CRUD routes for each entity: GET /api/entities/:name, POST, PUT, DELETE, GET /:id
const ENTITIES = ['Employee', 'Project', 'FTEAllocation', 'FTEActual', 'PerformancePlan', 'Objective'];

ENTITIES.forEach(name => {
  const base = `/${name}`;
  const store = entities[name];

  // List all
  router.get(base, (req, res) => {
    res.json(store.list());
  });

  // Filter by query params — e.g. GET /filter?employee_id=123&year=2025
  router.get(`${base}/filter`, (req, res) => {
    const query = {};
    for (const [k, v] of Object.entries(req.query)) {
      // Coerce numeric strings so filter() comparisons work
      query[k] = isNaN(v) ? v : Number(v);
    }
    res.json(store.filter(query));
  });

  // Get single
  router.get(`${base}/:id`, (req, res) => {
    const item = store.get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  });

  // Create
  router.post(base, (req, res) => {
    const item = store.create(req.body);
    res.status(201).json(item);
  });

  // Bulk create — POST /bulk with an array body
  router.post(`${base}/bulk`, (req, res) => {
    if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Body must be an array' });
    const items = store.bulkCreate(req.body);
    res.status(201).json(items);
  });

  // Update
  router.put(`${base}/:id`, (req, res) => {
    const item = store.update(req.params.id, req.body);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  });

  // Delete
  router.delete(`${base}/:id`, (req, res) => {
    store.delete(req.params.id);
    res.json({ ok: true });
  });
});

module.exports = router;
