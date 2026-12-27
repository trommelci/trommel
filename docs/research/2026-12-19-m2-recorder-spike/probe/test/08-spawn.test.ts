import { spawnSync } from 'node:child_process';

describe('spawnSync', () => {
  it('runs node -e 0', () => {
    const res = spawnSync(process.execPath, ['-e', '0']);
    expect(res.status).toBe(0);
  });
});
