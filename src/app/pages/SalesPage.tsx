'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Btn, Modal, Input, Select, SelectComCadastro, SH, Empty, KPI, Badge, Textarea, useConfirm } from '@/components/ui'
import LaminaCalc from '@/components/LaminaCalc'
import { fmtD, td } from '@/lib/utils'
import { abrirWhatsApp, msgCobranca } from '@/lib/whatsapp'
import toast from 'react-hot-toast'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

function maskPlate(v: string) {
  return v.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,7)
}

// trata vírgula decimal: "1,5" -> 1.5 (parseFloat puro cortaria em 1)
function num(v: any): number { return parseFloat(String(v ?? '').replace(',', '.')) || 0 }

const STATUS_C: Record<string,string> = { active:'green', cancelled:'red' }

export default function SalesPage({ profile, can }: Props) {
  const [orders, setOrders]     = useState<any[]>([])
  const [clients, setClients]   = useState<any[]>([])
  const [motoristas, setMotoristas] = useState<any[]>([])
  const [transportadoras, setTransportadoras] = useState<any[]>([])
  const [veiculos, setVeiculos] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [modal, setModal]       = useState(false)
  const [clientModal, setClientModal] = useState(false)
  const [productModal, setProductModal] = useState(false)
  const [view, setView]         = useState<any>(null)
  const [editing, setEditing]   = useState<any>({})
  const [newClient, setNewClient] = useState<any>({})
  const [newProduct, setNewProduct] = useState<any>({})
  const [tab, setTab]           = useState<'open'|'all'|'relatorio'|'extrato'|'autoriz'|'folha'|'nfcompl'>('open')
  const [nfcompls, setNfcompls] = useState<any[]>([])
  const [nfcModal, setNfcModal] = useState(false)
  const [nfc, setNfc]           = useState<any>({})
  const [buscaVendas, setBuscaVendas] = useState('')
  const [saldos, setSaldos]     = useState<any[]>([])
  const [extrato, setExtrato]   = useState<any[]>([])
  const [lancs, setLancs]       = useState<any[]>([])
  const [payModal, setPayModal] = useState(false)
  const [editLancModal, setEditLancModal] = useState(false)
  const [editLanc, setEditLanc] = useState<any>({})
  const [newPay, setNewPay]     = useState<any>({})
  const [payTipo, setPayTipo]   = useState<'receber'|'pagar'>('receber')
  const [verExtrato, setVerExtrato] = useState<string|null>(null)
  const [rFrom, setRFrom] = useState(''); const [rTo, setRTo] = useState('')
  const [rCli, setRCli] = useState(''); const [rProd, setRProd] = useState('')
  const [rModo, setRModo] = useState<'periodo'|'completo'>('periodo')
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const { confirm, dialog }     = useConfirm()

  // ── Autorização de Carregamento ──
  const [autorizacoes, setAutorizacoes] = useState<any[]>([])
  const [autModal, setAutModal]         = useState(false)
  const [newAut, setNewAut]             = useState<any>({})

  async function loadAutorizacoes() {
    const { data } = await supabase.from('loading_authorizations')
      .select('*').order('auth_date', { ascending: false }).order('created_at', { ascending: false }).limit(200)
    setAutorizacoes(data || [])
  }

  async function abrirEdicaoRomaneio(o:any) {
    // carrega a NF complementar vinculada (se houver) para edição
    const { data } = await supabase.from('nf_complementar').select('*').eq('sale_id', o.id).limit(1).maybeSingle()
    if (data) {
      setEditing({ ...o, tem_nfc:true, nfc_numero:data.nf_numero, nfc_data:data.data||'', nfc_tonelada:data.tonelada!=null?String(data.tonelada):'',
        nfc_unit:data.valor_unit!=null?String(data.valor_unit):'', nfc_total:data.valor_total!=null?String(data.valor_total):'' })
    } else {
      setEditing({ ...o, tem_nfc:false })
    }
    setModal(true)
  }

  async function loadNfcompl() {
    const { data } = await supabase.from('nf_complementar')
      .select('*').order('data', { ascending: false }).order('created_at', { ascending: false }).limit(300)
    setNfcompls(data || [])
  }

  async function saveNfcompl() {
    if (saving) return
    if (!nfc.sale_id) { toast.error('Selecione a venda/romaneio que está complementando'); return }
    if (!nfc.nf_numero) { toast.error('Informe o número da NF complementar'); return }
    setSaving(true)
    try {
      const ton = num(nfc.tonelada)
      const vu  = num(nfc.valor_unit)
      const sale = orders.find((o:any)=>o.id===nfc.sale_id)
      const { error } = await supabase.from('nf_complementar').insert({
        company_id: profile?.company_id,
        sale_id: nfc.sale_id,
        romaneio_num: sale?.romaneio_num || null,
        client_name: sale?.client_name || null,
        nf_numero: String(nfc.nf_numero).trim(),
        data: nfc.data || new Date().toISOString().slice(0,10),
        tonelada: ton || null,
        valor_unit: vu || null,
        valor_total: ton>0&&vu>0 ? +(ton*vu).toFixed(2) : (num(nfc.valor_total)||null),
        obs: nfc.obs || null,
        created_by: profile?.display_name || profile?.email,
      })
      if (error) throw error
      toast.success('NF complementar lançada ✅')
      setNfcModal(false); setNfc({}); loadNfcompl()
    } catch(e:any) { toast.error('Erro: ' + (e.message||e)) }
    finally { setSaving(false) }
  }

  async function delNfcompl(id:string) {
    await supabase.from('nf_complementar').delete().eq('id', id)
    loadNfcompl()
  }

  async function saveAutorizacao() {
    if (saving) return
    if (!newAut.client_name) { toast.error('Selecione o cliente'); return }
    if (!newAut.product_name) { toast.error('Selecione o produto'); return }
    if (!newAut.auth_date) { toast.error('Informe a data do carregamento'); return }
    setSaving(true)

    const { error } = await supabase.from('loading_authorizations').insert({
      auth_date: newAut.auth_date,
      auth_time: newAut.auth_time || null,
      client_name: newAut.client_name,
      client_id: newAut.client_id || null,
      product_name: newAut.product_name,
      product_id: newAut.product_id || null,
      quantity: newAut.quantity ? parseFloat(newAut.quantity) : null,
      unit: newAut.unit || 'ton',
      driver_name: newAut.driver_name || null,
      driver_id: (newAut.driver_id && newAut.driver_id !== '__OUTRO__') ? newAut.driver_id : null,
      plate: newAut.plate || null,
      operator_name: newAut.operator_name || null,
      invoice: newAut.invoice || null,
      transportadora_id: (newAut.transportadora_id && newAut.transportadora_id!=='__OUTRO__') ? newAut.transportadora_id : null,
      transportadora_nome: newAut.transportadora_nome || (transportadoras.find((t:any)=>t.id===newAut.transportadora_id)?.name) || null,
      frete_ton: newAut.frete_ton ? parseFloat(String(newAut.frete_ton).replace(',','.')) : null,
      released_by: profile?.display_name || 'SISTEMA',
      notes: newAut.notes || null,
      created_by: profile?.display_name || '',
      company_id: profile?.company_id || null,
    })
    if (error) { setSaving(false); toast.error('Erro: ' + error.message); return }

    // ── Gera a venda (sales_orders) com o frete já lançado ──
    if (newAut.gerar_venda !== false) {
      const qtd = newAut.quantity ? parseFloat(String(newAut.quantity).replace(',','.')) : 0
      const ehTon = (newAut.unit || 'ton') === 'ton'
      const tons = ehTon ? qtd : 0            // frete é por tonelada
      const freteTon = newAut.frete_ton ? parseFloat(String(newAut.frete_ton).replace(',','.')) : 0
      const transpNome = newAut.transportadora_nome
        || (transportadoras.find((t:any)=>t.id===newAut.transportadora_id)?.name) || null

      const vendaObj:any = {
        sale_date:    newAut.auth_date,
        exit_time:    newAut.auth_time || null,
        client_id:    newAut.client_id || null,
        client_name:  newAut.client_name,
        product_id:   newAut.product_id || null,
        product_name: newAut.product_name,
        weight_tons:  ehTon ? (qtd || null) : null,
        volume_m3:    ehTon ? null : (qtd || null),
        invoice:      newAut.invoice || null,
        plate:        (newAut.plate || '').toUpperCase() || null,
        driver:       newAut.driver_name || null,
        status:       'active',
        notes:        `Gerada pela Autorização de Carregamento${newAut.notes?` — ${newAut.notes}`:''}`,
        transportadora_id:   (newAut.transportadora_id && newAut.transportadora_id!=='__OUTRO__') ? newAut.transportadora_id : null,
        transportadora_nome: transpNome,
        frete_ton:    freteTon || null,
        frete_total:  (freteTon>0 && tons>0) ? +(freteTon * tons).toFixed(2) : null,
        company_id:   profile?.company_id || null,
        created_by:   profile?.display_name || '',
        created_by_id: profile?.id || null,
      }
      const { error: vErr } = await supabase.from('sales_orders').insert(vendaObj)
      if (vErr) {
        setSaving(false)
        toast.error('Autorização salva, mas falhou ao gerar a venda: ' + vErr.message)
        setAutModal(false); setNewAut({}); loadAutorizacoes(); return
      }
      toast.success('Autorização + venda com frete criadas ✅')
    } else {
      toast.success('Autorização criada ✅')
    }

    setSaving(false)
    setAutModal(false); setNewAut({}); loadAutorizacoes()
  }

  async function deleteAutorizacao(id: string) {
    const ok = await confirm('Excluir esta autorização de carregamento?')
    if (!ok) return
    const { error } = await supabase.from('loading_authorizations').delete().eq('id', id)
    if (error) { toast.error('Erro ao excluir: ' + error.message); return }
    toast.success('Autorização excluída ✅')
    loadAutorizacoes()
  }

  function imprimirAutorizacao(a: any) {
    const w = window.open('', '_blank')
    if (!w) { toast.error('Permita pop-ups para imprimir'); return }
    const esc = (s:any) => String(s==null?'':s).replace(/[&<>"']/g, (c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c))
    const fmtQtd = a.quantity ? `${(+a.quantity).toLocaleString('pt-BR',{minimumFractionDigits:2})} ${a.unit === 'm3' ? 'm³' : 't'}` : '_______________'
    w.document.write(`
<!DOCTYPE html><html><head><meta charset="utf-8"><title>Autorização de Carregamento Nº ${esc(a.numero || '')}</title>
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color:#000; margin:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  h1 { font-size: 19px; text-align:center; margin:0 0 4px; letter-spacing:.5px; }
  .sub { text-align:center; font-size:12px; color:#000; margin-bottom:18px; }
  .num { text-align:center; font-size:13px; font-weight:bold; margin-bottom:20px; }
  table { width:100%; border-collapse: collapse; margin-bottom: 26px; }
  td { border:1px solid #333; padding:9px 10px; font-size:13px; }
  td.lbl { background:#d0d0d0; font-weight:bold; width:32%; color:#000; }
  .assinaturas { margin-top: 48px; }
  .linha-ass { margin-bottom: 42px; }
  .linha { border-bottom:1px solid #000; height:34px; }
  .nome { font-size:12px; margin-top:4px; }
  .obs { font-size:11px; color:#333; margin-top:24px; border-top:1px solid #333; padding-top:8px; }
</style></head><body>
  <h1>AUTORIZAÇÃO DE CARREGAMENTO</h1>
  <div class="sub">Documento de liberação para saída de produto</div>
  <div class="num">Nº ${esc(a.numero || '—')}</div>

  <table>
    <tr><td class="lbl">DATA DO CARREGAMENTO</td><td>${a.auth_date ? new Date(a.auth_date+'T00:00:00').toLocaleDateString('pt-BR') : '—'}</td></tr>
    <tr><td class="lbl">HORA PREVISTA</td><td>${a.auth_time || '—'}</td></tr>
    <tr><td class="lbl">CLIENTE</td><td>${esc(a.client_name || '—')}</td></tr>
    <tr><td class="lbl">PRODUTO A SER CARREGADO</td><td>${esc(a.product_name || '—')}</td></tr>
    ${a.invoice ? `<tr><td class="lbl">NOTA FISCAL</td><td>${esc(a.invoice)}</td></tr>` : ''}
    <tr><td class="lbl">QUANTIDADE</td><td>${fmtQtd}</td></tr>
    <tr><td class="lbl">MOTORISTA</td><td>${esc(a.driver_name || '—')}</td></tr>
    <tr><td class="lbl">PLACA</td><td>${esc(a.plate || '—')}</td></tr>
    ${a.transportadora_nome ? `<tr><td class="lbl">TRANSPORTADOR</td><td>${esc(a.transportadora_nome)}</td></tr>` : ''}
    ${a.frete_ton ? `<tr><td class="lbl">FRETE (R$/t)</td><td>R$ ${(+a.frete_ton).toLocaleString('pt-BR',{minimumFractionDigits:2})}</td></tr>` : ''}
    ${a.notes ? `<tr><td class="lbl">OBSERVAÇÕES</td><td>${esc(a.notes)}</td></tr>` : ''}
  </table>

  <div class="assinaturas">
    <div class="linha-ass">
      <div class="linha"></div>
      <div class="nome"><b>MOTORISTA:</b> ${esc(a.driver_name || '_________________________')}</div>
    </div>
    <div class="linha-ass">
      <div class="linha"></div>
      <div class="nome"><b>OPERADOR:</b> ${esc(a.operator_name || '_________________________')}</div>
    </div>
    <div class="linha-ass">
      <div class="linha"></div>
      <div class="nome"><b>RESPONSÁVEL PELA LIBERAÇÃO:</b> ${esc(a.released_by || '_________________________')}</div>
    </div>
  </div>

  <div class="obs">Emitido em ${new Date(a.created_at || Date.now()).toLocaleString('pt-BR')} por ${esc(a.created_by || a.released_by || '—')}</div>
  <script>window.onload = function(){ window.print(); }</script>
</body></html>`)
    w.document.close()
  }

  function imprimirExtrato() {
    const w = window.open('', '_blank')
    const esc = (s:any) => String(s==null?'':s).replace(/[&<>"']/g, (c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c))
    if (!w) { toast.error('Permita pop-ups para imprimir'); return }
    const linhas = saldos.map((s:any) => {
      const L = lancs.filter((l:any) => l.parceiro === s.parceiro)
      const detalhe = L.map((l:any) => `
        <tr>
          <td>${l.data ? new Date(l.data+'T00:00:00').toLocaleDateString('pt-BR') : '—'}</td>
          <td>${esc(l.tipo || '—')}</td>
          <td>${esc(l.descricao || '—')}</td>
          <td style="text-align:right">${+l.credito !== 0 ? (+l.credito).toLocaleString('pt-BR',{minimumFractionDigits:2}) : '—'}</td>
          <td style="text-align:right">${+l.debito !== 0 ? (+l.debito).toLocaleString('pt-BR',{minimumFractionDigits:2}) : '—'}</td>
        </tr>`).join('')
      return `
        <h2>${esc(s.parceiro)} — SALDO: R$ ${(+s.saldo_final).toLocaleString('pt-BR',{minimumFractionDigits:2})} (${esc(s.situacao)})</h2>
        <table>
          <thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th style="text-align:right">Crédito</th><th style="text-align:right">Débito</th></tr></thead>
          <tbody>${detalhe || '<tr><td colspan="5">Sem lançamentos</td></tr>'}</tbody>
        </table>`
    }).join('')
    w.document.write(`
<!DOCTYPE html><html><head><meta charset="utf-8"><title>Extrato de Conta Corrente</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Arial, sans-serif; color:#000; font-size:11px; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  h1 { font-size:17px; text-align:center; margin-bottom:4px; }
  .sub { text-align:center; font-size:11px; color:#000; margin-bottom:18px; }
  h2 { font-size:12px; background:#d0d0d0; padding:6px 8px; margin:16px 0 6px; border-left:4px solid #f97316; color:#000; }
  table { width:100%; border-collapse:collapse; margin-bottom:10px; }
  th, td { border:1px solid #333; padding:4px 6px; font-size:10px; color:#000; }
  th { background:#d0d0d0; }
</style></head><body>
  <h1>EXTRATO DE CONTA CORRENTE</h1>
  <div class="sub">Emitido em ${new Date().toLocaleString('pt-BR')}</div>
  ${linhas || '<p>Sem dados.</p>'}
  <script>window.onload = function(){ window.print(); }</script>
</body></html>`)
    w.document.close()
  }

  useEffect(() => { loadMeta(); loadExtrato() }, [])

  async function loadExtrato() {
    const [s, e, l] = await Promise.all([
      supabase.from('v_saldo_unificado').select('*'),      // saldo compensado (vendas + frete)
      supabase.from('v_extrato_parceiro').select('*'),
      supabase.from('v_extrato_unificado').select('*'),    // extrato linha a linha (vendas + frete)
    ])
    if (s.error) { toast.error('Execute o SQL da conta corrente unificada'); return }
    setSaldos(s.data || [])
    setExtrato(e.data || [])
    setLancs(l.data || [])
  }

  async function savePayment() {
    if (saving) return
    if (!newPay.parceiro) { toast.error('Selecione o parceiro'); return }
    if (!newPay.value || parseFloat(newPay.value) <= 0) { toast.error('Informe o valor'); return }
    setSaving(true)

    const base = {
      payment_date: newPay.payment_date || td(),
      value: parseFloat(newPay.value),
      method: newPay.method || null,
      invoice_ref: newPay.invoice_ref || null,
      notes: newPay.notes || null,
      created_by: profile?.display_name || '',
      company_id: profile?.company_id || null,
    }
    const tabela = payTipo === 'receber' ? 'client_payments' : 'supplier_payments'
    const campos = payTipo === 'receber'
      ? { client_name: newPay.parceiro, client_id: newPay.parceiro_id || null }
      : { supplier_name: newPay.parceiro, supplier_id: newPay.parceiro_id || null }

    const { error } = await supabase.from(tabela).insert({ ...base, ...campos })
    setSaving(false)
    if (error) { toast.error('Erro: ' + error.message); return }
    toast.success(payTipo === 'receber' ? 'Recebimento registrado ✅' : 'Pagamento registrado ✅')
    setPayModal(false); setNewPay({}); loadExtrato()
  }

  async function deleteLancamento(origem: string, id: string) {
    if (!['client_payments','supplier_payments','account_adjustments'].includes(origem)) { toast.error('Este lancamento so pode ser alterado na tela de origem'); return }
    const ok = await confirm('Excluir este lançamento? Essa ação não pode ser desfeita.')
    if (!ok) return
    const { error } = await supabase.from(origem).delete().eq('id', id)
    if (error) { toast.error('Erro ao excluir: ' + error.message); return }
    toast.success('Lançamento excluído ✅')
    loadExtrato()
  }

  function editarLancamento(l: any) {
    if (!['client_payments','supplier_payments','account_adjustments'].includes(l.origem)) { toast.error('Este lancamento so pode ser alterado na tela de origem'); return }
    const valorAtual = (+l.credito !== 0 ? +l.credito : +l.debito)
    setEditLanc({ id: l.id, origem: l.origem, tipo: l.tipo, data: l.data, valor: valorAtual, descricao: l.descricao || '' })
    setEditLancModal(true)
  }

  async function saveEditLanc() {
    if (saving) return
    if (!editLanc.valor || parseFloat(editLanc.valor) <= 0) { toast.error('Informe um valor valido'); return }
    setSaving(true)
    const campoData = editLanc.origem === 'account_adjustments' ? 'adj_date' : 'payment_date'
    const patch: any = {}
    patch[campoData] = editLanc.data
    patch['value'] = parseFloat(editLanc.valor)
    if (editLanc.origem === 'account_adjustments') { patch['descricao'] = editLanc.descricao }
    const { error } = await supabase.from(editLanc.origem).update(patch).eq('id', editLanc.id)
    setSaving(false)
    if (error) { toast.error('Erro ao salvar: ' + error.message); return }
    toast.success('Lancamento atualizado')
    setEditLancModal(false); setEditLanc({}); loadExtrato()
  }

  // Lista de parceiros para o modal (clientes + fornecedores)
  const [parceiros, setParceiros] = useState<any[]>([])
  function loadParceiros() {
    supabase.from('cadastros').select('id,nome_razao,is_cliente,is_fornecedor')
      .eq('status', true).or('is_cliente.eq.true,is_fornecedor.eq.true').order('nome_razao')
      .then(({data}) => setParceiros(data || []))
  }
  useEffect(() => { loadParceiros() }, [])
  useEffect(() => { if (tab !== 'relatorio') load() }, [tab])

  async function load() {
    let q = supabase.from('sales_orders').select('*').order('sale_date', { ascending: false }).order('created_at', { ascending: false })
    if (tab === 'open') q = q.eq('status', 'active')
    const { data, error } = await q
    if (error) toast.error('Erro: ' + error.message)
    setOrders(data || [])
    setLoading(false)
  }

  async function loadMeta() {
    const [cli, prd, mot, veic, transp] = await Promise.all([
      supabase.from('cadastros').select('id,nome_razao,telefone,whatsapp').eq('is_cliente', true).eq('status', true).order('nome_razao'),
      supabase.from('products').select('id,name,unit').eq('active', true).order('name'),
      supabase.from('cadastros').select('id,nome_razao').eq('is_motorista', true).eq('status', true).order('nome_razao'),
      supabase.from('veiculos').select('id,placa,tipo').eq('status', true).order('placa'),
      supabase.from('cadastros').select('id,nome_razao').eq('is_transportador', true).eq('status', true).order('nome_razao'),
    ])
    setClients((cli.data||[]).map((x:any)=>({id:x.id,name:x.nome_razao,telefone:x.telefone,whatsapp:x.whatsapp})))
    setProducts(prd.data || [])
    setMotoristas((mot.data||[]).map((x:any)=>({id:x.id,name:x.nome_razao})))
    setVeiculos(veic.data||[])
    setTransportadoras((transp.data||[]).map((x:any)=>({id:x.id,name:x.nome_razao})))
  }

  // ── Folha em branco "SAÍDA MATRIZ" (1 por carga) — modelo Faganello ──
  // nLinhas: linhas do bloco principal. nRetalho: linhas do bloco de retalho.
  function imprimirFolhaSaida(nLinhas = 50, nRetalho = 22) {
    const bd = 'border:1px solid #444'
    const th = `${bd};padding:3px 4px;background:#eee;font-size:10px;text-align:center;font-weight:bold`
    const cell = `${bd};height:20px`

    const linhas = Array.from({ length: nLinhas }).map((_, i) => `
      <tr>
        <td style="${bd};text-align:center;width:28px;font-size:10px;font-weight:bold">${i + 1}</td>
        <td style="${cell};width:70px"></td>
        <td style="${cell};width:110px"></td>
        <td style="${cell};width:55px"></td>
        <td style="${cell};width:80px"></td>
      </tr>`).join('')

    const retalhoRows = Array.from({ length: nRetalho }).map(() => `
      <tr>
        <td style="${cell};width:60px"></td>
        <td style="${cell};width:90px"></td>
        <td style="${cell};width:70px"></td>
      </tr>`).join('')

    const html = `
      <html><head><title>Saida Matriz</title>
      <style>@page{size:portrait;margin:8mm} body{font-family:Arial,sans-serif;color:#111;margin:0}</style>
      </head>
      <body>
        <!-- Cabeçalho -->
        <table style="border-collapse:collapse;width:100%;margin-bottom:0">
          <tr>
            <td style="${bd};width:60px;text-align:center;font-size:22px">🌳</td>
            <td style="${bd};text-align:center;font-size:16px;font-weight:bold">SAÍDA MATRIZ</td>
          </tr>
        </table>

        <div style="display:flex;gap:14px;align-items:flex-start;margin-top:4px">
          <!-- Bloco principal -->
          <div style="flex:0 0 auto">
            <table style="border-collapse:collapse">
              <tr>
                <td style="${bd};padding:3px 6px;font-size:11px;font-weight:bold" colspan="2">DATA: ____/____/______</td>
                <td style="${bd};padding:3px 6px;font-size:11px;font-weight:bold" colspan="3">MOTORISTA: _____________________</td>
              </tr>
              <tr>
                <td style="${th}">Nº</td>
                <td style="${th}">TIPO LÂMINA</td>
                <td style="${th}">LARGURA/COMPRI.</td>
                <td style="${th}">CHAPAS</td>
                <td style="${th}">TOTAL FOLHAS</td>
              </tr>
              ${linhas}
            </table>
          </div>

          <!-- Bloco retalho -->
          <div style="flex:0 0 auto">
            <table style="border-collapse:collapse">
              <tr><td colspan="3" style="${th};font-size:13px">RETALHO</td></tr>
              <tr>
                <td style="${th}">ALTURA</td>
                <td style="${th}">COMPRIMENTO</td>
                <td style="${th}">LARGURA</td>
              </tr>
              ${retalhoRows}
            </table>
          </div>
        </div>
      </body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close(); w.focus(); setTimeout(()=>w.print(), 300) }
  }

  // Busca pacotes pelos números digitados e soma o m³ automaticamente
  async function buscarPacotes() {
    const raw = String(editing.pacote_nums||'').trim()
    if (!raw) { toast.error('Digite o(s) número(s) do pacote'); return }
    const nums = raw.split(/[,\s]+/).map((n:string)=>parseInt(n,10)).filter((n:number)=>n>0)
    if (nums.length===0) { toast.error('Número inválido'); return }
    const { data, error } = await supabase.from('producao_pacotes')
      .select('numero,categoria,tipo_nome,volume_m3,saido')
      .in('numero', nums).eq('company_id', profile?.company_id||null)
    if (error) { toast.error('Erro: '+error.message); return }
    if (!data || data.length===0) { toast.error('Nenhum pacote encontrado'); return }
    const achados = data.map((p:any)=>p.numero)
    const faltando = nums.filter((n:number)=>!achados.includes(n))
    const jaSaiu = data.filter((p:any)=>p.saido).map((p:any)=>p.numero)
    const totalM3 = data.reduce((s:number,p:any)=>s+(+p.volume_m3||0),0)
    setEditing((e:any)=>({...e, volume_m3: totalM3.toFixed(3),
      notes: [e.notes, `Pacotes: ${achados.join(', ')}`].filter(Boolean).join(' | ')}))
    let msg = `${data.length} pacote(s) · ${totalM3.toFixed(3)} m³`
    if (faltando.length) msg += ` · não achei: ${faltando.join(', ')}`
    if (jaSaiu.length) msg += ` · ⚠️ já saíram: ${jaSaiu.join(', ')}`
    toast.success(msg)
  }

  function openNew() {
    const now = new Date()
    const hh = String(now.getHours()).padStart(2,'0')
    const mm = String(now.getMinutes()).padStart(2,'0')
    setEditing({
      sale_date: td(),
      exit_time: `${hh}:${mm}`,
      status: 'active',
    })
    setModal(true)
  }

  async function save() {
    if (!editing.client_id)     { toast.error('Selecione o cliente'); return }
    if (!editing.product_id)    { toast.error('Selecione o produto'); return }
    if (!editing.driver?.trim()) { toast.error('Informe o motorista'); return }
    if (!editing.plate?.trim()) { toast.error('Informe a placa'); return }
    const hasQty = (editing.weight_tons && num(editing.weight_tons) > 0) ||
                   (editing.volume_m3 && num(editing.volume_m3) > 0)
    if (!hasQty) { toast.error('Informe ao menos Toneladas ou Metros'); return }

    setSaving(true)

    const cli = clients.find(c => c.id === editing.client_id)
    const prd = products.find(p => p.id === editing.product_id)
    const obj = {
      sale_date:    editing.sale_date || td(),
      exit_time:    editing.exit_time,
      client_id:    editing.client_id,
      client_name:  cli?.name || '',
      product_id:   editing.product_id,
      product_name: prd?.name || '',
      weight_tons:  editing.weight_tons ? num(editing.weight_tons) : null,
      volume_m3:    editing.volume_m3 ? num(editing.volume_m3) : null,
      unit_price:   editing.unit_price ? num(editing.unit_price) : null,
      total_value:  editing.total_value ? num(editing.total_value) : null,
      invoice:      editing.invoice || null,
      payment_status: editing.payment_status || null,
      plate:        editing.plate.trim().toUpperCase(),
      driver:       editing.driver.trim(),
      status:       editing.status || 'active',
      notes:        editing.notes || null,
      transportadora_id:   (editing.transportadora_id && editing.transportadora_id!=='__OUTRO__') ? editing.transportadora_id : null,
      transportadora_nome: editing.transportadora_nome || (transportadoras.find((t:any)=>t.id===editing.transportadora_id)?.name) || null,
      frete_ton:    editing.frete_ton ? num(editing.frete_ton) : null,
      // Frete sobre a tonelada TOTAL (venda + complementar), pois o freteiro leva pelo peso real
      frete_total:  editing.frete_ton ? +(num(editing.frete_ton) * (num(editing.weight_tons) + (editing.tem_nfc ? num(editing.nfc_tonelada) : 0))).toFixed(2) : null,
      company_id:   profile?.company_id || null,   // isolamento multi-tenant
      created_by:   profile?.display_name || '',
      created_by_id: profile?.id || null,
    }

    const { data: savedOrder, error } = editing.id
      ? await supabase.from('sales_orders').update({ ...obj, updated_by: profile?.display_name, updated_at: new Date().toISOString() }).eq('id', editing.id).select().single()
      : await supabase.from('sales_orders').insert(obj).select().single()

    if (error) { toast.error('Erro: ' + error.message); setSaving(false); return }

    // NF Complementar vinculada a este romaneio
    const saleId = savedOrder?.id || editing.id
    if (saleId) {
      // remove complementar anterior deste romaneio (evita duplicar ao editar)
      await supabase.from('nf_complementar').delete().eq('sale_id', saleId)
      if (editing.tem_nfc && editing.nfc_numero) {
        const t = num(editing.nfc_tonelada), vu = num(editing.nfc_unit)
        await supabase.from('nf_complementar').insert({
          company_id: profile?.company_id,
          sale_id: saleId,
          romaneio_num: savedOrder?.romaneio_num || editing.romaneio_num || null,
          client_name: obj.client_name || null,
          nf_numero: String(editing.nfc_numero).trim(),
          data: editing.nfc_data || obj.sale_date || new Date().toISOString().slice(0,10),
          tonelada: t || null,
          valor_unit: vu || null,
          valor_total: t>0&&vu>0 ? +(t*vu).toFixed(2) : (num(editing.nfc_total)||null),
          created_by: profile?.display_name || profile?.email,
        })
      }
    }

    // Marca os pacotes informados como "saído" e liga à venda
    if (editing.pacote_nums) {
      const nums = String(editing.pacote_nums).split(/[,\s]+/).map((n:string)=>parseInt(n,10)).filter((n:number)=>n>0)
      if (nums.length > 0) {
        await supabase.from('producao_pacotes')
          .update({ saido: true, saida_order_id: savedOrder?.id || editing.id || null })
          .in('numero', nums).eq('company_id', profile?.company_id || null)
      }
    }

    // Audit trail
    await supabase.from('audit_trail').insert({
      table_name: 'sales_orders',
      record_id: editing.id || null,
      action: editing.id ? 'UPDATE' : 'INSERT',
      new_data: obj,
      user_id: profile?.id,
      user_name: profile?.display_name,
    }).then(() => {})

    // Venda de TORA DE PINUS baixa o estoque de madeira: refecha o mês da venda
    try {
      if (/tora.*pinus/i.test(obj.product_name || '')) {
        const mesVenda = (obj.sale_date || '').slice(0, 7)
        if (mesVenda) await supabase.rpc('fn_refechar_cascata', { p_mes_inicial: mesVenda, p_company_id: profile?.company_id || null })
      }
    } catch (e) { /* silencioso */ }

    toast.success(editing.id ? 'Romaneio atualizado ✅' : 'Romaneio gerado ✅')
    setSaving(false)
    setModal(false)
    load()
  }

  async function saveClient() {
    if (!newClient.name) { toast.error('Informe o nome do cliente'); return }
    const { error } = await supabase.from('cadastros').insert({
      nome_razao: newClient.name, documento: newClient.document||null,
      telefone: newClient.phone||null, email: newClient.email||null,
      endereco: newClient.address||null, is_cliente: true,
      status: true, company_id: profile?.company_id||null,
      created_by: profile?.display_name||''
    })
    if (error) { toast.error(error.message); return }
    toast.success('Cliente cadastrado ✅')
    setClientModal(false); setNewClient({})
    loadMeta()
  }

  async function saveProduct() {
    const nome = String(newProduct.name||'').trim()
    if (!nome) { toast.error('Informe o nome do produto'); return }
    // bloqueia duplicata: já existe produto ativo com esse nome? (evita "CAVACO" repetido)
    const jaExiste = products.some((p:any)=> String(p.name||'').trim().toLowerCase() === nome.toLowerCase())
    if (jaExiste) { toast.error(`Já existe um produto "${nome}". Use o existente.`); return }
    const { error } = await supabase.from('products').insert({
      ...newProduct, name: nome, active: true, unit: newProduct.unit || 'ton',
      company_id: profile?.company_id || null,   // isolamento multi-tenant
    })
    if (error) { toast.error(error.message); return }
    toast.success('Produto cadastrado ✅')
    setProductModal(false); setNewProduct({})
    loadMeta()
  }

  async function cancel(id: string) {
    if (!await confirm('Cancelar este romaneio?')) return
    const reg = orders.find((o:any)=>o.id===id)   // guarda produto/data antes de cancelar
    const { error } = await supabase.from('sales_orders').update({ status: 'cancelled', updated_by: profile?.display_name, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) { toast.error(error.message); return }
    // Se era venda de TORA DE PINUS, devolve ao estoque de madeira (refecha o mês)
    try {
      if (reg && /tora.*pinus/i.test(reg.product_name || '')) {
        const mesVenda = (reg.sale_date || '').slice(0, 7)
        if (mesVenda) await supabase.rpc('fn_refechar_cascata', { p_mes_inicial: mesVenda, p_company_id: profile?.company_id || null })
      }
    } catch (e) { /* silencioso */ }
    toast.success('Romaneio cancelado'); load()
  }

  // ── Relatório ──
  const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}`
  const rep = orders.filter(o =>
    (!rFrom || (o.sale_date||'') >= rFrom) && (!rTo || (o.sale_date||'') <= rTo) &&
    (!rCli || o.client_id === rCli) && (!rProd || o.product_id === rProd) && o.status === 'active')
  // NF complementares que pertencem às vendas do período filtrado
  const repIds = new Set(rep.map((o:any)=>o.id))
  // toda complementar vinculada a uma venda do relatório (vínculo pela venda, não pela data)
  const repNfc = nfcompls.filter((n:any)=> repIds.has(n.sale_id))
  const nfVendaMapTela: Record<string,string> = {}
  rep.forEach((o:any)=>{ nfVendaMapTela[o.id] = o.invoice||'' })
  const repNfcTon = repNfc.reduce((s:number,n:any)=>s+(+n.tonelada||0),0)
  const repNfcVal = repNfc.reduce((s:number,n:any)=>s+(+n.valor_total||0),0)
  const repTons = rep.reduce((s,o)=>s+(parseFloat(o.weight_tons)||0),0)
  const repM3   = rep.reduce((s,o)=>s+(parseFloat(o.volume_m3)||0),0)
  const repVal  = rep.reduce((s,o)=>s+(parseFloat(o.total_value)||0),0)

  const byProd: Record<string,{nome:string;tons:number;m3:number;qtd:number;val:number}> = {}
  rep.forEach(o => {
    const k = o.product_name || '—'
    if (!byProd[k]) byProd[k] = {nome:k, tons:0, m3:0, qtd:0, val:0}
    byProd[k].tons += parseFloat(o.weight_tons)||0
    byProd[k].m3   += parseFloat(o.volume_m3)||0
    byProd[k].val  += parseFloat(o.total_value)||0
    byProd[k].qtd  += 1
  })
  const prodRows = Object.values(byProd).sort((a,b)=>b.tons-a.tons)

  const byCli: Record<string,{nome:string;tons:number;m3:number;qtd:number;val:number}> = {}
  rep.forEach(o => {
    const k = o.client_name || '—'
    if (!byCli[k]) byCli[k] = {nome:k, tons:0, m3:0, qtd:0, val:0}
    byCli[k].tons += parseFloat(o.weight_tons)||0
    byCli[k].m3   += parseFloat(o.volume_m3)||0
    byCli[k].val  += parseFloat(o.total_value)||0
    byCli[k].qtd  += 1
  })
  const cliRows = Object.values(byCli).sort((a,b)=>b.tons-a.tons)

  async function exportPDF() {
    try {
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      const doc = new jsPDF()
      const { addLogoOnBand } = await import('@/lib/pdf')
      doc.setFillColor(6,13,26); doc.rect(0,0,210,25,'F')
      await addLogoOnBand(doc, 25)
      doc.setTextColor(249,115,22); doc.setFontSize(14); doc.setFont('helvetica','bold')
      doc.text('Industrial8 — Relatório de Vendas', 12, 11)
      doc.setTextColor(148,163,184); doc.setFontSize(8); doc.setFont('helvetica','normal')
      let fi = ''
      if (rFrom||rTo) fi += `Período: ${rFrom?fmtD(rFrom):'início'} a ${rTo?fmtD(rTo):'hoje'} | `
      fi += `Modo: ${rModo==='periodo'?'Período (simplificado)':'Conta corrente real'} | `
      if (rCli) fi += `Cliente: ${clients.find(x=>x.id===rCli)?.name||''} | `
      if (rProd) fi += `Produto: ${products.find(x=>x.id===rProd)?.name||''}`
      doc.text(fi || `Gerado em ${new Date().toLocaleDateString('pt-BR')}`, 12, 18)

      // busca as complementares das vendas listadas (antes dos cards)
      const { data: nfcPdf } = await supabase.from('nf_complementar')
        .select('*').in('sale_id', rep.map((o:any)=>o.id))
      const totComplVal = (nfcPdf||[]).reduce((s:number,n:any)=>s+(+n.valor_total||0),0)
      const totComplTon = (nfcPdf||[]).reduce((s:number,n:any)=>s+(+n.tonelada||0),0)
      const totGeralVal = repVal + totComplVal
      const totGeralTon = repTons + totComplTon

      // ── CARDS DE TOTAL (padrão profissional) ──
      let y = 32
      const pageW = doc.internal.pageSize.getWidth()
      const cardW = (pageW - 24 - 9) / 4
      const cards: [string,string,[number,number,number]][] = [
        ['VENDAS (NF normais)', money(repVal), [59,130,246]],
        ['NF COMPLEMENTARES', money(totComplVal), [168,85,247]],
        ['TOTAL GERAL', money(totGeralVal), [16,185,129]],
        [totGeralTon>0?'TONELADAS TOTAIS':'METROS³ TOTAIS', totGeralTon>0 ? totGeralTon.toFixed(3)+' t' : (repM3>0?repM3.toFixed(3)+' m³':'0.000'), [245,158,11]],
      ]
      cards.forEach((c,i)=>{
        const cx = 12 + i*(cardW+3)
        doc.setFillColor(c[2][0],c[2][1],c[2][2])
        doc.roundedRect(cx, y, cardW, 18, 2, 2, 'F')
        doc.setTextColor(255,255,255); doc.setFontSize(6); doc.setFont('helvetica','bold')
        doc.text(c[0], cx+3, y+6)
        doc.setFontSize(10); doc.text(c[1], cx+3, y+14)
      })
      y += 25
      doc.setTextColor(20,20,20)

      // No modo COMPLETO mostra Por Produto e Por Cliente; no PERÍODO vai direto aos detalhes
      if (rModo==='completo') {
        autoTable(doc, {
          startY: y, head: [['Produto','Romaneios','Toneladas','Metros','Faturado']],
          body: prodRows.map(p=>[p.nome, String(p.qtd), p.tons.toFixed(3), p.m3.toFixed(2), money(p.val)]),
          foot: [['TOTAL', String(rep.length), repTons.toFixed(3), repM3.toFixed(2), money(repVal)]],
          theme:'grid', headStyles:{fillColor:[249,115,22]}, footStyles:{fillColor:[30,58,110]}, styles:{fontSize:8},
        })
        y = (doc as any).lastAutoTable.finalY + 8
        autoTable(doc, {
          startY: y, head: [['Cliente','Romaneios','Toneladas','Metros','Faturado']],
          body: cliRows.map(x=>[x.nome, String(x.qtd), x.tons.toFixed(3), x.m3.toFixed(2), money(x.val)]),
          theme:'grid', headStyles:{fillColor:[59,130,246]}, styles:{fontSize:8},
        })
        y = (doc as any).lastAutoTable.finalY + 8
      }
      // ── TABELA ÚNICA: venda + complementar ──
      const nfcPorVenda:Record<string,any[]> = {}
      ;(nfcPdf||[]).forEach((n:any)=>{ (nfcPorVenda[n.sale_id] = nfcPorVenda[n.sale_id]||[]).push(n) })
      const nfcList = nfcPdf||[]

      // Tabela de romaneios (venda + complementar) aparece nos dois modos
      if (y > 250) { doc.addPage(); y = 20 }
      doc.setTextColor(30,58,110); doc.setFontSize(11); doc.setFont('helvetica','bold')
      doc.text('Vendas + NF Complementares', 12, y); y += 3

      // UMA linha por romaneio, com venda + complementar somada
      let totTonGeral = 0, totValGeral = 0, totM3Geral = 0
      const linhas:any[] = []
      ;[...rep].sort((a,b)=>(a.sale_date||'').localeCompare(b.sale_date||'')).forEach((o:any)=>{
        const tot = parseFloat(o.total_value)||0
        const ton = parseFloat(o.weight_tons)||0
        const m3  = parseFloat(o.volume_m3)||0   // lâmina: medida em m³ (sem tonelada)
        // soma das complementares deste romaneio
        const compls = nfcPorVenda[o.id]||[]
        const tonCompl = compls.reduce((s:number,n:any)=>s+(+n.tonelada||0),0)
        const valCompl = compls.reduce((s:number,n:any)=>s+(+n.valor_total||0),0)
        const nfsCompl = compls.map((n:any)=>n.nf_numero).filter(Boolean).join(', ')
        const datasCompl = compls.map((n:any)=>n.data?fmtD(n.data):'').filter(Boolean).join(', ')
        const tonTot = ton + tonCompl
        const valTot = tot + valCompl
        totTonGeral += tonTot; totValGeral += valTot; totM3Geral += m3
        // sem tonelada mas com m³ (lâmina) → mostra m³ e R$/m³ no lugar de peso e R$/t
        const semTon = ton<=0 && m3>0
        const rsTon = ton>0 ? tot/ton : 0     // valor por tonelada
        const rsM3  = m3>0  ? tot/m3  : 0     // valor por m³
        linhas.push([
          fmtD(o.sale_date),               // Data NF
          o.invoice||'—',                  // NF
          semTon ? m3.toFixed(3)+' m³' : (ton?ton.toFixed(3):'—'),   // Peso (ou m³)
          semTon ? (rsM3>0?money(rsM3)+'/m³':'—') : (rsTon>0?money(rsTon):'—'),  // R$/t (ou R$/m³)
          tot>0?money(tot):'—',            // Valor
          o.transportadora_nome||o.driver||'—', // Transportador
          o.client_name||'—',              // Cliente
          datasCompl||'—',                 // Data NF Compl
          nfsCompl||'—',                   // NF Compl
          tonCompl>0?tonCompl.toFixed(3):'—', // Peso Compl
          valCompl>0?money(valCompl):'—',  // Valor Compl
          semTon ? m3.toFixed(3)+' m³' : tonTot.toFixed(3),   // Ton Total (ou m³)
          money(valTot),                   // Valor Total
        ])
      })

      autoTable(doc, {
        startY: y,
        head: [['Data NF','NF','Peso','R$/t','Valor','Transportador','Cliente','Data Compl','NF Compl','Peso Compl','Vlr Compl','Ton Total','Valor Total']],
        body: linhas,
        foot: [['','','','','','','','','','','TOTAL', totTonGeral>0 ? totTonGeral.toFixed(3)+' t' : (totM3Geral>0?totM3Geral.toFixed(3)+' m³':'—'), money(totValGeral)]],
        showFoot:'lastPage',   // TOTAL só no rodapé da ÚLTIMA página (não repete no fim de cada página)
        theme:'grid', headStyles:{fillColor:[30,58,110],fontSize:6,textColor:[255,255,255],valign:'middle',cellPadding:{top:2.5,bottom:2.5,left:1.2,right:1.2}}, footStyles:{fillColor:[16,80,60],textColor:[255,255,255],fontStyle:'bold',fontSize:7,cellPadding:{top:3,bottom:3,left:1.2,right:1.2}},
        styles:{fontSize:6.5,cellPadding:{top:2.6,bottom:2.6,left:1.2,right:1.2},valign:'middle',lineColor:[210,210,210]}, margin:{left:7,right:7},
        alternateRowStyles:{fillColor:[244,247,252]},
        columnStyles:{
          0:{cellWidth:15}, 1:{cellWidth:9,halign:'center'}, 2:{cellWidth:11,halign:'right'}, 3:{cellWidth:16,halign:'right'}, 4:{cellWidth:18,halign:'right'},
          5:{cellWidth:'auto'}, 6:{cellWidth:16}, 7:{cellWidth:14,halign:'center'}, 8:{cellWidth:11,halign:'center'},
          9:{cellWidth:13,halign:'right'}, 10:{cellWidth:16,halign:'right'}, 11:{cellWidth:13,halign:'right'}, 12:{cellWidth:18,halign:'right'}
        },
        didParseCell: (d:any)=>{
          // destaca as colunas da complementar (7 a 10) quando preenchidas
          if (d.section==='body' && d.column.index>=7 && d.column.index<=10 && d.cell.raw!=='—') {
            d.cell.styles.textColor = [107,33,168]
          }
        },
      })
      y = (doc as any).lastAutoTable.finalY + 8

      if (false) {
      }

      // Tabela de motoristas só no modo completo
      if (rModo==='completo') {
      var motMap = {}; rep.forEach(function(o){ var k = o.driver || 'Nao informado'; if(!motMap[k]) motMap[k]={cargas:0,tons:0,m3:0}; motMap[k].cargas++; motMap[k].tons += parseFloat(o.weight_tons)||0; motMap[k].m3 += parseFloat(o.volume_m3)||0; }); var motRows = Object.keys(motMap).map(function(k){ var d=motMap[k]; return [k, String(d.cargas), d.tons.toFixed(3), d.m3.toFixed(2), (d.cargas>0?(d.tons/d.cargas):0).toFixed(2)]; }).sort(function(a,b){return parseFloat(b[2])-parseFloat(a[2]);}); if(motRows.length>0){ autoTable(doc, { startY: y, head: [['Motorista','Viagens','Toneladas','m3','Media t/viagem']], body: motRows, theme:'grid', headStyles:{fillColor:[34,197,94]}, styles:{fontSize:8} }); }
      } // fim motoristas (só completo)
      // -- Conta Corrente + Recebimentos: SÓ quando filtrado por um parceiro (cliente) --
      if (rCli) {
      var nomeCliVen = rCli ? (clients.find(function(x){return x.id===rCli;})||{}).name : null;
      var qRecVen = supabase.from('client_payments').select('*').order('payment_date',{ascending:false});
      if (nomeCliVen) qRecVen = qRecVen.ilike('client_name', nomeCliVen);
      if (rFrom) qRecVen = qRecVen.gte('payment_date', rFrom);
      if (rTo)   qRecVen = qRecVen.lte('payment_date', rTo);
      var rRecVen = await qRecVen;
      var recebRowsVen = (rRecVen && rRecVen.data ? rRecVen.data : []).map(function(p){
        return [ p.payment_date ? new Date(p.payment_date+'T00:00:00').toLocaleDateString('pt-BR') : '-', p.client_name || '-', p.method || '-', money(Number(p.value)||0) ];
      });
      if (recebRowsVen.length > 0) {
        y = (doc as any).lastAutoTable ? (doc as any).lastAutoTable.finalY + 8 : y + 8;
        doc.setFontSize(11); doc.setTextColor(0,0,0); doc.setFont('helvetica','bold');
        doc.text('Recebimentos do Periodo', 12, y);
        autoTable(doc, { startY: y + 3, head: [['Data','Cliente','Forma','Valor']], body: recebRowsVen, theme:'striped', headStyles:{fillColor:[16,185,129]}, bodyStyles:{textColor:[20,20,20]}, styles:{fontSize:8} });
        y = (doc as any).lastAutoTable.finalY + 8;
      }
      var totalRecVen = (rRecVen && rRecVen.data ? rRecVen.data : []).reduce(function(s,p){return s + (Number(p.value)||0);}, 0);

      // ── CONTA CORRENTE POR PARCEIRO (saldo unificado: vendas + frete) ──
      // Começa SEMPRE a partir do fim da última tabela (evita sobreposição).
      y = (doc as any).lastAutoTable ? (doc as any).lastAutoTable.finalY + 10 : y + 10;
      if (y > 240) { doc.addPage(); y = 20; }
      try {
        // Filtro da conta corrente:
        //  - se filtrou por CLIENTE, mostra só esse parceiro;
        //  - se filtrou por PRODUTO e/ou período, mostra só os parceiros que
        //    aparecem nas vendas filtradas (quem comprou aquele produto no período);
        //  - sem nenhum filtro, mostra todos.
        var nomeFiltro = nomeCliVen ? String(nomeCliVen).trim().toUpperCase() : null;
        var temFiltroRel = !!(rCli || rProd || rFrom || rTo);
        var nomesVendas:Record<string,boolean> = {};
        if (temFiltroRel) {
          rep.forEach(function(o:any){
            var n = String(o.client_name||'').trim().toUpperCase();
            if (n) nomesVendas[n] = true;
          });
        }
        var saldosCC = (saldos || []).filter(function(s:any){
          var pnome = String(s.parceiro||'').trim().toUpperCase();
          if (nomeFiltro) {
            // filtro explícito por cliente: só ele
            if (pnome !== nomeFiltro) return false;
          } else if (temFiltroRel) {
            // filtrou por produto/período: só quem está nas vendas filtradas
            if (!nomesVendas[pnome]) return false;
          }
          return (Number(s.total_vendas)||0) !== 0
              || (Number(s.total_compras)||0) !== 0
              || (Number(s.frete_devido)||0) !== 0
              || (Number(s.saldo_final)||0) !== 0;
        });
        doc.setFontSize(11); doc.setTextColor(0,0,0); doc.setFont('helvetica','bold');
        doc.text(rModo==='periodo' ? 'Conta Corrente — SÓ DO PERÍODO' : 'Conta Corrente REAL (acumulada)', 12, y);

        if (rModo==='periodo') {
          // ── MODO PERÍODO: calcula só com o movimento do período ──
          // Vendas = NF normal + NF complementar (soma total do romaneio)
          var vendasPeriodo = rep.reduce(function(s,o){return s+(Number(o.total_value)||0);},0) + totComplVal;
          var recebPeriodo  = totalRecVen;
          var saldoPeriodo  = vendasPeriodo - recebPeriodo;
          autoTable(doc, {
            startY: y + 3,
            head: [['Parceiro','Vendas (período)','Recebido (período)','Saldo do período']],
            body: [[ nomeCliVen || 'Todos', money(vendasPeriodo), money(recebPeriodo), money(saldoPeriodo) ]],
            theme:'grid', headStyles:{fillColor:[249,115,22],fontSize:7}, bodyStyles:{textColor:[20,20,20]}, styles:{fontSize:7},
            columnStyles:{1:{halign:'right'},2:{halign:'right'},3:{halign:'right'}}
          });
          y = (doc as any).lastAutoTable.finalY + 8;
        } else if (saldosCC.length > 0) {
          var ccRows = saldosCC.map(function(s:any){
            return [
              s.parceiro || '-',
              money(Number(s.total_vendas)||0),
              money(Number(s.total_recebido)||0),
              money(Number(s.total_compras)||0),
              money(Number(s.total_pago)||0),
              money(Number(s.frete_devido)||0),
              money(Number(s.frete_pago)||0),
              money(Number(s.saldo_final)||0),
              s.situacao || '-'
            ];
          });
          autoTable(doc, {
            startY: y + 3,
            head: [['Parceiro','Vendas','Recebido','Compras','Pago','Frete devido','Frete pago','Saldo','Situacao']],
            body: ccRows,
            theme:'grid',
            headStyles:{fillColor:[249,115,22],fontSize:6.5},
            bodyStyles:{textColor:[20,20,20]},
            styles:{fontSize:6.5},
            columnStyles:{1:{halign:'right'},2:{halign:'right'},3:{halign:'right'},4:{halign:'right'},5:{halign:'right'},6:{halign:'right'},7:{halign:'right'}}
          });
          y = (doc as any).lastAutoTable.finalY + 8;
        } else {
          doc.setFontSize(9); doc.setFont('helvetica','normal');
          doc.text('Sem movimentacao de conta corrente.', 12, y + 6); y += 12;
        }
      } catch(e){ /* conta corrente é opcional no relatório */ }
      } // fim do if (rCli) — conta corrente/recebimentos só com parceiro filtrado

      doc.save(`vendas_${td()}.pdf`)
      toast.success('PDF gerado ✅')
    } catch(err:any) { toast.error('Erro ao gerar PDF: '+err.message) }
  }

  const totalTons = orders.filter(o => o.status === 'active').reduce((s,o) => s + (parseFloat(o.weight_tons)||0), 0)
  const todayCount = orders.filter(o => o.sale_date === td() && o.status === 'active').length

  return (
    <div className="page-enter p-3">
      {dialog}

      <SH label="🛒 Vendas / Romaneio" action={
        <div className="flex gap-1">
          <Btn onClick={() => setClientModal(true)} variant="secondary" size="sm">+ Cliente</Btn>
          <Btn onClick={() => setProductModal(true)} variant="secondary" size="sm">+ Produto</Btn>
          <Btn onClick={openNew} variant="primary" size="sm">+ Romaneio</Btn>
        </div>
      } />

      <div className="grid grid-cols-2 gap-2 mb-3">
        <KPI num={`${totalTons.toFixed(1)} t`} label="Toneladas saídas" color="orange" />
        <KPI num={todayCount} label="Romaneios hoje" color="blue" />
      </div>

      <div className="flex gap-2 mb-3">
        {(['open','all','relatorio','extrato','autoriz','folha','nfcompl'] as const).map(t => (
          <div key={t} onClick={() => { setTab(t); if(t!=='relatorio' && t!=='extrato' && t!=='autoriz' && t!=='folha' && t!=='nfcompl') setLoading(true); if(t==='autoriz') loadAutorizacoes(); if(t==='nfcompl'||t==='relatorio') loadNfcompl() }}
            style={{ flex:1, textAlign:'center', padding:'7px', borderRadius:'10px', fontSize:'10px', fontWeight:700, cursor:'pointer',
              background: tab===t ? 'rgba(249,115,22,.12)' : 'var(--s1)',
              border: `1px solid ${tab===t ? 'rgba(249,115,22,.4)' : 'var(--bd)'}`,
              color: tab===t ? '#f97316' : 'var(--t2)' }}>
            {t === 'open' ? '📋 Ativos' : t === 'all' ? '📦 Todos' : t === 'relatorio' ? '📊 Relatório' : t === 'extrato' ? '🤝 Extrato' : t === 'autoriz' ? '📝 Autorização' : t === 'folha' ? '📄 Folha' : '🧾 NF Compl.'}
          </div>
        ))}
      </div>

      {tab === 'extrato' && (
        <>
          <div className="flex justify-between items-center mb-3">
            <span style={{fontSize:'9px',color:'var(--t3)'}}>Vendas − recebido − compras + pago = saldo</span>
            <div className="flex gap-1">
              <Btn onClick={imprimirExtrato} variant="secondary" size="sm">🖨️ Imprimir</Btn>
              <Btn onClick={()=>{setNewPay({payment_date:td()});setPayTipo('receber');setPayModal(true)}} variant="primary" size="sm">+ Lançar</Btn>
            </div>
          </div>

          {saldos.length === 0 ? <Empty icon="🤝" text="Sem movimentação. Execute o SQL da conta corrente." /> : (
            <div className="flex flex-col gap-2 mb-4">
              {saldos.map((s:any,i:number)=>{
                const sf = +s.saldo_final || 0
                const bi = s.tipo_relacao === 'CLIENTE E FORNECEDOR'
                return (
                  <div key={i} className="rounded-xl p-3"
                    style={{background:'var(--s1)',border:`1px solid ${sf>0?'rgba(34,197,94,.3)':sf<0?'rgba(239,68,68,.3)':'var(--bd)'}`}}>

                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <span style={{fontSize:'13px',fontWeight:800}}>{s.parceiro}</span>
                        {bi && <div style={{fontSize:'8px',color:'var(--pp)',fontWeight:700,marginTop:'1px'}}>🔄 CLIENTE E FORNECEDOR</div>}
                      </div>
                      <Badge color={sf>0?'green':sf<0?'red':'gray'}>{s.situacao}</Badge>
                    </div>

                    {/* Coluna a receber */}
                    {(+s.total_vendas > 0 || +s.creditos_extras > 0) && (
                      <>
                        <div style={{fontSize:'8px',fontWeight:700,color:'var(--gn)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'2px'}}>
                          ▲ Eles nos devem
                        </div>
                        {+s.creditos_extras > 0 && (
                          <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                            <span style={{color:'var(--t3)'}}>📋 Saldo ant. + fretes</span>
                            <span style={{fontWeight:600}}>{money(+s.creditos_extras)}</span>
                          </div>
                        )}
                        <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>🛒 Vendas ({s.qtd_vendas}) · {(+s.ton_vendidas).toFixed(1)}t</span>
                          <span style={{fontWeight:600,color:'var(--cy)'}}>{money(+s.total_vendas)}</span>
                        </div>
                        <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                          <span style={{color:'var(--t3)'}}>💵 Recebido</span>
                          <span style={{fontWeight:600,color:'var(--gn)'}}>− {money(+s.total_recebido)}</span>
                        </div>
                        <div className="flex justify-between py-0.5" style={{fontSize:'11px',fontWeight:700}}>
                          <span style={{color:'var(--t2)'}}>= A receber</span>
                          <span style={{color:'var(--gn)'}}>{money(+s.a_receber)}</span>
                        </div>
                      </>
                    )}

                    {/* Coluna a pagar */}
                    {(+s.total_compras > 0 || +s.debitos_extras > 0 || +s.frete_pago > 0) && (
                      <>
                        <div style={{fontSize:'8px',fontWeight:700,color:'var(--rd)',textTransform:'uppercase',letterSpacing:'.5px',marginTop:'6px',marginBottom:'2px'}}>
                          ▼ Nós devemos
                        </div>
                        {+s.total_compras > 0 && (
                          <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                            <span style={{color:'var(--t3)'}}>🪵 Compras ({s.qtd_compras}) · {(+s.ton_compradas).toFixed(1)}t</span>
                            <span style={{fontWeight:600,color:'var(--rd)'}}>{money(+s.total_compras)}</span>
                          </div>
                        )}
                        {+s.frete_devido > 0 && (
                          <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                            <span style={{color:'var(--t3)'}}>🚚 Frete devido</span>
                            <span style={{fontWeight:600,color:'var(--rd)'}}>{money(+s.frete_devido)}</span>
                          </div>
                        )}
                        {/* "Pesagens/outros" = débitos extras SEM o frete (que já é mostrado acima) */}
                        {(+s.debitos_extras - +s.frete_devido) > 0.005 && (
                          <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                            <span style={{color:'var(--t3)'}}>⚖️ Pesagens / outros</span>
                            <span style={{fontWeight:600,color:'var(--rd)'}}>{money(+s.debitos_extras - +s.frete_devido)}</span>
                          </div>
                        )}
                        {+s.frete_pago > 0 && (
                          <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                            <span style={{color:'var(--t3)'}}>🚚 Frete pago</span>
                            <span style={{fontWeight:600,color:'var(--gn)'}}>− {money(+s.frete_pago)}</span>
                          </div>
                        )}
                        {/* "Pago" = total pago SEM o frete pago (que já é mostrado acima) */}
                        {(+s.total_pago - +s.frete_pago) > 0.005 && (
                          <div className="flex justify-between py-0.5" style={{fontSize:'11px'}}>
                            <span style={{color:'var(--t3)'}}>💸 Pago</span>
                            <span style={{fontWeight:600,color:'var(--gn)'}}>− {money(+s.total_pago - +s.frete_pago)}</span>
                          </div>
                        )}
                        <div className="flex justify-between py-0.5" style={{fontSize:'11px',fontWeight:700}}>
                          <span style={{color:'var(--t2)'}}>= A pagar</span>
                          <span style={{color:'var(--rd)'}}>{money(+s.a_pagar)}</span>
                        </div>
                      </>
                    )}

                    <div style={{height:'1px',background:'var(--bd)',margin:'6px 0'}} />
                    <div className="flex justify-between items-center">
                      <span style={{fontSize:'13px',fontWeight:800}}>SALDO</span>
                      <span style={{fontSize:'15px',fontWeight:800,color:sf>0?'var(--gn)':sf<0?'var(--rd)':'var(--t3)'}}>
                        {money(sf)}
                      </span>
                    </div>
                    <div style={{fontSize:'8px',color:'var(--t3)',textAlign:'right',marginTop:'1px'}}>
                      {sf>0?'eles nos devem':sf<0?'nós devemos':'quitado'}
                    </div>

                    <div className="flex gap-2 mt-2">
                      <Btn onClick={()=>setVerExtrato(verExtrato===s.parceiro?null:s.parceiro)} size="sm" variant="secondary">
                        {verExtrato===s.parceiro?'▲ Fechar':'📄 Extrato'}
                      </Btn>
                      <Btn onClick={()=>{
                        setNewPay({payment_date:td(), parceiro:s.parceiro})
                        setPayTipo(sf>=0?'receber':'pagar')
                        setPayModal(true)
                      }} size="sm" variant="secondary">
                        {sf>=0?'💵 Receber':'💸 Pagar'}
                      </Btn>
                      {sf>0 && (
                        <Btn onClick={()=>{
                          const nome = String(s.parceiro||'').trim().toLowerCase()
                          const cli = clients.find((c:any)=> String(c.name||'').trim().toLowerCase()===nome)
                          const fone = cli?.whatsapp || cli?.telefone || ''
                          abrirWhatsApp(fone, msgCobranca({
                            cliente: s.parceiro, valor: money(sf),
                            descricao: 'Saldo em aberto referente às suas compras',
                          }))
                        }} size="sm" style={{background:'#25D366',color:'#fff',border:'none'}}>💬 Cobrar</Btn>
                      )}
                    </div>

                    {/* Extrato detalhado */}
                    {verExtrato===s.parceiro && (
                      <div className="mt-2 rounded-lg overflow-hidden" style={{border:'1px solid var(--bd)'}}>
                        <div className="grid px-2 py-1.5" style={{gridTemplateColumns:'50px 1fr 62px 62px',background:'var(--s2)',fontSize:'8px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
                          <span>Data</span><span>Lançamento</span><span style={{textAlign:'right'}}>Crédito</span><span style={{textAlign:'right'}}>Débito</span>
                        </div>
                        {(() => {
                          const L = lancs.filter((l:any)=>l.parceiro===s.parceiro)
                          let acum = 0
                          return L.map((l:any,j:number)=>{
                            acum += (+l.credito||0) - (+l.debito||0)
                            const cor = l.tipo==='VENDA'?'var(--cy)':(l.tipo==='COMPRA MADEIRA'||l.tipo==='COMPRA PINUS')?'var(--rd)':l.tipo==='CRÉDITO'?'var(--am)':l.tipo==='DÉBITO'?'var(--pp)':'var(--gn)'
                            const podeExcluir = ['client_payments','supplier_payments','account_adjustments'].includes(l.origem)
                            return (
                              <div key={j} className="grid px-2 py-1.5" style={{gridTemplateColumns: podeExcluir?'50px 1fr 62px 62px 44px':'50px 1fr 62px 62px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'9px'}}>
                                <span style={{color:'var(--t3)'}}>{fmtD(l.data)?.slice(0,5)}</span>
                                <div style={{overflow:'hidden'}}>
                                  <div style={{fontWeight:700,color:cor}}>{l.tipo}</div>
                                  <div style={{color:'var(--t3)',fontSize:'8px',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                                    {l.descricao}{l.documento&&l.documento!=='—'?` · ${l.documento}`:''}{+l.toneladas>0?` · ${(+l.toneladas).toFixed(1)}t`:''}
                                  </div>
                                </div>
                                <span style={{textAlign:'right',color:+l.credito!==0?'var(--gn)':'var(--t3)'}}>
                                  {+l.credito!==0?(+l.credito).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—'}
                                </span>
                                <span style={{textAlign:'right',color:+l.debito!==0?'var(--rd)':'var(--t3)'}}>
                                  {+l.debito!==0?(+l.debito).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—'}
                                </span>
                                {podeExcluir && (
                                  <span onClick={()=>editarLancamento(l)}
                                    style={{textAlign:'center',color:'var(--cy)',cursor:'pointer',fontWeight:700}}
                                    title="Editar">✏️</span>
                                )}
                                {podeExcluir && (
                                  <span onClick={()=>deleteLancamento(l.origem, l.id)}
                                    style={{textAlign:'center',color:'var(--rd)',cursor:'pointer',fontWeight:700}}
                                    title="Excluir lançamento">🗑️</span>
                                )}
                              </div>
                            )
                          })
                        })()}
                        <div className="px-2 py-1.5 flex justify-between" style={{background:'rgba(249,115,22,.1)',borderTop:'2px solid rgba(249,115,22,.3)',fontSize:'10px',fontWeight:800}}>
                          <span>SALDO FINAL</span>
                          <span style={{color:sf>0?'var(--gn)':'var(--rd)'}}>{money(sf)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Movimento mensal */}
          {extrato.length > 0 && (
            <>
              <div style={{fontSize:'10px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'6px'}}>
                📆 Movimento mês a mês
              </div>
              <div className="rounded-xl overflow-hidden" style={{border:'1px solid var(--bd)'}}>
                <div className="grid px-2 py-2" style={{gridTemplateColumns:'1fr 44px 60px 60px 62px',background:'var(--s2)',fontSize:'8px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
                  <span>Parceiro</span><span>Mês</span><span style={{textAlign:'right'}}>Vendas</span><span style={{textAlign:'right'}}>Compras</span><span style={{textAlign:'right'}}>Saldo</span>
                </div>
                {extrato.map((e:any,i:number)=>(
                  <div key={i} className="grid px-2 py-2" style={{gridTemplateColumns:'1fr 44px 60px 60px 62px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'9px'}}>
                    <span style={{fontWeight:700,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{e.parceiro}</span>
                    <span style={{color:'var(--t3)'}}>{e.mes?.slice(5)}/{e.mes?.slice(2,4)}</span>
                    <span style={{textAlign:'right',color:'var(--cy)'}}>{+e.vendas>0?(+e.vendas).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—'}</span>
                    <span style={{textAlign:'right',color:'var(--rd)'}}>{+e.compras>0?(+e.compras).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—'}</span>
                    <span style={{textAlign:'right',fontWeight:700,color:+e.saldo_mes>0?'var(--gn)':+e.saldo_mes<0?'var(--rd)':'var(--t3)'}}>
                      {(+e.saldo_mes).toLocaleString('pt-BR',{maximumFractionDigits:0})}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Modal de lançamento */}
          <Modal open={editLancModal} onClose={()=>setEditLancModal(false)} title="✏️ Editar Lançamento"
            footer={<><Btn onClick={()=>setEditLancModal(false)}>Cancelar</Btn><Btn onClick={saveEditLanc} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar'}</Btn></>}>
            <div style={{fontSize:'11px',color:'var(--t3)',marginBottom:'10px'}}>Tipo: <b style={{color:'var(--t1)'}}>{editLanc.tipo}</b></div>
            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Data *" value={editLanc.data} onChange={(v:string)=>setEditLanc((e:any)=>({...e,data:v}))} type="date" />
              <Input label="Valor R$ *" value={editLanc.valor} onChange={(v:string)=>setEditLanc((e:any)=>({...e,valor:v}))} type="number" placeholder="0.00" />
            </div>
            {editLanc.origem==='account_adjustments' && (
              <Input label="Descrição" value={editLanc.descricao} onChange={(v:string)=>setEditLanc((e:any)=>({...e,descricao:v}))} placeholder="Descrição do ajuste" />
            )}
          </Modal>

          <Modal open={payModal} onClose={()=>setPayModal(false)} title={payTipo==='receber'?'💵 Registrar Recebimento':'💸 Registrar Pagamento'}
            footer={<><Btn onClick={()=>setPayModal(false)}>Cancelar</Btn><Btn onClick={savePayment} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar'}</Btn></>}>

            <div className="flex gap-2 mb-3">
              {([['receber','💵 Recebi (cliente pagou)'],['pagar','💸 Paguei (para fornecedor)']] as ['receber'|'pagar',string][]).map(([k,l])=>(
                <div key={k} onClick={()=>setPayTipo(k)}
                  style={{flex:1,textAlign:'center',padding:'8px',borderRadius:'10px',fontSize:'10px',fontWeight:700,cursor:'pointer',
                    background:payTipo===k?'rgba(249,115,22,.12)':'var(--s2)',
                    border:`1px solid ${payTipo===k?'rgba(249,115,22,.4)':'var(--bd)'}`,
                    color:payTipo===k?'#f97316':'var(--t2)'}}>{l}</div>
              ))}
            </div>

            <SelectComCadastro label="Parceiro *"
              tipo={payTipo==='receber' ? 'cliente' : 'fornecedor'}
              value={newPay.parceiro_id||''}
              onChange={(v:string)=>{
                const pc = parceiros.find((x:any)=>x.id===v)
                setNewPay((e:any)=>({...e, parceiro: pc?.nome_razao||'', parceiro_id: v||null}))
              }}
              options={parceiros
                .filter((p:any)=> payTipo==='receber' ? p.is_cliente : p.is_fornecedor)
                .map((p:any)=>({value:p.id,label:p.nome_razao}))}
              companyId={profile?.company_id} createdBy={profile?.display_name}
              onCreatedRefresh={() => loadParceiros()} />

            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Data *" value={newPay.payment_date} onChange={(v:string)=>setNewPay((e:any)=>({...e,payment_date:v}))} type="date" />
              <Input label="Valor R$ *" value={newPay.value} onChange={(v:string)=>setNewPay((e:any)=>({...e,value:v}))} type="number" placeholder="0.00" />
            </div>
            <Select label="Forma" value={newPay.method||''} onChange={(v:string)=>setNewPay((e:any)=>({...e,method:v}))}
              options={[{value:'',label:'—'},{value:'PIX',label:'PIX'},{value:'Transferência',label:'Transferência'},{value:'Boleto',label:'Boleto'},{value:'Dinheiro',label:'Dinheiro'},{value:'Cheque',label:'Cheque'},{value:'Compensação',label:'Compensação (troca)'}]} />
            <Input label="NF / documento de referência" value={newPay.invoice_ref} onChange={(v:string)=>setNewPay((e:any)=>({...e,invoice_ref:v}))} placeholder="Opcional" />
            <Textarea label="Observações" value={newPay.notes} onChange={(v:string)=>setNewPay((e:any)=>({...e,notes:v}))} rows={2} placeholder="Opcional..." />
          </Modal>
        </>
      )}

      {tab === 'autoriz' && (
        <>
          <div className="flex justify-between items-center mb-3">
            <span style={{fontSize:'9px',color:'var(--t3)'}}>Documento de liberação para saída de produto</span>
            <Btn onClick={()=>{setNewAut({auth_date:td(), unit:'ton'});setAutModal(true)}} variant="primary" size="sm">+ Nova Autorização</Btn>
          </div>

          {autorizacoes.length === 0 ? <Empty icon="📝" text="Nenhuma autorização emitida." /> : (
            <div className="flex flex-col gap-2">
              {autorizacoes.map((a:any) => (
                <div key={a.id} className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <span style={{fontSize:'13px',fontWeight:800}}>Nº {a.numero}</span>
                      <span style={{fontSize:'10px',color:'var(--t3)'}}> · {fmtD(a.auth_date)}{a.auth_time?` · ${a.auth_time}`:''}</span>
                    </div>
                    <div className="flex gap-1">
                      <span onClick={()=>imprimirAutorizacao(a)} style={{cursor:'pointer',fontSize:'15px'}} title="Imprimir">🖨️</span>
                      <span onClick={()=>deleteAutorizacao(a.id)} style={{cursor:'pointer',fontSize:'14px',color:'var(--rd)'}} title="Excluir">🗑️</span>
                    </div>
                  </div>
                  <div style={{fontSize:'11px'}}>
                    <div><b>Cliente:</b> {a.client_name}</div>
                    <div><b>Produto:</b> {a.product_name}{a.quantity?` · ${(+a.quantity).toLocaleString('pt-BR',{minimumFractionDigits:2})} ${a.unit==='m3'?'m³':'t'}`:''}</div>
                    {a.driver_name && <div><b>Motorista:</b> {a.driver_name}{a.plate?` · ${a.plate}`:''}</div>}
                    {a.operator_name && <div><b>Operador:</b> {a.operator_name}</div>}
                    <div style={{color:'var(--t3)',fontSize:'9px',marginTop:'3px'}}>Liberado por {a.released_by}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Modal de nova autorização */}
          <Modal open={autModal} onClose={()=>setAutModal(false)} title="📝 Nova Autorização de Carregamento"
            footer={<><Btn onClick={()=>setAutModal(false)}>Cancelar</Btn><Btn onClick={saveAutorizacao} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar'}</Btn></>}>

            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Data do carregamento *" value={newAut.auth_date} onChange={(v:string)=>setNewAut((e:any)=>({...e,auth_date:v}))} type="date" />
              <Input label="Hora prevista" value={newAut.auth_time} onChange={(v:string)=>setNewAut((e:any)=>({...e,auth_time:v}))} type="time" />
            </div>

            <SelectComCadastro label="Cliente *" tipo="cliente" value={newAut.client_id||''}
              onChange={(v:string)=>{
                const c = clients.find((x:any)=>x.id===v)
                setNewAut((e:any)=>({...e, client_id:v, client_name:c?.name||''}))
              }}
              options={clients.map((c:any)=>({value:c.id,label:c.name}))}
              companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={()=>loadMeta()} />

            <SelectComCadastro label="Produto *" tipo="produto" value={newAut.product_id||''}
              onChange={(v:string)=>{
                const p = products.find((x:any)=>x.id===v)
                setNewAut((e:any)=>({...e, product_id:v, product_name:p?.name||''}))
              }}
              options={products.map((p:any)=>({value:p.id,label:p.name}))}
              companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={()=>loadMeta()} />

            <div className="grid grid-cols-2 gap-x-3">
              <Input label="Quantidade" value={newAut.quantity} onChange={(v:string)=>setNewAut((e:any)=>({...e,quantity:v}))} type="number" placeholder="0.00" />
              <Select label="Unidade" value={newAut.unit||'ton'} onChange={(v:string)=>setNewAut((e:any)=>({...e,unit:v}))}
                options={[{value:'ton',label:'Toneladas'},{value:'m3',label:'Metros cúbicos'}]} />
            </div>

            {motoristas.length > 0 ? (
              <>
                <Select label="Motorista" value={newAut.driver_id||''}
                  onChange={(v:string)=>{
                    if (v==='__OUTRO__') { setNewAut((e:any)=>({...e, driver_id:'__OUTRO__', driver_name:''})); return }
                    const m = motoristas.find((x:any)=>x.id===v)
                    setNewAut((e:any)=>({...e, driver_id:v, driver_name:m?.name||''}))
                  }}
                  options={[{value:'',label:'Selecione...'}, ...motoristas.map((m:any)=>({value:m.id,label:m.name})), {value:'__OUTRO__',label:'➕ Outro (digitar)'}]} />
                {newAut.driver_id==='__OUTRO__' && (
                  <Input label="Nome do motorista" value={newAut.driver_name} onChange={(v:string)=>setNewAut((e:any)=>({...e,driver_name:v}))} placeholder="Digite o nome do motorista" />
                )}
              </>
            ) : (
              <Input label="Motorista" value={newAut.driver_name} onChange={(v:string)=>setNewAut((e:any)=>({...e,driver_name:v}))} placeholder="Nome do motorista" />
            )}

            <Input label="Placa" value={newAut.plate} onChange={(v:string)=>setNewAut((e:any)=>({...e,plate:v.toUpperCase()}))} placeholder="AAA0A00" />
            <Input label="Operador" value={newAut.operator_name} onChange={(v:string)=>setNewAut((e:any)=>({...e,operator_name:v}))} placeholder="Nome do operador que vai carregar" />
            <Input label="Nota Fiscal (NF)" value={newAut.invoice} onChange={(v:string)=>setNewAut((e:any)=>({...e,invoice:v}))} placeholder="Nº da NF (opcional)" />

            {/* ── Transportador + Frete (lança junto na venda gerada) ── */}
            <div style={{borderTop:'1px dashed var(--bd)',margin:'6px 0 8px',paddingTop:'8px'}}>
              <label style={{display:'flex',alignItems:'center',gap:'8px',fontSize:'12px',fontWeight:700,color:'var(--t1)',cursor:'pointer',marginBottom:'8px'}}>
                <input type="checkbox" checked={newAut.gerar_venda!==false} onChange={e=>setNewAut((x:any)=>({...x,gerar_venda:e.target.checked}))} />
                🚚 Gerar venda automática com frete ao salvar
              </label>
              {newAut.gerar_venda!==false && (
                <>
                  {transportadoras.length > 0 ? (
                    <Select label="Transportador" value={newAut.transportadora_id||''}
                      onChange={(v:string)=>{
                        if (v==='__OUTRO__') { setNewAut((e:any)=>({...e, transportadora_id:'__OUTRO__', transportadora_nome:''})); return }
                        const t = transportadoras.find((x:any)=>x.id===v)
                        setNewAut((e:any)=>({...e, transportadora_id:v, transportadora_nome:t?.name||''}))
                      }}
                      options={[{value:'',label:'Selecione...'}, ...transportadoras.map((t:any)=>({value:t.id,label:t.name})), {value:'__OUTRO__',label:'➕ Outro (digitar)'}]} />
                  ) : (
                    <Input label="Transportador" value={newAut.transportadora_nome} onChange={(v:string)=>setNewAut((e:any)=>({...e,transportadora_nome:v}))} placeholder="Nome do transportador" />
                  )}
                  {newAut.transportadora_id==='__OUTRO__' && (
                    <Input label="Nome do transportador" value={newAut.transportadora_nome} onChange={(v:string)=>setNewAut((e:any)=>({...e,transportadora_nome:v}))} placeholder="Digite o transportador" />
                  )}
                  <Input label="Frete R$/tonelada" value={newAut.frete_ton} onChange={(v:string)=>setNewAut((e:any)=>({...e,frete_ton:v}))} type="number" placeholder="Ex: 70.00" />
                  <div style={{fontSize:'9.5px',color:'var(--t3)',padding:'6px 2px'}}>A venda é criada com cliente, produto, quantidade, motorista, placa e o frete já lançado (frete = R$/ton × toneladas). O valor da mercadoria você completa depois no romaneio.</div>
                </>
              )}
            </div>

            <div style={{fontSize:'10px',color:'var(--t3)',padding:'8px',background:'var(--s2)',borderRadius:'8px',marginBottom:'8px'}}>
              🔒 <b>Responsável pela liberação:</b> {profile?.display_name || 'Usuário atual'} (preenchido automaticamente)
            </div>

            <Textarea label="Observações" value={newAut.notes} onChange={(v:string)=>setNewAut((e:any)=>({...e,notes:v}))} rows={2} placeholder="Opcional..." />
          </Modal>
        </>
      )}

      {tab === 'relatorio' && (
        <>
          <div className="rounded-xl p-3 mb-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
            <div style={{fontSize:'9px',fontWeight:700,color:'rgba(249,115,22,.65)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'8px'}}>FILTROS</div>
            <div className="grid grid-cols-2 gap-x-3">
              <Input label="De" value={rFrom} onChange={setRFrom} type="date" />
              <Input label="Até" value={rTo} onChange={setRTo} type="date" />
            </div>
            <Select label="Cliente" value={rCli} onChange={setRCli}
              options={[{value:'',label:'Todos os clientes'}, ...clients.map(x=>({value:x.id,label:x.name}))]} />
            <Select label="Produto" value={rProd} onChange={setRProd}
              options={[{value:'',label:'Todos os produtos'}, ...products.map(x=>({value:x.id,label:x.name}))]} />

            {/* Modo do relatório (igual ao frete) */}
            <div style={{display:'flex',gap:'8px',marginTop:'4px',marginBottom:'2px'}}>
              {([['periodo','📅 Período (simplificado)'],['completo','💰 Completo (conta corrente real)']] as [any,string][]).map(([m,l])=>(
                <button key={m} onClick={()=>setRModo(m)}
                  style={{flex:1,padding:'7px 10px',borderRadius:'9px',cursor:'pointer',fontSize:'11px',fontWeight:700,border:'1px solid',
                    borderColor: rModo===m?'var(--cy)':'var(--bd)',
                    background: rModo===m?'rgba(13,148,136,.12)':'transparent',
                    color: rModo===m?'var(--cy)':'var(--t3)'}}>{l}</button>
              ))}
            </div>
            <div style={{fontSize:'10px',color:'var(--t3)',marginBottom:'4px'}}>
              {rModo==='periodo' ? 'Vendas e conta corrente só do período filtrado.' : 'Conta corrente real acumulada (todo o histórico), independente das datas.'}
            </div>

            <div className="flex gap-2">
              {(rFrom||rTo||rCli||rProd) && <Btn onClick={()=>{setRFrom('');setRTo('');setRCli('');setRProd('')}} size="sm" variant="secondary">✕ Limpar</Btn>}
              <Btn onClick={exportPDF} size="sm" variant="primary">📄 Exportar PDF</Btn>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 mb-3">
            <KPI num={rep.length} label="Romaneios" color="blue" />
            <KPI num={`${repTons.toFixed(1)}t`} label="Toneladas" color="orange" />
            <KPI num={`${repM3.toFixed(1)}m³`} label="Metros" color="green" />
            <KPI num={money(repVal).replace('R$ ','R$')} label="Faturado" color="purple" />
          </div>

          {prodRows.length === 0 ? <Empty icon="📊" text="Nenhuma venda no período." /> : (
            <>
              <div style={{fontSize:'10px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'6px'}}>📦 Por Produto</div>
              <div className="rounded-xl overflow-hidden mb-3" style={{border:'1px solid var(--bd)'}}>
                <div className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 32px 50px 48px 64px 76px',background:'var(--s2)',fontSize:'9px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
                  <span>Produto</span><span style={{textAlign:'right'}}>Qtd</span><span style={{textAlign:'right'}}>Ton</span><span style={{textAlign:'right'}}>m³</span><span style={{textAlign:'right'}}>R$/m³</span><span style={{textAlign:'right'}}>Valor</span>
                </div>
                {prodRows.map((x,i)=>(
                  <div key={i} className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 32px 50px 48px 64px 76px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'11px'}}>
                    <span style={{fontWeight:700}}>{x.nome}</span>
                    <span style={{textAlign:'right',color:'var(--t2)'}}>{x.qtd}</span>
                    <span style={{textAlign:'right',color:'var(--cy)'}}>{x.tons.toFixed(3)}</span>
                    <span style={{textAlign:'right',color:'var(--gn)'}}>{x.m3.toFixed(1)}</span>
                    <span style={{textAlign:'right',color:'var(--t2)'}}>{x.m3>0&&x.val>0?money(x.val/x.m3).replace('R$ ',''):'—'}</span>
                    <span style={{textAlign:'right',color:'#f97316',fontWeight:700}}>{x.val>0?money(x.val).replace('R$ ',''):'—'}</span>
                  </div>
                ))}
              </div>

              <div style={{fontSize:'10px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'6px'}}>🤝 Por Cliente</div>
              <div className="rounded-xl overflow-hidden mb-3" style={{border:'1px solid var(--bd)'}}>
                <div className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 32px 50px 48px 64px 76px',background:'var(--s2)',fontSize:'9px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
                  <span>Cliente</span><span style={{textAlign:'right'}}>Qtd</span><span style={{textAlign:'right'}}>Ton</span><span style={{textAlign:'right'}}>m³</span><span style={{textAlign:'right'}}>R$/m³</span><span style={{textAlign:'right'}}>Valor</span>
                </div>
                {cliRows.map((x,i)=>(
                  <div key={i} className="grid px-3 py-2" style={{gridTemplateColumns:'1fr 32px 50px 48px 64px 76px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'11px'}}>
                    <span style={{fontWeight:700}}>{x.nome}</span>
                    <span style={{textAlign:'right',color:'var(--t2)'}}>{x.qtd}</span>
                    <span style={{textAlign:'right',color:'var(--cy)'}}>{x.tons.toFixed(3)}</span>
                    <span style={{textAlign:'right',color:'var(--gn)'}}>{x.m3.toFixed(1)}</span>
                    <span style={{textAlign:'right',color:'var(--t2)'}}>{x.m3>0&&x.val>0?money(x.val/x.m3).replace('R$ ',''):'—'}</span>
                    <span style={{textAlign:'right',color:'#f97316',fontWeight:700}}>{x.val>0?money(x.val).replace('R$ ',''):'—'}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* NF Complementares do período */}
          {repNfc.length > 0 && (
            <div style={{marginTop:'4px'}}>
              <div style={{fontSize:'10px',fontWeight:700,color:'#a855f7',textTransform:'uppercase',letterSpacing:'.5px',marginBottom:'6px'}}>🧾 NF Complementares</div>
              <div className="rounded-xl overflow-hidden mb-3" style={{border:'1px solid #a855f7'}}>
                <div className="grid px-3 py-2" style={{gridTemplateColumns:'58px 64px 52px 58px 1fr 48px 72px',background:'rgba(168,85,247,.12)',fontSize:'9px',fontWeight:700,color:'#a855f7',textTransform:'uppercase'}}>
                  <span>Data</span><span>NF Compl.</span><span>Romaneio</span><span>NF Venda</span><span>Cliente</span><span style={{textAlign:'right'}}>Ton</span><span style={{textAlign:'right'}}>Total</span>
                </div>
                {repNfc.map((n:any,i:number)=>(
                  <div key={i} className="grid px-3 py-2" style={{gridTemplateColumns:'58px 64px 52px 58px 1fr 48px 72px',background:'var(--s1)',borderTop:'1px solid var(--bd)',fontSize:'11px'}}>
                    <span style={{color:'var(--t2)'}}>{n.data?new Date(n.data+'T00:00:00').toLocaleDateString('pt-BR'):'—'}</span>
                    <span style={{color:'#a855f7',fontWeight:700}}>{n.nf_numero}</span>
                    <span style={{color:'var(--t3)'}}>{n.romaneio_num||'—'}</span>
                    <span style={{color:'var(--t3)'}}>{nfVendaMapTela[n.sale_id]||'—'}</span>
                    <span style={{fontWeight:600}}>{n.client_name||'—'}</span>
                    <span style={{textAlign:'right',color:'var(--cy)'}}>{n.tonelada?(+n.tonelada).toFixed(2):'—'}</span>
                    <span style={{textAlign:'right',color:'#a855f7',fontWeight:700}}>{n.valor_total?money(+n.valor_total).replace('R$ ',''):'—'}</span>
                  </div>
                ))}
                <div className="grid px-3 py-2" style={{gridTemplateColumns:'58px 64px 52px 58px 1fr 48px 72px',background:'rgba(168,85,247,.12)',borderTop:'2px solid #a855f7',fontSize:'11px',fontWeight:800}}>
                  <span style={{gridColumn:'span 5',color:'#a855f7'}}>TOTAL COMPLEMENTARES</span>
                  <span style={{textAlign:'right',color:'var(--cy)'}}>{repNfcTon.toFixed(2)}</span>
                  <span style={{textAlign:'right',color:'#a855f7'}}>{money(repNfcVal).replace('R$ ','')}</span>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'folha' && (
        <div className="rounded-xl p-4" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
          <div style={{fontSize:'12px',fontWeight:700,color:'#f97316',marginBottom:'6px'}}>📄 Folha "Saída Matriz" (1 por carga)</div>
          <div style={{fontSize:'12px',color:'var(--t2)',lineHeight:1.5,marginBottom:'14px'}}>
            Imprime a folha no formato usado na fábrica: cabeçalho (data, motorista), bloco principal
            (tipo lâmina, largura/compri., chapas, total folhas) e bloco de retalho (altura, comprimento, largura).
            O conferente preenche uma folha por carga e depois a saída é lançada no sistema pela aba <b>Ativos</b>.
          </div>
          <div className="flex gap-2">
            <Btn onClick={()=>imprimirFolhaSaida(50,22)} variant="primary" size="md">🖨️ Imprimir folha (50 linhas)</Btn>
            <Btn onClick={()=>imprimirFolhaSaida(30,14)} size="md">🖨️ 30 linhas</Btn>
          </div>
        </div>
      )}

      {tab === 'nfcompl' && (
        <div className="rounded-xl p-4" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'10px',flexWrap:'wrap',gap:'8px'}}>
            <div>
              <div style={{fontSize:'13px',fontWeight:700,color:'#a855f7'}}>🧾 Notas Fiscais Complementares</div>
              <div style={{fontSize:'11px',color:'var(--t3)'}}>Lance uma NF complementar vinculada a uma venda.</div>
            </div>
            <Btn variant="primary" onClick={()=>{ setNfc({data:new Date().toISOString().slice(0,10)}); setNfcModal(true) }}>+ NF Complementar</Btn>
          </div>
          {nfcompls.length===0 ? (
            <Empty icon="🧾" text="Nenhuma NF complementar lançada." />
          ) : (
            <div style={{overflowX:'auto'}}>
              <table style={{width:'100%',borderCollapse:'collapse',fontSize:'11px'}}>
                <thead><tr style={{background:'var(--s2)'}}>
                  {['Data','NF Compl.','Romaneio','Cliente','Ton','Vlr Unit','Valor Total',''].map((h,i)=>(
                    <th key={i} style={{padding:'6px 8px',textAlign: i>=4&&i<7?'right':'left',color:'var(--t2)',fontWeight:700}}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {nfcompls.map((n:any)=>(
                    <tr key={n.id} style={{borderBottom:'1px solid var(--bd)'}}>
                      <td style={{padding:'6px 8px',color:'var(--t1)'}}>{n.data?new Date(n.data+'T00:00:00').toLocaleDateString('pt-BR'):'—'}</td>
                      <td style={{padding:'6px 8px',color:'#a855f7',fontWeight:700}}>{n.nf_numero}</td>
                      <td style={{padding:'6px 8px',color:'var(--t3)'}}>{n.romaneio_num||'—'}</td>
                      <td style={{padding:'6px 8px',color:'var(--t1)'}}>{n.client_name||'—'}</td>
                      <td style={{padding:'6px 8px',textAlign:'right',color:'var(--t1)'}}>{n.tonelada?Number(n.tonelada).toFixed(2):'—'}</td>
                      <td style={{padding:'6px 8px',textAlign:'right',color:'var(--t1)'}}>{n.valor_unit?'R$ '+Number(n.valor_unit).toLocaleString('pt-BR',{minimumFractionDigits:2}):'—'}</td>
                      <td style={{padding:'6px 8px',textAlign:'right',color:'var(--gn)',fontWeight:700}}>{n.valor_total?'R$ '+Number(n.valor_total).toLocaleString('pt-BR',{minimumFractionDigits:2}):'—'}</td>
                      <td style={{padding:'6px 8px',textAlign:'right'}}><button onClick={()=>delNfcompl(n.id)} style={{border:'none',background:'none',cursor:'pointer',fontSize:'14px',color:'#ef4444'}}>🗑️</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab !== 'relatorio' && tab !== 'extrato' && tab !== 'folha' && tab !== 'nfcompl' && (loading ? <Empty icon="⏳" text="Carregando..." /> :
       orders.length === 0 ? <Empty icon="🛒" text="Nenhum romaneio encontrado." /> : (() => {
        const termo = buscaVendas.trim().toLowerCase()
        const ordersFiltrados = !termo ? orders : orders.filter((o:any) => {
          const campos = [
            o.romaneio_num, o.client_name, o.driver, o.plate, o.product_name,
            o.invoice, o.sale_date, o.total_value, o.payment_status,
            o.weight_tons, o.volume_m3
          ].map(x => (x===null||x===undefined) ? '' : String(x).toLowerCase())
          return campos.some(c => c.includes(termo))
        })
        return (
        <div className="flex flex-col gap-2">
          <input value={buscaVendas} onChange={e=>setBuscaVendas(e.target.value)}
            placeholder="🔍 Buscar por cliente, motorista, placa, produto, NF, data, valor..."
            className="w-full rounded-xl px-3 py-2 text-xs outline-none mb-1"
            style={{background:'var(--s2)',border:'1px solid var(--bd)',color:'var(--t1)',fontFamily:'Sora,system-ui,sans-serif'}} />
          {termo && <div style={{fontSize:'9px',color:'var(--t3)',marginBottom:'4px'}}>{ordersFiltrados.length} resultado(s)</div>}
          {ordersFiltrados.map(o => (
            <div key={o.id} onClick={() => setView(o)}
              className="rounded-xl p-3 cursor-pointer"
              style={{ background:'var(--s1)', border:`1px solid ${o.status==='cancelled'?'rgba(239,68,68,.3)':'var(--bd)'}` }}>
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-bold" style={{ color:'var(--cy)', fontSize:'13px' }}>
                      Nº {o.romaneio_num}
                    </span>
                    {o.invoice && <span className="text-xs" style={{color:'var(--t3)'}}>NF {o.invoice}</span>}
                    {o.payment_status && <Badge color={o.payment_status==='pago'?'green':'amber'}>{o.payment_status==='pago'?'✅ Pago':'⏳ Pendente'}</Badge>}
                    <Badge color={STATUS_C[o.status]||'gray'}>
                      {o.status === 'active' ? '✅ Ativo' : '❌ Cancelado'}
                    </Badge>
                  </div>
                  <div className="font-bold text-sm">{o.client_name}</div>
                  <div className="text-xs mt-0.5" style={{ color:'var(--t2)' }}>
                    {o.product_name} · {o.weight_tons ? `${parseFloat(o.weight_tons).toFixed(3)} t` : ''}{o.volume_m3 ? ` · ${parseFloat(o.volume_m3).toFixed(2)} m³` : ''}
                  </div>
                  <div className="text-xs" style={{ color:'var(--t3)' }}>
                    📅 {fmtD(o.sale_date)}{o.exit_time ? ' às ' + o.exit_time.slice(0,5) : ''}
                    {o.driver ? ' · 🚗 ' + o.driver : ''}
                    {o.plate ? ' · 🚛 ' + o.plate : ''}
                  </div>
                  {o.total_value > 0 && (
                    <div className="text-xs font-bold mt-0.5" style={{color:'#f97316'}}>
                      {money(o.total_value)}{o.unit_price ? ` (${money(o.unit_price)}/un)` : ''}
                    </div>
                  )}
                </div>
                <div className="flex gap-1 ml-2" onClick={ev => ev.stopPropagation()}>
                  {o.status === 'active' && <>
                    <Btn onClick={() => abrirEdicaoRomaneio(o)} size="sm">✏️</Btn>
                    <Btn onClick={() => cancel(o.id)} variant="danger" size="sm">✕</Btn>
                  </>}
                </div>
              </div>
            </div>
          ))}
        </div>
        )
      })())}

      {/* Detalhe */}
      <Modal open={!!view} onClose={() => setView(null)} title={`Romaneio Nº ${view?.romaneio_num || ''}`}>
        {view && (
          <div className="flex flex-col gap-1">
            {[
              ['Nº Romaneio', String(view.romaneio_num)],
              ['Data', fmtD(view.sale_date)],
              ['Hora Saída', view.exit_time?.slice(0,5) || '—'],
              ['Cliente', view.client_name || '—'],
              ['Produto', view.product_name || '—'],
              ['Toneladas', view.weight_tons ? `${parseFloat(view.weight_tons).toFixed(3)} t` : '—'],
              ['Metros (m³)', view.volume_m3 ? `${parseFloat(view.volume_m3).toFixed(2)} m³` : '—'],
              ['Motorista', view.driver || '—'],
              ['Placa', view.plate || '—'],
              ['Nº Nota Fiscal', view.invoice || '—'],
              ['Valor unitário', view.unit_price ? money(view.unit_price) : '—'],
              ['Valor total', view.total_value ? money(view.total_value) : '—'],
              ['Pagamento', view.payment_status === 'pago' ? '✅ Pago' : view.payment_status === 'pendente' ? '⏳ Pendente' : '—'],
              ['Observações', view.notes || '—'],
              ['Registrado por', view.created_by || '—'],
              ['Status', view.status === 'active' ? '✅ Ativo' : '❌ Cancelado'],
            ].map(([l,v],i) => (
              <div key={i} className="flex justify-between py-1.5 border-b" style={{ borderColor:'var(--bd)', fontSize:'12px' }}>
                <span style={{ color:'var(--t3)' }}>{l}</span>
                <span style={{ fontWeight:600 }}>{v}</span>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* NF Complementar */}
      <Modal open={nfcModal} onClose={()=>setNfcModal(false)} title="🧾 Nova NF Complementar">
        <div className="flex flex-col gap-3">
          <Select label="Venda / Romaneio que está complementando *" value={nfc.sale_id||''}
            onChange={(v:string)=>setNfc((e:any)=>({...e, sale_id:v}))}
            options={[{value:'',label:'Selecione a venda...'}, ...orders
              .filter((o:any)=>o.status==='active')
              .map((o:any)=>({ value:o.id, label:`Romaneio ${o.romaneio_num||'—'} · ${o.client_name||''} · ${o.invoice?('NF '+o.invoice):'s/ NF'} · ${o.sale_date?new Date(o.sale_date+'T00:00:00').toLocaleDateString('pt-BR'):''}` }))]} />
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="Nº NF Complementar *" value={nfc.nf_numero||''} onChange={(v:string)=>setNfc((e:any)=>({...e, nf_numero:v}))} placeholder="Ex: 1234" />
            <Input label="Data *" type="date" value={nfc.data||''} onChange={(v:string)=>setNfc((e:any)=>({...e, data:v}))} />
          </div>
          <div className="grid grid-cols-2 gap-x-3">
            <Input label="Tonelada" type="number" value={nfc.tonelada||''} onChange={(v:string)=>{
              const vu=num(nfc.valor_unit); const t=parseFloat(v)||0
              setNfc((e:any)=>({...e, tonelada:v, valor_total: t>0&&vu>0?(t*vu).toFixed(2):e.valor_total}))
            }} placeholder="0.000" />
            <Input label="Valor unitário R$" type="number" value={nfc.valor_unit||''} onChange={(v:string)=>{
              const t=num(nfc.tonelada); const vu=parseFloat(v)||0
              setNfc((e:any)=>({...e, valor_unit:v, valor_total: t>0&&vu>0?(t*vu).toFixed(2):e.valor_total}))
            }} placeholder="0.00" />
          </div>
          <Input label="Valor total R$ (calculado)" type="number" value={nfc.valor_total||''} onChange={(v:string)=>setNfc((e:any)=>({...e, valor_total:v}))} placeholder="0.00" />
          <Input label="Observação" value={nfc.obs||''} onChange={(v:string)=>setNfc((e:any)=>({...e, obs:v}))} placeholder="Opcional" />
          <div className="flex justify-end gap-2">
            <Btn onClick={()=>setNfcModal(false)}>Cancelar</Btn>
            <Btn variant="primary" onClick={saveNfcompl} disabled={saving}>{saving?'Salvando…':'💾 Lançar NF Complementar'}</Btn>
          </div>
        </div>
      </Modal>

      {/* Novo Romaneio */}
      <Modal open={modal} onClose={() => setModal(false)}
        title={editing.id ? `Editar Romaneio Nº ${editing.romaneio_num}` : 'Novo Romaneio'}
        footer={
          <>
            <Btn onClick={() => setModal(false)}>Cancelar</Btn>
            <Btn onClick={save} variant="primary" size="md" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar'}
            </Btn>
          </>
        }>

        <div className="grid grid-cols-2 gap-x-3">
          <Input label="Data *" value={editing.sale_date} onChange={(v:string) => setEditing((e:any) => ({...e, sale_date:v}))} type="date" />
          <Input label="Hora Saída *" value={editing.exit_time} onChange={(v:string) => setEditing((e:any) => ({...e, exit_time:v}))} type="time" />
        </div>

        <SelectComCadastro label="Cliente *" tipo="cliente" value={editing.client_id||''}
          onChange={(v:string) => setEditing((e:any) => ({...e, client_id:v}))}
          options={clients.map(c => ({value:c.id, label:c.name}))}
          companyId={profile?.company_id} createdBy={profile?.display_name}
          onCreatedRefresh={() => loadMeta()} />

        <SelectComCadastro label="Produto *" tipo="produto" value={editing.product_id||''}
          onChange={(v:string) => setEditing((e:any) => ({...e, product_id:v}))}
          options={products.map(p => ({value:p.id, label:p.name}))}
          companyId={profile?.company_id} createdBy={profile?.display_name}
          onCreatedRefresh={() => loadMeta()} />

        {(() => {
          const pn = (products.find(p=>p.id===editing.product_id)?.name||'').toUpperCase()
          return pn.includes('LAMINA') || pn.includes('LÂMINA')
        })() && (
          <>
            {/* Buscar pacote pelo número (puxa m³ automático) */}
            <div className="rounded-lg p-2 mb-2" style={{background:'var(--s2)',border:'1px solid var(--bd)'}}>
              <div style={{fontSize:'9px',fontWeight:700,color:'rgba(249,115,22,.65)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'4px'}}>
                🏷️ Saída por número de pacote
              </div>
              <div style={{display:'flex',gap:'6px',alignItems:'flex-start'}}>
                <div style={{flex:1}}>
                  <Input label="Nº do(s) pacote(s)" value={editing.pacote_nums||''}
                    onChange={(v:string)=>setEditing((e:any)=>({...e, pacote_nums:v}))}
                    placeholder="Ex: 123 ou 123, 124, 125" />
                </div>
                <div style={{paddingTop:'18px'}}>
                  <Btn onClick={buscarPacotes} size="sm">🔍 Buscar</Btn>
                </div>
              </div>
              <div style={{fontSize:'9px',color:'var(--t3)'}}>Puxa o m³ dos pacotes automaticamente e marca como saído ao salvar.</div>
            </div>

            <LaminaCalc value={editing.volume_m3||''}
              onChange={(m3:string)=>setEditing((e:any)=>({...e, volume_m3:m3}))}
              companyId={profile?.company_id} createdBy={profile?.display_name} />
          </>
        )}

        <div style={{fontSize:'9px',fontWeight:700,color:'rgba(249,115,22,.65)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'4px',marginTop:'4px'}}>
          ⚠️ Preencha ao menos Toneladas ou Metros
        </div>
        <div className="grid grid-cols-2 gap-x-3">
          <Input label="Toneladas" value={editing.weight_tons} onChange={(v:string) => setEditing((e:any) => ({...e, weight_tons:v}))} type="number" placeholder="0.000" />
          <Input label="Metros (m³/ster)" value={editing.volume_m3} onChange={(v:string) => setEditing((e:any) => ({...e, volume_m3:v}))} type="number" placeholder="0.00" />
        </div>

        <div style={{fontSize:'9px',fontWeight:700,color:'rgba(249,115,22,.65)',textTransform:'uppercase',letterSpacing:'1px',marginBottom:'4px',marginTop:'4px'}}>
          💰 FATURAMENTO (opcional)
        </div>
        <div className="grid grid-cols-2 gap-x-3">
          <Input label="Nº Nota Fiscal" value={editing.invoice} onChange={(v:string) => setEditing((e:any) => ({...e, invoice:v}))} placeholder="Ex: 873" />
          <Select label="Pagamento" value={editing.payment_status||''} onChange={(v:string) => setEditing((e:any) => ({...e, payment_status:v}))}
            options={[{value:'',label:'—'},{value:'pago',label:'✅ Pago'},{value:'pendente',label:'⏳ Pendente'}]} />
        </div>
        <div className="grid grid-cols-2 gap-x-3">
          <Input label="Valor unitário R$" value={editing.unit_price} onChange={(v:string) => {
            const qtd = num(editing.weight_tons) || num(editing.volume_m3) || 0
            const up = parseFloat(v) || 0
            setEditing((e:any) => ({...e, unit_price:v, total_value: qtd>0&&up>0 ? (qtd*up).toFixed(2) : e.total_value}))
          }} type="number" placeholder="0.00" />
          <Input label="Valor total R$" value={editing.total_value} onChange={(v:string) => setEditing((e:any) => ({...e, total_value:v}))} type="number" placeholder="0.00" />
        </div>

        {/* NF Complementar dentro do romaneio */}
        <div style={{marginTop:'8px',borderTop:'1px dashed var(--bd)',paddingTop:'8px'}}>
          <label style={{display:'flex',alignItems:'center',gap:'8px',cursor:'pointer',fontSize:'10px',fontWeight:700,color: editing.tem_nfc?'#a855f7':'var(--t3)',textTransform:'uppercase',letterSpacing:'1px'}}>
            <input type="checkbox" checked={!!editing.tem_nfc}
              onChange={e=>setEditing((x:any)=>({...x, tem_nfc:e.target.checked}))}
              style={{width:'15px',height:'15px',accentColor:'#a855f7',cursor:'pointer'}} />
            🧾 Lançar NF Complementar
          </label>
          {editing.tem_nfc && (
            <div style={{marginTop:'8px'}}>
              <div className="grid grid-cols-2 gap-x-3">
                <Input label="Nº NF Complementar" value={editing.nfc_numero||''} onChange={(v:string)=>setEditing((e:any)=>({...e, nfc_numero:v}))} placeholder="Ex: 1234" />
                <Input label="Data da NF Compl." type="date" value={editing.nfc_data||''} onChange={(v:string)=>setEditing((e:any)=>({...e, nfc_data:v}))} />
              </div>
              <div className="grid grid-cols-2 gap-x-3">
                <Input label="Tonelada (compl.)" type="number" value={editing.nfc_tonelada||''} onChange={(v:string)=>{
                  setEditing((e:any)=>{ const t=num(v), vu=num(e.nfc_unit); return {...e, nfc_tonelada:v, nfc_total: (t>0&&vu>0)?(t*vu).toFixed(2):''} })
                }} placeholder="0.000" />
                <div />
              </div>
              <div className="grid grid-cols-2 gap-x-3">
                <Input label="Valor unitário (compl.)" type="number" value={editing.nfc_unit||''} onChange={(v:string)=>{
                  setEditing((e:any)=>{ const vu=num(v), t=num(e.nfc_tonelada); return {...e, nfc_unit:v, nfc_total: (t>0&&vu>0)?(t*vu).toFixed(2):''} })
                }} placeholder="0.00" />
                <Input label="Valor total (compl.) = ton × unit" type="number" value={editing.nfc_total||''} readOnly placeholder="calculado" />
              </div>
            </div>
          )}
        </div>

        {motoristas.length > 0 ? (
          <SelectComCadastro label="Motorista *" tipo="motorista" value={editing.driver_id||''} onChange={(v:string) => {
            const m = motoristas.find(x=>x.id===v)
            setEditing((e:any)=>({...e, driver_id:v, driver: m?.name||''}))
          }} options={motoristas.map(m=>({value:m.id,label:m.name}))}
             companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => loadMeta()} />
        ) : (
          <Input label="Motorista *" value={editing.driver} onChange={(v:string) => setEditing((e:any) => ({...e, driver:v}))} placeholder="Nome completo do motorista" />
        )}
        {veiculos.length > 0 ? (
          <SelectComCadastro label="Placa / Veículo *" tipo="veiculo" value={editing.veiculo_id||''} onChange={(v:string) => {
            const ve = veiculos.find(x=>x.id===v)
            setEditing((e:any)=>({...e, veiculo_id:v, plate: ve?.placa||''}))
          }} options={veiculos.map(ve=>({value:ve.id,label:`${ve.placa} (${ve.tipo})`}))}
             companyId={profile?.company_id} createdBy={profile?.display_name} onCreatedRefresh={() => loadMeta()} />
        ) : (
          <Input label="Placa *" value={editing.plate} onChange={(v:string) => setEditing((e:any) => ({...e, plate:maskPlate(v)}))} placeholder="AAA0A00 ou AAA0000" />
        )}
        {/* Frete */}
        <div className="grid grid-cols-2 gap-x-3">
          {transportadoras.length > 0 ? (
            <>
              <Select label="Transportadora (frete)" value={editing.transportadora_id||''} onChange={(v:string) => {
                if (v==='__OUTRO__') { setEditing((e:any)=>({...e, transportadora_id:'__OUTRO__', transportadora_nome:''})); return }
                const t = transportadoras.find((x:any)=>x.id===v)
                setEditing((e:any)=>({...e, transportadora_id:v, transportadora_nome:t?.name||''}))
              }} options={[{value:'',label:'Sem frete / Selecione...'}, ...transportadoras.map((t:any)=>({value:t.id,label:t.name})), {value:'__OUTRO__',label:'➕ Outra (digitar)'}]} />
              {editing.transportadora_id==='__OUTRO__' && (
                <Input label="Nome da transportadora" value={editing.transportadora_nome} onChange={(v:string)=>setEditing((e:any)=>({...e,transportadora_nome:v}))} placeholder="Digite" />
              )}
            </>
          ) : (
            <Input label="Transportadora (frete)" value={editing.transportadora_nome} onChange={(v:string)=>setEditing((e:any)=>({...e,transportadora_nome:v}))} placeholder="Nome da transportadora" />
          )}
          <Input label="Frete R$ / tonelada" value={editing.frete_ton} onChange={(v:string) => setEditing((e:any) => ({...e, frete_ton:v}))} type="number" placeholder="0.00" />
        </div>
        {editing.frete_ton && editing.weight_tons && (() => {
          const tonCompl = editing.tem_nfc ? num(editing.nfc_tonelada) : 0
          const tonTotal = num(editing.weight_tons) + tonCompl
          return (
            <div style={{fontSize:'10px',color:'var(--t3)',marginBottom:'8px'}}>
              Frete total: R$ {(num(editing.frete_ton)*tonTotal).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}
              {tonCompl>0 && <span style={{color:'#a855f7'}}> · inclui {tonCompl.toFixed(3)}t da complementar ({tonTotal.toFixed(3)}t total)</span>}
            </div>
          )
        })()}
        <Textarea label="Observações" value={editing.notes} onChange={(v:string) => setEditing((e:any) => ({...e, notes:v}))} rows={2} placeholder="Opcional..." />
      </Modal>

      {/* Cadastro rápido de cliente */}
      <Modal open={clientModal} onClose={() => setClientModal(false)} title="Novo Cliente"
        footer={<><Btn onClick={() => setClientModal(false)}>Cancelar</Btn><Btn onClick={saveClient} variant="primary" size="md">Salvar</Btn></>}>
        <Input label="Nome *" value={newClient.name} onChange={(v:string) => setNewClient((e:any) => ({...e, name:v}))} placeholder="Nome do cliente" />
        <Input label="CPF / CNPJ" value={newClient.document} onChange={(v:string) => setNewClient((e:any) => ({...e, document:v}))} placeholder="000.000.000-00" />
        <Input label="Telefone" value={newClient.phone} onChange={(v:string) => setNewClient((e:any) => ({...e, phone:v}))} type="tel" placeholder="(00) 00000-0000" />
        <Input label="E-mail" value={newClient.email} onChange={(v:string) => setNewClient((e:any) => ({...e, email:v}))} type="email" placeholder="cliente@email.com" />
        <Input label="Endereço" value={newClient.address} onChange={(v:string) => setNewClient((e:any) => ({...e, address:v}))} placeholder="Endereço completo" />
      </Modal>

      {/* Cadastro rápido de produto */}
      <Modal open={productModal} onClose={() => setProductModal(false)} title="Novo Produto"
        footer={<><Btn onClick={() => setProductModal(false)}>Cancelar</Btn><Btn onClick={saveProduct} variant="primary" size="md">Salvar</Btn></>}>
        <Input label="Nome do Produto *" value={newProduct.name} onChange={(v:string) => setNewProduct((e:any) => ({...e, name:v}))} placeholder="Ex: Lenha Picada, Cavaco..." />
        <Select label="Unidade" value={newProduct.unit||'ton'} onChange={(v:string) => setNewProduct((e:any) => ({...e, unit:v}))}
          options={['ton','ster','m³','kg','unid']} />
      </Modal>
    </div>
  )
}
