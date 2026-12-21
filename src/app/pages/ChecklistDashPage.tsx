'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Empty, Modal, Btn } from '@/components/ui'
import toast from 'react-hot-toast'
import type { UserProfile } from '@/types'
import { verificarHorimetroGerarOS } from '@/lib/maintHorimetro'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

interface Preench {
  id: string; machine_nome: string; operador_nome: string; data: string; turno: string|null; created_at: string;
  n_conf?: number; n_nao?: number; n_total?: number;
  aval_status?: string|null; aval_mensagem?: string|null; aval_por_nome?: string|null; aval_em?: string|null;
  reaberto?: boolean;
}
interface RespDet { item_descricao: string; status: string; procedimento: string|null }

const AVAL: Record<string,{cor:string;lbl:string}> = {
  aprovado:  { cor:'#16a34a', lbl:'Aprovado' },
  ressalvas: { cor:'#f59e0b', lbl:'Com ressalvas' },
  reprovado: { cor:'#ef4444', lbl:'Reprovado' },
}
interface Ocorr {
  id: string; machine_nome: string; operador_nome: string; descricao: string; avisado_quem: string|null; gravidade: string; data: string; resolvido: boolean;
}

const hoje = () => new Date().toISOString().slice(0,10)
const diasAtras = (n:number) => { const d=new Date(); d.setDate(d.getDate()-n); return d.toISOString().slice(0,10) }
const fmtData = (s:string) => s ? s.split('-').reverse().join('/') : ''
const fmtHora = (s:string) => s ? new Date(s).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}) : ''

const GRAV: Record<string,{cor:string;lbl:string}> = {
  alta:  { cor:'#ef4444', lbl:'Alta' },
  media: { cor:'#f59e0b', lbl:'Média' },
  baixa: { cor:'#10b981', lbl:'Baixa' },
}

function Painel({ titulo, valor, cor, sub }: any) {
  return (
    <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'14px',padding:'16px'}}>
      <div style={{fontSize:'11px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700}}>{titulo}</div>
      <div style={{fontSize:'26px',fontWeight:800,color:cor||'var(--t1)',fontFamily:"'Sora',system-ui",marginTop:'4px'}}>{valor}</div>
      {sub && <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'2px'}}>{sub}</div>}
    </div>
  )
}

export default function ChecklistDashPage({ profile, can }: Props) {
  const [periodo, setPeriodo] = useState('hoje')
  const [preench, setPreench] = useState<Preench[]>([])
  const [ocorr, setOcorr]     = useState<Ocorr[]>([])
  const [resumoMaq, setResumoMaq] = useState<any[]>([])
  const [litrosPorOleo, setLitrosPorOleo] = useState<Record<string,number>>({})  // total de litros por tipo de óleo
  const [modalRepos, setModalRepos] = useState(false)
  const [repos, setRepos] = useState<any>({ tipo:'oleo', quantidade:1 })  // form de reposição/troca
  const [savingRepos, setSavingRepos] = useState(false)
  const [loading, setLoading] = useState(true)
  // avaliação do supervisor
  const [modalAval, setModalAval] = useState<Preench|null>(null)
  const [detResp, setDetResp]     = useState<RespDet[]>([])
  const [avStatus, setAvStatus]   = useState('aprovado')
  const [avMsg, setAvMsg]         = useState('')
  const [savingAval, setSavingAval] = useState(false)
  const [modoVer, setModoVer] = useState(false)   // modal aberto só para visualizar

  // ── Recados ──
  const [recados, setRecados] = useState<any[]>([])
  const [recebidos, setRecebidos] = useState<any[]>([])
  const [confCount, setConfCount] = useState<Record<string,number>>({})
  const [maqList, setMaqList] = useState<any[]>([])
  const [opList, setOpList] = useState<any[]>([])
  const [modalRec, setModalRec] = useState(false)
  const [rec, setRec] = useState<any>({ destino:'todos', prioridade:'normal' })
  const [savingRec, setSavingRec] = useState(false)

  useEffect(() => { load() }, [periodo])
  useEffect(() => { checarHorimetro(); loadRecados(); loadDestinos() }, [])

  async function loadDestinos() {
    const { data: mq } = await supabase.from('machines').select('id,name').order('name')
    setMaqList(mq||[])
    const { data: ops } = await supabase.from('profiles')
      .select('id,display_name,email,role')
      .in('role',['operator','op_checklist','producao'])
      .order('display_name')
    setOpList(ops||[])
  }

  async function loadRecados() {
    const { data: recs } = await supabase.from('recados').select('*').eq('ativo',true).order('created_at',{ascending:false})
    setRecados((recs||[]).filter((r:any)=>!r.de_operador))        // gestor → operador
    setRecebidos((recs||[]).filter((r:any)=>r.de_operador))        // operador → gestor
    const ids = (recs||[]).map((r:any)=>r.id)
    if (ids.length) {
      const { data: cf } = await supabase.from('recado_confirmacoes').select('recado_id').in('recado_id', ids)
      const cont: Record<string,number> = {}
      ;(cf||[]).forEach((c:any)=>{ cont[c.recado_id]=(cont[c.recado_id]||0)+1 })
      setConfCount(cont)
    } else setConfCount({})
  }

  async function salvarRecado() {
    if (!rec.texto || !rec.texto.trim()) { toast.error('Escreva o recado'); return }
    setSavingRec(true)
    const obj:any = {
      company_id: profile?.company_id,
      titulo: rec.titulo?.trim() || null,
      texto: rec.texto.trim(),
      prioridade: rec.prioridade || 'normal',
      ativo: true,
      created_by: profile?.display_name || profile?.email,
      created_by_id: profile?.id,
      machine_id: null, machine_nome: null, operador_id: null, operador_nome: null,
    }
    if (rec.destino==='maquina' && rec.machine_id) {
      obj.machine_id = rec.machine_id
      obj.machine_nome = maqList.find(m=>m.id===rec.machine_id)?.name || null
    } else if (rec.destino==='operador' && rec.operador_id) {
      obj.operador_id = rec.operador_id
      const o = opList.find(x=>x.id===rec.operador_id)
      obj.operador_nome = o?.display_name || o?.email || null
    }
    const { error } = await supabase.from('recados').insert(obj)
    setSavingRec(false)
    if (error) { toast.error('Erro: '+error.message); return }
    toast.success('Recado enviado 📢')
    setModalRec(false); setRec({ destino:'todos', prioridade:'normal' }); loadRecados()
  }

  async function arquivarRecado(id:string) {
    const ok = await (window.confirm('Arquivar este recado? Ele deixa de aparecer para os operadores.'))
    if (!ok) return
    const { error } = await supabase.from('recados').update({ ativo:false }).eq('id', id)
    if (error) { toast.error('Erro: '+error.message); return }
    loadRecados()
  }

  async function checarHorimetro() {
    const n = await verificarHorimetroGerarOS(profile?.company_id, profile?.display_name || profile?.email)
    if (n>0) toast.success(`${n} OS de manutenção preventiva aberta(s) por horímetro 🔧`)
  }

  function range(): [string,string] {
    if (periodo==='hoje') return [hoje(), hoje()]
    if (periodo==='7d')   return [diasAtras(6), hoje()]
    return [diasAtras(29), hoje()]
  }

  async function load() {
    setLoading(true)
    const [de, ate] = range()
    const { data: pre } = await supabase
      .from('checklist_preenchimentos')
      .select('id,machine_nome,operador_nome,data,turno,created_at,aval_status,aval_mensagem,aval_por_nome,aval_em,reaberto')
      .gte('data', de).lte('data', ate)
      .order('created_at', { ascending:false })
    const lista = (pre || []) as Preench[]

    // contar respostas por preenchimento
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
      lista.forEach(p=>{
        const c = cont[p.id]||{c:0,n:0}
        p.n_conf=c.c; p.n_nao=c.n; p.n_total=c.c+c.n
      })
    }
    setPreench(lista)

    const { data: oc } = await supabase
      .from('checklist_ocorrencias')
      .select('*')
      .gte('data', de).lte('data', ate)
      .order('created_at', { ascending:false })
    setOcorr((oc || []) as Ocorr[])

    await carregarResumoMaquina(de, ate, lista, oc||[])
    setLoading(false)
  }

  // ═══ RESUMO POR MÁQUINA: manutenções, NC, reposição de óleo, trocas de óleo/filtro ═══
  async function carregarResumoMaquina(de: string, ate: string, lista: Preench[], ocList: any[]) {
    try {
      const idsPre = lista.map(p=>p.id)
      // respostas com nível/litros (reposição de óleo) do período
      let respDet: any[] = []
      if (idsPre.length) {
        const { data } = await supabase.from('checklist_respostas')
          .select('preenchimento_id,item_descricao,nivel,litros,reposto,status')
          .in('preenchimento_id', idsPre)
        respDet = data || []
      }
      const preById: Record<string,any> = {}; lista.forEach(p=>preById[p.id]=p)

      // work_orders do período (manutenções) por máquina
      const { data: wos } = await supabase.from('work_orders')
        .select('machine_name,title,type,status,open_date')
        .gte('open_date', de).lte('open_date', ate)

      // reposições/trocas lançadas manualmente no painel (óleo em litros, mangueira, filtro)
      const { data: reposDet } = await supabase.from('checklist_reposicoes')
        .select('machine_nome,tipo,subtipo,litros,quantidade,data')
        .gte('data', de).lte('data', ate)

      // total de litros por tipo de óleo (bloco abaixo da tabela)
      const porOleo: Record<string,number> = {}
      ;(reposDet||[]).forEach((rp:any)=>{
        if (rp.tipo==='oleo') {
          const k = rp.subtipo || 'outro'
          porOleo[k] = (porOleo[k]||0) + (Number(rp.litros)||0)
        }
      })
      setLitrosPorOleo(porOleo)

      // monta o resumo
      const R: Record<string, any> = {}
      const get = (nome:string) => (R[nome] = R[nome] || { nome, checklists:0, nc:0, ocorr:0, litrosOleo:0, porOleo:{} as Record<string,number>, reposicoes:0, manut:0, trocaOleoFiltro:0, mangueira:0 })
      const addOleo = (r:any, sub:string, litros:number)=>{ const k=sub||'outro'; r.porOleo[k]=(r.porOleo[k]||0)+litros }

      // checklists + NC por máquina
      lista.forEach(p=>{ const r=get(p.machine_nome||'—'); r.checklists++; r.nc += (p.n_nao||0) })
      // ocorrências por máquina
      ;(ocList||[]).forEach((o:any)=>{ get(o.machine_nome||'—').ocorr++ })
      // reposição de óleo (respostas com litros / reposto)
      respDet.forEach((rd:any)=>{
        const pre = preById[rd.preenchimento_id]; if(!pre) return
        const r = get(pre.machine_nome||'—')
        const lit = Number(rd.litros)||0
        if (lit>0) { r.litrosOleo += lit; r.reposicoes++; addOleo(r,'outro',lit) }  // resposta de checklist não tem subtipo
      })
      // manutenções e trocas de óleo/filtro por máquina (work_orders)
      ;(wos||[]).forEach((w:any)=>{
        const r = get(w.machine_name||'—'); r.manut++
        const t = `${w.title||''}`.toLowerCase()
        if (t.includes('óleo')||t.includes('oleo')||t.includes('filtro')) r.trocaOleoFiltro++
      })
      // reposições/trocas manuais lançadas no painel
      ;(reposDet||[]).forEach((rp:any)=>{
        const r = get(rp.machine_nome||'—')
        const qt = Number(rp.quantidade)||1
        if (rp.tipo==='oleo')      { const l=Number(rp.litros)||0; if(l>0){ r.litrosOleo+=l; r.reposicoes++; addOleo(r, rp.subtipo||'outro', l) } }
        else if (rp.tipo==='mangueira') { r.mangueira += qt }
        else if (rp.tipo==='filtro')    { r.trocaOleoFiltro += qt }
        // óleo que também troca filtro já conta em óleo; 'outro' não entra em coluna específica
      })

      const arr = Object.values(R).sort((a:any,b:any)=> (b.nc+b.ocorr+b.manut) - (a.nc+a.ocorr+a.manut))
      setResumoMaq(arr)
    } catch (e:any) { console.warn('carregarResumoMaquina:', e?.message) }
  }

  // registra reposição/troca (óleo em litros, mangueira, filtro) para a máquina
  async function salvarReposicao() {
    if (!repos.machine_id) { toast.error('Selecione a máquina'); return }
    if (repos.tipo==='oleo' && !repos.subtipo) { toast.error('Selecione o tipo de óleo'); return }
    if (repos.tipo==='oleo' && !(Number(repos.litros)>0)) { toast.error('Informe os litros'); return }
    setSavingRepos(true)
    const maq = maqList.find((m:any)=>m.id===repos.machine_id)
    const { error } = await supabase.from('checklist_reposicoes').insert({
      company_id: profile?.company_id || null,
      machine_id: repos.machine_id,
      machine_nome: maq?.name || '—',
      tipo: repos.tipo,
      subtipo: repos.tipo==='oleo' ? (repos.subtipo||null) : null,
      litros: repos.tipo==='oleo' ? Number(repos.litros)||0 : null,
      quantidade: (repos.tipo==='mangueira'||repos.tipo==='filtro') ? (Number(repos.quantidade)||1) : 1,
      observacao: repos.observacao || null,
      data: repos.data || new Date().toISOString().slice(0,10),
      registrado_por: profile?.id || null,
      registrado_nome: profile?.display_name || profile?.email || null,
    })
    setSavingRepos(false)
    if (error) { toast.error('Erro: '+error.message); return }
    toast.success('Reposição registrada')
    setModalRepos(false); setRepos({ tipo:'oleo', quantidade:1 })
    load()  // recarrega o resumo por máquina
  }

  async function resolver(id: string, atual: boolean) {
    const { error } = await supabase.from('checklist_ocorrencias').update({ resolvido: !atual }).eq('id', id)
    if (error) { toast.error('Erro: '+error.message); return }
    setOcorr(ocorr.map(o=> o.id===id ? { ...o, resolvido: !atual } : o))
  }

  async function carregarRespostas(p: Preench) {
    const { data } = await supabase
      .from('checklist_respostas')
      .select('item_descricao,status,procedimento')
      .eq('preenchimento_id', p.id)
    setDetResp((data || []) as RespDet[])
  }

  async function abrirAval(p: Preench) {
    setModoVer(false)
    setModalAval(p)
    setAvStatus(p.aval_status || 'aprovado')
    setAvMsg(p.aval_mensagem || '')
    carregarRespostas(p)
  }

  async function abrirVer(p: Preench) {
    setModoVer(true)
    setModalAval(p)
    carregarRespostas(p)
  }

  async function reabrir(p: Preench) {
    const motivo = window.prompt('Reabrir para o operador corrigir. Motivo (opcional):')
    if (motivo === null) return   // cancelou
    const patch = { reaberto: true, reaberto_motivo: motivo.trim() || null, reaberto_em: new Date().toISOString() }
    const { error } = await supabase.from('checklist_preenchimentos').update(patch).eq('id', p.id)
    if (error) { toast.error('Erro: '+error.message); return }
    setPreench(preench.map(x=> x.id===p.id ? { ...x, reaberto: true } : x))
    toast.success('Checklist reaberto para o operador corrigir ↩')
  }

  async function salvarAval() {
    if (!modalAval) return
    setSavingAval(true)
    try {
      const patch = {
        aval_status: avStatus,
        aval_mensagem: avMsg.trim() || null,
        aval_por_id: profile?.id,
        aval_por_nome: profile?.display_name || profile?.email,
        aval_em: new Date().toISOString(),
      }
      const { error } = await supabase.from('checklist_preenchimentos').update(patch).eq('id', modalAval.id)
      if (error) throw error
      setPreench(preench.map(x=> x.id===modalAval.id ? { ...x, ...patch } : x))
      toast.success('Avaliação salva')
      setModalAval(null)
    } catch (e:any) {
      toast.error('Erro: ' + (e.message||e))
    } finally {
      setSavingAval(false)
    }
  }

  const totalPreench = preench.length
  const totalNaoConf = preench.reduce((s,p)=>s+(p.n_nao||0),0)
  const ocorrAbertas = ocorr.filter(o=>!o.resolvido)

  if (loading) return <div style={{padding:'20px',color:'var(--t3)'}}>Carregando…</div>

  return (
    <div>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'10px',marginBottom:'16px'}}>
        <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)'}}>Dashboard de Checklists</div>
        <div style={{display:'flex',gap:'6px',alignItems:'center',flexWrap:'wrap'}}>
          <button onClick={()=>{ setRec({ destino:'todos', prioridade:'normal' }); setModalRec(true) }}
            style={{padding:'6px 14px',borderRadius:'20px',border:'none',cursor:'pointer',fontSize:'12px',fontWeight:800,background:'var(--ac)',color:'#fff'}}>
            📢 Novo recado
          </button>
          {[['hoje','Hoje'],['7d','7 dias'],['30d','30 dias']].map(([v,l])=>(
            <button key={v} onClick={()=>setPeriodo(v)}
              style={{padding:'6px 14px',borderRadius:'20px',border:'1px solid var(--bd)',cursor:'pointer',fontSize:'12px',fontWeight:600,
                background: periodo===v?'var(--ac)':'transparent', color: periodo===v?'#fff':'var(--t3)'}}>{l}</button>
          ))}
        </div>
      </div>

      {/* ── RESUMO POR MÁQUINA (controle de problemas e manutenção) ── */}
      {resumoMaq.length>0 && (
        <div style={{marginBottom:'22px'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'8px',flexWrap:'wrap',marginBottom:'4px'}}>
            <div style={{fontWeight:700,fontSize:'14px',color:'var(--t1)'}}>🔧 Resumo por máquina — no período</div>
            <Btn size="sm" variant="primary" onClick={()=>{ setRepos({ tipo:'oleo', quantidade:1, data:new Date().toISOString().slice(0,10) }); setModalRepos(true) }}>➕ Registrar reposição/troca</Btn>
          </div>
          <div style={{fontSize:'11px',color:'var(--t3)',marginBottom:'10px'}}>Não conformidades, ocorrências, litros de óleo repostos, trocas de mangueira e de óleo/filtro por máquina.</div>
          <div style={{overflowX:'auto'}}>
            <table style={{width:'100%',borderCollapse:'collapse',minWidth:'640px',fontSize:'12px'}}>
              <thead>
                <tr style={{background:'var(--s1)'}}>
                  {['Máquina','Checklists','Não conf.','Ocorrências','Repos. óleo','Litros óleo','Mangueiras','Manutenções','Óleo/Filtro'].map((h,i)=>(
                    <th key={i} style={{textAlign:i===0?'left':'center',padding:'8px 10px',fontSize:'10px',textTransform:'uppercase',letterSpacing:'.5px',color:'var(--t3)',borderBottom:'2px solid var(--bd)',whiteSpace:'nowrap'}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {resumoMaq.map((m:any,i:number)=>{
                  const problema = (m.nc+m.ocorr)>0
                  return (
                    <tr key={i} style={{borderBottom:'1px solid var(--bd)',background: problema?'rgba(239,68,68,.04)':'transparent'}}>
                      <td style={{padding:'8px 10px',fontWeight:700,color:'var(--t1)'}}>{m.nome}</td>
                      <td style={{textAlign:'center',color:'var(--t2)'}}>{m.checklists}</td>
                      <td style={{textAlign:'center',fontWeight:800,color:m.nc>0?'#ef4444':'var(--t3)'}}>{m.nc||'—'}</td>
                      <td style={{textAlign:'center',fontWeight:800,color:m.ocorr>0?'#f59e0b':'var(--t3)'}}>{m.ocorr||'—'}</td>
                      <td style={{textAlign:'center',color:'var(--t2)'}}>{m.reposicoes||'—'}</td>
                      <td style={{textAlign:'center',fontWeight:700,color:m.litrosOleo>0?'#3b82f6':'var(--t3)'}}>
                        {m.litrosOleo>0 ? (()=>{
                          const SHORT:Record<string,string>={'15w40':'15W40','hidraulico68':'Hidr.68','dot4':'DOT4','torque10w30':'Torque','outro':'Outro'}
                          const ORD=['15w40','hidraulico68','dot4','torque10w30','outro']
                          const linhas=ORD.filter(k=>(m.porOleo?.[k]||0)>0)
                          return (
                            <div style={{display:'flex',flexDirection:'column',gap:'1px',lineHeight:1.25}}>
                              {linhas.map(k=>(
                                <span key={k} style={{fontSize:'11px',whiteSpace:'nowrap'}}>
                                  <span style={{color:'var(--t3)',fontWeight:600}}>{SHORT[k]}</span> {m.porOleo[k].toFixed(1)}L
                                </span>
                              ))}
                              {linhas.length>1 && <span style={{fontSize:'10px',color:'var(--t3)',borderTop:'1px solid var(--bd)',marginTop:'2px',paddingTop:'1px'}}>Total {m.litrosOleo.toFixed(1)} L</span>}
                            </div>
                          )
                        })() : '—'}
                      </td>
                      <td style={{textAlign:'center',fontWeight:700,color:m.mangueira>0?'#e8822c':'var(--t3)'}}>{m.mangueira||'—'}</td>
                      <td style={{textAlign:'center',fontWeight:700,color:m.manut>0?'#a78bfa':'var(--t3)'}}>{m.manut||'—'}</td>
                      <td style={{textAlign:'center',fontWeight:700,color:m.trocaOleoFiltro>0?'#22c55e':'var(--t3)'}}>{m.trocaOleoFiltro||'—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* ── Litros repostos por tipo de óleo (no período) ── */}
          {(() => {
            const LBL: Record<string,string> = { '15w40':'🛢️ Motor 15W40', 'hidraulico68':'🛢️ Hidráulico 68', 'dot4':'🛢️ Freio DOT4', 'torque10w30':'🛢️ Torque 10W30', 'outro':'🛢️ Outro' }
            const ORD = ['15w40','hidraulico68','dot4','torque10w30','outro']
            const itens = ORD.filter(k=> (litrosPorOleo[k]||0) > 0)
            const totalGeral = Object.values(litrosPorOleo).reduce((s,v)=>s+v,0)
            if (!itens.length) return null
            return (
              <div style={{marginTop:'14px'}}>
                <div style={{fontSize:'11px',fontWeight:800,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'8px'}}>Litros de óleo repostos no período — por tipo</div>
                <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:'8px'}}>
                  {itens.map(k=>(
                    <div key={k} style={{padding:'10px 12px',borderRadius:'12px',background:'var(--s1)',border:'1px solid var(--bd)'}}>
                      <div style={{fontSize:'11px',color:'var(--t3)',fontWeight:700}}>{LBL[k]}</div>
                      <div style={{fontSize:'18px',fontWeight:800,color:'#3b82f6',marginTop:'2px'}}>{litrosPorOleo[k].toFixed(1)} L</div>
                    </div>
                  ))}
                  <div style={{padding:'10px 12px',borderRadius:'12px',background:'rgba(59,130,246,.08)',border:'1px solid #3b82f6'}}>
                    <div style={{fontSize:'11px',color:'var(--t3)',fontWeight:700}}>TOTAL</div>
                    <div style={{fontSize:'18px',fontWeight:800,color:'#3b82f6',marginTop:'2px'}}>{totalGeral.toFixed(1)} L</div>
                  </div>
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* ── Recados recebidos dos operadores ── */}
      {recebidos.length>0 && (
        <div style={{marginBottom:'22px'}}>
          <div style={{fontWeight:700,fontSize:'14px',color:'var(--t1)',marginBottom:'10px'}}>📥 Recados dos operadores ({recebidos.length})</div>
          <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
            {recebidos.map(r=>(
              <div key={r.id} style={{position:'relative',overflow:'hidden',padding:'11px 13px',borderRadius:'12px',border:'1px solid #38bdf8',background:'var(--bg2)'}}>
                <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:'#38bdf8'}} />
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'10px',flexWrap:'wrap'}}>
                  <div style={{flex:1,minWidth:'200px'}}>
                    <div style={{fontSize:'13px',color:'var(--t1)',lineHeight:1.35,whiteSpace:'pre-wrap'}}>{r.texto}</div>
                    <div style={{fontSize:'10px',color:'var(--t3)',marginTop:'5px'}}>
                      👤 {r.operador_nome||r.created_by||'—'} · {new Date(r.created_at).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
                    </div>
                  </div>
                  <button onClick={()=>arquivarRecado(r.id)}
                    style={{border:'1px solid var(--bd)',background:'transparent',borderRadius:'8px',padding:'4px 10px',fontSize:'11px',color:'var(--t3)',cursor:'pointer',whiteSpace:'nowrap'}}>Arquivar</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Recados ativos ── */}
      {recados.length>0 && (
        <div style={{marginBottom:'22px'}}>
          <div style={{fontWeight:700,fontSize:'14px',color:'var(--t1)',marginBottom:'10px'}}>📢 Recados ativos (enviados aos operadores)</div>
          <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
            {recados.map(r=>{
              const alta = r.prioridade==='alta'; const cor = alta?'#ef4444':'var(--ac)'
              const destino = r.machine_nome ? `🛠️ ${r.machine_nome}` : (r.operador_nome ? `👤 ${r.operador_nome}` : '📣 Todos')
              return (
                <div key={r.id} style={{position:'relative',overflow:'hidden',padding:'11px 13px',borderRadius:'12px',border:`1px solid ${cor}`,background:'var(--bg2)'}}>
                  <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:cor}} />
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'10px',flexWrap:'wrap'}}>
                    <div style={{flex:1,minWidth:'200px'}}>
                      {r.titulo && <div style={{fontSize:'13px',fontWeight:800,color:'var(--t1)',marginBottom:'2px'}}>{alta?'🔴 ':''}{r.titulo}</div>}
                      <div style={{fontSize:'13px',color:'var(--t1)',lineHeight:1.35,whiteSpace:'pre-wrap'}}>{r.texto}</div>
                      <div style={{fontSize:'10px',color:'var(--t3)',marginTop:'5px'}}>
                        {destino} · {r.created_by||'—'} · {new Date(r.created_at).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
                      </div>
                    </div>
                    <div style={{display:'flex',flexDirection:'column',alignItems:'flex-end',gap:'6px'}}>
                      <span style={{fontSize:'11px',fontWeight:800,color:'#16a34a',background:'#16a34a18',borderRadius:'8px',padding:'3px 9px',whiteSpace:'nowrap'}}>
                        ✓ {confCount[r.id]||0} viram
                      </span>
                      <button onClick={()=>arquivarRecado(r.id)}
                        style={{border:'1px solid var(--bd)',background:'transparent',borderRadius:'8px',padding:'4px 10px',fontSize:'11px',color:'var(--t3)',cursor:'pointer'}}>Arquivar</button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:'12px',marginBottom:'20px'}}>
        <Painel titulo="Checklists" valor={totalPreench} cor="#0d9488" />
        <Painel titulo="Itens não conformes" valor={totalNaoConf} cor={totalNaoConf>0?'#f59e0b':'#10b981'} />
        <Painel titulo="Ocorrências abertas" valor={ocorrAbertas.length} cor={ocorrAbertas.length>0?'#ef4444':'#10b981'} />
      </div>

      {/* Ocorrências em aberto */}
      {ocorrAbertas.length>0 && (
        <div style={{marginBottom:'24px'}}>
          <div style={{fontWeight:700,fontSize:'14px',color:'var(--t1)',marginBottom:'10px'}}>⚠️ Ocorrências em aberto</div>
          <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
            {ocorrAbertas.map(o=>{
              const g = GRAV[o.gravidade]||GRAV.media
              return (
                <div key={o.id} style={{padding:'12px',borderRadius:'12px',border:'1px solid',borderColor:g.cor,background:'var(--bg2)'}}>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'10px',flexWrap:'wrap'}}>
                    <div style={{flex:1,minWidth:'200px'}}>
                      <div style={{display:'flex',gap:'8px',alignItems:'center',marginBottom:'4px'}}>
                        <span style={{fontSize:'11px',fontWeight:800,color:g.cor,border:`1px solid ${g.cor}`,borderRadius:'6px',padding:'1px 7px'}}>{g.lbl}</span>
                        <span style={{fontWeight:700,fontSize:'13px',color:'var(--t1)'}}>{o.machine_nome}</span>
                        <span style={{fontSize:'11px',color:'var(--t3)'}}>{fmtData(o.data)}</span>
                      </div>
                      <div style={{fontSize:'13px',color:'var(--t1)',marginBottom:'4px'}}>{o.descricao}</div>
                      <div style={{fontSize:'11px',color:'var(--t3)'}}>
                        Operador: {o.operador_nome}{o.avisado_quem?` · Avisado: ${o.avisado_quem}`:''}
                      </div>
                    </div>
                    <button onClick={()=>resolver(o.id,o.resolvido)}
                      style={{border:'1px solid #10b981',background:'transparent',color:'#10b981',borderRadius:'8px',padding:'6px 12px',cursor:'pointer',fontSize:'12px',fontWeight:600,whiteSpace:'nowrap'}}>
                      ✓ Resolver
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Preenchimentos */}
      <div style={{fontWeight:700,fontSize:'14px',color:'var(--t1)',marginBottom:'10px'}}>Checklists preenchidos</div>
      {preench.length===0 ? (
        <Empty icon="📋" text="Nenhum checklist no período." />
      ) : (
        <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',overflow:'hidden'}}>
          <div style={{display:'grid',gridTemplateColumns:'1.3fr 1.2fr .8fr .5fr .5fr 1fr',gap:'8px',padding:'10px 14px',borderBottom:'1px solid var(--bd)',fontSize:'11px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
            <span>Máquina</span><span>Operador</span><span>Data/Hora</span><span style={{textAlign:'center'}}>Conf.</span><span style={{textAlign:'center'}}>N.C.</span><span style={{textAlign:'center'}}>Avaliação</span>
          </div>
          {preench.map(p=>{
            const av = p.aval_status ? AVAL[p.aval_status] : null
            return (
            <div key={p.id} style={{display:'grid',gridTemplateColumns:'1.3fr 1.2fr .8fr .5fr .5fr 1fr',gap:'8px',padding:'10px 14px',borderBottom:'1px solid var(--bd)',fontSize:'13px',alignItems:'center'}}>
              <span style={{fontWeight:600,color:'var(--t1)'}}>{p.machine_nome}{p.turno?` · ${p.turno}`:''}</span>
              <span style={{color:'var(--t2,var(--t1))'}}>{p.operador_nome}</span>
              <span style={{fontSize:'12px',color:'var(--t3)'}}>{fmtData(p.data)} {fmtHora(p.created_at)}</span>
              <span style={{textAlign:'center',color:'#10b981',fontWeight:700}}>{p.n_conf||0}</span>
              <span style={{textAlign:'center',color:(p.n_nao||0)>0?'#ef4444':'var(--t3)',fontWeight:700}}>{p.n_nao||0}</span>
              <div style={{display:'flex',gap:'5px',justifyContent:'center',flexWrap:'wrap'}}>
                <button onClick={()=>abrirVer(p)} title="Ver checklist"
                  style={{border:'1px solid var(--bd)',background:'transparent',color:'var(--t2,var(--t1))',borderRadius:'8px',padding:'4px 8px',cursor:'pointer',fontSize:'11px',fontWeight:600}}>
                  👁 Ver
                </button>
                {av ? (
                  <button onClick={()=>abrirAval(p)} title={p.aval_mensagem||''}
                    style={{border:`1px solid ${av.cor}`,background:'transparent',color:av.cor,borderRadius:'8px',padding:'4px 8px',cursor:'pointer',fontSize:'11px',fontWeight:700}}>
                    {av.lbl}
                  </button>
                ) : (
                  <button onClick={()=>abrirAval(p)}
                    style={{border:'1px solid var(--ac)',background:'transparent',color:'var(--ac)',borderRadius:'8px',padding:'4px 10px',cursor:'pointer',fontSize:'11px',fontWeight:600}}>
                    Avaliar
                  </button>
                )}
                {p.reaberto ? (
                  <span style={{fontSize:'10px',color:'#f59e0b',fontWeight:700,alignSelf:'center'}}>↩ reaberto</span>
                ) : (
                  <button onClick={()=>reabrir(p)} title="Devolver ao operador para corrigir"
                    style={{border:'1px solid #f59e0b',background:'transparent',color:'#f59e0b',borderRadius:'8px',padding:'4px 8px',cursor:'pointer',fontSize:'11px',fontWeight:600}}>
                    ↩ Reabrir
                  </button>
                )}
              </div>
            </div>
          )})}
        </div>
      )}

      {/* Modal de avaliação do supervisor */}
      <Modal open={!!modalAval} onClose={()=>setModalAval(null)}
        title={modalAval ? `${modoVer?'Checklist':'Avaliar checklist'} — ${modalAval.machine_nome}` : ''}
        footer={
          modoVer ? (
            <div style={{display:'flex',justifyContent:'space-between',gap:'10px'}}>
              <Btn onClick={()=>{ if(modalAval) reabrir(modalAval); setModalAval(null) }}>↩ Reabrir p/ operador</Btn>
              <div style={{display:'flex',gap:'10px'}}>
                <Btn onClick={()=>window.print()}>🖨️ Imprimir</Btn>
                <Btn variant="primary" onClick={()=>setModalAval(null)}>Fechar</Btn>
              </div>
            </div>
          ) : (
            <div style={{display:'flex',justifyContent:'flex-end',gap:'10px'}}>
              <Btn onClick={()=>setModalAval(null)}>Cancelar</Btn>
              <Btn variant="primary" onClick={salvarAval} disabled={savingAval}>{savingAval?'Salvando…':'💾 Salvar avaliação'}</Btn>
            </div>
          )
        }>
        {modalAval && (
          <div>
            <div style={{fontSize:'12px',color:'var(--t3)',marginBottom:'12px'}}>
              Operador: <b style={{color:'var(--t1)'}}>{modalAval.operador_nome}</b> · {fmtData(modalAval.data)} {fmtHora(modalAval.created_at)}
            </div>

            {/* Respostas do operador */}
            <div style={{maxHeight:'34vh',overflowY:'auto',marginBottom:'16px',display:'flex',flexDirection:'column',gap:'6px'}}>
              {detResp.length===0 ? (
                <div style={{fontSize:'12px',color:'var(--t3)'}}>Sem itens respondidos.</div>
              ) : detResp.map((r,i)=>(
                <div key={i} style={{padding:'8px 10px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)'}}>
                  <div style={{display:'flex',justifyContent:'space-between',gap:'8px'}}>
                    <span style={{fontSize:'13px',color:'var(--t1)'}}>{r.item_descricao}</span>
                    <span style={{fontSize:'12px',fontWeight:700,whiteSpace:'nowrap',color: r.status==='conforme'?'#16a34a':'#ef4444'}}>
                      {r.status==='conforme'?'✅':'❌'}
                    </span>
                  </div>
                  {r.status!=='conforme' && r.procedimento && (
                    <div style={{fontSize:'12px',color:'var(--t3)',marginTop:'3px'}}>↳ {r.procedimento}</div>
                  )}
                </div>
              ))}
            </div>

            {/* Avaliação do supervisor — só no modo avaliar */}
            {!modoVer && (
              <>
                <div style={{fontWeight:700,fontSize:'13px',color:'var(--t1)',marginBottom:'8px'}}>Sua avaliação</div>
                <div style={{display:'flex',gap:'8px',marginBottom:'12px',flexWrap:'wrap'}}>
                  {Object.entries(AVAL).map(([k,v])=>(
                    <button key={k} onClick={()=>setAvStatus(k)}
                      style={{padding:'7px 14px',borderRadius:'10px',border:'1px solid',cursor:'pointer',fontSize:'13px',fontWeight:700,
                        borderColor: avStatus===k?v.cor:'var(--bd)',
                        background: avStatus===k?v.cor:'transparent',
                        color: avStatus===k?'#fff':'var(--t3)'}}>{v.lbl}</button>
                  ))}
                </div>
                <textarea value={avMsg} onChange={e=>setAvMsg(e.target.value)} rows={3}
                  placeholder="Mensagem / orientação ao operador (opcional)"
                  style={{width:'100%',padding:'10px 12px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px',resize:'vertical'}} />
              </>
            )}

            {/* No modo ver, mostra a avaliação existente (se houver) */}
            {modoVer && modalAval.aval_status && (
              <div style={{padding:'10px 12px',borderRadius:'10px',border:'1px solid var(--bd)',background:'var(--bg)',fontSize:'12px',color:'var(--t1)'}}>
                <b>Avaliação:</b> {(AVAL as any)[modalAval.aval_status]?.lbl || modalAval.aval_status}
                {modalAval.aval_mensagem ? ` — ${modalAval.aval_mensagem}` : ''}
              </div>
            )}

            {modalAval.aval_em && !modoVer && (
              <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'8px'}}>
                Última avaliação por {modalAval.aval_por_nome} em {fmtData((modalAval.aval_em||'').slice(0,10))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal — Novo recado */}
      <Modal open={modalRec} onClose={()=>setModalRec(false)} title="📢 Novo recado para operadores"
        footer={
          <div style={{display:'flex',justifyContent:'flex-end',gap:'10px'}}>
            <Btn onClick={()=>setModalRec(false)}>Cancelar</Btn>
            <Btn variant="primary" onClick={salvarRecado} disabled={savingRec}>{savingRec?'Enviando…':'📢 Enviar recado'}</Btn>
          </div>
        }>
        {(() => {
          const lbl:any = {fontSize:'11px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',display:'block',marginBottom:'5px',marginTop:'12px'}
          const inp:any = {width:'100%',padding:'10px 12px',borderRadius:'10px',border:'1px solid var(--bd)',background:'var(--bg2)',color:'var(--t1)',fontSize:'14px'}
          return (
            <div>
              <label style={{...lbl,marginTop:0}}>Título (opcional)</label>
              <input style={inp} value={rec.titulo||''} onChange={e=>setRec((x:any)=>({...x,titulo:e.target.value}))} placeholder="Ex: Parada programada amanhã" />

              <label style={lbl}>Recado *</label>
              <textarea style={{...inp,minHeight:'90px',resize:'vertical'}} value={rec.texto||''} onChange={e=>setRec((x:any)=>({...x,texto:e.target.value}))} placeholder="Escreva o recado para o(s) operador(es)…" />

              <label style={lbl}>Enviar para</label>
              <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
                {[['todos','📣 Todos'],['maquina','🛠️ Máquina'],['operador','👤 Operador']].map(([v,l])=>(
                  <button key={v} onClick={()=>setRec((x:any)=>({...x,destino:v,machine_id:undefined,operador_id:undefined}))}
                    style={{padding:'8px 14px',borderRadius:'10px',border:'1px solid var(--bd)',cursor:'pointer',fontSize:'13px',fontWeight:700,
                      background: rec.destino===v?'var(--ac)':'transparent', color: rec.destino===v?'#fff':'var(--t3)'}}>{l}</button>
                ))}
              </div>

              {rec.destino==='maquina' && (
                <>
                  <label style={lbl}>Máquina</label>
                  <select style={inp} value={rec.machine_id||''} onChange={e=>setRec((x:any)=>({...x,machine_id:e.target.value}))}>
                    <option value="">Selecione…</option>
                    {maqList.map((m:any)=><option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <div style={{fontSize:'10.5px',color:'var(--t3)',marginTop:'4px'}}>Todos os operadores liberados nessa máquina verão o recado.</div>
                </>
              )}
              {rec.destino==='operador' && (
                <>
                  <label style={lbl}>Operador</label>
                  <select style={inp} value={rec.operador_id||''} onChange={e=>setRec((x:any)=>({...x,operador_id:e.target.value}))}>
                    <option value="">Selecione…</option>
                    {opList.map((o:any)=><option key={o.id} value={o.id}>{o.display_name||o.email}</option>)}
                  </select>
                </>
              )}

              <label style={lbl}>Prioridade</label>
              <div style={{display:'flex',gap:'6px'}}>
                {[['normal','Normal'],['alta','🔴 Alta']].map(([v,l])=>(
                  <button key={v} onClick={()=>setRec((x:any)=>({...x,prioridade:v}))}
                    style={{padding:'8px 14px',borderRadius:'10px',border:'1px solid var(--bd)',cursor:'pointer',fontSize:'13px',fontWeight:700,
                      background: rec.prioridade===v?(v==='alta'?'#ef4444':'var(--ac)'):'transparent', color: rec.prioridade===v?'#fff':'var(--t3)'}}>{l}</button>
                ))}
              </div>
            </div>
          )
        })()}
      </Modal>

      {/* ── Modal: registrar reposição / troca (óleo, mangueira, filtro) ── */}
      <Modal open={modalRepos} onClose={()=>setModalRepos(false)} title="🔧 Registrar reposição / troca">
        <div style={{display:'flex',flexDirection:'column',gap:'12px'}}>
          <div>
            <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Máquina</label>
            <select value={repos.machine_id||''} onChange={e=>setRepos((r:any)=>({...r,machine_id:e.target.value}))}
              style={{width:'100%',padding:'10px',borderRadius:'10px',background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'13px'}}>
              <option value="">Selecione…</option>
              {maqList.map((m:any)=><option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Tipo</label>
            <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
              {([['oleo','🛢️ Óleo'],['mangueira','🧵 Mangueira'],['filtro','🧰 Filtro'],['outro','🔩 Outro']] as const).map(([v,l])=>(
                <button key={v} onClick={()=>setRepos((r:any)=>({...r,tipo:v}))}
                  style={{flex:'1 0 auto',padding:'8px 10px',borderRadius:'10px',fontSize:'12px',fontWeight:700,cursor:'pointer',
                    background:repos.tipo===v?'var(--ac)':'transparent',color:repos.tipo===v?'#fff':'var(--t2)',border:`1px solid ${repos.tipo===v?'var(--ac)':'var(--bd)'}`}}>{l}</button>
              ))}
            </div>
          </div>
          {repos.tipo==='oleo' ? (
            <>
            <div>
              <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Tipo de óleo</label>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'6px'}}>
                {([['15w40','Motor 15W40'],['hidraulico68','Hidráulico 68'],['dot4','Freio DOT4'],['torque10w30','Torque 10W30']] as const).map(([v,l])=>(
                  <button key={v} onClick={()=>setRepos((r:any)=>({...r,subtipo:v}))}
                    style={{padding:'8px',borderRadius:'8px',fontSize:'12px',fontWeight:700,cursor:'pointer',
                      background:repos.subtipo===v?'#3b82f6':'transparent',color:repos.subtipo===v?'#fff':'var(--t2)',border:`1px solid ${repos.subtipo===v?'#3b82f6':'var(--bd)'}`}}>{l}</button>
                ))}
              </div>
            </div>
            <div>
              <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Litros repostos</label>
              <input type="number" inputMode="decimal" step="0.1" value={repos.litros||''} onChange={e=>setRepos((r:any)=>({...r,litros:e.target.value}))}
                placeholder="Ex.: 12,5" style={{width:'100%',padding:'10px',borderRadius:'10px',background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'13px'}}/>
            </div>
            </>
          ) : (repos.tipo==='mangueira'||repos.tipo==='filtro') ? (
            <div>
              <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Quantidade (peças)</label>
              <input type="number" inputMode="numeric" step="1" min="1" value={repos.quantidade||1} onChange={e=>setRepos((r:any)=>({...r,quantidade:e.target.value}))}
                style={{width:'100%',padding:'10px',borderRadius:'10px',background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'13px'}}/>
            </div>
          ) : null}
          <div>
            <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Data</label>
            <input type="date" value={repos.data||''} onChange={e=>setRepos((r:any)=>({...r,data:e.target.value}))}
              style={{width:'100%',padding:'10px',borderRadius:'10px',background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'13px'}}/>
          </div>
          <div>
            <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Observação (opcional)</label>
            <input value={repos.observacao||''} onChange={e=>setRepos((r:any)=>({...r,observacao:e.target.value}))}
              placeholder="Ex.: mangueira hidráulica do braço" style={{width:'100%',padding:'10px',borderRadius:'10px',background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'13px'}}/>
          </div>
          <Btn variant="primary" onClick={salvarReposicao} disabled={savingRepos}>{savingRepos?'Salvando…':'Registrar'}</Btn>
        </div>
      </Modal>
    </div>
  )
}
