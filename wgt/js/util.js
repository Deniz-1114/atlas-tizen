/* Atlas Client — small utilities */
(function () {
  'use strict';

  const escapeHtml = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const escapeAttr = escapeHtml;

  function fmtBytes(n) {
    if (!n || n < 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0, v = n;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
  }

  function fmtDuration(sec) {
    if (!sec || sec <= 0 || !isFinite(sec)) return '';
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function fmtMs(ms) {
    return fmtDuration(Math.floor((ms || 0) / 1000));
  }

  function fmtDate(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return String(iso);
      return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (e) { return String(iso); }
  }

  function fmtTimeAgo(iso) {
    if (!iso) return '';
    try {
      const ts = new Date(iso).getTime();
      if (isNaN(ts)) return String(iso);
      const diff = Date.now() - ts;
      if (diff < 0) return 'just now';
      const min = Math.floor(diff / 60000);
      if (min < 1) return 'just now';
      if (min < 60) return `${min}m ago`;
      const h = Math.floor(min / 60);
      if (h < 24) return `${h}h ago`;
      const d = Math.floor(h / 24);
      if (d < 30) return `${d}d ago`;
      return fmtDate(iso);
    } catch (e) { return String(iso); }
  }

  function fmtUnix(u) {
    if (!u || u <= 0) return '';
    try {
      const d = new Date(u * 1000);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  function fmtUnixTime(u) {
    if (!u || u <= 0) return '';
    try {
      const d = new Date(u * 1000);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  function fmtCount(n) {
    return Number(n || 0).toLocaleString();
  }

  function slugify(s) {
    return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  }

  // Copy text to clipboard. Uses CDP-less paths; toasts on failure.
  async function copyText(text, successLabel) {
    const t = String(text == null ? '' : text);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(t);
        return true;
      }
    } catch (e) { /* fall through */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = t;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch (e) { return false; }
  }

  function sameOrigin(url) {
    try { const u = new URL(url, location.href); return u.origin === new URL(location.href).origin; }
    catch (e) { return false; }
  }

  function isHttpUrl(u) {
    try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:'; } catch (e) { return false; }
  }

  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  // Normalize a server URL: trim, add scheme if missing, strip trailing slash, keep path (e.g. /dav) only.
  function normalizeServerUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    try {
      const u = new URL(s);
      return u.origin + (u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '');
    } catch (e) { return ''; }
  }

  function formatSheet(str) { return String(str || '').slice(0, 200); }

  function classNames(...parts) { return parts.filter(Boolean).join(' '); }

  window.Atlas = window.Atlas || {};
  window.Atlas.util = {
    escapeHtml, escapeAttr, fmtBytes, fmtDuration, fmtMs, fmtDate, fmtTimeAgo,
    fmtUnix, fmtUnixTime, fmtCount, slugify, copyText, isHttpUrl,
    debounce, normalizeServerUrl, classNames,
  };
})();
