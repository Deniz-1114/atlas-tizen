import { describe, expect, it } from 'vitest';
import { youtubeAbrConfig } from './youtube.js';

describe('YouTube HLS quality defaults', () => {
  it('starts with a useful estimate and adapts without flapping', () => {
    expect(youtubeAbrConfig(true)).toMatchObject({
      enabled: true,
      defaultBandwidthEstimate: 2000000,
      switchInterval: 4,
      bandwidthUpgradeTarget: 0.8,
      bandwidthDowngradeTarget: 0.95,
    });
  });

  it('honours the global auto-quality switch and keeps the TV safety cap', () => {
    expect(youtubeAbrConfig(false).enabled).toBe(false);
    expect(youtubeAbrConfig().restrictions).toEqual({ maxHeight: 1080 });
  });
});
