# AGENTS.md

## Cursor Cloud specific instructions

This is a zero-dependency Node.js application (no `node_modules` needed). Node.js >= 20 is the only runtime requirement.

### Key commands

| Action | Command |
|--------|---------|
| Run tests | `npm test` |
| Start dev server (with file watching) | `npm run dev` |
| Start server (no watch) | `npm start` |

The dev server listens on `http://127.0.0.1:5173` by default (override with `PORT` and `HOST` env vars).

### Architecture notes

- **No build step** — the frontend is vanilla HTML/JS/CSS served statically from `public/`.
- **No runtime dependencies** — `package.json` has no `dependencies` or `devDependencies`; the server uses only Node.js built-in modules.
- The proxy endpoint (`POST /api/proxy`) forwards requests to an Appear X20 device on the LAN. Without a physical device or mock, those requests will timeout or fail to connect — this is expected behavior in a dev/CI environment.
- Tests (`node --test`) cover input normalization and validation logic only; they do not require network access to a device.
