// Stage 7 plan routes (guide §12.1): the submission gate and the alignment it checks.
const express = require('express');
const { requireAuth } = require('./auth');
const { HttpError, GUID_RE } = require('./data/repository');
const { AccessError } = require('./data/access');
const plans = require('./data/plans');

const router = express.Router();
router.use(requireAuth);

const wrap = fn => (req, res, next) => fn(req, res).catch(next);
const ctxOf = req => ({ oid: req.user.oid, employeeId: req.user.employeeId, isAdmin: req.user.isAdmin, capabilities: req.user.capabilities || [] });

router.param('id', (req, res, next, id) => (GUID_RE.test(id) ? next() : res.status(404).json({ error: 'Not found' })));

router.get('/:id/alignment', wrap(async (req, res) => {
  res.json(await plans.getAlignment(req.params.id, ctxOf(req)));
}));

router.post('/:id/submit', wrap(async (req, res) => {
  res.json(await plans.submitPlan(req.params.id, ctxOf(req)));
}));

router.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  if (err instanceof AccessError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = router;
