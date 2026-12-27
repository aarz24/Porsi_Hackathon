// First installs can take control without disturbing a shift. For an update,
// let the coordinator choose when to reload and discard any open preview.
export function enableUpdates(onReady) {
  if (!window.isSecureContext || location.protocol === 'file:' ||
      document.documentElement.hasAttribute('data-portable') || !navigator.serviceWorker) return;

  const service = navigator.serviceWorker;
  let applying = false;
  let offered;
  service.addEventListener('controllerchange', () => {
    if (applying) location.reload();
  });
  service.register('./sw.js', { updateViaCache: 'none' }).then(registration => {
    function offer(worker) {
      if (!worker || offered === worker || !service.controller) return;
      offered = worker;
      onReady(() => {
        if (applying) return;
        const waiting = registration.waiting;
        if (!waiting) return location.reload();
        applying = true;
        waiting.postMessage('activate');
      });
    }
    function watch(worker) {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed') offer(worker);
      });
    }
    watch(registration.installing);
    registration.addEventListener('updatefound', () => watch(registration.installing));
    offer(registration.waiting);
  }).catch(() => {
    // Storage restrictions or an interrupted install leave the online app usable.
  });
}
