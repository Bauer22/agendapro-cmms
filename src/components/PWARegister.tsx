'use client'
import { useEffect } from 'react'

export default function PWARegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    let recarregando = false
    // Quando o SW novo assume o controle, recarrega a página uma vez
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (recarregando) return
      recarregando = true
      window.location.reload()
    })

    // Mensagem vinda do SW avisando que há versão nova
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'SW_UPDATED' && !recarregando) {
        recarregando = true
        window.location.reload()
      }
    })

    navigator.serviceWorker.register('/sw.js').then((reg) => {
      // Se já há um SW esperando, manda ativar na hora
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' })

      // Detecta quando um SW novo é instalado
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing
        if (!nw) return
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            // há versão nova instalada e já existe uma controlando → ativa a nova
            nw.postMessage({ type: 'SKIP_WAITING' })
          }
        })
      })

      // Verifica se há atualização: ao abrir, ao voltar o foco, e a cada 60s
      const checar = () => reg.update().catch(() => {})
      checar()
      const onVis = () => { if (document.visibilityState === 'visible') checar() }
      document.addEventListener('visibilitychange', onVis)
      const intv = setInterval(checar, 60 * 1000)

      // limpeza (não crítico num app de página única)
      return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(intv) }
    }).catch(() => { /* dev mode / sem suporte */ })
  }, [])

  return null
}
