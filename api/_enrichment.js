import { lookup } from 'node:dns/promises';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { parse } from 'parse5';
import { clean, cleanLink } from './_store.js';

const MAX_PAGE_BYTES = 256 * 1024;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const globalV6 = ipaddr.parse('2000::');

function publicPage(value) {
  const url = new URL(value);
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port
    || !hostname.includes('.') || isIP(hostname)) throw new Error('Public web address required');
  // Query parameters and fragments can include tracking or private data.
  url.search = '';
  url.hash = '';
  return url;
}

function isPublicAddress(address) {
  const ip = ipaddr.process(address);
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(globalV6, 3));
}

function publicLookup(hostname, options, callback) {
  // Validate the exact DNS answers used by the socket, including on redirects.
  lookup(hostname, { all: true }).then(addresses => {
    if (!addresses.length || addresses.some(entry => !isPublicAddress(entry.address))) {
      return callback(new Error('Public web address required'));
    }
    if (options.all) return callback(null, addresses);
    const { address, family } = addresses[0];
    callback(null, address, family);
  }, callback);
}

function requestPage(url, signal) {
  const get = url.protocol === 'https:' ? httpsGet : httpGet;
  return new Promise((resolve, reject) => {
    get(url, {
      agent: false, lookup: publicLookup, signal,
      headers: { Accept: 'text/html, application/xhtml+xml', 'User-Agent': 'MaxNetworkMap/1.0' },
    }, resolve).once('error', reject);
  });
}

async function loadPage(url, signal, redirects = 0) {
  const response = await requestPage(url, signal);
  try {
    if (REDIRECTS.has(response.statusCode) && response.headers.location && redirects < 3) {
      return loadPage(publicPage(new URL(response.headers.location, url)), signal, redirects + 1);
    }
    if (response.statusCode !== 200 || !/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(response.headers['content-type'] || '')) {
      throw new Error('No public HTML page available');
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > MAX_PAGE_BYTES) throw new Error('Page is too large');
      chunks.push(chunk);
    }
    return { html: Buffer.concat(chunks).toString('utf8'), source: url.href };
  } finally {
    response.destroy();
  }
}

function findPerson(json) {
  const candidates = [json];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    if (Array.isArray(candidate)) {
      for (const entry of candidate) candidates.push(entry);
      continue;
    }
    const types = [candidate['@type']].flat();
    if (types.some(type => typeof type === 'string' && /(?:^|\/)Person$/.test(type))) return candidate;
    candidates.push(candidate.mainEntity, candidate['@graph']);
  }
}

export function extractProfile(html) {
  const metadata = new Map();
  let person;
  const nodes = [parse(html)];
  for (const node of nodes) {
    for (const child of node.childNodes || []) nodes.push(child);
    if (node.tagName !== 'meta' && node.tagName !== 'script') continue;
    const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    if (node.tagName === 'meta' && node.parentNode?.tagName === 'head') {
      const key = (attrs.name || attrs.property || '').toLowerCase();
      if (attrs.content && !metadata.has(key)) metadata.set(key, attrs.content);
    } else if (node.tagName === 'script' && attrs.type?.toLowerCase() === 'application/ld+json' && !person) {
      try { person = findPerson(JSON.parse(node.childNodes?.[0]?.value || '')); } catch { /* Skip invalid JSON-LD. */ }
    }
  }

  const description = [person?.description, metadata.get('og:description'), metadata.get('description'), metadata.get('twitter:description')]
    .find(value => typeof value === 'string' && value.trim());
  const skills = new Map();
  const keywords = (metadata.get('keywords') || '').split(',');
  for (const entry of [...[person?.knowsAbout].flat(), ...keywords]) {
    const value = typeof entry === 'string' ? entry : entry?.name;
    if (typeof value !== 'string') continue;
    const skill = clean(value.replaceAll(',', ' '), 32);
    if (skill && !skills.has(skill.toLowerCase())) skills.set(skill.toLowerCase(), skill);
    if (skills.size === 6) break;
  }
  return { bio: clean(description, 240), skills: [...skills.values()] };
}

export async function suggestProfile(value) {
  const link = cleanLink(value);
  if (!link) throw new Error('Public web address required');
  const { html, source } = await loadPage(publicPage(link), AbortSignal.timeout(7000));
  return { source, ...extractProfile(html) };
}
