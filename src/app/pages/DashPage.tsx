'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { KPI, SH, Empty, Input } from '@/components/ui'
import PainelProducaoDia from '@/components/PainelProducaoDia'
import { fmtD, STATUS_INFO, PRIO_COLOR, oilStatus, DPT, MPT, MFULL } from '@/lib/utils'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean; onNavigate:(p:any)=>void }

const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}`

// Conta OS concluídas DENTRO do período [ini, fim]. Usa a data de fechamento
// se a OS tiver (close_date/closed_at/done_date/completed_date); senão cai para
// open_date. Tolerante: funciona exista ou não a coluna de fechamento.
function contarConcluidas(osList:any[], ini:string, fim:string){
  return osList.filter((o:any)=>{
    if (o.status!=='done') return false
    const d = o.close_date || o.closed_at || o.done_date || o.completed_date || o.data_conclusao || o.open_date
    return d && d>=ini && d<=fim
  }).length
}

export default function DashPage({ profile, can, onNavigate }: Props) {
  // ── Visibilidade por cargo no Início (dados sigilosos) ──
  // Financeiro (faturamento, despesas, resultado, centro de custo): só admin/superadmin.
  // Produção/operação (madeira, produzido, vendas, OEE): gerente + admin + superadmin.
  // Operador: só manutenção/mecânica (OS, checklists, alertas, paradas).
  const role = String(profile?.role || '')
  const verFinanceiro = role==='admin' || role==='superadmin'
  const verProducao   = verFinanceiro || role==='supervisor' || role==='gerente' || role==='producao'

  const [data, setData]     = useState<any>({})
  const [chkDia, setChkDia] = useState<any[]>([])
  const [saidasLamina, setSaidasLamina] = useState<any[]>([])
  const [periodoCC, setPeriodoCC] = useState<'mes'|'3meses'|'ano'>('mes')  // centro de custo
  const [periodoCM, setPeriodoCM] = useState<'mes'|'3m'|'6m'|'ano'>('mes')  // custo/m³ (despesas totais)
  const [custoM3Data, setCustoM3Data] = useState<{custoTotal:number;m3:number;custoM3:number}|null>(null)
  const [filtroLam, setFiltroLam] = useState<'semana'|'semanaAnt'|'mes'|'mesAnt'>('semana')  // filtro da saída de lâmina
  const [ccData, setCcData] = useState<Record<string,any[]>>({})
  const [ccLoading, setCcLoading] = useState(false)
  const [verChk, setVerChk] = useState<any>(null)   // modal resumo de checklist
  const [verLam, setVerLam] = useState<any>(null)   // modal resumo de saída de lâmina
  const [verCard, setVerCard] = useState<{titulo:string; cor:string; linhas:{lbl:string;val:string}[]; ir?:{txt:string;pg:string}}|null>(null)  // modal resumo genérico (alerta/OS/tarefa/manut)
  const [detLoading, setDetLoading] = useState(false)
  const [madStock, setMadStock] = useState<{tons:number;dias:number|null}|null>(null)  // estoque de madeira (t) + dias de cobertura
  const [period, setPeriod] = useState<'mes'|'30d'|'ano'|'custom'>('mes')
  const [pFrom, setPFrom]   = useState('')
  const [pTo, setPTo]       = useState('')
  const [loading, setLoad]  = useState(true)
  const hojeISO = new Date().toISOString().slice(0,10)

  useEffect(() => { load() }, [period, pFrom, pTo])
  useEffect(() => { loadChkDia() }, [])
  useEffect(() => { loadSaidasLamina() }, [])
  // recarrega os painéis de produção na hora quando um dia é salvo/editado em Pacotes
  useEffect(() => {
    const onAtualizou = () => {
      load()
      loadSaidasLamina()
      loadCustoM3(periodoCM)
      if (verProducao) loadEstoqueMadeira()
      if (verFinanceiro) loadCentroCusto(periodoCC)
    }
    window.addEventListener('producao:atualizou', onAtualizou)
    return () => window.removeEventListener('producao:atualizou', onAtualizou)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodoCM, periodoCC, verProducao, verFinanceiro])
  useEffect(() => { if (verFinanceiro) loadCentroCusto(periodoCC) }, [periodoCC, verFinanceiro])
  useEffect(() => { if (verProducao) loadEstoqueMadeira() }, [verProducao])

  // Estoque de madeira (toneladas) + dias de cobertura — fonte oficial (estoque_madeira_mensal)
  useEffect(() => { loadCustoM3(periodoCM) }, [periodoCM])

  // Custo por m³ (despesas totais ÷ produzido) — MESMA fonte do Gerencial (v_custo_m3_mensal)
  async function loadCustoM3(pp:'mes'|'3m'|'6m'|'ano') {
    try {
      const ag = new Date()
      const nMeses = pp==='mes'?1 : pp==='3m'?3 : pp==='6m'?6 : (ag.getMonth()+1)
      const meses = Array.from({length:nMeses}, (_,d)=> new Date(ag.getFullYear(), ag.getMonth()-d, 1).toISOString().slice(0,7))
      const { data } = await supabase.from('v_custo_m3_mensal').select('*').in('mes', meses)
      const f = data || []
      const S = (c:string)=> f.reduce((s:number,x:any)=>s+(parseFloat(x[c])||0),0)
      const m3 = S('m3_produzido')
      const custoTotal = S('custo_materia_prima')+S('custo_mao_obra')+S('custo_manutencao')+S('custo_energia')
        +S('custo_caldeira')+S('custo_combustivel')+S('custo_administrativo')+S('custo_maquinas')
        +S('custo_diversas')+S('custo_fixos_adm')+S('custo_melhorias')
      setCustoM3Data({ custoTotal, m3, custoM3: m3>0 ? custoTotal/m3 : 0 })
    } catch (e:any) { console.warn('loadCustoM3:', e?.message); setCustoM3Data(null) }
  }

  async function loadEstoqueMadeira() {
    try {
      const { data: em } = await supabase
        .from('estoque_madeira_mensal')
        .select('mes,toneladas_final,toneladas_consumo')
        .order('mes', { ascending:false }).limit(3)
      if (!em || !em.length) { setMadStock(null); return }
      const tons = parseFloat(em[0].toneladas_final) || 0           // saldo do último mês fechado
      // consumo médio diário dos meses fechados retornados (nº de meses × 30 dias aprox.)
      const consumoTot = em.reduce((s:number,e:any)=>s+(parseFloat(e.toneladas_consumo)||0),0)
      const consumoDia = consumoTot>0 ? consumoTot/(em.length*30) : 0
      const dias = consumoDia>0 ? Math.round(tons/consumoDia) : null
      setMadStock({ tons, dias })
    } catch { setMadStock(null) }
  }

  // Despesas por centro de custo, por período (mês atual / últimos 3 meses / ano)
  async function loadCentroCusto(pp: 'mes'|'3meses'|'ano') {
    if (ccData[pp]) return   // já carregado (cache simples)
    setCcLoading(true)
    const agora = new Date()
    let ini: string
    if (pp==='mes')      ini = new Date(agora.getFullYear(), agora.getMonth(), 1).toISOString().slice(0,10)
    else if (pp==='3meses') ini = new Date(agora.getFullYear(), agora.getMonth()-2, 1).toISOString().slice(0,10)
    else                 ini = new Date(agora.getFullYear(), 0, 1).toISOString().slice(0,10)
    // Meses (YYYY-MM) que caem no período — p/ somar o custo de madeira do estoque mensal
    const mesesPeriodo: string[] = (() => {
      if (pp==='mes') return [ini.slice(0,7)]
      if (pp==='3meses') return [0,1,2].map(d => new Date(agora.getFullYear(), agora.getMonth()-d, 1).toISOString().slice(0,7))
      // ano: jan..mês atual
      return Array.from({length: agora.getMonth()+1}, (_,m)=> `${agora.getFullYear()}-${String(m+1).padStart(2,'0')}`)
    })()
    try {
      // FONTE ÚNICA: a mesma view do Gerencial e do card Custo/m³ (v_custo_m3_mensal).
      // Assim o TOTAL deste card bate exatamente com "Despesas totais" do custo/m³.
      // A view já inclui contas a pagar + despesas fixas + combustível de máquina + madeira.
      const { data: cm } = await supabase.from('v_custo_m3_mensal').select('*').in('mes', mesesPeriodo)
      const S = (c:string)=> (cm||[]).reduce((s:number,x:any)=>s+(parseFloat(x[c])||0),0)
      const cats: {nome:string; valor:number}[] = [
        { nome:'🪵 Madeira (matéria-prima)', valor:S('custo_materia_prima') },
        { nome:'👷 Mão de obra',             valor:S('custo_mao_obra') },
        { nome:'🔧 Manutenção',              valor:S('custo_manutencao') },
        { nome:'⚡ Energia',                 valor:S('custo_energia') },
        { nome:'🔥 Caldeira',                valor:S('custo_caldeira') },
        { nome:'⛽ Combustível',             valor:S('custo_combustivel') },
        { nome:'🏗️ Máquinas',               valor:S('custo_maquinas') },
        { nome:'🧾 Administrativo',          valor:S('custo_administrativo') },
        { nome:'📦 Diversas',                valor:S('custo_diversas') },
        { nome:'🏢 Fixos adm.',              valor:S('custo_fixos_adm') },
        { nome:'🛠️ Melhorias',              valor:S('custo_melhorias') },
      ]
      const rows = cats.filter(c=>c.valor>0).sort((a,b)=>b.valor-a.valor)
      setCcData(prev => ({ ...prev, [pp]: rows }))
    } catch (e:any) { console.warn('loadCentroCusto:', e?.message) }
    setCcLoading(false)
  }

  // Abre o resumo de UM checklist (respostas + ocorrências)
  async function abrirChecklist(c: any) {
    setVerChk({ ...c, _loading:true }); setDetLoading(true)
    try {
      const [{ data: resp }, { data: oc }] = await Promise.all([
        supabase.from('checklist_respostas').select('item_descricao,status,procedimento,nivel,litros,reposto').eq('preenchimento_id', c.id),
        supabase.from('checklist_ocorrencias').select('descricao,gravidade,avisado_quem').eq('preenchimento_id', c.id),
      ])
      setVerChk({ ...c, respostas: resp||[], ocorrencias: oc||[], _loading:false })
    } catch { setVerChk({ ...c, respostas:[], ocorrencias:[], _loading:false }) }
    setDetLoading(false)
  }

  // Abre o resumo de UMA saída de lâmina (itens agrupados por tipo)
  async function abrirLamina(r: any) {
    setVerLam({ ...r, _loading:true }); setDetLoading(true)
    try {
      const { data: itens } = await supabase.from('romaneios_lamina_itens')
        .select('tipo,espessura_mm,metragem,n_folhas').eq('romaneio_id', r.id)
      setVerLam({ ...r, itens: itens||[], _loading:false })
    } catch { setVerLam({ ...r, itens:[], _loading:false }) }
    setDetLoading(false)
  }

  const n3 = (v:number)=> (Number(v)||0).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})

  async function loadSaidasLamina() {
    const hoje = new Date()
    // carrega do 1º dia do mês ANTERIOR (cobre: esta semana, semana passada, este mês, mês passado)
    const iniMes = new Date(hoje.getFullYear(), hoje.getMonth()-1, 1).toISOString().slice(0,10)
    const ini7d  = new Date(Date.now() - 55*86400000).toISOString().slice(0,10)
    // carrega o mês atual OU os últimos 7 dias (o que começar antes) — p/ o resumo semanal fechar na virada de mês
    const iniCarga = ini7d < iniMes ? ini7d : iniMes
    const { data: roms } = await supabase.from('romaneios_lamina')
      .select('*').gte('data', iniCarga).order('data',{ascending:false}).order('created_at',{ascending:false})
    if (!roms || !roms.length) { setSaidasLamina([]); return }
    // itens de todos os romaneios do período — paginado em blocos de 1000 (o servidor corta
    // em 1000 linhas mesmo com .limit maior, o que deixava romaneios "sem itens")
    const ids = roms.map((r:any)=>r.id)
    const itens:any[] = []
    for (let i=0; i<ids.length; i+=100) {
      const bloco = ids.slice(i, i+100)
      let desde = 0
      for(;;){
        const { data, error } = await supabase.from('romaneios_lamina_itens')
          .select('*').in('romaneio_id', bloco).order('id',{ascending:true}).range(desde, desde+999)
        if (error || !data || data.length===0) break
        itens.push(...data)
        if (data.length < 1000) break
        desde += 1000
      }
    }
    // agrega por romaneio e categoria. Capa/Miolo: guarda o volume POR ESPESSURA (porEsp),
    // para o resumo mostrar "Miolo 2,6 — 30 m³ · Miolo 3,6 — 35 m³".
    const porRom: Record<string, any> = {}
    const espKey = (v:any)=> String(Number(v)||0).replace('.',',')   // 2.6 → "2,6"
    ;(itens||[]).forEach((it:any)=>{
      const rid = it.romaneio_id
      const cat = ['capa','capinha','retalho','aproveitamento'].includes(it.tipo) ? it.tipo : (it.tipo==='lamina'?'capa':'retalho')
      porRom[rid] = porRom[rid] || { capa:{p:0,m:0,porEsp:{}}, capinha:{p:0,m:0,porEsp:{}}, retalho:{p:0,m:0}, aproveitamento:{p:0,m:0} }
      const g = porRom[rid][cat]
      const m = Number(it.metragem)||0
      if (cat==='capa'||cat==='capinha') {
        g.p += Number(it.n_folhas)||0; g.m += m
        if (it.espessura_mm) { const k=espKey(it.espessura_mm); g.porEsp[k]=(g.porEsp[k]||0)+m }
      } else { g.p += 1; g.m += m }  // retalho/aproveitamento: conta nº de pacotes (linhas)
    })
    const lista = roms.map((r:any)=>({ ...r, resumo: porRom[r.id] || null }))
    setSaidasLamina(lista)
  }

  async function loadChkDia() {
    const hoje = new Date().toISOString().slice(0,10)
    const ini  = new Date(Date.now() - 29*86400000).toISOString().slice(0,10)  // últimos 30 dias
    const { data: pre } = await supabase
      .from('checklist_preenchimentos')
      .select('id,machine_nome,operador_nome,created_at,turno,aval_status,data,hora_maquina')
      .gte('data', ini).lte('data', hoje)
      .order('data', { ascending:false })
      .order('created_at', { ascending:false })
    const lista = (pre || []) as any[]
    if (lista.length) {
      const ids = lista.map(p=>p.id)
      const { data: resps } = await supabase
        .from('checklist_respostas')
        .select('preenchimento_id,status')
        .in('preenchimento_id', ids)
      const cont: Record<string,{c:number;n:number}> = {}
      ;(resps||[]).forEach((r:any)=>{
        cont[r.preenchimento_id] = cont[r.preenchimento_id] || {c:0,n:0}
        if (r.status==='conforme') cont[r.preenchimento_id].c++
        else if (r.status==='nao_conforme') cont[r.preenchimento_id].n++
      })
      lista.forEach(p=>{ const c=cont[p.id]||{c:0,n:0}; p.n_conf=c.c; p.n_nao=c.n })
    }
    setChkDia(lista)
  }

  async function load() {
    try {
      const today = new Date().toISOString().split('T')[0]

      // ── OPERADOR: só dados de manutenção/mecânica. Não busca vendas/finanças/produção. ──
      if (!verProducao) {
        const [os, mach, maint, tasks, parts, downtime] = await Promise.all([
          supabase.from('work_orders').select('*'),
          supabase.from('machines').select('*'),
          supabase.from('maintenance').select('*').order('date',{ascending:false}).limit(5),
          supabase.from('tasks').select('*').eq('date', today).eq('owner_id', profile?.id || '00000000-0000-0000-0000-000000000000'),
          supabase.from('parts').select('stock,min_stock,name,unit,code'),
          supabase.from('downtime_records').select('*').eq('status','open'),
        ])
        const osList = os.data||[]
        const machList = mach.data||[]
        // alertas de peças com estoque baixo (mecânica)
        const alerts:any[] = (parts.data||[])
          .filter((p:any)=> p.min_stock!=null && p.stock<=p.min_stock)
          .map((p:any)=>({ level:'rd', title:`Estoque baixo: ${p.name}`, sub:`${p.stock}${p.unit||''} (mín ${p.min_stock})` }))
        setData({
          osOpen:     osList.filter((o:any)=>o.status==='open').length,
          osProgress: osList.filter((o:any)=>o.status==='progress').length,
          osDone:     contarConcluidas(osList, new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10), today),  // concluídas no mês atual
          osOverdue:  osList.filter((o:any)=>o.due_date&&o.due_date<today&&o.status!=='done'&&o.status!=='cancelled').length,
          machines:   machList.length,
          openDowntime:(downtime.data||[]).length,
          alerts: alerts.slice(0,8),
          recentOS: osList.filter((o:any)=>o.open_date===today||o.status==='progress').slice(0,5),
          todayTasks:(tasks.data||[]),
          recentMaint:(maint.data||[]),
          osAll: osList,
          pareto: [],
          // tudo financeiro/produção zerado (não acessível a operador)
          salesTotal:0, totalDesp:0, woodValTotal:0, freteDevido:0, ccRows:[],
          woodTonsTotal:0, prodM3:0, salesTons:0, avgOEE:'—',
        })
        return
      }

      const now2 = new Date()
      let monthStart: string, rangeEnd: string = today
      if (period === 'mes')      monthStart = new Date(now2.getFullYear(), now2.getMonth(), 1).toISOString().split('T')[0]
      else if (period === '30d') monthStart = new Date(Date.now()-30*86400000).toISOString().split('T')[0]
      else if (period === 'ano') monthStart = new Date(now2.getFullYear(), 0, 1).toISOString().split('T')[0]
      else { monthStart = pFrom || new Date(now2.getFullYear(), now2.getMonth(), 1).toISOString().split('T')[0]; rangeEnd = pTo || today }
      const [os, mach, maint, tasks, parts, downtime, oeeRecs, woodRecs, salesRecs, audits, trainings, epis, bills, ccs, fuelRecs, vehExps, prodRecs] = await Promise.all([
        supabase.from('work_orders').select('*'),
        supabase.from('machines').select('*'),
        supabase.from('maintenance').select('*').order('date',{ascending:false}).limit(5),
        supabase.from('tasks').select('*').eq('date', today).eq('owner_id', profile?.id || '00000000-0000-0000-0000-000000000000'),
        supabase.from('parts').select('stock,min_stock,name,unit,code'),
        supabase.from('downtime_records').select('*').eq('status','open'),
        supabase.from('oee_records').select('planned_time,operating_time,total_pieces,defect_pieces,ideal_cycle_time').gte('record_date', monthStart).lte('record_date', rangeEnd),
        supabase.from('wood_entries').select('volume_m3,total_value,data_entrada,weight_tons,peso_liquido').gte('data_entrada', monthStart).lte('data_entrada', rangeEnd),
        supabase.from('sales_orders').select('status,total_value,sale_date').in('status',['quote','confirmed','production','delivered','active']).gte('sale_date', monthStart).lte('sale_date', rangeEnd),
        supabase.from('audits').select('score,status,created_at').gte('created_at', new Date(Date.now()-30*86400000).toISOString()),
        supabase.from('trainings').select('status,expiry_date').lte('expiry_date', today),
        supabase.from('epi_items').select('stock,min_stock'),
        supabase.from('accounts_payable').select('valor,status,due_date,centro_custo_id').gte('due_date', monthStart).lte('due_date', rangeEnd),
        supabase.from('cost_centers').select('id,codigo,descricao'),
        supabase.from('fuel_records').select('liters,total_value,record_date').gte('record_date', monthStart).lte('record_date', rangeEnd),
        supabase.from('vehicle_expenses').select('value,expense_date').gte('expense_date', monthStart).lte('expense_date', rangeEnd),
        supabase.from('production_records').select('tank_m3,produced_m3,prod_date').gte('prod_date', monthStart).lte('prod_date', rangeEnd),
      ])

      const osList   = os.data||[]
      const machList = mach.data||[]
      const alerts: any[] = []

      // Machine alerts
      machList.forEach((m:any) => {
        if (m.category==='transport'&&m.oil_interval) {
          const st = oilStatus(m.current_hours||0, m.last_oil_hours||0, m.oil_interval)
          if (st.color!=='gn') alerts.push({level:st.color,icon:m.icon||'⚙️',title:`${m.name} — Troca de Óleo`,sub:st.label})
        }
      })

      // Overdue OS
      osList.filter((o:any)=>o.due_date&&o.due_date<today&&o.status!=='done'&&o.status!=='cancelled')
        .forEach((o:any)=>alerts.push({level:'rd',icon:'📋',title:`OS ${o.number} — ${o.title}`,sub:`Atrasada desde ${fmtD(o.due_date)}`}))

      // Low stock
      ;(parts.data||[]).filter((p:any)=>p.stock<=p.min_stock)
        .forEach((p:any)=>alerts.push({level:'am',icon:'📦',title:`${p.name} — Estoque baixo`,sub:`${p.stock} ${p.unit}`}))

      // Open downtimes
      ;(downtime.data||[]).forEach((d:any) => {
        const mach2 = machList.find((m:any)=>m.id===d.machine_id)
        alerts.push({level:'rd',icon:'⏱️',title:`${mach2?.name||'Máquina'} — Parada em aberto`,sub:d.cause})
      })

      // MTBF/MTTR from downtime (simple calculation)
      const { data: dtAll } = await supabase.from('downtime_records').select('*').gte('created_at', new Date(Date.now()-30*86400000).toISOString())
      const closedDt = (dtAll||[]).filter((r:any)=>r.duration_min)
      const avgMTTR = closedDt.length > 0 ? (closedDt.reduce((s:number,r:any)=>s+(r.duration_min||0),0)/closedDt.length/60).toFixed(1) : '—'
      const totalDownH = closedDt.reduce((s:number,r:any)=>s+(r.duration_min||0),0)/60
      const availPct = totalDownH > 0 ? (100-totalDownH/(30*24)*100).toFixed(1) : '99.9'

      // Pareto: failures by machine
      const failureMap: Record<string,number> = {}
      ;(dtAll||[]).forEach((r:any)=>{
        if (!r.machine_id) return
        const m2 = machList.find((m:any)=>m.id===r.machine_id)
        const name = m2?.name||'Desconhecida'
        failureMap[name] = (failureMap[name]||0)+1
      })
      const pareto = Object.entries(failureMap).sort((a:any,b:any)=>b[1]-a[1]).slice(0,5)

      // OEE calculation
      const oeeList = oeeRecs.data||[]
      const avgOEE = oeeList.length > 0 ? (() => {
        const total = oeeList.reduce((s:any,r:any)=>{
          const av = r.planned_time>0?r.operating_time/r.planned_time:0
          const pf = r.operating_time>0?(r.ideal_cycle_time*r.total_pieces/r.operating_time):0
          const ql = r.total_pieces>0?(r.total_pieces-r.defect_pieces)/r.total_pieces:0
          return s + av*pf*ql*100
        }, 0)
        return (total/oeeList.length).toFixed(1)
      })() : '—'

      // Wood and sales totals this month
      const woodM3 = (woodRecs.data||[]).reduce((s:any,r:any)=>s+(r.volume_m3||0),0).toFixed(1)
      const salesTotal = (salesRecs.data||[]).reduce((s:any,r:any)=>s+(r.total_value||0),0)
      const salesOpen = (salesRecs.data||[]).filter((r:any)=>['confirmed','production'].includes(r.status)).length

      // Audit score
      const auditList = audits.data||[]
      const avgAudit = auditList.length > 0 ? Math.round(auditList.reduce((s:any,r:any)=>s+(r.score||0),0)/auditList.length) : null

      // Trainings expiring
      const trainExp = (trainings.data||[]).filter((t:any)=>t.status!=='cancelled').length

      // EPI alerts
      const epiLow = (epis.data||[]).filter((e:any)=>e.stock<=e.min_stock).length
      if (epiLow > 0) alerts.push({level:'am',icon:'🦺',title:`${epiLow} EPI(s) com estoque baixo`,sub:'Verifique o módulo EPI'})
      if (trainExp > 0) alerts.push({level:'am',icon:'🎓',title:`${trainExp} treinamento(s) vencido(s)`,sub:'Renovar certificações'})

      // Financeiro
      const billList = bills.data||[]
      const ccList = ccs.data||[]
      const totalDesp = billList.reduce((s:any,b:any)=>s+(parseFloat(b.valor)||0),0)
      const paidDesp  = billList.filter((b:any)=>b.status==='paid').reduce((s:any,b:any)=>s+(parseFloat(b.valor)||0),0)
      const pendDesp  = totalDesp - paidDesp
      // por centro de custo
      const ccMap: Record<string,{nome:string;valor:number}> = {}
      billList.forEach((b:any) => {
        const cc = ccList.find((x:any)=>x.id===b.centro_custo_id)
        const k = cc ? `${cc.codigo} - ${cc.descricao}` : 'Sem centro'
        if (!ccMap[k]) ccMap[k] = {nome:k, valor:0}
        ccMap[k].valor += parseFloat(b.valor)||0
      })
      const ccRows = Object.values(ccMap).sort((a,b)=>b.valor-a.valor).slice(0,8)

      // Combustível
      const fuelList = fuelRecs.data||[]
      const fuelLiters = fuelList.reduce((s:any,f:any)=>s+(parseFloat(f.liters)||0),0)
      const fuelCost   = fuelList.reduce((s:any,f:any)=>s+(parseFloat(f.total_value)||0),0)
      const vehCost    = (vehExps.data||[]).reduce((s:any,v:any)=>s+(parseFloat(v.value)||0),0)

      // Produção
      const prodList = prodRecs.data||[]
      const prodTank = prodList.reduce((s:any,r:any)=>s+(parseFloat(r.tank_m3)||0),0)
      const prodM3   = prodList.reduce((s:any,r:any)=>s+(parseFloat(r.produced_m3)||0),0)
      const prodYield = prodM3 > 0 ? prodTank/prodM3 : 0

      // Madeira e vendas do período
      const woodTonsTotal = (woodRecs.data||[]).reduce((s:any,w:any)=>s+(parseFloat(w.weight_tons)||parseFloat(w.peso_liquido)||0),0)
      const woodValTotal  = (woodRecs.data||[]).reduce((s:any,w:any)=>s+(parseFloat(w.total_value)||0),0)
      const salesTons     = (salesRecs.data||[]).reduce((s:any,o:any)=>s+(parseFloat(o.weight_tons)||0),0)

      // Frete devido do período (fretes das cargas − pagamentos/abatimentos).
      // Isolado em try/catch: se qualquer tabela faltar, não quebra o dashboard.
      let freteDevido = 0
      try {
        const [fretesCargas, fretesPagos] = await Promise.all([
          supabase.from('sales_orders').select('frete_total,sale_date').gte('sale_date', monthStart).lte('sale_date', rangeEnd),
          supabase.from('frete_pagamentos').select('value,payment_date').gte('payment_date', monthStart).lte('payment_date', rangeEnd),
        ])
        const totFrete = (fretesCargas.data||[]).reduce((s:any,f:any)=>s+(parseFloat(f.frete_total)||0),0)
        const totPago  = (fretesPagos.data||[]).reduce((s:any,f:any)=>s+(parseFloat(f.value)||0),0)
        freteDevido = totFrete - totPago
      } catch {}

      // ═══ COMPARATIVO MÊS ATUAL × MÊS ANTERIOR (termômetro de decisão) ═══
      // Produção, custo/m³ e renda do mês corrente vs. o mês anterior.
      let comp:any = null
      try {
        const ref = new Date()
        const iniAtual = new Date(ref.getFullYear(), ref.getMonth(), 1).toISOString().slice(0,10)
        const iniAnt   = new Date(ref.getFullYear(), ref.getMonth()-1, 1).toISOString().slice(0,10)
        const fimAnt   = new Date(ref.getFullYear(), ref.getMonth(), 0).toISOString().slice(0,10)
        const mesAtualStr = iniAtual.slice(0,7)   // 'YYYY-MM'
        const mesAntStr   = iniAnt.slice(0,7)
        const [prodA, prodB, estMadT] = await Promise.all([
          supabase.from('production_records').select('tank_m3,produced_m3').gte('prod_date', iniAtual).lte('prod_date', today),
          supabase.from('production_records').select('tank_m3,produced_m3').gte('prod_date', iniAnt).lte('prod_date', fimAnt),
          // Custo da madeira CONSUMIDA (custo médio móvel) — fonte oficial, não a compra do mês.
          // Usar compra ÷ produzido distorce quando compra ≠ consumo (ex.: comprou p/ estoque).
          supabase.from('estoque_madeira_mensal').select('mes,custo_materia_prima').in('mes', [mesAtualStr, mesAntStr]),
        ])
        const sum = (arr:any[],c:string)=> (arr||[]).reduce((s:number,r:any)=>s+(parseFloat(r[c])||0),0)
        const prodAtual = sum(prodA.data||[],'produced_m3'), prodAnt = sum(prodB.data||[],'produced_m3')
        const tankAtual = sum(prodA.data||[],'tank_m3'),     tankAnt = sum(prodB.data||[],'tank_m3')
        const custoMadMes = (m:string)=> parseFloat((estMadT.data||[]).find((e:any)=>e.mes===m)?.custo_materia_prima)||0
        const woodAtual = custoMadMes(mesAtualStr), woodAnt = custoMadMes(mesAntStr)
        const rendaAtual = prodAtual>0 ? tankAtual/prodAtual : 0, rendaAnt = prodAnt>0 ? tankAnt/prodAnt : 0
        const custoAtual = prodAtual>0 ? woodAtual/prodAtual : 0, custoAnt = prodAnt>0 ? woodAnt/prodAnt : 0
        const varpct = (a:number,b:number)=> b>0 ? ((a-b)/b*100) : (a>0?100:0)
        comp = {
          prodAtual, prodAnt, prodVar: varpct(prodAtual,prodAnt),
          rendaAtual, rendaAnt, rendaVar: varpct(rendaAtual,rendaAnt),
          custoAtual, custoAnt, custoVar: varpct(custoAtual,custoAnt),
        }
      } catch {}

      setData({
        comp,
        osOpen:     osList.filter((o:any)=>o.status==='open').length,
        osProgress: osList.filter((o:any)=>o.status==='progress').length,
        osDone:     contarConcluidas(osList, monthStart, rangeEnd),   // concluídas NO período
        osOverdue:  osList.filter((o:any)=>o.due_date&&o.due_date<today&&o.status!=='done'&&o.status!=='cancelled').length,
        machines:   machList.length,
        openDowntime:(downtime.data||[]).length,
        avgMTTR, availPct,
        alerts: alerts.sort((a:any,b:any)=>a.level==='rd'?-1:1).slice(0,8),
        recentOS: osList.filter((o:any)=>o.open_date===today||o.status==='progress').slice(0,5),
        todayTasks:(tasks.data||[]),
        recentMaint:(maint.data||[]),
        pareto,
        pendingBills: 0,
        osAll: osList,
        avgOEE, woodM3, salesTotal, salesOpen, avgAudit, trainExp, epiLow,
        totalDesp, paidDesp, pendDesp, ccRows,
        fuelLiters, fuelCost, vehCost,
        prodTank, prodM3, prodYield,
        woodTonsTotal, woodValTotal, salesTons, freteDevido,
      })
    } catch(e) { console.error(e) }
    finally { setLoad(false) }
  }

  // Calendar helpers
  if (loading) return <div className="text-center py-10 text-3xl animate-spin">⚙️</div>

  const today = new Date().toISOString().split('T')[0]
  const todayIsWeekend = [0,6].includes(new Date().getDay())

  return (
    <div>
      {/* Painel de produção do dia (auto-refresh 5 min) — gerente + admin */}
      {verProducao && <PainelProducaoDia />}

      {/* ═══ TERMÔMETRO DO MÊS — atual × mês anterior (decisão do diretor) ═══ */}
      {verProducao && data.comp && (() => {
        const c = data.comp
        // seta/cor: para custo, cair é bom (verde); para produção/renda, subir é bom
        const chip = (label:string, valor:string, variacao:number, subir_bom:boolean, ref:string) => {
          const melhor = subir_bom ? variacao>=0 : variacao<=0
          const neutro = Math.abs(variacao) < 0.5
          const cor = neutro ? '#8a94a3' : (melhor ? '#22c55e' : '#ef4444')
          const seta = neutro ? '→' : (variacao>0 ? '▲' : '▼')
          return (
            <div style={{flex:'1 1 150px',minWidth:'150px',background:'var(--s1)',border:'1px solid var(--bd)',borderRadius:'14px',padding:'12px 14px',position:'relative',overflow:'hidden'}}>
              <div style={{position:'absolute',top:0,left:0,width:'4px',height:'100%',background:cor}} />
              <div style={{fontSize:'9px',fontWeight:800,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px'}}>{label}</div>
              <div style={{fontSize:'20px',fontWeight:800,color:'var(--t1)',fontFamily:"'Sora',system-ui",letterSpacing:'-.5px',marginTop:'3px'}}>{valor}</div>
              <div style={{fontSize:'11px',fontWeight:700,color:cor,marginTop:'2px'}}>{seta} {Math.abs(variacao).toFixed(1)}% <span style={{color:'var(--t3)',fontWeight:500}}>vs mês ant. ({ref})</span></div>
            </div>
          )
        }
        const m3 = (v:number)=>v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
        return (
          <div className="rounded-2xl p-3.5 mb-3" style={{background:'linear-gradient(160deg,var(--s1),rgba(34,197,94,.05))',border:'1px solid var(--bd)',boxShadow:'0 8px 24px -16px rgba(0,0,0,.6)'}}>
            <div style={{fontSize:'10.5px',fontWeight:800,color:'#22c55e',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'12px'}}>📊 Termômetro do mês — comparado ao mês anterior</div>
            <div style={{display:'flex',gap:'10px',flexWrap:'wrap'}}>
              {chip('Produção (m³)', m3(c.prodAtual)+' m³', c.prodVar, true,  m3(c.prodAnt))}
              {chip('Renda do torno', c.rendaAtual.toFixed(3), c.rendaVar, true,  c.rendaAnt.toFixed(3))}
              {chip('Custo madeira / m³', 'R$ '+m3(c.custoAtual), c.custoVar, false, 'R$ '+m3(c.custoAnt))}
            </div>

            {/* Custo por m³ — despesas totais ÷ produzido (mesma fonte do Gerencial), com filtro próprio */}
            <div style={{marginTop:'14px',paddingTop:'14px',borderTop:'1px solid var(--bd)'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'8px',flexWrap:'wrap',marginBottom:'10px'}}>
                <div style={{fontSize:'10.5px',fontWeight:800,color:'#e8822c',textTransform:'uppercase',letterSpacing:'1px'}}>💰 Custo por m³ — despesas totais</div>
                <div style={{display:'flex',gap:'4px'}}>
                  {([['mes','Mês'],['3m','3 meses'],['6m','6 meses'],['ano','Ano']] as const).map(([v,l])=>(
                    <button key={v} onClick={()=>setPeriodoCM(v)}
                      style={{padding:'5px 10px',borderRadius:'8px',fontSize:'11px',fontWeight:700,cursor:'pointer',
                        background:periodoCM===v?'#e8822c':'transparent',color:periodoCM===v?'#fff':'var(--t3)',border:`1px solid ${periodoCM===v?'#e8822c':'var(--bd)'}`}}>{l}</button>
                  ))}
                </div>
              </div>
              {custoM3Data && custoM3Data.m3>0 ? (
                <div style={{display:'flex',gap:'10px',flexWrap:'wrap'}}>
                  <div style={{flex:'1 1 150px',padding:'12px 14px',borderRadius:'12px',background:'rgba(232,130,44,.08)',border:'1px solid #e8822c'}}>
                    <div style={{fontSize:'10px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700}}>Custo / m³</div>
                    <div style={{fontSize:'22px',fontWeight:800,color:'#e8822c',fontFamily:"'Sora',system-ui",letterSpacing:'-.5px',marginTop:'2px'}}>R$ {m3(custoM3Data.custoM3)}</div>
                  </div>
                  <div style={{flex:'1 1 120px',padding:'12px 14px',borderRadius:'12px',background:'var(--s2)',border:'1px solid var(--bd)'}}>
                    <div style={{fontSize:'10px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700}}>Despesas totais</div>
                    <div style={{fontSize:'16px',fontWeight:800,color:'var(--t1)',marginTop:'4px'}}>R$ {m3(custoM3Data.custoTotal)}</div>
                  </div>
                  <div style={{flex:'1 1 100px',padding:'12px 14px',borderRadius:'12px',background:'var(--s2)',border:'1px solid var(--bd)'}}>
                    <div style={{fontSize:'10px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700}}>Produzido</div>
                    <div style={{fontSize:'16px',fontWeight:800,color:'var(--t1)',marginTop:'4px'}}>{m3(custoM3Data.m3)} m³</div>
                  </div>
                </div>
              ) : (
                <div style={{fontSize:'12px',color:'var(--t3)'}}>Sem dados de custo no período.</div>
              )}
            </div>
          </div>
        )
      })()}

      {/* Checklists de hoje — mesmo visual da Produção */}
      <div className="rounded-2xl p-3.5 mb-3" style={{
        background:'linear-gradient(160deg,var(--s1),rgba(232,130,44,.05))',
        border:'1px solid var(--bd)',
        boxShadow:'0 1px 0 rgba(255,255,255,.03) inset, 0 8px 24px -16px rgba(0,0,0,.6)',
      }}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'12px'}}>
          <div style={{fontSize:'10.5px',fontWeight:800,color:'var(--br)',textTransform:'uppercase',letterSpacing:'1px'}}>✅ Checklists — hoje {chkDia.filter((c:any)=>c.data===hojeISO).length} · últimos 30 dias (role p/ ver anteriores)</div>
          <button onClick={loadChkDia}
            style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'9px',padding:'6px 11px',color:'var(--cy)',fontSize:'11px',fontWeight:700,cursor:'pointer'}}>
            🔄 Atualizar
          </button>
        </div>

        {chkDia.length===0 ? (
          <div style={{fontSize:'12px',color:'var(--t3)',padding:'8px 2px'}}>Nenhum checklist nos últimos 30 dias.</div>
        ) : (
          <div style={{display:'flex',gap:'10px',overflowX:'auto',paddingBottom:'6px'}}>
            {chkDia.map((c:any)=>{
              const aval = c.aval_status
              const corAval = aval==='aprovado'?'#22c55e':aval==='reprovado'?'#ef4444':aval==='ressalvas'?'#f59e0b':'#64748b'
              const lblAval = aval==='aprovado'?'Aprovado':aval==='reprovado'?'Reprovado':aval==='ressalvas'?'Ressalvas':'Sem avaliação'
              const cor = (c.n_nao||0)>0 ? '#ef4444' : '#22c55e'
              const ehHoje = c.data === hojeISO
              return (
                <div key={c.id} onClick={()=>abrirChecklist(c)} title="Ver resumo do checklist"
                  className="rounded-2xl" style={{flex:'0 0 auto',minWidth:'190px',position:'relative',overflow:'hidden',padding:'11px 12px',cursor:'pointer',
                    background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.08))',border: ehHoje?'1px solid var(--br)':'1px solid var(--bd)',
                    boxShadow:'0 8px 24px -18px rgba(0,0,0,.7)'}}>
                  <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:cor,boxShadow:`0 0 12px ${cor}`}} />
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'6px'}}>
                    <div style={{fontSize:'13px',fontWeight:800,color:'var(--t1)',fontFamily:"'Sora',system-ui",letterSpacing:'-.3px'}}>{c.machine_nome}{c.turno?` · ${c.turno}`:''}</div>
                    <span style={{fontSize:'8.5px',fontWeight:700,color: ehHoje?'var(--br)':'var(--t3)',whiteSpace:'nowrap',border:`1px solid ${ehHoje?'var(--br)':'var(--bd)'}`,borderRadius:'5px',padding:'1px 5px'}}>{ehHoje?'HOJE':fmtD(c.data)}</span>
                  </div>
                  <div style={{fontSize:'10px',color:'var(--t3)',marginTop:'2px'}}>{c.operador_nome}</div>
                  <div style={{fontSize:'9px',color:'var(--t3)',marginTop:'1px'}}>{new Date(c.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</div>
                  <div style={{display:'flex',gap:'8px',marginTop:'8px'}}>
                    <span style={{fontSize:'11px',fontWeight:700,color:'#22c55e'}}>✅ {c.n_conf||0}</span>
                    <span style={{fontSize:'11px',fontWeight:700,color:(c.n_nao||0)>0?'#ef4444':'var(--t3)'}}>❌ {c.n_nao||0}</span>
                  </div>
                  <div style={{marginTop:'6px',display:'inline-block',fontSize:'9px',fontWeight:700,color:corAval,border:`1px solid ${corAval}`,borderRadius:'6px',padding:'1px 6px'}}>{lblAval}</div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ── SAÍDAS DE LÂMINA (mês) ── */}
      {verProducao && (
      <div className="rounded-2xl p-3 mb-3" style={{
        background:'var(--s1)',
        border:'1px solid var(--bd)',
        boxShadow:'0 8px 24px -18px rgba(0,0,0,.45)',
      }}>
        <style>{`@media (max-width:720px){.lam-grid{grid-template-columns:1fr !important}}`}</style>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'12px'}}>
          <div style={{fontSize:'10.5px',fontWeight:800,color:'#3b82f6',textTransform:'uppercase',letterSpacing:'1px'}}>🪵 Saídas de lâmina</div>
          <button onClick={loadSaidasLamina}
            style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'9px',padding:'6px 11px',color:'var(--cy)',fontSize:'11px',fontWeight:700,cursor:'pointer'}}>
            🔄 Atualizar
          </button>
        </div>

        {(() => {
          // Janela do filtro escolhido (semana atual, semana passada, mês atual, mês passado)
          const ag = new Date()
          const segDaSemana = (base:Date)=>{ const d=new Date(base); const dow=(d.getDay()+6)%7; d.setDate(d.getDate()-dow); d.setHours(0,0,0,0); return d }
          let ini:Date, fim:Date, rotulo:string
          if (filtroLam==='semana') {
            ini = segDaSemana(ag); fim = new Date(ini); fim.setDate(fim.getDate()+6); rotulo='Esta semana'
          } else if (filtroLam==='semanaAnt') {
            fim = segDaSemana(ag); fim.setDate(fim.getDate()-1); ini = new Date(fim); ini.setDate(ini.getDate()-6); rotulo='Semana passada'
          } else if (filtroLam==='mes') {
            ini = new Date(ag.getFullYear(), ag.getMonth(), 1); fim = new Date(ag.getFullYear(), ag.getMonth()+1, 0); rotulo='Este mês'
          } else {
            ini = new Date(ag.getFullYear(), ag.getMonth()-1, 1); fim = new Date(ag.getFullYear(), ag.getMonth(), 0); rotulo='Mês passado'
          }
          const iniS = ini.toISOString().slice(0,10), fimS = fim.toISOString().slice(0,10)
          const cargas = saidasLamina.filter((r:any)=> r.data>=iniS && r.data<=fimS)

          // Totais e tipos do período
          const acc = { capa:{m:0,esp:new Set<string>()}, capinha:{m:0,esp:new Set<string>()}, retalho:{m:0}, aproveitamento:{m:0} }
          cargas.forEach((r:any)=>{ const rs=r.resumo; if(!rs) return
            acc.capa.m+=rs.capa.m||0; rs.capa.esp?.forEach((e:string)=>acc.capa.esp.add(e))
            acc.capinha.m+=rs.capinha.m||0; rs.capinha.esp?.forEach((e:string)=>acc.capinha.esp.add(e))
            acc.retalho.m+=(rs.retalho.m||0)*0.9; acc.aproveitamento.m+=rs.aproveitamento.m||0
          })
          // TOTAL = soma da carga_total de TODAS as cargas (inclui as sem itens detalhados),
          // para o total bater com as cargas listadas. O detalhamento por tipo é informativo.
          const total = cargas.reduce((s:number,r:any)=> s + (Number(r.carga_total)||0), 0)
          const esp=(x:Set<string>)=> x.size?` (${Array.from(x).sort().join('/')}mm)`:''
          const tipos:{lbl:string;cor:string;m:number;e:string}[]=[]
          if(acc.capa.m>0) tipos.push({lbl:'Capa',cor:'#2f9e5a',m:acc.capa.m,e:esp(acc.capa.esp)})
          if(acc.capinha.m>0) tipos.push({lbl:'Miolo',cor:'#3b82f6',m:acc.capinha.m,e:esp(acc.capinha.esp)})
          if(acc.retalho.m>0) tipos.push({lbl:'Retalho',cor:'#e8a21c',m:acc.retalho.m,e:' −10%'})
          if(acc.aproveitamento.m>0) tipos.push({lbl:'Aprov.',cor:'#8b5cf6',m:acc.aproveitamento.m,e:''})
          const fd=(d:Date)=>`${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`

          // variação vs período anterior equivalente (semana→semana ant., mês→mês ant.)
          let iniP:Date|null=null, fimP:Date|null=null
          if (filtroLam==='semana'||filtroLam==='semanaAnt'){ fimP=new Date(ini); fimP.setDate(fimP.getDate()-1); iniP=new Date(fimP); iniP.setDate(iniP.getDate()-6) }
          else { iniP=new Date(ini.getFullYear(), ini.getMonth()-1, 1); fimP=new Date(ini.getFullYear(), ini.getMonth(), 0) }
          let varPct:number|null=null
          if (iniP && fimP){ const ip=iniP.toISOString().slice(0,10), fp=fimP.toISOString().slice(0,10)
            const totalAnt=saidasLamina.filter((r:any)=>r.data>=ip&&r.data<=fp).reduce((s:number,r:any)=>s+(Number(r.carga_total)||0),0)
            if (totalAnt>0) varPct=((total-totalAnt)/totalAnt)*100 }

          // donut por tipo (fração de cada tipo no total detalhado)
          const totTipos = tipos.reduce((s,t)=>s+t.m,0)
          let ang=0
          const fatias = tipos.map(t=>{ const frac=totTipos>0?t.m/totTipos:0; const ini2=ang; ang+=frac*360; return {...t,frac,a0:ini2,a1:ang} })
          const donut = fatias.map(f=>`${f.cor} ${f.a0.toFixed(1)}deg ${f.a1.toFixed(1)}deg`).join(', ')
          const todasConcluidas = cargas.length>0

          return (
            <>
              {/* Filtros de período */}
              <div style={{display:'flex',gap:'5px',flexWrap:'wrap',marginBottom:'12px'}}>
                {([['semana','Esta semana'],['semanaAnt','Semana passada'],['mes','Este mês'],['mesAnt','Mês passado']] as const).map(([v,l])=>(
                  <button key={v} onClick={()=>setFiltroLam(v)}
                    style={{padding:'6px 12px',borderRadius:'999px',fontSize:'11px',fontWeight:700,cursor:'pointer',
                      background:filtroLam===v?'#3b82f6':'var(--s2)',color:filtroLam===v?'#fff':'var(--t2)',border:`1px solid ${filtroLam===v?'#3b82f6':'var(--bd)'}`}}>{l}</button>
                ))}
              </div>

              {/* Layout: resumo (esquerda) + tabela (direita) */}
              <div style={{display:'grid',gridTemplateColumns:'minmax(0,260px) 1fr',gap:'12px',alignItems:'start'}} className="lam-grid">
                {/* ── COLUNA ESQUERDA: resumo do período ── */}
                <div style={{display:'flex',flexDirection:'column',gap:'10px'}}>
                  {/* Volume total + variação */}
                  <div style={{padding:'13px 14px',borderRadius:'14px',background:'var(--s1)',border:'1px solid var(--bd)'}}>
                    <div style={{fontSize:'9px',fontWeight:800,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'2px'}}>{rotulo} ({fd(ini)} a {fd(fim)})</div>
                    <div style={{fontSize:'24px',fontWeight:800,color:'#3b82f6',fontFamily:"'Sora',system-ui",letterSpacing:'-.5px'}}>{n3(total)} m³</div>
                    <div style={{fontSize:'9px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px'}}>Volume total expedido</div>
                    {varPct!=null && (
                      <div style={{fontSize:'10.5px',fontWeight:700,marginTop:'3px',color: varPct>=0?'#22c55e':'#ef4444'}}>
                        {varPct>=0?'▲ +':'▼ '}{varPct.toFixed(1).replace('.',',')}% vs. período anterior
                      </div>
                    )}
                  </div>
                  {/* Nº de cargas */}
                  <div style={{padding:'11px 14px',borderRadius:'14px',background:'var(--s1)',border:'1px solid var(--bd)',display:'flex',alignItems:'center',gap:'10px'}}>
                    <span style={{fontSize:'20px'}}>🚚</span>
                    <div>
                      <div style={{fontSize:'16px',fontWeight:800,color:'var(--t1)',fontFamily:"'Sora',system-ui"}}>{cargas.length} CARGA(S)</div>
                      <div style={{fontSize:'9.5px',color:'var(--t3)'}}>{todasConcluidas?'Todas expedidas':'—'}</div>
                    </div>
                  </div>
                  {/* Donut por tipo */}
                  {tipos.length>0 ? (
                    <div style={{padding:'13px 14px',borderRadius:'14px',background:'var(--s1)',border:'1px solid var(--bd)'}}>
                      <div style={{fontSize:'9px',fontWeight:800,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'10px'}}>Distribuição por tipo</div>
                      <div style={{display:'flex',justifyContent:'center',marginBottom:'10px'}}>
                        <div style={{position:'relative',width:'130px',height:'130px',borderRadius:'50%',background:`conic-gradient(${donut})`}}>
                          <div style={{position:'absolute',inset:'26px',borderRadius:'50%',background:'var(--s1)',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center'}}>
                            <div style={{fontSize:'14px',fontWeight:800,color:'var(--t1)',fontFamily:"'Sora',system-ui"}}>{n3(totTipos)}</div>
                            <div style={{fontSize:'8px',color:'var(--t3)'}}>m³ detalhado</div>
                          </div>
                        </div>
                      </div>
                      <div style={{display:'flex',flexDirection:'column',gap:'5px'}}>
                        {fatias.map((f,i)=>(
                          <div key={i} style={{display:'flex',alignItems:'center',gap:'7px',fontSize:'10.5px',color:'var(--t1)'}}>
                            <span style={{width:'9px',height:'9px',borderRadius:'50%',background:f.cor,flexShrink:0}} />
                            <span style={{fontWeight:700}}>{f.lbl}{f.e}</span>
                            <span style={{marginLeft:'auto',color:'var(--t3)'}}>{n3(f.m)} m³ · {(f.frac*100).toFixed(1).replace('.',',')}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : <div style={{padding:'13px 14px',borderRadius:'14px',background:'var(--s1)',border:'1px solid var(--bd)',fontSize:'11px',color:'var(--t3)'}}>Sem itens detalhados no período.</div>}
                </div>

                {/* ── COLUNA DIREITA: tabela de cargas ── */}
                <div style={{borderRadius:'14px',background:'var(--s1)',border:'1px solid var(--bd)',overflow:'hidden'}}>
                  <div style={{padding:'12px 14px',borderBottom:'1px solid var(--bd)'}}>
                    <div style={{fontSize:'12px',fontWeight:800,color:'var(--t1)',letterSpacing:'.3px'}}>LISTAGEM DE CARGAS EXPEDIDAS</div>
                    <div style={{fontSize:'10px',color:'var(--t3)',marginTop:'1px'}}>{cargas.length} registro(s) encontrado(s)</div>
                  </div>
                  {cargas.length===0 ? (
                    <div style={{padding:'20px 14px',fontSize:'11px',color:'var(--t3)'}}>Nenhuma carga no período.</div>
                  ) : (
                    <div style={{overflowX:'auto'}}>
                      <table style={{width:'100%',borderCollapse:'collapse',minWidth:'620px'}}>
                        <thead>
                          <tr style={{fontSize:'8.5px',fontWeight:800,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.4px',textAlign:'left'}}>
                            <th style={{padding:'8px 12px'}}>ID / Cliente</th>
                            <th style={{padding:'8px 8px'}}>Placa / Veículo</th>
                            <th style={{padding:'8px 8px'}}>Data</th>
                            <th style={{padding:'8px 8px'}}>Itens / detalhes</th>
                            <th style={{padding:'8px 8px',textAlign:'center'}}>Status</th>
                            <th style={{padding:'8px 12px',textAlign:'right'}}>Volume total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cargas.map((r:any)=>{
                            const rs = r.resumo
                            const det: {lbl:string;cor:string;txt:string}[] = []
                            if (rs) {
                              const porEsp = (pe:Record<string,number>, lbl:string, cor:string)=>{
                                const ks=Object.keys(pe||{}).sort((a,b)=>parseFloat(a.replace(',','.'))-parseFloat(b.replace(',','.')))
                                ks.forEach(k=> det.push({lbl, cor, txt:`${lbl} ${k}mm · ${n3(pe[k])} m³`}))
                              }
                              porEsp(rs.capa.porEsp, 'Capa', '#2f9e5a')
                              porEsp(rs.capinha.porEsp, 'Miolo', '#3b82f6')
                              if (rs.retalho.m) det.push({lbl:'Retalho',cor:'#e8a21c',txt:`Retalho · ${rs.retalho.p} pct · ${n3(rs.retalho.m*0.9)} m³ (−10%)`})
                              if (rs.aproveitamento.m) det.push({lbl:'Aprov.',cor:'#8b5cf6',txt:`Aprov. · ${n3(rs.aproveitamento.m)} m³`})
                            }
                            return (
                              <tr key={r.id} onClick={()=>abrirLamina(r)} title="Ver resumo da carga"
                                style={{borderTop:'1px solid var(--bd)',cursor:'pointer',verticalAlign:'top'}}
                                onMouseEnter={e=>e.currentTarget.style.background='var(--s2)'}
                                onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                                <td style={{padding:'11px 12px'}}>
                                  <div style={{fontSize:'12px',fontWeight:800,color:'var(--t1)'}}>#{r.numero} · {r.cliente_nome||'—'}</div>
                                </td>
                                <td style={{padding:'11px 8px',fontSize:'11px',color:'var(--t2)'}}>{r.placa||'—'}{r.motorista?<div style={{fontSize:'9px',color:'var(--t3)'}}>{r.motorista}</div>:null}</td>
                                <td style={{padding:'11px 8px',fontSize:'11px',color:'var(--t2)',whiteSpace:'nowrap'}}>{r.data===hojeISO?'Hoje':fmtD(r.data)}</td>
                                <td style={{padding:'11px 8px'}}>
                                  {det.length>0 ? (
                                    <div style={{display:'flex',flexDirection:'column',gap:'3px'}}>
                                      {det.map((d,i)=>(
                                        <span key={i} style={{fontSize:'10px',color:'var(--t1)',background:`${d.cor}1a`,border:`1px solid ${d.cor}55`,borderRadius:'6px',padding:'2px 7px',alignSelf:'flex-start'}}>{d.txt}</span>
                                      ))}
                                    </div>
                                  ) : <span style={{fontSize:'10.5px',color:'var(--t3)'}}>Sem itens detalhados<div style={{fontSize:'9px'}}>Carga padrão</div></span>}
                                </td>
                                <td style={{padding:'11px 8px',textAlign:'center'}}>
                                  <span style={{fontSize:'9.5px',fontWeight:700,color:'#22c55e',background:'rgba(34,197,94,.12)',border:'1px solid rgba(34,197,94,.4)',borderRadius:'6px',padding:'2px 8px',whiteSpace:'nowrap'}}>Expedido</span>
                                </td>
                                <td style={{padding:'11px 12px',textAlign:'right'}}>
                                  <span style={{fontSize:'12px',fontWeight:800,color:'#22c55e',background:'rgba(34,197,94,.1)',borderRadius:'7px',padding:'4px 9px',whiteSpace:'nowrap'}}>{n3(r.carga_total)} m³</span>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )
        })()}
      </div>
      )}

      {/* KPIs */}
      <div className="rounded-xl p-2.5 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
        <div className="flex gap-1.5 mb-1 overflow-x-auto pb-0.5">
          {([['mes','📅 Mês'],['30d','🕐 30 dias'],['ano','📆 Ano'],['custom','⚙️ Período']] as ['mes'|'30d'|'ano'|'custom',string][]).map(([k,l])=>(
            <div key={k} onClick={()=>setPeriod(k)}
              style={{flexShrink:0,padding:'5px 11px',borderRadius:'16px',fontSize:'10px',fontWeight:700,cursor:'pointer',
                background:period===k?'rgba(249,115,22,.14)':'var(--s2)',
                border:`1px solid ${period===k?'rgba(249,115,22,.4)':'var(--bd)'}`,
                color:period===k?'#f97316':'var(--t3)',whiteSpace:'nowrap'}}>{l}</div>
          ))}
        </div>
        {period==='custom' && (
          <div className="grid grid-cols-2 gap-x-2 mt-2">
            <Input label="De" value={pFrom} onChange={setPFrom} type="date" />
            <Input label="Até" value={pTo} onChange={setPTo} type="date" />
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
        <KpiTech icon="📋" label="OS Abertas"  valor={data.osOpen||0}     cor="#38bdf8" onClick={()=>onNavigate('os')} />
        <KpiTech icon="⏳" label="Andamento"   valor={data.osProgress||0} cor="#eab308" onClick={()=>onNavigate('os')} />
        <KpiTech icon="✅" label="Concluídas"  valor={data.osDone||0}     cor="#22c55e" onClick={()=>onNavigate('os')} />
        <KpiTech icon="🚨" label="Atrasadas"   valor={data.osOverdue||0}  cor={data.osOverdue>0?'#ef4444':'#22c55e'} onClick={()=>onNavigate('os')} />
      </div>

      {/* New Modules KPIs — produção/comercial (gerente + admin) */}
      {verProducao && (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
        {data.avgOEE&&data.avgOEE!=='—'&&<KpiTech icon="⚙️" label="OEE Médio" valor={`${data.avgOEE}%`} cor="#a78bfa" />}
        {data.woodM3&&parseFloat(data.woodM3)>0&&<KpiTech icon="🪵" label="Madeira/mês" valor={`${data.woodM3}m³`} cor="#2fa89a" />}
        {data.salesOpen>0&&<KpiTech icon="🛒" label="Pedidos abertos" valor={data.salesOpen} cor="#eab308" onClick={()=>onNavigate('sales')} />}
        {madStock&&madStock.tons>0&&<KpiTech icon="🌲" label={madStock.dias!=null?`Estoque madeira · ${madStock.dias}d`:'Estoque madeira'} valor={`${madStock.tons.toLocaleString('pt-BR',{maximumFractionDigits:0})} t`} cor={madStock.dias!=null&&madStock.dias<15?'#ef4444':madStock.dias!=null&&madStock.dias<30?'#eab308':'#2fa89a'} />}
        {data.avgAudit&&<KpiTech icon="📊" label="Score Auditoria" valor={`${data.avgAudit}%`} cor={data.avgAudit>=80?'#22c55e':data.avgAudit>=60?'#eab308':'#ef4444'} />}
      </div>
      )}

      {/* ═══ DESPESAS POR CENTRO DE CUSTO ═══ (só admin/superadmin) */}
      {verFinanceiro && (() => {
        const rows = ccData[periodoCC] || []
        const totalCC = rows.reduce((s:number,r:any)=>s+(r.valor||0),0)
        return (
          <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'8px',marginBottom:'10px'}}>
              <div style={{fontSize:'10px',fontWeight:700,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px'}}>📊 Despesas por centro de custo</div>
              <div style={{display:'flex',gap:'5px'}}>
                {([['mes','Mês atual'],['3meses','Últimos 3 meses'],['ano','Ano']] as const).map(([v,l])=>(
                  <button key={v} onClick={()=>setPeriodoCC(v)}
                    style={{padding:'5px 11px',borderRadius:'16px',border:'1px solid var(--bd)',cursor:'pointer',fontSize:'11px',fontWeight:700,
                      background: periodoCC===v?'var(--cy)':'transparent', color: periodoCC===v?'#fff':'var(--t3)'}}>{l}</button>
                ))}
              </div>
            </div>
            {ccLoading ? (
              <div style={{fontSize:'12px',color:'var(--t3)',padding:'6px 0'}}>Carregando…</div>
            ) : rows.length===0 ? (
              <div style={{fontSize:'12px',color:'var(--t3)',padding:'6px 0'}}>Sem despesas no período.</div>
            ) : (
              <>
                {rows.map((cc:any,i:number) => {
                  const pct = totalCC > 0 ? (cc.valor/totalCC*100) : 0
                  return (
                    <div key={i} style={{marginBottom:'7px'}}>
                      <div className="flex justify-between" style={{fontSize:'11px',marginBottom:'3px'}}>
                        <span style={{color:'var(--t2)'}}>{cc.nome} <span style={{color:'var(--t3)'}}>({pct.toFixed(0)}%)</span></span>
                        <span style={{fontWeight:700,color:'var(--cy)'}}>{money(cc.valor)}</span>
                      </div>
                      <div style={{height:'5px',background:'rgba(255,255,255,.05)',borderRadius:'3px',overflow:'hidden'}}>
                        <div style={{height:'100%',width:`${Math.min(pct,100)}%`,background:'linear-gradient(90deg,#f97316,#fb923c)',borderRadius:'3px'}} />
                      </div>
                    </div>
                  )
                })}
                <div className="flex justify-between" style={{fontSize:'12px',fontWeight:800,color:'var(--t1)',borderTop:'1px solid var(--bd)',marginTop:'8px',paddingTop:'8px'}}>
                  <span>TOTAL</span><span style={{color:'#f97316'}}>{money(totalCC)}</span>
                </div>
              </>
            )}
          </div>
        )
      })()}

      {/* ═══ OPERAÇÃO: MADEIRA / PRODUÇÃO / VENDAS ═══ (gerente + admin) */}
      {verProducao && (data.woodTonsTotal > 0 || data.prodM3 > 0 || data.salesTons > 0) && (
        <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid rgba(34,197,94,.2)'}}>
          <div style={{fontSize:'10px',fontWeight:700,color:'var(--gn)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'8px'}}>
            🏭 OPERAÇÃO DO PERÍODO
          </div>
          {[
            ['🪵 Entrada de madeira', `${(data.woodTonsTotal||0).toFixed(2)} t`],
            ['🛢 Tanque processado', `${(data.prodTank||0).toFixed(2)} m³`],
            ['🏭 Produzido', `${(data.prodM3||0).toFixed(2)} m³`],
            ['📊 Renda média', (data.prodYield||0).toFixed(4)],
            ['🛒 Vendas (saída)', `${(data.salesTons||0).toFixed(2)} t`],
            ['⛽ Combustível', `${(data.fuelLiters||0).toFixed(0)} L`],
          ].map(([l,v],i) => (
            <div key={i} className="flex justify-between py-1" style={{fontSize:'12px'}}>
              <span style={{color:'var(--t3)'}}>{l}</span>
              <span style={{fontWeight:700}}>{v}</span>
            </div>
          ))}
        </div>
      )}

      {/* MTBF/MTTR/Availability row */}
      <div className="grid grid-cols-3 gap-1.5 mb-3">
        {[
          {l:'MTTR Médio', v:data.avgMTTR==='—'?'—':`${data.avgMTTR}h`, c:'var(--am)', tip:'Tempo médio de reparo'},
          {l:'Disponib.', v:`${data.availPct}%`, c:parseFloat(data.availPct||'0')>90?'var(--gn)':'var(--rd)', tip:'Últimos 30 dias'},
          {l:'Paradas Abertas', v:data.openDowntime||0, c:data.openDowntime>0?'var(--rd)':'var(--gn)', tip:'Em andamento agora'},
        ].map(k=>(
          <div key={k.l} onClick={()=>onNavigate('downtime')} className="rounded-xl p-2 text-center relative overflow-hidden cursor-pointer" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div className="absolute top-0 inset-x-0 h-0.5" style={{background:k.c}}/>
            <div className="font-bebas text-2xl" style={{color:k.c}}>{k.v}</div>
            <div style={{fontSize:'8px',color:'var(--t3)',textTransform:'uppercase'}}>{k.l}</div>
          </div>
        ))}
      </div>

      {/* Weekend button */}
      {todayIsWeekend && (
        <div onClick={()=>onNavigate('os')} className="flex items-center gap-2 p-2.5 rounded-xl mb-3 cursor-pointer" style={{background:'rgba(167,139,250,.1)',border:'1px solid rgba(167,139,250,.4)'}}>
          <span className="text-base">🗓️</span>
          <div className="flex-1 text-xs font-semibold" style={{color:'#a78bfa'}}>Hoje é fim de semana — clique para criar OS de Fim de Semana</div>
          <span className="text-xs" style={{color:'#a78bfa'}}>→</span>
        </div>
      )}

      {/* ═══ FAIXAS ROLÁVEIS (estilo Checklist / Saída de Lâmina) ═══ */}
      {(() => {
        // wrapper de faixa rolável horizontal, padrão dos painéis novos
        const Faixa = ({titulo, cor, acao, children}:{titulo:string;cor:string;acao?:any;children:any}) => (
          <div className="rounded-2xl p-3 mb-3" style={{background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.03))',border:'1px solid var(--bd)',boxShadow:'0 8px 24px -16px rgba(0,0,0,.6)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'10px'}}>
              <div style={{fontSize:'10.5px',fontWeight:800,color:cor,textTransform:'uppercase',letterSpacing:'1px'}}>{titulo}</div>
              {acao}
            </div>
            {children}
          </div>
        )
        const btn = (txt:string, pg:string) => <button onClick={()=>onNavigate(pg)} style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'9px',padding:'5px 10px',fontSize:'11px',fontWeight:700,color:'var(--cy)',cursor:'pointer'}}>{txt}</button>
        const Row = ({children}:{children:any}) => <div style={{display:'flex',gap:'10px',overflowX:'auto',paddingBottom:'6px'}}>{children}</div>
        const Card = ({cor,onClick,children}:{cor:string;onClick?:any;children:any}) => (
          <div onClick={onClick} className="rounded-2xl" style={{flex:'0 0 auto',minWidth:'210px',maxWidth:'250px',position:'relative',overflow:'hidden',padding:'11px 12px',cursor:onClick?'pointer':'default',
            background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.08))',border:'1px solid var(--bd)',boxShadow:'0 8px 24px -18px rgba(0,0,0,.7)'}}>
            <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:cor}} />
            {children}
          </div>
        )
        const osAbertas = (data.osAll||[]).filter((o:any)=>o.status==='open'||o.status==='progress')
          .sort((a:any,b:any)=>{
            const la = a.due_date&&a.due_date<today?0:1, lb = b.due_date&&b.due_date<today?0:1
            return la-lb || String(b.open_date||'').localeCompare(String(a.open_date||''))
          })
        return (
          <>
            {/* Alertas */}
            <Faixa titulo={`🚨 Alertas (${data.alerts?.length||0})`} cor="#ef4444" acao={btn('Ver Máquinas','machines')}>
              {data.alerts?.length ? (
                <Row>
                  {data.alerts.map((a:any,i:number)=>(
                    <Card key={i} cor={a.level==='rd'?'#ef4444':'#f59e0b'}
                      onClick={()=>setVerCard({titulo:`${a.icon||'🚨'} ${a.title}`, cor:a.level==='rd'?'#ef4444':'#f59e0b',
                        linhas:[{lbl:'Detalhe',val:a.sub||'—'}, {lbl:'Nível',val:a.level==='rd'?'Urgente':'Atenção'}],
                        ir:a.aba?{txt:'Abrir',pg:a.aba}:{txt:'Ver Máquinas',pg:'machines'}})}>
                      <div style={{fontSize:'18px',marginBottom:'2px'}}>{a.icon}</div>
                      <div style={{fontSize:'12.5px',fontWeight:800,color:'var(--t1)',lineHeight:1.25}}>{a.title}</div>
                      <div style={{fontSize:'10.5px',color:'var(--t3)',marginTop:'3px'}}>{a.sub}</div>
                    </Card>
                  ))}
                </Row>
              ) : <div style={{fontSize:'12px',color:'#16a34a',fontWeight:700}}>✅ Tudo em dia!</div>}
            </Faixa>

            {/* OS Abertas */}
            <Faixa titulo={`📋 OS abertas (${osAbertas.length})`} cor="#38bdf8" acao={btn('+ Nova OS','os')}>
              {osAbertas.length ? (
                <Row>
                  {osAbertas.map((o:any)=>{
                    const st=STATUS_INFO[o.status]||STATUS_INFO.open
                    const late=o.due_date&&o.due_date<today&&o.status!=='done'
                    return (
                      <Card key={o.id} cor={late?'#ef4444':'#38bdf8'}
                        onClick={()=>setVerCard({titulo:`${late?'🔴 ':'📋 '}${o.number} — ${o.title||''}`, cor:late?'#ef4444':'#38bdf8',
                          linhas:[
                            {lbl:'Status',val:st.label},
                            {lbl:'Máquina',val:o.machine_name||'—'},
                            {lbl:'Prioridade',val:o.priority||'—'},
                            {lbl:'Abertura',val:o.open_date?fmtD(o.open_date):'—'},
                            {lbl:'Vencimento',val:o.due_date?fmtD(o.due_date)+(late?' (atrasada)':''):'—'},
                            ...(o.description?[{lbl:'Descrição',val:o.description}]:[]),
                          ], ir:{txt:'Abrir em OS',pg:'os'}})}>
                        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'6px'}}>
                          <div style={{fontSize:'13px',fontWeight:800,color:'var(--t1)'}}>{late?'🔴 ':''}{o.number}</div>
                          <span style={{fontSize:'8.5px',fontWeight:700,color:st.color,border:`1px solid ${st.color}`,borderRadius:'5px',padding:'1px 5px',whiteSpace:'nowrap'}}>{st.label}</span>
                        </div>
                        <div style={{fontSize:'12px',color:'var(--t1)',marginTop:'3px',lineHeight:1.25}}>{o.title}</div>
                        <div style={{fontSize:'10px',color:'var(--t3)',marginTop:'4px'}}>⚙️ {o.machine_name||'—'}{o.due_date?` · vence ${fmtD(o.due_date)}`:''}</div>
                        {o.priority&&<div style={{fontSize:'9.5px',color:'var(--t3)',marginTop:'1px'}}>Prioridade: {o.priority}</div>}
                      </Card>
                    )
                  })}
                </Row>
              ) : <Empty icon="📋" text="Nenhuma OS aberta" />}
            </Faixa>

            {/* Tarefas de hoje */}
            <Faixa titulo={`✅ Tarefas de hoje (${data.todayTasks?.length||0})`} cor="#22c55e" acao={btn('+ Nova','tasks')}>
              {data.todayTasks?.length ? (
                <Row>
                  {data.todayTasks.map((t:any)=>(
                    <Card key={t.id} cor={t.done?'#22c55e':'#8a94a3'}
                      onClick={()=>setVerCard({titulo:`${t.done?'✓ ':'✅ '}${t.title}`, cor:t.done?'#22c55e':'#8a94a3',
                        linhas:[
                          {lbl:'Situação',val:t.done?'Concluída':'Pendente'},
                          {lbl:'Prioridade',val:t.priority==='high'?'Alta':t.priority==='low'?'Baixa':'Média'},
                          {lbl:'Responsável',val:t.owner_name||'—'},
                          ...(t.time?[{lbl:'Horário',val:t.time}]:[]),
                          ...(t.notes?[{lbl:'Observação',val:t.notes}]:[]),
                        ], ir:{txt:'Abrir em Tarefas',pg:'tasks'}})}>
                      <div style={{fontSize:'12.5px',fontWeight:800,color:'var(--t1)',textDecoration:t.done?'line-through':'',opacity:t.done?.6:1,lineHeight:1.25}}>{t.done?'✓ ':''}{t.title}</div>
                      {t.owner_name&&<div style={{fontSize:'10px',color:'var(--t3)',marginTop:'4px'}}>👤 {t.owner_name}</div>}
                    </Card>
                  ))}
                </Row>
              ) : <Empty icon="✅" text="Nenhuma tarefa hoje" />}
            </Faixa>

            {/* Pareto — top falhas (mantido, mas enxuto) */}
            {data.pareto?.length > 0 && (
              <Faixa titulo="📉 Top falhas por máquina" cor="#f59e0b" acao={btn('Ver Paradas','downtime')}>
                <Row>
                  {data.pareto.map(([name,count]:any,i:number)=>(
                    <Card key={name} cor={['#ef4444','#f59e0b','#38bdf8','#22c55e','#8a94a3'][i]}>
                      <div style={{fontSize:'12.5px',fontWeight:800,color:'var(--t1)'}}>{i+1}. {name}</div>
                      <div style={{fontSize:'18px',fontWeight:800,color:['#ef4444','#f59e0b','#38bdf8','#22c55e','#8a94a3'][i],marginTop:'2px'}}>{count}<span style={{fontSize:'11px',color:'var(--t3)'}}> falhas</span></div>
                    </Card>
                  ))}
                </Row>
              </Faixa>
            )}

          </>
        )
      })()}

      {/* ═══ MODAL: resumo do CHECKLIST ═══ */}
      {verChk && (
        <div onClick={()=>setVerChk(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,.5)',zIndex:200,display:'flex',alignItems:'flex-end',justifyContent:'center',padding:'0'}}>
          <div onClick={e=>e.stopPropagation()} style={{background:'var(--bg)',width:'100%',maxWidth:'560px',maxHeight:'85vh',overflowY:'auto',borderRadius:'18px 18px 0 0',padding:'16px',border:'1px solid var(--bd)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:'10px'}}>
              <div>
                <div style={{fontSize:'15px',fontWeight:800,color:'var(--t1)'}}>✅ {verChk.machine_nome}{verChk.turno?` · ${verChk.turno}`:''}</div>
                <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'2px'}}>{verChk.operador_nome} · {verChk.data?fmtD(verChk.data):''} {verChk.created_at?new Date(verChk.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):''}{verChk.hora_maquina?` · ${(+verChk.hora_maquina).toLocaleString('pt-BR')}h`:''}</div>
              </div>
              <button onClick={()=>setVerChk(null)} style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'8px',padding:'5px 10px',cursor:'pointer',color:'var(--t2)'}}>✕</button>
            </div>
            {verChk._loading ? <div style={{padding:'20px',textAlign:'center',color:'var(--t3)'}}>Carregando…</div> : (
              <>
                {(verChk.respostas||[]).length>0 ? (
                  <div style={{display:'flex',flexDirection:'column',gap:'5px',marginBottom:'12px'}}>
                    {verChk.respostas.map((r:any,i:number)=>{
                      const nc = r.status==='nao_conforme'
                      const cor = nc?'#ef4444':r.status==='conforme'?'#22c55e':'#8a94a3'
                      return (
                        <div key={i} style={{display:'flex',justifyContent:'space-between',gap:'8px',padding:'7px 10px',borderRadius:'9px',background:'var(--s1)',border:`1px solid ${nc?'rgba(239,68,68,.35)':'var(--bd)'}`}}>
                          <span style={{fontSize:'12px',color:'var(--t1)'}}>{r.item_descricao}</span>
                          <span style={{fontSize:'11px',fontWeight:700,color:cor,whiteSpace:'nowrap'}}>{r.procedimento || (nc?'Não conforme':r.status==='conforme'?'Conforme':'—')}</span>
                        </div>
                      )
                    })}
                  </div>
                ) : <div style={{fontSize:'12px',color:'var(--t3)',marginBottom:'12px'}}>Sem itens registrados.</div>}
                {(verChk.ocorrencias||[]).length>0 && (
                  <div>
                    <div style={{fontSize:'10px',fontWeight:800,color:'#ef4444',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'6px'}}>⚠️ Ocorrências</div>
                    {verChk.ocorrencias.map((o:any,i:number)=>(
                      <div key={i} style={{fontSize:'12px',color:'var(--t1)',padding:'7px 10px',borderRadius:'9px',background:'rgba(239,68,68,.06)',border:'1px solid rgba(239,68,68,.3)',marginBottom:'5px'}}>
                        {o.descricao} {o.gravidade?<span style={{color:'var(--t3)'}}>· {o.gravidade}</span>:''}{o.avisado_quem?<span style={{color:'var(--t3)'}}> · avisado: {o.avisado_quem}</span>:''}
                      </div>
                    ))}
                  </div>
                )}
                <button onClick={()=>{setVerChk(null);onNavigate('chk_dash')}} style={{marginTop:'12px',width:'100%',padding:'10px',borderRadius:'10px',border:'1px solid var(--bd)',background:'var(--s2)',color:'var(--cy)',fontWeight:700,cursor:'pointer'}}>Abrir no Painel Checklist →</button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ═══ MODAL: resumo da SAÍDA DE LÂMINA ═══ */}
      {verLam && (
        <div onClick={()=>setVerLam(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,.5)',zIndex:200,display:'flex',alignItems:'flex-end',justifyContent:'center'}}>
          <div onClick={e=>e.stopPropagation()} style={{background:'var(--bg)',width:'100%',maxWidth:'560px',maxHeight:'85vh',overflowY:'auto',borderRadius:'18px 18px 0 0',padding:'16px',border:'1px solid var(--bd)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:'10px'}}>
              <div>
                <div style={{fontSize:'15px',fontWeight:800,color:'var(--t1)'}}>🪵 Romaneio #{verLam.numero} · {verLam.cliente_nome||'—'}</div>
                <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'2px'}}>{verLam.data?fmtD(verLam.data):''}{verLam.placa?` · Placa ${verLam.placa}`:''}{verLam.motorista?` · ${verLam.motorista}`:''}</div>
              </div>
              <button onClick={()=>setVerLam(null)} style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'8px',padding:'5px 10px',cursor:'pointer',color:'var(--t2)'}}>✕</button>
            </div>
            {verLam._loading ? <div style={{padding:'20px',textAlign:'center',color:'var(--t3)'}}>Carregando…</div> : (() => {
              const LBL:any={capa:'Capa',capinha:'Miolo',retalho:'Retalho',aproveitamento:'Aproveit.'}
              const COR:any={capa:'#2f9e5a',capinha:'#3b82f6',retalho:'#e8a21c',aproveitamento:'#8b5cf6'}
              const ek=(v:any)=>String(Number(v)||0).replace('.',',')
              // capa/miolo: uma linha POR ESPESSURA; retalho/aprov.: uma linha só
              const g:Record<string,{m:number;f:number;porEsp:Record<string,{m:number;f:number}>}>={}
              ;(verLam.itens||[]).forEach((it:any)=>{
                const t=it.tipo; g[t]=g[t]||{m:0,f:0,porEsp:{}}
                let m=Number(it.metragem)||0; if(t==='retalho') m=m*0.9
                g[t].m+=m; g[t].f+=Number(it.n_folhas)||0
                if((t==='capa'||t==='capinha') && it.espessura_mm){ const k=ek(it.espessura_mm); g[t].porEsp[k]=g[t].porEsp[k]||{m:0,f:0}; g[t].porEsp[k].m+=m; g[t].porEsp[k].f+=Number(it.n_folhas)||0 }
              })
              const ordem=['capa','capinha','retalho','aproveitamento'].filter(t=>g[t]&&(g[t].m||g[t].f))
              return (
                <div style={{display:'flex',flexDirection:'column',gap:'7px'}}>
                  {ordem.map(t=>{
                    const esps=Object.keys(g[t].porEsp).sort((a,b)=>parseFloat(a.replace(',','.'))-parseFloat(b.replace(',','.')))
                    return (
                      <div key={t} style={{padding:'9px 11px',borderRadius:'10px',background:'var(--s1)',border:'1px solid var(--bd)'}}>
                        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                          <span style={{fontSize:'13px',fontWeight:800,color:COR[t]}}>{LBL[t]}</span>
                          <span style={{fontSize:'12px',color:'var(--t1)'}}>
                            {(t==='capa'||t==='capinha')?`${g[t].f} folhas · `:''}
                            <b>{g[t].m.toFixed(3)} m³</b>{t==='retalho'?' (−10%)':''}
                          </span>
                        </div>
                        {esps.length>0 && (
                          <div style={{marginTop:'6px',display:'flex',flexDirection:'column',gap:'3px'}}>
                            {esps.map(k=>(
                              <div key={k} style={{display:'flex',justifyContent:'space-between',fontSize:'11px',color:'var(--t2)',paddingLeft:'6px',borderLeft:`2px solid ${COR[t]}`}}>
                                <span>{LBL[t]} {k}mm · {g[t].porEsp[k].f} folhas</span>
                                <b style={{color:'var(--t1)'}}>{g[t].porEsp[k].m.toFixed(3)} m³</b>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  <div style={{display:'flex',justifyContent:'space-between',paddingTop:'8px',borderTop:'1px solid var(--bd)',marginTop:'4px'}}>
                    <span style={{fontSize:'13px',fontWeight:800,color:'var(--t1)'}}>Carga total</span>
                    <span style={{fontSize:'13px',fontWeight:800,color:'#22c55e'}}>{(+verLam.carga_total||0).toFixed(3)} m³</span>
                  </div>
                  <button onClick={()=>{setVerLam(null);onNavigate('romlamina')}} style={{marginTop:'8px',width:'100%',padding:'10px',borderRadius:'10px',border:'1px solid var(--bd)',background:'var(--s2)',color:'var(--cy)',fontWeight:700,cursor:'pointer'}}>Abrir Romaneio de Lâmina →</button>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {/* ═══ MODAL genérico: resumo de Alerta / OS / Tarefa / Manutenção ═══ */}
      {verCard && (
        <div onClick={()=>setVerCard(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,.5)',zIndex:200,display:'flex',alignItems:'flex-end',justifyContent:'center'}}>
          <div onClick={e=>e.stopPropagation()} style={{background:'var(--bg)',width:'100%',maxWidth:'520px',maxHeight:'85vh',overflowY:'auto',borderRadius:'18px 18px 0 0',padding:'16px',border:'1px solid var(--bd)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'10px',marginBottom:'12px'}}>
              <div style={{fontSize:'15px',fontWeight:800,color:'var(--t1)',lineHeight:1.3}}>{verCard.titulo}</div>
              <button onClick={()=>setVerCard(null)} style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'8px',padding:'5px 10px',cursor:'pointer',color:'var(--t2)',flexShrink:0}}>✕</button>
            </div>
            <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
              {verCard.linhas.map((l,i)=>(
                <div key={i} style={{display:'flex',justifyContent:'space-between',gap:'12px',padding:'8px 10px',borderRadius:'10px',background:'var(--s1)',border:'1px solid var(--bd)'}}>
                  <span style={{fontSize:'11px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.3px',flexShrink:0}}>{l.lbl}</span>
                  <span style={{fontSize:'13px',color:'var(--t1)',fontWeight:600,textAlign:'right'}}>{l.val}</span>
                </div>
              ))}
            </div>
            {verCard.ir && (
              <button onClick={()=>{ const pg=verCard.ir!.pg; setVerCard(null); onNavigate(pg) }}
                style={{marginTop:'14px',width:'100%',padding:'11px',borderRadius:'10px',border:`1px solid ${verCard.cor}`,background:'transparent',color:verCard.cor,fontWeight:800,cursor:'pointer'}}>
                {verCard.ir.txt} →
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── KPI estilo tech (mesmo visual do BI Gerencial) ──
function KpiTech({ icon, label, valor, cor, onClick }:{ icon?:string; label:string; valor:string|number; cor:string; onClick?:()=>void }) {
  return (
    <div onClick={onClick} className="rounded-2xl p-3" style={{
      background:'linear-gradient(160deg,var(--s1),rgba(0,0,0,.08))',
      border:'1px solid var(--bd)', position:'relative', overflow:'hidden',
      boxShadow:'0 8px 24px -18px rgba(0,0,0,.7)', cursor:onClick?'pointer':'default',
    }}>
      <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:cor,boxShadow:`0 0 12px ${cor}`}} />
      <div className="flex justify-between items-start">
        <div style={{minWidth:0}}>
          <div style={{fontSize:'8.5px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{label}</div>
          <div style={{fontSize:'20px',fontWeight:800,color:'var(--t1)',marginTop:'3px',fontFamily:"'Sora',system-ui",letterSpacing:'-.5px'}}>{valor}</div>
        </div>
        {icon && <span style={{fontSize:'15px',opacity:.9}}>{icon}</span>}
      </div>
    </div>
  )
}

// ── Card de painel com borda luminosa (mesmo visual do BI Gerencial) ──
function PainelBox({ titulo, acao, cor, children }:{ titulo:string; acao?:any; cor?:string; children:any }) {
  const c = cor || 'rgba(47,168,154,.04)'
  return (
    <div className="rounded-2xl p-3.5 mb-3" style={{
      background:`linear-gradient(160deg,var(--s1),${c})`,
      border:'1px solid var(--bd)',
      boxShadow:'0 1px 0 rgba(255,255,255,.03) inset, 0 8px 24px -16px rgba(0,0,0,.6)',
    }}>
      <div className="flex justify-between items-center mb-3">
        <div style={{fontSize:'10.5px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'1px'}}>{titulo}</div>
        {acao}
      </div>
      {children}
    </div>
  )
}
