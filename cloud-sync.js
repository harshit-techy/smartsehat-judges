(function () {
  'use strict';

  const PENDING_KEY = 'centrebook-cloud-pending-v1';
  const SNAPSHOT_KEY = 'centrebook-demo-v1';
  const ERASE_KEY = 'centrebook-demo-erased-v1';
  const DEMO_HEADERS = { 'X-Centrebook-Request': 'demo' };

  function eraseMarker() {
    try {
      return window.localStorage.getItem(ERASE_KEY);
    } catch {
      return null;
    }
  }

  async function erase() {
    let serverErased = false;
    if (window.location.protocol !== 'file:') {
      const response = await fetch('/api/state', {
        method: 'DELETE',
        headers: DEMO_HEADERS,
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (response.status !== 204 && response.status !== 404) throw new Error('Erase unavailable');
      serverErased = response.status === 204;
    }

    try {
      const storage = window.localStorage;
      storage.setItem(ERASE_KEY, crypto.getRandomValues(new Uint32Array(4)).join('-'));
      storage.removeItem(SNAPSHOT_KEY);
      storage.removeItem(PENDING_KEY);
      storage.removeItem('centrebook-last-meal-gap-reason');
    } catch {
      return { serverErased, browserErased: false };
    }
    return { serverErased, browserErased: true };
  }

  function readPending() {
    try {
      const value = JSON.parse(window.localStorage.getItem(PENDING_KEY));
      return value && value.state && (value.version === null || Number.isSafeInteger(value.version)) ? value : null;
    } catch {
      return null;
    }
  }

  function storePending(value) {
    try {
      if (value) window.localStorage.setItem(PENDING_KEY, JSON.stringify(value));
      else window.localStorage.removeItem(PENDING_KEY);
    } catch {
      // Keep the queued save in this page when browser storage is unavailable.
    }
  }

  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }

  function sameState(a, b) {
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  }

  async function request(body, session) {
    const options = { cache: 'no-store', signal: AbortSignal.timeout(8000) };
    if (body) {
      options.method = 'PUT';
      options.headers = { ...DEMO_HEADERS, 'Content-Type': 'application/json', 'X-Centrebook-Session': session };
      options.body = JSON.stringify({ state: body.state, version: body.version });
    }
    const response = await fetch('/api/state', options);
    if (response.status === 404 && !body) return null;
    if (response.status === 410 && body) return { expired: true };
    if (!response.ok && response.status !== 409) throw new Error('Database unavailable');
    const data = await response.json();
    if (!Number.isSafeInteger(data.version) || data.version < 0) throw new Error('Invalid database version');
    if (!body && typeof data.session !== 'string') throw new Error('Invalid demo session');
    return { ...data, conflict: response.status === 409 };
  }

  function connect({ onRemote, onStatus }) {
    const initialEraseMarker = eraseMarker();
    let pending = readPending();
    let version = null;
    let session = null;
    let conflict = null;
    let active = false;
    let browserOnly = window.location.protocol === 'file:';

    function notify(status) {
      onStatus(status);
      window.dispatchEvent(new CustomEvent('centrebook:syncstatus', {
        detail: { status, pending: Number(Boolean(pending)) },
      }));
    }

    function wasErased() {
      return eraseMarker() !== initialEraseMarker;
    }

    window.addEventListener('storage', (event) => {
      if (event.key === ERASE_KEY && wasErased()) window.location.reload();
    });
    window.addEventListener('pageshow', (event) => {
      if (event.persisted && wasErased()) window.location.reload();
    });

    function updatePending(value) {
      pending = value;
      storePending(pending);
    }

    function updateVersion(next) {
      version = next;
      if (pending) updatePending({ ...pending, version, session });
    }

    function handleConflict(remote) {
      conflict = remote;
      notify('conflict');
    }

    async function sync(load) {
      if (active || browserOnly || conflict || wasErased()) return;
      if (navigator.onLine === false) {
        notify('offline');
        return;
      }
      active = true;
      try {
        if (load || version === null) {
          const remote = await request();
          if (wasErased()) return;
          if (remote === null) {
            browserOnly = true;
            updatePending(null);
            notify('local');
            return;
          }
          session = remote.session;
          if (pending) {
            if (sameState(pending.state, remote.state)) updatePending(null);
            else if ((pending.session && pending.session !== session) || remote.version !== (pending.version ?? 0)) {
              handleConflict(remote);
              return;
            }
          } else if (remote.state && !onRemote(remote.state)) {
            throw new Error('Invalid database state');
          }
          updateVersion(remote.version);
        }

        while (pending) {
          notify('saving');
          const sending = pending;
          const remote = await request(sending, session);
          if (wasErased()) return;
          if (remote.expired) {
            version = null;
            notify('offline');
            return;
          }
          if (remote.conflict && !sameState(sending.state, remote.state)) {
            handleConflict(remote);
            return;
          }
          if (pending === sending) updatePending(null);
          updateVersion(remote.version);
        }
        notify('ready');
      } catch {
        notify('offline');
      } finally {
        active = false;
      }
    }

    if (browserOnly) notify('local');
    else sync(true);
    window.addEventListener('online', () => sync(true));

    return {
      save(state) {
        if (browserOnly || wasErased()) return;
        updatePending({
          state,
          version: pending ? pending.version : version,
          session: pending ? pending.session : session,
        });
        notify(conflict ? 'conflict' : 'saving');
        sync(false);
      },
      retry() {
        sync(true);
      },
      useBrowser() {
        if (!conflict || !pending || wasErased()) return;
        updateVersion(conflict.version);
        conflict = null;
        sync(false);
      },
      useDatabase() {
        if (!conflict || wasErased()) return false;
        if (conflict.state === null) {
          try {
            window.localStorage.removeItem(SNAPSHOT_KEY);
          } catch {
            // A page without storage reloads from the seed.
          }
          updatePending(null);
          window.location.reload();
          return true;
        }
        if (!onRemote(conflict.state)) return false;
        updatePending(null);
        updateVersion(conflict.version);
        conflict = null;
        notify('ready');
        return true;
      },
    };
  }

  window.CentrebookCloud = { connect, erase };
})();
