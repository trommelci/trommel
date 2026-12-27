import { isMainThread } from 'node:worker_threads';

import { installHooks } from './hooks.ts';
import { turnOffModuleCache, versionBeside } from './module-cache.ts';
import { ENV } from './payload.ts';
import { mainAllowedChild, preloadFirst, processRole, workerAllowedChild } from './role.ts';
import { openSession } from './worker.ts';

if (process.env[ENV.dir]) {
  const role = processRole(process.argv[1], isMainThread);
  if (role !== null) {
    const version = role === 'main' ? versionBeside(process.argv[1]!) : null;
    if (role === 'main') {
      turnOffModuleCache(process.argv, version);
    }
    const first = preloadFirst(process.execArgv, process.env['NODE_OPTIONS'], process.env[ENV.preload] ?? null);
    installHooks({
      role,
      allowedChild: role === 'main' ? mainAllowedChild : workerAllowedChild,
      first,
      viteNodeStats: version?.startsWith('3.') === true,
    });
    if (role === 'worker') {
      await openSession();
    }
  }
}
