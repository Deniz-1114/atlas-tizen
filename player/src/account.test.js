import { afterEach, expect, it, vi } from 'vitest';
import { signIn } from './account.js';
import { liveEntries, libraryTitles, movieChannel } from './catalog.js';
import { applyCaptions, captionStyle } from './subtitles.js';

const base = 'https://example.test/atlas';
const user = { id: 42, username: 'viewer' };
const login = { status: 'ok', user, token: 'memory-only' };
afterEach(() => vi.unstubAllGlobals());

it('verifies identity before returning a session, without following redirects or persisting credentials', async () => {
  const storage = { setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(login))
      .mockResolvedValueOnce(Response.json({ user }))
      .mockResolvedValueOnce(Response.json([])),
  );
  const session = await signIn(base, ' viewer ', ' pass ');
  expect(fetch.mock.calls[0]).toEqual([
    base + '/api/auth/login',
    expect.objectContaining({
      redirect: 'error',
      method: 'POST',
      credentials: 'omit',
      body: JSON.stringify({ username: 'viewer', password: ' pass ' }),
    }),
  ]);
  expect(session.id).toBe(user.id);
  expect(JSON.stringify(session)).not.toContain(login.token);
  expect(storage.setItem).not.toHaveBeenCalled();
  await session.request('library');
  expect(fetch.mock.calls[1][0]).toBe(base + '/api/auth/me');
  expect(fetch.mock.calls[2]).toEqual([
    base + '/api/library',
    expect.objectContaining({
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: 'Bearer memory-only' },
    }),
  ]);
  expect(() => session.request('../stream')).toThrow();
});

it('rejects wrong passwords, malformed sessions and identity mismatches', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ...login, token: '' }))
      .mockResolvedValueOnce(Response.json(login))
      .mockResolvedValueOnce(Response.json({ user: { id: 43 } })),
  );
  await expect(signIn(base, 'viewer', '')).rejects.toThrow('password');
  await expect(signIn(base, 'viewer', 'pass')).rejects.toMatchObject({ status: 401 });
  await expect(signIn(base, 'viewer', 'pass')).rejects.toThrow('valid session');
  await expect(signIn(base, 'viewer', 'pass')).rejects.toThrow('confirm');
});

it('uses channel IDs and TMDB IDs, not account IDs or arbitrary stream URLs', () => {
  const [station] = liveEntries(base, {
    channels: [{ name: 'A', id: 'tv:abc&1', clean_group: 'News', url: 'https://other.test' }],
  });
  expect(station.url).toBe(base + '/live/stream?id=tv%3Aabc%261');
  expect(station.group).toBe('News');
  const [item] = libraryTitles([{ id: 'row', tmdb_id: 234, title: 'Show', type: 'tv' }]);
  expect(item.type).toBe('series');
  expect(movieChannel(base, item).url).toContain('tmdb_id=234');
});

it('applies only preset subtitle styles and resets timing on the next default tune', () => {
  const style = {};
  vi.stubGlobal('document', { getElementById: () => style });
  expect(captionStyle({ captionSize: 'invalid', captionColor: 'red;display:none' })).toBe('');
  expect(applyCaptions({ captionColor: 'yellow', captionDelay: 'earlyHalf' }).subtitleDelay).toBe(-0.5);
  expect(style.textContent).toContain('#video::cue {color:#ffed72}');
  expect(applyCaptions({ captionDelay: 'late2' }).subtitleDelay).toBe(2);
  expect(applyCaptions({}).subtitleDelay).toBe(0);
  expect(style.textContent).toBe('');
});
