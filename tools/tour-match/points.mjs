import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const { createServer } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
const server = await createServer({ root, logLevel: 'error', configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
try {
  const { DATA } = await server.ssrLoadModule('/src/campus/geo.ts');
  const seen = {};
  for (const p of DATA.points) {
    const k = p.kind ?? p.type ?? '?';
    seen[k] = (seen[k] ?? 0) + 1;
    if (p.name || ['statue', 'fountain', 'watertower', 'monument', 'memorial'].includes(k)) console.log(k.padEnd(14), String(p.name ?? '').padEnd(40), p.x?.toFixed?.(1) ?? p.pts, p.z?.toFixed?.(1) ?? '');
  }
  console.log(JSON.stringify(seen));
} finally { await server.close(); }
