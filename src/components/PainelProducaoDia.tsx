'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabase'

const DIAS_HIST = 56   // dias de histórico no gráfico (role para a esquerda p/ ver anteriores)

// ═══════════════════════════════════════════════════════════════
// PainelProducaoDia — painel de produção do dia para o Dashboard.
// - Atualiza sozinho a cada 5 minutos + botão "Atualizar agora".
// - KPIs do dia (pacotes, m³, tempo médio entre pacotes).
// - Gráfico: produção (m³) por dia na semana.
// - Gráfico: tempo médio (min) entre pacotes por dia na semana.
// ═══════════════════════════════════════════════════════════════

const m3fmt = (v:number) => (v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
const m3fmt3 = (v:number) => (v||0).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})  // 3 casas, vírgula decimal pt-BR
// volume do pacote com o desconto do retalho (-10%) já aplicado — usado em todos os totais
const volDesc = (p:any) => { const m = Number(p.volume_m3)||0; return (p.categoria==='retalho') ? m*0.9 : m }
const REFRESH_MS = 5 * 60 * 1000

function diaISO(d:Date){ return d.toISOString().split('T')[0] }

// Busca TODOS os registros de producao_pacotes num intervalo de dias, paginando em
// blocos de 1000 via .range() — necessário porque o servidor PostgREST mantém um teto
// de 1000 linhas por resposta mesmo com .limit() maior, o que cortava dias do meio
// (ex.: o dia 15) quando o total do período passava de 1000 pacotes.
async function fetchPacotesRange(cols:string, ini:string, fim:string){
  const PAG = 1000
  let desde = 0
  const acc:any[] = []
  for(;;){
    const { data, error } = await supabase
      .from('producao_pacotes')
      .select(cols)
      .gte('dia', ini).lte('dia', fim)
      .order('dia', { ascending: true })
      .range(desde, desde + PAG - 1)
    if(error || !data || data.length===0) break
    acc.push(...data)
    if(data.length < PAG) break   // última página
    desde += PAG
  }
  return { data: acc }   // mesmo formato { data } das demais queries
}
function labelDia(iso:string){ const [,,dd]=iso.split('-'); const dt=new Date(iso+'T00:00:00'); const w=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][dt.getDay()]; return `${w} ${dd}` }

export default function PainelProducaoDia(_props: { profile?: any; can?: (p:string)=>boolean; onNavigate?: (p:any)=>void } = {}) {
  const [pacotesHoje, setPacotesHoje] = useState<any[]>([])
  const [tiposHoje, setTiposHoje] = useState<Record<string,number>>({})
  const [tiposPorDia, setTiposPorDia] = useState<Record<string,Record<string,number>>>({})
  const [diaSel, setDiaSel] = useState<string>('')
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
      // histórico (56 dias): pagina em blocos de 1000 p/ não perder dias quando o período passa de 1000 pacotes
      fetchPacotesRange('dia,categoria,espessura,volume_m3,created_at', ini, hoje),
      // renda do dia = tanque ÷ produzido (production_records)
      supabase.from('production_records').select('prod_date,tank_m3,produced_m3').gte('prod_date',ini).lte('prod_date',hoje),
      // produção do mês (m³): idem, paginado
      fetchPacotesRange('categoria,volume_m3', iniMes, hoje),
      // renda do mês (soma tanque ÷ soma produzido no mês)
      supabase.from('production_records').select('tank_m3,produced_m3').gte('prod_date',iniMes).lte('prod_date',hoje),
    ])
    setPacotesHoje(ph.data||[])

    // ── Tipos produzidos POR DIA (da aba Pacotes: producao_pacotes) ──
    // agrupa por dia → tipo+espessura. Capa/Miolo: espessura em metros → ×1000 = mm.
    // Retalho leva -10% (mesma regra do romaneio).
    {
      const porDia: Record<string, Record<string, number>> = {}
      ;(ps.data||[]).forEach((p:any)=>{
        const d = String(p.dia).slice(0,10)
        const tipo = p.categoria || 'capa'
        const temEsp = (tipo==='capa'||tipo==='capinha')
        const espMm = temEsp && p.espessura ? String(+(Number(p.espessura)*1000).toFixed(1)) : ''
        const chave = `${tipo}|${espMm}`
        let m = Number(p.volume_m3)||0
        if (tipo==='retalho') m = m * 0.9
        porDia[d] = porDia[d] || {}
        porDia[d][chave] = (porDia[d][chave]||0) + m
      })
      setTiposPorDia(porDia)
      setTiposHoje(porDia[hoje] || {})
      // dia selecionado começa em hoje (se houver), senão no dia mais recente com produção
      const diasComProd = Object.keys(porDia).sort()
      setDiaSel(porDia[hoje] ? hoje : (diasComProd[diasComProd.length-1] || hoje))
    }

    // ── Totais do mês ──
    const mesProd = (pm.data||[]).reduce((s:number,p:any)=>s+volDesc(p),0)
    let mTank=0, mProd=0
    ;(prm.data||[]).forEach((r:any)=>{ mTank+=(+r.tank_m3||0); mProd+=(+r.produced_m3||0) })
    setMesM3(mesProd)
    setMesRenda(mProd>0 ? mTank/mProd : null)

    // renda por dia (soma do tanque ÷ soma do produzido no dia)
    const rendaByDia:Record<string,{tank:number;prod:number}> = {}
    ;(pr.data||[]).forEach((r:any)=>{
      const k=String(r.prod_date).slice(0,10)
      if(!rendaByDia[k]) rendaByDia[k]={tank:0,prod:0}
      rendaByDia[k].tank += (+r.tank_m3||0)
      rendaByDia[k].prod += (+r.produced_m3||0)
    })

    // agrega por dia
    const byDia:Record<string,{total:number;times:number[]}> = {}
    ;(ps.data||[]).forEach((p:any)=>{
      const k=String(p.dia).slice(0,10)
      if(!byDia[k]) byDia[k]={total:0,times:[]}
      byDia[k].total += volDesc(p)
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
      dias.push({ dia:k, total_m3:b?b.total:0, media_min:media, renda, tank:rd?rd.tank:0, prod:rd?rd.prod:0 })
    }
    setSemana(dias)
    setUltima(new Date())
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, REFRESH_MS)
    // recarrega na hora quando a produção de um dia é salva/editada em Pacotes
    const onAtualizou = () => load()
    window.addEventListener('producao:atualizou', onAtualizou)
    return () => { clearInterval(t); window.removeEventListener('producao:atualizou', onAtualizou) }
  }, [load])

  const nomeMes = new Date().toLocaleDateString('pt-BR',{month:'short'}).replace('.','')

  // KPIs do dia
  const qtd = pacotesHoje.length
  const totalM3 = pacotesHoje.reduce((s,p)=>s+volDesc(p),0)
  const times = pacotesHoje.filter(p=>p.created_at).map(p=>new Date(p.created_at).getTime()).sort((a,b)=>a-b)
  const mediaMin = times.length>1 ? ((times[times.length-1]-times[0])/60000)/(times.length-1) : null

  // Gráfico de barras em HTML/flex (não SVG): altura fixa em px, idêntico no
  // desktop e no celular, sem distorção. Cada barra tem número em cima e dia embaixo.
  const Bar = ({dados, valorDe, fmt, sub, cor, compacto=false, semanal=false, onBarClick, selDia, renderDetalhe}:{dados:any[];valorDe:(d:any)=>number;fmt:(d:any)=>string;sub?:(d:any)=>string;cor:string;compacto?:boolean;semanal?:boolean;onBarClick?:(dia:string)=>void;selDia?:string;renderDetalhe?:(dia:string)=>React.ReactNode}) => {
    const max = Math.max(1, ...dados.map(valorDe))
    const alturaBarras = compacto ? 46 : 150   // px da área das barras
    const scrollRef = useRef<HTMLDivElement|null>(null)
    // já abre mostrando o dia de hoje (extremo direito)
    useEffect(()=>{ const el=scrollRef.current; if(el) el.scrollLeft = el.scrollWidth }, [dados.length])
    const idxSel = selDia ? dados.findIndex(d=>d.dia===selDia) : dados.length-1
    const COLW = 52, GAP = 6
    return (
      <>
      <div ref={scrollRef} style={{overflowX:'auto',overflowY:'hidden',WebkitOverflowScrolling:'touch',
        scrollbarWidth:'thin',paddingBottom:'4px'}}>
        <div style={{width:'max-content', minWidth:'100%'}}>
          <div style={{display:'flex',alignItems:'flex-end',gap:`${GAP}px`,height:`${alturaBarras+48}px`,padding:'0 2px'}}>
            {dados.map((d,i)=>{
              const v = valorDe(d)
              const h = v>0 ? Math.max(4, (v/max)*alturaBarras) : 0
              const subTxt = (v>0 && sub) ? sub(d) : ''
              const hoje = i===dados.length-1
              const sel = selDia && d.dia===selDia
              const destaque = sel || (!selDia && hoje)
              return (
                <div key={i} onClick={()=> onBarClick && onBarClick(d.dia)}
                  style={{flex:'0 0 auto',width:`${COLW}px`,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'flex-end',height:'100%',cursor: onBarClick?'pointer':'default'}}>
                  <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'flex-end',textAlign:'center',lineHeight:1.15,marginBottom:'4px',height:'32px',width:'100%'}}>
                    {v>0 && <span style={{fontSize:'11.5px',fontWeight:800,color:'var(--t1)',fontFamily:"'Sora',system-ui",whiteSpace:'nowrap'}}>{fmt(d)}</span>}
                    {subTxt && <span style={{fontSize:'8.5px',fontWeight:700,color:'#a78bfa',whiteSpace:'nowrap',marginTop:'1px'}}>{subTxt}</span>}
                  </div>
                  {/* trilho cinza de fundo (altura máxima) + barra sólida por cima — visual clean estilo cards */}
                  <div title={`${labelDia(d.dia)}: ${fmt(d)}`} style={{position:'relative',width:'40px',height:`${alturaBarras}px`,
                    display:'flex',alignItems:'flex-end',borderRadius:'6px',background:'var(--trilho)',overflow:'hidden'}}>
                    <div style={{width:'100%',height:`${h}px`,borderRadius:'6px',
                      background: cor, transition:'height .3s',
                      boxShadow: destaque?`inset 0 0 0 2px ${cor}, 0 2px 8px -2px ${cor}88`:'none'}}/>
                  </div>
                  <div style={{fontSize:'9.5px',color: destaque?'var(--t1)':'var(--t3)',fontWeight: destaque?700:400,marginTop:'5px',whiteSpace:'nowrap'}}>{labelDia(d.dia)}</div>
                </div>
              )
            })}
          </div>
          {/* Faixa POR SEMANA, alinhada sob cada grupo de 7 dias (rola junto) */}
          {semanal && (() => {
            // agrupa por SEMANA DE CALENDÁRIO (segunda→domingo), p/ a faixa cair sob os dias certos
            const segDaSemana = (iso:string)=>{
              const d = new Date(iso+'T00:00:00')
              const dow = (d.getDay()+6)%7           // 0 = segunda … 6 = domingo
              d.setDate(d.getDate()-dow)
              return d.toISOString().slice(0,10)
            }
            const grupos:any[][] = []
            let chaveAtual = ''
            dados.forEach((d:any)=>{
              const k = segDaSemana(d.dia)
              if (k!==chaveAtual) { grupos.push([]); chaveAtual=k }
              grupos[grupos.length-1].push(d)
            })
            return (
              <div style={{display:'flex',gap:`${GAP}px`,padding:'0 2px',marginTop:'6px'}}>
                {grupos.map((g,gi)=>{
                  const tot = g.reduce((s:number,d:any)=>s+(Number(valorDe(d))||0),0)
                  // renda média PONDERADA (Σtanque ÷ Σproduzido) — igual à renda do mês e ao Gerencial
                  const sT = g.reduce((s:number,d:any)=>s+(Number(d.tank)||0),0)
                  const sP = g.reduce((s:number,d:any)=>s+(Number(d.prod)||0),0)
                  const rm = sP>0 ? sT/sP : null
                  const largura = g.length*COLW + (g.length-1)*GAP
                  return (
                    <div key={gi} style={{flex:'0 0 auto',width:`${largura}px`,textAlign:'center',
                      padding:'6px 4px',borderRadius:'10px',background:'rgba(34,197,94,.06)',border:'1px solid var(--bd)'}}>
                      <div style={{fontSize:'8px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.3px',fontWeight:700}}>Semana</div>
                      <div style={{fontSize:'13px',fontWeight:800,color:'#22c55e',fontFamily:"'Sora',system-ui",whiteSpace:'nowrap'}}>{m3fmt(tot)} m³</div>
                      {rm!=null && <div style={{fontSize:'10px',fontWeight:700,color:'#a78bfa',whiteSpace:'nowrap'}}>renda méd. {rm.toFixed(2)}</div>}
                    </div>
                  )
                })}
              </div>
            )
          })()}
        </div>
      </div>
      {/* Detalhamento FORA do scroll horizontal (largura total, não corta no celular) */}
      {renderDetalhe && idxSel>=0 && (
        <div style={{marginTop:'8px'}}>
          {renderDetalhe(selDia || dados[idxSel]?.dia)}
        </div>
      )}
      </>
    )
  }

  return (
    <div className="rounded-2xl p-3.5 mb-3" style={{
      ['--trilho' as any]:'rgba(148,163,184,.22)',   // cinza do trilho atrás das barras (um pouco mais escuro)
      background:'var(--s1)',
      border:'1px solid var(--bd)',
      boxShadow:'0 8px 24px -18px rgba(0,0,0,.45)',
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
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(92px,1fr))',gap:'7px',marginBottom:'14px'}}>
        {[
          {lbl:'Pacotes hoje', val:String(qtd), cor:'#a78bfa', ic:'📦'},
          {lbl:'m³ hoje', val:m3fmt(totalM3), cor:'#22c55e', ic:'🪵'},
          {lbl:'Média min/pct', val:mediaMin!=null?mediaMin.toFixed(1):'—', cor:'#38bdf8', ic:'⏱️'},
          {lbl:`Prod. mês (${nomeMes})`, val:m3fmt(mesM3), cor:'#f97316', ic:'📅'},
          {lbl:`Renda mês (${nomeMes})`, val:mesRenda!=null?mesRenda.toFixed(2):'—', cor:'#a78bfa', ic:'📈'},
        ].map((k,i)=>(
          <div key={i} className="rounded-xl" style={{position:'relative',overflow:'hidden',padding:'8px 9px',
            background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.08))',border:'1px solid var(--bd)',
            boxShadow:'0 6px 18px -16px rgba(0,0,0,.7)'}}>
            <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:k.cor,boxShadow:`0 0 12px ${k.cor}`}} />
            <div style={{fontSize:'7.5px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.3px',fontWeight:700,lineHeight:1.2,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{k.lbl}</div>
            <div style={{fontSize:'15px',fontWeight:800,color:'var(--t1)',marginTop:'2px',fontFamily:"'Sora',system-ui",letterSpacing:'-.5px',whiteSpace:'nowrap'}}>{k.val}</div>
          </div>
        ))}
      </div>


      {/* Gráfico produção semanal */}
      <div style={{fontSize:'9.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'6px'}}>Produção por dia (m³) — últimos 56 dias (toque num dia p/ ver os tipos)</div>

      <Bar dados={semana} valorDe={(d)=>d.total_m3} fmt={(d)=>m3fmt(d.total_m3)} sub={(d)=>d.renda!=null?`renda ${d.renda.toFixed(2)}`:''} cor="#22c55e" semanal onBarClick={(dia)=>setDiaSel(dia)} selDia={diaSel}
        renderDetalhe={(dia:string)=>{
          const ORD: Record<string,number> = { capa:0, capinha:1, retalho:2, aproveitamento:3 }
          const LBL: Record<string,string> = { capa:'Capa', capinha:'Miolo', retalho:'Retalho', aproveitamento:'Aproveit.' }
          const COR: Record<string,string> = { capa:'#2f9e5a', capinha:'#3b82f6', retalho:'#e8a21c', aproveitamento:'#8b5cf6' }
          const mapaDia = tiposPorDia[dia] || {}
          const linhas = Object.entries(mapaDia)
            .map(([k,m])=>{ const [tipo,esp]=k.split('|'); return { tipo, esp, m:Number(m)||0 } })
            .filter(x=>x.m>0)
            .sort((a,b)=> (ORD[a.tipo]??9)-(ORD[b.tipo]??9) || (Number(a.esp)||0)-(Number(b.esp)||0))
          const rot = dia ? dia.split('-').reverse().join('/') : ''
          return (
            <div style={{padding:'9px 11px',borderRadius:'12px',background:'var(--s2)',border:'1px solid var(--bd)',width:'100%'}}>
              <div style={{fontSize:'9px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'7px'}}>Produzido por tipo — {rot}</div>
              {linhas.length===0 ? (
                <div style={{fontSize:'12px',color:'var(--t3)'}}>Sem produção lançada neste dia.</div>
              ) : (
                <div style={{display:'flex',flexWrap:'wrap',gap:'6px'}}>
                  {linhas.map((x,i)=>(
                    <div key={i} style={{display:'flex',alignItems:'center',gap:'6px',background:'var(--s1)',border:`1px solid var(--bd)`,borderRadius:'10px',padding:'6px 10px'}}>
                      <span style={{width:'8px',height:'8px',borderRadius:'50%',background:COR[x.tipo]||'#888',display:'inline-block'}} />
                      <span style={{fontSize:'12px',fontWeight:800,color:'var(--t1)'}}>{LBL[x.tipo]||x.tipo}</span>
                      {x.esp && <span style={{fontSize:'11px',color:'var(--t3)'}}>{x.esp}mm</span>}
                      <span style={{fontSize:'12px',fontWeight:800,color:'#22c55e'}}>{m3fmt3(x.m)} m³</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        }} />

      {/* Gráfico tempo médio entre pacotes */}
      <div style={{fontSize:'9.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px',margin:'12px 0 6px'}}>Tempo médio entre pacotes (min) — últimos 56 dias</div>
      <Bar dados={semana} valorDe={(d)=>d.media_min||0} fmt={(d)=>d.media_min!=null?d.media_min.toFixed(0):'—'} cor="#38bdf8" compacto />
    </div>
  )
}
