import { describe, expect, it } from 'vitest';
import { conservePower } from '@/state/device-power';

describe('decorative video power policy', () => {
  it('pauses for system saver even with a full battery', () => {
    expect(conservePower({ powerSave: true, batteryLevel: 1 })).toBe(true);
  });
  it('pauses at and below 20%, without treating an unknown level as empty', () => {
    expect(conservePower({ powerSave: false, batteryLevel: 0.2 })).toBe(true);
    expect(conservePower({ powerSave: false, batteryLevel: 0 })).toBe(true);
    expect(conservePower({ powerSave: false, batteryLevel: 0.21 })).toBe(false);
    expect(conservePower({ powerSave: false })).toBe(false);
  });
});
