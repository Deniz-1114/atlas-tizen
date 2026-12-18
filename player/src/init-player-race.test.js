import { afterEach, describe, expect, it, vi } from 'vitest';

// Hoisted state: the first Shaka instance is the boot's initPlayer (whose
// attach wedges for 8s), later instances are tunes that own the element.
const instances = vi.hoisted(() => []);

vi.mock('shaka-player', () => ({
  default: {
    polyfill: { installAll() {} },
    Player: class FakePlayer {
      constructor() {
        this.destroyCalls = 0;
        instances.push(this);
      }
      static isBrowserSupported() {
        return true;
      }
      getNetworkingEngine() {
        return null;
      }
      configure() {}
      addEventListener() {}
      async unload() {}
      async destroy() {
        this.destroyCalls++;
      }
      async attach() {
        // First attach (boot) never settles — the wedged-first-attach case.
        if (instances.length === 1) return new Promise(() => {});
        return Promise.resolve();
      }
      load() {}
    },
  },
}));

import { getPlayer, initPlayer } from './player.js';

const el = {
  addEventListener() {},
  removeEventListener() {},
  load() {},
  pause() {},
  classList: { add() {}, remove() {} },
};

describe('initPlayer stale attach race', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    instances.length = 0;
  });

  it('a late boot attach timeout does not destroy or null the current tune player', async () => {
    vi.useFakeTimers();

    // Boot: initPlayer races an attach that never settles.
    const boot = initPlayer(el);
    // Tune starts before the boot timeout fires; the tune attach resolves.
    const tuneDetach = initPlayer(el);
    expect(await tuneDetach).toBe(true);
    expect(getPlayer()).toBe(instances[1]);

    // The boot attach timeout fires here — the boot frame must not kill
    // the tune's player.
    await vi.advanceTimersByTimeAsync(8100);
    expect(await boot).toBe(false);
    expect(getPlayer()).toBe(instances[1]);
    expect(instances[0].destroyCalls).toBe(0);
  });
});
