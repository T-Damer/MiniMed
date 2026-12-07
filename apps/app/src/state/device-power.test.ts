import { describe, expect, it } from 'vitest';
import { conservePower, isLowEndDevice } from '@/state/device-power';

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
  it('detects low-end devices and Save-Data mode for static hero fallback', () => {
    expect(isLowEndDevice({ deviceMemory: 2, hardwareConcurrency: 8 })).toBe(true);
    expect(isLowEndDevice({ deviceMemory: 3, hardwareConcurrency: 8 })).toBe(true);
    expect(isLowEndDevice({ deviceMemory: 8, hardwareConcurrency: 2 })).toBe(true);
    expect(
      isLowEndDevice({ deviceMemory: 8, hardwareConcurrency: 8, connection: { saveData: true } }),
    ).toBe(true);
    expect(isLowEndDevice({ deviceMemory: 4, hardwareConcurrency: 4 })).toBe(false);
    expect(isLowEndDevice({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
    expect(isLowEndDevice({})).toBe(false);
  });
});
