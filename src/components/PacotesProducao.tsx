'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Btn, Modal, Input, Select, SH, Empty, KPI, Badge, Textarea, useConfirm } from '@/components/ui'
import LaminaCalc from '@/components/LaminaCalc'
import PacotesProducao from '@/components/PacotesProducao'
import { fmtD, td } from '@/lib/utils'
import toast from 'react-hot-toast'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }
type Tab = 'pacotes'|'lancamentos'|'relatorio'|'estoque'|'folha'

const WOOD_CLASSES = ['12 a 18','18 a 24','24 a 35']
const CONV_DEFAULT = 1.4  // fallback: m³ ÷ 1,4 = toneladas (parâmetro conv_tanque_tons da system_config)
const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}`

export default function ProductionPage({ profile, can }: Props) {
  const [tab, setTab] = useState<Tab>('lancamentos')
  const [records, setRecords] = useState<any[]>([])
  const [woodEntries, setWoodEntries] = useState<any[]>([])
  const [estoqueMensal, setEstoqueMensal] = useState<any[]>([])  // preço médio ponderado por mês (mesmo do Gerencial)
  const [estoqueProd, setEstoqueProd] = useState<any[]>([])
  const [vendasProd, setVendasProd] = useState<any[]>([])
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState<any>({})
  const [view, setView] = useState<any>(null)
  const [buscaProd, setBuscaProd] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [CONV, setCONV] = useState(CONV_DEFAULT)  // carregado da system_config
  const [rFrom, setRFrom] = useState(''); const [rTo, setRTo] = useState('')
  const [rClass, setRClass] = useState('')
  const { confirm, dialog } = useConfirm()

  useEffect(() => { load() }, [])
  // recarrega os dados ao entrar nas abas que dependem do production_records
  // (ex.: depois de editar pacotes na aba Pacotes, o Relatório/Lançamentos reflete na hora)
  useEffect(() => {
    if (tab==='relatorio' || tab==='lancamentos' || tab==='estoque') load()
  }, [tab])

  async function load() {
    setLoading(true)
    const [p, w, cfg, est, estP, vend] = await Promise.all([
      supabase.from('production_records').select('*').order('prod_date',{ascending:false}).order('created_at',{ascending:false}).limit(300),
      supabase.from('wood_entries').select('data_entrada,weight_tons,peso_liquido,total_value,unit_value,volume_m3').limit(1000),
      supabase.from('system_config').select('valor').eq('chave','conv_tanque_tons').maybeSingle(),
      supabase.from('estoque_madeira_mensal').select('mes,preco_medio'),
      supabase.from('v_estoque_produtos').select('*'),
      supabase.from('sales_orders').select('sale_date,product_name,volume_m3,weight_tons,client_name').eq('status','active').in('product_name',['LÂMINAS','CAVACO']).order('sale_date',{ascending:false}).limit(500),
    ])
    if (cfg?.data?.valor && +cfg.data.valor > 0) setCONV(+cfg.data.valor)
    if (p.error) toast.error('Erro: '+p.error.message)
    setRecords(p.data||[])
    setWoodEntries(w.data||[])
    setEstoqueMensal(est?.data||[])
    setEstoqueProd(estP?.data||[])
    setVendasProd(vend?.data||[])
    setLoading(false)
  }

  // ── Custo médio da tonelada de madeira (entradas) ──
  function woodTons(w:any) { return parseFloat(w.weight_tons) || parseFloat(w.peso_liquido) || 0 }
  function woodValue(w:any) {
    if (w.total_value) return parseFloat(w.total_value)
    if (w.unit_value && w.volume_m3) return parseFloat(w.unit_value)*parseFloat(w.volume_m3)
    return 0
  }
  const filteredWood = woodEntries.filter(w =>
    (!rFrom || (w.data_entrada||'') >= rFrom) && (!rTo || (w.data_entrada||'') <= rTo))
  const totalWoodTons = filteredWood.reduce((s,w)=>s+woodTons(w),0)
  const totalWoodVal  = filteredWood.reduce((s,w)=>s+woodValue(w),0)
  const avgTonPrice   = totalWoodTons > 0 ? totalWoodVal/totalWoodTons : 0

  // Preço ponderado do mês (mesmo do Gerencial); se não houver, usa o médio das entradas como fallback
  function precoMesPonderado(mes:string) {
    const e = estoqueMensal.find((x:any)=>x.mes===mes)
    return (e && +e.preco_medio>0) ? +e.preco_medio : avgTonPrice
  }
  function calc(r:any) {
    const tank = parseFloat(r.tank_m3)||0
    const prod = parseFloat(r.produced_m3)||0
    const tons = tank / CONV
    const yieldPct = prod > 0 ? tank/prod : 0        // renda = m³ tanque ÷ m³ produzido
    const mes = (r.prod_date||'').slice(0,7)
    const preco = precoMesPonderado(mes)              // preço médio ponderado (com estoque), igual ao Gerencial
    const cost = tons * preco                          // custo total da madeira consumida
    const costPerM3 = prod > 0 ? cost/prod : 0        // custo por m³ produzido
    return { tons, yieldPct, cost, costPerM3 }
  }

  function openNew() {
    setEditing({ prod_date: td(), wood_class:'18 a 24' })
    setModal(true)
  }

  async function save() {
    if (!editing.tank_m3 || parseFloat(editing.tank_m3) <= 0) { toast.error('Informe os m³ do tanque'); return }
    if (!editing.produced_m3 || parseFloat(editing.produced_m3) <= 0) { toast.error('Informe os m³ produzidos'); return }
    setSaving(true)
    const tank = parseFloat(editing.tank_m3), prod = parseFloat(editing.produced_m3)
    const obj = {
      prod_date: editing.prod_date||td(),
      shift: editing.shift||null,
      tank_m3: tank,
      tank_tons: tank/CONV,
      wood_class: editing.wood_class||null,
      produced_m3: prod,
      yield_pct: prod > 0 ? tank/prod : null,
      cavaco_m3: editing.cavaco_m3 ? parseFloat(editing.cavaco_m3) : null,
      notes: editing.notes||null,
      created_by: profile?.display_name||'',
    }
    const { error } = editing.id
      ? await supabase.from('production_records').update({...obj, updated_by: profile?.display_name, updated_at: new Date().toISOString()}).eq('id',editing.id)
      : await supabase.from('production_records').insert({...obj, company_id: profile?.company_id||null})
    if (error) { toast.error('Erro: '+error.message); setSaving(false); return }
    // Recalcula o estoque de madeira do mês da produção (mantém o custo de matéria-prima atualizado)
    try {
      const mesProd = (obj.prod_date||'').slice(0,7)
      if (mesProd) await supabase.rpc('fn_refechar_cascata', { p_mes_inicial: mesProd })
    } catch (e) { /* silencioso */ }
    toast.success(editing.id?'Atualizado ✅':'Produção registrada ✅')
    setSaving(false); setModal(false); load()
  }

  async function del(id:string) {
    if (!await confirm('Excluir este lançamento?')) return
    // Guarda o mês do registro antes de excluir, para recalcular o estoque depois
    const reg = records.find((r:any)=>r.id===id)
    const mesProd = reg?.prod_date ? String(reg.prod_date).slice(0,7) : null
    const { error } = await supabase.from('production_records').delete().eq('id',id)
    if (error) { toast.error('Erro: '+error.message); return }
    try {
      if (mesProd) await supabase.rpc('fn_refechar_cascata', { p_mes_inicial: mesProd })
    } catch (e) { /* silencioso */ }
    toast.success('Excluído'); load()
  }

  // ── Relatório filtrado ──
  const rep = records.filter(r =>
    (!rFrom || r.prod_date >= rFrom) && (!rTo || r.prod_date <= rTo) &&
    (!rClass || r.wood_class === rClass))
  const repTank = rep.reduce((s,r)=>s+(parseFloat(r.tank_m3)||0),0)
  const repProd = rep.reduce((s,r)=>s+(parseFloat(r.produced_m3)||0),0)
  const repCav  = rep.reduce((s,r)=>s+(parseFloat(r.cavaco_m3)||0),0)
  const repTons = repTank / CONV
  const repCost = rep.reduce((s,r)=>s+calc(r).cost,0)  // soma do custo ponderado de cada lançamento (igual ao Gerencial)
  const repYield = repProd > 0 ? repTank/repProd : 0
  const repCostM3 = repProd > 0 ? repCost/repProd : 0

  // Média mês corrente
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]
  const monthRecs = records.filter(r => r.prod_date >= monthStart)
  const monthProd = monthRecs.reduce((s,r)=>s+(parseFloat(r.produced_m3)||0),0)
  // Custo médio ponderado do MÊS ATUAL (da estoque_madeira_mensal) p/ o KPI do cabeçalho
  const mesAtualYM = new Date().toISOString().slice(0,7)
  const custoMesAtual = precoMesPonderado(mesAtualYM)

  // ── Folha em branco: MEDIÇÃO DOS TANQUES DE COZIMENTO — 7 dias ──
  function imprimirFolhaTanques() {
    const bd = 'border:1px solid #333'
    const th = `${bd};padding:3px 4px;background:#f0f0f0;font-size:9px;text-align:center;font-weight:bold`
    const cell = `${bd};height:20px`
    const lbl = `${bd};padding:3px 4px;font-size:9px;background:#fafafa;font-weight:bold;text-align:center`
    const DIAS = ['DIA 1','DIA 2','DIA 3','DIA 4','DIA 5','DIA 6','DIA 7']

    // quadro: cada LINHA é uma medida (alturas/comprimento/resultado), cada COLUNA é um dia
    const quadro = (titulo:string, nAlturas:number, ultimaLinha:string) => {
      const header = `
        <tr>
          <th style="${th};width:16%;text-align:left">${titulo}</th>
          ${DIAS.map(d=>`<th style="${th}">${d}</th>`).join('')}
        </tr>`
      const linhaMadeira = `
        <tr><td style="${lbl};text-align:left">Madeira / Larg</td>${DIAS.map(()=>`<td style="${cell}"></td>`).join('')}</tr>`
      const alturas = Array.from({length:nAlturas}).map((_,i)=>`
        <tr><td style="${lbl}">Altura ${i+1}</td>${DIAS.map(()=>`<td style="${cell}"></td>`).join('')}</tr>`).join('')
      const comp = `<tr><td style="${lbl}">Comprimento</td>${DIAS.map(()=>`<td style="${cell}"></td>`).join('')}</tr>`
      const res = `<tr><td style="${lbl};background:#dce6f5">${ultimaLinha}</td>${DIAS.map(()=>`<td style="${cell};background:#eef3fb"></td>`).join('')}</tr>`
      return `
        <table style="width:100%;border-collapse:collapse;margin-bottom:10px">
          ${header}${linhaMadeira}${alturas}${comp}${res}
        </table>`
    }

    const html = `
      <html><head><title>Medição dos Tanques — 7 dias</title>
      <style>@page{size:A4 portrait;margin:8mm} body{font-family:Arial,sans-serif;margin:0;color:#000}</style>
      </head><body>
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:5px;margin-bottom:8px">
          <div style="font-size:15px;font-weight:bold">FAGANELLO — MEDIÇÃO DOS TANQUES DE COZIMENTO</div>
          <div style="font-size:11px">Semana: ____/____  a  ____/____/______</div>
        </div>
        <div style="font-size:10px;margin-bottom:8px">Largura = largura da madeira que vai ser laminada. Anote a madeira de cada dia na 1ª linha de cada tanque.</div>

        ${quadro('TANQUE 1', 5, 'MÉDIA ALTURA')}
        ${quadro('TANQUE 2', 5, 'MÉDIA ALTURA')}
        ${quadro('TANQUE 1 — SOBRA', 3, 'TOTAL TANQUE')}
        ${quadro('TANQUE 2 — SOBRA', 3, 'TOTAL TANQUE')}

        <div style="margin-top:10px;font-size:10px">
          Responsável: ______________________________        Assinatura: ______________________________
        </div>
      </body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close(); w.focus(); setTimeout(()=>w.print(),300) }
  }

  // ── Folha em branco para o conferente preencher à mão (modelo Faganello) ──
  // nPacotes: pacotes de capa/capinha (folhas). nRetalho: linhas por bloco de retalho.
  function imprimirFolhaProducao(nPacotes = 60, nRetalho = 30) {
    const bd = 'border:1px solid #444'
    const th = `${bd};padding:3px 4px;background:#eee;font-size:10px;text-align:center`
    const cell = `${bd};height:18px`

    // Duas colunas de pacotes lado a lado: [1..metade] e [metade+1..nPacotes]
    const metade = Math.ceil(nPacotes / 2)
    const pacoteRows = Array.from({ length: metade }).map((_, i) => {
      const esq = i + 1
      const dir = metade + i + 1
      const colDir = dir <= nPacotes
        ? `<td style="${bd};text-align:center;width:34px;font-size:10px">${dir}</td><td style="${cell};width:120px"></td>`
        : `<td style="${bd};width:34px"></td><td style="${cell};width:120px"></td>`
      return `<tr>
        <td style="${bd};text-align:center;width:34px;font-size:10px">${esq}</td><td style="${cell};width:120px"></td>
        ${colDir}
      </tr>`
    }).join('')

    // Bloco de retalho (Altura / Largura / Comprimento / Total m³)
    const retalhoRows = Array.from({ length: nRetalho }).map(() => `
      <tr>
        <td style="${cell};width:60px"></td>
        <td style="${cell};width:60px"></td>
        <td style="${cell};width:70px"></td>
        <td style="${cell};width:60px"></td>
      </tr>`).join('')
    const retalhoBloco = (titulo: string, totalLabel: string) => `
      <table style="border-collapse:collapse;width:100%">
        <thead>
          <tr><th colspan="4" style="${th};font-size:11px">${titulo}</th></tr>
          <tr>
            <th style="${th}">Altura</th><th style="${th}">Largura</th>
            <th style="${th}">Comprimento</th><th style="${th}">Total m³</th>
          </tr>
        </thead>
        <tbody>${retalhoRows}</tbody>
        <tfoot>
          <tr><td colspan="3" style="${bd};padding:3px 4px;font-size:10px;font-weight:bold">${totalLabel}</td><td style="${cell}"></td></tr>
        </tfoot>
      </table>`

    const html = `
      <html><head><title>Producao Laminas</title>
      <style>@page{size:landscape;margin:8mm} body{font-family:Arial,sans-serif;color:#111;margin:0}</style>
      </head>
      <body>
        <div style="text-align:center;font-size:16px;font-weight:bold;margin-bottom:6px">PRODUÇÃO LÂMINAS</div>

        <!-- Cabeçalho: DATA / ESPESSURA / COMPRIMENTO / LARGURA / TIPO LÂMINA -->
        <table style="border-collapse:collapse;width:100%;margin-bottom:8px">
          <tr>
            <td style="${bd};padding:4px 6px;font-size:11px;font-weight:bold;width:16%">DATA<br><span style="font-weight:normal">____/____/______</span></td>
            <td style="${bd};padding:4px 6px;font-size:11px;font-weight:bold;width:16%">ESPESSURA<br><span style="font-weight:normal">__________</span></td>
            <td style="${bd};padding:4px 6px;font-size:11px;font-weight:bold;width:16%">COMPRIMENTO<br><span style="font-weight:normal">__________</span></td>
            <td style="${bd};padding:4px 6px;font-size:11px;font-weight:bold;width:16%">LARGURA<br><span style="font-weight:normal">__________</span></td>
            <td style="${bd};padding:4px 6px;font-size:11px;font-weight:bold">TIPO LÂMINA<br><span style="font-weight:normal">________________________</span></td>
          </tr>
        </table>

        <div style="display:flex;gap:8px;align-items:flex-start">
          <!-- Bloco 1: pacotes (folhas) -->
          <div style="flex:0 0 auto">
            <table style="border-collapse:collapse">
              <thead>
                <tr>
                  <th style="${th}">PACOTE</th><th style="${th}">FOLHAS</th>
                  <th style="${th}">PACOTE</th><th style="${th}">FOLHAS</th>
                </tr>
              </thead>
              <tbody>${pacoteRows}</tbody>
              <tfoot>
                <tr><td colspan="4" style="${bd};padding:3px 4px;font-size:10px;font-weight:bold">TOTAL FOLHAS: __________</td></tr>
                <tr><td colspan="4" style="${bd};padding:3px 4px;font-size:10px;font-weight:bold">TOTAL M³: __________</td></tr>
                <tr><td colspan="4" style="${bd};padding:3px 4px;font-size:10px;font-weight:bold">TIPO LÂMINA: __________</td></tr>
              </tfoot>
            </table>
          </div>

          <!-- Bloco 2: retalho bom -->
          <div style="flex:1">${retalhoBloco('PRODUÇÃO RETALHO BOM', 'TOTAL RETALHOS BOM')}</div>

          <!-- Bloco 3: retalho ruim / aproveitamento -->
          <div style="flex:1">${retalhoBloco('PRODUÇÃO RETALHO RUIM / APROVEITAMENTO', 'TOTAL RETALHOS APROVEITAMENTO')}</div>
        </div>

        <div style="margin-top:14px;font-size:11px;display:flex;gap:30px">
          <span>m³ TANQUE (madeira): ____________</span>
          <span>CAVACO (m³): ____________</span>
          <span>Conferente: __________________</span>
        </div>
      </body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close(); w.focus(); setTimeout(()=>w.print(), 300) }
  }

  function imprimirProducao(r: any) {
    const c = calc(r)
    const fmtBR = (v:any,d=2) => Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d})
    const esc = (s:any) => String(s==null?'':s).replace(/[&<>"']/g, (c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c))
    const linha = (l:string,v:string) => `<tr><td style="padding:6px 10px;color:#555;border-bottom:1px solid #ddd">${esc(l)}</td><td style="padding:6px 10px;text-align:right;font-weight:bold;border-bottom:1px solid #ddd">${esc(v)}</td></tr>`
    const html = `
      <html><head><title>Producao</title></head>
      <body style="font-family:Arial,sans-serif;max-width:600px;margin:20px auto;color:#111">
        <div style="background:#060d1a;color:#fff;padding:16px;border-radius:8px 8px 0 0">
          <h2 style="margin:0;color:#f97316">Industrial8 — Lancamento de Producao</h2>
          <div style="font-size:12px;color:#ccc">Impresso em ${new Date().toLocaleString('pt-BR')}</div>
        </div>
        <table style="width:100%;border-collapse:collapse;border:1px solid #ddd">
          ${linha('Data', r.prod_date ? new Date(r.prod_date+'T00:00:00').toLocaleDateString('pt-BR') : '-')}
          ${linha('Turno', r.shift || '-')}
          ${linha('Classe Madeira', r.wood_class || '-')}
          ${linha('Produzido (m3)', fmtBR(r.produced_m3) + ' m3')}
          ${linha('Tanque (m3)', fmtBR(r.tank_m3) + ' m3')}
          ${linha('Cavaco (m3)', r.cavaco_m3 ? fmtBR(r.cavaco_m3) + ' m3' : '-')}
          ${linha('Toneladas', fmtBR(c.tons,3) + ' t')}
          ${linha('Renda', fmtBR(c.yieldPct,4))}
          ${linha('Custo por m3', 'R$ ' + fmtBR(c.costPerM3))}
          ${linha('Operador', r.operator || '-')}
          ${linha('Registrado por', r.created_by || '-')}
        </table>
        <div style="margin-top:40px;display:flex;justify-content:space-around;font-size:12px">
          <div style="text-align:center">_______________________<br>Operador</div>
          <div style="text-align:center">_______________________<br>Responsavel</div>
        </div>
      </body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close(); w.focus(); setTimeout(()=>w.print(), 300) }
  }

  async function exportPDF() {
    try {
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      const doc = new jsPDF()
      const { addLogoOnBand } = await import('@/lib/pdf')
      doc.setFillColor(6,13,26); doc.rect(0,0,210,25,'F')
      await addLogoOnBand(doc, 25)
      doc.setTextColor(249,115,22); doc.setFontSize(14); doc.setFont('helvetica','bold')
      doc.text('Industrial8 — Relatório de Produção', 12, 11)
      doc.setTextColor(148,163,184); doc.setFontSize(8); doc.setFont('helvetica','normal')
      let fi = ''
      if (rFrom||rTo) fi += `Período: ${rFrom?fmtD(rFrom):'início'} a ${rTo?fmtD(rTo):'hoje'} | `
      if (rClass) fi += `Classe: ${rClass}`
      doc.text(fi || `Gerado em ${new Date().toLocaleDateString('pt-BR')}`, 12, 18)

      // Resumo
      autoTable(doc, {
        startY: 30, head: [['Indicador','Valor']],
        body: [
          ['Entrada total de madeira (período)', `${totalWoodTons.toFixed(3)} t`],
          ['Valor total da madeira', money(totalWoodVal)],
          ['Custo médio por tonelada', money(avgTonPrice)],
          ['Total m³ tanque', `${repTank.toFixed(3)} m³`],
          ['Equivalente em toneladas (÷1,4)', `${repTons.toFixed(3)} t`],
          ['Total m³ produzidos', `${repProd.toFixed(3)} m³`],
          ['Produção de cavaco', `${repCav.toFixed(2)} m³`],
          ['Média renda de produção', repYield.toFixed(4)],
          ['Custo total de produção', money(repCost)],
          ['Custo por m³ produzido', money(repCostM3)],
        ],
        theme:'grid', headStyles:{fillColor:[249,115,22]}, styles:{fontSize:9},
      })

      const y = (doc as any).lastAutoTable.finalY + 8
      autoTable(doc, {
        startY: y, head: [['Data','Turno','Classe','m³ Tanque','Toneladas','m³ Produzido','Cavaco','Renda','Custo/m³']],
        body: [...rep].sort((a,b)=>(a.prod_date||'').localeCompare(b.prod_date||'')).map(r => {
          const c = calc(r)
          return [fmtD(r.prod_date), r.shift||'—', r.wood_class||'—',
            (parseFloat(r.tank_m3)||0).toFixed(2), c.tons.toFixed(3),
            (parseFloat(r.produced_m3)||0).toFixed(2), r.cavaco_m3?parseFloat(r.cavaco_m3).toFixed(1):'—',
            c.yieldPct.toFixed(4), money(c.costPerM3)]
        }),
        theme:'striped', headStyles:{fillColor:[30,58,110]}, styles:{fontSize:7},
      })
      doc.save(`producao_${td()}.pdf`)
      toast.success('PDF gerado ✅')
    } catch(e:any) { toast.error('Erro ao gerar PDF: '+e.message) }
  }

  return (
    <div className="page-enter p-3">
      {dialog}
      <SH label="🏭 Produção Diária" action={
        tab==='lancamentos' ? <Btn onClick={openNew} variant="primary" size="sm">+ Lançar</Btn>
                            : <Btn onClick={exportPDF} variant="primary" size="sm">📄 PDF</Btn>
      } />

      <div className="grid grid-cols-3 gap-2 mb-3">
        <KPI num={`${monthProd.toFixed(1)}m³`} label="Produção/mês" color="green" />
        <KPI num={money(custoMesAtual)} label="Custo madeira/t (mês)" color="teal" />
        <KPI num={repYield>0?repYield.toFixed(3):'—'} label="Renda média" color="purple" />
      </div>

      <div className="flex gap-2 mb-3">
        {([['pacotes','📦 Pacotes'],['lancamentos','📝 Lançamentos'],['relatorio','📊 Relatório'],['estoque','📦 Estoque'],['folha','📄 Folha']] as [Tab,string][]).map(([t,l]) => (
          <div key={t} onClick={()=>setTab(t)}
            style={{ flex:1, textAlign:'center', padding:'8px', borderRadius:'10px', fontSize:'12px', fontWeight:700, cursor:'pointer',
              background: tab===t?'rgba(47,168,154,.12)':'var(--s1)',
              border:`1px solid ${tab===t?'rgba(47,168,154,.4)':'var(--bd)'}`,
              color: tab===t?'var(--cy)':'var(--t2)' }}>{l}</div>
        ))}
      </div>

      {tab==='pacotes' && <PacotesProducao profile={profile} />}

      {tab!=='pacotes' && (loading ? <Empty icon="⏳" text="Carregando..." /> : <>

        {/* ═══ LANÇAMENTOS ═══ */}
        {tab==='lancamentos' && (records.length===0 ? <Empty icon="🏭" text="Nenhuma produção lançada." /> : (() => {
          const termo = buscaProd.trim().toLowerCase()
          const recordsFiltrados = !termo ? records : records.filter((r:any) => {
            const campos = [r.prod_date, r.shift, r.wood_class, r.produced_m3, r.tank_m3, r.cavaco_m3, r.operator].map(x => (x===null||x===undefined)?'':String(x).toLowerCase())
            return campos.some(c => c.includes(termo))
          })
          return (
          <div className="flex flex-col gap-2">
            <input value={buscaProd} onChange={ev=>setBuscaProd(ev.target.value)}
              placeholder="🔍 Buscar por data, turno, classe, m³..."
              className="w-full rounded-xl px-3 py-2 text-xs outline-none mb-1"
              style={{background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t1)',fontFamily:'Sora,system-ui,sans-serif'}} />
            {termo && <div style={{fontSize:'9px',color:'var(--t3)',marginBottom:'4px'}}>{recordsFiltrados.length} resultado(s)</div>}
            {recordsFiltrados.map(r => {
              const c = calc(r)
              return (
                <div key={r.id} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                  <div className="flex justify-between items-start">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-bold text-sm" style={{color:'var(--gn)'}}>{(parseFloat(r.produced_m3)||0).toFixed(2)} m³</span>
                        {r.wood_class && <Badge color="green">{r.wood_class}</Badge>}
                        {r.shift && <Badge color="blue">Turno {r.shift}</Badge>}
                      </div>
                      <div className="text-xs" style={{color:'var(--t2)'}}>
                        📅 {fmtD(r.prod_date)} · 🛢 Tanque: {(parseFloat(r.tank_m3)||0).toFixed(2)} m³ ({c.tons.toFixed(3)} t)
                      </div>
                      <div className="text-xs mt-0.5 flex gap-3" style={{color:'var(--t3)'}}>
                        <span>📊 Renda: {c.yieldPct.toFixed(4)}</span>
                        <span style={{color:'var(--cy)'}}>💰 {money(c.costPerM3)}/m³</span>
                        {r.cavaco_m3 > 0 && <span style={{color:'var(--am)'}}>🪵 {parseFloat(r.cavaco_m3).toFixed(1)} m³ cavaco</span>}
                      </div>
                    </div>
                    <div className="flex gap-1 ml-2">
                      <Btn onClick={()=>setView(r)} size="sm">👁️</Btn>
                      <Btn onClick={()=>{setEditing(r);setModal(true)}} size="sm">✏️</Btn>
                      <Btn onClick={()=>del(r.id)} variant="danger" size="sm">🗑</Btn>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          )
        })())}

        {/* ═══ ESTOQUE ═══ */}
        {tab==='estoque' && (() => {
          const fmt = (v:any,d=2) => Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d})
          const movs: any[] = []
          records.forEach((r:any)=>{
            if (+r.produced_m3>0) movs.push({data:r.prod_date, produto:'LÂMINA', tipo:'Entrada', qtd:+r.produced_m3, un:'m³', ref:'Produção'})
            if (+r.cavaco_m3>0) movs.push({data:r.prod_date, produto:'CAVACO', tipo:'Entrada', qtd:+r.cavaco_m3, un:'m³', ref:'Produção'})
          })
          vendasProd.forEach((v:any)=>{
            if (v.product_name==='LÂMINAS' && +v.volume_m3>0) movs.push({data:v.sale_date, produto:'LÂMINA', tipo:'Saída', qtd:+v.volume_m3, un:'m³', ref:'Venda '+(v.client_name||'')})
            if (v.product_name==='CAVACO' && +v.weight_tons>0) movs.push({data:v.sale_date, produto:'CAVACO', tipo:'Saída', qtd:+v.weight_tons, un:'ton', ref:'Venda '+(v.client_name||'')})
          })
          movs.sort((a,b)=>(b.data||'').localeCompare(a.data||''))
          return (
          <>
            <div className="grid grid-cols-1 gap-2 mb-3">
              {estoqueProd.map((e:any,i:number)=>(
                <div key={i} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                  <div style={{fontSize:'12px',fontWeight:700,color:'var(--cy)',marginBottom:'6px'}}>📦 {e.produto} <span style={{color:'var(--t3)',fontWeight:400}}>({e.unidade})</span></div>
                  <div className="grid grid-cols-3 gap-2" style={{fontSize:'11px'}}>
                    <div><div style={{color:'var(--t3)'}}>Entrou</div><div style={{fontWeight:700,color:'var(--gn)'}}>{fmt(e.entrada,3)}</div></div>
                    <div><div style={{color:'var(--t3)'}}>Saiu</div><div style={{fontWeight:700,color:'var(--rd)'}}>{fmt(e.saida,3)}</div></div>
                    <div><div style={{color:'var(--t3)'}}>Saldo</div><div style={{fontWeight:700,color:'var(--t1)'}}>{e.saldo==null?'—':fmt(e.saldo,3)}</div></div>
                  </div>
                  {e.obs && <div style={{fontSize:'9px',color:'var(--t3)',marginTop:'6px'}}>{e.obs}</div>}
                </div>
              ))}
            </div>
            <div className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              <div style={{fontSize:'10px',fontWeight:700,color:'var(--cy)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'10px'}}>📋 HISTÓRICO DE MOVIMENTAÇÕES</div>
              {movs.length===0 ? <div style={{fontSize:'11px',color:'var(--t3)'}}>Sem movimentações.</div> : (
                <div style={{overflowX:'auto'}}>
                  <table style={{width:'100%',borderCollapse:'collapse',fontSize:'11px'}}>
                    <thead><tr style={{background:'var(--s2)'}}>
                      {['Data','Produto','Tipo','Qtd','Ref.'].map(h=>(<th key={h} style={{padding:'5px 8px',textAlign:'left',color:'var(--t2)',borderBottom:'1px solid var(--bd)'}}>{h}</th>))}
                    </tr></thead>
                    <tbody>
                      {movs.slice(0,200).map((m:any,i:number)=>(
                        <tr key={i} style={{borderBottom:'1px solid var(--bd)'}}>
                          <td style={{padding:'4px 8px',color:'var(--t1)'}}>{fmtD(m.data)}</td>
                          <td style={{padding:'4px 8px',color:'var(--t1)'}}>{m.produto}</td>
                          <td style={{padding:'4px 8px',color:m.tipo==='Entrada'?'var(--gn)':'var(--rd)'}}>{m.tipo}</td>
                          <td style={{padding:'4px 8px',color:'var(--t1)'}}>{fmt(m.qtd,3)} {m.un}</td>
                          <td style={{padding:'4px 8px',color:'var(--t3)'}}>{m.ref}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {movs.length>200 && <div style={{fontSize:'9px',color:'var(--t3)',marginTop:'6px'}}>Mostrando as 200 mais recentes de {movs.length}.</div>}
                </div>
              )}
            </div>
          </>
          )
        })()}

        {/* ═══ RELATÓRIO ═══ */}
        {tab==='relatorio' && (
          <>
            <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              <div style={{fontSize:'9px',fontWeight:700,color:'var(--cy)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'8px'}}>FILTROS</div>
              <div className="grid grid-cols-2 gap-x-3">
                <Input label="De" value={rFrom} onChange={setRFrom} type="date" />
                <Input label="Até" value={rTo} onChange={setRTo} type="date" />
              </div>
              <Select label="Classe da madeira" value={rClass} onChange={setRClass}
                options={[{value:'',label:'Todas as classes'}, ...WOOD_CLASSES.map(c=>({value:c,label:c}))]} />
              {(rFrom||rTo||rClass) && <Btn onClick={()=>{setRFrom('');setRTo('');setRClass('')}} size="sm" variant="secondary">✕ Limpar</Btn>}
            </div>

            {/* Custo de produção */}
            <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid rgba(47,168,154,.25)'}}>
              <div style={{fontSize:'10px',fontWeight:700,color:'var(--cy)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'10px'}}>
                💰 CUSTO DE PRODUÇÃO
              </div>
              {[
                ['Entrada total de madeira', `${totalWoodTons.toFixed(3)} t`, 'var(--t1)'],
                ['Valor total da madeira', money(totalWoodVal), 'var(--t1)'],
                ['Custo médio por tonelada', money(avgTonPrice), 'var(--cy)'],
                ['—', '', ''],
                ['Total m³ tanque', `${repTank.toFixed(3)} m³`, 'var(--t1)'],
                ['Equivalente em toneladas (÷1,4)', `${repTons.toFixed(3)} t`, 'var(--t1)'],
                ['Total m³ produzidos', `${repProd.toFixed(3)} m³`, 'var(--gn)'],
            ['Produção de cavaco', `${repCav.toFixed(2)} m³`, 'var(--am)'],
                ['—', '', ''],
                ['Média renda produção', repYield.toFixed(4), 'var(--pp)'],
                ['Custo total produção', money(repCost), 'var(--t1)'],
                ['Custo por m³ produzido', money(repCostM3), 'var(--cy)'],
              ].map(([l,v,color],i) =>
                l === '—'
                  ? <div key={i} style={{height:'1px',background:'var(--bd)',margin:'6px 0'}} />
                  : (
                    <div key={i} className="flex justify-between py-1" style={{fontSize:'12px'}}>
                      <span style={{color:'var(--t3)'}}>{l}</span>
                      <span style={{fontWeight:700,color}}>{v}</span>
                    </div>
                  )
              )}
            </div>

            {rep.length===0 ? <Empty icon="📊" text="Nenhum lançamento no período." /> : (
              <div className="rounded-xl overflow-hidden" style={{border:'1px solid var(--bd)'}}>
                <div className="grid px-2 py-2" style={{gridTemplateColumns:'62px 1fr 1fr 52px 68px',background:'var(--s2)',fontSize:'9px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
                  <span>Data</span><span style={{textAlign:'right'}}>Tanque</span><span style={{textAlign:'right'}}>Prod.</span><span style={{textAlign:'right'}}>Renda</span><span style={{textAlign:'right'}}>Custo/m³</span>
                </div>
                {rep.map(r => {
                  const c = calc(r)
                  return (
                    <div key={r.id} className="grid px-2 py-2" style={{gridTemplateColumns:'62px 1fr 1fr 52px 68px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'10px'}}>
                      <span style={{color:'var(--t2)'}}>{fmtD(r.prod_date).slice(0,5)}</span>
                      <span style={{textAlign:'right'}}>{(parseFloat(r.tank_m3)||0).toFixed(1)}</span>
                      <span style={{textAlign:'right',color:'var(--gn)'}}>{(parseFloat(r.produced_m3)||0).toFixed(1)}</span>
                      <span style={{textAlign:'right',color:'var(--pp)'}}>{c.yieldPct.toFixed(2)}</span>
                      <span style={{textAlign:'right',color:'var(--cy)'}}>{c.costPerM3.toFixed(2)}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}

        {/* ═══ FOLHA P/ CONFERENTE ═══ */}
        {tab==='folha' && (
          <div className="rounded-xl p-4" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div style={{fontSize:'12px',fontWeight:700,color:'var(--cy)',marginBottom:'6px'}}>📄 Folha de Produção de Lâminas (1 por dia)</div>
            <div style={{fontSize:'12px',color:'var(--t2)',lineHeight:1.5,marginBottom:'14px'}}>
              Imprime a folha no formato usado na fábrica: cabeçalho (data, espessura, comprimento, largura, tipo),
              pacotes de folhas e os blocos de retalho bom e aproveitamento. O conferente anota toda a produção do dia à mão
              e depois os dados são lançados no sistema pela aba <b>Lançamentos</b>. Imprima em <b>paisagem</b>.
            </div>
            <div className="flex gap-2">
              <Btn onClick={()=>imprimirFolhaProducao(60,12)} variant="primary" size="md">🖨️ Imprimir folha (60 pacotes)</Btn>
              <Btn onClick={()=>imprimirFolhaProducao(40,12)} size="md">🖨️ 40 pacotes</Btn>
            </div>

            <div style={{height:'1px',background:'var(--bd)',margin:'16px 0'}} />
            <div style={{fontSize:'12px',fontWeight:700,color:'var(--cy)',marginBottom:'6px'}}>🛢️ Folha de Medição dos Tanques de Cozimento (7 dias)</div>
            <div style={{fontSize:'12px',color:'var(--t2)',lineHeight:1.5,marginBottom:'12px'}}>
              Imprime uma folha semanal (7 dias) para medir os tanques: Tanque 1 e 2 (5 alturas + comprimento + média),
              e as sobras (3 alturas + comprimento + total). Anote a madeira e a largura de cada dia. Preenchida à mão na fábrica.
            </div>
            <Btn onClick={imprimirFolhaTanques} variant="primary" size="md">🖨️ Imprimir folha dos tanques (7 dias)</Btn>
          </div>
        )}
      </>)}

      {/* ═══ MODAL ═══ */}
      <Modal open={!!view} onClose={()=>setView(null)} title="Detalhe da Producao"
        footer={view && <Btn onClick={()=>imprimirProducao(view)} variant="primary">🖨️ Imprimir</Btn>}>
        {view && (() => {
          const c = calc(view)
          return (
          <div className="flex flex-col gap-2">
            {[
              ['Data', fmtD(view.prod_date)],
              ['Turno', view.shift || '—'],
              ['Classe Madeira', view.wood_class || '—'],
              ['Produzido', `${(parseFloat(view.produced_m3)||0).toFixed(2)} m³`],
              ['Tanque', `${(parseFloat(view.tank_m3)||0).toFixed(2)} m³`],
              ['Cavaco', view.cavaco_m3 ? `${parseFloat(view.cavaco_m3).toFixed(2)} m³` : '—'],
              ['Toneladas', `${c.tons.toFixed(3)} t`],
              ['Renda', c.yieldPct.toFixed(4)],
              ['Custo por m³', money(c.costPerM3)],
              ['Operador', view.operator || '—'],
              ['Registrado por', view.created_by || '—'],
            ].map(([l,v],i) => (
              <div key={i} className="flex justify-between py-1.5 border-b" style={{ borderColor:'var(--bd)', fontSize:'12px' }}>
                <span style={{ color:'var(--t3)' }}>{l}</span>
                <span style={{ fontWeight: 600 }}>{v}</span>
              </div>
            ))}
          </div>
          )
        })()}
      </Modal>

      <Modal open={modal} onClose={()=>setModal(false)}
        title={editing.id?'Editar Produção':'Lançar Produção'}
        footer={<><Btn onClick={()=>setModal(false)}>Cancelar</Btn>
                <Btn onClick={save} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar'}</Btn></>}>

        <div className="grid grid-cols-2 gap-x-3">
          <Input label="Data *" value={editing.prod_date} onChange={(v:string)=>setEditing((e:any)=>({...e,prod_date:v}))} type="date" />
          <Select label="Turno" value={editing.shift||''} onChange={(v:string)=>setEditing((e:any)=>({...e,shift:v}))}
            options={[{value:'',label:'—'},{value:'A',label:'A'},{value:'B',label:'B'},{value:'C',label:'C'}]} />
        </div>

        <Select label="Classe da madeira laminada" value={editing.wood_class||'18 a 24'}
          onChange={(v:string)=>setEditing((e:any)=>({...e,wood_class:v}))} options={WOOD_CLASSES} />

        <Input label="Metros cúbicos do TANQUE *" value={editing.tank_m3}
          onChange={(v:string)=>setEditing((e:any)=>({...e,tank_m3:v}))} type="number" placeholder="0.000" />

        {editing.tank_m3 && parseFloat(editing.tank_m3) > 0 && (
          <div style={{fontSize:'11px',color:'var(--cy)',fontWeight:700,marginBottom:'8px'}}>
            ⚖️ Equivale a {(parseFloat(editing.tank_m3)/CONV).toFixed(3)} toneladas (÷ 1,4)
          </div>
        )}

        <LaminaCalc value={editing.produced_m3||''}
          onChange={(m3:string)=>setEditing((e:any)=>({...e,produced_m3:m3}))}
          companyId={profile?.company_id} createdBy={profile?.display_name} />

        <Input label="Metros cúbicos PRODUZIDOS *" value={editing.produced_m3}
          onChange={(v:string)=>setEditing((e:any)=>({...e,produced_m3:v}))} type="number" placeholder="0.000 (ou use a calculadora acima)" />

        <Input label="Produção de cavaco (m³)" value={editing.cavaco_m3}
          onChange={(v:string)=>setEditing((e:any)=>({...e,cavaco_m3:v}))} type="number" placeholder="0.00" />

        {editing.tank_m3 && editing.produced_m3 && parseFloat(editing.produced_m3) > 0 && (
          <div className="rounded-lg p-2 mb-2" style={{background:'var(--s2)',border:'1px solid var(--bd)'}}>
            <div style={{fontSize:'11px',color:'var(--pp)',fontWeight:700}}>
              📊 Renda: {(parseFloat(editing.tank_m3)/parseFloat(editing.produced_m3)).toFixed(4)}
            </div>
            {avgTonPrice > 0 && (
              <div style={{fontSize:'11px',color:'var(--cy)',fontWeight:700,marginTop:'2px'}}>
                💰 Custo estimado: {money((parseFloat(editing.tank_m3)/CONV*avgTonPrice)/parseFloat(editing.produced_m3))}/m³
              </div>
            )}
          </div>
        )}

        <Textarea label="Observações" value={editing.notes} onChange={(v:string)=>setEditing((e:any)=>({...e,notes:v}))} rows={2} placeholder="Opcional..." />
      </Modal>
    </div>
  )
}
