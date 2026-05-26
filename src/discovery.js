import { sendAppearRequest } from './appearClient.js';

export const DISCOVERY_ENDPOINTS = [
  { path: '/metrics', label: 'Prometheus metrics', kind: 'metrics' },
  { path: '/openapi.json', label: 'OpenAPI document', kind: 'openapi' },
  { path: '/swagger.json', label: 'Swagger document', kind: 'openapi' },
  { path: '/api-docs', label: 'API docs', kind: 'openapi' },
  { path: '/api', label: 'API root', kind: 'api-root' },
  { path: '/api/v1', label: 'API v1 root', kind: 'api-root' },
  { path: '/api/v2', label: 'API v2 root', kind: 'api-root' },
  { path: '/mmi', label: 'MMI root', kind: 'api-root' },
  { path: '/mmi/api', label: 'MMI API root', kind: 'api-root' },
  { path: '/mmi/api/cards', label: 'MMI cards', kind: 'cards' },
  { path: '/api/cards', label: 'API cards', kind: 'cards' },
  { path: '/api/modules', label: 'API modules', kind: 'cards' },
  { path: '/modules', label: 'Modules', kind: 'cards' },
  { path: '/cards', label: 'Cards', kind: 'cards' },
  { path: '/alarms', label: 'Alarms', kind: 'alarms' },
  { path: '/api/alarms', label: 'API alarms', kind: 'alarms' }
];

const FEATURE_RULES = [
  {
    id: 'monitoring',
    title: 'Monitoring and alarms',
    category: 'Monitoring',
    terms: ['alarm', 'metric', 'status', 'health', 'prometheus']
  },
  {
    id: 'chassis',
    title: 'Chassis inventory',
    category: 'Chassis',
    terms: ['card', 'module', 'slot', 'firmware', 'license', 'mmi', 'chassis']
  },
  {
    id: 'ip-networking',
    title: 'IP inputs, outputs, and ports',
    category: 'IP Networking',
    terms: ['ip', 'gateway', 'firewall', 'input', 'output', 'port', 'interface', 'multicast', 'srt', 'swx']
  },
  {
    id: 'srt',
    title: 'SRT contribution/distribution',
    category: 'SRT',
    terms: ['srt']
  },
  {
    id: 'codec',
    title: 'Encoder and decoder services',
    category: 'Codec',
    terms: ['encoder', 'decoder', 'codec', 'ecx', 'xger', 'video', 'audio', 'vanc']
  },
  {
    id: 'satellite',
    title: 'Satellite S2X demod/mod',
    category: 'Satellite',
    terms: ['s2x', 'sat', 'demod', 'modulator', 'lnb', 'srx', 'smx', 'symbol']
  },
  {
    id: 'baseband',
    title: 'ASI/SDI baseband I/O',
    category: 'Baseband I/O',
    terms: ['asi', 'sdi', 'six']
  },
  {
    id: 'conditional-access',
    title: 'Scrambling and descrambling',
    category: 'Conditional Access',
    terms: ['scrambl', 'descrambl', 'conditional', 'cax', 'dsx', 'biss']
  }
];

export async function discoverAppearDevice(connectionInput, catalog = []) {
  const connection = {
    ...connectionInput,
    timeoutMs: Math.min(Number(connectionInput?.timeoutMs || 5000), 7000)
  };
  const probes = [];

  for (const endpoint of DISCOVERY_ENDPOINTS) {
    probes.push(await probeEndpoint(connection, endpoint));
  }

  const reachable = probes.filter((probe) => probe.ok);
  const authRequired = probes.some((probe) => [401, 403].includes(probe.status));
  const openApiActions = extractOpenApiActions(reachable);
  const cards = extractCards(reachable);
  const features = inferFeatures({ probes: reachable, cards, actions: openApiActions, catalog });
  const actions = chooseActions({ catalog, openApiActions, features, probes: reachable });

  return {
    ok: reachable.length > 0,
    authRequired,
    summary: summarizeDiscovery({ reachable, cards, features, actions, authRequired }),
    probes,
    cards,
    features,
    actions,
    nextSteps: buildNextSteps({ reachable, cards, actions, authRequired })
  };
}

export async function probeEndpoint(connection, endpoint) {
  try {
    const result = await sendAppearRequest(connection, {
      method: 'GET',
      path: endpoint.path
    });
    return {
      ...endpoint,
      ok: result.ok,
      status: result.status,
      statusText: result.statusText,
      contentType: result.headers?.['content-type'] || '',
      durationMs: result.durationMs,
      body: result.body,
      preview: previewBody(result.body ?? result.rawBody)
    };
  } catch (error) {
    return {
      ...endpoint,
      ok: false,
      error: error.message
    };
  }
}

export function extractOpenApiActions(probes) {
  const actions = [];
  for (const probe of probes) {
    const paths = probe.body?.paths;
    if (!paths || typeof paths !== 'object') {
      continue;
    }
    for (const [path, operations] of Object.entries(paths)) {
      for (const [method, operation] of Object.entries(operations || {})) {
        const upperMethod = method.toUpperCase();
        if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(upperMethod)) {
          continue;
        }
        const title = operation.summary || operation.operationId || `${upperMethod} ${path}`;
        actions.push({
          id: `discovered:${upperMethod}:${path}`,
          title,
          category: inferCategory(`${title} ${path} ${(operation.tags || []).join(' ')}`),
          apiFamily: probe.label,
          method: upperMethod,
          path,
          risk: ['GET', 'HEAD'].includes(upperMethod) ? 'read' : 'write',
          description: operation.description || `Discovered from ${probe.path}.`,
          useWhen: 'Available from the API documentation exposed by this device.',
          tags: operation.tags || [],
          source: probe.path,
          score: scoreAction(`${title} ${path}`, upperMethod)
        });
      }
    }
  }
  return actions;
}

export function extractCards(probes) {
  const cards = new Map();
  for (const probe of probes) {
    for (const candidate of findCardLikeObjects(probe.body)) {
      const normalized = normalizeCard(candidate, probe.path);
      if (!normalized) {
        continue;
      }
      cards.set(normalized.id, normalized);
    }
  }
  return [...cards.values()].sort((a, b) => numericSort(a.slot, b.slot) || a.name.localeCompare(b.name));
}

export function inferFeatures({ probes = [], cards = [], actions = [] }) {
  const text = [
    ...probes.flatMap((probe) => [probe.path, probe.label, probe.kind, probe.preview]),
    ...cards.flatMap((card) => [card.name, card.type, card.hardware, card.software, card.features.join(' '), card.apiFamily]),
    ...actions.flatMap((action) => [action.title, action.category, action.path, action.tags?.join(' ')])
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const features = [];
  for (const rule of FEATURE_RULES) {
    const matches = rule.terms.filter((term) => text.includes(term));
    if (matches.length > 0) {
      features.push({
        id: rule.id,
        title: rule.title,
        category: rule.category,
        confidence: matches.length,
        evidence: matches.slice(0, 5)
      });
    }
  }

  if (probes.some((probe) => probe.kind === 'metrics' && probe.ok)) {
    upsertFeature(features, {
      id: 'metrics',
      title: 'Prometheus metrics',
      category: 'Monitoring',
      confidence: 5,
      evidence: ['/metrics']
    });
  }

  return features.sort((a, b) => b.confidence - a.confidence || a.title.localeCompare(b.title));
}

export function chooseActions({ catalog = [], openApiActions = [], features = [], probes = [] }) {
  if (openApiActions.length > 0) {
    return dedupeActions(openApiActions).sort((a, b) => (b.score || 0) - (a.score || 0));
  }

  const reachableKinds = new Set(probes.map((probe) => probe.kind));
  const featureCategories = new Set(features.map((feature) => feature.category));
  const selected = catalog.filter(
    (command) =>
      featureCategories.has(command.category) ||
      (reachableKinds.has('metrics') && command.id === 'prometheus-metrics') ||
      (reachableKinds.has('cards') && command.category === 'Chassis') ||
      (reachableKinds.has('alarms') && command.category === 'Monitoring')
  );

  return dedupeActions(selected.length > 0 ? selected : catalog.filter((command) => command.risk === 'read')).slice(0, 30);
}

function summarizeDiscovery({ reachable, cards, features, actions, authRequired }) {
  if (!reachable.length && authRequired) {
    return 'The device responded but requires authentication. Enter credentials and run discovery again.';
  }
  if (!reachable.length) {
    return 'No common x20 API endpoints responded. Check protocol, port, IP address, and laptop network access.';
  }
  return [
    `Reached ${reachable.length} endpoint${reachable.length === 1 ? '' : 's'}.`,
    `Detected ${cards.length} card${cards.length === 1 ? '' : 's'}.`,
    `Identified ${features.length} feature area${features.length === 1 ? '' : 's'}.`,
    `Prepared ${actions.length} available action${actions.length === 1 ? '' : 's'}.`
  ].join(' ');
}

function buildNextSteps({ reachable, cards, actions, authRequired }) {
  const steps = [];
  if (authRequired) {
    steps.push('The x20 returned an authentication response. Add API credentials and discover again for full results.');
  }
  if (!reachable.length) {
    steps.push('Try switching between HTTPS and HTTP, confirm the management port, and enable self-signed TLS if needed.');
  }
  if (reachable.length && !cards.length) {
    steps.push('Discovery reached the device but did not find card inventory on common paths; available actions are inferred from reachable APIs.');
  }
  if (reachable.length && !actions.some((action) => action.path)) {
    steps.push('Import Appear-supplied API documentation if the chassis does not expose OpenAPI/Swagger paths directly.');
  }
  return steps;
}

function findCardLikeObjects(value, found = []) {
  if (!value || typeof value !== 'object') {
    return found;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      findCardLikeObjects(item, found);
    }
    return found;
  }

  const keys = Object.keys(value).map((key) => key.toLowerCase());
  const keyText = keys.join(' ');
  const hasCardShape =
    keys.includes('slot') ||
    keys.includes('card') ||
    keys.includes('module') ||
    keys.includes('serial') ||
    (keyText.includes('hardware') && keyText.includes('software'));

  if (hasCardShape && Object.keys(value).length <= 40) {
    found.push(value);
  }

  for (const child of Object.values(value)) {
    findCardLikeObjects(child, found);
  }
  return found;
}

function normalizeCard(candidate, sourcePath) {
  const lookup = lowerKeyLookup(candidate);
  const slot = firstValue(lookup, ['slot', 'slotid', 'position', 'index']);
  const name = firstValue(lookup, ['name', 'cardname', 'module', 'module name', 'label', 'type']) || 'Unknown card';
  const serial = firstValue(lookup, ['serial', 'serialnumber', 'serial number']);
  const hardware = firstValue(lookup, ['hardware', 'hw', 'hardwareversion', 'hardware version']);
  const software = firstValue(lookup, ['software', 'sw', 'firmware', 'softwareversion', 'software version']);
  const state = firstValue(lookup, ['state', 'status', 'operationalstate', 'operational state']);
  const features = normalizeList(firstValue(lookup, ['features', 'feature', 'licenses', 'license']));
  const apiFamily = inferApiFamily(`${name} ${hardware} ${software} ${features.join(' ')}`);

  if (!slot && name === 'Unknown card' && !serial && !hardware && !software) {
    return null;
  }

  return {
    id: [slot, serial, name, sourcePath].filter(Boolean).join(':'),
    slot: slot ? String(slot) : '',
    name: String(name),
    serial: serial ? String(serial) : '',
    hardware: hardware ? String(hardware) : '',
    software: software ? String(software) : '',
    state: state ? String(state) : '',
    type: inferCardType(String(name)),
    apiFamily,
    features,
    sourcePath
  };
}

function lowerKeyLookup(object) {
  const lookup = new Map();
  for (const [key, value] of Object.entries(object)) {
    lookup.set(key.toLowerCase().replace(/[_-]/g, ' '), value);
    lookup.set(key.toLowerCase().replace(/[_\s-]/g, ''), value);
  }
  return lookup;
}

function firstValue(lookup, keys) {
  for (const key of keys) {
    const normalized = key.toLowerCase().replace(/[_-]/g, ' ');
    const compact = key.toLowerCase().replace(/[_\s-]/g, '');
    if (lookup.has(normalized)) {
      return lookup.get(normalized);
    }
    if (lookup.has(compact)) {
      return lookup.get(compact);
    }
  }
  return undefined;
}

function normalizeList(value) {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item)).filter(Boolean);
  }
  return String(value)
    .split(/[,|;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function inferApiFamily(text) {
  const lower = text.toLowerCase();
  if (/(ecx|encoder|decoder|xger|codec)/.test(lower)) return 'XGER / Decoder API';
  if (/(srx|smx|s2x|sat|demod|modulator)/.test(lower)) return 'S2X API';
  if (/(swx|ip|srt|gateway|firewall)/.test(lower)) return 'IP Gateway / Firewall API';
  if (/(asi)/.test(lower)) return 'ASI API';
  if (/(sdi)/.test(lower)) return 'SDI API';
  if (/(cax|scrambl)/.test(lower)) return 'Scrambler API';
  if (/(dsx|descrambl)/.test(lower)) return 'Descrambler API';
  return 'MMI API';
}

function inferCardType(name) {
  const lower = name.toLowerCase();
  if (/(ecx|encoder|decoder|codec)/.test(lower)) return 'Codec';
  if (/(srx|smx|s2x|sat|demod|modulator)/.test(lower)) return 'Satellite';
  if (/(swx|ip|srt|gateway|firewall|switch)/.test(lower)) return 'IP networking';
  if (/(asi|sdi)/.test(lower)) return 'Baseband I/O';
  if (/(scrambl|descrambl|cax|dsx)/.test(lower)) return 'Conditional access';
  return 'Chassis module';
}

function inferCategory(text) {
  const lower = text.toLowerCase();
  if (/(alarm|metric|status|health|monitor)/.test(lower)) return 'Monitoring';
  if (/(card|module|slot|license|firmware|chassis)/.test(lower)) return 'Chassis';
  if (/(srt)/.test(lower)) return 'SRT';
  if (/(ip|port|interface|multicast|input|output)/.test(lower)) return 'IP Networking';
  if (/(encoder|decoder|profile|video|audio|vanc|xger)/.test(lower)) return 'Codec';
  if (/(s2x|sat|demod|modulator|lnb|symbol)/.test(lower)) return 'Satellite';
  if (/(asi|sdi)/.test(lower)) return 'Baseband I/O';
  if (/(scrambl|cas|conditional)/.test(lower)) return 'Conditional Access';
  if (/(flow|service|pid|pmt)/.test(lower)) return 'Flows';
  return 'Discovered';
}

function scoreAction(text, method) {
  let score = ['GET', 'HEAD'].includes(method) ? 10 : 0;
  for (const [keyword, weight] of Object.entries({
    alarm: 25,
    metric: 25,
    status: 20,
    health: 20,
    card: 18,
    module: 18,
    service: 16,
    input: 14,
    output: 14,
    port: 13,
    srt: 12,
    encoder: 12,
    decoder: 12,
    s2x: 12,
    flow: 12,
    redundancy: 10,
    pid: 10,
    profile: 8
  })) {
    if (text.toLowerCase().includes(keyword)) {
      score += weight;
    }
  }
  return score;
}

function dedupeActions(actions) {
  const byKey = new Map();
  for (const action of actions) {
    const key = `${action.method}:${action.path || action.id}`;
    if (!byKey.has(key)) {
      byKey.set(key, action);
    }
  }
  return [...byKey.values()];
}

function upsertFeature(features, feature) {
  const index = features.findIndex((item) => item.id === feature.id);
  if (index >= 0) {
    features[index] = { ...features[index], ...feature };
  } else {
    features.push(feature);
  }
}

function previewBody(body) {
  if (body === null || body === undefined) {
    return '';
  }
  const value = typeof body === 'string' ? body : JSON.stringify(body);
  return value.slice(0, 2000);
}

function numericSort(a, b) {
  const left = Number(a);
  const right = Number(b);
  if (Number.isFinite(left) && Number.isFinite(right)) {
    return left - right;
  }
  return String(a || '').localeCompare(String(b || ''));
}
