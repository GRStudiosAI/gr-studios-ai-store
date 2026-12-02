// Basic Service Worker for PWA installation criteria

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Let the browser handle third-party requests normally.
  if (url.origin !== self.location.origin) {
    return;
  }

  // Pass through requests to this site.
  event.respondWith(fetch(event.request));
});

// NATIVE PUSH HANDLER
self.addEventListener('push', (event) => {
  let data = {
    title: 'Neural Notification',
    body: 'Incoming data stream detected.'
  };

  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'Neural Signal', body: event.data.text() };
    }
  }

  const options = {
    body: data.body,
    icon: '/icon.svg',
    badge: '/icon.svg',
    vibrate: [100, 50, 100],
    data: {
      url: data.url || '/'
    }
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.postMessage({
            type: 'NAV_DEEP_LINK',
            url: targetUrl
          });
          return client.focus();
        }
      }

      if (clients.openWindow) {
        const urlToOpen = new URL('/', self.location.origin);
        urlToOpen.searchParams.set('nav', targetUrl);
        return clients.openWindow(urlToOpen.href);
      }
    })
  );
});