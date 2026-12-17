export interface RegisterSwOptions {
  onUpdateReady?: (applyUpdate: () => void) => void;
}

/**
 * Registers the PhaseLab offline-first service worker in production builds.
 * Never force-reloads mid-analysis; invokes `onUpdateReady` with a safe
 * `applyUpdate` callback when a newer worker enters the `waiting` state.
 */
export function registerServiceWorker(options: RegisterSwOptions = {}): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  if (!import.meta.env.PROD) {
    return () => {};
  }

  let disposed = false;
  let reloading = false;
  let notifiedWorker: ServiceWorker | null = null;

  const notifyWaiting = (worker: ServiceWorker) => {
    if (disposed || notifiedWorker === worker) return;
    notifiedWorker = worker;
    const applyUpdate = () => {
      if (!reloading) {
        const handleControllerChange = () => {
          if (reloading) return;
          reloading = true;
          window.location.reload();
        };
        navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange, { once: true });
      }
      worker.postMessage({ type: 'SKIP_WAITING' });
    };
    options.onUpdateReady?.(applyUpdate);
  };

  const register = async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      if (disposed) return;

      if (registration.waiting && navigator.serviceWorker.controller) {
        notifyWaiting(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            notifyWaiting(installing);
          }
        });
      });
    } catch {
      // Service worker registration may be blocked in restricted iframes or private mode;
      // all 5 client-side characterization modules continue working normally.
    }
  };

  if (document.readyState === 'complete') {
    void register();
  } else {
    const onLoad = () => {
      void register();
    };
    window.addEventListener('load', onLoad, { once: true });
    return () => {
      disposed = true;
      window.removeEventListener('load', onLoad);
    };
  }

  return () => {
    disposed = true;
  };
}

/**
 * Subscribes to browser offline/online transitions for non-intrusive status toasts.
 */
export function subscribeNetworkStatus(callbacks: {
  onOffline: () => void;
  onOnline: () => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('offline', callbacks.onOffline);
  window.addEventListener('online', callbacks.onOnline);
  return () => {
    window.removeEventListener('offline', callbacks.onOffline);
    window.removeEventListener('online', callbacks.onOnline);
  };
}
