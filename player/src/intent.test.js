import { expect, it } from 'vitest';
import { INTENT_OPERATION, IntentError, MAX_PAYLOAD_BYTES, parseIntent } from './intent.js';

const base = 'http://192.168.1.10:8085';

function payload(obj) {
  return JSON.stringify(obj);
}

function expectInvalid(raw, message) {
  expect(() => parseIntent(raw)).toThrow(IntentError);
  if (message) expect(() => parseIntent(raw)).toThrow(message);
}

it('exposes the custom operation name shared by launcher and Atlas', () => {
  expect(INTENT_OPERATION).toBe('http://example.tizen.org/operation/atlas_play');
});

it('parses a valid movie payload and normalizes atlasBase', () => {
  const intent = parseIntent(
    payload({
      atlasBase: ' 192.168.1.10 ',
      item: { id: 123, type: 'movie', title: 'A Movie', original_title: 'Original', year: 2024 },
    }),
  );
  expect(intent.kind).toBe('movie');
  expect(intent.atlasBase).toBe(base);
  expect(intent.item).toEqual({
    id: 123,
    type: 'movie',
    title: 'A Movie',
    original_title: 'Original',
    year: '2024',
  });
});

it('parses a valid series payload with season/episode', () => {
  const intent = parseIntent(
    payload({
      atlasBase: base,
      item: {
        id: 456,
        type: 'series',
        title: 'A Series',
        original_title: 'Original',
        year: '2023',
        season: 2,
        episode: 4,
      },
    }),
  );
  expect(intent.kind).toBe('series');
  expect(intent.item).toEqual({
    id: 456,
    type: 'series',
    title: 'A Series',
    original_title: 'Original',
    year: '2023',
    season: 2,
    episode: 4,
  });
});

it('parses a valid anime payload (series-like with season/episode)', () => {
  const intent = parseIntent(
    payload({
      atlasBase: 'tv.local:8090',
      item: { id: 789, type: 'anime', title: 'A Manga', original_title: '', year: 2022, season: 1, episode: 3 },
    }),
  );
  expect(intent.kind).toBe('anime');
  expect(intent.atlasBase).toBe('http://tv.local:8090');
  expect(intent.item).toMatchObject({ season: 1, episode: 3, type: 'anime', original_title: '' });
});

it('parses a valid live payload and normalizes the id', () => {
  const intent = parseIntent(payload({ atlasBase: ' tv.local ', channel_id: '  channel-42  ' }));
  expect(intent.kind).toBe('live');
  expect(intent.channelId).toBe('channel-42');
});

it('maps bare hosts to the default 8085 port and defaults HTTPS paths', () => {
  const bare = parseIntent(payload({ atlasBase: '192.168.1.10', channel_id: 'x' }));
  expect(bare.atlasBase).toBe('http://192.168.1.10:8085');
  const https = parseIntent(payload({ atlasBase: 'https://tv.local/atlas/', channel_id: 'x' }));
  expect(https.atlasBase).toBe('https://tv.local/atlas');
});

it('rejects malformed or missing payloads', () => {
  expectInvalid('', 'payload is required');
  expectInvalid('not json', 'not valid JSON');
  expectInvalid('[]', 'must be a JSON object');
  expectInvalid('null', 'must be a JSON object');
  expectInvalid('42', 'must be a JSON object');
});

it('rejects credential-bearing, query-bearing or fragment-bearing URLs', () => {
  for (const bad of [
    'http://user:pass@tv.local',
    'tv.local?token=secret',
    'tv.local#frag',
    'tv.local?token=a&token=b',
  ]) {
    expectInvalid(payload({ atlasBase: bad, channel_id: 'x' }), 'not a valid server address');
  }
});

it('rejects oversized payloads', () => {
  const huge = 'x'.repeat(MAX_PAYLOAD_BYTES + 1);
  expectInvalid(huge, 'too large');
  // A payload just under the limit still parses.
  const padded = JSON.stringify({
    atlasBase: base,
    channel_id: 'x',
    filler: 'a'.repeat(MAX_PAYLOAD_BYTES - 200),
  });
  // filler is not a recognized field, but must be ignored by the parser.
  expect(() => parseIntent(padded)).not.toThrow();
});

it('rejects missing or unsupported items', () => {
  expectInvalid(payload({ atlasBase: base }), 'item or channel_id');
  expectInvalid(payload({ atlasBase: base, item: {} }), 'type');
  expectInvalid(payload({ atlasBase: base, item: { type: 'tv', id: 1, title: 'X' } }), 'type');
  expectInvalid(payload({ atlasBase: base, item: { type: 'movie', title: 'X' } }), 'id');
  expectInvalid(payload({ atlasBase: base, item: { type: 'movie', id: 0, title: 'X' } }), 'id');
  expectInvalid(payload({ atlasBase: base, item: { type: 'movie', id: -5, title: 'X' } }), 'id');
  expectInvalid(payload({ atlasBase: base, item: { type: 'movie', id: 1.5, title: 'X' } }), 'id');
  expectInvalid(payload({ atlasBase: base, item: { type: 'movie', id: 1 } }), 'title');
  expectInvalid(payload({ atlasBase: base, item: { type: 'movie', id: 1, title: '   ' } }), 'title');
});

it('rejects series and anime without positive season/episode', () => {
  for (const item of [
    { type: 'series', id: 1, title: 'S', season: 0, episode: 1 },
    { type: 'series', id: 1, title: 'S', season: 1 },
    { type: 'series', id: 1, title: 'S', episode: 1 },
    { type: 'series', id: 1, title: 'S', season: 1.5, episode: 1 },
    { type: 'anime', id: 1, title: 'A', season: 1, episode: 0 },
    { type: 'anime', id: 1, title: 'A', season: '2', episode: 1 },
  ]) {
    // Any one of the season/episode fields may be the first to fail.
    expectInvalid(payload({ atlasBase: base, item }), 'must be a positive integer');
  }
});

it('rejects invalid field types', () => {
  expectInvalid(
    payload({ atlasBase: base, item: { type: 'movie', id: 1, title: 'X', original_title: 42 } }),
    'original_title',
  );
  expectInvalid(payload({ atlasBase: base, item: { type: 'movie', id: 1, title: 'X', year: true } }), 'year');
  expectInvalid(payload({ atlasBase: base, channel_id: 42 }), 'channel_id');
  expectInvalid(payload({ atlasBase: base, channel_id: '  ' }), 'channel_id');
});

it('rejects payloads that mix item and channel_id', () => {
  expectInvalid(
    payload({ atlasBase: base, item: { type: 'movie', id: 1, title: 'X' }, channel_id: 'y' }),
    'exactly one',
  );
});

it('rejects a missing atlasBase', () => {
  expectInvalid(payload({ channel_id: 'x' }), 'atlasBase');
  expectInvalid(payload({ atlasBase: '   ', channel_id: 'x' }), 'atlasBase');
});
