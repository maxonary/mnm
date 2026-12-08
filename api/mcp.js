import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { json, publicMax, readAll } from './_store.js';
import { authenticate, authChallenge, authEnabled, oauth, READ_SCOPE } from './_mcp-auth.js';

const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const readOnly = { readOnlyHint: true, openWorldHint: false };
const toolMeta = oauth ? { securitySchemes: [{ type: 'oauth2', scopes: [READ_SCOPE] }] } : undefined;
const paging = {
  offset: z.number().int().min(0).optional().describe('Result offset, starting at 0.'),
  limit: z.number().int().min(1).max(100).optional().describe('Page size, defaults to 25.'),
};

async function roster({ query, offset = 0, limit = 25 }) {
  let pins;
  try {
    pins = await readAll();
  } catch {
    return { isError: true, content: [{ type: 'text', text: 'The roster is temporarily unavailable.' }] };
  }
  const terms = query ? normalize(query).split(/\s+/) : [];
  const matches = pins.map(pin => {
    const { name, city, country, skills, link } = publicMax(pin);
    return { name, city, country: country || '', skills: skills || [], ...(link ? { link } : {}) };
  }).filter(pin => {
    if (!terms.length) return true;
    const fields = normalize([pin.name, pin.city, pin.country, ...pin.skills].join(' '));
    return terms.every(term => fields.includes(term));
  });
  const page = {
    maxes: matches.slice(offset, offset + limit),
    total: matches.length,
    nextOffset: offset + limit < matches.length ? offset + limit : null,
  };
  return { structuredContent: page, content: [{ type: 'text', text: JSON.stringify(page) }] };
}

function createMcpServer() {
  const server = new McpServer({ name: 'max-network-map', version: '1.0.0' });
  server.registerTool('list_maxes', {
    description: 'List member profiles in Max Network Map.',
    inputSchema: paging,
    annotations: readOnly,
    _meta: toolMeta,
  }, roster);
  server.registerTool('search_maxes', {
    description: 'Search for people by partial name, city, country, or skill.',
    inputSchema: { query: z.string().trim().min(1).max(200), ...paging },
    annotations: readOnly,
    _meta: toolMeta,
  }, roster);
  return server;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authEnabled) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return json(res, 404, { error: 'MCP is disabled.' });
  }
  const origin = req.headers.origin;
  if (origin !== undefined && !(oauth && origin === 'https://chatgpt.com')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return json(res, 403, { error: 'Use a server-side MCP client.' });
  }
  const authError = await authenticate(req.headers.authorization);
  if (authError) {
    const insufficientScope = authError === 'insufficient_scope';
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('WWW-Authenticate', authChallenge(authError));
    return json(res, insufficientScope ? 403 : 401, { error: authError });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }

  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.once('close', () => { void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
