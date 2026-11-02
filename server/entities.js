const express = require('express');
const { requireAuth } = require('./auth');
const definitions = require('./data/definitions');
const { makeRepository, HttpError, GUID_RE } = require('./data/repository');
const feedback = require('./data/objectiveFeedback');
const referenceValues = require('./data/referenceValues');
const masterData = require('./data/masterData');
const { getPool } = require('./data/pool');

const router = express.Router();
router.use(requireAuth);

const repos = Object.fromEntries(Object.values(definitions).map(def => [def.name, makeRepository(def)]));

const wrap = fn => (req, res, next) => fn(req, res).catch(next);
const ctxOf = req => ({ oid: req.user.oid, employeeId: req.user.employeeId, isAdmin: req.user.isAdmin, capabilities: req.user.capabilities || [] });

// Registered before /:name so they are not swallowed by the generic entity routes.
router.post('/Objective/:id/feedback', wrap(async (req, res) => {
  res.status(201).json(await feedback.addFeedback(req.params.id, req.body || {}, ctxOf(req)));
}));

router.delete('/Objective/:id/feedback/:feedbackId', wrap(async (req, res) => {
  res.json(await feedback.removeFeedback(req.params.id, req.params.feedbackId, ctxOf(req)));
}));

router.put('/Objective/:id/grade', wrap(async (req, res) => {
  res.json(await feedback.setGrade(req.params.id, req.body || {}, ctxOf(req)));
}));

// Reference values have a composite key, so they sit outside the generic entity routes (guide §10.5).
router.get('/ReferenceValue', wrap(async (req, res) => {
  res.json(await referenceValues.list());
}));

router.post('/ReferenceValue', wrap(async (req, res) => {
  res.status(201).json(await referenceValues.create(req.body, ctxOf(req)));
}));

router.put('/ReferenceValue/:category/:code', wrap(async (req, res) => {
  const item = await referenceValues.update(req.params.category, req.params.code, req.body, ctxOf(req));
  if (!item) return res.status(404).json({ error: 'Not found' });
  res.json(item);
}));

router.param('name', (req, res, next, name) => {
  req.repo = repos[name];
  if (!req.repo) return res.status(404).json({ error: 'Unknown entity' });
  next();
});

router.get('/:name', wrap(async (req, res) => {
  res.json(await req.repo.list(ctxOf(req)));
}));

router.get('/:name/filter', wrap(async (req, res) => {
  res.json(await req.repo.filter(req.query, ctxOf(req)));
}));

// Master data history (guide §10.6): what each change replaced, read from AuditLog. Administrators only.
router.get('/:name/:id/history', wrap(async (req, res) => {
  if (!masterData.HISTORY_ENTITIES.includes(req.params.name)) throw new HttpError(404, 'No history view for this entity');
  // Holders of the matching capability (decision 32) see the history of what they maintain.
  const holder = { Employee: 'employee_records', Project: 'cost_centre_register' }[req.params.name];
  if (!req.user.isAdmin && !(holder && (req.user.capabilities || []).includes(holder))) {
    throw new HttpError(403, 'Only an administrator can view master data history');
  }
  if (!GUID_RE.test(req.params.id)) throw new HttpError(404, 'Not found');
  res.json(await masterData.history(await getPool(), req.params.name, req.params.id));
}));

router.get('/:name/:id', wrap(async (req, res) => {
  const item = await req.repo.get(req.params.id, ctxOf(req));
  if (!item) return res.status(404).json({ error: 'Not found' });
  res.json(item);
}));

router.post('/:name', wrap(async (req, res) => {
  res.status(201).json(await req.repo.create(req.body, ctxOf(req)));
}));

router.post('/:name/bulk', wrap(async (req, res) => {
  if (!Array.isArray(req.body)) throw new HttpError(400, 'Body must be an array');
  res.status(201).json(await req.repo.bulkCreate(req.body, ctxOf(req)));
}));

router.put('/:name/:id', wrap(async (req, res) => {
  const item = await req.repo.update(req.params.id, req.body, ctxOf(req));
  if (!item) return res.status(404).json({ error: 'Not found' });
  res.json(item);
}));

router.delete('/:name/:id', wrap(async (req, res) => {
  const result = await req.repo.remove(req.params.id, ctxOf(req));
  if (!result) return res.status(404).json({ error: 'Not found' });
  res.json(result);
}));

router.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = router;
