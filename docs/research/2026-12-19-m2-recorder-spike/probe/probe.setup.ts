declare global {
  var __probeSetup: boolean | undefined;
  var __probeSetupFn: (() => string) | undefined;
}

globalThis.__probeSetup = true;
globalThis.__probeSetupFn = () => 'setup-ok';
