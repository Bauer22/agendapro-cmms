'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { KPI, SH, Empty } from '@/components/ui'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:0})}`
const MES_LBL = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']

type MesDado = { mes:number; vendas:number; custoMadeira:number; combustivel:number; frete:number }

export default function BIPage({ profile }: Props) {
  const cid = profile?.company_id || null
  const [ano, setAno]   = useState(new Date().getFullYear())
  const [loading, setLoad] = useState(true)
  const [meses, setMeses] = useState<MesDado[]>([])
  const [topCli, setTopCli] = useState<{nome:string; valor:number}[]>([])
  const [topProd, setTopProd] = useState<{nome:string; valor:number}[]>([])

  useEffect(()=>{ load() }, [ano])

  async function load() {
    setLoad(true)
    try {
      const ini = `${ano}-01-01`, fim = `${ano}-12-31`
      const comCid = (q:any)=> cid ? q.eq('company_id', cid) : q
      const base: MesDado[] = Array.from({length:12}, (_,i)=>({ mes:i, vendas:0, custoMadeira:0, combustivel:0, frete:0 }))
      const mesDe = (d:string)=> d ? (new Date(d+'T00:00:00').getMonth()) : -1

      // Vendas (faturamento) por mês + rankings
      const cliMap: Record<string,number> = {}
      const prodMap: Record<string,number> = {}
      try {
        let q = supabase.from('sales_orders').select('total_value,sale_date,client_name,product_name,status').in('status',['quote','confirmed','production','delivered','active']).gte('sale_date', ini).lte('sale_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((o:any)=>{
          const m = mesDe(o.sale_date); const v = Number(o.total_value)||0
          if (m>=0) base[m].vendas += v
          if (v>0) {
            const cn = o.client_name||'—'; cliMap[cn] = (cliMap[cn]||0)+v
            const pn = o.product_name||'—'; prodMap[pn] = (prodMap[pn]||0)+v
          }
        })
      } catch {}

      // Custo madeira (compras) por mês
      try {
        let q = supabase.from('wood_entries').select('total_value,data_entrada').gte('data_entrada', ini).lte('data_entrada', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((w:any)=>{ const m = mesDe(w.data_entrada); if (m>=0) base[m].custoMadeira += Number(w.total_value)||0 })
      } catch {}

      // Combustível por mês
      try {
        let q = supabase.from('fuel_records').select('total_value,record_date').gte('record_date', ini).lte('record_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((f:any)=>{ const m = mesDe(f.record_date); if (m>=0) base[m].combustivel += Number(f.total_value)||0 })
      } catch {}

      // Frete pago por mês
      try {
        let q = supabase.from('frete_pagamentos').select('value,payment_date').gte('payment_date', ini).lte('payment_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((f:any)=>{ const m = mesDe(f.payment_date); if (m>=0) base[m].frete += Number(f.value)||0 })
      } catch {}

      setMeses(base)
      setTopCli(Object.entries(cliMap).map(([nome,valor])=>({nome,valor})).sort((a,b)=>b.valor-a.valor).slice(0,8))
      setTopProd(Object.entries(prodMap).map(([nome,valor])=>({nome,valor})).sort((a,b)=>b.valor-a.valor).slice(0,8))
    } catch {}
    finally { setLoad(false) }
  }

  const custoTotalMes = (m:MesDado)=> m.custoMadeira + m.combustivel + m.frete
  const totVendas = meses.reduce((s,m)=>s+m.vendas,0)
  const totMadeira = meses.reduce((s,m)=>s+m.custoMadeira,0)
  const totCombust = meses.reduce((s,m)=>s+m.combustivel,0)
  const totFrete   = meses.reduce((s,m)=>s+m.frete,0)
  const totCusto   = totMadeira + totCombust + totFrete
  const margem     = totVendas - totCusto
  const margemPct  = totVendas>0 ? (margem/totVendas*100) : 0

  // escala dos gráficos
  const maxBarra = Math.max(1, ...meses.map(m=>Math.max(m.vendas, custoTotalMes(m))))

  const anos = [new Date().getFullYear(), new Date().getFullYear()-1, new Date().getFullYear()-2]

  return (
    <div className="page-enter p-3">
      <SH label="📊 BI — Painel Gerencial" action={
        <div className="flex gap-1">
          {anos.map(a=>(
            <div key={a} onClick={()=>setAno(a)}
              style={{padding:'6px 10px',borderRadius:'9px',fontSize:'11px',fontWeight:700,cursor:'pointer',
                background: ano===a?'rgba(232,130,44,.12)':'var(--s1)',
                border:`1px solid ${ano===a?'rgba(232,130,44,.4)':'var(--bd)'}`,
                color: ano===a?'var(--br)':'var(--t2)'}}>{a}</div>
          ))}
        </div>
      } />

      {loading ? <Empty icon="⏳" text="Carregando..." />
      : totVendas===0 && totCusto===0 ? <Empty icon="📊" text={`Sem dados em ${ano}`} />
      : <>
          {/* KPIs do ano */}
          <div className="grid grid-cols-2 gap-2 mb-3">
            <KPI num={money(totVendas)} label={`Faturamento ${ano}`} color="green" />
            <KPI num={money(totCusto)}  label="Custos (madeira+comb.+frete)" color="red" />
            <KPI num={money(margem)}    label="Margem bruta" color={margem>=0?'blue':'red'} />
            <KPI num={`${margemPct.toFixed(1)}%`} label="% Margem" color={margemPct>=0?'green':'red'} />
          </div>

          {/* Gráfico barras: vendas x custos por mês (SVG puro) */}
          <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div className="flex justify-between items-center mb-2">
              <div style={{fontSize:'11px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.5px'}}>Vendas × Custos por mês</div>
              <div className="flex gap-3" style={{fontSize:'9px'}}>
                <span style={{color:'var(--gn)'}}>■ Vendas</span>
                <span style={{color:'var(--rd)'}}>■ Custos</span>
              </div>
            </div>
            <BarrasMensais meses={meses} custoTotalMes={custoTotalMes} maxBarra={maxBarra} />
          </div>

          {/* Gráfico linha: margem por mês */}
          <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div style={{fontSize:'11px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'8px'}}>Margem por mês (vendas − custos)</div>
            <LinhaMargem meses={meses} custoTotalMes={custoTotalMes} />
          </div>

          {/* Composição de custos */}
          <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div style={{fontSize:'11px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'8px'}}>Composição dos custos</div>
            {[['🪵 Madeira',totMadeira,'var(--rd)'],['⛽ Combustível',totCombust,'var(--am)'],['🚚 Frete',totFrete,'var(--pp)']].map(([lbl,val,cor]:any)=>{
              const pct = totCusto>0 ? (val/totCusto*100) : 0
              return (
                <div key={lbl} className="mb-2">
                  <div className="flex justify-between" style={{fontSize:'11px',marginBottom:'2px'}}>
                    <span style={{color:'var(--t3)'}}>{lbl}</span>
                    <span style={{fontWeight:700,color:cor}}>{money(val)} · {pct.toFixed(0)}%</span>
                  </div>
                  <div style={{height:'7px',background:'var(--s2)',borderRadius:'4px',overflow:'hidden'}}>
                    <div style={{width:`${pct}%`,height:'100%',background:cor,borderRadius:'4px'}} />
                  </div>
                </div>
              )
            })}
          </div>

          {/* Rankings */}
          <div className="grid grid-cols-1 gap-3">
            <Ranking titulo="🏆 Top clientes (faturamento)" linhas={topCli} />
            <Ranking titulo="📦 Top produtos (faturamento)" linhas={topProd} />
          </div>
        </>}
    </div>
  )
}

// ── Gráfico de barras agrupadas (vendas verde / custos vermelho) ──
function BarrasMensais({ meses, custoTotalMes, maxBarra }:{ meses:MesDado[]; custoTotalMes:(m:MesDado)=>number; maxBarra:number }) {
  const W = 340, H = 150, padB = 18, padT = 6
  const alturaUtil = H - padB - padT
  const grupoW = W / 12
  const barW = grupoW/2 - 2
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:'100%',height:'auto',display:'block'}}>
      {meses.map((m,i)=>{
        const custo = custoTotalMes(m)
        const hV = maxBarra>0 ? (m.vendas/maxBarra)*alturaUtil : 0
        const hC = maxBarra>0 ? (custo/maxBarra)*alturaUtil : 0
        const x = i*grupoW + 2
        return (
          <g key={i}>
            <rect x={x} y={padT+alturaUtil-hV} width={barW} height={hV} fill="var(--gn)" rx="1.5" />
            <rect x={x+barW+1} y={padT+alturaUtil-hC} width={barW} height={hC} fill="var(--rd)" rx="1.5" />
            <text x={x+barW} y={H-6} fontSize="7" fill="var(--t3)" textAnchor="middle">{MES_LBL[i]}</text>
          </g>
        )
      })}
    </svg>
  )
}

// ── Linha da margem mensal ──
function LinhaMargem({ meses, custoTotalMes }:{ meses:MesDado[]; custoTotalMes:(m:MesDado)=>number }) {
  const W = 340, H = 130, padB = 18, padT = 6, padL = 4
  const margens = meses.map(m=> m.vendas - custoTotalMes(m))
  const maxAbs = Math.max(1, ...margens.map(v=>Math.abs(v)))
  const alturaUtil = H - padB - padT
  const zeroY = padT + alturaUtil/2
  const escala = (alturaUtil/2) / maxAbs
  const stepX = (W - padL*2) / 11
  const pts = margens.map((v,i)=> `${padL + i*stepX},${zeroY - v*escala}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:'100%',height:'auto',display:'block'}}>
      {/* linha do zero */}
      <line x1={padL} y1={zeroY} x2={W-padL} y2={zeroY} stroke="var(--bd)" strokeWidth="1" strokeDasharray="3 3" />
      <polyline points={pts} fill="none" stroke="var(--cy)" strokeWidth="2" />
      {margens.map((v,i)=>(
        <g key={i}>
          <circle cx={padL + i*stepX} cy={zeroY - v*escala} r="2.5" fill={v>=0?'var(--gn)':'var(--rd)'} />
          <text x={padL + i*stepX} y={H-6} fontSize="7" fill="var(--t3)" textAnchor="middle">{MES_LBL[i]}</text>
        </g>
      ))}
    </svg>
  )
}

// ── Ranking horizontal (barra proporcional) ──
function Ranking({ titulo, linhas }:{ titulo:string; linhas:{nome:string; valor:number}[] }) {
  const max = Math.max(1, ...linhas.map(l=>l.valor))
  return (
    <div className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
      <div style={{fontSize:'11px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'8px'}}>{titulo}</div>
      {linhas.length===0 ? <div style={{fontSize:'11px',color:'var(--t3)'}}>Sem dados</div>
      : linhas.map((l,i)=>(
          <div key={i} className="mb-2">
            <div className="flex justify-between" style={{fontSize:'11px',marginBottom:'2px'}}>
              <span style={{color:'var(--t2)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',maxWidth:'70%'}}>{i+1}. {l.nome}</span>
              <span style={{fontWeight:700,color:'var(--gn)'}}>{money(l.valor)}</span>
            </div>
            <div style={{height:'6px',background:'var(--s2)',borderRadius:'4px',overflow:'hidden'}}>
              <div style={{width:`${(l.valor/max)*100}%`,height:'100%',background:'var(--br)',borderRadius:'4px'}} />
            </div>
          </div>
        ))}
    </div>
  )
}
