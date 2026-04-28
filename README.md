# Agentic Video Skills

**Agentic Video Skills** is a premium package that provides programmatic control over the Motion Canvas editor via a secure HTTP agent. It ships with a Vite plugin, a runtime client, a CLI wrapper, and extensive documentation.

---

## Table of Contents
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Agent HTTP API](#agent-http-api)
  - [Authentication & Access Control](#authentication--access-control)
  - [Endpoints](#endpoints)
- [CLI Wrapper](#cli-wrapper)
- [Security Considerations](#security-considerations)
- [Development & Testing](#development--testing)
- [Contributing](#contributing)
- [License](#license)

---

## Installation

```bash
# Install the skills into your Motion Canvas project
npx skills add videozero/skills
```

The command adds the following files under `motion-canvas-agent`:
- `agent-plugin.ts` – Vite plugin exposing a hardened HTTP API.
- `agent-client.ts` – Runtime client that forwards requests to the browser via Vite HMR.
- `cli.ts` – Optional command‑line interface for scripting.

## Quick Start

1. **Configure Vite** – In `vite.config.ts`:
   ```ts
   import {agentPlugin} from './motion-canvas-agent/assets/agent-plugin';

   export default defineConfig({
     plugins: [motionCanvas(), agentPlugin({ token: process.env.AGENT_TOKEN })],
   });
   ```
2. **Run the development server**:
   ```bash
   npm run dev   # Vite dev server listening on http://localhost:9000
   ```
3. **Control the player** – Use `curl`, the CLI, or any HTTP client:
   ```bash
   curl http://localhost:9000/__agent/status
   curl -X POST http://localhost:9000/__agent/seek \
        -H "Content-Type: application/json" -d '{"frame": 120}'
   ```

## Agent HTTP API

All endpoints are prefixed with `/__agent`. The API enforces localhost‑only access and optional token authentication.

### Authentication & Access Control
- **Host restriction** – only `127.0.0.1`, `::1`, or `::ffff:127.0.0.1` are accepted.
- **Token** – provide an `X-Agent-Token` header or set the `AGENT_TOKEN` environment variable. If no token is configured, authentication is disabled.

### Endpoints
| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/status` | Current playback state and connection info. |
| `GET` | `/errors` | Accumulated browser error logs. |
| `POST` | `/clear-errors` | Clear stored error logs. |
| `POST` | `/seek` | `{ "frame"?: number }` – Seek to a frame. |
| `POST` | `/screenshot` | `{ "name"?: string }` – Capture a screenshot; filenames are sanitised. |
| `POST` | `/screenshot-base64` | Returns a base64‑encoded PNG without writing to disk. |
| `POST` | `/next-frame` / `/prev-frame` | Advance or rewind one frame. |
| `POST` | `/play` / `/pause` | Start or stop playback. |
| `GET` | `/settings` | Retrieve current preview and rendering settings. |
| `POST` | `/settings/background` | `{ "color": string }` – Set canvas background. |
| `POST` | `/settings/range` | `{ "start"?: number, "end"?: number }` – Define playback range. |
| `POST` | `/settings/size` | `{ "width"?: number, "height"?: number }` – Set canvas dimensions. |
| `POST` | `/settings/preview-fps` | `{ "fps"?: number }` – Set preview framerate. |
| `POST` | `/settings/preview-scale` | `{ "scale"?: number }` – Set preview resolution scale. |
| `POST` | `/settings/rendering-fps` | `{ "fps"?: number }` – Set rendering framerate. |
| `POST` | `/settings/rendering-scale` | `{ "scale"?: number }` – Set rendering resolution scale. |
| `POST` | `/render` | `{ "fps"?, "range"?, "exporter"? }` – Start an asynchronous render job. |
| `POST` | `/render/abort` | Abort an ongoing render. |
| `GET` | `/render/progress` | Poll current render progress (`{ "percentage": number }`). |
| `GET` | `/scenes` | List defined scenes and the active scene. |
| `GET` | `/scene-graph` | Depth‑limited serialization of the current scene graph. |
| `GET` | `/threads` | List slide/thread information for the active scene. |

All POST bodies are validated against strict JSON schemas using **ajv**; malformed requests receive a `400` response with an error description.

## CLI Wrapper

The `cli.ts` script (`motion-canvas-agent/cli.ts`) offers a convenient command‑line interface:

```bash
# Show status
npx ts-node cli.ts status --token=mySecret

# Seek to a specific frame
npx ts-node cli.ts seek 200

# Capture a screenshot
npx ts-node cli.ts screenshot myShot

# Start a render job
npx ts-node cli.ts render --fps 30 --range 0,500 --exporter mp4
```

The CLI respects the same authentication mechanism (`--token` or `AGENT_TOKEN`) and prints the raw JSON response for easy scripting.

## Security Considerations

The package implements multiple hardening measures aligned with the **OWASP Top 10 (2025)**:
- **Host restriction** – blocks remote exploitation.
- **Token authentication** – prevents unauthorized API usage.
- **Request size limits** – mitigates denial‑of‑service attacks.
- **Input sanitisation** – eliminates path‑traversal and null‑byte injection.
- **JSON schema validation** – stops injection and malformed payloads.
- **Render progress endpoint** – provides observable state without long‑polling hijacks.

These controls are documented in code comments and this README for full transparency.

## Development & Testing

### Running Locally
```bash
npm install   # installs dependencies (vite, ajv, supertest, vitest, etc.)
npm run dev   # starts Vite dev server on http://localhost:9000
```

### Integration Tests
The `tests/agent-plugin.test.ts` file uses **supertest** and a lightweight Express server to verify:
- Host restriction enforcement.
- Token authentication behaviour.
- Body‑size limit handling.
- Screenshot filename sanitisation.
- Successful handling of a valid `/status` request.
Run the test suite with:
```bash
npm test   # executes vitest/jest tests
```

## Contributing

Contributions are welcome! Please follow these steps:
1. Fork the repository.
2. Create a feature branch.
3. Ensure all linting (`npm run lint`) and tests pass.
4. Open a pull request with a clear description of changes.

All contributions must respect the security model outlined above.

## License

© 2026 **AGENTIC VIDEO SKILLS** – licensed under the Apache License 2.0.


Skills for building animated videos with [Motion Canvas](https://github.com/motion-canvas/motion-canvas). These skills provide comprehensive reference documentation,and agent tooling for programmatic control of the Motion Canvas editor.

- **Docs**: https://archive.canvascommons.io/ (user guides and API reference)

## Skills

| Skill | Description |
|-------|-------------|
| **motion-canvas** | Framework reference — components, signals, refs, layout, transitions, filters, gradients, shaders, and 18 reference docs |
| **motion-canvas-agent** | HTTP API for programmatic editor control — seek, screenshot, scene graph inspection, settings, rendering |
| **motion-graphics-fundamentals** | 12 principles of animation and timing guidance |

## Install

```bash
npx skills add videozero/skills
```

## Security Considerations

The **Agentic Video Skills** package now includes several security hardenings:

* **Host restriction** – the HTTP control API only accepts requests from `localhost` (127.0.0.1 or ::1). External network access is blocked.
* **Token authentication** – optional `X-Agent-Token` header can be configured via the `token` option or the `AGENT_TOKEN` environment variable.
* **Request size limits** – JSON bodies are limited to 1 MiB by default to mitigate DoS.
* **Input sanitisation** – screenshot filenames are stripped of path separators, dots, null bytes and collapsed into a safe underscored identifier.
* **JSON schema validation** – all POST payloads are validated with `ajv` against strict schemas, rejecting malformed data.
* **Render progress endpoint** – `/__agent/render/progress` provides a polling JSON endpoint (or can be wired to Server‑Sent Events) for long‑running renders.

These measures address OWASP Top‑10 concerns such as Broken Access Control, Injection, Security Misconfiguration, and Insecure Design.

## Contributing

Contributions welcome! If you find incorrect documentation, missing API coverage, please open a PR.


```bash
npx skills add videozero/skills
```

## Contributing

Contributions welcome! If you find incorrect documentation, missing API coverage, please open a PR.
