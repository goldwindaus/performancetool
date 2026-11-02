const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } = require('jose');
const { createTokenVerifier } = require('../auth');

const TENANT = '7cf6e733-9c1b-4227-8ce0-435b64b25613';
const CLIENT = '11111111-2222-4333-8444-555555555555';
const ISSUER = `https://login.microsoftonline.com/${TENANT}/v2.0`;

let keys;
let verify;

test.before(async () => {
  keys = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256' };
  verify = createTokenVerifier({ tenantId: TENANT, clientId: CLIENT, jwks: createLocalJWKSet({ keys: [jwk] }) });
});

function claims(overrides = {}) {
  return {
    tid: TENANT, oid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', preferred_username: 'Jane.Smith@goldwindaustralia.com',
    name: 'Jane Smith', scp: 'access_as_user', roles: ['EPMT.User'], ...overrides,
  };
}

async function sign(payload, { issuer = ISSUER, audience = CLIENT, expiresIn = '10m', key, alg = 'RS256' } = {}) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg, kid: 'k1' })
    .setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime(expiresIn)
    .sign(key || keys.privateKey);
}

const rejectsWith = (status, pattern) => err => err.status === status && pattern.test(err.message);

test('a valid token yields the identity with a lower-cased email', async () => {
  const user = await verify(await sign(claims()));
  assert.deepEqual(user, {
    oid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', email: 'jane.smith@goldwindaustralia.com', name: 'Jane Smith',
    isAdmin: false, roles: ['EPMT.User'],
  });
});

test('the admin role is recognised', async () => {
  const user = await verify(await sign(claims({ roles: ['EPMT.Admin'] })));
  assert.equal(user.isAdmin, true);
});

test('a token with no application role is refused with 403 (no self-registration, SR-10)', async () => {
  await assert.rejects(verify(await sign(claims({ roles: undefined }))), rejectsWith(403, /not been given access/));
  await assert.rejects(verify(await sign(claims({ roles: ['Some.Other'] }))), rejectsWith(403, /not been given access/));
});

test('a token for another API is refused', async () => {
  await assert.rejects(verify(await sign(claims(), { audience: '00000003-0000-0000-c000-000000000000' })), rejectsWith(401, /Invalid/));
});

test('a token from another issuer or tenant is refused', async () => {
  await assert.rejects(verify(await sign(claims(), { issuer: 'https://login.microsoftonline.com/common/v2.0' })), rejectsWith(401, /Invalid/));
  await assert.rejects(verify(await sign(claims({ tid: '99999999-9999-4999-8999-999999999999' }))), rejectsWith(401, /another tenant/));
});

test('an expired token is refused', async () => {
  const past = Math.floor(Date.now() / 1000) - 3600;
  await assert.rejects(verify(await sign(claims(), { expiresIn: past })), rejectsWith(401, /Invalid/));
});

test('a token without the API scope is refused', async () => {
  await assert.rejects(verify(await sign(claims({ scp: 'User.Read' }))), rejectsWith(401, /scope/));
});

test('a token signed by an unknown key is refused', async () => {
  const other = await generateKeyPair('RS256');
  await assert.rejects(verify(await sign(claims(), { key: other.privateKey })), rejectsWith(401, /Invalid/));
});

test('a token lacking a user identity is refused', async () => {
  await assert.rejects(verify(await sign(claims({ preferred_username: undefined }))), rejectsWith(401, /identity/));
});
