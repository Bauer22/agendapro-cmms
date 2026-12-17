'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Btn, Empty } from '@/components/ui'
import toast from 'react-hot-toast'
import type { Machine, UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

interface Item { id: string; item: string; tipo_resposta?: string }

// rótulos dos botões por tipo. status interno é sempre conforme/nao_conforme (positivo/negativo)
const ROTULOS: Record<string,{ok:string;nok:string}> = {
  conforme: { ok:'✅ Conforme', nok:'❌ Não conf.' },
  simnao:   { ok:'✅ Sim',      nok:'❌ Não' },
  oknok:    { ok:'✅ OK',       nok:'❌ Não OK' },
}

const AVAL_LBL: Record<string,{cor:string;lbl:string;icon:string}> = {
  aprovado:  { cor:'#16a34a', lbl:'Aprovado',      icon:'✅' },
  ressalvas: { cor:'#f59e0b', lbl:'Com ressalvas', icon:'⚠️' },
  reprovado: { cor:'#ef4444', lbl:'Reprovado',     icon:'❌' },
}
interface Resp { item_id: string; item_descricao: string; status: 'conforme'|'nao_conforme'|null; procedimento: string;
  tipo?: string; nivel?: string; litros?: string; reposto?: boolean|null; resolvido?: boolean|null }
interface Ocorrencia { descricao: string; avisado_quem: string; gravidade: string }

const hoje = () => new Date().toISOString().slice(0,10)

export default function ChecklistFillPage({ profile, can }: Props) {
  const [machines, setMachines] = useState<Machine[]>([])
  const [selMaq, setSelMaq]     = useState<Machine|null>(null)
  const [itens, setItens]       = useState<Item[]>([])
  const [resp, setResp]         = useState<Record<string, Resp>>({})
  const [ocorr, setOcorr]       = useState<Ocorrencia[]>([])
  const [turno, setTurno]       = useState('')
  const [obs, setObs]           = useState('')
  const [horaMaquina, setHoraMaquina] = useState('')        // horímetro informado pelo operador
  const [maqsHorimetro, setMaqsHorimetro] = useState<Set<string>>(new Set())  // máquinas que usam horímetro
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [jaFeito, setJaFeito]   = useState<{id:string;hora:string}[]>([])
  const [editandoId, setEditandoId] = useState<string|null>(null)   // preenchimento reaberto p/ corrigir
  const [avalRecentes, setAvalRecentes] = useState<{status:string;mensagem:string|null;por:string|null;data:string}[]>([])
  const [recados, setRecados] = useState<any[]>([])
  const [confirmando, setConfirmando] = useState<string|null>(null)
  const [meuRecado, setMeuRecado] = useState('')
  const [modalRepos, setModalRepos] = useState(false)
  const [repos, setRepos] = useState<any>({ tipo:'oleo', quantidade:1 })
  const [savingRepos, setSavingRepos] = useState(false)
  const [enviandoRec, setEnviandoRec] = useState(false)
  const [meusEnviados, setMeusEnviados] = useState<any[]>([])
  const [online, setOnline] = useState(typeof navigator!=='undefined' ? navigator.onLine : true)
  const [pendentes, setPendentes] = useState<any[]>([])
  const [sincronizando, setSincronizando] = useState(false)

  const FILA_KEY = 'checklist_offline_v1'
  function lerFila(): any[] { try { return JSON.parse(localStorage.getItem(FILA_KEY)||'[]') } catch { return [] } }
  function gravarFila(arr:any[]) { try { localStorage.setItem(FILA_KEY, JSON.stringify(arr)) } catch {} ; setPendentes(arr) }

  // Operadores NUNCA são gestor aqui — veem só as máquinas liberadas em operador_maquinas.
  // Só cargos de gestão explícitos veem todas as máquinas.
  const role = String(profile?.role || '')
  const ehOperador = role==='op_checklist' || role==='operator' || role==='producao'
  const isGestor = !ehOperador && (role==='superadmin' || role==='admin' || role==='gerente' || role==='supervisor')

  // Só carrega depois que o perfil (role + id) estiver disponível
  useEffect(() => { if (profile?.id || isGestor) load() }, [profile?.id, isGestor])

  // Monitora conexão e sincroniza a fila offline quando a rede volta
  useEffect(() => {
    setPendentes(lerFila())
    const goOnline = () => { setOnline(true); sincronizarPendentes() }
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    // tenta sincronizar ao abrir, se houver pendentes e estiver online
    if ((typeof navigator==='undefined' || navigator.onLine)) setTimeout(()=>sincronizarPendentes(), 1500)
    return () => { window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline) }
  }, [])

  // Envia UM pacote de checklist (mesma lógica do salvar online). Lança erro se falhar.
  async function enviarPacote(pkt: any) {
    const { maq, turno, obs, respArr, ocorr } = pkt
    const { data: pre, error: e1 } = await supabase.from('checklist_preenchimentos').insert({
      company_id: pkt.company_id, machine_id: maq.id, machine_nome: maq.name,
      operador_id: pkt.operador_id, operador_nome: pkt.operador_nome,
      data: pkt.data, turno: turno||null, obs: obs||null,
      hora_maquina: pkt.hora_maquina ?? null,
    }).select('id').single()
    if (e1) throw e1
    const preId = pre!.id
    // atualiza horímetro da máquina (só se maior) e verifica preventiva
    if (pkt.hora_maquina) await atualizarHorimetro(maq.id, pkt.hora_maquina)

    if (respArr.length) {
      const rows = respArr.map((r:any)=>{
        const niv = r._niv
        let proc:string|null = null
        if (niv) {
          if (r.nivel==='baixo'||r.nivel==='reposicao') {
            proc = r.reposto===true ? `${r.nivel==='baixo'?'Baixo':'Reposição'} — reposto ${r.litros||'?'} L`
                 : r.reposto===false ? `${r.nivel==='baixo'?'Baixo':'Reposição'} — NÃO reposto`
                 : (r.nivel==='baixo'?'Baixo':'Reposição')
          } else proc = r.nivel==='completado' ? 'Completado' : 'Normal'
        } else if (r.status==='nao_conforme') proc = (r.procedimento||'').trim()
        return { preenchimento_id:preId, item_id:r.item_id, item_descricao:r.item_descricao, status:r.status,
          procedimento:proc, nivel: niv?(r.nivel||null):null,
          litros: niv && r.litros ? parseFloat(String(r.litros).replace(',','.'))||null : null,
          reposto: niv ? (r.reposto ?? null) : null }
      })
      const { error: e2 } = await supabase.from('checklist_respostas').insert(rows)
      if (e2) throw e2
    }

    const ocValidas = (ocorr||[]).filter((o:any)=>o.descricao.trim())
    if (ocValidas.length) {
      const rows = ocValidas.map((o:any)=>({ company_id:pkt.company_id, preenchimento_id:preId,
        machine_id:maq.id, machine_nome:maq.name, operador_nome:pkt.operador_nome,
        descricao:o.descricao.trim(), avisado_quem:o.avisado_quem.trim()||null, gravidade:o.gravidade, data:pkt.data }))
      const { error: e3 } = await supabase.from('checklist_ocorrencias').insert(rows)
      if (e3) throw e3
    }

    // OS automáticas
    const naoConformes = respArr.filter((r:any)=>{
      if (r.status!=='nao_conforme') return false
      if (r._niv) return r.reposto===false
      return true
    })
    const problemas:any[] = [
      ...naoConformes.map((r:any)=>({ titulo:`Checklist: ${r.item_descricao}`,
        desc:`Não conformidade no checklist de ${maq.name} (operador ${pkt.operador_nome}).\n${r._niv?'Nível baixo não reposto.':'Descrição: '+((r.procedimento||'').trim()||'—')}`,
        prioridade:'medium', resolvido: r._niv?false:(r.resolvido===true) })),
      ...ocValidas.map((o:any)=>({ titulo:`Ocorrência: ${o.descricao.trim().slice(0,60)}`,
        desc:`Mau funcionamento relatado em ${maq.name} (operador ${pkt.operador_nome}).\n${o.descricao.trim()}${o.avisado_quem.trim()?`\nAvisado: ${o.avisado_quem.trim()}`:''}`,
        prioridade:o.gravidade==='alta'?'high':o.gravidade==='baixa'?'low':'medium', resolvido:false })),
    ]
    if (problemas.length) {
      try {
        const { data: ct } = await supabase.from('os_counter').select('val').single()
        let counter = (ct?.val || 1)
        for (const p of problemas) {
          const base:any = { company_id:pkt.company_id, number:`OS-${String(counter).padStart(4,'0')}`,
            title:p.titulo, description:p.desc, machine_id:maq.id, machine_name:maq.name,
            priority:p.prioridade, type:'Corretiva', open_date:pkt.data, created_by:pkt.operador_nome }
          if (p.resolvido) { base.status='done'; base.close_date=pkt.data; base.solution='Resolvido pelo operador no momento do checklist.' }
          else base.status='open'
          const { error: eos } = await supabase.from('work_orders').insert(base)
          if (eos) { console.warn('OS auto:', eos.message); break }
          counter++
        }
        await supabase.from('os_counter').upsert({ id:1, val: counter })
      } catch (eos:any) { console.warn('Erro OS auto:', eos?.message) }
    }
  }

  async function sincronizarPendentes() {
    const fila = lerFila()
    if (!fila.length || sincronizando) return
    if (typeof navigator!=='undefined' && !navigator.onLine) return
    setSincronizando(true)
    const restantes:any[] = []
    let ok = 0
    for (const pkt of fila) {
      try { await enviarPacote(pkt); ok++ }
      catch (e:any) { console.warn('Falha ao sincronizar pacote:', e?.message); restantes.push(pkt) }
    }
    gravarFila(restantes)
    setSincronizando(false)
    if (ok>0) { toast.success(`${ok} checklist(s) offline enviado(s) ✅`); load() }
    if (restantes.length>0) toast.error(`${restantes.length} ainda pendente(s) — tente novamente`)
  }

  async function load() {
    setLoading(true)
    let maqs: Machine[] = []
    // Gestor vê todas; operador vê só as liberadas em operador_maquinas
    if (isGestor) {
      const { data } = await supabase.from('machines').select('*').order('name')
      maqs = data || []
    } else if (!profile?.id) {
      // Sem id do operador = não mostra NADA (evita trazer todas por filtro vazio)
      maqs = []
    } else {
      // 1) ids liberados para este operador
      const { data: lib } = await supabase
        .from('operador_maquinas')
        .select('machine_id, machines(*)')
        .eq('operador_id', profile.id)
      // 2) tenta pelo join; se o join vier vazio (RLS de machines), busca as máquinas direto por id
      maqs = (lib || []).map((r:any)=>r.machines).filter(Boolean)
      const idsLib = (lib || []).map((r:any)=>r.machine_id).filter(Boolean)
      if (idsLib.length && maqs.length < idsLib.length) {
        const faltando = idsLib.filter((id:string)=>!maqs.some((m:any)=>m.id===id))
        if (faltando.length) {
          const { data: mm } = await supabase.from('machines').select('*').in('id', faltando)
          if (mm && mm.length) {
            const jaTem = new Set(maqs.map((m:any)=>m.id))
            maqs = [...maqs, ...mm.filter((m:any)=>!jaTem.has(m.id))]
          }
        }
      }
      // ordena por nome
      maqs.sort((a:any,b:any)=>String(a.name||'').localeCompare(String(b.name||'')))
    }
    setMachines(maqs)
    // máquinas que usam horímetro (têm item de preventiva por hora) → mostram o campo hora-máquina
    try {
      const { data: mh } = await supabase.from('maint_horimetro').select('machine_id').eq('ativo', true)
      setMaqsHorimetro(new Set((mh||[]).map((r:any)=>r.machine_id)))
    } catch {}
    await loadRecados(maqs)
    await carregarMeusEnviados()
    setLoading(false)
  }

  // essa máquina usa horímetro (carregadeira/empilhadeira)?
  function usaHorimetro(m: Machine|null): boolean {
    if (!m) return false
    if (maqsHorimetro.has(m.id)) return true
    const n = String(m.name||'').toLowerCase()
    return n.includes('carregadeira') || n.includes('empilhadeira')
  }

  // Recados direcionados a este operador: para ele, para uma máquina dele, ou gerais
  async function loadRecados(maqs: Machine[]) {
    const { data: recs } = await supabase
      .from('recados')
      .select('*')
      .eq('ativo', true)
      .order('created_at', { ascending:false })
    const idsMaq = new Set(maqs.map(m=>m.id))
    const meus = (recs||[]).filter((r:any)=>
      (!r.operador_id && !r.machine_id) ||          // geral
      (r.operador_id && r.operador_id===profile?.id) ||  // para mim
      (r.machine_id && idsMaq.has(r.machine_id))    // para uma máquina minha
    )
    // confirmações minhas
    const ids = meus.map((r:any)=>r.id)
    let conf: any[] = []
    if (ids.length) {
      const { data: c } = await supabase.from('recado_confirmacoes')
        .select('recado_id').eq('operador_id', profile?.id).in('recado_id', ids)
      conf = c||[]
    }
    const setConf = new Set(conf.map((c:any)=>c.recado_id))
    setRecados(meus.map((r:any)=>({ ...r, _visto: setConf.has(r.id) })))
  }

  async function confirmarRecado(r: any) {
    setConfirmando(r.id)
    const { error } = await supabase.from('recado_confirmacoes').insert({
      recado_id: r.id, operador_id: profile?.id, operador_nome: profile?.display_name || ''
    })
    setConfirmando(null)
    if (error && !String(error.message).includes('duplicate')) { toast.error('Erro: '+error.message); return }
    setRecados(rs=>rs.map(x=>x.id===r.id?{...x,_visto:true}:x))
  }

  // Operador envia recado ao gestor
  async function enviarMeuRecado() {
    if (!meuRecado.trim()) { toast.error('Escreva o recado'); return }
    setEnviandoRec(true)
    const { error } = await supabase.from('recados').insert({
      company_id: profile?.company_id,
      texto: meuRecado.trim(),
      prioridade: 'normal',
      ativo: true,
      de_operador: true,
      created_by: profile?.display_name || profile?.email,
      created_by_id: profile?.id,
      operador_id: profile?.id,
      operador_nome: profile?.display_name || profile?.email,
    })
    setEnviandoRec(false)
    if (error) { toast.error('Erro: '+error.message); return }
    toast.success('Recado enviado ao gestor ✅')
    setMeuRecado('')
    carregarMeusEnviados()
  }

  // Reposição de óleo / troca de mangueira — SEPARADO do checklist (carregadeiras etc.)
  async function salvarReposicao() {
    if (!repos.machine_id) { toast.error('Selecione a máquina'); return }
    if (repos.tipo==='oleo' && !repos.subtipo) { toast.error('Selecione o tipo de óleo'); return }
    if (repos.tipo==='oleo' && !(Number(repos.litros)>0)) { toast.error('Informe os litros'); return }
    setSavingRepos(true)
    const maq = machines.find((m:any)=>m.id===repos.machine_id)
    const { error } = await supabase.from('checklist_reposicoes').insert({
      company_id: profile?.company_id || null,
      machine_id: repos.machine_id,
      machine_nome: maq?.name || '—',
      tipo: repos.tipo,
      subtipo: repos.tipo==='oleo' ? (repos.subtipo||null) : null,
      litros: repos.tipo==='oleo' ? Number(repos.litros)||0 : null,
      quantidade: (repos.tipo==='mangueira'||repos.tipo==='filtro') ? (Number(repos.quantidade)||1) : 1,
      observacao: repos.observacao || null,
      data: new Date().toISOString().slice(0,10),
      registrado_por: profile?.id || null,
      registrado_nome: profile?.display_name || profile?.email || null,
    })
    setSavingRepos(false)
    if (error) { toast.error('Erro: '+error.message); return }
    toast.success('Reposição registrada ✅')
    setModalRepos(false); setRepos({ tipo:'oleo', quantidade:1 })
  }

  async function carregarMeusEnviados() {
    const { data } = await supabase.from('recados')
      .select('*').eq('de_operador', true).eq('created_by_id', profile?.id)
      .order('created_at',{ascending:false}).limit(10)
    setMeusEnviados(data||[])
  }

  async function abrir(m: Machine) {
    setSelMaq(m)
    setOcorr([]); setTurno(''); setObs(''); setHoraMaquina('')
    // itens ativos da máquina
    const { data: its } = await supabase
      .from('checklist_itens')
      .select('id, item, tipo_resposta')
      .eq('machine_id', m.id)
      .eq('ativo', true)
      .order('ordem')
    const lista = (its || []) as Item[]
    setItens(lista)
    const r: Record<string,Resp> = {}
    lista.forEach(it => { r[it.id] = { item_id: it.id, item_descricao: it.item, status: null, procedimento: '', tipo: it.tipo_resposta||'conforme', nivel:'', litros:'', reposto:null } })

    // Há checklist REABERTO hoje p/ corrigir? Carrega as respostas dele.
    setEditandoId(null)
    const { data: reab } = await supabase
      .from('checklist_preenchimentos')
      .select('id, turno, obs')
      .eq('machine_id', m.id).eq('data', hoje()).eq('reaberto', true)
      .order('created_at', { ascending:false }).limit(1).maybeSingle()
    if (reab) {
      setEditandoId(reab.id)
      setTurno(reab.turno || ''); setObs(reab.obs || '')
      const { data: resps } = await supabase
        .from('checklist_respostas')
        .select('item_id,status,procedimento,nivel,litros,reposto')
        .eq('preenchimento_id', reab.id)
      ;(resps||[]).forEach((rr:any)=>{
        if (r[rr.item_id]) r[rr.item_id] = { ...r[rr.item_id],
          status: rr.status, procedimento: rr.procedimento||'',
          nivel: rr.nivel||'', litros: rr.litros!=null?String(rr.litros):'', reposto: rr.reposto }
      })
    }
    setResp(r)
    // preenchimentos de hoje (p/ bloquear 2º checklist se não for carregadeira)
    const { data: feitos } = await supabase
      .from('checklist_preenchimentos')
      .select('id, created_at')
      .eq('machine_id', m.id)
      .eq('data', hoje())
      .order('created_at', { ascending:false })
    setJaFeito((feitos || []).map((f:any)=>({ id:f.id, hora: new Date(f.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}) })))

    // últimas avaliações do supervisor desta máquina (p/ o operador ver)
    const { data: avals } = await supabase
      .from('checklist_preenchimentos')
      .select('data, aval_status, aval_mensagem, aval_por_nome, aval_em')
      .eq('machine_id', m.id)
      .not('aval_status', 'is', null)
      .order('aval_em', { ascending:false })
      .limit(5)
    setAvalRecentes((avals || []).map((a:any)=>({
      status: a.aval_status, mensagem: a.aval_mensagem, por: a.aval_por_nome,
      data: a.data ? a.data.split('-').reverse().join('/') : '',
    })))
  }

  function marcar(itemId: string, status: 'conforme'|'nao_conforme') {
    setResp(prev => ({ ...prev, [itemId]: { ...prev[itemId], status,
      procedimento: status==='conforme' ? '' : prev[itemId].procedimento,
      resolvido: status==='conforme' ? null : prev[itemId].resolvido } }))
  }
  function setProc(itemId: string, v: string) {
    setResp(prev => ({ ...prev, [itemId]: { ...prev[itemId], procedimento: v } }))
  }
  function setResolvido(itemId: string, v: boolean) {
    setResp(prev => ({ ...prev, [itemId]: { ...prev[itemId], resolvido: v } }))
  }
  // itens de NÍVEL: marca o nível escolhido. 'normal'/'completado' = ok (conforme);
  // 'baixo'/'reposicao' = atenção (nao_conforme) → entra na contagem e pode virar OS.
  function setNivel(itemId: string, nivel: string) {
    setResp(prev => {
      const okNivel = nivel==='normal' || nivel==='completado'
      return { ...prev, [itemId]: { ...prev[itemId], nivel, status: okNivel ? 'conforme' : 'nao_conforme',
        litros: nivel==='baixo'||nivel==='reposicao' ? prev[itemId].litros : '',
        reposto: nivel==='baixo'||nivel==='reposicao' ? prev[itemId].reposto : null } }
    })
  }
  function setLitros(itemId: string, v: string) {
    setResp(prev => ({ ...prev, [itemId]: { ...prev[itemId], litros: v, reposto: true } }))
  }
  function setReposto(itemId: string, v: boolean) {
    setResp(prev => ({ ...prev, [itemId]: { ...prev[itemId], reposto: v, litros: v ? prev[itemId].litros : '' } }))
  }
  const isNivel = (t?:string) => t==='nivel' || t==='nivel_agua'

  function addOcorr() { setOcorr([...ocorr, { descricao:'', avisado_quem:'', gravidade:'media' }]) }
  function setOc(i: number, campo: keyof Ocorrencia, v: string) {
    const arr = [...ocorr]; arr[i] = { ...arr[i], [campo]: v }; setOcorr(arr)
  }
  function delOc(i: number) { setOcorr(ocorr.filter((_,x)=>x!==i)) }

  // Reaberto para correção: nunca bloqueia (o operador precisa editar o preenchimento de hoje).
  const bloqueado = !!selMaq && !editandoId && !selMaq.permite_multiplos_dia && jaFeito.length>0
  const respArr = Object.values(resp)
  const faltam = respArr.filter(r => r.status===null).length
  const naoConf = respArr.filter(r => r.status==='nao_conforme')
  // procedimento obrigatório só para NC de itens normais (não-nível)
  const procFaltando = naoConf.filter(r => !isNivel(r.tipo) && (!r.procedimento.trim() || r.resolvido==null)).length

  // monta o pacote serializável do checklist atual (para envio online ou fila offline)
  function montarPacote() {
    return {
      _ts: Date.now(),
      company_id: profile?.company_id,
      operador_id: profile?.id,
      operador_nome: profile?.display_name || profile?.email,
      data: hoje(),
      maq: { id: selMaq!.id, name: selMaq!.name },
      turno, obs,
      hora_maquina: horaMaquina ? parseFloat(String(horaMaquina).replace(',','.')) : null,
      respArr: Object.values(resp).map((r:any)=>({ ...r, _niv: isNivel(r.tipo) })),
      ocorr: ocorr.map(o=>({ ...o })),
    }
  }

  // Atualiza o horímetro da máquina (só se a hora informada for MAIOR que a atual)
  // e dispara a verificação de preventiva por horímetro.
  async function atualizarHorimetro(machineId: string, horas: number|null) {
    if (!horas || horas<=0) return
    try {
      const { data: m } = await supabase.from('machines').select('current_hours').eq('id', machineId).single()
      const atual = Number(m?.current_hours)||0
      if (horas > atual) {
        await supabase.from('machines').update({ current_hours: horas }).eq('id', machineId)
        // verifica se alguma preventiva venceu com a nova hora → gera OS
        const { verificarHorimetroGerarOS } = await import('@/lib/maintHorimetro')
        await verificarHorimetroGerarOS(profile?.company_id, profile?.display_name||profile?.email)
      }
    } catch (e:any) { console.warn('atualizarHorimetro:', e?.message) }
  }

  async function salvar() {
    if (!selMaq) return
    if (itens.length && faltam>0) { toast.error(`Faltam ${faltam} itens para responder`); return }
    if (procFaltando>0) { toast.error('Descreva a não conformidade e marque se foi resolvida'); return }

    // ── OFFLINE: checklist novo (não reaberto) é guardado no aparelho e enviado depois ──
    const semRede = (typeof navigator!=='undefined' && !navigator.onLine)
    if (!editandoId && semRede) {
      const fila = lerFila(); fila.push(montarPacote()); gravarFila(fila)
      toast.success('Sem internet — checklist salvo no aparelho. Será enviado quando a rede voltar 📴')
      setSelMaq(null)
      return
    }

    setSaving(true)
    try {
      let preId: string
      if (editandoId) {
        // CORREÇÃO de checklist reaberto: atualiza o existente e limpa o flag
        const { error: eu } = await supabase.from('checklist_preenchimentos')
          .update({ turno: turno||null, obs: obs||null, reaberto: false })
          .eq('id', editandoId)
        if (eu) throw eu
        preId = editandoId
        // remove respostas antigas para regravar
        await supabase.from('checklist_respostas').delete().eq('preenchimento_id', preId)
      } else {
        const horaMaq = horaMaquina ? parseFloat(String(horaMaquina).replace(',','.')) : null
        const { data: pre, error: e1 } = await supabase.from('checklist_preenchimentos').insert({
          company_id: profile?.company_id,
          machine_id: selMaq.id,
          machine_nome: selMaq.name,
          operador_id: profile?.id,
          operador_nome: profile?.display_name || profile?.email,
          data: hoje(),
          turno: turno || null,
          obs: obs || null,
          hora_maquina: horaMaq,
        }).select('id').single()
        if (e1) throw e1
        preId = pre!.id
        // atualiza horímetro (só se maior) e verifica preventiva
        if (horaMaq) await atualizarHorimetro(selMaq.id, horaMaq)
      }

      if (respArr.length) {
        const rows = respArr.map(r => {
          const niv = isNivel(r.tipo)
          // procedimento legível para itens de nível (p/ aparecer no painel)
          let proc: string|null = null
          if (niv) {
            if (r.nivel==='baixo'||r.nivel==='reposicao') {
              proc = r.reposto===true ? `${r.nivel==='baixo'?'Baixo':'Reposição'} — reposto ${r.litros||'?'} L`
                   : r.reposto===false ? `${r.nivel==='baixo'?'Baixo':'Reposição'} — NÃO reposto`
                   : (r.nivel==='baixo'?'Baixo':'Reposição')
            } else proc = r.nivel==='completado' ? 'Completado' : 'Normal'
          } else if (r.status==='nao_conforme') proc = r.procedimento.trim()
          return {
            preenchimento_id: preId,
            item_id: r.item_id,
            item_descricao: r.item_descricao,
            status: r.status,
            procedimento: proc,
            nivel: niv ? (r.nivel||null) : null,
            litros: niv && r.litros ? parseFloat(String(r.litros).replace(',','.'))||null : null,
            reposto: niv ? (r.reposto ?? null) : null,
          }
        })
        const { error: e2 } = await supabase.from('checklist_respostas').insert(rows)
        if (e2) throw e2
      }

      // Correção de checklist reaberto: não duplica ocorrências nem OS.
      if (editandoId) {
        toast.success('Correção salva!')
        setSelMaq(null); setEditandoId(null)
        load()
        setSaving(false)
        return
      }

      const ocValidas = ocorr.filter(o => o.descricao.trim())
      if (ocValidas.length) {
        const rows = ocValidas.map(o => ({
          company_id: profile?.company_id,
          preenchimento_id: preId,
          machine_id: selMaq.id,
          machine_nome: selMaq.name,
          operador_nome: profile?.display_name || profile?.email,
          descricao: o.descricao.trim(),
          avisado_quem: o.avisado_quem.trim() || null,
          gravidade: o.gravidade,
          data: hoje(),
        }))
        const { error: e3 } = await supabase.from('checklist_ocorrencias').insert(rows)
        if (e3) throw e3
      }

      // ── Gera OS automática para manutenção a cada NÃO CONFORMIDADE + ocorrências ──
      // NC gera OS: itens normais sempre; itens de nível só quando NÃO foi reposto.
      const naoConformes = respArr.filter(r => {
        if (r.status!=='nao_conforme') return false
        if (isNivel(r.tipo)) return r.reposto===false   // baixo/reposição sem reposição = problema
        return true
      })
      const problemas: { titulo:string; desc:string; prioridade:string; resolvido:boolean }[] = [
        ...naoConformes.map(r => ({
          titulo: `Checklist: ${r.item_descricao}`,
          desc: `Não conformidade no checklist de ${selMaq.name} (operador ${profile?.display_name||profile?.email}).\n${isNivel(r.tipo)?'Nível baixo não reposto.':'Descrição: '+(r.procedimento?.trim()||'—')}`,
          prioridade: 'medium',
          // item normal: resolvido conforme o operador marcou; nível não reposto = não resolvido
          resolvido: isNivel(r.tipo) ? false : (r.resolvido===true),
        })),
        ...ocorr.filter(o=>o.descricao.trim()).map(o => ({
          titulo: `Ocorrência: ${o.descricao.trim().slice(0,60)}`,
          desc: `Mau funcionamento relatado em ${selMaq.name} (operador ${profile?.display_name||profile?.email}).\n${o.descricao.trim()}${o.avisado_quem.trim()?`\nAvisado: ${o.avisado_quem.trim()}`:''}`,
          prioridade: o.gravidade==='alta' ? 'high' : o.gravidade==='baixa' ? 'low' : 'medium',
          resolvido: false,
        })),
      ]
      let nOS = 0
      let nFech = 0
      if (problemas.length) {
        try {
          const { data: ct } = await supabase.from('os_counter').select('val').single()
          let counter = (ct?.val || 1)
          for (const p of problemas) {
            const base:any = {
              company_id: profile?.company_id,
              number: `OS-${String(counter).padStart(4,'0')}`,
              title: p.titulo,
              description: p.desc,
              machine_id: selMaq.id,
              machine_name: selMaq.name,
              priority: p.prioridade,
              type: 'Corretiva',
              open_date: hoje(),
              created_by: profile?.display_name || profile?.email,
            }
            if (p.resolvido) {
              // já resolvido pelo operador → OS criada e fechada (histórico)
              base.status = 'done'
              base.close_date = hoje()
              base.solution = 'Resolvido pelo operador no momento do checklist.'
              nFech++
            } else {
              base.status = 'open'   // não resolvido → manutenção verifica
            }
            const { error: eos } = await supabase.from('work_orders').insert(base)
            if (eos) { console.warn('OS auto:', eos.message); break }
            counter++; nOS++
          }
          if (nOS>0) await supabase.from('os_counter').upsert({ id:1, val: counter })
        } catch (eos:any) { console.warn('Erro ao gerar OS automática:', eos?.message) }
      }

      const nAbertas = nOS - nFech
      let msg = 'Checklist salvo!'
      if (nOS>0) {
        const partes:string[] = []
        if (nAbertas>0) partes.push(`${nAbertas} OS aberta(s) p/ manutenção`)
        if (nFech>0) partes.push(`${nFech} OS resolvida(s) registrada(s)`)
        msg = `Checklist salvo! ${partes.join(' · ')} 🔧`
      }
      toast.success(msg)
      setSelMaq(null)
      load()
    } catch (e:any) {
      const msg = String(e?.message||e)
      const falhaRede = /fetch|network|Failed to fetch|NetworkError|offline/i.test(msg) || (typeof navigator!=='undefined' && !navigator.onLine)
      if (!editandoId && falhaRede) {
        const fila = lerFila(); fila.push(montarPacote()); gravarFila(fila)
        toast.success('Falha de conexão — checklist salvo no aparelho. Será enviado quando a rede voltar 📴')
        setSelMaq(null)
      } else {
        toast.error('Erro ao salvar: ' + msg)
      }
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div style={{padding:'20px',color:'var(--t3)'}}>Carregando…</div>

  // ── Seleção de máquina ──
  if (!selMaq) {
    return (
      <div>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'10px'}}>
          <div>
            <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)',marginBottom:'4px'}}>Checklist diário</div>
            <div style={{fontSize:'13px',color:'var(--t3)',marginBottom:'16px'}}>Selecione a máquina para preencher.</div>
          </div>
          <button onClick={load} disabled={loading}
            style={{border:'1px solid var(--bd)',background:'var(--bg2)',borderRadius:'10px',padding:'7px 12px',fontSize:'12px',fontWeight:700,color:'var(--ac)',cursor:'pointer',whiteSpace:'nowrap'}}>
            {loading?'⏳':'🔄'} Atualizar
          </button>
        </div>

        {/* ── Status de conexão / pendentes offline ── */}
        {(!online || pendentes.length>0) && (
          <div style={{marginBottom:'14px',borderRadius:'12px',padding:'11px 13px',
            border:`1px solid ${online?'#f59e0b':'#ef4444'}`, background:`${online?'#f59e0b':'#ef4444'}11`}}>
            <div style={{fontSize:'13px',fontWeight:800,color:online?'#b45309':'#b91c1c'}}>
              {online ? '📶 Online' : '📴 Sem internet'}
              {pendentes.length>0 && ` · ${pendentes.length} checklist(s) aguardando envio`}
            </div>
            {!online && <div style={{fontSize:'11.5px',color:'var(--t3)',marginTop:'3px'}}>Você pode preencher normalmente. Os checklists ficam salvos no aparelho e são enviados sozinhos quando a internet voltar.</div>}
            {pendentes.length>0 && (
              <button onClick={sincronizarPendentes} disabled={!online||sincronizando}
                style={{marginTop:'8px',border:'none',borderRadius:'9px',padding:'7px 14px',fontSize:'12px',fontWeight:800,cursor: online?'pointer':'not-allowed',
                  background: online?'#16a34a':'#9ca3af', color:'#fff'}}>
                {sincronizando?'Enviando…':'📤 Enviar pendentes agora'}
              </button>
            )}
          </div>
        )}

        {/* ── RECADOS ── */}
        {recados.length>0 && (
          <div style={{marginBottom:'18px'}}>
            <div style={{fontSize:'12px',fontWeight:800,color:'var(--ac)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'8px'}}>
              📢 Recados {recados.some(r=>!r._visto) && <span style={{background:'#ef4444',color:'#fff',borderRadius:'10px',padding:'1px 7px',fontSize:'10px',marginLeft:'6px'}}>{recados.filter(r=>!r._visto).length} novo(s)</span>}
            </div>
            <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
              {recados.map(r=>{
                const alta = r.prioridade==='alta'
                const cor = alta ? '#ef4444' : 'var(--ac)'
                return (
                  <div key={r.id} style={{position:'relative',overflow:'hidden',borderRadius:'12px',padding:'11px 13px',
                    border:`1px solid ${r._visto?'var(--bd)':cor}`, background: r._visto?'var(--bg2)':`${cor}11`,
                    opacity: r._visto?.75:1}}>
                    <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:cor}} />
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'8px'}}>
                      <div style={{minWidth:0}}>
                        {r.titulo && <div style={{fontSize:'13px',fontWeight:800,color:'var(--t1)',marginBottom:'2px'}}>{alta?'🔴 ':''}{r.titulo}</div>}
                        <div style={{fontSize:'13px',color:'var(--t1)',lineHeight:1.35,whiteSpace:'pre-wrap'}}>{r.texto}</div>
                        <div style={{fontSize:'10px',color:'var(--t3)',marginTop:'4px'}}>
                          {r.machine_nome ? `🛠️ ${r.machine_nome}` : (r.operador_nome ? `👤 ${r.operador_nome}` : '📣 Todos')}
                          {' · '}{r.created_by||'—'}{' · '}{new Date(r.created_at).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
                        </div>
                      </div>
                    </div>
                    <div style={{marginTop:'8px'}}>
                      {r._visto ? (
                        <span style={{fontSize:'11px',fontWeight:700,color:'#16a34a'}}>✓ Confirmado que você viu</span>
                      ) : (
                        <button onClick={()=>confirmarRecado(r)} disabled={confirmando===r.id}
                          style={{border:'none',borderRadius:'8px',padding:'7px 14px',background:cor,color:'#fff',fontSize:'12px',fontWeight:800,cursor:'pointer'}}>
                          {confirmando===r.id?'⏳':'✓ Confirmar que vi'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ── Enviar recado ao gestor ── */}
        <div style={{marginBottom:'18px',border:'1px solid var(--bd)',borderRadius:'12px',padding:'12px 13px',background:'var(--bg2)'}}>
          <div style={{fontSize:'12px',fontWeight:800,color:'var(--ac)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'8px'}}>✍️ Enviar recado ao gestor</div>
          <textarea value={meuRecado} onChange={e=>setMeuRecado(e.target.value)} placeholder="Escreva um recado, aviso ou pedido para o gestor…"
            style={{width:'100%',minHeight:'70px',resize:'vertical',padding:'10px 12px',borderRadius:'10px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'14px'}} />
          <div style={{display:'flex',justifyContent:'flex-end',marginTop:'8px'}}>
            <button onClick={enviarMeuRecado} disabled={enviandoRec}
              style={{border:'none',borderRadius:'9px',padding:'8px 16px',background:'var(--ac)',color:'#fff',fontSize:'13px',fontWeight:800,cursor:'pointer'}}>
              {enviandoRec?'Enviando…':'📤 Enviar ao gestor'}
            </button>
          </div>
          {meusEnviados.length>0 && (
            <div style={{marginTop:'10px',borderTop:'1px dashed var(--bd)',paddingTop:'8px'}}>
              <div style={{fontSize:'10px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700,marginBottom:'5px'}}>Seus últimos recados enviados</div>
              {meusEnviados.map(m=>(
                <div key={m.id} style={{fontSize:'12px',color:'var(--t1)',padding:'5px 0',borderBottom:'1px solid var(--bd)'}}>
                  <span style={{color:'var(--t3)',fontSize:'10px'}}>{new Date(m.created_at).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</span> · {m.texto}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Reposição de óleo / troca de mangueira (separado do checklist) ── */}
        {machines.length>0 && (
          <button onClick={()=>{ setRepos({ tipo:'oleo', quantidade:1 }); setModalRepos(true) }}
            style={{width:'100%',padding:'13px',borderRadius:'14px',border:'1px solid #e8822c',background:'rgba(232,130,44,.08)',
              cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',gap:'8px',marginBottom:'16px',
              color:'#e8822c',fontWeight:800,fontSize:'14px'}}>
            🛢️ Registrar reposição de óleo / mangueira
          </button>
        )}

        {machines.length===0 ? (
          <Empty icon="🔒" text="Nenhuma máquina liberada para você. Fale com o gestor." />
        ) : (
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))',gap:'12px'}}>
            {machines.map(m=>(
              <button key={m.id} onClick={()=>abrir(m)}
                style={{padding:'18px 14px',borderRadius:'14px',border:'1px solid var(--bd)',background:'var(--bg2)',cursor:'pointer',
                  textAlign:'left',display:'flex',flexDirection:'column',gap:'6px'}}>
                <span style={{fontSize:'24px'}}>🛠️</span>
                <span style={{fontWeight:700,fontSize:'14px',color:'var(--t1)'}}>{m.name}</span>
                <span style={{fontSize:'11px',color:'var(--t3)'}}>{m.sector||''}{m.permite_multiplos_dia?' · 🔁 vários/dia':''}</span>
              </button>
            ))}
          </div>
        )}

        {/* ── Modal: reposição de óleo / mangueira ── */}
        {modalRepos && (
          <div onClick={()=>setModalRepos(false)}
            style={{position:'fixed',inset:0,background:'rgba(0,0,0,.5)',zIndex:9999,display:'flex',alignItems:'flex-end',justifyContent:'center',padding:'0'}}>
            <div onClick={e=>e.stopPropagation()}
              style={{width:'100%',maxWidth:'560px',background:'var(--bg)',borderTopLeftRadius:'18px',borderTopRightRadius:'18px',
                padding:'18px 16px calc(18px + var(--sab))',maxHeight:'88vh',overflowY:'auto'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'14px'}}>
                <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)'}}>🛢️ Reposição / troca</div>
                <button onClick={()=>setModalRepos(false)} style={{border:'none',background:'none',fontSize:'22px',color:'var(--t3)',cursor:'pointer'}}>×</button>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:'12px'}}>
                <div>
                  <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Máquina</label>
                  <select value={repos.machine_id||''} onChange={e=>setRepos((r:any)=>({...r,machine_id:e.target.value}))}
                    style={{width:'100%',padding:'12px',borderRadius:'10px',background:'var(--bg2)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'14px'}}>
                    <option value="">Selecione…</option>
                    {machines.map((m:any)=><option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>O que foi feito</label>
                  <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
                    {([['oleo','🛢️ Óleo'],['mangueira','🧵 Mangueira'],['filtro','🧰 Filtro']] as const).map(([v,l])=>(
                      <button key={v} onClick={()=>setRepos((r:any)=>({...r,tipo:v}))}
                        style={{flex:'1 0 auto',padding:'11px',borderRadius:'10px',fontSize:'13px',fontWeight:700,cursor:'pointer',
                          background:repos.tipo===v?'#e8822c':'transparent',color:repos.tipo===v?'#fff':'var(--t2)',border:`1px solid ${repos.tipo===v?'#e8822c':'var(--bd)'}`}}>{l}</button>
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
                          style={{padding:'10px',borderRadius:'10px',fontSize:'13px',fontWeight:700,cursor:'pointer',
                            background:repos.subtipo===v?'#3b82f6':'transparent',color:repos.subtipo===v?'#fff':'var(--t2)',border:`1px solid ${repos.subtipo===v?'#3b82f6':'var(--bd)'}`}}>{l}</button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Litros repostos</label>
                    <input type="number" inputMode="decimal" step="0.1" value={repos.litros||''} onChange={e=>setRepos((r:any)=>({...r,litros:e.target.value}))}
                      placeholder="Ex.: 8,5" style={{width:'100%',padding:'12px',borderRadius:'10px',background:'var(--bg2)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'16px'}}/>
                  </div>
                  </>
                ) : (
                  <div>
                    <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Quantidade (peças)</label>
                    <input type="number" inputMode="numeric" step="1" min="1" value={repos.quantidade||1} onChange={e=>setRepos((r:any)=>({...r,quantidade:e.target.value}))}
                      style={{width:'100%',padding:'12px',borderRadius:'10px',background:'var(--bg2)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'16px'}}/>
                  </div>
                )}
                <div>
                  <label style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',display:'block',marginBottom:'4px'}}>Observação (opcional)</label>
                  <input value={repos.observacao||''} onChange={e=>setRepos((r:any)=>({...r,observacao:e.target.value}))}
                    placeholder="Ex.: mangueira do levante" style={{width:'100%',padding:'12px',borderRadius:'10px',background:'var(--bg2)',border:'1px solid var(--bd)',color:'var(--t1)',fontSize:'14px'}}/>
                </div>
                <Btn variant="primary" onClick={salvarReposicao} disabled={savingRepos}>{savingRepos?'Salvando…':'Registrar'}</Btn>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  // ── Preenchimento ──
  return (
    <div style={{maxWidth:'640px',margin:'0 auto'}}>
      <button onClick={()=>setSelMaq(null)} style={{border:'none',background:'none',color:'var(--ac)',cursor:'pointer',fontSize:'13px',marginBottom:'10px'}}>← Voltar</button>

      {editandoId && (
        <div style={{padding:'10px 12px',borderRadius:'10px',marginBottom:'12px',fontSize:'13px',fontWeight:600,
          background:'rgba(245,158,11,.12)',color:'#f59e0b',border:'1px solid #f59e0b'}}>
          ↩ Este checklist foi reaberto pelo supervisor para correção. Ajuste as respostas e salve.
        </div>
      )}

      <div style={{fontWeight:800,fontSize:'18px',color:'var(--t1)'}}>{selMaq.name}</div>
      <div style={{fontSize:'12px',color:'var(--t3)',marginBottom:'12px'}}>{selMaq.sector||''} · {hoje().split('-').reverse().join('/')}</div>

      {jaFeito.length>0 && !editandoId && (
        <div style={{padding:'10px 12px',borderRadius:'10px',marginBottom:'12px',fontSize:'12px',
          background: bloqueado ? 'rgba(239,68,68,.1)' : 'rgba(167,139,250,.12)',
          color: bloqueado ? '#ef4444' : '#a78bfa',border:'1px solid currentColor'}}>
          {bloqueado
            ? `⚠️ Esta máquina já teve checklist hoje (${jaFeito.map(f=>f.hora).join(', ')}) e aceita apenas 1 por dia.`
            : `Já preenchido hoje às ${jaFeito.map(f=>f.hora).join(', ')}. Como é carregadeira, pode preencher de novo.`}
        </div>
      )}

      {/* Avaliações do supervisor nesta máquina */}
      {avalRecentes.length>0 && (
        <div style={{marginBottom:'14px'}}>
          <div style={{fontSize:'12px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'6px'}}>
            Avaliação do supervisor
          </div>
          {avalRecentes.map((a,i)=>{
            const v = AVAL_LBL[a.status] || AVAL_LBL.ressalvas
            return (
              <div key={i} style={{padding:'10px 12px',borderRadius:'10px',marginBottom:'6px',border:`1px solid ${v.cor}`,
                background: a.status==='aprovado' ? 'rgba(22,163,74,.06)' : a.status==='reprovado' ? 'rgba(239,68,68,.07)' : 'rgba(245,158,11,.07)'}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'8px',flexWrap:'wrap'}}>
                  <span style={{fontWeight:800,fontSize:'13px',color:v.cor}}>{v.icon} {v.lbl}</span>
                  <span style={{fontSize:'11px',color:'var(--t3)'}}>{a.data}{a.por?` · ${a.por}`:''}</span>
                </div>
                {a.mensagem && <div style={{fontSize:'13px',color:'var(--t1)',marginTop:'4px'}}>{a.mensagem}</div>}
              </div>
            )
          })}
        </div>
      )}

      {bloqueado ? null : (
        <>
          {/* Turno opcional */}
          <div style={{display:'flex',gap:'8px',marginBottom:'14px',flexWrap:'wrap'}}>
            {['Manhã','Tarde','Noite'].map(t=>(
              <button key={t} onClick={()=>setTurno(turno===t?'':t)}
                style={{padding:'6px 14px',borderRadius:'20px',border:'1px solid var(--bd)',cursor:'pointer',fontSize:'12px',fontWeight:600,
                  background: turno===t?'var(--ac)':'transparent', color: turno===t?'#fff':'var(--t3)'}}>{t}</button>
            ))}
          </div>

          {/* Hora-máquina (horímetro) — só carregadeiras / empilhadeira */}
          {usaHorimetro(selMaq) && (
            <div style={{marginBottom:'14px',border:'1px solid var(--bd)',borderRadius:'12px',padding:'11px 13px',background:'var(--bg2)'}}>
              <label style={{fontSize:'12px',fontWeight:800,color:'var(--ac)',textTransform:'uppercase',letterSpacing:'.5px',display:'block',marginBottom:'6px'}}>⏱️ Hora-máquina (horímetro)</label>
              <input type="number" inputMode="decimal" value={horaMaquina} onChange={e=>setHoraMaquina(e.target.value)}
                placeholder="Ex: 19325"
                style={{width:'100%',padding:'10px 12px',borderRadius:'10px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'15px'}} />
              <div style={{fontSize:'10.5px',color:'var(--t3)',marginTop:'5px'}}>Informe a hora atual do painel da máquina. Isso atualiza o horímetro para a manutenção preventiva (troca de óleo/filtros).</div>
            </div>
          )}

          {/* Itens */}
          {itens.length===0 ? (
            <Empty icon="📋" text="Esta máquina ainda não tem itens de checklist cadastrados." />
          ) : (
            <div style={{display:'flex',flexDirection:'column',gap:'10px'}}>
              {itens.map(it=>{
                const r = resp[it.id]
                const tipo = it.tipo_resposta || 'conforme'
                const rot = ROTULOS[tipo] || ROTULOS.conforme
                // opções de nível conforme o tipo
                const opcoesNivel = tipo==='nivel_agua'
                  ? [['baixo','Baixo','#ef4444'],['normal','Normal','#16a34a'],['completado','Completado','#38bdf8']]
                  : [['baixo','Baixo','#ef4444'],['normal','Normal','#16a34a'],['reposicao','Reposição','#f59e0b']]
                return (
                  <div key={it.id} style={{padding:'12px',borderRadius:'12px',border:'1px solid var(--bd)',background:'var(--bg2)'}}>
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
                      <span style={{fontWeight:600,fontSize:'14px',color:'var(--t1)',flex:1}}>{it.item}</span>
                      {!isNivel(tipo) ? (
                        <div style={{display:'flex',gap:'6px'}}>
                          <button onClick={()=>marcar(it.id,'conforme')}
                            style={{padding:'7px 14px',borderRadius:'10px',border:'1px solid',cursor:'pointer',fontSize:'13px',fontWeight:700,
                              borderColor: r?.status==='conforme'?'#16a34a':'var(--bd)',
                              background: r?.status==='conforme'?'#16a34a':'transparent',
                              color: r?.status==='conforme'?'#fff':'var(--t3)'}}>{rot.ok}</button>
                          <button onClick={()=>marcar(it.id,'nao_conforme')}
                            style={{padding:'7px 14px',borderRadius:'10px',border:'1px solid',cursor:'pointer',fontSize:'13px',fontWeight:700,
                              borderColor: r?.status==='nao_conforme'?'#ef4444':'var(--bd)',
                              background: r?.status==='nao_conforme'?'#ef4444':'transparent',
                              color: r?.status==='nao_conforme'?'#fff':'var(--t3)'}}>{rot.nok}</button>
                        </div>
                      ) : (
                        <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
                          {opcoesNivel.map(([val,lbl,cor])=>(
                            <button key={val} onClick={()=>setNivel(it.id,val)}
                              style={{padding:'7px 12px',borderRadius:'10px',border:'1px solid',cursor:'pointer',fontSize:'13px',fontWeight:700,
                                borderColor: r?.nivel===val?cor:'var(--bd)',
                                background: r?.nivel===val?cor:'transparent',
                                color: r?.nivel===val?'#fff':'var(--t3)'}}>{lbl}</button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* item normal não conforme → descrição + resolvido/não resolvido */}
                    {!isNivel(tipo) && r?.status==='nao_conforme' && (
                      <div style={{marginTop:'10px'}}>
                        <textarea value={r.procedimento} onChange={e=>setProc(it.id,e.target.value)}
                          placeholder="Descreva a não conformidade" rows={2}
                          style={{width:'100%',padding:'9px 12px',borderRadius:'8px',border:'1px solid #ef4444',background:'var(--bg)',color:'var(--t1)',fontSize:'13px',resize:'vertical'}} />
                        <div style={{display:'flex',gap:'8px',marginTop:'8px',alignItems:'center',flexWrap:'wrap'}}>
                          <span style={{fontSize:'12px',color:'var(--t3)'}}>Situação:</span>
                          <button onClick={()=>setResolvido(it.id,true)}
                            style={{padding:'6px 12px',borderRadius:'8px',border:'1px solid',cursor:'pointer',fontSize:'12px',fontWeight:700,
                              borderColor:r.resolvido===true?'#16a34a':'var(--bd)',background:r.resolvido===true?'#16a34a':'transparent',color:r.resolvido===true?'#fff':'var(--t3)'}}>✅ Resolvido</button>
                          <button onClick={()=>setResolvido(it.id,false)}
                            style={{padding:'6px 12px',borderRadius:'8px',border:'1px solid',cursor:'pointer',fontSize:'12px',fontWeight:700,
                              borderColor:r.resolvido===false?'#ef4444':'var(--bd)',background:r.resolvido===false?'#ef4444':'transparent',color:r.resolvido===false?'#fff':'var(--t3)'}}>🔧 Não resolvido</button>
                        </div>
                        {r.resolvido===false && <div style={{fontSize:'11px',color:'#ef4444',marginTop:'4px'}}>Vai abrir OS para a manutenção.</div>}
                        {r.resolvido===true && <div style={{fontSize:'11px',color:'#16a34a',marginTop:'4px'}}>Registra OS já concluída (histórico).</div>}
                      </div>
                    )}

                    {/* nível Baixo/Reposição → reposto? + litros */}
                    {isNivel(tipo) && (r?.nivel==='baixo' || r?.nivel==='reposicao') && (
                      <div style={{marginTop:'10px',display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap'}}>
                        <button onClick={()=>setReposto(it.id,true)}
                          style={{padding:'6px 12px',borderRadius:'8px',border:'1px solid',cursor:'pointer',fontSize:'12px',fontWeight:700,
                            borderColor:r?.reposto===true?'#16a34a':'var(--bd)',background:r?.reposto===true?'#16a34a':'transparent',color:r?.reposto===true?'#fff':'var(--t3)'}}>Repus</button>
                        <button onClick={()=>setReposto(it.id,false)}
                          style={{padding:'6px 12px',borderRadius:'8px',border:'1px solid',cursor:'pointer',fontSize:'12px',fontWeight:700,
                            borderColor:r?.reposto===false?'#ef4444':'var(--bd)',background:r?.reposto===false?'#ef4444':'transparent',color:r?.reposto===false?'#fff':'var(--t3)'}}>Não repus</button>
                        {r?.reposto===true && (
                          <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                            <input value={r.litros||''} onChange={e=>setLitros(it.id,e.target.value)} inputMode="decimal" placeholder="0"
                              style={{width:'70px',padding:'6px 8px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px',textAlign:'right'}} />
                            <span style={{fontSize:'12px',color:'var(--t3)'}}>litros repostos</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Ocorrências */}
          <div style={{marginTop:'20px'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'8px'}}>
              <span style={{fontWeight:700,fontSize:'14px',color:'var(--t1)'}}>⚠️ Ocorrências / mau funcionamento</span>
              <Btn onClick={addOcorr}>+ Ocorrência</Btn>
            </div>
            {ocorr.length===0 ? (
              <div style={{fontSize:'12px',color:'var(--t3)'}}>Nenhuma ocorrência registrada.</div>
            ) : ocorr.map((o,i)=>(
              <div key={i} style={{padding:'12px',borderRadius:'12px',border:'1px solid #f59e0b',background:'rgba(245,158,11,.06)',marginBottom:'10px'}}>
                <textarea value={o.descricao} onChange={e=>setOc(i,'descricao',e.target.value)}
                  placeholder="Descreva o mau funcionamento…" rows={2}
                  style={{width:'100%',padding:'9px 12px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px',marginBottom:'8px',resize:'vertical'}} />
                <div style={{display:'flex',gap:'8px',flexWrap:'wrap'}}>
                  <input value={o.avisado_quem} onChange={e=>setOc(i,'avisado_quem',e.target.value)}
                    placeholder="A quem foi avisado?"
                    style={{flex:1,minWidth:'140px',padding:'8px 10px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px'}} />
                  <select value={o.gravidade} onChange={e=>setOc(i,'gravidade',e.target.value)}
                    style={{padding:'8px 10px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px'}}>
                    <option value="baixa">Baixa</option>
                    <option value="media">Média</option>
                    <option value="alta">Alta</option>
                  </select>
                  <button onClick={()=>delOc(i)} style={{border:'none',background:'none',cursor:'pointer',fontSize:'16px',color:'#ef4444'}}>🗑️</button>
                </div>
              </div>
            ))}
          </div>

          {/* Observação + salvar */}
          <textarea value={obs} onChange={e=>setObs(e.target.value)} placeholder="Observações gerais (opcional)" rows={2}
            style={{marginTop:'16px',width:'100%',padding:'10px 12px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg2)',color:'var(--t1)',fontSize:'13px',resize:'vertical'}} />

          {!online && (
            <div style={{marginTop:'14px',fontSize:'12px',fontWeight:700,color:'#b45309',background:'#f59e0b11',border:'1px solid #f59e0b',borderRadius:'10px',padding:'9px 12px'}}>
              📴 Sem internet — ao salvar, o checklist fica guardado no aparelho e será enviado quando a rede voltar.
            </div>
          )}
          <div style={{marginTop:'16px',display:'flex',justifyContent:'flex-end',gap:'10px',alignItems:'center'}}>
            {itens.length>0 && faltam>0 && <span style={{fontSize:'12px',color:'var(--t3)'}}>Faltam {faltam} itens</span>}
            <Btn variant="primary" onClick={salvar} disabled={saving}>
              {saving ? 'Salvando…' : (online ? '💾 Salvar Checklist Diário' : '📴 Salvar no aparelho')}
            </Btn>
          </div>
        </>
      )}
    </div>
  )
}
