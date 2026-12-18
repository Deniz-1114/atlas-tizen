import { describe, expect, it } from 'vitest';
import { youtubeAbrConfig } from './youtube.js';

describe('YouTube HLS quality defaults', () => {
  it('starts conservatively and upgrades as bandwidth measurements arrive', () => {
    expect(youtubeAbrConfig(true)).toMatchObject({
      enabled: true,
      defaultBandwidthEstimate: 500000,
      switchInterval: 4,
      bandwidthUpgradeTarget: 0.7,
      bandwidthDowngradeTarget: 0.95,
    });
  });

  it('honours the global auto-quality switch and keeps the TV safety cap', () => {
    expect(youtubeAbrConfig(false).enabled).toBe(false);
    expect(youtubeAbrConfig().restrictions).toEqual({ maxHeight: 1080 });
  });
});
