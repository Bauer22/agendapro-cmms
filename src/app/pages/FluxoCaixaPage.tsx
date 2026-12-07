'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { KPI, SH, Empty, Input, Btn } from '@/components/ui'
import { exportCsv } from '@/lib/exportCsv'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}`
const fmtBR = (d:string) => d ? new Date(d+'T00:00:00').toLocaleDateString('pt-BR') : '—'

// Linha do fluxo: um movimento (entrada ou saída) num dia.
type Mov = { data:string; tipo:'entrada'|'saida'; categoria:string; descricao:string; valor:number }

export default function FluxoCaixaPage({ profile }: Props) {
  const cid = profile?.company_id || null
  const [period, setPeriod] = useState<'mes'|'30d'|'ano'|'custom'>('mes')
  const [pFrom, setPFrom]   = useState('')
  const [pTo, setPTo]       = useState('')
  const [loading, setLoad]  = useState(true)
  const [movs, setMovs]     = useState<Mov[]>([])

  useEffect(() => { load() }, [period, pFrom, pTo])

  async function load() {
    setLoad(true)
    try {
      const today = new Date().toISOString().split('T')[0]
      const now2 = new Date()
      let ini: string, fim: string = today
      if (period === 'mes')      ini = new Date(now2.getFullYear(), now2.getMonth(), 1).toISOString().split('T')[0]
      else if (period === '30d') ini = new Date(Date.now()-30*86400000).toISOString().split('T')[0]
      else if (period === 'ano') ini = new Date(now2.getFullYear(), 0, 1).toISOString().split('T')[0]
      else { ini = pFrom || new Date(now2.getFullYear(), now2.getMonth(), 1).toISOString().split('T')[0]; fim = pTo || today }

      // aplica company_id só quando existe (padrão do sistema: null não filtra)
      const comCid = (q:any)=> cid ? q.eq('company_id', cid) : q
      const lista: Mov[] = []

      // ── ENTRADAS: recebimentos de clientes ──
      try {
        let q = supabase.from('client_payments').select('payment_date,value,method,client_name').gte('payment_date', ini).lte('payment_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((p:any)=> lista.push({
          data: p.payment_date, tipo:'entrada', categoria:'Recebimento',
          descricao: p.client_name || 'Cliente', valor: Number(p.value)||0,
        }))
      } catch {}

      // ── SAÍDAS: pagamentos a fornecedores (madeira) ──
      try {
        let q = supabase.from('supplier_payments').select('payment_date,value,method,client_name').gte('payment_date', ini).lte('payment_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((p:any)=> lista.push({
          data: p.payment_date, tipo:'saida', categoria:'Fornecedor',
          descricao: p.client_name || 'Fornecedor', valor: Number(p.value)||0,
        }))
      } catch {}

      // ── SAÍDAS: combustível ──
      try {
        let q = supabase.from('fuel_records').select('record_date,total_value').gte('record_date', ini).lte('record_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((f:any)=> lista.push({
          data: f.record_date, tipo:'saida', categoria:'Combustível',
          descricao: 'Abastecimento', valor: Number(f.total_value)||0,
        }))
      } catch {}

      // ── SAÍDAS: fretes pagos ──
      try {
        let q = supabase.from('frete_pagamentos').select('payment_date,value').gte('payment_date', ini).lte('payment_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((f:any)=> lista.push({
          data: f.payment_date, tipo:'saida', categoria:'Frete',
          descricao: 'Pagamento de frete', valor: Number(f.value)||0,
        }))
      } catch {}

      // ── SAÍDAS: contas a pagar quitadas (aprox. pela data de vencimento) ──
      try {
        let q = supabase.from('accounts_payable').select('valor,status,due_date,descricao').eq('status','paid').gte('due_date', ini).lte('due_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((c:any)=> lista.push({
          data: c.due_date, tipo:'saida', categoria:'Conta paga',
          descricao: c.descricao || 'Conta a pagar', valor: Number(c.valor)||0,
        }))
      } catch {}

      // ordena por data (asc) pra calcular saldo acumulado
      lista.sort((a,b)=> (a.data||'').localeCompare(b.data||''))
      setMovs(lista)
    } catch {}
    finally { setLoad(false) }
  }

  const totalEntradas = movs.filter(m=>m.tipo==='entrada').reduce((s,m)=>s+m.valor, 0)
  const totalSaidas   = movs.filter(m=>m.tipo==='saida').reduce((s,m)=>s+m.valor, 0)
  const saldoPeriodo  = totalEntradas - totalSaidas

  // agrupa por dia, com saldo acumulado
  const porDia: { data:string; entradas:number; saidas:number; saldoDia:number; acum:number }[] = []
  let acum = 0
  const dias = Array.from(new Set(movs.map(m=>m.data))).sort()
  dias.forEach(d=>{
    const ent = movs.filter(m=>m.data===d && m.tipo==='entrada').reduce((s,m)=>s+m.valor,0)
    const sai = movs.filter(m=>m.data===d && m.tipo==='saida').reduce((s,m)=>s+m.valor,0)
    const saldoDia = ent - sai
    acum += saldoDia
    porDia.push({ data:d, entradas:ent, saidas:sai, saldoDia, acum })
  })

  // resumo por categoria (saídas)
  const porCategoria: Record<string,number> = {}
  movs.filter(m=>m.tipo==='saida').forEach(m=>{ porCategoria[m.categoria] = (porCategoria[m.categoria]||0) + m.valor })
  const catRows = Object.entries(porCategoria).sort((a,b)=>b[1]-a[1])

  function exportar() {
    exportCsv('fluxo_caixa',
      [{chave:'data',titulo:'Data'},{chave:'entradas',titulo:'Entradas'},{chave:'saidas',titulo:'Saídas'},{chave:'saldoDia',titulo:'Saldo do dia'},{chave:'acum',titulo:'Saldo acumulado'}],
      porDia.map(d=>({ data:fmtBR(d.data), entradas:d.entradas, saidas:d.saidas, saldoDia:d.saldoDia, acum:d.acum }))
    )
  }

  const Periodo = (
    <div className="flex gap-1 flex-wrap">
      {([['mes','Mês'],['30d','30 dias'],['ano','Ano'],['custom','Período']] as const).map(([k,l])=>(
        <div key={k} onClick={()=>setPeriod(k)}
          style={{padding:'6px 10px',borderRadius:'9px',fontSize:'11px',fontWeight:700,cursor:'pointer',
            background: period===k?'rgba(232,130,44,.12)':'var(--s1)',
            border:`1px solid ${period===k?'rgba(232,130,44,.4)':'var(--bd)'}`,
            color: period===k?'var(--br)':'var(--t2)'}}>{l}</div>
      ))}
    </div>
  )

  return (
    <div className="page-enter p-3">
      <SH label="💰 Fluxo de Caixa" action={
        <div className="flex gap-1.5 items-center">
          {movs.length>0 && <Btn onClick={exportar} size="sm" variant="secondary">📊 Excel</Btn>}
        </div>
      } />

      <div className="mb-3">{Periodo}</div>
      {period==='custom' && (
        <div className="grid grid-cols-2 gap-2 mb-3">
          <Input label="De"  type="date" value={pFrom} onChange={(v:string)=>setPFrom(v)} />
          <Input label="Até" type="date" value={pTo}   onChange={(v:string)=>setPTo(v)} />
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 mb-3">
        <KPI num={money(totalEntradas)} label="Entradas" color="green" />
        <KPI num={money(totalSaidas)}   label="Saídas" color="red" />
        <KPI num={money(saldoPeriodo)}  label="Saldo do período" color={saldoPeriodo>=0?'blue':'red'} />
      </div>

      {loading ? <Empty icon="⏳" text="Carregando..." />
      : movs.length===0 ? <Empty icon="💰" text="Nenhum movimento de caixa no período" />
      : <>
          {/* Saídas por categoria */}
          {catRows.length>0 && (
            <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              <div style={{fontSize:'11px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'8px'}}>Saídas por categoria</div>
              {catRows.map(([cat,val])=>(
                <div key={cat} className="flex justify-between py-1" style={{fontSize:'12px',borderBottom:'1px solid var(--bd)'}}>
                  <span style={{color:'var(--t3)'}}>{cat}</span>
                  <span style={{fontWeight:700,color:'var(--rd)'}}>{money(val)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Tabela dia-a-dia com saldo acumulado */}
          <div className="rounded-xl overflow-hidden" style={{border:'1px solid var(--bd)'}}>
            <div className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 1fr 1fr 1fr 1fr',background:'var(--s2)',fontSize:'9px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
              <span>Data</span>
              <span style={{textAlign:'right'}}>Entradas</span>
              <span style={{textAlign:'right'}}>Saídas</span>
              <span style={{textAlign:'right'}}>Saldo dia</span>
              <span style={{textAlign:'right'}}>Acumulado</span>
            </div>
            {porDia.map((d,i)=>(
              <div key={i} className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 1fr 1fr 1fr 1fr',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'11px'}}>
                <span style={{color:'var(--t2)'}}>{fmtBR(d.data)}</span>
                <span style={{textAlign:'right',color: d.entradas>0?'var(--gn)':'var(--t3)'}}>{d.entradas>0?money(d.entradas):'—'}</span>
                <span style={{textAlign:'right',color: d.saidas>0?'var(--rd)':'var(--t3)'}}>{d.saidas>0?money(d.saidas):'—'}</span>
                <span style={{textAlign:'right',fontWeight:700,color: d.saldoDia>=0?'var(--gn)':'var(--rd)'}}>{money(d.saldoDia)}</span>
                <span style={{textAlign:'right',fontWeight:800,color: d.acum>=0?'var(--cy)':'var(--rd)'}}>{money(d.acum)}</span>
              </div>
            ))}
            <div className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 1fr 1fr 1fr 1fr',background:'rgba(232,130,44,.1)',borderTop:'2px solid rgba(232,130,44,.3)',fontSize:'11px',fontWeight:800}}>
              <span>TOTAL</span>
              <span style={{textAlign:'right',color:'var(--gn)'}}>{money(totalEntradas)}</span>
              <span style={{textAlign:'right',color:'var(--rd)'}}>{money(totalSaidas)}</span>
              <span style={{textAlign:'right',color: saldoPeriodo>=0?'var(--gn)':'var(--rd)'}}>{money(saldoPeriodo)}</span>
              <span></span>
            </div>
          </div>

          <div style={{fontSize:'9px',color:'var(--t3)',marginTop:'8px',lineHeight:1.4}}>
            Caixa real: considera recebimentos e pagamentos na data em que ocorreram. Entradas = recebimentos de clientes. Saídas = pagamentos a fornecedores, combustível, fretes pagos e contas a pagar quitadas.
          </div>
        </>}
    </div>
  )
}
