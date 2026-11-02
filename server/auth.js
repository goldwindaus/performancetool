// Microsoft 365 sign-in (guide §8; SR-6, SR-7, SR-9, SR-10). The SPA signs in with MSAL and sends an
// Entra access token; every API request is verified here. No application-local account exists.
const express = require('express');
const { createRemoteJWKSet, jwtVerify } = require('jose');
const { sql, getPool } = require('./data/pool');

const SCOPE_NAME = 'access_as_user';
const ROLE_USER = 'EPMT.User';
const ROLE_ADMIN = 'EPMT.Admin';

function authConfigFromEnv(env = process.env) {
  if (!env.ENTRA_TENANT_ID || !env.ENTRA_CLIENT_ID) throw new Error('ENTRA_TENANT_ID and ENTRA_CLIENT_ID must be set');
  return { tenantId: env.ENTRA_TENANT_ID, clientId: env.ENTRA_CLIENT_ID };
}

// Pure apart from the key set: returns the signed-in identity or throws with an HTTP status.
function createTokenVerifier({ tenantId, clientId, jwks }) {
  const keys = jwks || createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));
  const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;
  return async function verify(token) {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keys, { issuer, audience: clientId, algorithms: ['RS256'], clockTolerance: 60 }));
    } catch {
      throw Object.assign(new Error('Invalid or expired token'), { status: 401 });
    }
    if (payload.tid !== tenantId) throw Object.assign(new Error('Token is from another tenant'), { status: 401 });
    const scopes = String(payload.scp || '').split(' ');
    if (!scopes.includes(SCOPE_NAME)) throw Object.assign(new Error('Token lacks the API scope'), { status: 401 });
    const roles = Array.isArray(payload.roles) ? payload.roles : [];
    if (!roles.includes(ROLE_USER) && !roles.includes(ROLE_ADMIN)) {
      throw Object.assign(new Error('You have not been given access to this application'), { status: 403 });
    }
    const email = String(payload.preferred_username || payload.upn || '').toLowerCase();
    if (!payload.oid || !email) throw Object.assign(new Error('Token lacks a user identity'), { status: 401 });
    return { oid: payload.oid, email, name: payload.name || email, isAdmin: roles.includes(ROLE_ADMIN), roles };
  };
}

async function employeeForEmail(email) {
  const pool = await getPool();
  const r = await pool.request()
    .input('email', sql.NVarChar(254), email)
    .query(`SELECT LOWER(CONVERT(NVARCHAR(36), e.employee_id)) AS id, e.full_name, e.status,
                   CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.Employee r WHERE r.line_manager_id = e.employee_id) THEN 1 ELSE 0 END AS BIT) AS is_line_manager,
                   CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.CostCentre c WHERE c.bo1_id = e.employee_id OR c.bo2_id = e.employee_id) THEN 1 ELSE 0 END AS BIT) AS is_budget_owner,
                   CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.vw_EmployeeActualApprover v WHERE v.approver_id = e.employee_id) THEN 1 ELSE 0 END AS BIT) AS is_department_head,
                   CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.EmployeeCapability k WHERE k.employee_id = e.employee_id AND k.capability = 'forecast_upload') THEN 1 ELSE 0 END AS BIT) AS can_upload_forecast,
                   CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.EmployeeCapability k WHERE k.employee_id = e.employee_id AND k.capability = 'month_end') THEN 1 ELSE 0 END AS BIT) AS can_run_month_end,
                   (SELECT STRING_AGG(k.capability, ',') FROM dbo.EmployeeCapability k WHERE k.employee_id = e.employee_id) AS capabilities
            FROM dbo.Employee e WHERE e.email = @email`);
  return r.recordset[0] || null;
}

let verifyToken = null;
function getVerifier() {
  if (!verifyToken) verifyToken = createTokenVerifier(authConfigFromEnv());
  return verifyToken;
}

// Lets tests and the smoke harness swap the verifier without touching the environment.
function setVerifier(fn) {
  verifyToken = fn;
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sign-in required' });
  try {
    const identity = await getVerifier()(token);
    const employee = await employeeForEmail(identity.email);
    // Delegated capabilities (decisions 26, 30, 32) travel with the request, like the role.
    const capabilities = employee?.status !== 'inactive' && employee?.capabilities ? employee.capabilities.split(',') : [];
    req.user = { ...identity, employeeId: employee?.id || null, employee, capabilities };
    next();
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

const router = express.Router();

// Public values the SPA needs to start MSAL; one build serves every environment.
router.get('/config', (req, res) => {
  const { tenantId, clientId } = authConfigFromEnv();
  res.json({ tenantId, clientId, scope: `api://${clientId}/${SCOPE_NAME}` });
});

router.get('/me', requireAuth, (req, res) => {
  const { oid, email, name, isAdmin, employee, capabilities } = req.user;
  res.json({
    id: oid, email, name, isAdmin, role: isAdmin ? 'admin' : 'user',
    employee: employee ? { id: employee.id, full_name: employee.full_name, status: employee.status } : null,
    isLineManager: !!employee?.is_line_manager,
    isBudgetOwner: !!employee?.is_budget_owner,
    // Approves monthly actuals: a Department Head, or the line manager of a head (decision 27).
    isDepartmentHead: !!employee?.is_department_head,
    canUploadForecast: isAdmin || !!employee?.can_upload_forecast,
    canRunMonthEnd: isAdmin || !!employee?.can_run_month_end,
    canMaintainCostCentres: isAdmin || capabilities.includes('cost_centre_register'),
    canMaintainEmployees: isAdmin || capabilities.includes('employee_records'),
    capabilities,
  });
});

module.exports = { router, requireAuth, createTokenVerifier, setVerifier, authConfigFromEnv, SCOPE_NAME, ROLE_USER, ROLE_ADMIN };
