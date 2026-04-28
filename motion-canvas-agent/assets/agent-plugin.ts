/**
 * Motion Canvas Agent Plugin
 *
 * A Vite plugin that adds HTTP endpoints for external agent control.
 * Communicates with the browser via Vite's HMR WebSocket to control
 * the Motion Canvas Player (seek, screenshot, error monitoring).
 *
 * Usage in vite.config.ts:
 *   import {agentPlugin} from './agent-plugin';
 *   plugins: [motionCanvas(), agentPlugin()]
 */

import type {Plugin, ViteDevServer} from 'vite';
import fs from 'fs';
import path from 'path';
import Ajv from 'ajv';

export interface AgentPluginOptions {
  /** Directory to save screenshots (default: './screenshots') */
  screenshotDir?: string;
  /** Optional static token for authentication (if empty, auth disabled) */
  token?: string;
  /** Maximum allowed request body size in bytes (default 1MiB) */
  maxBodySize?: number;
}

/** Helper to sanitise a screenshot filename.
 *  - Strips path separators, dots and null bytes.
 *  - Collapses multiple underscores and trims leading/trailing underscores.
 */
function sanitizeFilename(raw: string): string {
  return raw
    .replace(/[\0]/g, '') // remove null bytes
    .replace(/[\\/\\\\.]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
}

export function agentPlugin(options: AgentPluginOptions = {}): Plugin {
  const screenshotDir = options.screenshotDir ?? './screenshots';
  const token = options.token ?? process.env.AGENT_TOKEN ?? '';
  const maxBodySize = options.maxBodySize ?? 1_048_576; // 1 MiB

  // JSON schema definitions for POST bodies
  const ajv = new Ajv({allErrors: true});
  const schemas = {
    seek: {type: 'object', properties: {frame: {type: 'number'}}, required: [], additionalProperties: false},
    screenshot: {type: 'object', properties: {name: {type: 'string'}}, required: [], additionalProperties: false},
    'settings/background': {type: 'object', properties: {color: {type: 'string'}}, required: ['color'], additionalProperties: false},
    'settings/range': {type: 'object', properties: {start: {type: 'number'}, end: {type: 'number'}}, required: [], additionalProperties: false},
    'settings/size': {type: 'object', properties: {width: {type: 'number'}, height: {type: 'number'}}, required: [], additionalProperties: false},
    'settings/preview-fps': {type: 'object', properties: {fps: {type: 'number'}}, required: [], additionalProperties: false},
    'settings/preview-scale': {type: 'object', properties: {scale: {type: 'number'}}, required: [], additionalProperties: false},
    'settings/rendering-fps': {type: 'object', properties: {fps: {type: 'number'}}, required: [], additionalProperties: false},
    'settings/rendering-scale': {type: 'object', properties: {scale: {type: 'number'}}, required: [], additionalProperties: false},
    render: {type: 'object', properties: {fps: {type: 'number'}, range: {type: 'array'}, exporter: {type: 'string'}}, required: [], additionalProperties: false},
  };

  let server: ViteDevServer;
  const pending = new Map<string, {resolve: (value: any) => void; reject: (err: any) => void; timeout: NodeJS.Timeout}>();
  let requestId = 0;
  let browserState: {
    connected: boolean;
    frame: number;
    duration: number;
    fps: number;
    paused: boolean;
    sceneName: string | null;
    errors: Array<{message: string; stack?: string}>;
    renderProgress?: any;
  } = {
    connected: false,
    frame: 0,
    duration: 0,
    fps: 60,
    paused: true,
    sceneName: null,
    errors: [],
  };

  function sendToBrowser(type: string, data: any = {}): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = String(++requestId);
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for browser response to ${type}`));
      }, 10000);
      pending.set(id, {resolve, reject, timeout});
      server.ws.send('agent:request', {id, type, ...data});
    });
  }

  function parseBody(req: any): Promise<any> {
    return new Promise((resolve, reject) => {
      let body = '';
      let size = 0;
      req.on('data', (chunk: string) => {
        size += Buffer.byteLength(chunk);
        if (size > maxBodySize) {
          req.destroy();
          reject(new Error('Request body too large'));
          return;
        }
        body += chunk;
      });
      req.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch {
          resolve({});
        }
      });
      req.on('error', (err: any) => reject(err));
    });
  }

  function jsonResponse(res: any, data: any, status = 200) {
    res.writeHead(status, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(data));
  }

  // Middleware enforcing localhost access and optional token auth
  function authMiddleware(req: any, res: any, next: any) {
    const remote = req.socket?.remoteAddress;
    if (remote !== '::1' && remote !== '127.0.0.1' && remote !== '::ffff:127.0.0.1') {
      return jsonResponse(res, {error: 'Access denied'}, 403);
    }
    if (token) {
      const provided = req.headers['x-agent-token'];
      if (provided !== token) {
        return jsonResponse(res, {error: 'Invalid token'}, 401);
      }
    }
    next();
  }

  return {
    name: 'motion-canvas:agent',
    configureServer(srv) {
      server = srv;

      // Browser response handling
      server.ws.on('agent:response', (data: any) => {
        const p = pending.get(data.id);
        if (p) {
          clearTimeout(p.timeout);
          pending.delete(data.id);
          if (data.error) p.reject(new Error(data.error)); else p.resolve(data);
        }
      });

      // State updates from browser
      server.ws.on('agent:state', (data: any) => {
        browserState = {...browserState, ...data, connected: true};
      });

      // Error reports from browser
      server.ws.on('agent:error', (data: any) => {
        browserState.errors.push({message: data.message, stack: data.stack});
      });

      // Render progress events (client will emit 'agent:render-progress')
      server.ws.on('agent:render-progress', (data: any) => {
        browserState.renderProgress = data;
      });

      server.middlewares.use(authMiddleware);
      server.middlewares.use((req: any, res: any, next: any) => {
        const fullUrl = req.url?.split('?')[0] ?? '';
        if (!fullUrl.startsWith('/__agent/')) return next();
        const route = fullUrl.replace('/__agent', '');

        const handle = async () => {
          try {
            // Simple GET endpoints
            if (route === '/status' && req.method === 'GET') return jsonResponse(res, browserState);
            if (route === '/errors' && req.method === 'GET') return jsonResponse(res, {errors: browserState.errors});
            if (route === '/clear-errors' && req.method === 'POST') {
              browserState.errors = [];
              return jsonResponse(res, {ok: true});
            }
            // Helper to validate POST bodies
            const validateBody = (key: string, body: any) => {
              const schema = (schemas as any)[key];
              if (!schema) return true;
              const validate = ajv.compile(schema);
              const valid = validate(body);
              if (!valid) {
                const msg = (validate.errors || []).map((e: any) => `${e.instancePath} ${e.message}`).join(', ');
                jsonResponse(res, {error: `Invalid body: ${msg}`}, 400);
                return false;
              }
              return true;
            };

            // POST /seek
            if (route === '/seek' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('seek', body)) return;
              const result = await sendToBrowser('seek', {frame: body.frame ?? 0});
              return jsonResponse(res, {ok: true, frame: result.frame});
            }

            // POST /screenshot
            if (route === '/screenshot' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('screenshot', body)) return;
              const name = sanitizeFilename(body.name ?? `frame-${browserState.frame}`);
              const result = await sendToBrowser('screenshot');
              const base64 = result.data.replace(/^data:image\/png;base64,/, '');
              if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, {recursive: true});
              const filePath = path.join(screenshotDir, `${name}.png`);
              const resolvedDir = path.resolve(screenshotDir);
              const resolvedFile = path.resolve(filePath);
              if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
                return jsonResponse(res, {error: 'Invalid screenshot name'}, 400);
              }
              fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
              return jsonResponse(res, {ok: true, path: filePath, frame: result.frame});
            }

            // POST /screenshot-base64
            if (route === '/screenshot-base64' && req.method === 'POST') {
              const result = await sendToBrowser('screenshot');
              return jsonResponse(res, {ok: true, data: result.data, frame: result.frame});
            }

            // POST /next-frame
            if (route === '/next-frame' && req.method === 'POST') {
              const result = await sendToBrowser('next-frame');
              return jsonResponse(res, {ok: true, frame: result.frame});
            }

            // POST /prev-frame
            if (route === '/prev-frame' && req.method === 'POST') {
              const result = await sendToBrowser('prev-frame');
              return jsonResponse(res, {ok: true, frame: result.frame});
            }

            // POST /play
            if (route === '/play' && req.method === 'POST') {
              await sendToBrowser('play');
              return jsonResponse(res, {ok: true});
            }

            // POST /pause
            if (route === '/pause' && req.method === 'POST') {
              await sendToBrowser('pause');
              return jsonResponse(res, {ok: true});
            }

            // GET /settings
            if (route === '/settings' && req.method === 'GET') {
              const result = await sendToBrowser('get-settings');
              return jsonResponse(res, result.settings);
            }

            // Settings POST endpoints with validation
            if (route === '/settings/background' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('settings/background', body)) return;
              await sendToBrowser('set-background', {color: body.color});
              return jsonResponse(res, {ok: true});
            }
            if (route === '/settings/range' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('settings/range', body)) return;
              await sendToBrowser('set-range', {start: body.start, end: body.end});
              return jsonResponse(res, {ok: true});
            }
            if (route === '/settings/size' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('settings/size', body)) return;
              await sendToBrowser('set-size', {width: body.width, height: body.height});
              return jsonResponse(res, {ok: true});
            }
            if (route === '/settings/preview-fps' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('settings/preview-fps', body)) return;
              await sendToBrowser('set-preview-fps', {fps: body.fps});
              return jsonResponse(res, {ok: true});
            }
            if (route === '/settings/preview-scale' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('settings/preview-scale', body)) return;
              await sendToBrowser('set-preview-scale', {scale: body.scale});
              return jsonResponse(res, {ok: true});
            }
            if (route === '/settings/rendering-fps' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('settings/rendering-fps', body)) return;
              await sendToBrowser('set-rendering-fps', {fps: body.fps});
              return jsonResponse(res, {ok: true});
            }
            if (route === '/settings/rendering-scale' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('settings/rendering-scale', body)) return;
              await sendToBrowser('set-rendering-scale', {scale: body.scale});
              return jsonResponse(res, {ok: true});
            }

            // POST /render (starts async render, progress via SSE/polling)
            if (route === '/render' && req.method === 'POST') {
              const body = await parseBody(req);
              if (!validateBody('render', body)) return;
              const result = await sendToBrowser('render', body);
              return jsonResponse(res, {ok: true, message: result.message});
            }

            // POST /render/abort
            if (route === '/render/abort' && req.method === 'POST') {
              const result = await sendToBrowser('render-abort');
              return jsonResponse(res, {ok: true, message: result.message});
            }

            // GET /scenes
            if (route === '/scenes' && req.method === 'GET') {
              const result = await sendToBrowser('get-scenes');
              return jsonResponse(res, {scenes: result.scenes, currentScene: result.currentScene});
            }

            // GET /scene-graph
            if (route === '/scene-graph' && req.method === 'GET') {
              const result = await sendToBrowser('get-scene-graph', {maxDepth: 5});
              return jsonResponse(res, {scene: result.scene, graph: result.graph});
            }

            // GET /threads
            if (route === '/threads' && req.method === 'GET') {
              const result = await sendToBrowser('get-threads');
              return jsonResponse(res, {scene: result.scene, slides: result.slides});
            }

            // GET /render/progress – simple polling endpoint for progress
            if (route === '/render/progress' && req.method === 'GET') {
              const progress = browserState.renderProgress || {percentage: 0};
              return jsonResponse(res, progress);
            }

            return jsonResponse(res, {error: 'Unknown agent endpoint'}, 404);
          } catch (err: any) {
            return jsonResponse(res, {error: err.message}, 500);
          }
        };
        handle();
      });
    },
  };
}
