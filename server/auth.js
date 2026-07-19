const express = require('express');
const crypto  = require('crypto');
const jwt     = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { users } = require('./db');

const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || 'local-dev-secret-change-me';
const TOKEN_TTL  = '7d';

function hashPassword(plain) {
  return crypto.createHash('sha256').update(plain + JWT_SECRET).digest('hex');
}

function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, name: user.name, role: user.role }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

// POST /api/auth/register — create the first/any user
router.post('/register', (req, res) => {
  const { email, name, password } = req.body;
  if (!email || !name || !password) return res.status(400).json({ error: 'email, name and password required' });

  if (users.findByEmail(email)) return res.status(409).json({ error: 'Email already registered' });

  const id = uuidv4();
  users.create(id, email, name, hashPassword(password));
  const user = users.findById(id);
  const token = signToken(user);
  res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });

  const user = users.findByEmail(email);
  if (!user || user.password !== hashPassword(password)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = signToken(user);
  res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

// GET /api/auth/me — return current user from Bearer token
router.get('/me', requireAuth, (req, res) => {
  const user = users.findById(req.user.sub);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ id: user.id, email: user.email, name: user.name, role: user.role });
});

// POST /api/auth/logout — client-side only, but acknowledge it
router.post('/logout', (req, res) => res.json({ ok: true }));

// ── Middleware ──────────────────────────────────────────────────────────────

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token  = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No token' });

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = { router, requireAuth, hashPassword };
