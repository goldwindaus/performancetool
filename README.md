# Performance & FTE Allocation Tool

A local web app for managing employee performance plans, FTE allocations, and monthly actuals.

## Stack

- **Frontend:** React 18, Vite, Tailwind CSS, shadcn/ui, TanStack Query
- **Backend:** Node.js (Express), SQLite via `node:sqlite` (built into Node 22.5+)
- **Auth:** JWT stored in localStorage
- **AI feedback:** Anthropic API (optional — app works without it)

## Prerequisites

- Node.js 22.5 or later (for `node:sqlite`)

## Setup

**1. Install frontend dependencies**

```bash
npm install
```

**2. Install backend dependencies**

```bash
cd server
npm install
```

**3. Configure the backend**

```bash
cd server
copy .env.example .env
```

Edit `server/.env` — at minimum change `JWT_SECRET` to a random string. Optionally add an `ANTHROPIC_API_KEY` to enable AI-powered feedback on performance objectives.

## Running locally (development)

Open two terminals:

**Terminal 1 — backend API server**
```bash
cd server
npm run dev        # auto-restarts on file changes
```

**Terminal 2 — frontend dev server**
```bash
npm run dev
```

Open http://localhost:5173

The frontend proxies all `/api` requests to the backend at `http://localhost:3001`.

## Running in production (single process)

```bash
npm run build      # builds frontend to dist/
npm run server     # serves dist/ + API on http://localhost:3001
```

Open http://localhost:3001

## First login

Register your first account at the login screen, or add users directly:

```bash
cd server
node -e "
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { users } = require('./db');
const secret = process.env.JWT_SECRET || 'local-dev-secret-change-me';
const hash = p => crypto.createHash('sha256').update(p + secret).digest('hex');
users.create(uuidv4(), 'you@example.com', 'Your Name', hash('yourpassword'));
console.log('User created');
"
```

## Data

The SQLite database lives at `server/data.db`. Back this file up regularly to preserve your data. The `-shm` and `-wal` companion files are normal SQLite WAL-mode artefacts.

## Project structure

```
├── src/                  React frontend
│   ├── api/
│   │   └── apiClient.js      API client (calls local server)
│   ├── lib/              Auth context, query client, utilities
│   ├── pages/            Dashboard, Employees, Projects, FTE*, Performance*
│   ├── components/       UI components
│   └── hooks/            useSmartFieldFeedback (LLM-backed)
├── server/               Express backend
│   ├── index.js          Entry point
│   ├── auth.js           Register / login / JWT middleware
│   ├── entities.js       CRUD routes for all 6 entity types
│   ├── llm.js            Anthropic API proxy
│   ├── db.js             SQLite document store
│   └── data.db           Live database (created on first run)
├── vite.config.js
└── package.json
```

## Environment variables (server/.env)

| Variable | Required | Description |
|---|---|---|
| `JWT_SECRET` | Yes | Secret used to sign tokens — change from the default |
| `PORT` | No | API server port (default `3001`) |
| `ANTHROPIC_API_KEY` | No | Enables AI feedback on performance objective fields |
"# performancetool" 
