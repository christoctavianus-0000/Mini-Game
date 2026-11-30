import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import app from './app.js';

for (const envFile of ['.env.local', '.env']) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(fullPath);
  }
}

const port = Number(process.env.PORT) || 3001;

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`Mini Game API listening on http://127.0.0.1:${info.port}`);
  }
);
