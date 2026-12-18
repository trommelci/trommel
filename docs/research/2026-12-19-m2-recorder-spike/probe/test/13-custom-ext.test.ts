import { probeMsg } from '../src/sample.probe';

describe('custom .probe extension', () => {
  it('loads transformed .probe module with watched partial', () => {
    expect(probeMsg()).toBe('partial:part-ok');
  });
});
