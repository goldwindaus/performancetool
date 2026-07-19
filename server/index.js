const express = require('express');
const path    = require('path');
const cors    = require('cors');

const { router: authRouter } = require('./auth');
const entityRouter = require('./entities');
const llmRouter    = require('./llm');

const app  = express();
const PORT = process.env.PORT || 3001;

app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '4mb' }));

// ── API routes ──────────────────────────────────────────────────────────────
app.use('/api/auth',     authRouter);
app.use('/api/entities', entityRouter);
app.use('/api/llm',      llmRouter);

// Cleanup job: delete FTEActual records for employees that no longer exist
// Mirrors the Deno cleanupOrphanedActuals function — run on demand via POST
app.post('/api/admin/cleanup-orphaned-actuals', require('./auth').requireAuth, (req, res) => {
  const { entities } = require('./db');
  const employees = new Set(entities.Employee.list().map(e => e.id));
  const actuals   = entities.FTEActual.list();
  let deleted = 0;
  actuals.forEach(a => {
    if (!employees.has(a.employee_id)) {
      entities.FTEActual.delete(a.id);
      deleted++;
    }
  });
  res.json({ deleted });
});

// ── Serve built frontend in production ─────────────────────────────────────
const distPath = path.join(__dirname, '..', 'dist');
app.use(express.static(distPath));
app.get('*', (req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
  console.log(`  API: http://localhost:${PORT}/api`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log('  Note: ANTHROPIC_API_KEY not set — LLM feedback disabled');
  }
});
