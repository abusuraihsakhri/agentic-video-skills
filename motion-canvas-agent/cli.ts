// CLI wrapper for the Motion Canvas Agent
// Allows easy scriptable control of the local agent via HTTP.
// Usage (example):
//   npx ts-node cli.ts status --token=mySecret
//   npx ts-node cli.ts render --fps=30 --exporter=mp4

import fetch from 'node-fetch';
import {Command} from 'commander';
import * as path from 'path';

const DEFAULT_BASE = 'http://localhost:9000/__agent';

const program = new Command();
program.version('1.0.0').description('Agentic Video Skills CLI');

program
  .option('-b, --base <url>', 'Base URL of the agent', DEFAULT_BASE)
  .option('-t, --token <token>', 'Authentication token (if required)');

function authHeaders(token?: string) {
  return token ? { 'X-Agent-Token': token } : {};
}

async function request(path: string, method = 'GET', body?: any, token?: string) {
  const url = `${program.opts().base}${path}`;
  const opts: any = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(`Error ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

program
  .command('status')
  .description('Get current agent status')
  .action(async () => {
    const opts = program.opts();
    console.log(await request('/status', 'GET', undefined, opts.token));
  });

program
  .command('seek <frame>')
  .description('Seek to a specific frame')
  .action(async (frame) => {
    const opts = program.opts();
    console.log(await request('/seek', 'POST', {frame: Number(frame)}, opts.token));
  });

program
  .command('screenshot [name]')
  .description('Capture a screenshot')
  .action(async (name) => {
    const opts = program.opts();
    console.log(await request('/screenshot', 'POST', {name}, opts.token));
  });

program
  .command('render')
  .description('Start a render job')
  .option('--fps <number>', 'Frames per second')
  .option('--range <start,end>', 'Render range')
  .option('--exporter <name>', 'Exporter name')
  .action(async (cmd) => {
    const opts = program.opts();
    const body: any = {};
    if (cmd.fps) body.fps = Number(cmd.fps);
    if (cmd.range) {
      const [start, end] = cmd.range.split(',').map(Number);
      body.range = [start, end];
    }
    if (cmd.exporter) body.exporter = cmd.exporter;
    console.log(await request('/render', 'POST', body, opts.token));
  });

program.parseAsync(process.argv);
