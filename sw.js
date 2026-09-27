// Tibi Rocks Service Worker (v4)
// Provides complete offline caching for the main landing page and all subproject tools.

const CACHE_NAME = 'tibi-cache-v4';

// Core assets and subproject tool entrypoints to pre-cache upfront
const PRECACHE_ASSETS = [
  // App Shell & Manifest
  '/',
  '/index.html',
  '/manifest.json',
  '/index.js',

  // Shared Styles & Helpers
  '/website-commons/style/styles.css',
  '/website-commons/adopt-styles.js',
  '/website-commons/website-commons.js',
  '/components/toast/toast.js',

  // Icons & Media
  '/website-commons/media/icon.svg',
  '/website-commons/media/icon-192.png',
  '/website-commons/media/icon-512.png',
  '/website-commons/media/thumbnail.png',
  '/website-commons/media/screenshot.png',
  '/website-commons/media/noise.svg',
  '/website-commons/media/rick.gif',
  '/website-commons/media/g1231-128.png',
  '/website-commons/media/nicecream-fm.png',

  // Core Module Dependencies
  '/node_modules/es-module-shims/dist/es-module-shims.js',
  '/node_modules/lit/index.js',
  '/node_modules/lit-html/lit-html.js',
  '/node_modules/lit-html/is-server.js',
  '/node_modules/lit-element/lit-element.js',
  '/node_modules/@lit/reactive-element/reactive-element.js',
  '/node_modules/three/build/three.module.js',
  '/node_modules/three/examples/jsm/loaders/STLLoader.js',
  '/node_modules/three/examples/jsm/libs/stats.module.js',
  '/node_modules/three/examples/jsm/controls/OrbitControls.js',
  '/node_modules/fflate/esm/browser.js',

  // Landing Page Components & SCAD Models
  '/components/motivation-quote/motivation-quote.js',
  '/website-commons/js/3d-scene.js',
  '/website-commons/js/tc-cookie.js',
  '/website-commons/js/tool-item.js',
  '/website-commons/js/card.js',
  '/website-commons/js/grid.js',
  '/website-commons/js/hammer-time.js',
  '/website-commons/js/liquid-dialog.js',
  '/website-commons/js/scad-model.js',
  '/website-commons/js/vibe-picker.js',
  '/website-commons/js/options-dialog.js',
  '/components/image-to-base64/image-to-base64.js',
  '/components/wasmir/wasmir.js',
  '/scad-models/parametric_drone_frame.scad',
  '/scad-models/fan_servo_holder.scad',
  '/scad-models/2x1330_battery_holder.scad',
  '/scad-models/suunto-9-pro-charge-dock.scad',
  '/scad-models/thumbler_bracket.scad',

  // Subproject Tool Entrypoints (cached upfront for offline access)
  '/base64/index.html',
  '/screen-recorder/index.html',
  '/barcode/index.html',
  '/stl-viewer/index.html',
  '/meal-planner/index.html',
  '/expiry-scanner/index.html',
  '/doc-organizer/index.html',
  '/be-more-agent/index.html',
  '/qrcode-sticker/index.html',
  '/audio-pipe/index.html',
  '/lamebook/index.html',
  '/water-blob/index.html',
  '/lasers-and-atoms/index.html'
];

// Install: Pre-cache landing page and subproject entrypoints safely
self.addEventListener('install', (event) => {
  console.log('[SW] Pre-caching main page and subprojects...');
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        for (const asset of PRECACHE_ASSETS) {
          try {
            await cache.add(asset);
          } catch (err) {
            console.warn('[SW] Pre-cache warning for', asset, err);
          }
        }
      })
      .then(() => self.skipWaiting())
  );
});

// Activate: Clean up older cache versions and take control immediately
self.addEventListener('activate', (event) => {
  console.log('[SW] Activating and claiming clients...');
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => {
            console.log('[SW] Deleting old cache:', name);
            return caches.delete(name);
          })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch: Stale-While-Revalidate with full dynamic caching across index and subprojects
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith(self.location.origin)) return;

  const url = new URL(event.request.url);

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      // 1. Check existing cache (ignoring search parameters)
      const cachedResponse = await cache.match(event.request, { ignoreSearch: true });

      // 2. Fetch network copy and dynamically cache all assets from landing page & subprojects
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            cache.put(event.request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(async (error) => {
          // 3. Offline handling:
          if (cachedResponse) {
            return cachedResponse;
          }

          // If navigation request fails offline, resolve appropriate HTML page:
          if (event.request.mode === 'navigate') {
            const pathname = url.pathname;

            // Subproject navigation offline resolution:
            const subprojectMatch = PRECACHE_ASSETS.find(asset => 
              asset.endsWith('/index.html') && pathname.includes(asset.replace('/index.html', ''))
            );
            if (subprojectMatch) {
              const subFallback = await cache.match(subprojectMatch);
              if (subFallback) return subFallback;
            }

            // Fallback to main landing page
            const mainFallback = (await cache.match('/index.html')) || (await cache.match('/'));
            if (mainFallback) return mainFallback;
          }

          return new Response('Offline - Resource not cached yet', { 
            status: 503, 
            statusText: 'Service Unavailable' 
          });
        });

      // Stale-while-revalidate: respond immediately from cache if available, while updating cache
      return cachedResponse || fetchPromise;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});
