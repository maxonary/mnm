import { createHash, timingSafeEqual } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { json, publicMax, readAll } from './_store.js';

const digest = value => createHash('sha256').update(value).digest();
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const readOnly = { readOnlyHint: true, openWorldHint: false };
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
  }, roster);
  server.registerTool('search_maxes', {
    description: 'Search for people by partial name, city, country, or skill.',
    inputSchema: { query: z.string().trim().min(1).max(200), ...paging },
    annotations: readOnly,
  }, roster);
  return server;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.MNM_MCP_TOKEN;
  if (!secret || secret.length < 32) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return json(res, 404, { error: 'MCP is disabled.' });
  }
  if (req.headers.origin !== undefined) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return json(res, 403, { error: 'Use a server-side MCP client.' });
  }
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token || !timingSafeEqual(digest(token), digest(secret))) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('WWW-Authenticate', 'Bearer realm="Max Network Map"');
    return json(res, 401, { error: 'A valid MCP bearer token is required.' });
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
