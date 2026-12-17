// Industrial8 — Service Worker (auto-update)
// Estratégia: a cada publicação, muda o CACHE_NAME → o cache antigo é apagado
// e os clientes recarregam sozinhos. Os arquivos JS/CSS do app NUNCA ficam
// presos em cache antigo (sempre buscados da rede quando online).

const SW_VERSION = 'v4-2026-12-17'            // << troque a cada publicação importante
const CACHE_NAME = 'industrial8-' + SW_VERSION
const OFFLINE_URL = '/'

const PRECACHE_ASSETS = [
  '/',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  )
  // ativa o SW novo imediatamente, sem esperar as abas fecharem
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // apaga TODOS os caches de versões anteriores
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    await self.clients.claim()
    // avisa todas as abas abertas que há versão nova → elas recarregam
    const clients = await self.clients.matchAll({ type: 'window' })
    clients.forEach((c) => c.postMessage({ type: 'SW_UPDATED', version: SW_VERSION }))
  })())
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

// ── PUSH: recebe a notificação enviada pela Edge Function e mostra no aparelho ──
self.addEventListener('push', (event) => {
  let d = { title: 'Industrial8', body: 'Nova atualização' }
  try { if (event.data) d = { ...d, ...event.data.json() } } catch (e) {}
  event.waitUntil(
    self.registration.showNotification(d.title, {
      body: d.body,
      tag: d.tag || 'industrial8',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: '/' },
    })
  )
})

// ao tocar na notificação, abre/foca o app
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if ('focus' in c) return c.focus() }
    if (self.clients.openWindow) return self.clients.openWindow('/')
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event

  // Nunca mexer em API / Supabase — dados sempre frescos
  if (request.url.includes('/api/') || request.url.includes('supabase.co')) return
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // Arquivos versionados do app (JS/CSS do Next têm hash no nome): network-first.
  // Se cair a rede, usa o cache; mas online SEMPRE pega a versão nova.
  const isAppAsset = url.pathname.startsWith('/_next/') || url.pathname.endsWith('.js') || url.pathname.endsWith('.css')

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
        }
        return response
      })
      .catch(() => {
        // offline: usa o cache; para navegação, cai na página offline
        return caches.match(request).then((cached) => cached || (isAppAsset ? undefined : caches.match(OFFLINE_URL)))
      })
  )
})
