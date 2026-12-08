import { createHash, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export const READ_SCOPE = 'mnm:read';
export const MCP_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource';

function httpsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Expected an HTTPS URL without credentials, query, or fragment.');
  }
  return url;
}

function configureOAuth() {
  const issuer = process.env.MNM_MCP_OAUTH_ISSUER?.trim();
  const resource = process.env.MNM_MCP_OAUTH_RESOURCE?.trim();
  const jwks = process.env.MNM_MCP_OAUTH_JWKS_URL?.trim();
  if (!issuer && !resource && !jwks) return null;
  try {
    httpsUrl(issuer);
    const url = httpsUrl(resource);
    if (url.pathname !== '/api/mcp') throw new Error('The OAuth resource must point to /api/mcp.');
    return {
      issuer, resource: url.href,
      metadata: new URL(MCP_RESOURCE_METADATA_PATH + url.pathname, url).href,
      keys: createRemoteJWKSet(httpsUrl(jwks)),
    };
  } catch {
    console.error('MNM MCP OAuth disabled: configure the HTTPS issuer, /api/mcp resource, and JWKS URL.');
    return null;
  }
}

export const oauth = configureOAuth();
const secret = process.env.MNM_MCP_TOKEN;
const digest = value => createHash('sha256').update(value).digest();
const sharedKey = secret?.length >= 32 ? digest(secret) : null;

export const authEnabled = !!(oauth || sharedKey);

export async function verifyOAuthToken(token, { issuer, resource, keys }) {
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(token, keys, {
      algorithms: ['RS256'], issuer, audience: resource,
      requiredClaims: ['sub', 'iat', 'exp'],
    }));
  } catch {
    return 'invalid_token';
  }
  if (typeof claims.scope !== 'string' || !claims.scope.split(/\s+/).includes(READ_SCOPE)) {
    return 'insufficient_scope';
  }
  return null;
}

export async function authenticate(header) {
  const token = header?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return 'missing_token';
  if (sharedKey && timingSafeEqual(digest(token), sharedKey)) return null;
  return oauth ? verifyOAuthToken(token, oauth) : 'invalid_token';
}

export function authChallenge(error) {
  const fields = ['Bearer realm="Max Network Map"'];
  if (oauth) fields.push('resource_metadata="' + oauth.metadata + '"', 'scope="' + READ_SCOPE + '"');
  if (error !== 'missing_token') fields.push('error="' + error + '"');
  return fields.join(', ');
}
