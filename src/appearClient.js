import http from 'node:http';
import https from 'node:https';

const SAFE_HEADER_NAMES = new Set([
  'accept',
  'accept-encoding',
  'authorization',
  'content-type',
  'user-agent',
  'x-api-key',
  'x-auth-token'
]);

export function normalizeConnection(input = {}) {
  const protocol = input.protocol === 'http' ? 'http' : 'https';
  const rawHost = String(input.host || '').trim();
  if (!rawHost) {
    throw new Error('Device host is required.');
  }
  if (rawHost.includes('/') || rawHost.includes('\\')) {
    throw new Error('Device host must not include a path.');
  }

  const portValue = String(input.port || '').trim();
  const defaultPort = protocol === 'https' ? 443 : 80;
  const port = portValue ? Number(portValue) : defaultPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Device port must be between 1 and 65535.');
  }

  return {
    protocol,
    host: rawHost,
    port,
    basePath: normalizePath(input.basePath || ''),
    authType: input.authType || 'none',
    username: input.username || '',
    password: input.password || '',
    token: input.token || '',
    allowInsecureTls: Boolean(input.allowInsecureTls),
    timeoutMs: normalizeTimeout(input.timeoutMs)
  };
}

export function normalizeRequest(input = {}) {
  const method = String(input.method || 'GET').trim().toUpperCase();
  if (!/^[A-Z]+$/.test(method)) {
    throw new Error('Request method is invalid.');
  }

  return {
    method,
    path: normalizePath(input.path || '/'),
    query: normalizeQuery(input.query),
    headers: normalizeHeaders(input.headers),
    body: normalizeBody(input.body)
  };
}

export function buildTargetPath(basePath, requestPath, query) {
  const normalizedBase = normalizePath(basePath || '');
  const normalizedRequest = normalizePath(requestPath || '/');
  const combined =
    normalizedBase && normalizedBase !== '/'
      ? `${normalizedBase.replace(/\/$/, '')}/${normalizedRequest.replace(/^\//, '')}`
      : normalizedRequest;
  const queryString = new URLSearchParams(query || {}).toString();
  return queryString ? `${combined}?${queryString}` : combined;
}

export function buildAuthHeader(connection) {
  if (connection.authType === 'basic') {
    if (!connection.username) {
      throw new Error('Username is required for Basic authentication.');
    }
    const credentials = Buffer.from(`${connection.username}:${connection.password || ''}`).toString('base64');
    return `Basic ${credentials}`;
  }
  if (connection.authType === 'bearer') {
    if (!connection.token) {
      throw new Error('Token is required for bearer authentication.');
    }
    return `Bearer ${connection.token}`;
  }
  return undefined;
}

export async function sendAppearRequest(connectionInput, requestInput) {
  const connection = normalizeConnection(connectionInput);
  const request = normalizeRequest(requestInput);
  const targetPath = buildTargetPath(connection.basePath, request.path, request.query);
  const headers = {
    accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
    ...request.headers
  };
  const authHeader = buildAuthHeader(connection);
  if (authHeader) {
    headers.authorization = authHeader;
  }

  let bodyBuffer;
  if (request.body !== undefined && !['GET', 'HEAD'].includes(request.method)) {
    bodyBuffer = Buffer.from(request.body);
    if (!headers['content-type']) {
      headers['content-type'] = looksLikeJson(request.body) ? 'application/json' : 'text/plain';
    }
    headers['content-length'] = String(bodyBuffer.length);
  }

  const startedAt = Date.now();
  const result = await rawRequest({
    protocol: connection.protocol,
    hostname: connection.host,
    port: connection.port,
    path: targetPath,
    method: request.method,
    headers,
    rejectUnauthorized: !connection.allowInsecureTls,
    timeoutMs: connection.timeoutMs,
    bodyBuffer
  });

  return {
    ...result,
    request: {
      method: request.method,
      url: `${connection.protocol}://${connection.host}:${connection.port}${targetPath}`
    },
    durationMs: Date.now() - startedAt
  };
}

function rawRequest(options) {
  const transport = options.protocol === 'http' ? http : https;

  return new Promise((resolve, reject) => {
    const req = transport.request(
      {
        hostname: options.hostname,
        port: options.port,
        path: options.path,
        method: options.method,
        headers: options.headers,
        rejectUnauthorized: options.rejectUnauthorized,
        timeout: options.timeoutMs
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            statusText: res.statusMessage,
            headers: filterResponseHeaders(res.headers),
            body: parseBody(rawBody, res.headers['content-type']),
            rawBody
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${options.timeoutMs} ms.`));
    });
    req.on('error', reject);

    if (options.bodyBuffer) {
      req.write(options.bodyBuffer);
    }
    req.end();
  });
}

function normalizePath(path) {
  const value = String(path || '').trim();
  if (!value) {
    return '';
  }
  if (/^https?:\/\//i.test(value)) {
    throw new Error('Use only an API path here, not a full URL.');
  }
  return value.startsWith('/') ? value : `/${value}`;
}

function normalizeQuery(query) {
  if (!query) {
    return {};
  }
  if (typeof query === 'string') {
    return Object.fromEntries(new URLSearchParams(query.replace(/^\?/, '')));
  }
  if (typeof query === 'object' && !Array.isArray(query)) {
    return Object.fromEntries(
      Object.entries(query)
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([key, value]) => [key, String(value)])
    );
  }
  throw new Error('Query must be an object or query string.');
}

function normalizeHeaders(headers) {
  if (!headers) {
    return {};
  }
  if (typeof headers !== 'object' || Array.isArray(headers)) {
    throw new Error('Headers must be an object.');
  }
  const normalized = {};
  for (const [name, value] of Object.entries(headers)) {
    const cleanName = String(name).trim().toLowerCase();
    if (!SAFE_HEADER_NAMES.has(cleanName)) {
      continue;
    }
    if (value !== undefined && value !== null && value !== '') {
      normalized[cleanName] = String(value);
    }
  }
  return normalized;
}

function normalizeBody(body) {
  if (body === undefined || body === null || body === '') {
    return undefined;
  }
  if (typeof body === 'string') {
    return body;
  }
  return JSON.stringify(body);
}

function normalizeTimeout(timeoutMs) {
  const value = Number(timeoutMs || 15000);
  if (!Number.isFinite(value)) {
    return 15000;
  }
  return Math.min(Math.max(Math.trunc(value), 1000), 120000);
}

function filterResponseHeaders(headers) {
  const filtered = {};
  for (const [name, value] of Object.entries(headers)) {
    if (['content-type', 'etag', 'last-modified', 'server', 'www-authenticate'].includes(name)) {
      filtered[name] = value;
    }
  }
  return filtered;
}

function parseBody(rawBody, contentType = '') {
  if (!rawBody) {
    return null;
  }
  if (String(contentType).includes('application/json') || looksLikeJson(rawBody)) {
    try {
      return JSON.parse(rawBody);
    } catch {
      return rawBody;
    }
  }
  return rawBody;
}

function looksLikeJson(value) {
  const trimmed = String(value).trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}
