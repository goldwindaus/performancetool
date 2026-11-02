// Stage 6 workflow routes (guide §11): submission periods, the forecast upload and its capability.
// Monthly actuals themselves stay on /api/entities/FTEActual, where access.js enforces the window and approver.
const express = require('express');
const { requireAuth } = require('./auth');
const { HttpError, GUID_RE } = require('./data/repository');
const fte = require('./data/fteWorkflow');
const evaluation = require('./data/evaluation');
const { auditReport } = require('./data/auditReport');

const router = express.Router();
router.use(requireAuth);

const wrap = fn => (req, res, next) => fn(req, res).catch(next);
const ctxOf = req => ({ oid: req.user.oid, employeeId: req.user.employeeId, isAdmin: req.user.isAdmin, capabilities: req.user.capabilities || [] });

// §14, NFR-08: the administrator's audit log report.
router.get('/audit', wrap(async (req, res) => {
  res.json(await auditReport(req.query, ctxOf(req)));
}));

// Decision 29, §13: planned-versus-actual FTE split for one employee and year.
router.get('/split', wrap(async (req, res) => {
  res.json(await evaluation.getSplit(req.query, ctxOf(req)));
}));

router.get('/periods', wrap(async (req, res) => {
  res.json(await fte.listPeriods());
}));

router.get('/periods/:year/:month/actuals', wrap(async (req, res) => {
  res.json(await fte.monthActuals(req.params.year, req.params.month, ctxOf(req)));
}));

router.put('/periods/:year/:month', wrap(async (req, res) => {
  res.json(await fte.openPeriod(req.params.year, req.params.month, req.body || {}, ctxOf(req)));
}));

router.post('/actuals/submit-month', wrap(async (req, res) => {
  res.json(await fte.submitMonth(req.body || {}, ctxOf(req)));
}));

router.post('/forecast-upload', wrap(async (req, res) => {
  res.status(201).json(await fte.uploadForecast(req.body || {}, ctxOf(req)));
}));

router.put('/capabilities/:employeeId/:capability', wrap(async (req, res) => {
  if (!GUID_RE.test(req.params.employeeId)) throw new HttpError(404, 'Not found');
  res.json(await fte.setCapability(req.params.employeeId, req.params.capability, true, ctxOf(req)));
}));

router.delete('/capabilities/:employeeId/:capability', wrap(async (req, res) => {
  if (!GUID_RE.test(req.params.employeeId)) throw new HttpError(404, 'Not found');
  res.json(await fte.setCapability(req.params.employeeId, req.params.capability, false, ctxOf(req)));
}));

router.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  if (err instanceof fte.AccessError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = router;
