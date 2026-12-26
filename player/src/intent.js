import { serverAddress } from './server.js';

// The one custom Tizen app-control operation that the launcher uses to hand
// Atlas a playback request. The launcher and Atlas must agree on the name.
export const INTENT_OPERATION = 'http://example.tizen.org/operation/atlas_play';

// The control payload arrives as a single JSON string under the "payload"
// key of Tizen ApplicationControlData, with no nested objects. Keep the
// accepted surface small so a misbehaving launcher cannot shove unbounded
// data into the app.
export const MAX_PAYLOAD_BYTES = 4096;
export const MAX_TITLE_BYTES = 200;

export class IntentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'IntentError';
  }
}

function fail(message) {
  throw new IntentError(message);
}

function toPositiveInteger(value, field) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    fail(field + ' must be a positive integer');
  }
  return value;
}

function validateItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    fail('item must be an object');
  }
  const type = raw.type;
  if (type !== 'movie' && type !== 'series' && type !== 'anime') {
    fail('item.type must be "movie", "series" or "anime"');
  }
  const id = raw.id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    fail('item.id must be a positive integer (TMDB ID)');
  }
  const title = raw.title;
  if (typeof title !== 'string' || !title.trim()) {
    fail('item.title is required');
  }
  if (title.trim().length > MAX_TITLE_BYTES) {
    fail('item.title is too long');
  }

  let original_title = '';
  if (raw.original_title !== undefined && raw.original_title !== null) {
    if (typeof raw.original_title !== 'string') fail('item.original_title must be a string');
    original_title = raw.original_title;
  }

  let year = '';
  if (raw.year !== undefined && raw.year !== null && raw.year !== '') {
    if (typeof raw.year === 'number' && Number.isSafeInteger(raw.year) && raw.year > 0) {
      year = String(raw.year);
    } else if (typeof raw.year === 'string' && raw.year.trim()) {
      year = raw.year.trim();
    } else {
      fail('item.year must be a number or string');
    }
  }

  const item = { id, type, title: title.trim(), original_title, year };

  if (type === 'series' || type === 'anime') {
    item.season = toPositiveInteger(raw.season, 'item.season');
    item.episode = toPositiveInteger(raw.episode, 'item.episode');
  }

  return item;
}

function validateAtlasBase(raw) {
  if (typeof raw !== 'string' || !raw.trim()) fail('atlasBase is required');
  let base;
  try {
    // Server normalization: bare host → :8085 default, plus rejection of
    // embedded credentials, query and fragment.
    base = serverAddress(raw);
  } catch {
    fail('atlasBase is not a valid server address (no credentials, query or fragment allowed)');
  }
  if (!base) fail('atlasBase is not a valid server address');
  return base;
}

// Parse and validate the raw control payload into a normalized intent.
// Throws IntentError with a user-readable message on any violation.
export function parseIntent(raw) {
  if (typeof raw !== 'string' || !raw.trim()) fail('payload is required');
  if (raw.length > MAX_PAYLOAD_BYTES) fail('payload is too large');

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail('payload is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('payload must be a JSON object');
  }

  const hasItem = parsed.item !== undefined && parsed.item !== null;
  const hasChannel = parsed.channel_id !== undefined && parsed.channel_id !== null;
  if (hasItem && hasChannel) fail('payload must contain exactly one of item or channel_id');
  if (!hasItem && !hasChannel) fail('payload must contain item or channel_id');

  const atlasBase = validateAtlasBase(parsed.atlasBase);

  if (hasItem) {
    const item = validateItem(parsed.item);
    return { kind: item.type, atlasBase, item };
  }

  const channelId = parsed.channel_id;
  if (typeof channelId !== 'string' || !channelId.trim()) {
    fail('channel_id must be a non-empty string');
  }
  return { kind: 'live', atlasBase, channelId: channelId.trim() };
}
