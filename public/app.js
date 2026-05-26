const state = {
  catalog: [],
  imported: loadJson('x20.importedCommands', []),
  history: loadJson('x20.history', []),
  discovery: loadJson('x20.discovery', null),
  selectedCommandId: null
};

const els = {
  healthStatus: document.querySelector('#healthStatus'),
  protocol: document.querySelector('#protocol'),
  port: document.querySelector('#port'),
  host: document.querySelector('#host'),
  basePath: document.querySelector('#basePath'),
  authType: document.querySelector('#authType'),
  timeoutMs: document.querySelector('#timeoutMs'),
  username: document.querySelector('#username'),
  password: document.querySelector('#password'),
  token: document.querySelector('#token'),
  allowInsecureTls: document.querySelector('#allowInsecureTls'),
  saveProfile: document.querySelector('#saveProfile'),
  discoverDevice: document.querySelector('#discoverDevice'),
  discoverDeviceHero: document.querySelector('#discoverDeviceHero'),
  probeDevice: document.querySelector('#probeDevice'),
  basicAuthFields: document.querySelector('#basicAuthFields'),
  bearerAuthFields: document.querySelector('#bearerAuthFields'),
  commandList: document.querySelector('#commandList'),
  commandTemplate: document.querySelector('#commandTemplate'),
  search: document.querySelector('#search'),
  categoryFilter: document.querySelector('#categoryFilter'),
  discoveryStatus: document.querySelector('#discoveryStatus'),
  cardsList: document.querySelector('#cardsList'),
  featuresList: document.querySelector('#featuresList'),
  discoveredActions: document.querySelector('#discoveredActions'),
  viewActions: document.querySelector('#viewActions'),
  docsFile: document.querySelector('#docsFile'),
  docsLabel: document.querySelector('#docsLabel'),
  docsText: document.querySelector('#docsText'),
  importDocs: document.querySelector('#importDocs'),
  clearImported: document.querySelector('#clearImported'),
  importSummary: document.querySelector('#importSummary'),
  requestForm: document.querySelector('#requestForm'),
  method: document.querySelector('#method'),
  path: document.querySelector('#path'),
  query: document.querySelector('#query'),
  headers: document.querySelector('#headers'),
  body: document.querySelector('#body'),
  confirmWriteRow: document.querySelector('#confirmWriteRow'),
  confirmWrite: document.querySelector('#confirmWrite'),
  resetRequest: document.querySelector('#resetRequest'),
  sendRequest: document.querySelector('#sendRequest'),
  responseMeta: document.querySelector('#responseMeta'),
  responseBody: document.querySelector('#responseBody'),
  copyResponse: document.querySelector('#copyResponse'),
  historyList: document.querySelector('#historyList'),
  clearHistory: document.querySelector('#clearHistory')
};

init();

async function init() {
  bindEvents();
  loadProfile();
  updateAuthFields();
  updateWriteConfirmation();
  renderHistory();
  await checkHealth();
  await loadCatalog();
  renderDiscovery();
  renderCommands();
  updateImportSummary();
}

function bindEvents() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => setActiveTab(tab.dataset.tab));
  });

  els.protocol.addEventListener('change', () => {
    if (!els.port.value || ['443', '80'].includes(els.port.value)) {
      els.port.value = els.protocol.value === 'https' ? '443' : '80';
    }
  });
  els.authType.addEventListener('change', updateAuthFields);
  els.method.addEventListener('change', updateWriteConfirmation);
  els.search.addEventListener('input', renderCommands);
  els.categoryFilter.addEventListener('change', renderCommands);
  els.saveProfile.addEventListener('click', saveProfile);
  els.discoverDevice.addEventListener('click', discoverDevice);
  els.discoverDeviceHero.addEventListener('click', discoverDevice);
  els.probeDevice.addEventListener('click', probeCommonEndpoints);
  els.viewActions.addEventListener('click', () => setActiveTab('commands'));
  els.importDocs.addEventListener('click', importDocs);
  els.clearImported.addEventListener('click', clearImportedDocs);
  els.requestForm.addEventListener('submit', sendRequest);
  els.resetRequest.addEventListener('click', resetRequestForm);
  els.copyResponse.addEventListener('click', copyResponse);
  els.clearHistory.addEventListener('click', clearHistory);
}

async function checkHealth() {
  try {
    const response = await fetch('/api/health');
    if (!response.ok) {
      throw new Error('Local server failed health check.');
    }
    els.healthStatus.textContent = 'Local server ready';
    els.healthStatus.classList.add('ok');
  } catch (error) {
    els.healthStatus.textContent = error.message;
    els.healthStatus.classList.add('error');
  }
}

async function loadCatalog() {
  const response = await fetch('/api/commands');
  if (!response.ok) {
    throw new Error('Could not load command catalog.');
  }
  state.catalog = await response.json();
  populateCategories();
}

async function discoverDevice() {
  if (!els.host.value.trim()) {
    setDiscoveryStatus('Enter the AppearTV IP address first.', true);
    els.host.focus();
    return;
  }

  els.discoverDevice.disabled = true;
  els.discoverDeviceHero.disabled = true;
  els.discoverDevice.textContent = 'Discovering...';
  els.discoverDeviceHero.textContent = 'Discovering...';
  setActiveTab('discover');
  setDiscoveryStatus('Contacting the x20 and probing common API, cards, alarms, docs, and metrics endpoints...', false);

  try {
    const response = await fetch('/api/discover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ connection: currentConnection() })
    });
    const payload = await response.json();
    if (!response.ok || payload.error) {
      throw new Error(payload.error || 'Discovery failed.');
    }
    state.discovery = payload;
    saveJson('x20.discovery', state.discovery);
    populateCategories();
    renderDiscovery();
    renderCommands();
    setResponse('Discovery complete.', payload);
    addHistory({
      method: 'DISCOVER',
      path: els.host.value.trim(),
      status: payload.ok ? 'ok' : 'no endpoints',
      durationMs: null,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    setDiscoveryStatus(error.message, true);
    setResponse('Discovery failed.', { error: error.message });
  } finally {
    els.discoverDevice.disabled = false;
    els.discoverDeviceHero.disabled = false;
    els.discoverDevice.textContent = 'Discover cards and actions';
    els.discoverDeviceHero.textContent = 'Discover now';
  }
}

function renderDiscovery() {
  if (!state.discovery) {
    setDiscoveryStatus('No discovery run yet.', false);
    renderCards([]);
    renderFeatures([]);
    renderDiscoveredActions([]);
    return;
  }

  setDiscoveryStatus(state.discovery.summary || 'Discovery complete.', !state.discovery.ok);
  renderCards(state.discovery.cards || []);
  renderFeatures(state.discovery.features || []);
  renderDiscoveredActions(state.discovery.actions || []);
}

function setDiscoveryStatus(message, isError) {
  els.discoveryStatus.textContent = message;
  els.discoveryStatus.classList.toggle('ok', !isError && message !== 'No discovery run yet.');
  els.discoveryStatus.classList.toggle('error', Boolean(isError));
}

function renderCards(cards) {
  els.cardsList.innerHTML = '';
  if (!cards.length) {
    els.cardsList.innerHTML = '<p class="hint">No cards detected yet. Discovery will populate this when the x20 exposes card/module inventory.</p>';
    return;
  }

  for (const card of cards) {
    const item = document.createElement('article');
    item.className = 'card-item';
    item.innerHTML = `
      <strong>${escapeHtml(card.slot ? `Slot ${card.slot}: ${card.name}` : card.name)}</strong>
      <p class="card-meta">${escapeHtml([card.type, card.apiFamily, card.state].filter(Boolean).join(' | '))}</p>
      <p class="card-meta">${escapeHtml([card.hardware && `HW ${card.hardware}`, card.software && `SW ${card.software}`, card.serial && `Serial ${card.serial}`].filter(Boolean).join(' | '))}</p>
    `;
    const pills = document.createElement('div');
    pills.className = 'pill-row';
    for (const feature of card.features || []) {
      const pill = document.createElement('span');
      pill.className = 'mini-pill';
      pill.textContent = feature;
      pills.append(pill);
    }
    if (pills.children.length) {
      item.append(pills);
    }
    els.cardsList.append(item);
  }
}

function renderFeatures(features) {
  els.featuresList.innerHTML = '';
  if (!features.length) {
    els.featuresList.innerHTML = '<p class="hint">No feature areas detected yet.</p>';
    return;
  }

  for (const feature of features) {
    const item = document.createElement('article');
    item.className = 'feature-item';
    item.innerHTML = `
      <strong>${escapeHtml(feature.title)}</strong>
      <p class="feature-meta">${escapeHtml(feature.category)} | evidence: ${escapeHtml((feature.evidence || []).join(', '))}</p>
    `;
    els.featuresList.append(item);
  }
}

function renderDiscoveredActions(actions) {
  els.discoveredActions.innerHTML = '';
  if (!actions.length) {
    els.discoveredActions.innerHTML = '<p class="hint">Run discovery to populate available actions.</p>';
    return;
  }

  for (const action of actions.slice(0, 8)) {
    els.discoveredActions.append(commandCard(action));
  }
}

function populateCategories() {
  const categories = [...new Set(allCommands().map((command) => command.category).filter(Boolean))].sort();
  els.categoryFilter.innerHTML = '<option value="all">All categories</option>';
  for (const category of categories) {
    const option = document.createElement('option');
    option.value = category;
    option.textContent = category;
    els.categoryFilter.append(option);
  }
}

function allCommands() {
  const discoveredActions = state.discovery?.actions?.length ? state.discovery.actions : [];
  const base = discoveredActions.length ? discoveredActions : state.catalog;
  return [...base, ...state.imported];
}

function renderCommands() {
  const query = els.search.value.trim().toLowerCase();
  const category = els.categoryFilter.value;
  const commands = allCommands()
    .filter((command) => category === 'all' || command.category === category)
    .filter((command) => {
      if (!query) return true;
      return [
        command.title,
        command.description,
        command.apiFamily,
        command.category,
        command.path,
        ...(command.tags || [])
      ]
        .join(' ')
        .toLowerCase()
        .includes(query);
    })
    .sort((a, b) => (b.score || 0) - (a.score || 0) || a.title.localeCompare(b.title));

  els.commandList.innerHTML = '';
  if (!commands.length) {
    els.commandList.innerHTML = '<p class="hint">No commands match the current filters.</p>';
    return;
  }

  for (const command of commands) {
    els.commandList.append(commandCard(command));
  }
}

function commandCard(command) {
  const node = els.commandTemplate.content.firstElementChild.cloneNode(true);
  node.querySelector('.command-kicker').textContent = [
    command.category,
    command.apiFamily,
    command.path ? `${command.method} ${command.path}` : `${command.method} endpoint from docs`
  ]
    .filter(Boolean)
    .join(' | ');
  node.querySelector('h3').textContent = command.title;
  node.querySelector('.command-description').textContent = command.description || '';
  node.querySelector('.command-use').textContent = command.useWhen || '';
  const risk = node.querySelector('.risk');
  risk.textContent = command.risk === 'write' ? 'write' : 'read';
  risk.classList.add(command.risk === 'write' ? 'write' : 'read');

  const hints = node.querySelector('.path-hints');
  const hintItems = [...(command.pathHints || [])];
  if (!command.path) {
    hintItems.unshift('Exact endpoint path is required. Import the Appear API docs or type the path after loading this card.');
  }
  for (const hint of hintItems) {
    const li = document.createElement('li');
    li.textContent = hint;
    hints.append(li);
  }
  if (!hintItems.length) {
    hints.remove();
  }

  node.querySelector('.load-command').addEventListener('click', () => loadCommand(command));
  return node;
}

function loadCommand(command) {
  state.selectedCommandId = command.id;
  els.method.value = command.method || 'GET';
  els.path.value = command.path || '';
  els.query.value = command.query || '';
  els.headers.value = JSON.stringify(command.headers || {}, null, 2);
  els.body.value = command.bodyTemplate ? JSON.stringify(command.bodyTemplate, null, 2) : '';
  updateWriteConfirmation();
  setActiveTab('custom');
  els.path.focus();
}

async function importDocs() {
  const label = els.docsLabel.value.trim() || 'Imported Appear API docs';
  const text = [await readDocsFile(), els.docsText.value].filter(Boolean).join('\n');
  if (!text.trim()) {
    setImportMessage('Choose a file or paste documentation text first.', true);
    return;
  }

  const imported = parseDocumentation(text, label);
  if (!imported.length) {
    setImportMessage('No endpoints found. Try OpenAPI/Swagger JSON or text containing lines like GET /api/path.', true);
    return;
  }

  const merged = mergeCommands(state.imported, imported);
  state.imported = merged;
  saveJson('x20.importedCommands', state.imported);
  populateCategories();
  renderCommands();
  updateImportSummary();
  setImportMessage(`Imported ${imported.length} endpoints. ${state.imported.length} imported endpoints are now available in Commands.`, false);
  setActiveTab('commands');
}

async function readDocsFile() {
  const file = els.docsFile.files?.[0];
  if (!file) {
    return '';
  }
  return file.text();
}

function parseDocumentation(text, label) {
  const trimmed = text.trim();
  const parsedJson = safeJson(trimmed);
  if (parsedJson?.paths && typeof parsedJson.paths === 'object') {
    return parseOpenApi(parsedJson, label);
  }
  return parseTextEndpoints(trimmed, label);
}

function parseOpenApi(doc, label) {
  const commands = [];
  for (const [apiPath, operations] of Object.entries(doc.paths)) {
    for (const [method, operation] of Object.entries(operations || {})) {
      if (!['get', 'post', 'put', 'patch', 'delete', 'head'].includes(method.toLowerCase())) {
        continue;
      }
      const title = operation.summary || operation.operationId || `${method.toUpperCase()} ${apiPath}`;
      const description = operation.description || `${method.toUpperCase()} ${apiPath}`;
      commands.push(importedCommand({
        label,
        method: method.toUpperCase(),
        path: apiPath,
        title,
        description,
        tags: operation.tags || []
      }));
    }
  }
  return commands.sort((a, b) => b.score - a.score);
}

function parseTextEndpoints(text, label) {
  const commands = [];
  const seen = new Set();
  const endpointPattern = /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+((?:https?:\/\/[^\s`"'<)]+|\/[^\s`"'<)]+))/gi;
  let match;

  while ((match = endpointPattern.exec(text)) !== null) {
    const method = match[1].toUpperCase();
    const path = normalizeImportedPath(match[2]);
    const key = `${method} ${path}`;
    if (!path || seen.has(key)) {
      continue;
    }
    seen.add(key);
    commands.push(
      importedCommand({
        label,
        method,
        path,
        title: key,
        description: `Endpoint imported from ${label}.`
      })
    );
  }
  return commands.sort((a, b) => b.score - a.score);
}

function importedCommand({ label, method, path, title, description, tags = [] }) {
  const text = `${title} ${description} ${path} ${tags.join(' ')}`.toLowerCase();
  return {
    id: `imported:${method}:${path}`,
    title,
    category: inferCategory(text),
    apiFamily: label,
    method,
    path,
    risk: ['GET', 'HEAD'].includes(method) ? 'read' : 'write',
    description,
    useWhen: 'Imported from local API documentation.',
    tags,
    source: label,
    score: scoreEndpoint(text, method)
  };
}

function inferCategory(text) {
  const rules = [
    ['alarm|metric|status|health|monitor', 'Monitoring'],
    ['card|module|slot|license|firmware|chassis', 'Chassis'],
    ['srt', 'SRT'],
    ['ip|port|interface|multicast|input|output', 'IP Networking'],
    ['encoder|decoder|profile|video|audio|vanc|xger', 'Codec'],
    ['s2x|sat|demod|modulator|lnb|symbol', 'Satellite'],
    ['asi|sdi', 'Baseband I/O'],
    ['scrambl|cas|conditional', 'Conditional Access'],
    ['flow|service|pid|pmt', 'Flows']
  ];
  for (const [pattern, category] of rules) {
    if (new RegExp(pattern).test(text)) {
      return category;
    }
  }
  return 'Imported';
}

function scoreEndpoint(text, method) {
  let score = ['GET', 'HEAD'].includes(method) ? 10 : 0;
  const weights = {
    alarm: 25,
    metric: 25,
    status: 20,
    health: 20,
    card: 18,
    module: 18,
    slot: 16,
    service: 16,
    input: 14,
    output: 14,
    port: 13,
    interface: 13,
    srt: 12,
    encoder: 12,
    decoder: 12,
    s2x: 12,
    flow: 12,
    redundancy: 10,
    pid: 10,
    profile: 8
  };
  for (const [keyword, weight] of Object.entries(weights)) {
    if (text.includes(keyword)) {
      score += weight;
    }
  }
  return score;
}

function mergeCommands(existing, incoming) {
  const byId = new Map(existing.map((command) => [command.id, command]));
  for (const command of incoming) {
    byId.set(command.id, command);
  }
  return [...byId.values()].sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

function clearImportedDocs() {
  state.imported = [];
  saveJson('x20.importedCommands', []);
  populateCategories();
  renderCommands();
  updateImportSummary();
  setImportMessage('Imported documentation endpoints cleared.', false);
}

async function probeCommonEndpoints() {
  const endpoints = ['/metrics', '/api', '/api/v1', '/api/v2', '/mmi', '/mmi/api', '/prometheus/metrics'];
  setResponse('Running endpoint probe...', {});
  const results = [];

  for (const endpoint of endpoints) {
    try {
      const result = await proxyRequest({
        method: 'GET',
        path: endpoint,
        query: '',
        headers: {},
        body: ''
      });
      results.push({
        path: endpoint,
        status: result.status,
        ok: result.ok,
        contentType: result.headers?.['content-type'] || null
      });
    } catch (error) {
      results.push({ path: endpoint, error: error.message });
    }
  }

  setResponse('Endpoint probe complete.', results);
  addHistory({
    method: 'GET',
    path: 'probe common endpoints',
    status: 'probe',
    durationMs: null,
    timestamp: new Date().toISOString()
  });
}

async function sendRequest(event) {
  event.preventDefault();
  const method = els.method.value;
  if (!['GET', 'HEAD'].includes(method) && !els.confirmWrite.checked) {
    setResponse('Write confirmation required.', {
      error: 'Check the confirmation box before sending POST, PUT, PATCH, or DELETE.'
    });
    return;
  }

  els.sendRequest.disabled = true;
  els.sendRequest.textContent = 'Sending...';
  try {
    const request = currentRequest();
    const result = await proxyRequest(request);
    setResponse(`${result.status} ${result.statusText || ''} in ${result.durationMs} ms`, result);
    addHistory({
      method: request.method,
      path: request.path,
      status: result.status,
      durationMs: result.durationMs,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    setResponse('Request failed.', { error: error.message });
  } finally {
    els.sendRequest.disabled = false;
    els.sendRequest.textContent = 'Send request';
  }
}

async function proxyRequest(request) {
  const response = await fetch('/api/proxy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      connection: currentConnection(),
      request
    })
  });
  const payload = await response.json();
  if (!response.ok || payload.error) {
    throw new Error(payload.error || 'Proxy request failed.');
  }
  return payload;
}

function currentConnection() {
  return {
    protocol: els.protocol.value,
    host: els.host.value.trim(),
    port: els.port.value.trim(),
    basePath: els.basePath.value.trim(),
    authType: els.authType.value,
    username: els.username.value,
    password: els.password.value,
    token: els.token.value,
    allowInsecureTls: els.allowInsecureTls.checked,
    timeoutMs: Number(els.timeoutMs.value)
  };
}

function currentRequest() {
  return {
    method: els.method.value,
    path: els.path.value.trim(),
    query: els.query.value.trim(),
    headers: safeJson(els.headers.value, {}),
    body: els.body.value
  };
}

function resetRequestForm() {
  state.selectedCommandId = null;
  els.method.value = 'GET';
  els.path.value = '';
  els.query.value = '';
  els.headers.value = '{}';
  els.body.value = '';
  els.confirmWrite.checked = false;
  updateWriteConfirmation();
}

function updateWriteConfirmation() {
  const isWrite = !['GET', 'HEAD'].includes(els.method.value);
  els.confirmWriteRow.classList.toggle('hidden', !isWrite);
  if (!isWrite) {
    els.confirmWrite.checked = false;
  }
}

function updateAuthFields() {
  els.basicAuthFields.classList.toggle('hidden', els.authType.value !== 'basic');
  els.bearerAuthFields.classList.toggle('hidden', els.authType.value !== 'bearer');
}

function saveProfile() {
  saveJson('x20.profile', {
    protocol: els.protocol.value,
    port: els.port.value,
    host: els.host.value.trim(),
    basePath: els.basePath.value.trim(),
    authType: els.authType.value,
    username: els.username.value,
    allowInsecureTls: els.allowInsecureTls.checked,
    timeoutMs: els.timeoutMs.value
  });
  setResponse('Profile saved locally.', {
    note: 'Password and bearer token were not saved.'
  });
}

function loadProfile() {
  const profile = loadJson('x20.profile', null);
  els.port.value = '443';
  if (!profile) {
    return;
  }
  for (const [key, value] of Object.entries(profile)) {
    if (!els[key]) continue;
    if (els[key].type === 'checkbox') {
      els[key].checked = Boolean(value);
    } else {
      els[key].value = value;
    }
  }
}

function addHistory(item) {
  state.history = [item, ...state.history].slice(0, 25);
  saveJson('x20.history', state.history);
  renderHistory();
}

function renderHistory() {
  els.historyList.innerHTML = '';
  if (!state.history.length) {
    els.historyList.innerHTML = '<p class="hint">No requests yet.</p>';
    return;
  }
  for (const item of state.history) {
    const row = document.createElement('article');
    row.className = 'history-item';
    row.innerHTML = `
      <strong>${escapeHtml(item.method)} ${escapeHtml(item.path)}</strong>
      <span class="hint">${escapeHtml(item.status)} ${item.durationMs ? `| ${item.durationMs} ms` : ''} | ${new Date(item.timestamp).toLocaleString()}</span>
    `;
    const button = document.createElement('button');
    button.className = 'secondary';
    button.type = 'button';
    button.textContent = 'Load';
    button.addEventListener('click', () => {
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(item.method)) {
        return;
      }
      els.method.value = item.method === 'GET' ? 'GET' : item.method;
      els.path.value = item.path === 'probe common endpoints' ? '' : item.path;
      updateWriteConfirmation();
      setActiveTab('custom');
    });
    row.append(button);
    els.historyList.append(row);
  }
}

function clearHistory() {
  state.history = [];
  saveJson('x20.history', []);
  renderHistory();
}

function setActiveTab(tabName) {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === tabName);
  });
}

function setResponse(meta, payload) {
  els.responseMeta.textContent = meta;
  els.responseBody.textContent = JSON.stringify(payload, null, 2);
}

async function copyResponse() {
  await navigator.clipboard.writeText(els.responseBody.textContent);
  els.copyResponse.textContent = 'Copied';
  setTimeout(() => {
    els.copyResponse.textContent = 'Copy';
  }, 1200);
}

function updateImportSummary() {
  const count = state.imported.length;
  if (!count) {
    els.importSummary.textContent = 'No imported endpoints yet.';
    return;
  }
  const categories = [...new Set(state.imported.map((command) => command.category))].sort();
  els.importSummary.textContent = `${count} imported endpoints across ${categories.join(', ')}.`;
}

function setImportMessage(message, isError) {
  els.importSummary.textContent = message;
  els.importSummary.style.color = isError ? 'var(--danger)' : 'var(--success)';
  setTimeout(() => {
    els.importSummary.style.color = '';
    updateImportSummary();
  }, 3500);
}

function normalizeImportedPath(value) {
  try {
    if (/^https?:\/\//i.test(value)) {
      return new URL(value).pathname;
    }
  } catch {
    return '';
  }
  return value.replace(/[.,;:]+$/, '');
}

function safeJson(value, fallback = null) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function loadJson(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
