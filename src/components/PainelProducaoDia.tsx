'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabase'

const DIAS_HIST = 30   // dias de histórico no gráfico (role para a esquerda p/ ver anteriores)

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
  const [mesM3, setMesM3] = useState(0)
  const [mesRenda, setMesRenda] = useState<number|null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const agora = new Date()
    const hoje = diaISO(agora)
    const ini = diaISO(new Date(Date.now() - (DIAS_HIST-1)*86400000))  // histórico
    const iniMes = diaISO(new Date(agora.getFullYear(), agora.getMonth(), 1))  // 1º dia do mês
    const [ph, ps, pr, pm, prm] = await Promise.all([
      supabase.from('producao_pacotes').select('*').eq('dia',hoje).order('created_at',{ascending:true}),
      supabase.from('producao_pacotes').select('dia,volume_m3,created_at').gte('dia',ini).lte('dia',hoje),
      // renda do dia = tanque ÷ produzido (production_records)
      supabase.from('production_records').select('prod_date,tank_m3,produced_m3').gte('prod_date',ini).lte('prod_date',hoje),
      // produção do mês (m³)
      supabase.from('producao_pacotes').select('volume_m3').gte('dia',iniMes).lte('dia',hoje),
      // renda do mês (soma tanque ÷ soma produzido no mês)
      supabase.from('production_records').select('tank_m3,produced_m3').gte('prod_date',iniMes).lte('prod_date',hoje),
    ])
    setPacotesHoje(ph.data||[])

    // ── Totais do mês ──
    const mesProd = (pm.data||[]).reduce((s:number,p:any)=>s+(+p.volume_m3||0),0)
    let mTank=0, mProd=0
    ;(prm.data||[]).forEach((r:any)=>{ mTank+=(+r.tank_m3||0); mProd+=(+r.produced_m3||0) })
    setMesM3(mesProd)
    setMesRenda(mProd>0 ? mTank/mProd : null)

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
    for(let i=DIAS_HIST-1;i>=0;i--){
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

  const nomeMes = new Date().toLocaleDateString('pt-BR',{month:'short'}).replace('.','')

  // KPIs do dia
  const qtd = pacotesHoje.length
  const totalM3 = pacotesHoje.reduce((s,p)=>s+(+p.volume_m3||0),0)
  const times = pacotesHoje.filter(p=>p.created_at).map(p=>new Date(p.created_at).getTime()).sort((a,b)=>a-b)
  const mediaMin = times.length>1 ? ((times[times.length-1]-times[0])/60000)/(times.length-1) : null

  // Gráfico de barras em HTML/flex (não SVG): altura fixa em px, idêntico no
  // desktop e no celular, sem distorção. Cada barra tem número em cima e dia embaixo.
  const Bar = ({dados, valorDe, fmt, sub, cor, compacto=false}:{dados:any[];valorDe:(d:any)=>number;fmt:(d:any)=>string;sub?:(d:any)=>string;cor:string;compacto?:boolean}) => {
    const max = Math.max(1, ...dados.map(valorDe))
    const alturaBarras = compacto ? 46 : 150   // px da área das barras
    const scrollRef = useRef<HTMLDivElement|null>(null)
    // já abre mostrando o dia de hoje (extremo direito)
    useEffect(()=>{ const el=scrollRef.current; if(el) el.scrollLeft = el.scrollWidth }, [dados.length])
    return (
      <div ref={scrollRef} style={{overflowX:'auto',overflowY:'hidden',WebkitOverflowScrolling:'touch',
        scrollbarWidth:'thin',paddingBottom:'4px'}}>
        <div style={{display:'flex',alignItems:'flex-end',gap:'6px',height:`${alturaBarras+48}px`,
          padding:'0 2px', width:'max-content', minWidth:'100%'}}>
          {dados.map((d,i)=>{
            const v = valorDe(d)
            const h = v>0 ? Math.max(4, (v/max)*alturaBarras) : 0
            const subTxt = (v>0 && sub) ? sub(d) : ''
            const hoje = i===dados.length-1
            return (
              <div key={i} style={{flex:'0 0 auto',width:'52px',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'flex-end',height:'100%'}}>
                {/* rótulos no topo — metragem em cima, renda centralizada logo abaixo */}
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'flex-end',textAlign:'center',lineHeight:1.15,marginBottom:'4px',height:'32px',width:'100%'}}>
                  {v>0 && <span style={{fontSize:'11.5px',fontWeight:800,color:'var(--t1)',fontFamily:"'Sora',system-ui",whiteSpace:'nowrap'}}>{fmt(d)}</span>}
                  {subTxt && <span style={{fontSize:'8.5px',fontWeight:700,color:'#a78bfa',whiteSpace:'nowrap',marginTop:'1px'}}>{subTxt}</span>}
                </div>
                {/* barra */}
                <div title={`${labelDia(d.dia)}: ${fmt(d)}`} style={{width:'34px',height:`${h}px`,borderRadius:'5px 5px 0 0',
                  background:`linear-gradient(180deg,${cor},${cor}66)`, boxShadow:h>0?`0 0 10px ${cor}44`:'none',transition:'height .3s',
                  outline: hoje?`2px solid ${cor}`:'none', outlineOffset:'1px'}}/>
                {/* dia */}
                <div style={{fontSize:'9.5px',color: hoje?'var(--t1)':'var(--t3)',fontWeight: hoje?700:400,marginTop:'5px',whiteSpace:'nowrap'}}>{labelDia(d.dia)}</div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-2xl p-3.5 mb-3" style={{
      background:'linear-gradient(160deg,var(--s1),rgba(232,130,44,.05))',
      border:'1px solid var(--bd)',
      boxShadow:'0 1px 0 rgba(255,255,255,.03) inset, 0 8px 24px -16px rgba(0,0,0,.6)',
    }}>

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
      <div style={{display:'flex',gap:'10px',marginBottom:'14px',flexWrap:'wrap'}}>
        {[
          {lbl:'Pacotes hoje', val:String(qtd), cor:'#a78bfa', ic:'📦'},
          {lbl:'m³ hoje', val:m3fmt(totalM3), cor:'#22c55e', ic:'🪵'},
          {lbl:'Média min/pacote', val:mediaMin!=null?mediaMin.toFixed(1):'—', cor:'#38bdf8', ic:'⏱️'},
          {lbl:`Produção do mês (${nomeMes}) m³`, val:m3fmt(mesM3), cor:'#f97316', ic:'📅'},
          {lbl:`Renda média do mês (${nomeMes})`, val:mesRenda!=null?mesRenda.toFixed(2):'—', cor:'#a78bfa', ic:'📈'},
        ].map((k,i)=>(
          <div key={i} className="rounded-2xl" style={{flex:'1 1 150px',minWidth:'140px',position:'relative',overflow:'hidden',padding:'11px 12px',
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
      <div style={{fontSize:'9.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'6px'}}>Produção por dia (m³) — últimos 30 dias (role p/ ver anteriores)</div>
      <Bar dados={semana} valorDe={(d)=>d.total_m3} fmt={(d)=>m3fmt(d.total_m3)} sub={(d)=>d.renda!=null?`renda ${d.renda.toFixed(2)}`:''} cor="#22c55e" />

      {/* Gráfico tempo médio entre pacotes */}
      <div style={{fontSize:'9.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',margin:'12px 0 6px'}}>Tempo médio entre pacotes (min) — últimos 30 dias</div>
      <Bar dados={semana} valorDe={(d)=>d.media_min||0} fmt={(d)=>d.media_min!=null?d.media_min.toFixed(0):'—'} cor="#38bdf8" compacto />
    </div>
  )
}
