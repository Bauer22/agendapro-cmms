'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Btn, Modal, Input, Select, SelectComCadastro, Textarea, SH, Empty, Badge, useConfirm } from '@/components/ui'
import { fmtD, td } from '@/lib/utils'
import toast from 'react-hot-toast'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

const STATUS_OPTS = [{value:'pending',label:'⏳ Pendente'},{value:'paid',label:'✅ Pago'},{value:'overdue',label:'🔴 Vencido'},{value:'cancelled',label:'⚫ Cancelado'}]
const STATUS_COLOR: Record<string,string> = {pending:'amber',paid:'green',overdue:'red',cancelled:'gray'}
const STATUS_LABEL: Record<string,string> = {pending:'Pendente',paid:'Pago',overdue:'Vencido',cancelled:'Cancelado'}

export default function FinancePage({ profile, can }: Props) {
  const [bills, setBills]       = useState<any[]>([])
  const [saving, setSaving] = useState(false)
  const [centers, setCenters]   = useState<any[]>([])
  const [machines, setMachines] = useState<any[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [loading, setLoad]      = useState(true)
  const [modal, setModal]       = useState(false)
  const [editing, setEdit]      = useState<any>({})
  const [tab, setTab]           = useState('bills')
  const [opModal, setOpModal]   = useState(false)
  const [op, setOp]             = useState<any>({})
  const [fixed, setFixed]       = useState<any[]>([])
  const [fixModal, setFixModal] = useState(false)
  const [editFix, setEditFix]   = useState<any>({})
  const [fStatus, setFStatus]   = useState('')
  const [search, setSearch]     = useState('')
  const [relFrom, setRelFrom]   = useState('')
  const [relTo, setRelTo]       = useState('')
  const [gerando, setGerando]   = useState(false)
  const [relCentro, setRelCentro] = useState('')
  const [relCentros, setRelCentros] = useState<string[]>([])   // multi-seleção de centros de custo
  const [relModo, setRelModo] = useState<'completo'|'bruto'>('completo')  // completo = cada lançamento; bruto = só total por centro
  const [relMaquina, setRelMaquina] = useState('')
  const [relMesesMedia, setRelMesesMedia] = useState('')  // divisor p/ custo médio por centro (ex: 10 meses de produção)
  const [relMesesSel, setRelMesesSel] = useState<string[]>([])  // meses soltos selecionados (YYYY-MM); vazio = usa período por data
  const [relResult, setRelResult] = useState<any>(null)
  // Fase 1 — contas a receber + fluxo de caixa
  const [recs, setRecs]         = useState<any[]>([])   // contas a receber
  const [clientes, setClientes] = useState<any[]>([])
  const [recModal, setRecModal] = useState(false)
  const [editRec, setEditRec]   = useState<any>({})
  const [fluxo, setFluxo]       = useState<any[]>([])   // linhas v_fluxo_caixa
  const { confirm, dialog }     = useConfirm()

  useEffect(() => { load() }, [tab])

  async function load() {
    if (tab === 'bills') {
      const [b, c, s, m] = await Promise.all([
        supabase.from('accounts_payable').select('*').order('created_at',{ascending:false}),
        supabase.from('cost_centers').select('*').eq('active', true),
        supabase.from('cadastros').select('id,nome_razao,nome_fantasia').eq('is_fornecedor',true).eq('status',true),
        supabase.from('machines').select('id,code,name,entra_no_custo').order('name'),
      ])
      setBills(b.data||[]); setCenters(c.data||[]); setSuppliers(s.data||[]); setMachines(m.data||[])
    } else if (tab === 'receber') {
      const [r, c, cli] = await Promise.all([
        supabase.from('accounts_receivable').select('*').order('created_at',{ascending:false}),
        supabase.from('cost_centers').select('*').eq('active', true),
        supabase.from('cadastros').select('id,nome_razao,nome_fantasia').eq('is_cliente',true).eq('status',true),
      ])
      setRecs(r.data||[]); setCenters(c.data||[]); setClientes(cli.data||[])
    } else if (tab === 'caixa') {
      const { data } = await supabase.from('v_fluxo_caixa').select('*')
      setFluxo(data||[])
    } else if (tab === 'fixed') {
      const [f, c2] = await Promise.all([
        supabase.from('fixed_expenses').select('*').order('description'),
        supabase.from('cost_centers').select('*').eq('active', true),
      ])
      setFixed(f.data||[]); setCenters(c2.data||[])
    } else if (tab === 'relatorios') {
      // o relatório precisa de centros, fixas, máquinas e fornecedores juntos
      const [c, f, m, s] = await Promise.all([
        supabase.from('cost_centers').select('*').order('codigo'),
        supabase.from('fixed_expenses').select('*').order('description'),
        supabase.from('machines').select('id,code,name,entra_no_custo').order('name'),
        supabase.from('cadastros').select('id,nome_razao,nome_fantasia').eq('is_fornecedor',true).eq('status',true),
      ])
      setCenters(c.data||[]); setFixed(f.data||[]); setMachines(m.data||[]); setSuppliers(s.data||[])
    } else {
      const { data } = await supabase.from('cost_centers').select('*').order('codigo')
      setCenters(data||[])
    }
    setLoad(false)
  }

  async function saveFixed() {
    if (saving) return
    setSaving(true)
    if (!editFix.description?.trim()) { toast.error('Informe a descrição'); setSaving(false); return }
    if (!editFix.value) { toast.error('Informe o valor'); setSaving(false); return }
    const obj = {
      description: editFix.description.trim(),
      value: parseFloat(editFix.value),
      centro_custo_id: editFix.centro_custo_id||null,
      due_day: parseInt(editFix.due_day)||5,
      active: editFix.active !== false,
      notes: editFix.notes||null,
      // período: nº de parcelas (ex: IPTU em 8x). Vazio = sem fim (gera todo mês).
      parcelas_total: editFix.parcelas_total ? parseInt(editFix.parcelas_total) : null,
      // mês de início da cobrança (YYYY-MM-01). Usado para calcular a parcela atual.
      mes_inicio: editFix.parcelas_total ? (editFix.mes_inicio || null) : null,
    }
    const { error } = editFix.id
      ? await supabase.from('fixed_expenses').update(obj).eq('id', editFix.id)
      : await supabase.from('fixed_expenses').insert({...obj, company_id: profile?.company_id||null})
    if (error) { toast.error('Erro: '+error.message); setSaving(false); return }
    setSaving(false)
    toast.success(editFix.id?'Atualizado ✅':'Despesa fixa criada ✅')
    setFixModal(false); setEditFix({}); load()
  }

  async function gerarMes() {
    const now = new Date()
    const ym = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`
    const ativas = fixed.filter(f => f.active !== false)
    if (ativas.length === 0) { toast.error('Nenhuma despesa fixa ativa'); return }
    // calcula qual parcela cai neste mês, pela diferença entre mes_inicio e o mês atual.
    // retorna 0 se não tem período (conta sem fim → sempre gera).
    const parcelaDoMes = (f:any): number => {
      if (!f.parcelas_total) return 0  // sem fim
      if (!f.mes_inicio) return 1      // tem total mas sem início definido → trata como 1ª
      const [ay, am] = String(f.mes_inicio).split('-').map(Number)
      const diff = (now.getFullYear()-ay)*12 + (now.getMonth()+1 - am)  // meses desde o início
      return diff + 1                  // 1-based
    }
    // pendente = não gerada este mês E (sem fim OU parcela atual dentro do total e >=1)
    const pend = ativas.filter(f => {
      if ((f.last_generated||'').startsWith(ym)) return false
      if (!f.parcelas_total) return true
      const p = parcelaDoMes(f)
      return p >= 1 && p <= f.parcelas_total
    })
    if (pend.length === 0) { toast.error('Nenhuma despesa fixa pendente para gerar neste mês'); return }
    if (!await confirm(`Gerar ${pend.length} lançamento(s) de ${ym} em Contas a Pagar?`)) return

    const rows = pend.map(f => ({
      descricao: f.parcelas_total ? `${f.description} (${parcelaDoMes(f)}/${f.parcelas_total})` : f.description,
      valor: parseFloat(f.value),
      centro_custo_id: f.centro_custo_id,
      due_date: `${ym}-${String(f.due_day||5).padStart(2,'0')}`,
      status: 'pending',
      company_id: profile?.company_id||null,
      created_by: profile?.display_name||'',
      created_at: new Date().toISOString(),
    }))
    const { error } = await supabase.from('accounts_payable').insert(rows)
    if (error) { toast.error('Erro: '+error.message); return }
    // marca o mês gerado e desativa a conta se esta era a última parcela
    for (const f of pend) {
      const terminou = f.parcelas_total && parcelaDoMes(f) >= f.parcelas_total
      await supabase.from('fixed_expenses').update({
        last_generated: `${ym}-01`,
        ...(terminou ? { active: false } : {}),
      }).eq('id', f.id)
    }
    const encerradas = pend.filter(f => f.parcelas_total && parcelaDoMes(f) >= f.parcelas_total).length
    toast.success(`${rows.length} lançamento(s) gerado(s) ✅${encerradas>0?` · ${encerradas} encerrada(s)`:''}`)
    load()
  }

  function imprimirOrdemPagamento(dados: any) {
    const esc = (s:any) => String(s==null?'':s).replace(/[&<>"']/g, (c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c))
    const fmtR = (v:any) => 'R$ ' + Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
    const fmtD2 = (d:string) => d ? new Date(d+'T00:00:00').toLocaleDateString('pt-BR') : '—'
    const linha = (l:string,v:string) => `<tr><td style="padding:8px 12px;color:#555;border-bottom:1px solid #ddd;width:35%">${esc(l)}</td><td style="padding:8px 12px;font-weight:bold;border-bottom:1px solid #ddd">${esc(v)}</td></tr>`
    const html = `
      <html><head><title>Ordem de Pagamento</title></head>
      <body style="font-family:Arial,sans-serif;max-width:640px;margin:20px auto;color:#111">
        <div style="background:#060d1a;color:#fff;padding:18px;border-radius:8px 8px 0 0">
          <h2 style="margin:0;color:#f97316">ORDEM DE PAGAMENTO</h2>
          <div style="font-size:12px;color:#ccc">Pagamento avulso (sem nota fiscal) · Emitido em ${new Date().toLocaleString('pt-BR')}</div>
        </div>
        <table style="width:100%;border-collapse:collapse;border:1px solid #ddd">
          ${linha('Fornecedor / Beneficiário', dados.nomeF)}
          ${linha('Valor a pagar', fmtR(dados.valor))}
          ${linha('Chave PIX', dados.pix || '—')}
          ${linha('Data para pagamento', fmtD2(dados.due_date))}
          ${linha('Centro de Custo', dados.centro || '—')}
          ${linha('Descrição / Referência', dados.descricao || '—')}
          ${linha('Solicitado por', dados.solicitante || '—')}
        </table>
        <div style="margin-top:50px;display:flex;justify-content:space-around;font-size:12px;text-align:center">
          <div>_____________________________<br>Solicitante</div>
          <div>_____________________________<br>Autorização / Financeiro</div>
        </div>
        <div style="margin-top:40px;font-size:10px;color:#888;text-align:center">
          Este documento autoriza o pagamento acima descrito. Confira os dados antes de efetuar.
        </div>
      </body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close(); w.focus(); setTimeout(()=>w.print(), 300) }
  }

  async function salvarOrdemPagamento() {
    if (saving) return
    if (!op.fornecedor_id) { toast.error('Selecione o fornecedor'); return }
    if (!op.valor || parseFloat(String(op.valor)) <= 0) { toast.error('Informe o valor'); return }
    if (!op.due_date) { toast.error('Informe a data de pagamento'); return }
    setSaving(true)
    try {
      const sup = suppliers.find((s:any)=>s.id===op.fornecedor_id)
      const nomeF = sup ? (sup.nome_razao||sup.nome_fantasia) : ''
      const obs = op.pix ? `PIX: ${op.pix}` : ''
      const obj = {
        fornecedor_id: op.fornecedor_id,
        valor: parseFloat(String(op.valor)),
        due_date: op.due_date,
        data_emissao: td(),
        descricao: op.descricao || `Ordem de pagamento — ${nomeF}`,
        observacao: obs,
        centro_custo_id: op.centro_custo_id || null,
        machine_id: op.machine_id || null,
        status: 'pending',
        created_by: profile?.display_name||profile?.email,
        created_at: new Date().toISOString(),
      }
      const { error } = await supabase.from('accounts_payable').insert(obj)
      if (error) throw error
      toast.success('Ordem de pagamento lançada no Financeiro ✅')
      // Imprime automaticamente ao salvar
      const cc = centers.find((x:any)=>x.id===op.centro_custo_id)
      const nomeCentro = cc ? `${cc.codigo} - ${cc.descricao}` : '—'
      imprimirOrdemPagamento({ nomeF, valor: obj.valor, pix: op.pix, due_date: op.due_date, descricao: op.descricao, centro: nomeCentro, solicitante: profile?.display_name||profile?.email })
      setOpModal(false); setOp({}); load()
    } catch(e:any) { toast.error('Erro: '+e.message) }
    finally { setSaving(false) }
  }

  async function saveBill() {
    if (saving) return
    setSaving(true)
    if (!editing.fornecedor_id) { toast.error('Selecione o fornecedor'); setSaving(false); return }
    if (!editing.valor)         { toast.error('Informe o valor'); setSaving(false); return }
    try {
      // Monta SÓ com as colunas reais de accounts_payable — evita vazar campos de
      // outros formulários (centro de custo, etc.) que o estado 'editing' compartilha
      // e que causavam falha no insert ("Load failed" no celular).
      const obj: any = {
        fornecedor_id:    editing.fornecedor_id,
        centro_custo_id:  editing.centro_custo_id || null,
        machine_id:       editing.machine_id || null,
        numero_documento: editing.numero_documento || null,
        valor:            parseFloat(String(editing.valor)) || 0,
        data_emissao:     editing.data_emissao || td(),
        due_date:         editing.due_date || null,
        status:           editing.status || 'pending',
        data_recebimento: editing.status === 'paid' ? (editing.data_recebimento || td()) : null,
        observacao:       editing.observacao || null,
        created_by:       profile?.display_name || profile?.email,
      }
      if (editing.id) {
        const { error } = await supabase.from('accounts_payable').update(obj).eq('id', editing.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('accounts_payable').insert({ ...obj, company_id: profile?.company_id||null, created_at: new Date().toISOString() })
        if (error) throw error
      }
      setSaving(false)
      toast.success('Salvo ✅'); setModal(false); load()
    } catch(e:any) { toast.error('Erro: '+e.message) }
  }

  async function saveCenter() {
    if (saving) return
    setSaving(true)
    if (!editing.descricao) { toast.error('Informe a descrição'); setSaving(false); return }
    try {
      const obj = { ...editing, active: true }
      if (editing.id) {
        const { error: eCc } = await supabase.from('cost_centers').update(obj).eq('id', editing.id)
        if (eCc) { toast.error('Erro: '+eCc.message); setSaving(false); return }
      } else {
        const { error: eCc2 } = await supabase.from('cost_centers').insert(obj)
        if (eCc2) { toast.error('Erro: '+eCc2.message); setSaving(false); return }
      }
      setSaving(false)
      toast.success('Centro de custo salvo ✅'); setModal(false); load()
    } catch(e:any) { toast.error('Erro: '+e.message) }
  }

  async function markPaid(id: string) {
    const { error: ePay } = await supabase.from('accounts_payable').update({ status:'paid', data_recebimento: td() }).eq('id', id)
    if (ePay) { toast.error('Erro: '+ePay.message); return }
    toast.success('Marcado como pago ✅'); load()
  }

  async function del(id: string, tbl: string) {
    if (!await confirm('Excluir este registro?')) return
    const { error: eDel } = await supabase.from(tbl).delete().eq('id', id)
    if (eDel) { toast.error('Erro: '+eDel.message); return }
    toast.success('Excluído'); load()
  }

  // ── Contas a RECEBER ──
  async function saveRec() {
    if (!editRec.valor) { toast.error('Informe o valor'); return }
    const cli = clientes.find(c=>c.id===editRec.cliente_id)
    const obj:any = {
      cliente_id: editRec.cliente_id||null,
      cliente_nome: cli?.nome_fantasia || cli?.nome_razao || editRec.cliente_nome || null,
      centro_custo_id: editRec.centro_custo_id||null,
      numero_documento: editRec.numero_documento||null,
      descricao: editRec.descricao||null,
      valor: parseFloat(String(editRec.valor))||0,
      data_emissao: editRec.data_emissao||td(),
      due_date: editRec.due_date||null,
      status: editRec.status||'pending',
      data_recebimento: editRec.status==='received' ? (editRec.data_recebimento||td()) : null,
      forma: editRec.forma||null,
      observacao: editRec.observacao||null,
      created_by: profile?.display_name||profile?.email,
    }
    if (editRec.id) {
      const { error } = await supabase.from('accounts_receivable').update(obj).eq('id', editRec.id)
      if (error) { toast.error('Erro: '+error.message); return }
    } else {
      const { error } = await supabase.from('accounts_receivable').insert({ ...obj, company_id: profile?.company_id||null, created_at:new Date().toISOString() })
      if (error) { toast.error('Erro: '+error.message); return }
    }
    toast.success('Salvo ✅'); setRecModal(false); setEditRec({}); load()
  }
  async function marcarRecebido(id: string) {
    const { error } = await supabase.from('accounts_receivable').update({ status:'received', data_recebimento: td() }).eq('id', id)
    if (error) { toast.error('Erro: '+error.message); return }
    toast.success('Marcado como recebido ✅'); load()
  }

  // Stats
  const today = td()
  const totalPending = bills.filter(b=>b.status==='pending').reduce((s,b)=>s+(b.valor||0),0)
  const totalOverdue = bills.filter(b=>b.status==='pending'&&b.due_date<today).reduce((s,b)=>s+(b.valor||0),0)
  const totalPaid    = bills.filter(b=>b.status==='paid').reduce((s,b)=>s+(b.valor||0),0)
  // Stats contas a receber
  const recPending = recs.filter(r=>r.status==='pending').reduce((s,r)=>s+(r.valor||0),0)
  const recOverdue = recs.filter(r=>r.status==='pending'&&r.due_date&&r.due_date<today).reduce((s,r)=>s+(r.valor||0),0)
  const recReceived = recs.filter(r=>r.status==='received').reduce((s,r)=>s+(r.valor||0),0)

  const filtered = bills.filter(b => {
    const sup = suppliers.find(s=>s.id===b.fornecedor_id)
    const center = centers.find(c=>c.id===b.centro_custo_id)
    const q = search.toLowerCase()
    if (fStatus && b.status !== fStatus) return false
    if (!q) return true
    const campos = [
      sup?.nome_razao, b.numero_documento, b.descricao, b.valor,
      b.due_date, b.data_emissao, b.data_recebimento, b.status,
      center?.codigo, center?.descricao
    ].map(x => (x===null||x===undefined) ? '' : String(x).toLowerCase())
    return campos.some(c => c.includes(q))
  })


  // Calcula os dados do relatorio (compartilhado: tela, PDF, impressao)
  async function calcularRelatorio() {
    // meses soltos selecionados (YYYY-MM); quando há, o filtro é por esses meses e ignora data inicial/final
    const mesesSel = relMesesSel.slice().sort()
    const usaMeses = mesesSel.length>0
    const mesOk = (d:string) => !usaMeses || mesesSel.includes((d||'').slice(0,7))
    // 1º dia do mês SEGUINTE ao último selecionado (p/ usar com < e cobrir meses de 28/30/31 dias)
    const aposUltimoMes = () => { const [y,m]=mesesSel[mesesSel.length-1].split('-').map(Number); const d=new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01` }

    let q = supabase.from('accounts_payable').select('*').order('due_date',{ascending:true}).limit(50000)
    if (usaMeses) {
      // busca da 1ª à última data possível dos meses escolhidos; filtra em memória por mês
      q = q.gte('due_date', mesesSel[0]+'-01').lt('due_date', aposUltimoMes())
    } else {
      if (relFrom) q = q.gte('due_date', relFrom)
      if (relTo)   q = q.lte('due_date', relTo)
    }
    // multi-seleção de centros: .in() quando há vários; mantém compatível com o Select antigo (relCentro)
    if (relCentros.length>0) q = q.in('centro_custo_id', relCentros)
    else if (relCentro) q = q.eq('centro_custo_id', relCentro)
    if (relMaquina) q = q.eq('machine_id', relMaquina)
    const { data: contas } = await q
    let rows = (contas || []).filter((b:any)=> mesOk(b.due_date))

    const nomeForn = (id:string) => { const s = suppliers.find((x:any)=>x.id===id); return s ? (s.nome_razao||s.nome_fantasia) : '—' }
    const nomeCentro = (id:string) => { const c = centers.find((x:any)=>x.id===id); return c ? `${c.codigo} - ${c.descricao}` : '—' }
    const nomeMaquina = (id:string) => { const m = machines.find((x:any)=>x.id===id); return m ? ((m.code?m.code+' - ':'')+m.name) : null }
    const stLabel = (s:string) => s==='paid'?'Pago':s==='pending'?'Pendente':s==='overdue'?'Vencido':s==='cancelled'?'Cancelado':(s||'—')

    // descrição completa: junta nº documento + descrição + observação/PIX (tudo que o card mostra)
    const descCompleta = (b:any) => {
      const partes = [
        b.numero_documento ? `Nº ${b.numero_documento}` : '',
        b.descricao || '',
        b.observacao || '',
      ].filter(Boolean)
      return partes.join(' · ') || '—'
    }
    const lista = rows.map((b:any)=>({
      due_date: b.due_date, forn: nomeForn(b.fornecedor_id), descricao: descCompleta(b),
      centro: nomeCentro(b.centro_custo_id), maquina: nomeMaquina(b.machine_id)||'—',
      valor: Number(b.valor)||0, status: stLabel(b.status)
    }))

    // ── Despesas fixas (recorrentes) × nº de meses do período ──
    // Com meses soltos: nº de meses = qtd selecionada. Senão: entre data inicial e final.
    let nMeses = 1
    if (usaMeses) {
      nMeses = mesesSel.length
    } else if (relFrom && relTo) {
      const [ya,ma] = relFrom.slice(0,7).split('-').map(Number)
      const [yb,mb] = relTo.slice(0,7).split('-').map(Number)
      nMeses = Math.max(1, (yb-ya)*12 + (mb-ma) + 1)
    }
    const fixasAtivas = (fixed||[]).filter((f:any)=> f.active!==false)
      .filter((f:any)=> relCentros.length>0 ? relCentros.includes(f.centro_custo_id)
                       : relCentro ? f.centro_custo_id===relCentro : true)
    // no modo "máquina" as fixas não têm máquina, então só entram quando não há filtro de máquina
    const fixasValidas = relMaquina ? [] : fixasAtivas
    fixasValidas.forEach((f:any)=>{
      const vMes = Number(f.value)||0
      const vTot = vMes * nMeses
      lista.push({
        due_date: relTo || relFrom || '', forn: '— (fixa)',
        descricao: `${f.description||'Despesa fixa'}${nMeses>1?` (${nMeses} meses × ${moneyBR(vMes)})`:''}`,
        centro: nomeCentro(f.centro_custo_id), maquina: '—',
        valor: vTot, status: 'Fixa'
      })
    })

    // ── Combustível das máquinas (fuel_records) → entra como centro 008 COMBUSTIVEL MAQUINAS ──
    // Só máquinas marcadas "no custo" (machines.entra_no_custo), igual à view do Gerencial.
    // Só busca quando o 008 está na seleção (ou nenhum centro selecionado = todos).
    const CENTRO_008 = 'e38213e0-5175-4540-86df-9af9cd57f700'
    const mostra008 = relCentros.length>0 ? relCentros.includes(CENTRO_008) : (relCentro ? relCentro===CENTRO_008 : true)
    const idsNoCusto = (machines||[]).filter((m:any)=> m.entra_no_custo!==false).map((m:any)=>m.id)
    let fuelRows:any[] = []
    if (mostra008 && idsNoCusto.length>0) {
      let fq = supabase.from('fuel_records').select('record_date,machine_id,liters,total_value').not('machine_id','is',null).limit(50000)
      if (usaMeses) { fq = fq.gte('record_date', mesesSel[0]+'-01').lt('record_date', aposUltimoMes()) }
      else { if (relFrom) fq = fq.gte('record_date', relFrom); if (relTo) fq = fq.lte('record_date', relTo) }
      if (relMaquina) fq = fq.eq('machine_id', relMaquina)   // respeita filtro de máquina
      const { data: fuel } = await fq
      fuelRows = (fuel||[]).filter((fr:any)=> idsNoCusto.includes(fr.machine_id) && mesOk(fr.record_date))
      const nomeCentro008 = nomeCentro(CENTRO_008)
      fuelRows.forEach((fr:any)=>{
        lista.push({
          due_date: fr.record_date, forn: '— (combustível)',
          descricao: `Abastecimento${nomeMaquina(fr.machine_id)?` · ${nomeMaquina(fr.machine_id)}`:''}${fr.liters?` (${Number(fr.liters).toFixed(1)} L)`:''}`,
          centro: nomeCentro008, maquina: nomeMaquina(fr.machine_id)||'—',
          valor: Number(fr.total_value)||0, status: 'Abastec.'
        })
      })
    }

    // ── Matéria-prima (madeira consumida) → estoque_madeira_mensal.custo_materia_prima por mês ──
    // Entra no centro 001 MATERIA PRIMA. Só busca quando o 001 está na seleção (ou nenhum = todos).
    // Igual ao Gerencial: o custo da madeira vem do estoque mensal, não de contas a pagar.
    const CENTRO_001 = 'f8760d62-e338-46dc-a1b0-51e6549dd8e4'
    const mostra001 = relCentros.length>0 ? relCentros.includes(CENTRO_001) : (relCentro ? relCentro===CENTRO_001 : true)
    let madeiraRows:any[] = []
    if (mostra001 && !relMaquina) {   // madeira não tem máquina
      let mq = supabase.from('estoque_madeira_mensal').select('mes,custo_materia_prima,toneladas_consumo').order('mes')
      if (usaMeses) { mq = mq.in('mes', mesesSel) }
      else { const mesIni=(relFrom||'').slice(0,7), mesFim=(relTo||'').slice(0,7); if (mesIni) mq = mq.gte('mes', mesIni); if (mesFim) mq = mq.lte('mes', mesFim) }
      const { data: mad } = await mq
      // dedup por mês (a tabela pode ter linha por company); fica com o maior custo do mês
      const porMes:Record<string,any> = {}
      ;(mad||[]).forEach((r:any)=>{ const m=r.mes; if(!porMes[m] || Number(r.custo_materia_prima)>Number(porMes[m].custo_materia_prima)) porMes[m]=r })
      madeiraRows = Object.values(porMes)
      const nomeCentro001 = nomeCentro(CENTRO_001)
      madeiraRows.forEach((r:any)=>{
        lista.push({
          due_date: r.mes+'-01', forn: '— (madeira)',
          descricao: `Madeira consumida · ${r.mes}${r.toneladas_consumo?` (${Number(r.toneladas_consumo).toFixed(1)} t)`:''}`,
          centro: nomeCentro001, maquina: '—',
          valor: Number(r.custo_materia_prima)||0, status: 'Produção'
        })
      })
    }

    const total = lista.reduce((s:number,b:any)=>s+b.valor,0)

    const porCentro:any = {}
    rows.forEach((b:any)=>{ const k=nomeCentro(b.centro_custo_id); if(!porCentro[k]) porCentro[k]={qtd:0,val:0}; porCentro[k].qtd++; porCentro[k].val+=Number(b.valor)||0 })
    // fixas entram no resumo por centro também (modo bruto)
    fixasValidas.forEach((f:any)=>{ const k=nomeCentro(f.centro_custo_id); if(!porCentro[k]) porCentro[k]={qtd:0,val:0}; porCentro[k].qtd++; porCentro[k].val+=(Number(f.value)||0)*nMeses })
    // combustível (fuel_records) entra no resumo por centro no 008
    if (fuelRows.length>0) { const k=nomeCentro(CENTRO_008); if(!porCentro[k]) porCentro[k]={qtd:0,val:0}; fuelRows.forEach((fr:any)=>{ porCentro[k].qtd++; porCentro[k].val+=Number(fr.total_value)||0 }) }
    // madeira (estoque_madeira_mensal) entra no resumo por centro no 001
    if (madeiraRows.length>0) { const k=nomeCentro(CENTRO_001); if(!porCentro[k]) porCentro[k]={qtd:0,val:0}; madeiraRows.forEach((r:any)=>{ porCentro[k].qtd++; porCentro[k].val+=Number(r.custo_materia_prima)||0 }) }
    const centroRows = Object.keys(porCentro).map(k=>({nome:k,qtd:porCentro[k].qtd,val:porCentro[k].val})).sort((a:any,b:any)=>b.val-a.val)

    const porMaquina:any = {}
    rows.forEach((b:any)=>{ const nm=nomeMaquina(b.machine_id); if(nm){ if(!porMaquina[nm]) porMaquina[nm]={qtd:0,val:0}; porMaquina[nm].qtd++; porMaquina[nm].val+=Number(b.valor)||0 } })
    // combustível por máquina entra no custo por máquina
    fuelRows.forEach((fr:any)=>{ const nm=nomeMaquina(fr.machine_id); if(nm){ if(!porMaquina[nm]) porMaquina[nm]={qtd:0,val:0}; porMaquina[nm].qtd++; porMaquina[nm].val+=Number(fr.total_value)||0 } })
    const maqRows = Object.keys(porMaquina).map(k=>({nome:k,qtd:porMaquina[k].qtd,val:porMaquina[k].val})).sort((a:any,b:any)=>b.val-a.val)

    // ── Custo médio por centro de custo (total ÷ nº de meses que o usuário escolher) ──
    const mesesMedia = Math.max(1, parseInt(relMesesMedia) || nMeses)
    const centroMediaRows = centroRows.map((c:any)=>({ nome:c.nome, total:c.val, media: c.val / mesesMedia }))
    const mediaGeral = { total, media: total / mesesMedia }

    return { lista, total, centroRows, maqRows, modo: relModo, mesesMedia, centroMediaRows, mediaGeral, maquinaSel: !!relMaquina }
  }

  const moneyBR = (v:any) => 'R$ ' + Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
  const fmtDataBR = (d:string) => d ? new Date(d+'T00:00:00').toLocaleDateString('pt-BR') : '—'

  // Ver na tela
  async function verRelatorio() {
    if (gerando) return
    setGerando(true)
    try {
      const r = await calcularRelatorio()
      setRelResult(r)
    } catch (err:any) { toast.error('Erro: ' + (err?.message||err)) }
    finally { setGerando(false) }
  }

  // Baixar PDF
  async function gerarRelatorioFinanceiro() {
    if (gerando) return
    setGerando(true)
    try {
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      const r = await calcularRelatorio()
      const doc = new jsPDF()
      const { addLogoOnBand } = await import('@/lib/pdf')
      doc.setFillColor(6,13,26); doc.rect(0,0,210,24,'F')
      await addLogoOnBand(doc, 24)
      doc.setTextColor(249,115,22); doc.setFontSize(15); doc.setFont('helvetica','bold')
      doc.text('Industrial8 — Relatorio Financeiro', 12, 11)
      doc.setTextColor(200,200,200); doc.setFontSize(9); doc.setFont('helvetica','normal')
      const periodo = relMesesSel.length>0 ? `Meses: ${relMesesSel.slice().sort().join(', ')}` : (relFrom||relTo) ? `Periodo: ${relFrom?fmtDataBR(relFrom):'inicio'} a ${relTo?fmtDataBR(relTo):'hoje'}` : 'Todos os lancamentos'
      doc.text(periodo + ' | Gerado em ' + new Date().toLocaleDateString('pt-BR'), 12, 18)
      let y = 30
      if (r.modo!=='bruto') {
        autoTable(doc, {
          startY: 30,
          head: [['Vencimento','Fornecedor','Descricao','Centro de Custo','Maquina','Valor','Status']],
          body: r.lista.map((b:any)=>[fmtDataBR(b.due_date), b.forn, b.descricao, b.centro, b.maquina, moneyBR(b.valor), b.status]),
          foot: [['TOTAL','','','','', moneyBR(r.total),'']],
          theme:'striped', styles:{fontSize:7}, headStyles:{fillColor:[30,58,110],textColor:[255,255,255]},
          footStyles:{fillColor:[30,58,110],textColor:[255,255,255],fontStyle:'bold'},
        })
        y = (doc as any).lastAutoTable.finalY + 10
      }
      if (r.centroRows.length>0) {
        if (y>250){doc.addPage();y=20}
        doc.setFont('helvetica','bold'); doc.setFontSize(11); doc.setTextColor(0,0,0)
        doc.text('Resumo por Centro de Custo', 12, y)
        autoTable(doc, { startY:y+3, head:[['Centro de Custo','Qtd','Total']], body:r.centroRows.map((c:any)=>[c.nome,String(c.qtd),moneyBR(c.val)]), theme:'grid', styles:{fontSize:8}, headStyles:{fillColor:[59,130,246]} })
        y = (doc as any).lastAutoTable.finalY + 10
      }
      if (r.centroMediaRows && r.centroMediaRows.length>0) {
        if (y>240){doc.addPage();y=20}
        doc.setFont('helvetica','bold'); doc.setFontSize(11); doc.setTextColor(0,0,0)
        doc.text(`Custo medio por Centro de Custo (÷ ${r.mesesMedia} meses)`, 12, y)
        autoTable(doc, { startY:y+3, head:[['Centro de Custo','Total no periodo','Media / mes']],
          body:[...r.centroMediaRows.map((c:any)=>[c.nome, moneyBR(c.total), moneyBR(c.media)]), ['TOTAL', moneyBR(r.mediaGeral.total), moneyBR(r.mediaGeral.media)]],
          theme:'grid', styles:{fontSize:8}, headStyles:{fillColor:[232,130,44]} })
        y = (doc as any).lastAutoTable.finalY + 10
      }
      if (r.maquinaSel && r.maqRows.length>0) {
        if (y>250){doc.addPage();y=20}
        doc.setFont('helvetica','bold'); doc.setFontSize(11); doc.setTextColor(0,0,0)
        doc.text('Custo por Maquina', 12, y)
        autoTable(doc, { startY:y+3, head:[['Maquina','Qtd','Total']], body:r.maqRows.map((m:any)=>[m.nome,String(m.qtd),moneyBR(m.val)]), theme:'grid', styles:{fontSize:8}, headStyles:{fillColor:[34,197,94]} })
      }
      doc.save(`financeiro_${new Date().toISOString().slice(0,10)}.pdf`)
      toast.success('Relatorio gerado')
    } catch (err:any) { toast.error('Erro ao gerar: ' + (err?.message||err)) }
    finally { setGerando(false) }
  }

  // Imprimir
  async function imprimirRelatorio() {
    if (gerando) return
    setGerando(true)
    try {
      const r = await calcularRelatorio()
      const periodo = relMesesSel.length>0 ? `Meses: ${relMesesSel.slice().sort().join(', ')}` : (relFrom||relTo) ? `Periodo: ${relFrom?fmtDataBR(relFrom):'inicio'} a ${relTo?fmtDataBR(relTo):'hoje'}` : 'Todos os lancamentos'
      const th='padding:6px 8px;background:#1e3a6e;color:#fff;font-size:11px;text-align:left'
      const td2='padding:5px 8px;border-bottom:1px solid #ddd;font-size:11px'
      const esc = (s:any) => String(s==null?'':s).replace(/[&<>"']/g, (c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c))
      const linhas = r.lista.map((b:any)=>`<tr><td style="${td2}">${fmtDataBR(b.due_date)}</td><td style="${td2}">${esc(b.forn)}</td><td style="${td2}">${esc(b.descricao)}</td><td style="${td2}">${esc(b.centro)}</td><td style="${td2}">${esc(b.maquina)}</td><td style="${td2};text-align:right">${moneyBR(b.valor)}</td><td style="${td2}">${esc(b.status)}</td></tr>`).join('')
      const centroLinhas = r.centroRows.map((c:any)=>`<tr><td style="${td2}">${esc(c.nome)}</td><td style="${td2}">${c.qtd}</td><td style="${td2};text-align:right">${moneyBR(c.val)}</td></tr>`).join('')
      const maqLinhas = r.maqRows.map((m:any)=>`<tr><td style="${td2}">${esc(m.nome)}</td><td style="${td2}">${m.qtd}</td><td style="${td2};text-align:right">${moneyBR(m.val)}</td></tr>`).join('')
      const mediaLinhas = (r.centroMediaRows||[]).map((c:any)=>`<tr><td style="${td2}">${esc(c.nome)}</td><td style="${td2};text-align:right">${moneyBR(c.total)}</td><td style="${td2};text-align:right;font-weight:bold">${moneyBR(c.media)}</td></tr>`).join('') + `<tr style="font-weight:bold"><td style="${td2}">TOTAL</td><td style="${td2};text-align:right">${moneyBR(r.mediaGeral?.total||0)}</td><td style="${td2};text-align:right">${moneyBR(r.mediaGeral?.media||0)}</td></tr>`
      const html = `<html><head><title>Relatorio Financeiro</title></head><body style="font-family:Arial,sans-serif;max-width:800px;margin:20px auto;color:#111">
        <div style="background:#060d1a;color:#fff;padding:16px;border-radius:8px 8px 0 0"><h2 style="margin:0;color:#f97316">Industrial8 — Relatorio Financeiro</h2><div style="font-size:12px;color:#ccc">${periodo} · Impresso em ${new Date().toLocaleString('pt-BR')}</div></div>
        ${r.modo!=='bruto' ? `<table style="width:100%;border-collapse:collapse;margin-top:10px"><thead><tr><th style="${th}">Vencimento</th><th style="${th}">Fornecedor</th><th style="${th}">Descricao</th><th style="${th}">Centro</th><th style="${th}">Maquina</th><th style="${th};text-align:right">Valor</th><th style="${th}">Status</th></tr></thead><tbody>${linhas}<tr><td colspan="5" style="${td2};font-weight:bold;text-align:right">TOTAL</td><td style="${td2};font-weight:bold;text-align:right">${moneyBR(r.total)}</td><td></td></tr></tbody></table>` : `<div style="margin-top:12px;font-size:13px;font-weight:bold">Total bruto por centro de custo · ${moneyBR(r.total)}</div>`}
        ${r.centroRows.length? `<h3 style="margin-top:24px;color:#3b82f6">Resumo por Centro de Custo</h3><table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">Centro de Custo</th><th style="${th}">Qtd</th><th style="${th};text-align:right">Total</th></tr></thead><tbody>${centroLinhas}</tbody></table>`:''}
        ${(r.centroMediaRows&&r.centroMediaRows.length)? `<h3 style="margin-top:24px;color:#e8822c">Custo medio por Centro de Custo <span style="font-size:12px;color:#888">(÷ ${r.mesesMedia} meses)</span></h3><table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">Centro de Custo</th><th style="${th};text-align:right">Total no periodo</th><th style="${th};text-align:right">Media / mes</th></tr></thead><tbody>${mediaLinhas}</tbody></table>`:''}
        ${(r.maquinaSel && r.maqRows.length)? `<h3 style="margin-top:24px;color:#22c55e">Custo por Maquina</h3><table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">Maquina</th><th style="${th}">Qtd</th><th style="${th};text-align:right">Total</th></tr></thead><tbody>${maqLinhas}</tbody></table>`:''}
      </body></html>`
      const w = window.open('','_blank')
      if (w) { w.document.write(html); w.document.close(); w.focus(); setTimeout(()=>w.print(),300) }
    } catch (err:any) { toast.error('Erro: ' + (err?.message||err)) }
    finally { setGerando(false) }
  }

  return (
    <div>
      {dialog}
      {/* Tabs */}
      <div className="flex gap-1.5 mb-3 overflow-x-auto" style={{scrollbarWidth:'none'}}>
        {[{k:'bills',l:'🔴 A Pagar'},{k:'receber',l:'🟢 A Receber'},{k:'caixa',l:'📆 Caixa'},{k:'fixed',l:'🔁 Fixas'},{k:'centers',l:'📊 Centros'},{k:'relatorios',l:'📄 Relatórios'}].map(t=>(
          <button key={t.k} onClick={()=>setTab(t.k)} className="px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border whitespace-nowrap flex-shrink-0"
            style={{background:tab===t.k?'var(--cy)':'transparent',color:tab===t.k?'#000':'var(--t2)',borderColor:tab===t.k?'var(--cy)':'var(--bd)',fontFamily:'Sora,system-ui,sans-serif'}}>
            {t.l}
          </button>
        ))}
      </div>

      {/* ───────── CONTAS A RECEBER ───────── */}
      {tab==='receber' && (
        <>
          <div className="grid grid-cols-3 gap-1.5 mb-3">
            {[
              {label:'A Receber',value:`R$ ${recPending.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--am)'},
              {label:'Vencido',  value:`R$ ${recOverdue.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--rd)'},
              {label:'Recebido', value:`R$ ${recReceived.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--gn)'},
            ].map(k=>(
              <div key={k.label} className="rounded-xl p-2.5 text-center relative overflow-hidden" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                <div className="absolute top-0 inset-x-0 h-0.5" style={{background:k.color}}/>
                <div className="text-sm font-bold" style={{color:k.color}}>{k.value}</div>
                <div style={{fontSize:'8px',color:'var(--t3)',textTransform:'uppercase'}}>{k.label}</div>
              </div>
            ))}
          </div>
          <div className="flex justify-end mb-2">
            {can('admin')&&<Btn onClick={()=>{setEditRec({status:'pending',data_emissao:td()});setRecModal(true)}} size="sm" variant="primary">+ Nova a receber</Btn>}
          </div>
          {recs.length===0 ? <Empty icon="🟢" text="Nenhuma conta a receber. Clique em + Nova a receber." /> : (
            <div className="flex flex-col gap-2">
              {recs.map(r=>{
                const venc = r.status==='pending' && r.due_date && r.due_date<today
                return (
                  <div key={r.id} className="rounded-xl p-3" style={{background:'var(--s1)',border:`1px solid ${venc?'rgba(239,68,68,.4)':'var(--bd)'}`}}>
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold">{r.cliente_nome||'—'}</div>
                        <div className="text-xs" style={{color:'var(--t3)'}}>{r.descricao||r.numero_documento||'—'} · venc {r.due_date?fmtD(r.due_date):'—'}</div>
                      </div>
                      <div className="text-right" style={{flexShrink:0}}>
                        <div className="text-sm font-bold" style={{color: r.status==='received'?'var(--gn)':(venc?'var(--rd)':'var(--am)')}}>R$ {(+r.valor).toLocaleString('pt-BR',{minimumFractionDigits:2})}</div>
                        <div style={{fontSize:'9px',color:'var(--t3)'}}>{r.status==='received'?'✅ Recebido '+(r.data_recebimento?fmtD(r.data_recebimento):''):(venc?'🔴 Vencido':'⏳ A receber')}</div>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-2 justify-end">
                      {r.status!=='received' && can('admin') && <Btn onClick={()=>marcarRecebido(r.id)} size="sm" variant="primary">✓ Recebido</Btn>}
                      {can('admin') && <Btn onClick={()=>{setEditRec(r);setRecModal(true)}} size="sm" variant="secondary">✏️</Btn>}
                      {can('admin') && <button onClick={()=>del(r.id,'accounts_receivable')} className="text-xs px-2 py-1 rounded-lg cursor-pointer" style={{background:'transparent',color:'var(--rd)',border:'none'}}>🗑️</button>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          <Modal open={recModal} onClose={()=>setRecModal(false)} title={editRec.id?'Editar conta a receber':'Nova conta a receber'}
            footer={<><Btn onClick={()=>setRecModal(false)} variant="secondary" size="md">Cancelar</Btn><Btn onClick={saveRec} variant="primary" size="md">Salvar</Btn></>}>
            <Select label="Cliente" value={editRec.cliente_id||''} onChange={(v:string)=>setEditRec((e:any)=>({...e,cliente_id:v}))}
              options={[{value:'',label:'Selecione...'}, ...clientes.map((c:any)=>({value:c.id,label:c.nome_fantasia||c.nome_razao}))]} />
            <Input label="Descrição" value={editRec.descricao} onChange={(v:string)=>setEditRec((e:any)=>({...e,descricao:v}))} placeholder="Ex.: Venda NF 123" />
            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Nº documento" value={editRec.numero_documento} onChange={(v:string)=>setEditRec((e:any)=>({...e,numero_documento:v}))} placeholder="NF-001" />
              <Input label="Valor R$ *" value={editRec.valor} onChange={(v:string)=>setEditRec((e:any)=>({...e,valor:v}))} type="number" placeholder="0.00" />
            </div>
            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Emissão" value={editRec.data_emissao} onChange={(v:string)=>setEditRec((e:any)=>({...e,data_emissao:v}))} type="date" />
              <Input label="Vencimento" value={editRec.due_date} onChange={(v:string)=>setEditRec((e:any)=>({...e,due_date:v}))} type="date" />
            </div>
            <Select label="Status" value={editRec.status||'pending'} onChange={(v:string)=>setEditRec((e:any)=>({...e,status:v}))}
              options={[{value:'pending',label:'⏳ A receber'},{value:'received',label:'✅ Recebido'}]} />
            {editRec.status==='received' && (
              <div className="grid grid-cols-2 gap-x-3">
                <Input label="Data recebimento" value={editRec.data_recebimento} onChange={(v:string)=>setEditRec((e:any)=>({...e,data_recebimento:v}))} type="date" />
                <Select label="Forma" value={editRec.forma||''} onChange={(v:string)=>setEditRec((e:any)=>({...e,forma:v}))}
                  options={[{value:'',label:'—'},{value:'Dinheiro',label:'Dinheiro'},{value:'PIX',label:'PIX'},{value:'Cartão',label:'Cartão'},{value:'Transferência',label:'Transferência'},{value:'Boleto',label:'Boleto'}]} />
              </div>
            )}
          </Modal>
        </>
      )}

      {/* ───────── FLUXO DE CAIXA ───────── */}
      {tab==='caixa' && (() => {
        const porDia: Record<string,{entrada:number;saida:number}> = {}
        fluxo.forEach((f:any)=>{ const d=f.dia; if(!porDia[d]) porDia[d]={entrada:0,saida:0}; porDia[d][f.tipo as 'entrada'|'saida'] += (+f.valor||0) })
        const dias = Object.keys(porDia).sort((a,b)=>b.localeCompare(a))
        const totEnt = fluxo.filter((f:any)=>f.tipo==='entrada').reduce((s:number,f:any)=>s+(+f.valor||0),0)
        const totSai = fluxo.filter((f:any)=>f.tipo==='saida').reduce((s:number,f:any)=>s+(+f.valor||0),0)
        return (
          <>
            <div className="grid grid-cols-3 gap-1.5 mb-3">
              {[
                {label:'Entradas',value:`R$ ${totEnt.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--gn)'},
                {label:'Saídas',  value:`R$ ${totSai.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--rd)'},
                {label:'Saldo',   value:`R$ ${(totEnt-totSai).toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color: totEnt-totSai>=0?'var(--gn)':'var(--rd)'},
              ].map(k=>(
                <div key={k.label} className="rounded-xl p-2.5 text-center relative overflow-hidden" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                  <div className="absolute top-0 inset-x-0 h-0.5" style={{background:k.color}}/>
                  <div className="text-sm font-bold" style={{color:k.color}}>{k.value}</div>
                  <div style={{fontSize:'8px',color:'var(--t3)',textTransform:'uppercase'}}>{k.label}</div>
                </div>
              ))}
            </div>
            <div style={{fontSize:'10px',color:'var(--t3)',marginBottom:'8px'}}>Entradas = contas a receber recebidas · Saídas = contas a pagar pagas.</div>
            {dias.length===0 ? <Empty icon="📆" text="Sem movimento de caixa ainda." /> : (
              <div className="rounded-xl overflow-hidden" style={{border:'1px solid var(--bd)'}}>
                <div className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 90px 90px 90px',background:'var(--s2)',fontSize:'9px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
                  <span>Dia</span><span style={{textAlign:'right'}}>Entrada</span><span style={{textAlign:'right'}}>Saída</span><span style={{textAlign:'right'}}>Saldo dia</span>
                </div>
                {dias.map(d=>{
                  const ent=porDia[d].entrada, sai=porDia[d].saida
                  return (
                    <div key={d} className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 90px 90px 90px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'11px'}}>
                      <span style={{fontWeight:700}}>{fmtD(d)}</span>
                      <span style={{textAlign:'right',color:'var(--gn)'}}>{ent.toLocaleString('pt-BR',{minimumFractionDigits:2})}</span>
                      <span style={{textAlign:'right',color:'var(--rd)'}}>{sai.toLocaleString('pt-BR',{minimumFractionDigits:2})}</span>
                      <span style={{textAlign:'right',fontWeight:700,color: ent-sai>=0?'var(--gn)':'var(--rd)'}}>{(ent-sai).toLocaleString('pt-BR',{minimumFractionDigits:2})}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )
      })()}

      {tab==='fixed' && (
        <>
          <div className="flex gap-2 mb-3">
            <Btn onClick={()=>{setEditFix({active:true,due_day:5});setFixModal(true)}} variant="secondary" size="sm">+ Nova Fixa</Btn>
            <Btn onClick={gerarMes} variant="primary" size="sm">🔁 Gerar mês atual</Btn>
          </div>
          <div style={{fontSize:'10px',color:'var(--t3)',marginBottom:'8px'}}>
            Despesas recorrentes. Clique em "Gerar mês atual" para lançá-las em Contas a Pagar.
          </div>
          {fixed.length===0 ? <Empty icon="🔁" text="Nenhuma despesa fixa cadastrada." /> : (
            <div className="flex flex-col gap-2">
              {fixed.map(f => {
                const cc = centers.find(x=>x.id===f.centro_custo_id)
                const now = new Date()
                const ym = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`
                const done = (f.last_generated||'').startsWith(ym)
                return (
                  <div key={f.id} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)',opacity:f.active===false?0.55:1}}>
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-bold text-sm">{f.description}</span>
                          {done && <Badge color="green">✓ mês gerado</Badge>}
                          {f.active===false && <Badge color="gray">Inativa</Badge>}
                        </div>
                        <div className="text-xs font-bold" style={{color:'var(--cy)'}}>
                          R$ {(parseFloat(f.value)||0).toLocaleString('pt-BR',{minimumFractionDigits:2})}
                        </div>
                        <div className="text-xs mt-0.5" style={{color:'var(--t3)'}}>
                          📅 Vence dia {f.due_day||5}{cc?' · 📊 '+cc.descricao:''}
                          {f.parcelas_total ? ` · 🔢 ${f.mes_inicio?`parcela ${Math.max(1,(new Date().getFullYear()-Number(String(f.mes_inicio).split('-')[0]))*12 + (new Date().getMonth()+1 - Number(String(f.mes_inicio).split('-')[1])) + 1)}`:''}/${f.parcelas_total}` : ''}
                        </div>
                      </div>
                      <div className="flex gap-1 ml-2">
                        <Btn onClick={()=>{setEditFix(f);setFixModal(true)}} size="sm">✏️</Btn>
                      </div>
                    </div>
                  </div>
                )
              })}
              <div className="rounded-xl p-3 mt-1" style={{background:'rgba(249,115,22,.08)',border:'1px solid rgba(249,115,22,.3)'}}>
                <div className="flex justify-between" style={{fontSize:'13px',fontWeight:700}}>
                  <span>Total mensal fixo</span>
                  <span style={{color:'#f97316'}}>
                    R$ {fixed.filter(f=>f.active!==false).reduce((s,f)=>s+(parseFloat(f.value)||0),0).toLocaleString('pt-BR',{minimumFractionDigits:2})}
                  </span>
                </div>
              </div>
            </div>
          )}

          <Modal open={fixModal} onClose={()=>setFixModal(false)}
            title={editFix.id?'Editar Despesa Fixa':'Nova Despesa Fixa'}
            footer={<><Btn onClick={()=>setFixModal(false)}>Cancelar</Btn><Btn onClick={saveFixed} variant="primary" size="md" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Btn></>}>
            <Input label="Descrição *" value={editFix.description} onChange={(v:string)=>setEditFix((e:any)=>({...e,description:v}))} placeholder="Ex: Aluguel" />
            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Valor R$ *" value={editFix.value} onChange={(v:string)=>setEditFix((e:any)=>({...e,value:v}))} type="number" placeholder="0.00" />
              <Input label="Dia vencimento" value={editFix.due_day} onChange={(v:string)=>setEditFix((e:any)=>({...e,due_day:v}))} type="number" placeholder="5" />
            </div>
            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Nº de parcelas (período)" value={editFix.parcelas_total||''} onChange={(v:string)=>setEditFix((e:any)=>({...e,parcelas_total:v}))} type="number" placeholder="Ex: 8. Vazio = sem fim" />
              {editFix.parcelas_total ? (
                <Input label="Mês de início" value={editFix.mes_inicio? String(editFix.mes_inicio).slice(0,7):''}
                  onChange={(v:string)=>setEditFix((e:any)=>({...e,mes_inicio: v? v+'-01':null}))}
                  type="month" placeholder="AAAA-MM" />
              ) : <div/>}
            </div>
            {editFix.parcelas_total ? (
              <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'-6px',marginBottom:'8px',lineHeight:1.4}}>
                Informe quando a cobrança começou. O sistema calcula sozinho em qual parcela está e encerra quando completar as {editFix.parcelas_total}.
                {!editFix.mes_inicio && ' ⚠️ Sem o mês de início, começa da 1ª parcela.'}
              </div>
            ) : null}
            <Select label="Centro de Custo" value={editFix.centro_custo_id||''} onChange={(v:string)=>setEditFix((e:any)=>({...e,centro_custo_id:v}))}
              options={[{value:'',label:'Nenhum'},...centers.map(c2=>({value:c2.id,label:`${c2.codigo} - ${c2.descricao}`}))]} />
            <Select label="Status" value={editFix.active===false?'0':'1'} onChange={(v:string)=>setEditFix((e:any)=>({...e,active:v==='1'}))}
              options={[{value:'1',label:'✅ Ativa'},{value:'0',label:'⛔ Inativa'}]} />
          </Modal>
        </>
      )}

      {tab==='bills' && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-3 gap-1.5 mb-3">
            {[
              {label:'A Pagar',value:`R$ ${totalPending.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--am)'},
              {label:'Vencido',value:`R$ ${totalOverdue.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--rd)'},
              {label:'Pago',   value:`R$ ${totalPaid.toLocaleString('pt-BR',{minimumFractionDigits:2})}`,color:'var(--gn)'},
            ].map(k=>(
              <div key={k.label} className="rounded-xl p-2.5 text-center relative overflow-hidden" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                <div className="absolute top-0 inset-x-0 h-0.5" style={{background:k.color}}/>
                <div className="text-sm font-bold" style={{color:k.color}}>{k.value}</div>
                <div style={{fontSize:'8px',color:'var(--t3)',textTransform:'uppercase'}}>{k.label}</div>
              </div>
            ))}
          </div>

          <div className="flex gap-2 mb-2">
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="🔍 Buscar por fornecedor, nº doc, descrição, valor, data, centro de custo..."
              className="flex-1 rounded-xl px-3 py-2 text-xs outline-none"
              style={{background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontFamily:'Sora,system-ui,sans-serif'}}
              onFocus={e=>e.target.style.borderColor='var(--cy)'} onBlur={e=>e.target.style.borderColor='var(--bd)'} />
            {can('admin')&&<Btn onClick={()=>{setEdit({status:'pending',data_emissao:td()});setModal(true)}} size="sm" variant="primary">+ Nova</Btn>}
            {can('admin')&&<Btn onClick={()=>{setOp({due_date:td()});setOpModal(true)}} size="sm" variant="secondary">💸 Ordem de Pagamento</Btn>}
          </div>

          {/* Status filter */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 mb-3" style={{scrollbarWidth:'none'}}>
            {[{value:'',label:'Todas'},...STATUS_OPTS.map(s=>({value:s.value,label:STATUS_LABEL[s.value]}))].map(s=>(
              <button key={s.value} onClick={()=>setFStatus(s.value)} className="flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer"
                style={{background:fStatus===s.value?'var(--cy)':'transparent',color:fStatus===s.value?'#000':'var(--t2)',borderColor:fStatus===s.value?'var(--cy)':'var(--bd)',fontFamily:'Sora,system-ui,sans-serif'}}>
                {s.label}
              </button>
            ))}
          </div>

          {loading ? <div className="text-center py-8" style={{color:'var(--t3)'}}>Carregando...</div> : filtered.length===0 ? <Empty icon="💰" text="Nenhuma conta encontrada" /> : (
            <div className="flex flex-col gap-2">
              {filtered.map(b => {
                const sup = suppliers.find(s=>s.id===b.fornecedor_id)
                const center = centers.find(c=>c.id===b.centro_custo_id)
                const isOverdue = b.status==='pending' && b.due_date && b.due_date < today
                const status = isOverdue ? 'overdue' : b.status
                return (
                  <div key={b.id} className="p-2.5 rounded-xl" style={{background:'var(--s1)',border:`1px solid ${isOverdue?'rgba(239,68,68,.4)':'var(--bd)'}`}}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <div className="text-xs font-bold truncate">{sup?.nome_razao||sup?.nome_fantasia||'Fornecedor'}</div>
                          <Badge color={STATUS_COLOR[status] as any}>{STATUS_LABEL[status]}</Badge>
                        </div>
                        <div className="text-xs mt-0.5" style={{color:'var(--t2)'}}>
                          {b.numero_documento&&`Nº ${b.numero_documento} · `}Venc: {fmtD(b.due_date)}
                          {center&&` · ${center.descricao}`}
                        </div>
                        <div className="text-base font-bold mt-1" style={{color:'var(--cy)'}}>
                          R$ {Number(b.valor||0).toLocaleString('pt-BR',{minimumFractionDigits:2})}
                        </div>
                      </div>
                      <div className="flex flex-col gap-1">
                        {b.status==='pending'&&<button onClick={()=>markPaid(b.id)} className="text-xs px-2 py-1 rounded-lg font-bold cursor-pointer" style={{background:'rgba(16,185,129,.15)',color:'var(--gn)',border:'1px solid rgba(16,185,129,.3)'}}>✅ Pagar</button>}
                        {can('admin')&&<button onClick={()=>{setEdit({...b});setModal(true)}} className="text-xs px-2 py-1 rounded-lg cursor-pointer" style={{background:'var(--s2)',color:'var(--t2)',border:'1px solid var(--bd)'}}>✏️</button>}
                        {can('admin')&&<button onClick={()=>del(b.id,'accounts_payable')} className="text-xs px-2 py-1 rounded-lg cursor-pointer" style={{background:'transparent',color:'var(--rd)',border:'none'}}>🗑️</button>}
                      </div>
                    </div>
                    {b.observacao&&<div className="text-xs mt-1.5 px-2 py-1 rounded-lg" style={{background:'var(--s2)',color:'var(--t3)'}}>{b.observacao}</div>}
                  </div>
                )
              })}
            </div>
          )}

          {/* Bill Modal */}
          <Modal open={opModal} onClose={()=>setOpModal(false)} title="💸 Ordem de Pagamento"
            footer={<><Btn onClick={()=>setOpModal(false)}>Cancelar</Btn><Btn onClick={salvarOrdemPagamento} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar e Imprimir'}</Btn></>}>
            <div style={{fontSize:'11px',color:'var(--t3)',marginBottom:'10px'}}>Pagamento avulso (sem NF). Ao salvar, lança no Financeiro e abre a impressão.</div>
            <SelectComCadastro label="Fornecedor / Beneficiário *" tipo="fornecedor" value={op.fornecedor_id||''} onChange={(v:string)=>setOp((e:any)=>({...e,fornecedor_id:v}))}
              options={suppliers.map((s:any)=>({value:s.id,label:s.nome_razao||s.nome_fantasia}))}
              companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={()=>load()} />
            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Valor R$ *" type="number" value={op.valor||''} onChange={(v:string)=>setOp((e:any)=>({...e,valor:v}))} placeholder="0.00" />
              <Input label="Data de Pagamento *" type="date" value={op.due_date||''} onChange={(v:string)=>setOp((e:any)=>({...e,due_date:v}))} />
            </div>
            <Input label="Chave PIX" value={op.pix||''} onChange={(v:string)=>setOp((e:any)=>({...e,pix:v}))} placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória" />
            <Input label="Descrição / Referência" value={op.descricao||''} onChange={(v:string)=>setOp((e:any)=>({...e,descricao:v}))} placeholder="Motivo do pagamento" />
            <Select label="Centro de Custo" value={op.centro_custo_id||''} onChange={(v:string)=>setOp((e:any)=>({...e,centro_custo_id:v}))} options={[{value:'',label:'Selecione...'}, ...centers.map((c:any)=>({value:c.id,label:`${c.codigo} - ${c.descricao}`}))]} />
            <Select label="Máquina (opcional)" value={op.machine_id||''} onChange={(v:string)=>setOp((e:any)=>({...e,machine_id:v||null}))} options={[{value:'',label:'Nenhuma'}, ...machines.map((mq:any)=>({value:mq.id,label:(mq.code?mq.code+' - ':'')+mq.name}))]} />
          </Modal>

          <Modal open={modal&&tab==='bills'} onClose={()=>setModal(false)} title={editing.id?'Editar Conta':'Nova Conta a Pagar'}
            footer={<><Btn onClick={()=>setModal(false)} variant="secondary" size="md">Cancelar</Btn><Btn onClick={saveBill} variant="primary" size="md" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Btn></>}>
            <SelectComCadastro label="Fornecedor *" tipo="fornecedor" value={editing.fornecedor_id||''} onChange={(v:string)=>setEdit((e:any)=>({...e,fornecedor_id:v}))}
              options={suppliers.map(s=>({value:s.id,label:s.nome_razao||s.nome_fantasia}))}
              companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => load()} />
            <Select label="Centro de Custo" value={editing.centro_custo_id} onChange={(v:string)=>setEdit((e:any)=>({...e,centro_custo_id:v}))}
              options={[{value:'',label:'Nenhum'},...centers.map(c=>({value:c.id,label:`${c.codigo} - ${c.descricao}`}))]} />
            <Select label="Maquina (opcional)" value={editing.machine_id||''} onChange={(v:string)=>setEdit((e:any)=>({...e,machine_id:v||null}))} options={[{value:'',label:'Nenhuma'},...machines.map(mq=>({value:mq.id,label:(mq.code?mq.code+' - ':'')+mq.name}))]} />
            <div className="grid grid-cols-2 gap-x-2">
              <Input label="Nº Documento" value={editing.numero_documento} onChange={(v:string)=>setEdit((e:any)=>({...e,numero_documento:v}))} placeholder="NF-001" />
              <Input label="Valor R$ *" value={editing.valor} onChange={(v:string)=>setEdit((e:any)=>({...e,valor:parseFloat(v)||0}))} type="number" placeholder="0.00" />
              <Input label="Emissão" value={editing.data_emissao} onChange={(v:string)=>setEdit((e:any)=>({...e,data_emissao:v}))} type="date" />
              <Input label="Vencimento" value={editing.due_date} onChange={(v:string)=>setEdit((e:any)=>({...e,due_date:v}))} type="date" />
            </div>
            <Select label="Status" value={editing.status} onChange={(v:string)=>setEdit((e:any)=>({...e,status:v}))} options={STATUS_OPTS} />
            {editing.status==='paid'&&<Input label="Data Pagamento" value={editing.data_recebimento} onChange={(v:string)=>setEdit((e:any)=>({...e,data_recebimento:v}))} type="date" />}
            <Textarea label="Observação" value={editing.observacao} onChange={(v:string)=>setEdit((e:any)=>({...e,observacao:v}))} rows={2} />
          </Modal>
        </>
      )}

      {tab==='centers' && (
        <>
          <SH label={`Centros de Custo (${centers.length})`} action={can('admin')&&<Btn onClick={()=>{setEdit({active:true});setModal(true)}} size="sm" variant="primary">+ Novo</Btn>} />
          {centers.length===0 ? <Empty icon="📊" text="Nenhum centro de custo" /> : (
            <div className="flex flex-col gap-2">
              {centers.map(c=>(
                <div key={c.id} className="flex items-center gap-2 p-2.5 rounded-xl" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                  <div className="text-xl">📊</div>
                  <div className="flex-1">
                    <div className="text-xs font-bold">{c.codigo} — {c.descricao}</div>
                    {c.grupo&&<div className="text-xs" style={{color:'var(--t3)'}}>{c.grupo}</div>}
                  </div>
                  {can('admin')&&<button onClick={()=>{setEdit({...c});setModal(true)}} style={{background:'none',border:'none',color:'var(--t2)',cursor:'pointer',fontSize:'14px'}}>✏️</button>}
                  {can('admin')&&<button onClick={()=>del(c.id,'cost_centers')} style={{background:'none',border:'none',color:'var(--rd)',cursor:'pointer',fontSize:'14px'}}>🗑️</button>}
                </div>
              ))}
            </div>
          )}
          <Modal open={modal&&tab==='centers'} onClose={()=>setModal(false)} title={editing.id?'Editar Centro':'Novo Centro de Custo'}
            footer={<><Btn onClick={()=>setModal(false)} variant="secondary" size="md">Cancelar</Btn><Btn onClick={saveCenter} variant="primary" size="md" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Btn></>}>
            <div className="grid grid-cols-2 gap-x-2">
              <Input label="Código" value={editing.codigo} onChange={(v:string)=>setEdit((e:any)=>({...e,codigo:v}))} placeholder="CC-001" />
              <Input label="Grupo" value={editing.grupo} onChange={(v:string)=>setEdit((e:any)=>({...e,grupo:v}))} placeholder="Produção" />
            </div>
            <Input label="Descrição *" value={editing.descricao} onChange={(v:string)=>setEdit((e:any)=>({...e,descricao:v}))} placeholder="Manutenção Geral" />
          </Modal>
        </>
      )}
      {tab==='relatorios' && (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl p-4" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div style={{fontSize:'13px',fontWeight:700,color:'var(--t1)',marginBottom:'10px'}}>📄 Relatório Financeiro</div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <Input label="Data inicial" value={relFrom} onChange={(v:string)=>setRelFrom(v)} type="date" />
              <Input label="Data final" value={relTo} onChange={(v:string)=>setRelTo(v)} type="date" />
              <Select label="Máquina" value={relMaquina} onChange={(v:string)=>setRelMaquina(v)} options={[{value:'',label:'Todas as máquinas'}, ...machines.map((m:any)=>({value:m.id,label:(m.code?m.code+' - ':'')+m.name}))]} />
              <Select label="Tipo de relatório" value={relModo} onChange={(v:string)=>setRelModo(v as any)} options={[{value:'completo',label:'Total completo (cada lançamento)'},{value:'bruto',label:'Total bruto (só o total por centro)'}]} />
              <Input label="Meses para custo médio" value={relMesesMedia} onChange={(v:string)=>setRelMesesMedia(v)} type="text" inputMode="numeric" pattern="[0-9]*" placeholder="Ex: 10 (meses com produção)" />
            </div>

            {/* Guia de MESES SOLTOS — marque os meses que quiser (não precisa ser em sequência). Vazio = usa as datas acima */}
            <div style={{marginBottom:'12px'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'6px'}}>
                <span style={{fontSize:'11px',fontWeight:700,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.4px'}}>Meses {relMesesSel.length>0?`(${relMesesSel.length} selecionado(s) — ignora as datas acima)`:'(usando as datas acima)'}</span>
                {relMesesSel.length>0 && <button onClick={()=>setRelMesesSel([])} style={{fontSize:'11px',color:'var(--cy)',fontWeight:700,background:'none',border:'none',cursor:'pointer'}}>Limpar</button>}
              </div>
              <div style={{display:'flex',flexWrap:'wrap',gap:'6px',padding:'10px',borderRadius:'12px',background:'var(--s2)',border:'1px solid var(--bd)'}}>
                {(() => {
                  // últimos 18 meses a partir de hoje
                  const hoje = new Date(); const meses:string[] = []
                  for (let i=0;i<18;i++){ const d=new Date(hoje.getFullYear(),hoje.getMonth()-i,1); meses.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`) }
                  const NOME=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez']
                  return meses.map(m=>{
                    const on = relMesesSel.includes(m)
                    const [y,mm] = m.split('-').map(Number)
                    return (
                      <button key={m}
                        onClick={()=>setRelMesesSel(prev=> prev.includes(m) ? prev.filter(x=>x!==m) : [...prev, m])}
                        style={{padding:'6px 11px',borderRadius:'999px',fontSize:'11px',fontWeight:700,cursor:'pointer',
                          background:on?'#22c55e':'transparent',color:on?'#fff':'var(--t2)',border:`1px solid ${on?'#22c55e':'var(--bd)'}`}}>
                        {on?'✓ ':''}{NOME[mm-1]}/{String(y).slice(2)}
                      </button>
                    )
                  })
                })()}
              </div>
            </div>

            {/* Guia de centros de custo — marque um ou mais (vazio = todos) */}
            <div style={{marginBottom:'12px'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'6px'}}>
                <span style={{fontSize:'11px',fontWeight:700,color:'var(--t2)',textTransform:'uppercase',letterSpacing:'.4px'}}>Centros de custo {relCentros.length>0?`(${relCentros.length} selecionado(s))`:'(todos)'}</span>
                {relCentros.length>0 && <button onClick={()=>setRelCentros([])} style={{fontSize:'11px',color:'var(--cy)',fontWeight:700,background:'none',border:'none',cursor:'pointer'}}>Limpar</button>}
              </div>
              <div style={{display:'flex',flexWrap:'wrap',gap:'6px',padding:'10px',borderRadius:'12px',background:'var(--s2)',border:'1px solid var(--bd)'}}>
                {centers.filter((c:any)=>c.active!==false).map((c:any)=>{
                  const on = relCentros.includes(c.id)
                  return (
                    <button key={c.id}
                      onClick={()=>setRelCentros(prev=> prev.includes(c.id) ? prev.filter(x=>x!==c.id) : [...prev, c.id])}
                      style={{padding:'6px 11px',borderRadius:'999px',fontSize:'11px',fontWeight:700,cursor:'pointer',
                        background:on?'#3b82f6':'transparent',color:on?'#fff':'var(--t2)',border:`1px solid ${on?'#3b82f6':'var(--bd)'}`}}>
                      {on?'✓ ':''}{c.codigo} - {c.descricao}
                    </button>
                  )
                })}
                {centers.length===0 && <span style={{fontSize:'11px',color:'var(--t3)'}}>Nenhum centro cadastrado.</span>}
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Btn onClick={verRelatorio} variant="primary" size="md" disabled={gerando}>{gerando?'Carregando...':'🔍 Ver na Tela'}</Btn>
              <Btn onClick={imprimirRelatorio} size="md" disabled={gerando}>🖨️ Imprimir</Btn>
              <Btn onClick={gerarRelatorioFinanceiro} size="md" disabled={gerando}>📄 Baixar PDF</Btn>
            </div>
          </div>

          {relResult && (
            <div className="rounded-2xl p-4" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              {relResult.modo!=='bruto' && (<>
              <div style={{fontSize:'12px',fontWeight:700,color:'var(--cy)',marginBottom:'8px'}}>Contas do Período ({relResult.lista.length})</div>
              <div style={{overflowX:'auto'}}>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:'11px'}}>
                  <thead><tr style={{background:'var(--s2)'}}>
                    {['Vencimento','Fornecedor','Descrição','Centro','Máquina','Valor','Status'].map(h=>(
                      <th key={h} style={{padding:'6px 8px',textAlign:'left',color:'var(--t2)',borderBottom:'1px solid var(--bd)'}}>{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {relResult.lista.map((b:any,i:number)=>(
                      <tr key={i} style={{borderBottom:'1px solid var(--bd)'}}>
                        <td style={{padding:'5px 8px',color:'var(--t1)'}}>{fmtDataBR(b.due_date)}</td>
                        <td style={{padding:'5px 8px',color:'var(--t1)'}}>{b.forn}</td>
                        <td style={{padding:'5px 8px',color:'var(--t1)'}}>{b.descricao}</td>
                        <td style={{padding:'5px 8px',color:'var(--t3)'}}>{b.centro}</td>
                        <td style={{padding:'5px 8px',color:'var(--t3)'}}>{b.maquina}</td>
                        <td style={{padding:'5px 8px',textAlign:'right',fontWeight:600,color:'var(--t1)'}}>{moneyBR(b.valor)}</td>
                        <td style={{padding:'5px 8px',color:'var(--t2)'}}>{b.status}</td>
                      </tr>
                    ))}
                    <tr style={{background:'var(--s2)',fontWeight:700}}>
                      <td colSpan={5} style={{padding:'6px 8px',textAlign:'right',color:'var(--t1)'}}>TOTAL</td>
                      <td style={{padding:'6px 8px',textAlign:'right',color:'var(--cy)'}}>{moneyBR(relResult.total)}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              </>)}

              {relResult.modo==='bruto' && (
                <div style={{fontSize:'12px',fontWeight:700,color:'var(--cy)',marginBottom:'8px'}}>Total bruto por centro de custo — {relResult.centroRows.length} centro(s) · {moneyBR(relResult.total)}</div>
              )}

              {relResult.centroRows.length>0 && (<>
                <div style={{fontSize:'12px',fontWeight:700,color:'#3b82f6',margin:'16px 0 8px'}}>Resumo por Centro de Custo</div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:'11px'}}>
                  <thead><tr style={{background:'var(--s2)'}}><th style={{padding:'6px 8px',textAlign:'left',color:'var(--t2)'}}>Centro</th><th style={{padding:'6px 8px',textAlign:'left',color:'var(--t2)'}}>Qtd</th><th style={{padding:'6px 8px',textAlign:'right',color:'var(--t2)'}}>Total</th></tr></thead>
                  <tbody>{relResult.centroRows.map((c:any,i:number)=>(<tr key={i} style={{borderBottom:'1px solid var(--bd)'}}><td style={{padding:'5px 8px',color:'var(--t1)'}}>{c.nome}</td><td style={{padding:'5px 8px',color:'var(--t1)'}}>{c.qtd}</td><td style={{padding:'5px 8px',textAlign:'right',color:'var(--t1)'}}>{moneyBR(c.val)}</td></tr>))}</tbody>
                </table>
              </>)}

              {relResult.centroMediaRows && relResult.centroMediaRows.length>0 && (<>
                <div style={{fontSize:'12px',fontWeight:700,color:'#e8822c',margin:'16px 0 4px'}}>Custo médio por centro de custo</div>
                <div style={{fontSize:'10.5px',color:'var(--t3)',marginBottom:'8px'}}>Total ÷ {relResult.mesesMedia} {relResult.mesesMedia===1?'mês':'meses'} de produção</div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:'11px'}}>
                  <thead><tr style={{background:'var(--s2)'}}>
                    <th style={{padding:'6px 8px',textAlign:'left',color:'var(--t2)'}}>Centro</th>
                    <th style={{padding:'6px 8px',textAlign:'right',color:'var(--t2)'}}>Total no período</th>
                    <th style={{padding:'6px 8px',textAlign:'right',color:'var(--t2)'}}>Média / mês</th>
                  </tr></thead>
                  <tbody>
                    {relResult.centroMediaRows.map((c:any,i:number)=>(
                      <tr key={i} style={{borderBottom:'1px solid var(--bd)'}}>
                        <td style={{padding:'5px 8px',color:'var(--t1)'}}>{c.nome}</td>
                        <td style={{padding:'5px 8px',textAlign:'right',color:'var(--t1)'}}>{moneyBR(c.total)}</td>
                        <td style={{padding:'5px 8px',textAlign:'right',fontWeight:700,color:'#e8822c'}}>{moneyBR(c.media)}</td>
                      </tr>
                    ))}
                    <tr style={{background:'var(--s2)',fontWeight:700}}>
                      <td style={{padding:'6px 8px',color:'var(--t1)'}}>TOTAL</td>
                      <td style={{padding:'6px 8px',textAlign:'right',color:'var(--t1)'}}>{moneyBR(relResult.mediaGeral.total)}</td>
                      <td style={{padding:'6px 8px',textAlign:'right',color:'#e8822c'}}>{moneyBR(relResult.mediaGeral.media)}</td>
                    </tr>
                  </tbody>
                </table>
              </>)}

              {relResult.maquinaSel && relResult.maqRows.length>0 && (<>
                <div style={{fontSize:'12px',fontWeight:700,color:'#22c55e',margin:'16px 0 8px'}}>Custo por Máquina</div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:'11px'}}>
                  <thead><tr style={{background:'var(--s2)'}}><th style={{padding:'6px 8px',textAlign:'left',color:'var(--t2)'}}>Máquina</th><th style={{padding:'6px 8px',textAlign:'left',color:'var(--t2)'}}>Qtd</th><th style={{padding:'6px 8px',textAlign:'right',color:'var(--t2)'}}>Total</th></tr></thead>
                  <tbody>{relResult.maqRows.map((m:any,i:number)=>(<tr key={i} style={{borderBottom:'1px solid var(--bd)'}}><td style={{padding:'5px 8px',color:'var(--t1)'}}>{m.nome}</td><td style={{padding:'5px 8px',color:'var(--t1)'}}>{m.qtd}</td><td style={{padding:'5px 8px',textAlign:'right',color:'var(--t1)'}}>{moneyBR(m.val)}</td></tr>))}</tbody>
                </table>
              </>)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
