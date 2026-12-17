'use client'
import { useEffect, useState, useRef } from 'react'
import { supabase } from '@/lib/supabase'

// Central de alertas — sininho no cabeçalho com contador e painel.
// Busca sozinho: contas a pagar vencendo/vencidas, peças em estoque baixo,
// estoque de madeira baixo. Clicar num alerta navega pra aba correspondente.
interface Props { onNavigate?: (p:any)=>void }

type Alerta = { nivel:'rd'|'am'; icon:string; titulo:string; sub:string; aba?:string }

const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}`

export default function AlertBell({ onNavigate }: Props) {
  const [alertas, setAlertas] = useState<Alerta[]>([])
  const [aberto, setAberto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    carregar()
    const t = setInterval(carregar, 5*60*1000) // revalida a cada 5 min
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const fora = (e:any) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false) }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [])

  async function carregar() {
    const hoje = new Date().toISOString().split('T')[0]
    const em7 = new Date(Date.now()+7*86400000).toISOString().split('T')[0]
    const lista: Alerta[] = []
    try {
      // contas a pagar vencidas ou vencendo em 7 dias (não pagas)
      const { data: bills } = await supabase.from('accounts_payable')
        .select('valor,status,due_date,descricao').neq('status','paid').lte('due_date', em7)
      ;(bills||[]).forEach((b:any)=>{
        const vencida = b.due_date < hoje
        lista.push({
          nivel: vencida ? 'rd' : 'am', icon:'💸',
          titulo: `${vencida?'Conta vencida':'Conta a vencer'} — ${money(parseFloat(b.valor)||0)}`,
          sub: `${b.descricao||'Conta a pagar'} · ${new Date(b.due_date+'T00:00:00').toLocaleDateString('pt-BR')}`,
          aba:'finance',
        })
      })
    } catch {}
    try {
      // peças abaixo do estoque mínimo
      const { data: parts } = await supabase.from('parts').select('name,stock,min_stock,unit')
      ;(parts||[]).filter((p:any)=> p.min_stock>0 && (p.stock||0) <= p.min_stock).forEach((p:any)=>{
        lista.push({ nivel:'am', icon:'📦', titulo:`Estoque baixo — ${p.name}`,
          sub:`${p.stock||0} ${p.unit||''} (mín. ${p.min_stock})`, aba:'parts' })
      })
    } catch {}
    try {
      // manutenção preventiva vencida
      const { data: maint } = await supabase.from('maintenance')
        .select('equipamento,next_date,descricao').lte('next_date', hoje).limit(20)
      ;(maint||[]).forEach((m:any)=>{
        lista.push({ nivel:'rd', icon:'🔧', titulo:`Manutenção vencida — ${m.equipamento||''}`,
          sub:`${m.descricao||'Plano preventivo'}`, aba:'pm' })
      })
    } catch {}
    // vencidas primeiro
    lista.sort((a,b)=> a.nivel==='rd' && b.nivel!=='rd' ? -1 : 1)
    setAlertas(lista)
  }

  const n = alertas.length
  const criticos = alertas.filter(a=>a.nivel==='rd').length

  return (
    <div ref={ref} style={{position:'relative'}}>
      <button onClick={()=>setAberto(v=>!v)} title="Alertas"
        style={{position:'relative',background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'10px',
          width:'38px',height:'38px',cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'18px'}}>
        🔔
        {n>0 && <span style={{position:'absolute',top:'-6px',right:'-6px',minWidth:'18px',height:'18px',padding:'0 5px',
          borderRadius:'9px',background:criticos>0?'var(--rd)':'var(--am)',color:'#fff',fontSize:'10px',fontWeight:800,
          display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 2px 6px rgba(0,0,0,.3)'}}>{n}</span>}
      </button>

      {aberto && (
        <div style={{position:'fixed',top:'58px',right:'8px',left:'auto',width:'min(94vw,360px)',maxWidth:'calc(100vw - 16px)',maxHeight:'70vh',overflowY:'auto',
          background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:'14px',
          boxShadow:'0 20px 50px rgba(0,0,0,.3)',zIndex:100000,padding:'10px'}}>
          <div style={{fontWeight:800,fontSize:'13px',color:'var(--t1)',padding:'6px 8px 10px',borderBottom:'1px solid var(--bd)',marginBottom:'6px'}}>
            🔔 Alertas {n>0 && <span style={{color:'var(--t3)',fontWeight:600}}>({n})</span>}
          </div>
          {n===0 ? (
            <div style={{textAlign:'center',padding:'24px 8px',color:'var(--t3)',fontSize:'13px'}}>✓ Tudo em dia</div>
          ) : alertas.map((a,i)=>(
            <div key={i} onClick={()=>{ if(a.aba&&onNavigate){onNavigate(a.aba);setAberto(false)} }}
              style={{display:'flex',gap:'10px',padding:'9px 8px',borderRadius:'9px',cursor:a.aba?'pointer':'default',
                borderLeft:`3px solid ${a.nivel==='rd'?'var(--rd)':'var(--am)'}`,marginBottom:'4px',background:'var(--s2)'}}>
              <span style={{fontSize:'17px'}}>{a.icon}</span>
              <div style={{minWidth:0,flex:1}}>
                <div style={{fontSize:'12.5px',fontWeight:700,color:'var(--t1)',lineHeight:1.25,wordBreak:'break-word'}}>{a.titulo}</div>
                <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'1px',wordBreak:'break-word'}}>{a.sub}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
