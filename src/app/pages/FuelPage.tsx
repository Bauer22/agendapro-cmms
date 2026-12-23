'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Btn, Modal, Input, Select, SelectComCadastro, SH, Empty, KPI, Badge, Textarea, useConfirm } from '@/components/ui'
import { fmtD, td } from '@/lib/utils'
import toast from 'react-hot-toast'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }
type Tab = 'abast'|'entradas'|'despesas'|'placas'|'relatorio'|'custo'

const EXP_CATS = ['Manutenção','Pneus','Seguro','IPVA','Licenciamento','Multa','Lavagem','Peças','Outros']
const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}`

export default function FuelPage({ profile, can }: Props) {
  const [tab, setTab] = useState<Tab>('abast')
  const [records, setRecords]   = useState<any[]>([])
  const [entries, setEntries]   = useState<any[]>([])
  const [expenses, setExpenses] = useState<any[]>([])
  const [custoPond, setCustoPond] = useState<any>(null)  // custo médio ponderado móvel do diesel
  const [veiculos, setVeiculos] = useState<any[]>([])
  const [machines, setMachines] = useState<any[]>([])
  const [motoristas, setMotoristas] = useState<any[]>([])
  const [fornecedores, setFornecedores] = useState<any[]>([])
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState<any>({})
  const [buscaFuel, setBuscaFuel] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  // filtros do relatório
  const [rFrom, setRFrom] = useState(''); const [rTo, setRTo] = useState('')
  const [rVeics, setRVeics] = useState<string[]>([])   // várias placas selecionadas
  const [rTransp, setRTransp] = useState('')           // filtro por transportadora
  const [rMachine, setRMachine] = useState('')       // filtro por máquina
  const [rTipo, setRTipo] = useState<'todos'|'veiculos'|'maquinas'>('todos')  // tipo de frota no relatório
  const { confirm, dialog } = useConfirm()

  useEffect(() => { loadMeta(); loadAll() }, [])

  async function loadMeta() {
    const [v, m, mot, forn] = await Promise.all([
      supabase.from('veiculos').select('id,placa,tipo,transportador_id,transportador_nome').eq('status',true).order('placa'),
      supabase.from('machines').select('id,name,icon,code,entra_no_custo').order('name'),
      supabase.from('cadastros').select('id,nome_razao').eq('is_motorista',true).eq('status',true),
      supabase.from('cadastros').select('id,nome_razao').eq('is_fornecedor',true).eq('status',true),
    ])
    setVeiculos(v.data||[]); setMachines(m.data||[])
    setMotoristas(mot.data||[]); setFornecedores(forn.data||[])
  }

  // Liga/desliga uma máquina do custo mensal de combustível (coluna machines.entra_no_custo).
  // A view v_custo_m3_mensal só soma abastecimentos de máquinas com entra_no_custo = true.
  async function toggleCusto(m:any) {
    const novo = m.entra_no_custo===false ? true : false
    setMachines(prev => prev.map((x:any)=> x.id===m.id ? {...x, entra_no_custo: novo} : x))  // otimista
    const { error } = await supabase.from('machines').update({ entra_no_custo: novo }).eq('id', m.id)
    if (error) {
      setMachines(prev => prev.map((x:any)=> x.id===m.id ? {...x, entra_no_custo: !novo} : x))  // desfaz
      toast.error('Erro: '+error.message)
    } else {
      toast.success(`${m.name}: ${novo?'entra':'NÃO entra'} no custo`)
    }
  }

  async function loadAll() {
    setLoading(true)
    const [r, e, x, cp] = await Promise.all([
      supabase.from('fuel_records').select('*').order('record_date',{ascending:false}).order('record_time',{ascending:false}).order('created_at',{ascending:false}).limit(2000),
      supabase.from('fuel_entries').select('*').order('entry_date',{ascending:false}).order('created_at',{ascending:false}).limit(1000),
      supabase.from('vehicle_expenses').select('*').order('expense_date',{ascending:false}).order('created_at',{ascending:false}).limit(1000),
      supabase.rpc('fn_custo_diesel_ponderado'),
    ])
    if (r.error) toast.error('Erro: '+r.error.message)
    setRecords(r.data||[]); setEntries(e.data||[]); setExpenses(x.data||[])
    if (cp?.data && cp.data[0]) setCustoPond(cp.data[0])
    setLoading(false)
  }

  // ── Estoque = entradas − abastecimentos ──
  // Lê tanto colunas em inglês quanto as legadas em português
  const eLit = (e:any) => parseFloat(e.liters ?? e.litros) || 0
  const eVal = (e:any) => parseFloat(e.total_value ?? e.valor_total) || 0
  const ePri = (e:any) => parseFloat(e.unit_price ?? e.valor_litro) || 0
  const eDat = (e:any) => e.entry_date || e.vencimento || (e.created_at||'').slice(0,10)

  const totalIn   = entries.reduce((s,e)=>s+eLit(e),0)
  const totalOut  = records.reduce((s,r)=>s+(parseFloat(r.liters)||0),0)
  const stock     = totalIn - totalOut
  const avgPrice  = totalIn > 0 ? entries.reduce((s,e)=>s+eVal(e),0)/totalIn : 0
  // Custo médio OFICIAL = ponderado móvel do estoque (fn_custo_diesel_ponderado);
  // cai p/ a média simples das compras só se a função não retornar valor.
  const custoMedioL = (custoPond && +custoPond.custo_medio > 0) ? +custoPond.custo_medio : avgPrice

  function openNew() {
    const now = new Date()
    const hhmm = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`
    if (tab==='abast')    setEditing({ record_date: td(), record_time: hhmm })
    else if (tab==='entradas') setEditing({ entry_date: td() })
    else if (tab==='despesas') setEditing({ expense_date: td(), category:'Manutenção' })
    setModal(true)
  }

  async function save() {
    setSaving(true)
    let error = null

    if (tab === 'abast') {
      if (!editing.liters || parseFloat(editing.liters) <= 0) { toast.error('Informe os litros'); setSaving(false); return }
      if (!editing.veiculo_id && !editing.machine_id) { toast.error('Selecione um veículo OU uma máquina'); setSaving(false); return }
      const ve = veiculos.find(x=>x.id===editing.veiculo_id)
      const ma = machines.find(x=>x.id===editing.machine_id)
      const mo = motoristas.find(x=>x.id===editing.driver_id)
      const lt = parseFloat(editing.liters)
      const up = editing.unit_price ? parseFloat(editing.unit_price) : custoMedioL
      const obj = {
        record_date: editing.record_date||td(), record_time: editing.record_time||null,
        veiculo_id: editing.veiculo_id||null, veiculo_placa: ve?.placa||null,
        machine_id: editing.machine_id||null, machine_name: ma?.name||null,
        km: editing.km ? parseFloat(editing.km) : null,
        hour_meter: editing.hour_meter ? parseFloat(editing.hour_meter) : null,
        liters: lt, unit_price: up || null, total_value: up ? lt*up : null,
        driver_id: editing.driver_id||null, driver_name: mo?.nome_razao||null,
        notes: editing.notes||null, created_by: profile?.display_name||'',
      }
      const res = editing.id
        ? await supabase.from('fuel_records').update(obj).eq('id',editing.id)
        : await supabase.from('fuel_records').insert({...obj, company_id: profile?.company_id||null})
      error = res.error

      // Atualiza o horímetro da MÁQUINA com a abastecida (p/ controle de próxima troca).
      // Só sobe o current_hours se o horímetro informado for maior que o atual.
      if (!error && editing.machine_id && obj.hour_meter != null) {
        const atual = Number(ma?.current_hours) || 0
        if (obj.hour_meter > atual) {
          const { error: eHm } = await supabase.from('machines')
            .update({ current_hours: obj.hour_meter })
            .eq('id', editing.machine_id)
          if (eHm) console.error('Falha ao atualizar horímetro da máquina:', eHm.message)
        }
      }

      // ── DESCONTO NO FRETE ──────────────────────────────────────────
      // Se o abastecimento é de um VEÍCULO DE TRANSPORTADORA, o diesel
      // abate o frete devido: lança um pagamento de frete (frete_pagamentos).
      // Vale tanto p/ NOVO quanto p/ EDIÇÃO — e NUNCA duplica: antes de inserir,
      // apaga o pagamento de frete anterior desta MESMA abastecida (placa + data).
      if (!error && ve?.transportador_id && obj.total_value && obj.total_value > 0) {
        try {
          // remove lançamento(s) de frete anteriores desta abastecida (idempotente)
          await supabase.from('frete_pagamentos').delete()
            .eq('method','Diesel/Abastecimento')
            .eq('payment_date', obj.record_date)
            .eq('transportadora_id', ve.transportador_id)
            .ilike('notes', `%${obj.veiculo_placa||''}%`)
          // insere o lançamento atualizado
          await supabase.from('frete_pagamentos').insert({
            company_id: profile?.company_id||null,
            transportadora_id: ve.transportador_id,
            transportadora_nome: ve.transportador_nome || null,
            payment_date: obj.record_date,
            value: obj.total_value,
            method: 'Diesel/Abastecimento',
            notes: `Abastecimento ${obj.veiculo_placa||''} · ${lt.toLocaleString('pt-BR')}L × ${money(up||0)} — desconto de frete`,
            created_by: profile?.display_name||'',
          })
          toast.success(`Abatido ${money(obj.total_value)} do frete de ${ve.transportador_nome||'transportadora'} 🧾`)
        } catch (e:any) { console.error('Falha ao lançar desconto de frete:', e?.message) }
      }

    } else if (tab === 'entradas') {
      if (!editing.liters || !editing.total_value) { toast.error('Informe litros e valor total'); setSaving(false); return }
      const lt = parseFloat(editing.liters), tv = parseFloat(editing.total_value)
      const fo = fornecedores.find(x=>x.id===editing.supplier_id)
      const obj = {
        entry_date: editing.entry_date||td(), liters: lt, total_value: tv,
        unit_price: lt > 0 ? tv/lt : null,
        supplier_id: editing.supplier_id||null, supplier_name: fo?.nome_razao||null,
        invoice: editing.invoice||null, notes: editing.notes||null,
        created_by: profile?.display_name||'',
      }
      const res = editing.id
        ? await supabase.from('fuel_entries').update(obj).eq('id',editing.id)
        : await supabase.from('fuel_entries').insert({...obj, company_id: profile?.company_id||null})
      error = res.error

    } else if (tab === 'despesas') {
      if (!editing.veiculo_id) { toast.error('Selecione o veículo'); setSaving(false); return }
      if (!editing.value) { toast.error('Informe o valor'); setSaving(false); return }
      const ve = veiculos.find(x=>x.id===editing.veiculo_id)
      const fo = fornecedores.find(x=>x.id===editing.supplier_id)
      const obj = {
        expense_date: editing.expense_date||td(),
        veiculo_id: editing.veiculo_id, veiculo_placa: ve?.placa||null,
        category: editing.category||'Outros', description: editing.description||null,
        value: parseFloat(editing.value),
        supplier_id: editing.supplier_id||null, supplier_name: fo?.nome_razao||null,
        km: editing.km ? parseFloat(editing.km) : null,
        notes: editing.notes||null, created_by: profile?.display_name||'',
      }
      const res = editing.id
        ? await supabase.from('vehicle_expenses').update(obj).eq('id',editing.id)
        : await supabase.from('vehicle_expenses').insert({...obj, company_id: profile?.company_id||null})
      error = res.error
    }

    if (error) { toast.error('Erro: '+error.message); setSaving(false); return }
    toast.success(editing.id ? 'Atualizado ✅' : 'Registrado ✅')
    setSaving(false); setModal(false); loadAll()
  }

  async function del(id: string, tbl: string) {
    if (!await confirm('Excluir este registro?')) return
    const { error } = await supabase.from(tbl).delete().eq('id',id)
    if (error) { toast.error('Erro: '+error.message); return }
    toast.success('Excluído'); loadAll()
  }

  // ── Relatório filtrado ──
  // rTipo: 'todos' | 'veiculos' | 'maquinas'  ·  rVeics: placas selecionadas (várias)
  // rTransp: transportadora  ·  rMachine: máquina específica
  // placas (ids) da transportadora escolhida
  const placasDaTransp = rTransp
    ? veiculos.filter(v => (v.transportador_nome||'') === rTransp).map(v => v.id)
    : []
  // conjunto de veiculo_ids permitidos: seleção manual ∪ placas da transportadora (vazio = todos)
  const veicPermitidos = new Set<string>([...rVeics, ...placasDaTransp])
  const filtraVeic = veicPermitidos.size > 0

  const repRecs = records.filter(r => {
    if (rFrom && r.record_date < rFrom) return false
    if (rTo && r.record_date > rTo) return false
    if (rTipo === 'veiculos' && !r.veiculo_id) return false
    if (rTipo === 'maquinas' && !r.machine_id) return false
    if (filtraVeic && !(r.veiculo_id && veicPermitidos.has(r.veiculo_id))) return false
    if (rMachine && r.machine_id !== rMachine) return false
    return true
  })
  // despesas só existem para veículos; some quando o filtro é de máquinas
  const repExps = (rTipo === 'maquinas' || rMachine) ? [] : expenses.filter(x =>
    (!rFrom || x.expense_date >= rFrom) && (!rTo || x.expense_date <= rTo) &&
    (!filtraVeic || (x.veiculo_id && veicPermitidos.has(x.veiculo_id))))
  const repLiters = repRecs.reduce((s,r)=>s+(parseFloat(r.liters)||0),0)
  const repFuelVal = repRecs.reduce((s,r)=>s+(parseFloat(r.total_value)||0),0)
  const repExpVal = repExps.reduce((s,x)=>s+(parseFloat(x.value)||0),0)

  // agrupa por veículo
  const byVeic: Record<string, {placa:string; liters:number; fuel:number; exp:number}> = {}
  repRecs.forEach(r => {
    const k = r.veiculo_placa || r.machine_name || '—'
    if (!byVeic[k]) byVeic[k] = {placa:k, liters:0, fuel:0, exp:0}
    byVeic[k].liters += parseFloat(r.liters)||0
    byVeic[k].fuel   += parseFloat(r.total_value)||0
  })
  repExps.forEach(x => {
    const k = x.veiculo_placa || '—'
    if (!byVeic[k]) byVeic[k] = {placa:k, liters:0, fuel:0, exp:0}
    byVeic[k].exp += parseFloat(x.value)||0
  })
  const veicRows = Object.values(byVeic).sort((a,b)=>(b.fuel+b.exp)-(a.fuel+a.exp))

  // ── Consolidado por placa/máquina (todo o histórico) ──
  // Km/horas rodados = SOMA DOS DELTAS consecutivos (não MAX-MIN),
  // descartando saltos implausíveis causados por erro de digitação no hodômetro.
  const KM_DELTA_MAX = 5000   // salto máximo aceitável entre 2 abastecimentos (km)
  const HM_DELTA_MAX = 400    // idem para horímetro (horas)

  const placaStats = (() => {
    type Row = { date:string; km:number|null; hm:number|null; liters:number; valor:number }
    const m: Record<string, { unidade:string; isVeic:boolean; rows:Row[]; desp:number }> = {}

    records.forEach(r => {
      const k = r.veiculo_placa || r.machine_name || r.driver_name || '—'
      if (!m[k]) m[k] = { unidade:k, isVeic: !!r.veiculo_placa, rows:[], desp:0 }
      const lt = parseFloat(r.liters) || 0
      const km = parseFloat(r.km)
      const hm = parseFloat(r.hour_meter)
      m[k].rows.push({
        date: r.record_date || '',
        km: km > 0 ? km : null,
        hm: hm > 0 ? hm : null,
        liters: lt,
        valor: (parseFloat(r.total_value) || (lt * (parseFloat(r.unit_price)||0)) || 0),
      })
    })

    expenses.forEach(x => {
      const k = x.veiculo_placa || '—'
      if (!m[k]) m[k] = { unidade:k, isVeic:true, rows:[], desp:0 }
      m[k].desp += parseFloat(x.value) || 0
    })

    // Soma deltas consecutivos ignorando outliers e leituras zeradas/negativas
    function sumDeltas(vals:(number|null)[], maxDelta:number) {
      const clean = vals.filter((v):v is number => v !== null && v > 0)
      let total = 0, used = 0, ignored = 0
      for (let i = 1; i < clean.length; i++) {
        const d = clean[i] - clean[i-1]
        if (d > 0 && d < maxDelta) { total += d; used++ }
        else if (d !== 0) ignored++
      }
      return { total, used, ignored, readings: clean.length }
    }

    return Object.values(m).map(e => {
      const rows = [...e.rows].sort((a,b) => (a.date||'').localeCompare(b.date||''))
      const abast  = e.rows.length
      const litros = e.rows.reduce((s,r) => s + r.liters, 0)
      const custo  = e.rows.reduce((s,r) => s + r.valor, 0)
      const total  = custo + e.desp

      const kmD = sumDeltas(rows.map(r => r.km), KM_DELTA_MAX)
      const hmD = sumDeltas(rows.map(r => r.hm), HM_DELTA_MAX)
      const kmRod = kmD.total
      const hmRod = hmD.total

      return {
        unidade: e.unidade, isVeic: e.isVeic, abast, litros, custo, desp: e.desp, total,
        kmRod, hmRod,
        kmIgnored: kmD.ignored, hmIgnored: hmD.ignored,
        precoMedio: litros > 0 ? custo/litros : 0,
        kmPorL:  kmRod > 0 && litros > 0 ? kmRod/litros : 0,
        custoKm: kmRod > 0 ? total/kmRod : 0,
        lPorH:   hmRod > 0 && litros > 0 ? litros/hmRod : 0,
        custoH:  hmRod > 0 ? total/hmRod : 0,
      }
    }).sort((a,b) => b.total - a.total)
  })()

  const placaTotals = placaStats.reduce((s,p) => ({
    litros: s.litros + p.litros, custo: s.custo + p.custo,
    desp: s.desp + p.desp, total: s.total + p.total,
  }), {litros:0, custo:0, desp:0, total:0})

  async function exportPlacasPDF() {
    try {
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      const doc = new jsPDF({ orientation:'landscape' })
      const { addLogoOnBand } = await import('@/lib/pdf')
      doc.setFillColor(6,13,26); doc.rect(0,0,297,25,'F')
      await addLogoOnBand(doc, 25)
      doc.setTextColor(249,115,22); doc.setFontSize(14); doc.setFont('helvetica','bold')
      doc.text('Industrial8 — Custo por Placa / Máquina', 12, 11)
      doc.setTextColor(148,163,184); doc.setFontSize(8); doc.setFont('helvetica','normal')
      doc.text(`Histórico completo · Gerado em ${new Date().toLocaleDateString('pt-BR')}`, 12, 18)
      doc.setFontSize(6)
      doc.text(`Km rodados = soma dos deltas consecutivos do hodômetro (saltos > ${KM_DELTA_MAX} km descartados)`, 12, 22)
      autoTable(doc, {
        startY: 30,
        head: [['Placa/Máquina','Abast.','Litros','Custo Combustível','Outras Despesas','Custo Total','R$/L','Km rodados','Km/L','R$/km']],
        body: placaStats.map(p => [
          p.unidade, String(p.abast), p.litros.toFixed(1),
          money(p.custo), money(p.desp), money(p.total),
          p.precoMedio > 0 ? p.precoMedio.toFixed(3) : '—',
          p.kmRod > 0 ? p.kmRod.toFixed(0) : '—',
          p.kmPorL > 0 ? p.kmPorL.toFixed(2) : '—',
          p.custoKm > 0 ? p.custoKm.toFixed(2) : '—',
        ]),
        foot: [['TOTAL', String(records.length), placaTotals.litros.toFixed(1),
                money(placaTotals.custo), money(placaTotals.desp), money(placaTotals.total), '', '', '', '']],
        theme:'grid', headStyles:{fillColor:[249,115,22]}, footStyles:{fillColor:[30,58,110]}, styles:{fontSize:8},
      })
      doc.save(`custo_por_placa_${td()}.pdf`)
      toast.success('PDF gerado ✅')
    } catch(e:any) { toast.error('Erro ao gerar PDF: '+e.message) }
  }

  async function exportPDF() {
    try {
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      const doc = new jsPDF()
      const { addLogoOnBand } = await import('@/lib/pdf')
      const now = new Date()
      doc.setFillColor(6,13,26); doc.rect(0,0,210,25,'F')
      await addLogoOnBand(doc, 25)
      doc.setTextColor(249,115,22); doc.setFontSize(14); doc.setFont('helvetica','bold')
      doc.text('Industrial8 — Relatório de Combustível', 12, 11)
      doc.setTextColor(148,163,184); doc.setFontSize(8); doc.setFont('helvetica','normal')
      let fi = ''
      if (rFrom||rTo) fi += `Período: ${rFrom?fmtD(rFrom):'início'} a ${rTo?fmtD(rTo):'hoje'} | `
      if (rTipo==='veiculos') fi += 'Frota: Veículos | '
      else if (rTipo==='maquinas') fi += 'Frota: Máquinas | '
      if (rTransp) fi += `Transportadora: ${rTransp} | `
      if (rVeics.length>0) fi += `Placas: ${veiculos.filter(v=>rVeics.includes(v.id)).map(v=>v.placa).join(', ')} | `
      if (rMachine) fi += `Máquina: ${machines.find(m=>m.id===rMachine)?.name||''}`
      doc.text(fi || `Gerado em ${now.toLocaleDateString('pt-BR')}`, 12, 18)

      autoTable(doc, {
        startY: 30, head: [['Veículo/Máquina','Litros','R$/L médio','Custo Combustível','Outras Despesas','Total']],
        body: veicRows.map(v => [v.placa, v.liters.toFixed(2)+' L', v.liters>0?money(v.fuel/v.liters):'—', money(v.fuel), money(v.exp), money(v.fuel+v.exp)]),
        foot: [['TOTAL', repLiters.toFixed(2)+' L', repLiters>0?money(repFuelVal/repLiters):'—', money(repFuelVal), money(repExpVal), money(repFuelVal+repExpVal)]],
        theme:'grid', headStyles:{fillColor:[249,115,22]}, footStyles:{fillColor:[30,58,110]}, styles:{fontSize:8},
      })

      const y = (doc as any).lastAutoTable.finalY + 8
      autoTable(doc, {
        startY: y, head: [['Data','Veículo/Máquina','KM','Horímetro','Litros','Valor','Motorista']],
        body: repRecs.map(r => [fmtD(r.record_date), r.veiculo_placa||r.machine_name||'—',
          r.km||'—', r.hour_meter||'—', (parseFloat(r.liters)||0).toFixed(2), money(r.total_value), r.driver_name||'—']),
        theme:'striped', headStyles:{fillColor:[30,58,110]}, styles:{fontSize:7},
      })
      doc.save(`combustivel_${td()}.pdf`)
      toast.success('PDF gerado ✅')
    } catch(e:any) { toast.error('Erro ao gerar PDF: '+e.message) }
  }

  const TABS: [Tab,string][] = [['abast','⛽ Abastec.'],['entradas','📥 Entradas'],['despesas','🔧 Despesas'],['placas','🚛 Por Placa'],['relatorio','📊 Relatório'],['custo','💰 Máq. no custo']]

  return (
    <div className="page-enter p-3">
      {dialog}
      <SH label="⛽ Combustível" action={
        tab==='custo' ? null
        : (tab==='relatorio'||tab==='placas') ? <Btn onClick={tab==='placas'?exportPlacasPDF:exportPDF} variant="primary" size="sm">📄 PDF</Btn>
                                              : <Btn onClick={openNew} variant="primary" size="sm">+ Novo</Btn>
      } />

      {/* KPIs de estoque */}
      <div className="grid grid-cols-3 gap-2 mb-2">
        <KPI num={`${stock.toFixed(0)} L`} label="Estoque atual" color={stock<500?'red':'green'} />
        <KPI num={`${totalOut.toFixed(0)} L`} label="Total consumido" color="amber" />
        <KPI num={money(custoMedioL)} label="Custo ponderado/L" color="orange" />
      </div>

      {/* Cálculo do estoque explícito */}
      <div className="rounded-xl px-3 py-2 mb-3 flex items-center justify-center gap-2"
        style={{background:'var(--s1)',border:'1px solid var(--bd)',fontSize:'11px'}}>
        <span style={{color:'var(--gn)',fontWeight:700}}>+{totalIn.toFixed(0)} L</span>
        <span style={{color:'var(--t3)'}}>entradas</span>
        <span style={{color:'var(--t3)'}}>−</span>
        <span style={{color:'var(--am)',fontWeight:700}}>{totalOut.toFixed(0)} L</span>
        <span style={{color:'var(--t3)'}}>abastecidos</span>
        <span style={{color:'var(--t3)'}}>=</span>
        <span style={{color:stock<500?'var(--rd)':'var(--cy)',fontWeight:700}}>{stock.toFixed(1)} L</span>
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1">
        {TABS.map(([t,l]) => (
          <div key={t} onClick={()=>setTab(t)}
            style={{ flexShrink:0, padding:'7px 12px', borderRadius:'10px', fontSize:'11px', fontWeight:700, cursor:'pointer',
              background: tab===t?'rgba(249,115,22,.12)':'var(--s1)',
              border:`1px solid ${tab===t?'rgba(249,115,22,.4)':'var(--bd)'}`,
              color: tab===t?'#f97316':'var(--t2)', whiteSpace:'nowrap' }}>{l}</div>
        ))}
      </div>

      {loading ? <Empty icon="⏳" text="Carregando..." /> : <>

        {/* ═══ ABASTECIMENTOS ═══ */}
        {tab==='abast' && (records.length===0 ? <Empty icon="⛽" text="Nenhum abastecimento registrado." /> : (() => {
          const t = buscaFuel.trim().toLowerCase()
          const lst = !t ? records : records.filter((r:any)=>[r.record_date,r.veiculo_placa,r.machine_name,r.driver_name,r.liters,r.km,r.hm,r.fuel_type,r.total_value].map(x=>(x==null)?'':String(x).toLowerCase()).some(c=>c.includes(t)))
          return (
          <div className="flex flex-col gap-2">
            <input value={buscaFuel} onChange={ev=>setBuscaFuel(ev.target.value)} placeholder="🔍 Buscar por data, placa, máquina, motorista, litros..." className="w-full rounded-xl px-3 py-2 text-xs outline-none mb-1" style={{background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontFamily:'Sora,system-ui,sans-serif'}} />
            {t && <div style={{fontSize:'9px',color:'var(--t3)',marginBottom:'4px'}}>{lst.length} resultado(s)</div>}
            {lst.map(r => (
              <div key={r.id} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                <div className="flex justify-between items-start">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-bold text-sm" style={{color:'var(--cy)'}}>{(parseFloat(r.liters)||0).toFixed(2)} L</span>
                      {r.total_value && <Badge color="orange">{money(r.total_value)}</Badge>}
                    </div>
                    <div className="font-bold text-xs">{r.veiculo_placa || r.machine_name || '—'}</div>
                    <div className="text-xs mt-0.5" style={{color:'var(--t2)'}}>
                      📅 {fmtD(r.record_date)}{r.record_time?' às '+r.record_time.slice(0,5):''}
                      {r.driver_name?' · 🚗 '+r.driver_name:''}
                    </div>
                    <div className="text-xs" style={{color:'var(--t3)'}}>
                      {r.km ? `🛣 ${r.km} km` : ''}{r.km&&r.hour_meter?' · ':''}{r.hour_meter ? `⏱ ${r.hour_meter} h` : ''}
                    </div>
                  </div>
                  <div className="flex gap-1 ml-2">
                    <Btn onClick={()=>{setEditing(r);setModal(true)}} size="sm">✏️</Btn>
                    <Btn onClick={()=>del(r.id,'fuel_records')} variant="danger" size="sm">🗑</Btn>
                  </div>
                </div>
              </div>
            ))}
          </div>
          )
        })())}

        {/* ═══ ENTRADAS ═══ */}
        {tab==='entradas' && (entries.length===0 ? <Empty icon="📥" text="Nenhuma compra de combustível." /> : (() => {
          const t = buscaFuel.trim().toLowerCase()
          const lst = !t ? entries : entries.filter((e:any)=>[e.entry_date,e.supplier_name,e.fuel_type,e.liters,e.total_value,e.unit_price].map(x=>(x==null)?'':String(x).toLowerCase()).some(c=>c.includes(t)))
          return (
          <div className="flex flex-col gap-2">
            <input value={buscaFuel} onChange={ev=>setBuscaFuel(ev.target.value)} placeholder="🔍 Buscar por data, fornecedor, litros, valor..." className="w-full rounded-xl px-3 py-2 text-xs outline-none mb-1" style={{background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontFamily:'Sora,system-ui,sans-serif'}} />
            {t && <div style={{fontSize:'9px',color:'var(--t3)',marginBottom:'4px'}}>{lst.length} resultado(s)</div>}
            {lst.map(e => (
              <div key={e.id} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                <div className="flex justify-between items-start">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-bold text-sm" style={{color:'var(--gn)'}}>+{eLit(e).toFixed(2)} L</span>
                      <Badge color="orange">{money(eVal(e))}</Badge>
                      {ePri(e) > 0 && <span className="text-xs" style={{color:'var(--t3)'}}>{money(ePri(e))}/L</span>}
                    </div>
                    <div className="text-xs" style={{color:'var(--t2)'}}>
                      📅 {fmtD(eDat(e))}{e.supplier_name?' · 🏭 '+e.supplier_name:''}
                    </div>
                    {e.invoice && <div className="text-xs" style={{color:'var(--t3)'}}>📄 NF {e.invoice}</div>}
                  </div>
                  <div className="flex gap-1 ml-2">
                    <Btn onClick={()=>{setEditing(e);setModal(true)}} size="sm">✏️</Btn>
                    <Btn onClick={()=>del(e.id,'fuel_entries')} variant="danger" size="sm">🗑</Btn>
                  </div>
                </div>
              </div>
            ))}
          </div>
          )
        })())}

        {/* ═══ DESPESAS ═══ */}
        {tab==='despesas' && (expenses.length===0 ? <Empty icon="🔧" text="Nenhuma despesa registrada." /> : (() => {
          const t = buscaFuel.trim().toLowerCase()
          const lst = !t ? expenses : expenses.filter((x:any)=>[x.expense_date,x.veiculo_placa,x.machine_name,x.description,x.category,x.total_value].map(v=>(v==null)?'':String(v).toLowerCase()).some(c=>c.includes(t)))
          return (
          <div className="flex flex-col gap-2">
            <input value={buscaFuel} onChange={ev=>setBuscaFuel(ev.target.value)} placeholder="🔍 Buscar por data, placa, descrição, categoria..." className="w-full rounded-xl px-3 py-2 text-xs outline-none mb-1" style={{background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontFamily:'Sora,system-ui,sans-serif'}} />
            {t && <div style={{fontSize:'9px',color:'var(--t3)',marginBottom:'4px'}}>{lst.length} resultado(s)</div>}
            {lst.map(x => (
              <div key={x.id} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                <div className="flex justify-between items-start">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge color="purple">{x.category}</Badge>
                      <span className="font-bold text-sm" style={{color:'var(--cy)'}}>{money(x.value)}</span>
                    </div>
                    <div className="font-bold text-xs">{x.veiculo_placa||'—'}</div>
                    {x.description && <div className="text-xs mt-0.5" style={{color:'var(--t2)'}}>{x.description}</div>}
                    <div className="text-xs" style={{color:'var(--t3)'}}>
                      📅 {fmtD(x.expense_date)}{x.supplier_name?' · 🏭 '+x.supplier_name:''}{x.km?' · 🛣 '+x.km+' km':''}
                    </div>
                  </div>
                  <div className="flex gap-1 ml-2">
                    <Btn onClick={()=>{setEditing(x);setModal(true)}} size="sm">✏️</Btn>
                    <Btn onClick={()=>del(x.id,'vehicle_expenses')} variant="danger" size="sm">🗑</Btn>
                  </div>
                </div>
              </div>
            ))}
          </div>
          )
        })())}

        {/* ═══ POR PLACA ═══ */}
        {tab==='placas' && (placaStats.length===0 ? <Empty icon="🚛" text="Nenhum abastecimento registrado." /> : (
          <>
            <div className="grid grid-cols-3 gap-2 mb-2">
              <KPI num={`${placaTotals.litros.toFixed(0)}L`} label="Litros totais" color="blue" />
              <KPI num={money(placaTotals.custo).replace('R$ ','R$')} label="Combustível" color="orange" />
              <KPI num={money(placaTotals.total).replace('R$ ','R$')} label="Custo total" color="purple" />
            </div>

            <div className="rounded-lg px-3 py-2 mb-3" style={{background:'var(--s2)',border:'1px solid var(--bd)',fontSize:'9px',color:'var(--t3)',lineHeight:1.5}}>
              📐 <b style={{color:'var(--t2)'}}>Como é calculado:</b> Km rodados = soma das diferenças entre leituras
              consecutivas do hodômetro (saltos acima de {KM_DELTA_MAX.toLocaleString('pt-BR')} km são descartados como erro de digitação).
              Custo total = combustível + outras despesas do veículo.
            </div>

            <div className="flex flex-col gap-2">
              {placaStats.map((p,i) => {
                const pct = placaTotals.total > 0 ? (p.total/placaTotals.total*100) : 0
                return (
                  <div key={i} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold" style={{fontSize:'14px',color:'var(--cy)',letterSpacing:'.5px'}}>{p.unidade}</span>
                          <Badge color={p.isVeic?'blue':'purple'}>{p.isVeic?'🚛 Veículo':'⚙️ Máquina'}</Badge>
                        </div>
                        <div className="text-xs mt-0.5" style={{color:'var(--t3)'}}>
                          {p.abast} abastecimento{p.abast!==1?'s':''} · {p.litros.toFixed(1)} L
                          {p.precoMedio>0?` · ${money(p.precoMedio)}/L`:''}
                        </div>
                      </div>
                      <div style={{textAlign:'right'}}>
                        <div className="font-bold text-sm" style={{color:'#f97316'}}>{money(p.total)}</div>
                        <div className="text-xs" style={{color:'var(--t3)'}}>{pct.toFixed(1)}% do total</div>
                      </div>
                    </div>

                    <div style={{height:'5px',background:'rgba(255,255,255,.05)',borderRadius:'3px',overflow:'hidden',marginBottom:'8px'}}>
                      <div style={{height:'100%',width:`${Math.min(pct,100)}%`,background:'linear-gradient(90deg,#f97316,#fb923c)',borderRadius:'3px'}} />
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                      <div className="flex justify-between" style={{fontSize:'11px'}}>
                        <span style={{color:'var(--t3)'}}>⛽ Combustível</span>
                        <span style={{fontWeight:700,color:'var(--cy)'}}>{money(p.custo)}</span>
                      </div>
                      <div className="flex justify-between" style={{fontSize:'11px'}}>
                        <span style={{color:'var(--t3)'}}>🔧 Outras desp.</span>
                        <span style={{fontWeight:700,color:p.desp>0?'var(--pp)':'var(--t3)'}}>{money(p.desp)}</span>
                      </div>
                      {p.kmRod > 0 && <>
                        <div className="flex justify-between" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>🛣 Km rodados</span>
                          <span style={{fontWeight:700}}>{p.kmRod.toLocaleString('pt-BR',{maximumFractionDigits:0})}</span>
                        </div>
                        <div className="flex justify-between" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>📊 Km/L</span>
                          <span style={{fontWeight:700,color:'var(--gn)'}}>{p.kmPorL.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>💰 Custo/km</span>
                          <span style={{fontWeight:700,color:'var(--am)'}}>{money(p.custoKm)}</span>
                        </div>
                      </>}
                      {p.hmRod > 0 && <>
                        <div className="flex justify-between" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>⏱ Horas trab.</span>
                          <span style={{fontWeight:700}}>{p.hmRod.toFixed(1)} h</span>
                        </div>
                        <div className="flex justify-between" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>📊 L/hora</span>
                          <span style={{fontWeight:700,color:'var(--gn)'}}>{p.lPorH.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>💰 Custo/hora</span>
                          <span style={{fontWeight:700,color:'var(--am)'}}>{money(p.custoH)}</span>
                        </div>
                      </>}
                    </div>
                    {(p.kmIgnored > 0 || p.hmIgnored > 0) && (
                      <div style={{fontSize:'9px',color:'var(--am)',marginTop:'6px',display:'flex',alignItems:'center',gap:'4px'}}>
                        ⚠️ {p.kmIgnored + p.hmIgnored} leitura(s) de {p.isVeic?'hodômetro':'horímetro'} descartada(s) por inconsistência
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </>
        ))}

        {/* ═══ RELATÓRIO ═══ */}
        {tab==='relatorio' && (
          <>
            <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              <div style={{fontSize:'9px',fontWeight:700,color:'rgba(249,115,22,.65)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'8px'}}>FILTROS</div>
              <div className="grid grid-cols-2 gap-x-3">
                <Input label="De" value={rFrom} onChange={setRFrom} type="date" />
                <Input label="Até" value={rTo} onChange={setRTo} type="date" />
              </div>
              {/* Tipo de frota: todos / só veículos / só máquinas */}
              <div className="flex gap-1.5 mb-2">
                {([['todos','Todos'],['veiculos','🚛 Veículos'],['maquinas','⚙️ Máquinas']] as [typeof rTipo,string][]).map(([t,l])=>(
                  <div key={t} onClick={()=>{setRTipo(t); if(t==='maquinas'){setRVeics([]);setRTransp('')} if(t==='veiculos')setRMachine('')}}
                    style={{flex:1,textAlign:'center',padding:'6px 8px',borderRadius:'8px',fontSize:'11px',fontWeight:700,cursor:'pointer',
                      background: rTipo===t?'rgba(249,115,22,.12)':'var(--s2)',
                      border:`1px solid ${rTipo===t?'rgba(249,115,22,.4)':'var(--bd)'}`,
                      color: rTipo===t?'#f97316':'var(--t2)'}}>{l}</div>
                ))}
              </div>
              {rTipo!=='maquinas' && (() => {
                const transps = Array.from(new Set(veiculos.map(v=>v.transportador_nome).filter(Boolean))).sort()
                // placas a exibir nos chips: se escolheu transportadora, só as dela
                const placasLista = rTransp ? veiculos.filter(v=>(v.transportador_nome||'')===rTransp) : veiculos
                return (
                  <>
                    <Select label="Transportadora" value={rTransp} onChange={(v:string)=>{setRTransp(v); setRVeics([]); setRMachine('')}}
                      options={[{value:'',label:'Todas as transportadoras'}, ...transps.map((t:string)=>({value:t,label:t}))]} />
                    <div style={{marginTop:'6px'}}>
                      <div className="flex items-center justify-between mb-1">
                        <span style={{fontSize:'10px',fontWeight:700,color:'var(--t2)',textTransform:'uppercase'}}>Placas {rVeics.length>0?`(${rVeics.length})`:'(todas)'}</span>
                        {rVeics.length>0 && <span onClick={()=>setRVeics([])} style={{fontSize:'10px',color:'#f97316',cursor:'pointer',fontWeight:700}}>Limpar</span>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {placasLista.map(v=>{
                          const on = rVeics.includes(v.id)
                          return (
                            <div key={v.id} onClick={()=>{setRMachine(''); setRVeics(prev=>prev.includes(v.id)?prev.filter(x=>x!==v.id):[...prev,v.id])}}
                              style={{fontSize:'10px',fontWeight:700,padding:'4px 9px',borderRadius:'999px',cursor:'pointer',
                                background:on?'rgba(249,115,22,.14)':'var(--s2)',
                                border:`1px solid ${on?'rgba(249,115,22,.45)':'var(--bd)'}`,
                                color:on?'#f97316':'var(--t3)'}}>
                              {on?'✓ ':''}{v.placa}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </>
                )
              })()}
              {rTipo!=='veiculos' && (
                <Select label="Máquina" value={rMachine} onChange={(v:string)=>{setRMachine(v); if(v){setRVeics([]);setRTransp('')}}}
                  options={[{value:'',label:'Todas as máquinas'}, ...machines.map(m=>({value:m.id,label:`${m.icon||'⚙️'} ${m.name}`}))]} />
              )}
              {(rFrom||rTo||rVeics.length>0||rTransp||rMachine||rTipo!=='todos') && <Btn onClick={()=>{setRFrom('');setRTo('');setRVeics([]);setRTransp('');setRMachine('');setRTipo('todos')}} size="sm" variant="secondary">✕ Limpar filtros</Btn>}
            </div>

            <div className="grid grid-cols-3 gap-2 mb-3">
              <KPI num={`${repLiters.toFixed(0)} L`} label="Litros" color="blue" />
              <KPI num={money(repFuelVal)} label="Combustível" color="orange" />
              <KPI num={money(repExpVal)} label="Outras desp." color="purple" />
            </div>

            {veicRows.length===0 ? <Empty icon="📊" text="Nenhum dado no período." /> : (
              <div className="rounded-xl overflow-hidden" style={{border:'1px solid var(--bd)'}}>
                <div className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 46px 60px 68px 64px',background:'var(--s2)',fontSize:'9px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
                  <span>Veículo / Máquina</span><span style={{textAlign:'right'}}>Litros</span><span style={{textAlign:'right'}}>R$/L</span><span style={{textAlign:'right'}}>Comb.</span><span style={{textAlign:'right'}}>Desp.</span>
                </div>
                {veicRows.map((v,i) => (
                  <div key={i} className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 46px 60px 68px 64px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'11px'}}>
                    <span style={{fontWeight:700}}>{v.placa}</span>
                    <span style={{textAlign:'right',color:'var(--t2)'}}>{v.liters.toFixed(1)}</span>
                    <span style={{textAlign:'right',color:'var(--am)'}}>{v.liters>0?money(v.fuel/v.liters).replace('R$ ',''):'—'}</span>
                    <span style={{textAlign:'right',color:'var(--cy)'}}>{money(v.fuel).replace('R$ ','')}</span>
                    <span style={{textAlign:'right',color:'var(--pp)'}}>{money(v.exp).replace('R$ ','')}</span>
                  </div>
                ))}
                <div className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 46px 60px 68px 64px',background:'rgba(249,115,22,.1)',borderTop:'2px solid rgba(249,115,22,.3)',fontSize:'11px',fontWeight:700}}>
                  <span>TOTAL</span>
                  <span style={{textAlign:'right'}}>{repLiters.toFixed(1)}</span>
                  <span style={{textAlign:'right',color:'var(--am)'}}>{repLiters>0?money(repFuelVal/repLiters).replace('R$ ',''):'—'}</span>
                  <span style={{textAlign:'right',color:'var(--cy)'}}>{money(repFuelVal).replace('R$ ','')}</span>
                  <span style={{textAlign:'right',color:'var(--pp)'}}>{money(repExpVal).replace('R$ ','')}</span>
                </div>
              </div>
            )}
          </>
        )}

        {/* ═══ MÁQUINAS NO CUSTO ═══ */}
        {tab==='custo' && (
          <div className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div style={{fontSize:'13px',fontWeight:700,color:'var(--t1)',marginBottom:'4px'}}>Máquinas que entram no custo de combustível</div>
            <div style={{fontSize:'11px',color:'var(--t3)',marginBottom:'12px'}}>Ligado = o combustível desta máquina soma no custo/m³ mensal. Desligado = não entra. Afeta o Gerencial na hora.</div>
            {machines.length===0 ? <Empty icon="⚙️" text="Nenhuma máquina cadastrada." /> : (
              <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
                {machines.map((m:any)=>{
                  const on = m.entra_no_custo!==false
                  return (
                    <div key={m.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'10px',
                      padding:'10px 12px',borderRadius:'12px',background:'var(--s2)',border:`1px solid ${on?'rgba(34,197,94,.35)':'var(--bd)'}`}}>
                      <div style={{display:'flex',alignItems:'center',gap:'10px',minWidth:0}}>
                        <span style={{fontSize:'18px'}}>{m.icon||'⚙️'}</span>
                        <div style={{minWidth:0}}>
                          <div style={{fontSize:'13px',fontWeight:700,color:'var(--t1)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{m.name}</div>
                          {m.code && <div style={{fontSize:'10px',color:'var(--t3)'}}>{m.code}</div>}
                        </div>
                      </div>
                      <button onClick={()=>toggleCusto(m)}
                        style={{flexShrink:0,display:'flex',alignItems:'center',gap:'7px',padding:'6px 12px',borderRadius:'999px',
                          cursor:'pointer',fontSize:'11px',fontWeight:800,border:`1px solid ${on?'#22c55e':'var(--bd)'}`,
                          background: on?'rgba(34,197,94,.14)':'transparent', color: on?'#22c55e':'var(--t3)'}}>
                        <span style={{width:'30px',height:'16px',borderRadius:'999px',background:on?'#22c55e':'var(--bd)',position:'relative',transition:'background .15s'}}>
                          <span style={{position:'absolute',top:'2px',left:on?'16px':'2px',width:'12px',height:'12px',borderRadius:'50%',background:'#fff',transition:'left .15s'}} />
                        </span>
                        {on?'No custo':'Fora'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </>}

      {/* ═══ MODAL ═══ */}
      <Modal open={modal} onClose={()=>setModal(false)}
        title={tab==='abast'?(editing.id?'Editar Abastecimento':'Novo Abastecimento')
              :tab==='entradas'?(editing.id?'Editar Entrada':'Nova Entrada de Combustível')
              :(editing.id?'Editar Despesa':'Nova Despesa de Veículo')}
        footer={<><Btn onClick={()=>setModal(false)}>Cancelar</Btn>
                <Btn onClick={save} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar'}</Btn></>}>

        {tab==='abast' && <>
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="Data *" value={editing.record_date} onChange={(v:string)=>setEditing((e:any)=>({...e,record_date:v}))} type="date" />
            <Input label="Hora" value={editing.record_time} onChange={(v:string)=>setEditing((e:any)=>({...e,record_time:v}))} type="time" />
          </div>
          <SelectComCadastro label="Veículo" tipo="veiculo" value={editing.veiculo_id||''} onChange={(v:string)=>setEditing((e:any)=>({...e,veiculo_id:v,machine_id:''}))}
            options={veiculos.map(v=>({value:v.id,label:`${v.placa} (${v.tipo})`}))}
            companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => loadMeta()} />
          {/* Aviso: veículo de transportadora → desconta do frete */}
          {(() => {
            const ve = veiculos.find(v=>v.id===editing.veiculo_id)
            if (!editing.id && ve?.transportador_id) {
              const lt = parseFloat(editing.liters)||0
              const up = editing.unit_price ? parseFloat(editing.unit_price) : custoMedioL
              const val = lt*up
              return (
                <div className="rounded-lg p-2 mb-2" style={{background:'rgba(47,168,154,.08)',border:'1px solid rgba(47,168,154,.3)',fontSize:'11px',color:'var(--t2)'}}>
                  🧾 Veículo de <b>{ve.transportador_nome}</b>. {val>0 ? <>Vai abater <b style={{color:'var(--cy)'}}>{money(val)}</b> do frete dela.</> : 'O valor do abastecimento será abatido do frete dela.'}
                </div>
              )
            }
            return null
          })()}
          <Select label="Máquina" value={editing.machine_id||''} onChange={(v:string)=>setEditing((e:any)=>({...e,machine_id:v,veiculo_id:''}))}
            options={[{value:'',label:'Nenhuma (é veículo)'}, ...machines.map(m=>({value:m.id,label:`${m.icon||'⚙️'} ${m.name}`}))]} />
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="KM (veículos)" value={editing.km} onChange={(v:string)=>setEditing((e:any)=>({...e,km:v}))} type="number" placeholder="0" />
            <Input label="Horímetro (máquinas)" value={editing.hour_meter} onChange={(v:string)=>setEditing((e:any)=>({...e,hour_meter:v}))} type="number" placeholder="0" />
          </div>
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="Litros *" value={editing.liters} onChange={(v:string)=>setEditing((e:any)=>({...e,liters:v}))} type="number" placeholder="0.00" />
            <Input label={`Preço/L (ponderado: ${money(custoMedioL)})`} value={editing.unit_price} onChange={(v:string)=>setEditing((e:any)=>({...e,unit_price:v}))} type="number" placeholder={custoMedioL.toFixed(4)} />
          </div>
          <SelectComCadastro label="Motorista/Operador" tipo="motorista" value={editing.driver_id||''} onChange={(v:string)=>setEditing((e:any)=>({...e,driver_id:v}))}
            options={motoristas.map(m=>({value:m.id,label:m.nome_razao}))}
            companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => loadMeta()} />
          <Textarea label="Observações" value={editing.notes} onChange={(v:string)=>setEditing((e:any)=>({...e,notes:v}))} rows={2} placeholder="Opcional..." />
        </>}

        {tab==='entradas' && <>
          <Input label="Data *" value={editing.entry_date} onChange={(v:string)=>setEditing((e:any)=>({...e,entry_date:v}))} type="date" />
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="Litros *" value={editing.liters} onChange={(v:string)=>setEditing((e:any)=>({...e,liters:v}))} type="number" placeholder="0.00" />
            <Input label="Valor Total R$ *" value={editing.total_value} onChange={(v:string)=>setEditing((e:any)=>({...e,total_value:v}))} type="number" placeholder="0.00" />
          </div>
          {editing.liters&&editing.total_value&&parseFloat(editing.liters)>0 && (
            <div style={{fontSize:'11px',color:'var(--cy)',fontWeight:700,marginBottom:'8px'}}>
              💧 Preço unitário: {money(parseFloat(editing.total_value)/parseFloat(editing.liters))}/L
            </div>
          )}
          <SelectComCadastro label="Fornecedor" tipo="fornecedor" value={editing.supplier_id||''} onChange={(v:string)=>setEditing((e:any)=>({...e,supplier_id:v}))}
            options={fornecedores.map(f=>({value:f.id,label:f.nome_razao}))}
            companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => loadMeta()} />
          <Input label="Nota Fiscal" value={editing.invoice} onChange={(v:string)=>setEditing((e:any)=>({...e,invoice:v}))} placeholder="Nº da NF" />
          <Textarea label="Observações" value={editing.notes} onChange={(v:string)=>setEditing((e:any)=>({...e,notes:v}))} rows={2} placeholder="Opcional..." />
        </>}

        {tab==='despesas' && <>
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="Data *" value={editing.expense_date} onChange={(v:string)=>setEditing((e:any)=>({...e,expense_date:v}))} type="date" />
            <Select label="Categoria" value={editing.category||'Manutenção'} onChange={(v:string)=>setEditing((e:any)=>({...e,category:v}))} options={EXP_CATS} />
          </div>
          <SelectComCadastro label="Veículo *" tipo="veiculo" value={editing.veiculo_id||''} onChange={(v:string)=>setEditing((e:any)=>({...e,veiculo_id:v}))}
            options={veiculos.map(v=>({value:v.id,label:`${v.placa} (${v.tipo})`}))}
            companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => loadMeta()} />
          <Input label="Descrição" value={editing.description} onChange={(v:string)=>setEditing((e:any)=>({...e,description:v}))} placeholder="Ex: Troca de pneus dianteiros" />
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="Valor R$ *" value={editing.value} onChange={(v:string)=>setEditing((e:any)=>({...e,value:v}))} type="number" placeholder="0.00" />
            <Input label="KM na data" value={editing.km} onChange={(v:string)=>setEditing((e:any)=>({...e,km:v}))} type="number" placeholder="0" />
          </div>
          <SelectComCadastro label="Fornecedor/Oficina" tipo="fornecedor" value={editing.supplier_id||''} onChange={(v:string)=>setEditing((e:any)=>({...e,supplier_id:v}))}
            options={fornecedores.map(f=>({value:f.id,label:f.nome_razao}))}
            companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => loadMeta()} />
          <Textarea label="Observações" value={editing.notes} onChange={(v:string)=>setEditing((e:any)=>({...e,notes:v}))} rows={2} placeholder="Opcional..." />
        </>}
      </Modal>
    </div>
  )
}
