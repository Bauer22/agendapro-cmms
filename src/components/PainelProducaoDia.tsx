'use client'
import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'

// ═══════════════════════════════════════════════════════════════
// PainelProducaoDia — painel de produção do dia para o Dashboard.
// - Atualiza sozinho a cada 5 minutos + botão "Atualizar agora".
// - KPIs do dia (pacotes, m³, tempo médio entre pacotes).
// - Gráfico: produção (m³) por dia na semana.
// - Gráfico: tempo médio (min) entre pacotes por dia na semana.
// ═══════════════════════════════════════════════════════════════

const m3fmt = (v:number) => (v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
const REFRESH_MS = 5 * 60 * 1000

function diaISO(d:Date){ return d.toISOString().split('T')[0] }
function labelDia(iso:string){ const [,,dd]=iso.split('-'); const dt=new Date(iso+'T00:00:00'); const w=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][dt.getDay()]; return `${w} ${dd}` }

export default function PainelProducaoDia() {
  const [pacotesHoje, setPacotesHoje] = useState<any[]>([])
  const [semana, setSemana] = useState<any[]>([])   // {dia, total_m3, media_min}
  const [ultima, setUltima] = useState<Date|null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const hoje = diaISO(new Date())
    const ini = diaISO(new Date(Date.now() - 6*86400000))  // últimos 7 dias
    const [ph, ps, pr] = await Promise.all([
      supabase.from('producao_pacotes').select('*').eq('dia',hoje).order('created_at',{ascending:true}),
      supabase.from('producao_pacotes').select('dia,volume_m3,created_at').gte('dia',ini).lte('dia',hoje),
      // renda do dia = tanque ÷ produzido (production_records)
      supabase.from('production_records').select('prod_date,tank_m3,produced_m3').gte('prod_date',ini).lte('prod_date',hoje),
    ])
    setPacotesHoje(ph.data||[])

    // renda por dia (soma do tanque ÷ soma do produzido no dia)
    const rendaByDia:Record<string,{tank:number;prod:number}> = {}
    ;(pr.data||[]).forEach((r:any)=>{
      const k=r.prod_date
      if(!rendaByDia[k]) rendaByDia[k]={tank:0,prod:0}
      rendaByDia[k].tank += (+r.tank_m3||0)
      rendaByDia[k].prod += (+r.produced_m3||0)
    })

    // agrega por dia
    const byDia:Record<string,{total:number;times:number[]}> = {}
    ;(ps.data||[]).forEach((p:any)=>{
      const k=p.dia
      if(!byDia[k]) byDia[k]={total:0,times:[]}
      byDia[k].total += (+p.volume_m3||0)
      if(p.created_at) byDia[k].times.push(new Date(p.created_at).getTime())
    })
    const dias:any[]=[]
    for(let i=6;i>=0;i--){
      const k=diaISO(new Date(Date.now()-i*86400000))
      const b=byDia[k]
      let media:number|null=null
      if(b && b.times.length>1){
        b.times.sort((a,b2)=>a-b2)
        media = ((b.times[b.times.length-1]-b.times[0])/60000)/(b.times.length-1)
      }
      const rd = rendaByDia[k]
      const renda = (rd && rd.prod>0) ? rd.tank/rd.prod : null
      dias.push({ dia:k, total_m3:b?b.total:0, media_min:media, renda })
    }
    setSemana(dias)
    setUltima(new Date())
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  // KPIs do dia
  const qtd = pacotesHoje.length
  const totalM3 = pacotesHoje.reduce((s,p)=>s+(+p.volume_m3||0),0)
  const times = pacotesHoje.filter(p=>p.created_at).map(p=>new Date(p.created_at).getTime()).sort((a,b)=>a-b)
  const mediaMin = times.length>1 ? ((times[times.length-1]-times[0])/60000)/(times.length-1) : null

  // Gráfico de barras SVG com grid, gradiente e número dentro da área (não estoura).
  const Bar = ({dados, valorDe, fmt, sub, grad, corLinha, compacto=false}:{dados:any[];valorDe:(d:any)=>number;fmt:(d:any)=>string;sub?:(d:any)=>string;grad:string;corLinha:string;compacto?:boolean}) => {
    const max = Math.max(1, ...dados.map(valorDe))
    // compacto = gráfico mais baixo (pro tempo médio, que costuma ter valores baixos/zero)
    const W = 1000, H = compacto ? 120 : 220, padT = compacto ? 24 : 34, padB = 26, padL = 4
    const alt = H - padT - padB
    const n = dados.length || 1
    const slot = (W - padL) / n
    const bw = Math.min(slot * 0.52, 80)
    const linhas = compacto ? 2 : 4
    return (
      <svg viewBox={`0 0 ${W} ${H}`} style={{width:'100%',height:'auto',maxHeight: compacto?'90px':'150px',display:'block'}}>
        {/* grid horizontal */}
        {Array.from({length:linhas+1},(_,k)=>{
          const y = padT + (alt/linhas)*k
          return <line key={k} x1={padL} y1={y} x2={W} y2={y} stroke="var(--bd)" strokeWidth="0.5" strokeDasharray="2 3" opacity="0.5" />
        })}
        {dados.map((d,i)=>{
          const v = valorDe(d)
          const h = max>0 ? (v/max)*alt : 0
          const x = padL + i*slot + (slot-bw)/2
          const y = padT + alt - h
          return (
            <g key={i}>
              {v>0 && <rect x={x} y={y} width={bw} height={h} fill={grad} rx="3" />}
              {v>0 && <text x={x+bw/2} y={(sub && sub(d)) ? y-16 : y-5} fontSize="13" fontWeight="700" fill="var(--t2)" textAnchor="middle">{fmt(d)}</text>}
              {v>0 && sub && sub(d) && <text x={x+bw/2} y={y-4} fontSize="10.5" fontWeight="600" fill="#a78bfa" textAnchor="middle">{sub(d)}</text>}
              <text x={x+bw/2} y={H-7} fontSize="12" fill="var(--t3)" textAnchor="middle">{labelDia(d.dia)}</text>
            </g>
          )
        })}
      </svg>
    )
  }

  return (
    <div className="rounded-2xl p-3.5 mb-3" style={{
      background:'linear-gradient(160deg,var(--s1),rgba(232,130,44,.05))',
      border:'1px solid var(--bd)',
      boxShadow:'0 1px 0 rgba(255,255,255,.03) inset, 0 8px 24px -16px rgba(0,0,0,.6)',
    }}>
      {/* gradientes dos gráficos */}
      <svg width="0" height="0" style={{position:'absolute'}}>
        <defs>
          <linearGradient id="gProd" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22c55e" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0.4" />
          </linearGradient>
          <linearGradient id="gTempo" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.4" />
          </linearGradient>
        </defs>
      </svg>

      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'12px'}}>
        <div style={{fontSize:'10.5px',fontWeight:800,color:'var(--br)',textTransform:'uppercase',letterSpacing:'1px'}}>🏭 Produção de hoje</div>
        <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
          {ultima && <span style={{fontSize:'9px',color:'var(--t3)'}}>Atualizado {ultima.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</span>}
          <button onClick={load} disabled={loading}
            style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'9px',padding:'6px 11px',color:'var(--cy)',fontSize:'11px',fontWeight:700,cursor:'pointer'}}>
            {loading?'⏳':'🔄'} Atualizar
          </button>
        </div>
      </div>

      {/* KPIs tech */}
      <div style={{display:'flex',gap:'10px',marginBottom:'14px'}}>
        {[
          {lbl:'Pacotes hoje', val:String(qtd), cor:'#a78bfa', ic:'📦'},
          {lbl:'m³ hoje', val:m3fmt(totalM3), cor:'#22c55e', ic:'🪵'},
          {lbl:'Média min/pacote', val:mediaMin!=null?mediaMin.toFixed(1):'—', cor:'#38bdf8', ic:'⏱️'},
        ].map((k,i)=>(
          <div key={i} className="rounded-2xl" style={{flex:1,position:'relative',overflow:'hidden',padding:'11px 12px',
            background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.08))',border:'1px solid var(--bd)',
            boxShadow:'0 8px 24px -18px rgba(0,0,0,.7)'}}>
            <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:k.cor,boxShadow:`0 0 12px ${k.cor}`}} />
            <div className="flex justify-between items-start">
              <div style={{minWidth:0}}>
                <div style={{fontSize:'8.5px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700}}>{k.lbl}</div>
                <div style={{fontSize:'21px',fontWeight:800,color:'var(--t1)',marginTop:'3px',fontFamily:"'Sora',system-ui",letterSpacing:'-.5px'}}>{k.val}</div>
              </div>
              <span style={{fontSize:'14px',opacity:.85}}>{k.ic}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Gráfico produção semanal */}
      <div style={{fontSize:'9.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'6px'}}>Produção por dia (m³) — 7 dias</div>
      <Bar dados={semana} valorDe={(d)=>d.total_m3} fmt={(d)=>m3fmt(d.total_m3)} sub={(d)=>d.renda!=null?`renda ${d.renda.toFixed(2)}`:''} grad="url(#gProd)" corLinha="#22c55e" />

      {/* Gráfico tempo médio entre pacotes */}
      <div style={{fontSize:'9.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',margin:'12px 0 6px'}}>Tempo médio entre pacotes (min) — 7 dias</div>
      <Bar dados={semana} valorDe={(d)=>d.media_min||0} fmt={(d)=>d.media_min!=null?d.media_min.toFixed(0):'—'} grad="url(#gTempo)" corLinha="#38bdf8" compacto />
    </div>
  )
}
