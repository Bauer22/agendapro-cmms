'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Btn, Modal, Input, Select, SH, Empty, Badge } from '@/components/ui'
import type { UserProfile } from '@/types'
import toast from 'react-hot-toast'

// Guia do freteiro: valor fixo por carga, somente para transportadoras listadas aqui.
const GUIA_FRETEIRO = 375
const TRANSP_COM_GUIA = ['CHRYSTIANO GOBATTO LISBOA']

export default function FretePage({ profile }: { profile: UserProfile }) {
  const [saldos, setSaldos]       = useState<any[]>([])
  const [pagamentos, setPagamentos] = useState<any[]>([])
  const [fretes, setFretes]       = useState<any[]>([])   // cargas com frete (histórico de débitos)
  const [abastec, setAbastec]     = useState<any[]>([])   // abastecimentos (fuel_records) por transportadora
  const [loading, setLoading]     = useState(true)
  const [saving, setSaving]       = useState(false)
  const [busca, setBusca]         = useState('')
  const [payModal, setPayModal]   = useState(false)
  const [pay, setPay]             = useState<any>({})
  const [avulsoModal, setAvulsoModal] = useState(false)
  const [avulso, setAvulso]       = useState<any>({})
  const [detalhe, setDetalhe]     = useState<any>(null)   // transportadora selecionada para ver histórico
  const [aba, setAba]             = useState<'conta'|'relatorio'>('conta')
  const [relTransp, setRelTransp] = useState('')
  const [relModo, setRelModo]     = useState<'periodo'|'completo'>('periodo')
  const [relCliente, setRelCliente] = useState('')   // filtro por cliente de entrega
  const [relFrom, setRelFrom]     = useState('')
  const [relTo, setRelTo]         = useState('')

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const [s, p, fv, fm, fa, fuel, veic] = await Promise.all([
      supabase.from('v_saldo_frete').select('*'),
      supabase.from('frete_pagamentos').select('*').order('payment_date', { ascending: false }),
      supabase.from('sales_orders').select('id,sale_date,transportadora_nome,weight_tons,frete_ton,frete_total,client_name,product_name,invoice').eq('status','active').gt('frete_total',0),
      supabase.from('wood_entries').select('data_entrada,transportadora_nome,weight_tons,frete_ton,frete_total,supplier_name,invoice').gt('frete_total',0),
      supabase.from('fretes_avulsos').select('data,transportadora_nome,weight_tons,frete_total,descricao').gt('frete_total',0),
      // abastecimentos: traz veiculo_id/placa p/ resolver a transportadora pela PLACA, não só pelo nome do motorista
      supabase.from('fuel_records').select('record_date,driver_name,liters,total_value,veiculo_placa,veiculo_id').not('veiculo_id','is',null),
      supabase.from('veiculos').select('id,placa,transportador_nome'),
    ])
    if (s.error) { toast.error('Execute o SQL da conta corrente de frete'); setLoading(false); return }
    setSaldos(s.data || [])
    setPagamentos(p.data || [])
    // mapa placa/veículo → transportadora do cadastro de veículos
    const transpPorVeic:Record<string,string> = {}
    const transpPorPlaca:Record<string,string> = {}
    ;(veic?.data || []).forEach((v:any)=>{
      const t = (v.transportador_nome||'').toUpperCase().trim()
      if (v.id) transpPorVeic[v.id] = t
      if (v.placa) transpPorPlaca[(v.placa||'').toUpperCase().trim()] = t
    })
    setAbastec((fuel?.data || []).map((x:any)=>{
      // transportadora vem da PLACA/veículo (correto); se não achar, cai no nome do motorista
      const placa = (x.veiculo_placa||'').toUpperCase().trim()
      const transp = transpPorVeic[x.veiculo_id] || transpPorPlaca[placa] || (x.driver_name||'').toUpperCase().trim()
      return {
        data: x.record_date,
        transportadora: transp,
        litros: +x.liters||0,
        valor: +x.total_value||0,
        placa: x.veiculo_placa||'',
      }
    }))
    // NF complementares das vendas listadas — somam tonelada à carga e recalculam o frete
    const idsVenda = (fv.data||[]).map((x:any)=>x.id).filter(Boolean)
    const tonComplPorVenda:Record<string,number> = {}
    if (idsVenda.length>0) {
      const { data: nfc } = await supabase.from('nf_complementar').select('sale_id,tonelada').in('sale_id', idsVenda).limit(50000)
      ;(nfc||[]).forEach((n:any)=>{ tonComplPorVenda[n.sale_id] = (tonComplPorVenda[n.sale_id]||0) + (Number(n.tonelada)||0) })
    }
    // Combinar fretes das duas fontes como "débitos"
    const cargas = [
      ...(fv.data||[]).map((x:any)=>{
        const tonCompl = tonComplPorVenda[x.id]||0
        const tonTotal = (Number(x.weight_tons)||0) + tonCompl   // tonelada venda + complementar
        const frTon = Number(x.frete_ton)||0
        // frete sobre a tonelada TOTAL quando há frete_ton; senão mantém o frete_total gravado
        const freteTotal = frTon>0 ? +(frTon * tonTotal).toFixed(2) : (Number(x.frete_total)||0)
        return { data:x.sale_date, transportadora:(x.transportadora_nome||'').toUpperCase().trim(), tons:tonTotal, frete_ton:frTon, total:freteTotal, ref:'Venda '+(x.client_name||'')+(tonCompl>0?' (+compl)':''), cliente:(x.client_name||'').toUpperCase().trim(), origem:'venda', nf:x.invoice||'' }
      }),
      ...(fm.data||[]).map((x:any)=>({ data:x.data_entrada, transportadora:(x.transportadora_nome||'').toUpperCase().trim(), tons:x.weight_tons, frete_ton:x.frete_ton, total:x.frete_total, ref:'Madeira '+(x.supplier_name||''), cliente:(x.supplier_name||'').toUpperCase().trim(), origem:'madeira', nf:x.invoice||'' })),
      ...(fa.data||[]).map((x:any)=>({ data:x.data, transportadora:(x.transportadora_nome||'').toUpperCase().trim(), tons:x.weight_tons||0, frete_ton:0, total:x.frete_total, ref:'Avulso'+(x.descricao?' · '+x.descricao:''), cliente:'', origem:'avulso', nf:'' })),
    ]
    setFretes(cargas)
    setLoading(false)
  }

  async function salvarPagamento() {
    if (saving) return
    if (!pay.transportadora) { toast.error('Selecione a transportadora'); return }
    if (!pay.value || parseFloat(String(pay.value)) <= 0) { toast.error('Informe o valor'); return }
    if (!pay.payment_date) { toast.error('Informe a data'); return }
    setSaving(true)
    try {
      const { error } = await supabase.from('frete_pagamentos').insert({
        transportadora_nome: pay.transportadora,
        payment_date: pay.payment_date,
        value: parseFloat(String(pay.value)),
        method: pay.method || null,
        notes: pay.notes || null,
        company_id: profile?.company_id || null,
        created_by: profile?.display_name || profile?.email || '',
      })
      if (error) throw error
      toast.success('Pagamento de frete lançado ✅')
      setPayModal(false); setPay({}); load()
    } catch(e:any) { toast.error('Erro: ' + e.message) }
    finally { setSaving(false) }
  }

  async function salvarAvulso() {
    if (saving) return
    const nome = (avulso.transportadora||'').trim()
    if (!nome) { toast.error('Informe a transportadora'); return }
    if (!avulso.frete_total || parseFloat(String(avulso.frete_total)) <= 0) { toast.error('Informe o valor do frete'); return }
    if (!avulso.data) { toast.error('Informe a data'); return }
    setSaving(true)
    try {
      const { error } = await supabase.from('fretes_avulsos').insert({
        transportadora_nome: nome.toUpperCase(),
        data: avulso.data,
        descricao: avulso.descricao || null,
        weight_tons: avulso.weight_tons ? parseFloat(String(avulso.weight_tons)) : 0,
        frete_total: parseFloat(String(avulso.frete_total)),
        observacao: avulso.observacao || null,
        company_id: profile?.company_id || null,
        created_by: profile?.display_name || profile?.email || '',
      })
      if (error) throw error
      toast.success('Frete avulso lançado ✅')
      setAvulsoModal(false); setAvulso({}); load()
    } catch(e:any) { toast.error('Erro: ' + e.message) }
    finally { setSaving(false) }
  }

  const money = (v:any) => 'R$ ' + Number(v||0).toLocaleString('pt-BR', {minimumFractionDigits:2, maximumFractionDigits:2})
  const fmtD = (d:string) => d ? new Date(d+'T00:00:00').toLocaleDateString('pt-BR') : '—'

  if (loading) return <Empty icon="⏳" text="Carregando conta corrente de frete..." />

  const termo = busca.trim().toLowerCase()
  const saldosFiltrados = !termo ? saldos : saldos.filter((s:any)=>(s.transportadora||'').toLowerCase().includes(termo))

  // Histórico de uma transportadora (débitos = fretes, créditos = pagamentos)
  const histTransp = detalhe ? (() => {
    const nome = (detalhe.transportadora||'').toUpperCase().trim()
    const cargasT = fretes.filter((f:any)=>f.transportadora===nome)
    const debitos = cargasT.map((f:any)=>({data:f.data, tipo:'Frete', valor:f.total, desc: f.origem==='avulso' ? f.ref : `${f.ref} · ${f.tons}t × ${money(f.frete_ton)}`}))
    // guia do freteiro: uma linha por carga, só p/ transportadoras listadas
    const guias = TRANSP_COM_GUIA.includes(nome)
      ? cargasT.map((f:any)=>({data:f.data, tipo:'Frete', valor:GUIA_FRETEIRO, desc:`Guia do freteiro · ${f.ref}`}))
      : []
    const creditos = pagamentos.filter((p:any)=>(p.transportadora_nome||'').toUpperCase().trim()===nome).map((p:any)=>({data:p.payment_date, tipo:'Pagamento', valor:-p.value, desc:p.method||'Pagamento'}))
    return [...debitos, ...guias, ...creditos].sort((a,b)=>(b.data||'').localeCompare(a.data||''))
  })() : []

  // ── Dados do relatório de uma transportadora no período ──
  function dadosRelatorio() {
    const nome = (relTransp||'').toUpperCase().trim()
    const cli  = (relCliente||'').toUpperCase().trim()
    const noPeriodo = (d:string) => (!relFrom || d>=relFrom) && (!relTo || d<=relTo)
    const cargas = fretes.filter((f:any)=>f.transportadora===nome && (!cli || f.cliente===cli) && noPeriodo(f.data))
                         .sort((a:any,b:any)=>(a.data||'').localeCompare(b.data||''))
    // pagamentos em dinheiro (frete_pagamentos) — EXCETO os de abastecimento,
    // que já vêm (com litros/placa) do fuel_records abaixo. Sem isso, o abastecimento
    // apareceria DUAS vezes: uma sem placa/litros (daqui) e outra completa (de baixo).
    const pagosDin = pagamentos.filter((p:any)=>(p.transportadora_nome||'').toUpperCase().trim()===nome && noPeriodo(p.payment_date) && p.method!=='Diesel/Abastecimento')
      .map((p:any)=>({ data:p.payment_date, forma:p.method||'Pagamento', valor:+p.value||0, litros:0, rl:0 }))
    // abastecimentos (fuel_records) = pagamento em diesel, com litros e R$/L
    const pagosDiesel = abastec.filter((a:any)=>a.transportadora===nome && noPeriodo(a.data))
      .map((a:any)=>({ data:a.data, forma:`Diesel/Abastecimento${a.placa?' · '+a.placa:''}`, valor:a.valor, litros:a.litros, rl: a.litros>0 ? a.valor/a.litros : 0 }))
    const pagos = [...pagosDin, ...pagosDiesel].sort((a:any,b:any)=>(a.data||'').localeCompare(b.data||''))
    const totLitros = pagosDiesel.reduce((s:number,a:any)=>s+(+a.litros||0),0)
    const totDiesel = pagosDiesel.reduce((s:number,a:any)=>s+(+a.valor||0),0)
    const totCargas = cargas.length
    const totTons = cargas.reduce((s:number,f:any)=>s+(+f.tons||0),0)
    const totFreteViagens = cargas.reduce((s:number,f:any)=>s+(+f.total||0),0)
    // Guia do freteiro: valor fixo por carga, só p/ transportadoras listadas
    const temGuia = TRANSP_COM_GUIA.includes(nome)
    const totGuia = temGuia ? GUIA_FRETEIRO * totCargas : 0
    const totFrete = totFreteViagens + totGuia   // frete + guia = total devido do período
    const totPago = pagos.reduce((s:number,p:any)=>s+(+p.valor||0),0)
    // Saldo SÓ DO PERÍODO (isolado): fretes+guias do período − pagamentos/abastec do período
    const saldoPeriodo = totFrete - totPago
    // Saldo GERAL real (acumulado, toda a conta) — da view
    const sv = saldos.find((s:any)=>(s.transportadora||'').toUpperCase().trim()===nome)
    const saldoGeral = sv ? +sv.saldo : (totFrete - totPago)
    return { nome, cargas, pagos, totCargas, totTons, totFreteViagens, temGuia, totGuia, totFrete, totPago, totLitros, totDiesel, saldoPeriodo, saldoGeral, modo: relModo }
  }

  function imprimirRelatorio() {
    if (!relTransp) { toast.error('Selecione a transportadora'); return }
    const r = dadosRelatorio()
    const esc = (s:any) => String(s==null?'':s).replace(/[&<>"']/g, (c:string)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c))
    const periodoBase = (relFrom||relTo) ? `Período: ${relFrom?fmtD(relFrom):'início'} a ${relTo?fmtD(relTo):'hoje'}` : 'Todo o período'
    const periodo = relCliente ? `${periodoBase} · Cliente de entrega: ${esc(relCliente)}` : periodoBase
    const th='padding:6px 8px;background:#1e3a6e;color:#fff;font-size:11px;text-align:left'
    const td2='padding:5px 8px;border-bottom:1px solid #ddd;font-size:11px'
    const linhasCargas = r.cargas.map((f:any)=>{
      const guia = r.temGuia ? GUIA_FRETEIRO : 0
      return `<tr><td style="${td2}">${fmtD(f.data)}</td><td style="${td2}">${esc(f.nf||'—')}</td><td style="${td2}">${esc(f.ref)}</td><td style="${td2};text-align:right">${(+f.tons).toLocaleString('pt-BR',{minimumFractionDigits:2})}</td><td style="${td2};text-align:right">${money(f.frete_ton)}</td><td style="${td2};text-align:right">${money(f.total)}</td><td style="${td2};text-align:right">${guia?money(guia):'—'}</td><td style="${td2};text-align:right;font-weight:bold">${money((+f.total||0)+guia)}</td></tr>`
    }).join('')
    const linhasPagos = r.pagos.map((p:any)=>`<tr><td style="${td2}">${fmtD(p.data)}</td><td style="${td2}">${esc(p.forma||'—')}</td><td style="${td2};text-align:right">${p.litros>0?p.litros.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+' L':'—'}</td><td style="${td2};text-align:right">${p.rl>0?money(p.rl):'—'}</td><td style="${td2};text-align:right">${money(p.valor)}</td></tr>`).join('')
    const html = `<html><head><title>Relatório de Frete</title></head><body style="font-family:Arial,sans-serif;max-width:800px;margin:20px auto;color:#111">
      <div style="background:#060d1a;color:#fff;padding:16px;border-radius:8px 8px 0 0">
        <h2 style="margin:0;color:#f97316">Relatório de Frete — ${esc(r.nome)}</h2>
        <div style="font-size:12px;color:#ccc">${periodo} · Emitido em ${new Date().toLocaleString('pt-BR')}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-top:12px"><tbody>
        <tr><td style="${td2};color:#555">Viagens (cargas)</td><td style="${td2};text-align:right;font-weight:bold">${r.totCargas}</td></tr>
        <tr><td style="${td2};color:#555">Toneladas transportadas</td><td style="${td2};text-align:right;font-weight:bold">${r.totTons.toLocaleString('pt-BR',{minimumFractionDigits:2})} t</td></tr>
        <tr><td style="${td2};color:#555">Frete das viagens</td><td style="${td2};text-align:right;font-weight:bold">${money(r.totFreteViagens)}</td></tr>
        ${r.temGuia?`<tr><td style="${td2};color:#555">Guia do freteiro (${r.totCargas} × ${money(GUIA_FRETEIRO)})</td><td style="${td2};text-align:right;font-weight:bold">${money(r.totGuia)}</td></tr>
        <tr><td style="${td2};color:#555">Total devido no período (frete + guia)</td><td style="${td2};text-align:right;font-weight:bold">${money(r.totFrete)}</td></tr>`:''}
        <tr><td style="${td2};color:#555">Abastecimentos / pagamentos no período${r.totLitros>0?` (${r.totLitros.toLocaleString('pt-BR',{minimumFractionDigits:2})} L)`:''}</td><td style="${td2};text-align:right;font-weight:bold">${money(r.totPago)}</td></tr>
        ${r.modo==='periodo'
          ? `<tr><td style="${td2};color:#555;font-weight:bold">SALDO DO PERÍODO (frete + guia − abastecimentos)</td><td style="${td2};text-align:right;font-weight:bold;color:#c0392b">${money(r.saldoPeriodo)}</td></tr>`
          : `<tr><td style="${td2};color:#555;font-weight:bold">SALDO REAL (conta corrente total)</td><td style="${td2};text-align:right;font-weight:bold;color:#c0392b">${money(r.saldoGeral)}</td></tr>`}
      </tbody></table>
      <h3 style="margin-top:24px;color:#1e3a6e">Viagens / Cargas (${r.totCargas})</h3>
      <table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">Data</th><th style="${th}">NF</th><th style="${th}">Referência</th><th style="${th};text-align:right">Ton</th><th style="${th};text-align:right">R$/t</th><th style="${th};text-align:right">Frete</th><th style="${th};text-align:right">Guia</th><th style="${th};text-align:right">Total</th></tr></thead>
      <tbody>${linhasCargas}<tr><td colspan="5" style="${td2};font-weight:bold;text-align:right">Subtotais</td><td style="${td2};text-align:right;font-weight:bold">${money(r.totFreteViagens)}</td><td style="${td2};text-align:right;font-weight:bold">${r.temGuia?money(r.totGuia):'—'}</td><td style="${td2};text-align:right;font-weight:bold">${money(r.totFrete)}</td></tr>
      <tr><td colspan="6" style="${td2};font-weight:bold;text-align:right;background:#f0f0f0">TOTAL DEVIDO</td><td style="${td2};text-align:right;font-weight:bold;background:#f0f0f0">${money(r.totFrete)}</td></tr></tbody></table>
      ${r.pagos.length? `<h3 style="margin-top:24px;color:#1e8449">Pagamentos (${r.pagos.length})</h3><table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">Data</th><th style="${th}">Forma</th><th style="${th};text-align:right">Litros</th><th style="${th};text-align:right">R$/L</th><th style="${th};text-align:right">Valor</th></tr></thead><tbody>${linhasPagos}<tr><td colspan="2" style="${td2};font-weight:bold;text-align:right">TOTAL PAGO</td><td style="${td2};text-align:right;font-weight:bold">${r.totLitros>0?r.totLitros.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+' L':''}</td><td style="${td2};text-align:right;font-weight:bold">${r.totLitros>0?money(r.totDiesel/r.totLitros):''}</td><td style="${td2};text-align:right;font-weight:bold">${money(r.totPago)}</td></tr></tbody></table>`:''}
    </body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close(); w.focus(); setTimeout(()=>w.print(), 300) }
  }

  const totalDevido = saldos.reduce((s,x)=>s+(+x.frete_devido||0),0)
  const totalPago = saldos.reduce((s,x)=>s+(+x.total_pago||0),0)
  const totalSaldo = saldos.reduce((s,x)=>s+(+x.saldo||0),0)

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <SH>🚚 Frete</SH>
        {aba==='conta' && (
          <div className="flex gap-1.5">
            <Btn onClick={()=>{setAvulso({data:new Date().toISOString().slice(0,10)});setAvulsoModal(true)}} variant="secondary" size="sm">+ Frete Avulso</Btn>
            <Btn onClick={()=>{setPay({payment_date:new Date().toISOString().slice(0,10)});setPayModal(true)}} variant="primary" size="sm">+ Lançar Pagamento</Btn>
          </div>
        )}
      </div>

      {/* Abas */}
      <div className="flex gap-1.5 mb-3">
        {([['conta','💰 Conta Corrente'],['relatorio','📄 Relatórios']] as [any,string][]).map(([t,l])=>(
          <button key={t} onClick={()=>setAba(t)} className="px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border"
            style={{background:aba===t?'var(--cy)':'transparent',color:aba===t?'#000':'var(--t2)',borderColor:aba===t?'var(--cy)':'var(--bd)',fontFamily:'Sora,system-ui,sans-serif'}}>{l}</button>
        ))}
      </div>

      {aba==='relatorio' && (() => {
        const r = relTransp ? dadosRelatorio() : null
        return (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl p-4" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              <div style={{fontSize:'13px',fontWeight:700,color:'var(--t1)',marginBottom:'10px'}}>📄 Relatório de Frete por Transportadora</div>
              <Select label="Transportadora" value={relTransp} onChange={(v:string)=>{setRelTransp(v);setRelCliente('')}}
                options={[{value:'',label:'Selecione...'}, ...saldos.map((s:any)=>({value:s.transportadora,label:s.transportadora}))]} />

              {/* Modo do relatório */}
              <div style={{display:'flex',gap:'8px',margin:'10px 0'}}>
                {([['periodo','📅 Período (simplificado)'],['completo','💰 Completo (saldo real)']] as [any,string][]).map(([m,l])=>(
                  <button key={m} onClick={()=>setRelModo(m)}
                    style={{flex:1,padding:'8px 12px',borderRadius:'10px',cursor:'pointer',fontSize:'12px',fontWeight:700,border:'1px solid',
                      borderColor: relModo===m?'var(--cy)':'var(--bd)',
                      background: relModo===m?'rgba(13,148,136,.12)':'transparent',
                      color: relModo===m?'var(--cy)':'var(--t3)'}}>{l}</button>
                ))}
              </div>
              <div style={{fontSize:'11px',color:'var(--t3)',marginBottom:'6px'}}>
                {relModo==='periodo'
                  ? 'Mostra só o movimento do período: fretes + guias − abastecimentos, com os totais.'
                  : 'Mostra a conta corrente real atualizada: todos os fretes e pagamentos, com o saldo verdadeiro.'}
              </div>
              {relTransp && (() => {
                const nomeT = (relTransp||'').toUpperCase().trim()
                const clientes = Array.from(new Set(
                  fretes.filter((f:any)=>f.transportadora===nomeT && f.cliente).map((f:any)=>f.cliente)
                )).sort()
                return (
                  <Select label="Cliente de entrega (opcional)" value={relCliente} onChange={(v:string)=>setRelCliente(v)}
                    options={[{value:'',label:'Todos os clientes'}, ...clientes.map((c:string)=>({value:c,label:c}))]} />
                )
              })()}
              <div className="grid grid-cols-2 gap-x-3">
                <Input label="De" type="date" value={relFrom} onChange={(v:string)=>setRelFrom(v)} />
                <Input label="Até" type="date" value={relTo} onChange={(v:string)=>setRelTo(v)} />
              </div>
              {relTransp && <Btn onClick={imprimirRelatorio} size="md" variant="secondary">🖨️ Imprimir / PDF</Btn>}
            </div>

            {r && (
              <div className="rounded-2xl p-4" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                <div style={{fontSize:'13px',fontWeight:700,color:'var(--cy)',marginBottom:'10px'}}>{r.nome}{relCliente && <span style={{fontSize:'11px',fontWeight:600,color:'var(--t3)'}}> · entregas p/ {relCliente}</span>}</div>
                <div className="grid grid-cols-2 gap-2 mb-3" style={{fontSize:'11px'}}>
                  <div><div style={{color:'var(--t3)'}}>Viagens</div><div style={{fontWeight:700,color:'var(--t1)'}}>{r.totCargas}</div></div>
                  <div><div style={{color:'var(--t3)'}}>Toneladas</div><div style={{fontWeight:700,color:'var(--t1)'}}>{r.totTons.toLocaleString('pt-BR',{minimumFractionDigits:2})} t</div></div>
                  <div><div style={{color:'var(--t3)'}}>Frete das viagens</div><div style={{fontWeight:700,color:'var(--rd)'}}>{money(r.totFreteViagens)}</div></div>
                  {r.temGuia
                    ? <div><div style={{color:'var(--t3)'}}>Guia freteiro ({r.totCargas}×{money(GUIA_FRETEIRO)})</div><div style={{fontWeight:700,color:'var(--rd)'}}>{money(r.totGuia)}</div></div>
                    : <div><div style={{color:'var(--t3)'}}>Pago no período</div><div style={{fontWeight:700,color:'var(--gn)'}}>{money(r.totPago)}</div></div>}
                  {r.temGuia && <>
                    <div><div style={{color:'var(--t3)'}}>Total devido (frete + guia)</div><div style={{fontWeight:700,color:'var(--rd)'}}>{money(r.totFrete)}</div></div>
                    <div><div style={{color:'var(--t3)'}}>Pago no período</div><div style={{fontWeight:700,color:'var(--gn)'}}>{money(r.totPago)}</div></div>
                  </>}
                  {r.modo==='periodo' ? (
                    <>
                      <div><div style={{color:'var(--t3)'}}>Abastecimentos ({r.totLitros.toLocaleString('pt-BR',{minimumFractionDigits:2})} L)</div><div style={{fontWeight:700,color:'var(--gn)'}}>{money(r.totPago)}</div></div>
                      <div><div style={{color:'var(--t3)'}}>Saldo DO PERÍODO (frete+guia − abast.)</div><div style={{fontWeight:800,fontSize:'14px',color: r.saldoPeriodo>=0?'var(--rd)':'var(--gn)'}}>{money(r.saldoPeriodo)}</div></div>
                    </>
                  ) : (
                    <div style={{gridColumn:'span 2'}}><div style={{color:'var(--t3)'}}>SALDO REAL (conta corrente total)</div><div style={{fontWeight:800,fontSize:'15px',color:'var(--cy)'}}>{money(r.saldoGeral)}</div></div>
                  )}
                </div>
                <div style={{fontSize:'11px',fontWeight:700,color:'var(--t2)',marginBottom:'4px'}}>Viagens / Cargas</div>
                <div style={{overflowX:'auto'}}>
                  <table style={{width:'100%',borderCollapse:'collapse',fontSize:'10px'}}>
                    <thead><tr style={{background:'var(--s2)'}}><th style={{padding:'4px 6px',textAlign:'left',color:'var(--t2)'}}>Data</th><th style={{padding:'4px 6px',textAlign:'left',color:'var(--t2)'}}>NF</th><th style={{padding:'4px 6px',textAlign:'left',color:'var(--t2)'}}>Ref.</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>Ton</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>R$/t</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>Frete</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>Guia</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>Total</th></tr></thead>
                    <tbody>{r.cargas.map((f:any,i:number)=>{const guia=r.temGuia?GUIA_FRETEIRO:0; return (<tr key={i} style={{borderBottom:'1px solid var(--bd)'}}><td style={{padding:'4px 6px',color:'var(--t1)'}}>{fmtD(f.data)}</td><td style={{padding:'4px 6px',color:'var(--t3)'}}>{f.nf||'—'}</td><td style={{padding:'4px 6px',color:'var(--t3)'}}>{f.ref}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t1)'}}>{(+f.tons).toLocaleString('pt-BR',{minimumFractionDigits:2})}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t1)'}}>{money(f.frete_ton)}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t1)'}}>{money(f.total)}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t3)'}}>{guia?money(guia):'—'}</td><td style={{padding:'4px 6px',textAlign:'right',fontWeight:600,color:'var(--t1)'}}>{money((+f.total||0)+guia)}</td></tr>)})}
                      <tr style={{background:'var(--s2)'}}><td colSpan={5} style={{padding:'4px 6px',textAlign:'right',color:'var(--t3)'}}>Subtotais</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t1)'}}>{money(r.totFreteViagens)}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t1)'}}>{r.temGuia?money(r.totGuia):'—'}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t1)'}}>{money(r.totFrete)}</td></tr>
                      <tr style={{background:'var(--s2)',fontWeight:700}}><td colSpan={6} style={{padding:'4px 6px',textAlign:'right',color:'var(--t1)'}}>TOTAL DEVIDO</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--rd)'}}>{money(r.totFrete)}</td></tr>
                    </tbody>
                  </table>
                </div>
                {r.pagos.length>0 && (<>
                  <div style={{fontSize:'11px',fontWeight:700,color:'var(--gn)',margin:'12px 0 4px'}}>Pagamentos</div>
                  <table style={{width:'100%',borderCollapse:'collapse',fontSize:'10px'}}>
                    <thead><tr style={{background:'var(--s2)'}}><th style={{padding:'4px 6px',textAlign:'left',color:'var(--t2)'}}>Data</th><th style={{padding:'4px 6px',textAlign:'left',color:'var(--t2)'}}>Forma</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>Litros</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>R$/L</th><th style={{padding:'4px 6px',textAlign:'right',color:'var(--t2)'}}>Valor</th></tr></thead>
                    <tbody>{r.pagos.map((p:any,i:number)=>(<tr key={i} style={{borderBottom:'1px solid var(--bd)'}}><td style={{padding:'4px 6px',color:'var(--t1)'}}>{fmtD(p.data)}</td><td style={{padding:'4px 6px',color:'var(--t3)'}}>{p.forma||'—'}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t3)'}}>{p.litros>0?`${p.litros.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})} L`:'—'}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t3)'}}>{p.rl>0?money(p.rl):'—'}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--gn)'}}>{money(p.valor)}</td></tr>))}
                    <tr style={{borderTop:'2px solid var(--bd)',fontWeight:700}}><td style={{padding:'4px 6px',color:'var(--t2)'}} colSpan={2}>TOTAL PAGO</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t3)'}}>{r.totLitros>0?`${r.totLitros.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})} L`:''}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--t3)'}}>{r.totLitros>0?money(r.totDiesel/r.totLitros):''}</td><td style={{padding:'4px 6px',textAlign:'right',color:'var(--gn)'}}>{money(r.totPago)}</td></tr></tbody>
                  </table>
                </>)}
              </div>
            )}
          </div>
        )
      })()}

      {aba==='conta' && (<>

      {/* Resumo */}
      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
          <div style={{fontSize:'9px',color:'var(--t3)',textTransform:'uppercase'}}>Frete devido</div>
          <div style={{fontSize:'14px',fontWeight:700,color:'var(--rd)'}}>{money(totalDevido)}</div>
        </div>
        <div className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
          <div style={{fontSize:'9px',color:'var(--t3)',textTransform:'uppercase'}}>Pago</div>
          <div style={{fontSize:'14px',fontWeight:700,color:'var(--gn)'}}>{money(totalPago)}</div>
        </div>
        <div className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
          <div style={{fontSize:'9px',color:'var(--t3)',textTransform:'uppercase'}}>Saldo a pagar</div>
          <div style={{fontSize:'14px',fontWeight:700,color:'var(--cy)'}}>{money(totalSaldo)}</div>
        </div>
      </div>

      <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="🔍 Buscar transportadora..."
        className="w-full rounded-xl px-3 py-2 text-xs outline-none mb-3"
        style={{background:'var(--s2)',border:'1px solid var(--bd)',color:'var(--t1)',fontFamily:'Sora,system-ui,sans-serif'}} />

      {saldosFiltrados.length === 0 ? <Empty icon="🚚" text="Nenhum frete lançado ainda." /> : (
        <div className="flex flex-col gap-2">
          {saldosFiltrados.map((s:any,i:number)=>(
            <div key={i} onClick={()=>setDetalhe(s)} className="rounded-xl p-3 cursor-pointer" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              <div className="flex items-center justify-between mb-1">
                <span style={{fontSize:'13px',fontWeight:700,color:'var(--t1)'}}>{s.transportadora}</span>
                <Badge color={s.saldo>0?'red':'green'}>{s.saldo>0?'A PAGAR':'QUITADO'}</Badge>
              </div>
              <div className="grid grid-cols-4 gap-1" style={{fontSize:'10px'}}>
                <div><div style={{color:'var(--t3)'}}>Cargas</div><div style={{color:'var(--t1)'}}>{s.cargas}</div></div>
                <div><div style={{color:'var(--t3)'}}>Frete devido</div><div style={{color:'var(--rd)'}}>{money(s.frete_devido)}</div></div>
                <div><div style={{color:'var(--t3)'}}>Pago</div><div style={{color:'var(--gn)'}}>{money(s.total_pago)}</div></div>
                <div><div style={{color:'var(--t3)'}}>Saldo</div><div style={{fontWeight:700,color:'var(--cy)'}}>{money(s.saldo)}</div></div>
              </div>
            </div>
          ))}
        </div>
      )}

      </>)}

      {/* Modal lançar pagamento */}
      <Modal open={payModal} onClose={()=>setPayModal(false)} title="🚚 Lançar Pagamento de Frete"
        footer={<><Btn onClick={()=>setPayModal(false)}>Cancelar</Btn><Btn onClick={salvarPagamento} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar'}</Btn></>}>
        <Select label="Transportadora *" value={pay.transportadora||''} onChange={(v:string)=>setPay((e:any)=>({...e,transportadora:v}))}
          options={[{value:'',label:'Selecione...'}, ...saldos.map((s:any)=>({value:s.transportadora,label:s.transportadora}))]} />
        <div className="grid grid-cols-2 gap-x-3">
          <Input label="Valor R$ *" type="number" value={pay.value||''} onChange={(v:string)=>setPay((e:any)=>({...e,value:v}))} placeholder="0.00" />
          <Input label="Data *" type="date" value={pay.payment_date||''} onChange={(v:string)=>setPay((e:any)=>({...e,payment_date:v}))} />
        </div>
        <Select label="Forma" value={pay.method||''} onChange={(v:string)=>setPay((e:any)=>({...e,method:v}))}
          options={[{value:'',label:'—'},{value:'PIX',label:'PIX'},{value:'Transferência',label:'Transferência'},{value:'Dinheiro',label:'Dinheiro'},{value:'Boleto',label:'Boleto'},{value:'Cheque',label:'Cheque'}]} />
        <Input label="Observações" value={pay.notes||''} onChange={(v:string)=>setPay((e:any)=>({...e,notes:v}))} placeholder="Opcional" />
      </Modal>

      {/* Modal lançar frete avulso (frete devido sem venda/madeira) */}
      <Modal open={avulsoModal} onClose={()=>setAvulsoModal(false)} title="🚚 Lançar Frete Avulso"
        footer={<><Btn onClick={()=>setAvulsoModal(false)}>Cancelar</Btn><Btn onClick={salvarAvulso} variant="primary" size="md" disabled={saving}>{saving?'Salvando...':'Salvar'}</Btn></>}>
        <div style={{fontSize:'10px',color:'var(--t3)',marginBottom:'8px'}}>
          Frete que vocês devem a uma transportadora, sem ligação com venda ou entrada de madeira. Entra no "frete devido" dela.
        </div>
        {saldos.length>0 && (
          <Select label="Transportadora existente" value={avulso.transportadora||''} onChange={(v:string)=>setAvulso((e:any)=>({...e,transportadora:v}))}
            options={[{value:'',label:'— ou digite uma nova abaixo —'}, ...saldos.map((s:any)=>({value:s.transportadora,label:s.transportadora}))]} />
        )}
        <Input label="Transportadora *" value={avulso.transportadora||''} onChange={(v:string)=>setAvulso((e:any)=>({...e,transportadora:v}))}
          placeholder="Nome da transportadora" />
        <div className="grid grid-cols-2 gap-x-3">
          <Input label="Valor do frete R$ *" type="number" value={avulso.frete_total||''} onChange={(v:string)=>setAvulso((e:any)=>({...e,frete_total:v}))} placeholder="0.00" />
          <Input label="Data *" type="date" value={avulso.data||''} onChange={(v:string)=>setAvulso((e:any)=>({...e,data:v}))} />
        </div>
        <Input label="Toneladas (opcional)" type="number" value={avulso.weight_tons||''} onChange={(v:string)=>setAvulso((e:any)=>({...e,weight_tons:v}))} placeholder="0" />
        <Input label="Descrição" value={avulso.descricao||''} onChange={(v:string)=>setAvulso((e:any)=>({...e,descricao:v}))} placeholder="Ex: transporte extra, carga pontual..." />
        <Input label="Observações" value={avulso.observacao||''} onChange={(v:string)=>setAvulso((e:any)=>({...e,observacao:v}))} placeholder="Opcional" />
      </Modal>

      {/* Modal histórico da transportadora */}
      <Modal open={!!detalhe} onClose={()=>setDetalhe(null)} title={`🚚 ${detalhe?.transportadora||''}`}>
        {detalhe && (
          <div className="flex flex-col gap-1">
            <div className="grid grid-cols-3 gap-2 mb-2" style={{fontSize:'11px'}}>
              <div><div style={{color:'var(--t3)'}}>Devido</div><div style={{fontWeight:700,color:'var(--rd)'}}>{money(detalhe.frete_devido)}</div></div>
              <div><div style={{color:'var(--t3)'}}>Pago</div><div style={{fontWeight:700,color:'var(--gn)'}}>{money(detalhe.total_pago)}</div></div>
              <div><div style={{color:'var(--t3)'}}>Saldo</div><div style={{fontWeight:700,color:'var(--cy)'}}>{money(detalhe.saldo)}</div></div>
            </div>
            <div style={{fontSize:'10px',fontWeight:700,color:'var(--t2)',textTransform:'uppercase',marginBottom:'4px'}}>Histórico</div>
            {histTransp.length===0 ? <div style={{fontSize:'11px',color:'var(--t3)'}}>Sem movimentações.</div> :
              histTransp.map((h:any,i:number)=>(
                <div key={i} className="flex justify-between py-1.5" style={{borderBottom:'1px solid var(--bd)',fontSize:'11px'}}>
                  <div>
                    <span style={{color:h.tipo==='Frete'?'var(--rd)':'var(--gn)',fontWeight:600}}>{h.tipo}</span>
                    <span style={{color:'var(--t3)',marginLeft:'6px'}}>{fmtD(h.data)}</span>
                    <div style={{color:'var(--t3)',fontSize:'9px'}}>{h.desc}</div>
                  </div>
                  <span style={{fontWeight:700,color:h.valor<0?'var(--gn)':'var(--t1)'}}>{money(Math.abs(h.valor))}</span>
                </div>
              ))
            }
          </div>
        )}
      </Modal>
    </div>
  )
}
