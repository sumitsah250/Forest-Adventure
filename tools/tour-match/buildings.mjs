// Lists the campus's buildings (inside the boundary, or named) with centre, size and storeys: node buildings.mjs <root>
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const { createServer } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
const server = await createServer({ root, logLevel: 'error', configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
try {
  const { DATA, pointInPoly } = await server.ssrLoadModule('/src/campus/geo.ts');
  const rows = [];
  for (const b of DATA.buildings) {
    const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
    const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
    const inside = pointInPoly ? pointInPoly(cx, cz, DATA.boundary) : true;
    if (!inside && !b.name) continue;
    let area = 0;
    for (let i = 0; i < b.pts.length; i += 1) { const a = b.pts[i], c = b.pts[(i + 1) % b.pts.length]; area += a[0] * c[1] - c[0] * a[1]; }
    area = Math.abs(area / 2);
    if (!b.name && area < 60) continue;
    rows.push({ name: b.name ?? b.ref ?? '', cx: +cx.toFixed(1), cz: +cz.toFixed(1), area: Math.round(area), levels: b.levels ?? '', kind: b.kind, use: b.use ?? '', inside: b.inside, in: inside });
  }
  rows.sort((a, b) => (a.name ? 0 : 1) - (b.name ? 0 : 1) || a.cz - b.cz);
  for (const r of rows) console.log(`${(r.name || '(unnamed)').padEnd(48)} (${r.cx}, ${r.cz}) ${String(r.area).padStart(5)} m2 L${r.levels} ${r.kind}${r.use ? '/' + r.use : ''}${r.inside ? ' walk-in' : ''}${r.in ? '' : ' OUTSIDE'}`);
  console.log(`boundary bbox x ${Math.min(...DATA.boundary.map((p) => p[0]))}..${Math.max(...DATA.boundary.map((p) => p[0]))}, z ${Math.min(...DATA.boundary.map((p) => p[1]))}..${Math.max(...DATA.boundary.map((p) => p[1]))}`);
} finally {
  await server.close();
}
