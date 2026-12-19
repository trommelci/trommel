// Does V8 precise coverage in binary mode report a function again in a later take of the same
// session? And after stopPreciseCoverage and a new startPreciseCoverage? (DECISIONS 66, S3.)
// Run: node coverage-check.mjs [count]
import { Session } from 'node:inspector/promises';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'coverage-check-'));
const file = join(dir, 'm.mjs');
writeFileSync(file, 'export function f() { return 1; }\nexport function g() { return 2; }\n');
const url = pathToFileURL(file).href;

const session = new Session();
session.connect();
await session.post('Profiler.enable');
const mode = process.argv[2] === 'count' ? { callCount: true, detailed: false } : { callCount: false, detailed: false };
await session.post('Profiler.startPreciseCoverage', mode);

const ran = async () => {
  const { result } = await session.post('Profiler.takePreciseCoverage');
  const script = result.find((s) => s.url === url);
  if (!script) return [];
  return script.functions.filter((fn) => fn.ranges.some((r) => r.count > 0)).map((fn) => fn.functionName || '(top)');
};

const m = await import(url);
m.f();
const w1 = await ran();
m.f();
const w2 = await ran();
const w3 = await ran();
await session.post('Profiler.stopPreciseCoverage');
await session.post('Profiler.startPreciseCoverage', mode);
m.f();
const w4 = await ran();
session.disconnect();
rmSync(dir, { recursive: true, force: true });
console.log(JSON.stringify({ node: process.version, mode: process.argv[2] ?? 'binary', w1_ranF: w1, w2_ranFAgain: w2, w3_nothingRan: w3, w4_afterRestart_ranF: w4 }));
