import { MCP_RESOURCE_METADATA_PATH, READ_SCOPE, oauth } from './_mcp-auth.js';
import { json } from './_store.js';

export const metadataPaths = [MCP_RESOURCE_METADATA_PATH, MCP_RESOURCE_METADATA_PATH + '/api/mcp'];

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!oauth) return json(res, 404, { error: 'MCP OAuth is disabled.' });
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'Method not allowed' });
  }
  return json(res, 200, {
    resource: oauth.resource,
    resource_name: 'Max Network Map',
    authorization_servers: [oauth.issuer],
    scopes_supported: [READ_SCOPE],
    bearer_methods_supported: ['header'],
  });
}
