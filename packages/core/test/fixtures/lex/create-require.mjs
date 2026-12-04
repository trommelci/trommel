import { createRequire } from 'node:module';
import module from 'node:module';

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const pkg = createRequire(import.meta.url)('../package.json').version;
const absRequire = createRequire(process.cwd() + '/');
const sdk = absRequire(sdkPath).setup();
const load = module.createRequire(import.meta.url);
const a = load('./a.cjs');
const b = load.resolve('./b.cjs');
const require = createRequire(import.meta.url);
const c = require('./c.cjs');
