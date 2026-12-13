import { describe, expect, it } from 'vitest';
import * as rnwModule from 'react-native-web';

const { Platform, PixelRatio } = rnwModule as unknown as { Platform: { OS: string }; PixelRatio: { getFontScale(): number } };

// docs/limits.md says: Platform.OS is "web" on every device and the font scale is 1.
describe('what the web preview reports to the app (documented in docs/limits)', () => {
  it('Platform.OS is web, whatever device is picked', () => {
    expect(Platform.OS).toBe('web');
  });
  it('the font scale is 1', () => {
    expect(PixelRatio.getFontScale()).toBe(1);
  });
});
