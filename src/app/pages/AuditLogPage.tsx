'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { KPI, SH, Empty, Input, Select, Modal, Badge } from '@/components/ui'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

// nomes amigáveis das tabelas
const NOMES: Record<string,string> = {
  sales_orders:'Vendas', wood_entries:'Madeira', production_records:'Produção (lançamento)',
  producao_pacotes:'Produção (pacotes)', producao_dia:'Produção (dia)', frete_pagamentos:'Frete',
  fuel_records:'Combustível', fuel_entries:'Compra de diesel', veiculos:'Veículos',
  cadastros:'Cadastros', products:'Produtos', supplier_prices:'Preços de fornecedor',
  accounts_payable:'Contas a pagar', client_payments:'Recebimentos', estoque_madeira_mensal:'Estoque madeira',
  romaneios_lamina:'Romaneio lâmina', machines:'Máquinas', work_orders:'OS', maintenance:'Manutenção',
  parts:'Peças', profiles:'Usuários',
}
const OP: Record<string,{t:string;c:any}> = {
  INSERT:{t:'Criou', c:'green'}, UPDATE:{t:'Alterou', c:'amber'}, DELETE:{t:'Excluiu', c:'red'},
}
const fmtDT = (s:string) => s ? new Date(s).toLocaleString('pt-BR') : '—'

export default function AuditLogPage({ profile, can }: Props) {
  const [logs, setLogs] = useState<any[]>([])
  const [loading, setLoad] = useState(true)
  const [fTabela, setFTabela] = useState('')
  const [fOp, setFOp] = useState('')
  const [busca, setBusca] = useState('')
  const [view, setView] = useState<any>(null)

  useEffect(() => { load() }, [fTabela, fOp])

  async function load() {
    setLoad(true)
    let q = supabase.from('audit_log').select('*').order('criado_em',{ascending:false}).limit(300)
    if (fTabela) q = q.eq('tabela', fTabela)
    if (fOp) q = q.eq('operacao', fOp)
    const { data } = await q
    setLogs(data||[])
    setLoad(false)
  }

  const filtrados = logs.filter(l => {
    if (!busca) return true
    const t = busca.toLowerCase()
    return (l.usuario||'').toLowerCase().includes(t)
        || (NOMES[l.tabela]||l.tabela||'').toLowerCase().includes(t)
        || (l.registro_id||'').toLowerCase().includes(t)
  })

  const tabelasUnicas = Array.from(new Set(logs.map(l=>l.tabela))).sort()

  return (
    <div style={{padding:'16px'}}>
      <SH label="📜 Histórico de Alterações" />

      <div className="grid grid-cols-3 gap-1.5 mb-3">
        <KPI num={logs.length} label="Registros (últimos 300)" color="blue" />
        <KPI num={logs.filter(l=>l.operacao==='UPDATE').length} label="Alterações" color="amber" />
        <KPI num={logs.filter(l=>l.operacao==='DELETE').length} label="Exclusões" color="red" />
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <Select label="Tabela" value={fTabela} onChange={setFTabela}
          options={[{value:'',label:'Todas'}, ...tabelasUnicas.map(t=>({value:t,label:NOMES[t]||t}))]} />
        <Select label="Operação" value={fOp} onChange={setFOp}
          options={[{value:'',label:'Todas'},{value:'INSERT',label:'Criação'},{value:'UPDATE',label:'Alteração'},{value:'DELETE',label:'Exclusão'}]} />
        <Input label="Buscar" value={busca} onChange={setBusca} placeholder="usuário, tabela, id..." />
      </div>

      {loading ? <Empty icon="⏳" text="Carregando..." />
       : filtrados.length===0 ? <Empty icon="📭" text="Nenhum registro encontrado" />
       : (
        <div className="flex flex-col gap-1.5">
          {filtrados.map(l => (
            <div key={l.id} onClick={()=>setView(l)}
              className="rounded-xl p-3 cursor-pointer"
              style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge color={OP[l.operacao]?.c||'blue'}>{OP[l.operacao]?.t||l.operacao}</Badge>
                  <span className="font-bold text-sm">{NOMES[l.tabela]||l.tabela}</span>
                </div>
                <span style={{fontSize:'11px',color:'var(--t3)'}}>{fmtDT(l.criado_em)}</span>
              </div>
              <div style={{fontSize:'12px',color:'var(--t2)',marginTop:'4px'}}>
                👤 {l.usuario||'—'} {l.registro_id ? `· id ${String(l.registro_id).slice(0,8)}…` : ''}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!view} onClose={()=>setView(null)} title={view ? `${OP[view.operacao]?.t} · ${NOMES[view.tabela]||view.tabela}` : ''}>
        {view && (
          <div style={{fontSize:'12px'}}>
            <div className="flex justify-between py-1"><span style={{color:'var(--t3)'}}>Quando</span><b>{fmtDT(view.criado_em)}</b></div>
            <div className="flex justify-between py-1"><span style={{color:'var(--t3)'}}>Usuário</span><b>{view.usuario||'—'}</b></div>
            <div className="flex justify-between py-1"><span style={{color:'var(--t3)'}}>Registro</span><b>{view.registro_id||'—'}</b></div>
            {view.operacao==='UPDATE' && (
              <div style={{marginTop:'10px'}}>
                <div style={{fontWeight:700,color:'var(--br)',marginBottom:'6px',fontSize:'11px',textTransform:'uppercase'}}>O que mudou</div>
                {Object.keys({...(view.dados_depois||{})}).filter(k=>{
                  const a=(view.dados_antes||{})[k], b=(view.dados_depois||{})[k]
                  return JSON.stringify(a)!==JSON.stringify(b) && k!=='updated_at'
                }).map(k=>(
                  <div key={k} className="py-1" style={{borderBottom:'1px solid var(--bd)'}}>
                    <div style={{color:'var(--t3)',fontSize:'10px',textTransform:'uppercase'}}>{k}</div>
                    <div style={{color:'var(--rd)',textDecoration:'line-through'}}>{String((view.dados_antes||{})[k] ?? '—')}</div>
                    <div style={{color:'var(--gn)',fontWeight:700}}>{String((view.dados_depois||{})[k] ?? '—')}</div>
                  </div>
                ))}
              </div>
            )}
            {view.operacao!=='UPDATE' && (
              <pre style={{marginTop:'10px',background:'var(--s2)',padding:'10px',borderRadius:'8px',fontSize:'10px',overflow:'auto',maxHeight:'300px',color:'var(--t2)'}}>
                {JSON.stringify(view.dados_depois||view.dados_antes||{}, null, 2)}
              </pre>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
