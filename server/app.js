const express = require('express');
const path    = require('path');

const { router: authRouter } = require('./auth');
const entityRouter = require('./entities');
const fteRouter    = require('./fte');
const planRouter   = require('./plans');
const llmRouter    = require('./llm');

const app = express();

// The SPA is served from this same origin (and through the Vite proxy in local dev), so no CORS is enabled.
app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));

app.use('/api/auth',     authRouter);
app.use('/api/entities', entityRouter);
app.use('/api/fte',      fteRouter);
app.use('/api/plans',    planRouter);
app.use('/api/llm',      llmRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const distPath = path.join(__dirname, '..', 'dist');
app.use(express.static(distPath));
app.get('*', (req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
