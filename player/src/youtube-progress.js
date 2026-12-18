import { collection } from './catalog.js';

function identity(video) {
  return { id: video && video.id, type: 'youtube', title: video && video.title };
}

// Keep the saved position useful across reloads without trusting arbitrary
// storage contents. A finished video starts over on the next play.
export function progressFromState(state) {
  const time = Number(state && state.time);
  const duration = Number(state && state.duration);
  if (!Number.isFinite(time) || !Number.isFinite(duration) || time < 0 || duration <= 0) return null;
  return { position: time >= duration * 0.95 ? 0 : Math.floor(time), duration };
}

// The collection is scoped by server (and profile when present), just like
// the movie history. Only small metadata and numeric positions are persisted.
export function createYoutubeProgress(scope) {
  const store = collection(scope, 'youtube');
  return {
    get(video) {
      return store.find(identity(video));
    },
    save(video, state) {
      if (!video || !video.id) return false;
      const progress = progressFromState(state);
      if (!progress) return false;
      if (!progress.position) return store.update(identity(video), true);
      return store.update({ ...identity(video), ...progress });
    },
    clear(video) {
      return store.update(identity(video), true);
    },
  };
}
