import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseActions,
  extractCards,
  extractOpenApiActions,
  inferFeatures
} from '../src/discovery.js';

test('extracts runnable actions from an OpenAPI probe', () => {
  const actions = extractOpenApiActions([
    {
      ok: true,
      label: 'OpenAPI',
      path: '/openapi.json',
      body: {
        paths: {
          '/api/cards': {
            get: {
              summary: 'List cards',
              tags: ['chassis']
            }
          },
          '/api/outputs': {
            post: {
              summary: 'Create output',
              tags: ['outputs']
            }
          }
        }
      }
    }
  ]);

  assert.equal(actions.length, 2);
  assert.deepEqual(
    actions.map((action) => [action.method, action.path, action.risk]),
    [
      ['GET', '/api/cards', 'read'],
      ['POST', '/api/outputs', 'write']
    ]
  );
});

test('extracts card inventory from nested chassis data', () => {
  const cards = extractCards([
    {
      ok: true,
      path: '/api/cards',
      body: {
        cards: [
          {
            slot: 1,
            name: 'SWx IP Switch',
            serial: 'abc',
            software: '3.22',
            features: ['SRT', 'IP Gateway']
          },
          {
            slot: 2,
            name: 'ECx Decoder',
            firmware: '6.2'
          }
        ]
      }
    }
  ]);

  assert.equal(cards.length, 2);
  assert.equal(cards[0].apiFamily, 'IP Gateway / Firewall API');
  assert.equal(cards[1].type, 'Codec');
});

test('infers features and falls back to catalog actions without OpenAPI docs', () => {
  const catalog = [
    { id: 'prometheus-metrics', title: 'Metrics', category: 'Monitoring', method: 'GET', risk: 'read', path: '/metrics' },
    { id: 'ip-inputs', title: 'IP inputs', category: 'IP Networking', method: 'GET', risk: 'read', path: '' },
    { id: 'decoder-services', title: 'Decoder services', category: 'Codec', method: 'GET', risk: 'read', path: '' }
  ];
  const probes = [{ ok: true, kind: 'metrics', path: '/metrics', label: 'Prometheus metrics', preview: 'srt socket state' }];
  const cards = [{ name: 'SWx IP Switch', type: 'IP networking', apiFamily: 'IP Gateway API', features: ['SRT'] }];
  const features = inferFeatures({ probes, cards, actions: [], catalog });
  const actions = chooseActions({ catalog, openApiActions: [], features, probes });

  assert(features.some((feature) => feature.category === 'IP Networking'));
  assert(actions.some((action) => action.id === 'ip-inputs'));
  assert(actions.some((action) => action.id === 'prometheus-metrics'));
});
