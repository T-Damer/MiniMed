import { expect, it } from 'vitest';
import { directDemoRequested, takeDirectDemo } from '@/features/diary/dashboard/direct-demo';

it('keeps regular logins and QR links manual, starts the demo once per document', () => {
  for (const search of ['', '?demo=launch', '?profile=diaries&demo', '?profile=diaries']) {
    expect(directDemoRequested(search)).toBe(false);
    expect(takeDirectDemo(search)).toBe(false);
  }
  const demo = '?profile=diaries&demo=launch';
  expect(directDemoRequested(demo)).toBe(true);
  expect(takeDirectDemo(demo)).toBe(true);
  expect(takeDirectDemo(demo)).toBe(false);
});
