/* Atlas Client — shared VOD details modal (used by Home and Library screens) */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  async function loadLibraryIds(ctx) {
    try {
      const items = await ctx.api.libraryList({ timeout: 15000 });
      return Array.isArray(items) ? items : [];
    } catch (e) { return []; }
  }

  function isInLibrary(items, id, type) {
    return (items || []).find(it => Number(it.tmdb_id) === Number(id) && it.type === type) || null;
  }

  function open(id, type, ctx) {
    if (!id) { ctx.ui.toast('Missing title id', 'error'); return; }
    ctx.ui.overlay('Loading title…');

    const itemType = type === 'series' ? 'series' : 'movie';
    // TMDB-type mapping: server uses "anime" for anime, "movie"/"series" elsewhere.
    const vodType = itemType === 'series' ? 'series' : (type === 'anime' ? 'anime' : itemType);
    const tmdbType = type === 'anime' ? 'tv' : (vodType === 'series' ? 'series' : 'movie');

    Promise.all([
      ctx.api.tmdbDetails(id, tmdbType, { timeout: 30000 }).catch(() => null),
      loadLibraryIds(ctx),
    ]).then(([det, library]) => {
      ctx.ui.hideOverlay();
      if (!det) { ctx.ui.toast('Could not load title details', 'error', 4200); return; }
      renderModal(det, vodType, library, ctx);
    }).catch(err => {
      ctx.ui.hideOverlay();
      ctx.ui.toast(err && err.message || 'Could not load title details', 'error', 4200);
    });

    function renderModal(det, vodType2, library, ctx) {
      const title = det.title || det.original_title || 'Untitled';
      const backdropUrl = det.backdrop_url || det.poster_url || '';
      const poster = det.poster_url || '';
      const year = det.year || '';
      const rating = det.rating || 0;
      const overview = det.overview || '';
      const seasons = (det.seasons || []).filter(s => s && s.season_number > 0);
      const inLib = isInLibrary(library, det.id, vodType2);
      const provOptions = (inLib && inLib.working_providers ? inLib.working_providers : []).filter(Boolean);
      let currentSeason = seasons.length ? seasons[0].season_number : 0;
      let currentEpisode = 1;
      let selectedProvider = inLib ? (inLib.selected_provider || 'auto') : 'auto';
      let selectedAudio = '';
      let sourcesCache = null;
      let sourcesInflight = null;

      const seasonEpisodeCounts = {};
      for (const s of seasons) {
        const n = Number(s && s.season_number) || 0;
        const c = Number(s && s.episode_count) || 0;
        if (n > 0 && c > 0) seasonEpisodeCounts[n] = c;
      }
      const isSeries = vodType2 === 'series' || vodType2 === 'anime';
      const seasonCount = (n) => seasonEpisodeCounts[n] || 0;

      // Build a PlaybackArgs-like object the store + player understand.
      function buildArgs(s, e) {
        const isSeriesPlay = vodType2 === 'series' || vodType2 === 'anime';
        const subtitle = isSeriesPlay ? `S${pad(s)}E${pad(e)}` : '';
        return {
          isLive: false,
          mediaType: vodType2,
          tmdbId: det.id,
          title,
          originalTitle: det.original_title || '',
          year: year || '',
          season: isSeriesPlay ? (s || 1) : 1,
          episode: isSeriesPlay ? (e || 1) : 1,
          totalEpisodes: isSeriesPlay ? (seasonCount(s) || 1) : 1,
          seasonEpisodeCounts: Object.assign({}, seasonEpisodeCounts),
          posterUrl: poster,
          backdropUrl: backdropUrl,
          subtitle,
        };
      }

      function audioBadge(it) {
        if (it && it.audio_label) return it.audio_label;
        if (it && it.audio_type === 'dub') return 'Dublaj';
        if (it && it.audio_type === 'sub') return 'Altyazı';
        if (it && it.audio_type === 'en_dub') return 'Dublaj (EN)';
        return '';
      }

      // ── Kaynaklar (stream sources) panel ─────────────────────
      function currentSeasonRef() { return currentSeason; }
      function currentEpisodeRef() { return currentEpisode; }

      async function loadSources() {
        if (sourcesCache) {
          const sp = selectedProvider;
          return sourcesCache.map(it => ({ ...it, current: it.id === sp }));
        }
        if (sourcesInflight) return sourcesInflight;
        const params = {
          type: vodType2, tmdbId: det.id, title,
          originalTitle: det.original_title, year,
          season: currentSeasonRef() || 1,
          episode: currentEpisodeRef() || 1,
        };
        sourcesInflight = ctx.api.sources(params, { timeout: 30000 })
          .then(res => {
            const list = (res && res.sources) || [];
            sourcesCache = [
              { id: 'auto', title: 'Auto (best available)', sub: 'Server picks the best working source', audioType: 'auto' },
              ...list.map(it => ({
                id: String(it.provider_id || 'auto'),
                title: it.provider_name || it.provider_id || 'Source',
                sub: [it.quality, it.format, it.has_subtitles ? 'Subtitles' : '', audioBadge(it), it.title && it.title !== it.provider_name ? it.title : ''].filter(Boolean).join(' · '),
                alive: true,
                health: 'ok',
                audioType: it.audio_type || '',
                audioLabel: it.audio_label || '',
              })),
            ];
            const sp = selectedProvider;
            return sourcesCache.map(it => ({ ...it, current: it.id === sp }));
          })
          .catch(() => [])
          .finally(() => { sourcesInflight = null; });
        return sourcesInflight;
      }

      function sourcesConfig() {
        return { label: 'Kaynaklar', items: null, load: loadSources, onSelect: onSelectSource, currentPref: selectedProvider };
      }

      function onSelectSource(item) {
        const id = (item && item.id) ? item.id : 'auto';
        const audioType = (item && item.audioType) ? item.audioType : '';
        selectedProvider = id;
        selectedAudio = audioType;
        sourcesCache = null;
        if (inLib) {
          try { ctx.api.libraryProvider(inLib.id, id).catch(() => {}); } catch (e) {}
        }
        doPlay(currentSeasonRef(), currentEpisodeRef(), id, audioType);
      }

      function doPlay(season, episode, provider, audio) {
        const s = season || 1;
        const e = episode || 1;
        const isSeriesPlay = vodType2 === 'series' || vodType2 === 'anime';
        const titleSub = isSeriesPlay ? `S${pad(s)}E${pad(e)}` : '';
        const providerParam = provider || (inLib ? (inLib.selected_provider || 'auto') : 'auto');
        const audioParam = audio !== undefined ? audio : (selectedAudio || 'auto');
        const url = ctx.api.streamUrl({ type: vodType2, tmdbId: det.id, title, originalTitle: det.original_title, year, season: s, episode: e, provider: providerParam, audio: audioParam === 'auto' ? undefined : audioParam });
        const subBase = { type: vodType2, tmdbId: det.id, title, originalTitle: det.original_title, year, lang: 'tr', format: 'vtt', provider: providerParam };
        if (isSeriesPlay) { subBase.season = s; subBase.episode = e; }
        const subs = [{ url: ctx.api.subtitleUrl(subBase), label: 'Türkçe', lang: 'tr', default: true }];
        const args = buildArgs(s, e);
        const meta = { title: `${title}${titleSub ? ' — ' + titleSub : ''}`, sub: year + ' · ' + vodType2, art: poster, subs };
        const playOpts = {
          sources: sourcesConfig(),
          provider: providerParam === 'auto' ? null : providerParam,
          continueWatching: args,
          onNext: (next) => {
            const ns = (next && next.season) || s;
            const ne = (next && next.episode) || e;
            doPlay(ns, ne, providerParam, audioParam);
          },
        };
        return ctx.player.playVideo(url, meta, playOpts);
      }

      const modal = ctx.ui.modal({
        title: title,
        wide: true,
        sub: `<span class="kicker">${util().escapeHtml(vodType2)}</span> ${year ? `<span class="chip">${util().escapeHtml(year)}</span>` : ''} ${rating ? `<span class="chip good">★ ${Number(rating).toFixed(1)}</span>` : ''}`,
        body: `
          <div style="display:flex;gap:20px;align-items:flex-start">
            ${poster ? `<img src="${util().escapeAttr(poster)}" alt="${util().escapeAttr(title)}" loading="lazy" decoding="async" onerror="this.style.display='none'" style="width:132px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,0.5);flex-shrink:0">` : ''}
            <div style="flex:1;min-width:0">
              ${overview ? `<p class="modal-sub" style="line-height:1.55">${util().escapeHtml(overview)}</p>` : `<p class="modal-sub" style="opacity:.7">No description available.</p>`}
              ${seasons.length ? `<div style="margin-top:14px" id="episodes-summary"></div>` : ''}
            </div>
          </div>
          <div class="modal-section">
            <div class="eyebrow">Playback</div>
            <div class="list" style="margin-top:10px">
              <button class="list-row focusable" id="vod-play-btn" type="button">
                ${window.AtlasIcons.icon('play', 22)}
                <div class="grow"><div class="row-title" id="vod-play-label">${seasons.length ? 'Play S01E01' : 'Play film'}</div><div class="row-sub">Streams via the server · /stream/resolve</div></div>
              </button>
              ${seasons.length ? `
                <button class="list-row focusable" id="vod-seasons-btn" type="button">
                  ${window.AtlasIcons.icon('calendar', 22)}
                  <div class="grow"><div class="row-title">Seasons & episodes</div><div class="row-sub">${seasons.length} seasons available</div></div>
                </button>
              ` : ''}
              ${inLib ? `
                <button class="list-row focusable" id="vod-library-btn" type="button">
                  ${window.AtlasIcons.icon('heart', 22)}
                  <div class="grow"><div class="row-title">In library — remove</div><div class="row-sub">Removes from ${util().escapeHtml(vodType2)} library</div></div>
                </button>
              ` : `
                <button class="list-row focusable" id="vod-library-btn" type="button">
                  ${window.AtlasIcons.icon('plus', 22)}
                  <div class="grow"><div class="row-title">Add to library</div><div class="row-sub">Saved for your playlist</div></div>
                </button>
              `}
              ${inLib ? `
                <button class="list-row focusable" id="vod-provider-btn" type="button">
                  ${window.AtlasIcons.icon('sliders', 22)}
                  <div class="grow"><div class="row-title">Preferred provider</div><div class="row-sub">${inLib.selected_provider ? util().escapeHtml(inLib.selected_provider) : 'Auto'} · ${provOptions.length || 'any'} working</div></div>
                </button>
              ` : ''}
              <button class="list-row focusable" id="vod-copy-btn" type="button">
                ${window.AtlasIcons.icon('copy', 22)}
                <div class="grow"><div class="row-title">Copy VOD playlist URL</div><div class="row-sub">For VLC / Kodi / Infuse</div></div>
              </button>
            </div>
          </div>
          <div id="vod-season-zone"></div>`,
        actions: [
          { label: 'Close' },
        ],
        onMount: (root) => {
          const seasonZone = root.querySelector('#vod-season-zone');
          const playBtn = root.querySelector('#vod-play-btn');
          const playLabel = root.querySelector('#vod-play-label');

          playBtn && playBtn.addEventListener('click', () => {
            if (vodType2 === 'series' || vodType2 === 'anime') {
              doPlay(currentSeasonRef(), currentEpisodeRef());
            } else {
              doPlay(1, 1);
            }
            closeModal();
          });


          // Seasons button → expand season list
          const seasonsBtn = root.querySelector('#vod-seasons-btn');
          if (seasonsBtn) {
            seasonsBtn.addEventListener('click', () => renderSeasonZone(root, seasonZone, seasons, det, currentSeasonRef, (s, eps) => {
              currentSeason = s;
              currentEpisode = eps;
              playLabel.textContent = `${det.title} — S${pad(s)}E${pad(eps)}`;
            }));
          }

          // Library toggle
          const libBtn = root.querySelector('#vod-library-btn');
          if (libBtn) {
            libBtn.addEventListener('click', async () => {
              if (inLib) {
                ctx.ui.overlay('Removing…');
                try {
                  await ctx.api.libraryRemove(inLib.id);
                  ctx.ui.hideOverlay();
                  ctx.ui.toast('Removed from library', 'success');
                  closeModal();
                } catch (err) {
                  ctx.ui.hideOverlay();
                  ctx.ui.toast(err && err.message || 'Could not remove', 'error', 4200);
                }
              } else {
                ctx.ui.overlay('Adding…');
                try {
                  await ctx.api.libraryAdd({ tmdb_id: det.id, title, year, type: vodType2, poster_url: poster, backdrop_url: backdropUrl, overview: det.overview || '' });
                  ctx.ui.hideOverlay();
                  ctx.ui.toast('Added to library', 'success');
                  closeModal();
                } catch (err) {
                  ctx.ui.hideOverlay();
                  ctx.ui.toast(err && err.message || 'Could not add', 'error', 4200);
                }
              }
            });
          }

          // Provider picker (only if in library)
          const provBtn = root.querySelector('#vod-provider-btn');
          if (provBtn) {
            provBtn.addEventListener('click', () => {
              const options = provOptions.length ? provOptions : [];
              ctx.ui.modal({
                title: 'Preferred provider',
                sub: 'Working providers for this title — used when resolving a stream',
                wide: true,
                body: `<div class="grid grid-2">${['auto', ...options].map(p => `
                  <button class="list-row focusable" data-prov="${util().escapeAttr(p)}" type="button">
                    ${window.AtlasIcons.icon(p === 'auto' ? 'bolt' : 'sliders', 18)}
                    <div class="grow"><div class="row-title">${util().escapeHtml(p === 'auto' ? 'Auto (best available)' : providerName(p))}</div></div>
                    ${inLib && inLib.selected_provider === p ? window.AtlasIcons.icon('check', 18) : ''}
                  </button>`).join('')}</div>`,
                actions: [{ label: 'Close' }],
                onMount: (root2) => {
                  root2.querySelectorAll('.list-row').forEach(btn => {
                    btn.addEventListener('click', async () => {
                      const p = btn.dataset.prov;
                      try {
                        await ctx.api.libraryProvider(inLib.id, p);
                        ctx.ui.toast(`Provider set: ${p}`, 'success');
                        closeModal2();
                      } catch (err) {
                        ctx.ui.toast(err && err.message || 'Could not set provider', 'error', 4200);
                      }
                    });
                  });
                },
              });
              // Close helper for the nested picker: closes only the picker.
              function closeModal2() {
                const stack = document.getElementById('modal-root');
                // closeModal is bound to the top of the modal stack (the picker); details modal is still below.
                window.dispatchEvent(new Event('atlas:back'));
              }
            });
          }

          // Copy playlist URL (full season/episode range for series)
          root.querySelector('#vod-copy-btn').addEventListener('click', () => {
            const url = ctx.api.playlistUrl({ id: inLib ? inLib.id : title, type: vodType2, provider: inLib ? (inLib.selected_provider || 'auto') : 'auto' });
            util().copyText(url).then(ok => ctx.ui.toast(ok ? 'Playlist URL copied' : 'Could not copy URL', ok ? 'success' : 'error'));
          });

          // Catch replay of modal on mount
          function closeModal() { window.dispatchEvent(new Event('atlas:back')); }
        },
      });

      return modal;
    }

    function pad(n) { return String(n).padStart(2, '0'); }

    function providerName(id) {
      const providers = det && det.providers;
      if (providers && providers.length) {
        const m = {};
        providers.forEach(p => { if (p && p.id) m[p.id] = p.title || p.name || p.id; });
        if (m[id]) return m[id];
      }
      return id;
    }

    function renderSeasonZone(root, zone, seasons, det, selectedSeasonRef, onPick) {
      // seasons: [{season_number, episode_count, ...}]
      zone.innerHTML = `
        <div class="modal-section">
          <div class="eyebrow">Seasons</div>
          <div class="grid grid-3" style="margin-top:12px">
            ${seasons.map((s, i) => `
              <button class="chip focusable" data-season="${s.season_number}" style="justify-content:flex-start;padding:14px 18px;font-size:17px" type="button">
                ${window.AtlasIcons.icon('calendar', 15)} S${pad(s.season_number)} · ${util().escapeHtml(s.name || 'Season ' + s.season_number)}
                <span class="muted" style="margin-left:auto">${s.episode_count || '—'} eps</span>
              </button>`).join('')}
          </div>
          <div id="vod-eps" style="margin-top:14px"></div>
        </div>`;
      const epsBox = zone.querySelector('#vod-eps');

      function loadSeason(seasonNum) {
        ctx.ui.overlay('Loading season…');
        ctx.api.tmdbSeason(det.id, seasonNum, { timeout: 20000 }).then(res => {
          ctx.ui.hideOverlay();
          const list = (res && res.episodes) || [];
          epsBox.innerHTML = list.length ? `<div class="grid grid-3">${list.map((ep, i) => `
            <button class="list-row focusable" data-episode="${ep.episode_number}" type="button">
              ${window.AtlasIcons.icon('film', 18)}
              <div class="grow"><div class="row-title">S${pad(seasonNum)}E${pad(ep.episode_number)}</div><div class="row-sub">${util().escapeHtml(ep.name || '')}</div></div>
            </button>`).join('')}</div>` : `<p class="form-note">No episodes found.</p>`;
          epsBox.querySelectorAll('.list-row').forEach(btn => {
            btn.addEventListener('click', () => {
              const n = parseInt(btn.dataset.episode || '1', 10);
              const onPick2 = () => onPick(seasonNum, n);
              onPick2();
              // keep zone open; player click will do the play
            });
          });
          onPick(seasonNum, 1);
        }).catch(err => {
          ctx.ui.hideOverlay();
          epsBox.innerHTML = `<p class="form-note">Could not load season: ${util().escapeHtml(err && err.message || '')}</p>`;
        });
      }

      zone.querySelectorAll('[data-season]').forEach(btn => {
        btn.addEventListener('click', () => loadSeason(parseInt(btn.dataset.season, 10)));
      });
      loadSeason(currentSeasonRef());
    }

    // Initial zone hidden until Seasons button pressed; close button must also close details modal.
    function closeModal() { window.dispatchEvent(new Event('atlas:back')); }
  }

  window.Screens = window.Screens || {};
  window.Screens.vod = { open };
})();
