# Appear X20 Local API Console

A local-first web UI for discovering and running HTTP/JSON API commands against
an Appear X20 from a laptop on the same network as the chassis.

The tool runs a small Node.js server on the laptop. The browser talks only to
that local server, and the local server proxies requests to the Appear device.
This avoids browser CORS limitations and makes it practical to work with
self-signed device certificates.

## Discovery-first workflow

The main screen is intentionally simple:

1. Enter the AppearTV/x20 management IP address.
2. Leave HTTPS/443 selected unless the chassis uses a different management
   protocol or port.
3. Add API credentials if required.
4. Click **Discover cards and actions**.

The app reaches out from the local laptop and probes common x20 API roots,
OpenAPI/Swagger docs, card/module inventory, alarms, and Prometheus metrics. It
then populates:

- cards/modules detected on the chassis
- feature areas inferred from cards, endpoints, metrics, and docs
- API actions available for that device

If the chassis exposes OpenAPI/Swagger JSON, exact API paths become runnable
actions automatically. If exact endpoint docs are not exposed by the device, the
app still shows the actions that match detected x20 feature areas and lets you
import the Appear-supplied API docs for exact paths.

## Feature areas covered

The built-in command catalog is based on publicly documented Appear X
Platform/X20 API areas:

- Chassis cards, module inventory, firmware, licenses, and state
- Active alarms and alarm history
- Prometheus metrics when enabled
- Backplane flow sources and transport-stream status
- Output services, output redundancy, and output mapping
- IP ports, IP inputs, IP outputs, SRT inputs, and SRT outputs
- Encoder and decoder services
- Input, output, video, audio, VANC, and color profiles
- S2X satellite ports, demodulators, and descrambling
- ASI/SDI I/O
- Scrambler and descrambler services

Appear publishes exact API paths by firmware/API family and module type. Because
those paths can vary across releases and cards, this app also includes a local
API documentation importer. Import the Appear-supplied OpenAPI/Swagger JSON,
exported endpoint JSON, Markdown, or text documentation and the UI will parse
the endpoints into runnable command cards.

## Requirements

- Node.js 20 or newer
- Network access from the laptop to the Appear X20 management address
- Appear API credentials if the chassis requires login/authentication

## Run locally

```bash
npm start
```

Then open:

```text
http://127.0.0.1:5173
```

Optional environment variables:

```bash
PORT=8080 npm start
HOST=0.0.0.0 npm start
```

Use `HOST=0.0.0.0` only if you intentionally want other machines on the local
network to reach the UI.

## Basic workflow

1. Start the app on the laptop.
2. Enter the x20 host/IP.
3. If the chassis uses a self-signed certificate, enable **Allow self-signed
   device TLS certificates**.
4. Click **Discover cards and actions**.
5. Review detected cards, feature areas, and available actions.
6. Load an action, review/edit the request if needed, then send it.
7. If the device does not expose exact API docs, import the Appear API docs
   provided for the chassis firmware/API version.

## API documentation import

The importer runs entirely in the browser and stores imported endpoint cards in
browser local storage.

Supported inputs:

- OpenAPI/Swagger JSON with a `paths` object
- Text or Markdown containing lines like `GET /api/path`
- Full URLs such as `GET https://device.example/api/path` (the host is removed)

Imported commands are automatically categorized and ranked so operationally
useful endpoints such as alarms, status, cards, modules, services, inputs,
outputs, ports, SRT, encoder/decoder, and S2X endpoints are easier to find.

## Security notes

- The server binds to `127.0.0.1` by default.
- Passwords and bearer tokens are not saved to local storage.
- Saved profiles keep only host, port, protocol, base path, username, timeout,
  and TLS preference.
- Non-GET requests require an explicit confirmation checkbox before sending.
- The proxy only accepts an API path, not a full target URL, so the configured
  device host remains the request destination.

## Development

```bash
npm test
```

The project intentionally has no runtime package dependencies.
