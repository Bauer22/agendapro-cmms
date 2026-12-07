import { createClient } from '@supabase/supabase-js'

const url  = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

// ─────────────────────────────────────────────────────────────
// fetch com RETRY automático para falhas de REDE (ERR_NAME_NOT_RESOLVED,
// Failed to fetch, conexão caiu). Cobre TODAS as chamadas do sistema de
// uma vez, sem precisar mexer em cada página.
// - Só repete erro de rede (TypeError do fetch), nunca erro de dados/HTTP.
// - Backoff: 400ms, 900ms, 1600ms. Até 3 tentativas extras.
// - Dispara eventos 'supabase-offline' / 'supabase-online' para o app
//   mostrar um aviso de conexão (ver banner no layout).
// ─────────────────────────────────────────────────────────────
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

function emit(name: 'supabase-offline' | 'supabase-online') {
  try { if (typeof window !== 'undefined') window.dispatchEvent(new Event(name)) } catch {}
}

async function fetchComRetry(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const MAX = 3
  let ultimoErro: any = null
  for (let tentativa = 0; tentativa <= MAX; tentativa++) {
    try {
      const resp = await fetch(input, init)
      if (tentativa > 0) emit('supabase-online') // voltou depois de ter falhado
      return resp
    } catch (e) {
      // fetch só lança TypeError em falha de REDE (DNS, offline, conexão cortada).
      // Erros de HTTP (4xx/5xx) NÃO caem aqui — voltam como Response normal.
      ultimoErro = e
      if (tentativa < MAX) {
        emit('supabase-offline')
        await sleep([400, 900, 1600][tentativa] || 1600)
      }
    }
  }
  throw ultimoErro
}

// Client principal — usado em toda a aplicação, mantém a sessão do usuário logado
export const supabase = createClient(url, anon, {
  auth: { persistSession: true, autoRefreshToken: true },
  global: { fetch: fetchComRetry },
})

// Client isolado e descartável — usado SOMENTE para criar novos usuários
// (signUp) sem substituir a sessão do admin que está logado.
// Não persiste sessão em localStorage, então não interfere com o client principal.
export function createIsolatedClient() {
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchComRetry },
  })
}
