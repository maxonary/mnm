import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';

const issuer = 'https://login.example.com/';
const resource = 'https://map.example.com/api/mcp';
const scope = 'mnm:read';
const sharedToken = 'local-test-shared-token-for-mcp-only';
process.env.BLOB_READ_WRITE_TOKEN = '';
process.env.MNM_MCP_TOKEN = sharedToken;
process.env.MNM_MCP_OAUTH_ISSUER = issuer;
process.env.MNM_MCP_OAUTH_RESOURCE = resource;
process.env.MNM_MCP_OAUTH_JWKS_URL = 'https://login.example.com/.well-known/jwks.json';

const { verifyOAuthToken } = await import('../api/_mcp-auth.js');
const { default: mcp } = await import('../api/mcp.js');
const { default: metadata, metadataPaths } = await import('../api/mcp-resource.js');

test('OAuth checks signature, issuer, audience, expiry and scope', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const other = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });
  const claims = { iss: issuer, aud: resource, sub: 'member', iat: 1700000000, exp: Math.floor(Date.now() / 1000) + 60, scope };
  const sign = (override, key = privateKey) => new SignJWT({ ...claims, ...override })
    .setProtectedHeader({ alg: 'RS256' }).sign(key);
  const verify = token => verifyOAuthToken(token, { issuer, resource, keys });

  assert.equal(await verify(await sign({ scope: 'openid mnm:read' })), null);
  assert.equal(await verify(await sign({}, other.privateKey)), 'invalid_token');
  assert.equal(await verify(await sign({ iss: 'https://other.example.com/' })), 'invalid_token');
  assert.equal(await verify(await sign({ aud: 'https://other.example.com/api/mcp' })), 'invalid_token');
  assert.equal(await verify(await sign({ exp: 1700000001 })), 'invalid_token');
  assert.equal(await verify(await sign({ exp: undefined })), 'invalid_token');
  assert.equal(await verify(await sign({ scope: 'mnm:read-extra' })), 'insufficient_scope');
});

test('ChatGPT discovery is public and the MCP endpoint still requires authentication', async () => {
  const server = createServer((req, res) => {
    res.status = code => { res.statusCode = code; return res; };
    return metadataPaths.includes(req.url) ? metadata(req, res) : mcp(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = 'http://127.0.0.1:' + server.address().port;
    for (const path of metadataPaths) {
      const response = await fetch(url + path);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        resource, resource_name: 'Max Network Map', authorization_servers: [issuer],
        scopes_supported: [scope], bearer_methods_supported: ['header'],
      });
    }

    const challenge = await fetch(url + '/api/mcp', { method: 'POST', headers: { Origin: 'https://chatgpt.com' } });
    assert.equal(challenge.status, 401);
    assert.match(challenge.headers.get('www-authenticate'), /resource_metadata="https:\/\/map\.example\.com\/\.well-known\/oauth-protected-resource\/api\/mcp"/);
    assert.match(challenge.headers.get('www-authenticate'), /scope="mnm:read"/);
    assert.equal((await fetch(url + '/api/mcp', { headers: { Origin: 'https://foreign.example.com' } })).status, 403);

    const legacy = await fetch(url + '/api/mcp', {
      method: 'POST', headers: {
        Authorization: 'Bearer ' + sharedToken, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(legacy.status, 200);
    const { result } = await legacy.json();
    assert.deepEqual(result.tools.map(tool => tool.name), ['list_maxes', 'search_maxes']);
    assert.ok(result.tools.every(tool => tool._meta.securitySchemes.some(entry => entry.scopes.includes(scope))));
  } finally {
    server.close();
    await once(server, 'close');
  }
});
