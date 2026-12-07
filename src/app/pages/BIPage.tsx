'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { SH, Empty } from '@/components/ui'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

const money  = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:0})}`
const moneyK = (v:number) => Math.abs(v)>=1000 ? `${(v/1000).toLocaleString('pt-BR',{maximumFractionDigits:0})}k` : String(Math.round(v))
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

      try {
        let q = supabase.from('wood_entries').select('total_value,data_entrada').gte('data_entrada', ini).lte('data_entrada', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((w:any)=>{ const m = mesDe(w.data_entrada); if (m>=0) base[m].custoMadeira += Number(w.total_value)||0 })
      } catch {}

      try {
        let q = supabase.from('fuel_records').select('total_value,record_date').gte('record_date', ini).lte('record_date', fim)
        const { data } = await comCid(q)
        ;(data||[]).forEach((f:any)=>{ const m = mesDe(f.record_date); if (m>=0) base[m].combustivel += Number(f.total_value)||0 })
      } catch {}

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

  const maxBarra = Math.max(1, ...meses.map(m=>Math.max(m.vendas, custoTotalMes(m))))
  const anos = [new Date().getFullYear(), new Date().getFullYear()-1, new Date().getFullYear()-2]

  return (
    <div className="page-enter p-3" style={{position:'relative'}}>
      {/* definições de gradiente/filtros usados nos SVGs (uma vez na página) */}
      <svg width="0" height="0" style={{position:'absolute'}}>
        <defs>
          <linearGradient id="gVendas" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2fa89a" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#2fa89a" stopOpacity="0.35" />
          </linearGradient>
          <linearGradient id="gCustos" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e8822c" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#e8822c" stopOpacity="0.3" />
          </linearGradient>
          <linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.2" result="b" />
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
      </svg>

      <SH label="📊 BI — Painel Gerencial" action={
        <div className="flex gap-1">
          {anos.map(a=>(
            <div key={a} onClick={()=>setAno(a)}
              style={{padding:'6px 12px',borderRadius:'10px',fontSize:'11px',fontWeight:800,cursor:'pointer',letterSpacing:'.3px',
                background: ano===a?'linear-gradient(135deg,rgba(47,168,154,.25),rgba(47,168,154,.08))':'var(--s1)',
                border:`1px solid ${ano===a?'rgba(47,168,154,.6)':'var(--bd)'}`,
                boxShadow: ano===a?'0 0 14px rgba(47,168,154,.25)':'none',
                color: ano===a?'var(--cy)':'var(--t3)'}}>{a}</div>
          ))}
        </div>
      } />

      {loading ? <Empty icon="⏳" text="Carregando..." />
      : totVendas===0 && totCusto===0 ? <Empty icon="📊" text={`Sem dados em ${ano}`} />
      : <>
          {/* KPIs tech */}
          <div className="grid grid-cols-2 gap-2.5 mb-3">
            <KpiTech icon="💵" label={`Faturamento ${ano}`} valor={money(totVendas)} cor="#2fa89a" />
            <KpiTech icon="📉" label="Custos totais" valor={money(totCusto)} cor="#e8822c" />
            <KpiTech icon="📈" label="Margem bruta" valor={money(margem)} cor={margem>=0?'#38bdf8':'#ef4444'} />
            <KpiTech icon="🎯" label="% Margem" valor={`${margemPct.toFixed(1)}%`} cor={margemPct>=0?'#22c55e':'#ef4444'}
              extra={<MiniGauge pct={Math.max(0,Math.min(100,margemPct))} cor={margemPct>=0?'#22c55e':'#ef4444'} />} />
          </div>

          {/* Barras: vendas x custos */}
          <Painel titulo="Vendas × Custos por mês" legenda={
            <div className="flex gap-3" style={{fontSize:'9px',fontWeight:700}}>
              <span style={{color:'#2fa89a'}}>● Vendas</span>
              <span style={{color:'#e8822c'}}>● Custos</span>
            </div>
          }>
            <BarrasMensais meses={meses} custoTotalMes={custoTotalMes} maxBarra={maxBarra} />
          </Painel>

          {/* Linha margem com área */}
          <Painel titulo="Evolução da margem">
            <LinhaMargem meses={meses} custoTotalMes={custoTotalMes} />
          </Painel>

          {/* Donut composição de custos */}
          <Painel titulo="Composição dos custos">
            <DonutCustos madeira={totMadeira} combustivel={totCombust} frete={totFrete} total={totCusto} />
          </Painel>

          {/* Rankings */}
          <div className="grid grid-cols-1 gap-3">
            <Ranking titulo="🏆 Top clientes" linhas={topCli} cor="#2fa89a" />
            <Ranking titulo="📦 Top produtos" linhas={topProd} cor="#38bdf8" />
          </div>
        </>}
    </div>
  )
}

// ── Card de painel com borda luminosa ──
function Painel({ titulo, legenda, children }:{ titulo:string; legenda?:any; children:any }) {
  return (
    <div className="rounded-2xl p-3.5 mb-3" style={{
      background:'linear-gradient(160deg,var(--s1),rgba(47,168,154,.04))',
      border:'1px solid var(--bd)',
      boxShadow:'0 1px 0 rgba(255,255,255,.03) inset, 0 8px 24px -16px rgba(0,0,0,.6)',
    }}>
      <div className="flex justify-between items-center mb-3">
        <div style={{fontSize:'10.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px'}}>{titulo}</div>
        {legenda}
      </div>
      {children}
    </div>
  )
}

// ── KPI estilo tech ──
function KpiTech({ icon, label, valor, cor, extra }:{ icon:string; label:string; valor:string; cor:string; extra?:any }) {
  return (
    <div className="rounded-2xl p-3" style={{
      background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.08))',
      border:`1px solid var(--bd)`, position:'relative', overflow:'hidden',
      boxShadow:'0 8px 24px -18px rgba(0,0,0,.7)',
    }}>
      <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:cor,boxShadow:`0 0 12px ${cor}`}} />
      <div className="flex justify-between items-start">
        <div>
          <div style={{fontSize:'9px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.6px',fontWeight:700}}>{label}</div>
          <div style={{fontSize:'19px',fontWeight:800,color:'var(--t1)',marginTop:'3px',fontFamily:"'Sora',system-ui",letterSpacing:'-.5px'}}>{valor}</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span style={{fontSize:'15px',opacity:.9}}>{icon}</span>
          {extra}
        </div>
      </div>
    </div>
  )
}

// ── Mini medidor circular (pro % margem) ──
function MiniGauge({ pct, cor }:{ pct:number; cor:string }) {
  const r = 11, c = 2*Math.PI*r
  const off = c - (pct/100)*c
  return (
    <svg width="30" height="30" viewBox="0 0 30 30">
      <circle cx="15" cy="15" r={r} fill="none" stroke="var(--bd)" strokeWidth="3" />
      <circle cx="15" cy="15" r={r} fill="none" stroke={cor} strokeWidth="3" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={off} transform="rotate(-90 15 15)" />
    </svg>
  )
}

// ── Barras agrupadas com grid e eixo ──
function BarrasMensais({ meses, custoTotalMes, maxBarra }:{ meses:MesDado[]; custoTotalMes:(m:MesDado)=>number; maxBarra:number }) {
  const W = 340, H = 168, padB = 20, padT = 14, padL = 26
  const alturaUtil = H - padB - padT
  const areaW = W - padL
  const grupoW = areaW / 12
  const barW = grupoW/2 - 2.2
  const linhas = 4
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:'100%',height:'auto',display:'block'}}>
      {/* grid horizontal + rótulos do eixo Y */}
      {Array.from({length:linhas+1},(_,k)=>{
        const y = padT + (alturaUtil/linhas)*k
        const val = maxBarra * (1 - k/linhas)
        return (
          <g key={k}>
            <line x1={padL} y1={y} x2={W} y2={y} stroke="var(--bd)" strokeWidth="0.5" strokeDasharray="2 3" opacity="0.5" />
            <text x={padL-3} y={y+2.5} fontSize="6.5" fill="var(--t3)" textAnchor="end">{moneyK(val)}</text>
          </g>
        )
      })}
      {meses.map((m,i)=>{
        const custo = custoTotalMes(m)
        const hV = maxBarra>0 ? (m.vendas/maxBarra)*alturaUtil : 0
        const hC = maxBarra>0 ? (custo/maxBarra)*alturaUtil : 0
        const x = padL + i*grupoW + 1.5
        return (
          <g key={i}>
            <rect x={x} y={padT+alturaUtil-hV} width={barW} height={hV} fill="url(#gVendas)" rx="2" />
            <rect x={x+barW+1.2} y={padT+alturaUtil-hC} width={barW} height={hC} fill="url(#gCustos)" rx="2" />
            <text x={x+barW} y={H-7} fontSize="6.5" fill="var(--t3)" textAnchor="middle">{MES_LBL[i]}</text>
          </g>
        )
      })}
    </svg>
  )
}

// ── Linha da margem com área preenchida ──
function LinhaMargem({ meses, custoTotalMes }:{ meses:MesDado[]; custoTotalMes:(m:MesDado)=>number }) {
  const W = 340, H = 150, padB = 20, padT = 16, padL = 26
  const margens = meses.map(m=> m.vendas - custoTotalMes(m))
  const maxAbs = Math.max(1, ...margens.map(v=>Math.abs(v)))
  const alturaUtil = H - padB - padT
  const zeroY = padT + alturaUtil/2
  const escala = (alturaUtil/2) / maxAbs
  const stepX = (W - padL - 6) / 11
  const px = (i:number)=> padL + i*stepX
  const py = (v:number)=> zeroY - v*escala
  const pts = margens.map((v,i)=> `${px(i)},${py(v)}`).join(' ')
  const areaPath = `M ${px(0)},${zeroY} ` + margens.map((v,i)=>`L ${px(i)},${py(v)}`).join(' ') + ` L ${px(11)},${zeroY} Z`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:'100%',height:'auto',display:'block'}}>
      {/* rótulos eixo Y (máx / 0 / -máx) */}
      {[['+'+moneyK(maxAbs),padT+4],['0',zeroY+2],['-'+moneyK(maxAbs),H-padB]].map(([t,y]:any,k)=>(
        <text key={k} x={padL-3} y={y} fontSize="6.5" fill="var(--t3)" textAnchor="end">{t}</text>
      ))}
      <line x1={padL} y1={zeroY} x2={W-4} y2={zeroY} stroke="var(--bd)" strokeWidth="0.8" strokeDasharray="3 3" />
      <path d={areaPath} fill="url(#gArea)" />
      <polyline points={pts} fill="none" stroke="#38bdf8" strokeWidth="2.2" filter="url(#glow)"
        strokeLinejoin="round" strokeLinecap="round" />
      {margens.map((v,i)=>(
        <g key={i}>
          <circle cx={px(i)} cy={py(v)} r="3" fill={v>=0?'#22c55e':'#ef4444'} stroke="var(--s1)" strokeWidth="1.3" />
          <text x={px(i)} y={H-7} fontSize="6.5" fill="var(--t3)" textAnchor="middle">{MES_LBL[i]}</text>
        </g>
      ))}
    </svg>
  )
}

// ── Donut de composição de custos ──
function DonutCustos({ madeira, combustivel, frete, total }:{ madeira:number; combustivel:number; frete:number; total:number }) {
  const itens = [
    { lbl:'Madeira', val:madeira, cor:'#e8822c', icon:'🪵' },
    { lbl:'Combustível', val:combustivel, cor:'#eab308', icon:'⛽' },
    { lbl:'Frete', val:frete, cor:'#a78bfa', icon:'🚚' },
  ]
  const R = 48, r = 30, cx = 60, cy = 60, C = 2*Math.PI*R
  let acum = 0
  const segs = itens.map(it=>{
    const frac = total>0 ? it.val/total : 0
    const dash = frac*C
    const seg = { ...it, dash, gap:C-dash, offset: -acum*C, frac }
    acum += frac
    return seg
  })
  return (
    <div className="flex items-center gap-4" style={{flexWrap:'wrap'}}>
      <svg width="120" height="120" viewBox="0 0 120 120" style={{flexShrink:0}}>
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--s2)" strokeWidth={R-r} />
        {segs.map((s,i)=>(
          <circle key={i} cx={cx} cy={cy} r={R} fill="none" stroke={s.cor} strokeWidth={R-r}
            strokeDasharray={`${s.dash} ${s.gap}`} strokeDashoffset={s.offset}
            transform={`rotate(-90 ${cx} ${cy})`} strokeLinecap="butt" />
        ))}
        <text x={cx} y={cy-3} fontSize="9" fill="var(--t3)" textAnchor="middle">Total</text>
        <text x={cx} y={cy+10} fontSize="11" fontWeight="800" fill="var(--t1)" textAnchor="middle" fontFamily="Sora,system-ui">{moneyK(total)}</text>
      </svg>
      <div style={{flex:1,minWidth:'140px'}}>
        {segs.map((s,i)=>(
          <div key={i} className="flex justify-between items-center py-1.5" style={{borderBottom:'1px solid var(--bd)'}}>
            <span style={{fontSize:'11px',color:'var(--t2)',display:'flex',alignItems:'center',gap:'6px'}}>
              <span style={{width:'9px',height:'9px',borderRadius:'3px',background:s.cor,display:'inline-block',boxShadow:`0 0 7px ${s.cor}`}} />
              {s.icon} {s.lbl}
            </span>
            <span style={{fontSize:'11px',fontWeight:800,color:s.cor}}>{money(s.val)} · {(s.frac*100).toFixed(0)}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Ranking horizontal com barra gradiente ──
function Ranking({ titulo, linhas, cor }:{ titulo:string; linhas:{nome:string; valor:number}[]; cor:string }) {
  const max = Math.max(1, ...linhas.map(l=>l.valor))
  return (
    <div className="rounded-2xl p-3.5" style={{
      background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.05))',
      border:'1px solid var(--bd)', boxShadow:'0 8px 24px -18px rgba(0,0,0,.6)',
    }}>
      <div style={{fontSize:'10.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'10px'}}>{titulo}</div>
      {linhas.length===0 ? <div style={{fontSize:'11px',color:'var(--t3)'}}>Sem dados</div>
      : linhas.map((l,i)=>(
          <div key={i} className="mb-2.5">
            <div className="flex justify-between items-center" style={{fontSize:'11px',marginBottom:'3px'}}>
              <span style={{color:'var(--t2)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',maxWidth:'68%'}}>
                <span style={{color:cor,fontWeight:800,marginRight:'5px'}}>{i+1}</span>{l.nome}
              </span>
              <span style={{fontWeight:800,color:'var(--t1)'}}>{money(l.valor)}</span>
            </div>
            <div style={{height:'7px',background:'var(--s2)',borderRadius:'5px',overflow:'hidden'}}>
              <div style={{width:`${(l.valor/max)*100}%`,height:'100%',borderRadius:'5px',
                background:`linear-gradient(90deg,${cor},${cor}99)`, boxShadow:`0 0 8px ${cor}66`}} />
            </div>
          </div>
        ))}
    </div>
  )
}
