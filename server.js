import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendAppearRequest } from './src/appearClient.js';
import { discoverAppearDevice } from './src/discovery.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');
const dataDir = path.join(__dirname, 'data');
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || '127.0.0.1';

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/api/health') {
      return sendJson(res, 200, { ok: true, app: 'appeartv-x20-local-ui' });
    }

    if (req.method === 'GET' && req.url === '/api/commands') {
      const commands = await readFile(path.join(dataDir, 'commands.json'), 'utf8');
      return send(res, 200, commands, 'application/json; charset=utf-8');
    }

    if (req.method === 'POST' && req.url === '/api/proxy') {
      const payload = await readJson(req);
      const result = await sendAppearRequest(payload.connection, payload.request);
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && req.url === '/api/discover') {
      const payload = await readJson(req);
      const commands = JSON.parse(await readFile(path.join(dataDir, 'commands.json'), 'utf8'));
      const result = await discoverAppearDevice(payload.connection, commands);
      return sendJson(res, 200, result);
    }

    if (req.method === 'GET') {
      return serveStatic(req, res);
    }

    sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || 'Request failed.',
      detail: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

server.listen(port, host, () => {
  console.log(`Appear X20 local UI running at http://${host}:${port}`);
});

async function serveStatic(req, res) {
  const requestPath = decodeURIComponent(new URL(req.url, `http://${host}:${port}`).pathname);
  const safePath = requestPath === '/' ? '/index.html' : requestPath;
  const resolved = path.normalize(path.join(publicDir, safePath));
  if (!resolved.startsWith(publicDir)) {
    return sendJson(res, 403, { error: 'Forbidden.' });
  }

  try {
    const content = await readFile(resolved);
    send(res, 200, content, mimeTypes[path.extname(resolved)] || 'application/octet-stream');
  } catch {
    sendJson(res, 404, { error: 'Not found.' });
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2_000_000) {
        reject(new Error('Request payload is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('Invalid JSON payload.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  send(res, statusCode, JSON.stringify(payload, null, 2), 'application/json; charset=utf-8');
}

function send(res, statusCode, body, contentType) {
  res.writeHead(statusCode, {
    'content-type': contentType,
    'cache-control': 'no-store'
  });
  res.end(body);
}
