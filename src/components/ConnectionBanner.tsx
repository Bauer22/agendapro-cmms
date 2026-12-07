'use client'
import { useEffect, useState, useRef } from 'react'

// Banner global de conexão. Escuta os eventos disparados pelo fetch com retry
// (ver src/lib/supabase.ts): mostra aviso quando a rede falha e "voltou" quando
// reconecta. Também ouve os eventos nativos online/offline do navegador.
export default function ConnectionBanner() {
  const [estado, setEstado] = useState<'ok' | 'offline' | 'voltou'>('ok')
  const timer = useRef<any>(null)

  useEffect(() => {
    const irOffline = () => { setEstado('offline') }
    const irOnline  = () => {
      setEstado(v => v === 'offline' ? 'voltou' : v)
      // some o "voltou" depois de 3s
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setEstado('ok'), 3000)
    }
    window.addEventListener('supabase-offline', irOffline)
    window.addEventListener('supabase-online', irOnline)
    window.addEventListener('offline', irOffline)
    window.addEventListener('online', irOnline)
    return () => {
      window.removeEventListener('supabase-offline', irOffline)
      window.removeEventListener('supabase-online', irOnline)
      window.removeEventListener('offline', irOffline)
      window.removeEventListener('online', irOnline)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  if (estado === 'ok') return null

  const offline = estado === 'offline'
  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100001,
      background: offline ? '#d64b43' : '#2f9e5a', color: '#fff',
      textAlign: 'center', padding: '8px 14px', fontSize: '13px', fontWeight: 700,
      letterSpacing: '.3px', boxShadow: '0 2px 10px rgba(0,0,0,.25)',
      fontFamily: 'system-ui, sans-serif',
    }}>
      {offline
        ? '⚠️ Conexão instável — tentando reconectar... Se você estava salvando, aguarde e tente de novo.'
        : '✓ Conexão restabelecida'}
    </div>
  )
}
