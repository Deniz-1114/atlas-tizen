/* Atlas Client — Local media screen: list, upload, play, delete */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  let state = { kind: 'all', items: [], extraDir: '', playlistUrl: '' };

  async function render(container, ctx) {
    state = { kind: 'all', items: [], extraDir: '', playlistUrl: '' };
    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">LOCAL MEDIA</div>
          <h1 class="screen-title">Media</h1>
          <p class="screen-sub">Audio & video served from the server's own folder (or an extra directory)</p>
        </div>
        <div class="screen-actions">
          <button class="btn focusable" id="btn-upload" type="button">${window.AtlasIcons.icon('upload', 18)}Upload</button>
        </div>
      </div>
      <div class="screen-actions" id="media-filters" style="gap:10px;margin-bottom:16px">
        <button class="chip active focusable" data-kind="all" type="button">All</button>
        <button class="chip focusable" data-kind="audio" type="button">Audio</button>
        <button class="chip focusable" data-kind="video" type="button">Video</button>
      </div>
      <div id="media-list" class="list"></div>
      <div style="margin-top:16px">
        <button class="btn ghost small focusable" id="btn-playlist" type="button">${window.AtlasIcons.icon('copy', 15)}Copy media.m3u URL</button>
      </div>
    `;

    container.querySelectorAll('#media-filters .chip').forEach(btn => {
      btn.addEventListener('click', (e) => {
        state.kind = e.currentTarget.dataset.kind;
        container.querySelectorAll('#media-filters .chip').forEach(b => b.classList.toggle('active', b.dataset.kind === state.kind));
        drawList(container, ctx);
      });
    });

    container.querySelector('#btn-upload').addEventListener('click', () => uploadModal(ctx));
    container.querySelector('#btn-playlist').addEventListener('click', () => {
      const url = ctx.api.mediaPlaylistUrl(state.kind === 'all' ? null : state.kind);
      util().copyText(url).then(ok => ctx.ui.toast(ok ? 'media.m3u URL copied' : 'Could not copy', ok ? 'success' : 'error'));
    });

    const refreshListener = () => { if (!container.isConnected) return; drawList(container, ctx); };
    window.addEventListener('atlas:media-refresh', refreshListener);
    if (ctx.cleanup) ctx.cleanup(() => window.removeEventListener('atlas:media-refresh', refreshListener));

    drawList(container, ctx);

    async function drawList(container, ctx) {
      const list = container.querySelector('#media-list');
      list.innerHTML = '<div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div>';
      try {
        const res = await ctx.api.mediaList(state.kind === 'all' ? null : state.kind, { timeout: 30000 });
        state.items = (res && res.items) || [];
        state.playlistUrl = (res && res.playlist_url) || '';
        state.extraDir = (res && res.extra_dir) || '';
      } catch (err) {
        list.innerHTML = HC().emptyState('Could not load media', util().escapeHtml(err && err.message || ''), 'folder');
        return;
      }
      renderList(container, ctx);
    }

    function renderList(container, ctx) {
      const list = container.querySelector('#media-list');
      const items = state.items;
      if (!items.length) {
        list.innerHTML = HC().emptyState('No local media', 'Upload audio or video files from the server itself, or point the server at a shared directory.', 'folder');
        return;
      }
      list.innerHTML = items.map(item => `
        <div class="media-card focusable" data-id="${util().escapeAttr(item.id)}" data-kind="${util().escapeAttr(item.kind)}" data-name="${util().escapeAttr(item.name)}" data-size="${item.size_bytes || 0}" data-deletable="${item.deletable ? '1' : ''}">
          <div class="media-thumb ${item.kind === 'video' ? 'video' : ''}">${window.AtlasIcons.icon(item.kind === 'video' ? 'film' : 'music', 30)}</div>
          <div class="media-info">
            <div class="media-name">${util().escapeHtml(item.name)}</div>
            <div class="media-meta">${util().escapeHtml(item.kind)} · ${util().fmtBytes(item.size_bytes)}${item.folder ? ' · ' + util().escapeHtml(item.folder) : ''}</div>
          </div>
          <button class="btn small primary focusable media-play" type="button">${window.AtlasIcons.icon('play', 17)}Play</button>
          ${item.deletable ? `<button class="btn small danger focusable media-del" type="button">${window.AtlasIcons.icon('trash', 17)}</button>` : ''}
        </div>`).join('');
      list.querySelectorAll('.media-play').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const card = btn.closest('.media-card');
          const item = findItem(card.dataset.id);
          if (item) playItem(item, ctx, container);
        });
      });
      list.querySelectorAll('.media-del').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const card = btn.closest('.media-card');
          const id = card.dataset.id;
          ctx.ui.confirm('Delete media', 'Delete <b>' + util().escapeHtml(findItem(id)?.name || id) + '</b> from the server?', 'Delete', { danger: true, onConfirm: async () => {
            try {
              await ctx.api.mediaDelete(id);
              ctx.ui.toast('Deleted', 'success');
              await drawList2(container, ctx);
            } catch (err) { ctx.ui.toast(err && err.message || 'Delete failed', 'error', 4200); }
          } });
        });
      });
      list.querySelectorAll('.media-card').forEach(card => {
        card.addEventListener('click', () => {
          const item = findItem(card.dataset.id);
          if (item) playItem(item, ctx, container);
        });
      });
    }

    function findItem(id) { return state.items.find(i => i.id === id); }
    function drawList2(c, ctx2) { return drawList(c, ctx2); }

    function playItem(item, ctx, container) {
      // Prefer the server-provided URL (already percent-encoded); fall back to building one.
      const url = ctx.api.mediaFileUrl(item);
      if (!url) { ctx.ui.toast('No URL available', 'error'); return; }
      if (item.kind === 'video') {
        ctx.player.playVideo(url, { title: item.name, sub: 'Video · ' + util().fmtBytes(item.size_bytes), art: '' });
      } else {
        ctx.player.playAudio(url, { title: item.name, sub: 'Audio · ' + util().fmtBytes(item.size_bytes), art: '' });
      }
    }
  }

  function uploadModal(ctx) {
    const hasPicker = typeof navigator.showOpenFilePicker === 'function';
    ctx.ui.modal({
      title: 'Upload media',
      sub: 'Uploads a new audio/video file to the server (max ~10 MB via browser, larger files should be uploaded from the server app)',
      body: `
        <div class="field">
          <label>File</label>
          <div id="upload-file-info" class="url-box" style="min-height:44px">${hasPicker ? 'No file chosen yet' : 'File picker unavailable in this runtime — use the server app or copy files into its folder'}</div>
        </div>
        <div class="field" style="margin-top:14px">
          <label>Destination folder (optional)</label>
          <div class="form-note">Uploads land in the server library automatically (audio/video/playlist).</div>
        </div>`,
      actions: [
        { label: 'Choose file', icon: 'folder', primary: true, onClick: () => pick(ctx) },
        { label: 'Close' },
      ],
      onMount: (root, handle) => {
        root.querySelector('[data-action]') && null;
      },
    });

    async function pick(ctx2) {
      if (!hasPicker) return;
      try {
        const [handle] = await navigator.showOpenFilePicker({ types: [{ description: 'Media files', accept: { 'audio/*': ['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav'], 'video/mp4': ['.mp4'], 'video/webm': ['.webm'], 'video/quicktime': ['.mov'], 'video/x-matroska': ['.mkv'], 'video/avi': ['.avi'], 'video/mp2t': ['.ts'] } }], multiple: false });
        const file = await handle.getFile();
        if (file.size > 500 * 1024 * 1024) { ctx2.ui.toast('File too large (500 MB limit)', 'error', 4200); return; }
        const info = root_fileInfo();
        info.textContent = `${file.name} · ${util().fmtBytes(file.size)}`;
        handleUpload(file, ctx2);
      } catch (err) {
        if (err && err.name !== 'AbortError') ctx2.ui.toast(err && err.message || 'Pick failed', 'error', 4200);
      }
    }

    function root_fileInfo() { return document.getElementById('upload-file-info'); }

    async function handleUpload(file, ctx2) {
      ctx2.ui.overlay('Uploading ' + file.name + '…');
      try {
        const blob = file;
        const res = await ctx2.api.mediaUpload(file.name, blob, { timeout: 600000 });
        ctx2.ui.hideOverlay();
        ctx2.ui.toast('Uploaded ' + (res && res.item ? res.item.name : file.name), 'success');
        window.dispatchEvent(new Event('atlas:back'));
        window.dispatchEvent(new Event('atlas:media-refresh'));
      } catch (err) {
        ctx2.ui.hideOverlay();
        ctx2.ui.toast(err && err.message || 'Upload failed', 'error', 4800);
      }
    }
  }

  window.Screens = window.Screens || {};
  window.Screens.media = { id: 'media', render };
})();
