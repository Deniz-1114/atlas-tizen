import { catalogRequest } from './catalog.js';

// The client is a file:// widget: the web UI's SameSite cookie isn't available.
// Keep the bearer token in this closure only, scoped to this Atlas API origin.
export async function signIn(base, username, password) {
  if (!username.trim() || !password) throw new Error('Enter your username and password.');
  const result = await catalogRequest(
    base,
    'auth/login',
    {},
    {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.trim(), password }),
    },
  );
  if (
    result.status !== 'ok' ||
    !result.user ||
    !Number.isSafeInteger(result.user.id) ||
    result.user.id <= 0 ||
    typeof result.token !== 'string' ||
    !result.token.trim()
  )
    throw new Error('Atlas did not return a valid session.');
  // Wraps catalogRequest with the bearer token. An optional third argument
  // carries method/body/headers for POST/DELETE mutations (e.g. watch-later,
  // unfollow). Segments allow uppercase/digits/dashes/underscores so routes
  // with a trailing id segment (youtube/subscriptions/<channel-id>) pass.
  const request = (route, params, overrides, timeoutMs) => {
    if (!/^[a-z]+(?:\/[A-Za-z0-9_-]+)*$/.test(route)) throw new Error('Invalid API route');
    overrides = overrides || {};
    const headers = { ...(overrides.headers || {}) };
    if (!headers.Authorization) headers.Authorization = 'Bearer ' + result.token;
    return catalogRequest(
      base,
      route,
      params,
      {
        credentials: 'omit',
        redirect: 'error',
        ...overrides,
        headers,
      },
      timeoutMs,
    );
  };
  const check = await request('auth/me');
  if (!check.user || check.user.id !== result.user.id) throw new Error('Atlas could not confirm your account.');
  return { id: result.user.id, username: String(result.user.username || username), request };
}

// A login screen has the same navigation lifecycle as the catalog. Discard a
// late login if the user leaves or switches server while the request runs.
export function accountScreen(base, actions, enter, expired) {
  const root = document.getElementById('atlas-hub');
  let controls,
    index,
    status,
    generation = 0;
  function focus(i) {
    index = Math.max(0, Math.min(controls.length - 1, i));
    controls.forEach((el, n) => el.classList.toggle('hub-focus', n === index));
  }
  function hide() {
    generation++;
    if (controls) controls[1].value = '';
    root.classList.add('hidden');
    root.textContent = '';
  }
  function key(action) {
    if (action === 'back' || action === 'blue') {
      controls[1].value = '';
      generation++;
      actions.settings();
      return;
    }
    if (action === 'select') controls[index].click();
    if (action === 'up' || action === 'left') focus(index - 1);
    if (action === 'down' || action === 'right') focus(index + 1);
  }
  async function submit() {
    const current = ++generation;
    const [user, pass] = controls;
    status.textContent = 'Signing in…';
    try {
      const pending = signIn(base, user.value, pass.value);
      pass.value = '';
      const session = await pending;
      if (current !== generation) return;
      hide();
      enter(session);
    } catch (error) {
      if (current !== generation) return;
      pass.value = '';
      focus(1);
      status.textContent =
        error.status === 401
          ? 'Incorrect username or password.'
          : 'Could not sign in. Check the server and your account.';
    }
  }
  function show() {
    root.classList.remove('hidden');
    root.innerHTML = `<div class="hub-account"><img src="atlas.png" alt="Atlas"><h1>Sign in to Atlas</h1>
      <p class="hub-note"></p><input id="hub-user" class="hub-query" placeholder="Username" aria-label="Username" autocomplete="off">
      <input id="hub-pass" class="hub-query" type="password" placeholder="Password" aria-label="Password" autocomplete="off">
      <div role="status"></div><button class="hub-action">Sign in</button><button class="hub-action">Change server</button></div>`;
    root.querySelector('p').textContent =
      base + (base.startsWith('http:') ? ' · Unencrypted HTTP. Use HTTPS for private accounts.' : '');
    status = root.querySelector('[role=status]');
    status.textContent = expired ? 'Session expired. Sign in again.' : 'Your password is not saved on this TV.';
    controls = Array.from(root.querySelectorAll('input,button'));
    controls.slice(0, 2).forEach((field, i) => {
      field.onclick = () => {
        focus(i);
        field.focus();
      };
      field.oninput = () => {
        generation++;
      };
      field.onkeydown = (e) => {
        const ok = e.key === 'Enter' || e.keyCode === 13;
        const back = e.key === 'Escape' || e.keyCode === 10009;
        if (ok || back || e.keyCode === 38 || e.keyCode === 40) {
          e.preventDefault();
          field.blur();
          if (back) return;
          if (ok && i === 1) {
            focus(2);
            submit();
          } else focus(i + (e.keyCode === 38 ? -1 : 1));
        }
      };
    });
    controls[2].onclick = submit;
    controls[3].onclick = () => key('blue');
    focus(0);
  }
  return { show, hide, key, base, visible: () => !root.classList.contains('hidden') };
}
