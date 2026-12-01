(function () {
  'use strict';

  window.CentrebookI18n.ready.then(() => {
    const { t } = window.CentrebookI18n;
    const status = document.getElementById('workspace-status');
    const update = document.getElementById('workspace-update');
    let lastSync;
    let pending = 0;

    function showStatus() {
      if (!status) return;
      const text = pending ? t('Sync pending ({0})', [pending])
        : !navigator.onLine ? t('Offline')
          : lastSync === 'ready' ? t('Synced')
            : lastSync === 'local' ? t('Browser only') : t('Online');
      if (status.textContent !== text) status.textContent = text;
      status.hidden = false;
    }

    window.addEventListener('online', showStatus);
    window.addEventListener('offline', showStatus);
    window.addEventListener('centrebook:syncstatus', ({ detail }) => {
      lastSync = detail.status;
      pending = detail.pending;
      showStatus();
    });
    showStatus();

    if (!('serviceWorker' in navigator)) return;
    const worker = navigator.serviceWorker;
    let requestedReload = false;
    worker.addEventListener('controllerchange', () => {
      if (requestedReload) window.location.reload();
    });

    worker.register('./sw.js', { updateViaCache: 'none' }).then((registration) => {
      const offerUpdate = () => {
        if (update && registration.waiting && worker.controller) update.hidden = false;
      };
      offerUpdate();
      registration.addEventListener('updatefound', () => {
        registration.installing?.addEventListener('statechange', offerUpdate);
      });
      update?.querySelector('button').addEventListener('click', () => {
        if (!registration.waiting) return;
        requestedReload = true;
        registration.waiting.postMessage('activate-update');
      });
    }).catch(() => {
      // The static pages and browser save path still work without a worker.
    });
  });
})();
