/* Atlas Client — Tizen TV focus navigation engine.
   D-pad arrows move between interactive elements (auto-scrolled), Enter/Space activates,
   Back/Escape goes back. Also supports mouse clicks for desktop testing. */
(function () {
  'use strict';

  const focusSelector = '.focusable, button:not(.no-focus), input:not([disabled]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea, a[href], [role="button"], [role="switch"], [role="tab"], [role="menuitem"]';

  let active = null;

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function scopeElements(scope) {
    const list = scope.querySelectorAll(focusSelector);
    return Array.from(list).filter(isVisible);
  }

  function clearFocus() {
    if (active) active.classList.remove('focused');
    active = null;
  }

  function setFocus(el) {
    if (!isVisible(el)) return false;
    if (active && active !== el) active.classList.remove('focused');
    active = el;
    el.classList.add('focused');
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch (e) { try { el.scrollIntoView(false); } catch (e2) {} }
    if (!isInputFocused(el)) { try { el.focus({ preventScroll: true }); } catch (e) {} }
    return true;
  }

  function getFocus() { return isVisible(active) ? active : null; }

  function isInputFocused(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function getRect(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, l: r.left, t: r.top };
  }

  function move(direction, scope) {
    scope = scope || document.getElementById('view');
    const all = scopeElements(scope);
    if (all.length === 0) { clearFocus(); return false; }

    const cur = getFocus();
    if (!cur) {
      setFocus(all[0]);
      return true;
    }
    const cr = getRect(cur);

    // When an input/textarea is focused, only Escape/Enter/Backspace should move focus;
    // leave arrows to the native text widget.
    if (isInputFocused(cur)) return false;

    const dir = direction;
    let candidates = [];
    for (const el of all) {
      if (el === cur) continue;
      const r = getRect(el);
      const dx = r.x - cr.x;
      const dy = r.y - cr.y;
      let primaryAxis, primaryDelta, secondaryDelta;
      if (dir === 'left') {
        if (dx >= -2) continue; primaryAxis = 'x'; primaryDelta = -dx; secondaryDelta = Math.abs(dy);
      } else if (dir === 'right') {
        if (dx <= 2) continue; primaryAxis = 'x'; primaryDelta = dx; secondaryDelta = Math.abs(dy);
      } else if (dir === 'up') {
        if (dy >= -2) continue; primaryAxis = 'y'; primaryDelta = -dy; secondaryDelta = Math.abs(dx);
      } else {
        if (dy <= 2) continue; primaryAxis = 'y'; primaryDelta = dy; secondaryDelta = Math.abs(dx);
      }
      // Filter outliers: primary must exceed secondary for a diagonal "drop" to be sane.
      if (primaryDelta < 1) continue;
      const score = primaryDelta * 2 + secondaryDelta * 0.9;
      candidates.push({ el, score });
    }

    // If nothing found along the axis (e.g. wrapped rail), fall back to any element.
    if (candidates.length === 0) {
      const any = all.filter(el => el !== cur);
      if (any.length === 0) return false;
      setFocus(any[0]);
      return true;
    }
    candidates.sort((a, b) => a.score - b.score);
    setFocus(candidates[0].el);
    return true;
  }

  function activateFocused(scope) {
    const el = getFocus();
    if (!el) return;
    if (el.tagName === 'SELECT') {
      try { el.focus(); } catch (e) {}
      return;
    }
    if (isInputFocused(el)) {
      const form = el.closest('form');
      if (form) { form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); }
      else { el.blur(); }
      return;
    }
    try { el.click(); } catch (e) {}
  }

  function back(scope) {
    const el = getFocus();
    if (el && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && el.tagName !== 'SELECT') {
      // no default
    }
    return true;
  }

  function focusFirst(scope) {
    scope = scope || document.getElementById('view');
    const autofocus = scope.querySelector('[data-autofocus]');
    if (autofocus && isVisible(autofocus)) { setFocus(autofocus); return true; }
    const all = scopeElements(scope);

    // Prefer non-input controls (do not auto-open the Tizen keyboard)
    const preferred = all.filter(el => !isInputFocused(el));
    const list = preferred.length ? preferred : all;
    if (!list.length) return false;
    setFocus(list[0]);
    return true;
  }

  function focusInTabbar(scope) {
    const tabs = Array.from(document.querySelectorAll('#tabbar .tab')).filter(isVisible);
    if (!tabs.length) return false;
    // keep current position if already in the tabbar
    if (active && document.querySelector('#tabbar') && document.querySelector('#tabbar').contains(active)) {
      setFocus(active);
      return true;
    }
    // Focus the active tab
    const activeTab = tabs.find(t => t.classList.contains('active')) || tabs[0];
    setFocus(activeTab);
    return true;
  }

  function init() {
    // Mouse support: clicking any interactive element focuses it.
    document.addEventListener('pointerdown', (e) => {
      const el = e.target.closest(focusSelector);
      if (el) {
        // Don't steal focus from text inputs on click (native behavior)
        if (isInputFocused(el)) return;
        setFocus(el);
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      const modalOpen = document.querySelector('#modal-root:not(.hidden)');
      const playerOpen = document.querySelector('#player:not(.hidden)');

      // Player always wins key control while open.
      if (playerOpen && !modalOpen) {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Escape' || e.key === 'Backspace') {
          window.dispatchEvent(new CustomEvent('atlas:playerKey', { detail: { key: e.key } }));
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        return;
      }

      const scope = modalOpen ? modalOpen : document.getElementById('view');
      const key = e.key;

      if (key === 'ArrowLeft') { e.preventDefault(); move('left', scope); }
      else if (key === 'ArrowRight') { e.preventDefault(); move('right', scope); }
      else if (key === 'ArrowUp') { e.preventDefault(); move('up', scope); }
      else if (key === 'ArrowDown') { e.preventDefault(); move('down', scope); }
      else if (key === 'Enter' || key === ' ') {
        const el = getFocus();
        if (el) { e.preventDefault(); activateFocused(scope); }
      }
      else if (key === 'Escape' || key === 'Backspace') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('atlas:back'));
      }
      else if (key === 'Tab') {
        // Keep focus in-app (no page-level tab order)
        e.preventDefault();
      }
    });
  }

  window.Atlas = window.Atlas || {};
  window.Atlas.focus = { init, move, setFocus, getFocus, focusFirst, focusInTabbar, activateFocused, clearFocus, isInputFocused };
})();
