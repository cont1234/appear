import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAuthHeader,
  buildTargetPath,
  normalizeConnection,
  normalizeRequest
} from '../src/appearClient.js';

test('normalizes connection defaults for an https device', () => {
  assert.deepEqual(normalizeConnection({ host: '10.0.0.5' }), {
    protocol: 'https',
    host: '10.0.0.5',
    port: 443,
    basePath: '',
    authType: 'none',
    username: '',
    password: '',
    token: '',
    allowInsecureTls: false,
    timeoutMs: 15000
  });
});

test('rejects host values that include a path', () => {
  assert.throws(() => normalizeConnection({ host: '10.0.0.5/api' }), /must not include a path/);
});

test('combines base path, request path, and query values', () => {
  assert.equal(
    buildTargetPath('/api/v1', '/cards', { slot: 3, state: 'active' }),
    '/api/v1/cards?slot=3&state=active'
  );
});

test('rejects full URLs in request path', () => {
  assert.throws(() => normalizeRequest({ path: 'https://device.example/api' }), /not a full URL/);
});

test('keeps only supported outbound headers', () => {
  assert.deepEqual(
    normalizeRequest({
      headers: {
        Accept: 'application/json',
        Cookie: 'private',
        'X-API-Key': 'key'
      }
    }).headers,
    {
      accept: 'application/json',
      'x-api-key': 'key'
    }
  );
});

test('builds basic and bearer authorization headers', () => {
  assert.equal(
    buildAuthHeader({ authType: 'basic', username: 'api', password: 'secret' }),
    'Basic YXBpOnNlY3JldA=='
  );
  assert.equal(buildAuthHeader({ authType: 'bearer', token: 'abc123' }), 'Bearer abc123');
});
