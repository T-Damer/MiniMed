import { describe, expect, it } from 'vitest';
import { isIosNonPwaBrowser } from '@/state/ios-install-hint';

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 16; 23127PN0CC) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';

describe('isIosNonPwaBrowser', () => {
  it('returns true for iPhone Safari tab (non-standalone, non-native)', () => {
    expect(
      isIosNonPwaBrowser({
        userAgent: IPHONE_UA,
        standalone: false,
        displayModeStandalone: false,
        isNativePlatform: false,
      }),
    ).toBe(true);
  });

  it('returns false once installed as an iOS Home-Screen PWA or running natively', () => {
    expect(
      isIosNonPwaBrowser({
        userAgent: IPHONE_UA,
        standalone: true,
        displayModeStandalone: false,
        isNativePlatform: false,
      }),
    ).toBe(false);
    expect(
      isIosNonPwaBrowser({
        userAgent: IPHONE_UA,
        standalone: false,
        displayModeStandalone: true,
        isNativePlatform: false,
      }),
    ).toBe(false);
    expect(
      isIosNonPwaBrowser({
        userAgent: IPHONE_UA,
        standalone: false,
        displayModeStandalone: false,
        isNativePlatform: true,
      }),
    ).toBe(false);
  });

  it('returns false on Android and desktop browsers', () => {
    expect(
      isIosNonPwaBrowser({
        userAgent: ANDROID_UA,
        standalone: false,
        displayModeStandalone: false,
        isNativePlatform: false,
      }),
    ).toBe(false);
    expect(
      isIosNonPwaBrowser({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        platform: 'MacIntel',
        maxTouchPoints: 0,
        standalone: false,
        displayModeStandalone: false,
        isNativePlatform: false,
      }),
    ).toBe(false);
  });
});
