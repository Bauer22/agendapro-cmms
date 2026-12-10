'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Btn, Input, SH, Empty, Badge, useConfirm } from '@/components/ui'
import toast from 'react-hot-toast'
import type { Machine, UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

interface ItemCheck {
  id?: string
  machine_id: string
  ordem: number
  descricao: string
  ativo: boolean
  tipo_resposta: string   // 'conforme' | 'simnao' | 'oknok'
}

const TIPOS_RESP = [
  { v:'conforme',   label:'Conforme / Não Conforme' },
  { v:'simnao',     label:'Sim / Não' },
  { v:'oknok',      label:'OK / Não OK' },
  { v:'nivel',      label:'Nível (Baixo/Normal/Reposição + litros)' },
  { v:'nivel_agua', label:'Nível água (Baixo/Normal/Completado)' },
]

export default function ChecklistConfigPage({ profile, can }: Props) {
  const [machines, setMachines] = useState<Machine[]>([])
  const [selMaq, setSelMaq]     = useState<Machine|null>(null)
  const [itens, setItens]       = useState<ItemCheck[]>([])
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [novo, setNovo]         = useState('')
  const { confirm, dialog }     = useConfirm()

  useEffect(() => { load() }, [])

  async function load() {
    const { data } = await supabase.from('machines').select('*').order('name')
    setMachines(data || [])
    setLoading(false)
  }

  async function abrirMaquina(m: Machine) {
    setSelMaq(m)
    const { data } = await supabase
      .from('checklist_itens')
      .select('*')
      .eq('machine_id', m.id)
      .order('ordem')
    // a coluna no banco é 'item'; no código usamos 'descricao'
    setItens((data || []).map((r:any)=>({ ...r, descricao: r.item })) as ItemCheck[])
  }

  function addItemLocal() {
    const d = novo.trim()
    if (!d || !selMaq) return
    const ordem = itens.length ? Math.max(...itens.map(i=>i.ordem))+1 : 1
    setItens([...itens, { machine_id: selMaq.id, ordem, descricao: d, ativo: true, tipo_resposta:'conforme' }])
    setNovo('')
  }

  function setTipo(idx: number, v: string) {
    const arr = [...itens]
    arr[idx] = { ...arr[idx], tipo_resposta: v }
    setItens(arr)
  }

  function moverItem(idx: number, dir: -1|1) {
    const novoArr = [...itens]
    const alvo = idx + dir
    if (alvo < 0 || alvo >= novoArr.length) return
    ;[novoArr[idx], novoArr[alvo]] = [novoArr[alvo], novoArr[idx]]
    novoArr.forEach((it,i)=>{ it.ordem = i+1 })
    setItens(novoArr)
  }

  function toggleAtivo(idx: number) {
    const arr = [...itens]
    arr[idx] = { ...arr[idx], ativo: !arr[idx].ativo }
    setItens(arr)
  }

  function editarDesc(idx: number, v: string) {
    const arr = [...itens]
    arr[idx] = { ...arr[idx], descricao: v }
    setItens(arr)
  }

  async function removerItem(idx: number) {
    const it = itens[idx]
    if (it.id) {
      const ok = await confirm(`Remover "${it.descricao}" do checklist?`)
      if (!ok) return
      await supabase.from('checklist_itens').delete().eq('id', it.id)
    }
    setItens(itens.filter((_,i)=>i!==idx))
  }

  async function salvar() {
    if (!selMaq) return
    setSaving(true)
    try {
      // Reescreve a lista inteira: apaga os antigos e insere o estado atual
      await supabase.from('checklist_itens').delete().eq('machine_id', selMaq.id)
      if (itens.length) {
        const rows = itens.map((it,i)=>({
          company_id: profile?.company_id,
          machine_id: selMaq.id,
          ordem: i+1,
          item: it.descricao.trim(),
          ativo: it.ativo,
          tipo_resposta: it.tipo_resposta || 'conforme',
        }))
        const { error } = await supabase.from('checklist_itens').insert(rows)
        if (error) throw error
      }
      await abrirMaquina(selMaq)
      toast.success('Checklist salvo')
    } catch (e:any) {
      toast.error('Erro ao salvar: ' + (e.message||e))
    } finally {
      setSaving(false)
    }
  }

  async function toggleMultiplos() {
    if (!selMaq) return
    const novoVal = !selMaq.permite_multiplos_dia
    const { error } = await supabase.from('machines')
      .update({ permite_multiplos_dia: novoVal })
      .eq('id', selMaq.id)
    if (error) { toast.error('Erro: '+error.message); return }
    setSelMaq({ ...selMaq, permite_multiplos_dia: novoVal })
    setMachines(machines.map(m=> m.id===selMaq.id ? { ...m, permite_multiplos_dia: novoVal } : m))
    toast.success(novoVal ? 'Agora aceita vários checklists/dia' : 'Voltou para 1 checklist/dia')
  }

  if (loading) return <div style={{padding:'20px',color:'var(--t3)'}}>Carregando…</div>

  return (
    <div>
      {dialog}
      <SH label="Configuração do Checklist" />

      <div style={{display:'grid',gridTemplateColumns:'minmax(220px,300px) 1fr',gap:'16px',alignItems:'start'}}>

        {/* Coluna esquerda: lista de máquinas */}
        <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',padding:'8px',maxHeight:'70vh',overflowY:'auto'}}>
          {machines.map(m=>(
            <button key={m.id} onClick={()=>abrirMaquina(m)}
              style={{display:'flex',justifyContent:'space-between',alignItems:'center',width:'100%',textAlign:'left',
                padding:'10px 12px',marginBottom:'4px',borderRadius:'8px',border:'none',cursor:'pointer',
                background: selMaq?.id===m.id ? 'var(--ac)' : 'transparent',
                color: selMaq?.id===m.id ? '#fff' : 'var(--t1)'}}>
              <span style={{fontWeight:600,fontSize:'13px'}}>{m.name}</span>
              {m.permite_multiplos_dia && <span style={{fontSize:'10px',opacity:.8}}>🔁 vários/dia</span>}
            </button>
          ))}
        </div>

        {/* Coluna direita: itens da máquina selecionada */}
        <div>
          {!selMaq ? (
            <Empty icon="🛠️" text="Selecione uma máquina para configurar o checklist dela." />
          ) : (
            <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',padding:'16px'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'8px',marginBottom:'12px'}}>
                <div>
                  <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)'}}>{selMaq.name}</div>
                  <div style={{fontSize:'12px',color:'var(--t3)'}}>{selMaq.sector || 'Sem setor'}</div>
                </div>
                <button onClick={toggleMultiplos}
                  style={{padding:'6px 12px',borderRadius:'20px',border:'1px solid var(--bd)',cursor:'pointer',fontSize:'12px',fontWeight:600,
                    background: selMaq.permite_multiplos_dia ? 'rgba(167,139,250,.15)' : 'transparent',
                    color: selMaq.permite_multiplos_dia ? '#a78bfa' : 'var(--t3)'}}>
                  {selMaq.permite_multiplos_dia ? '🔁 Vários checklists por dia' : '1️⃣ Um checklist por dia'}
                </button>
              </div>

              {/* Adicionar item */}
              <div style={{display:'flex',gap:'8px',marginBottom:'14px'}}>
                <input value={novo} onChange={e=>setNovo(e.target.value)}
                  onKeyDown={e=>{ if(e.key==='Enter') addItemLocal() }}
                  placeholder="Novo item (ex: Engraxamento, Nível de óleo…)"
                  style={{flex:1,padding:'10px 12px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px'}} />
                <Btn variant="primary" onClick={addItemLocal}>+ Adicionar</Btn>
              </div>

              {/* Lista de itens */}
              {itens.length===0 ? (
                <Empty icon="📋" text="Nenhum item ainda. Adicione os pontos de verificação desta máquina." />
              ) : (
                <div>
                  {itens.map((it,idx)=>(
                    <div key={idx} style={{display:'flex',alignItems:'center',gap:'8px',padding:'8px',marginBottom:'6px',
                      borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',opacity: it.ativo?1:.5}}>
                      <span style={{color:'var(--t3)',fontSize:'12px',width:'22px',textAlign:'center'}}>{idx+1}</span>
                      <div style={{display:'flex',flexDirection:'column'}}>
                        <button onClick={()=>moverItem(idx,-1)} disabled={idx===0}
                          style={{border:'none',background:'none',cursor:'pointer',color:'var(--t3)',fontSize:'11px',lineHeight:1,padding:'1px'}}>▲</button>
                        <button onClick={()=>moverItem(idx,1)} disabled={idx===itens.length-1}
                          style={{border:'none',background:'none',cursor:'pointer',color:'var(--t3)',fontSize:'11px',lineHeight:1,padding:'1px'}}>▼</button>
                      </div>
                      <input value={it.descricao} onChange={e=>editarDesc(idx,e.target.value)}
                        style={{flex:1,padding:'6px 8px',borderRadius:'6px',border:'1px solid var(--bd)',background:'var(--bg2)',color:'var(--t1)',fontSize:'13px'}} />
                      <select value={it.tipo_resposta||'conforme'} onChange={e=>setTipo(idx,e.target.value)} title="Tipo de resposta"
                        style={{padding:'6px 8px',borderRadius:'6px',border:'1px solid var(--bd)',background:'var(--bg2)',color:'var(--t1)',fontSize:'12px',cursor:'pointer'}}>
                        {TIPOS_RESP.map(t=><option key={t.v} value={t.v}>{t.label}</option>)}
                      </select>
                      <button onClick={()=>toggleAtivo(idx)} title={it.ativo?'Ativo':'Inativo'}
                        style={{border:'none',background:'none',cursor:'pointer',fontSize:'16px'}}>
                        {it.ativo ? '✅' : '⬜'}
                      </button>
                      <button onClick={()=>removerItem(idx)} title="Remover"
                        style={{border:'none',background:'none',cursor:'pointer',fontSize:'15px',color:'#ef4444'}}>🗑️</button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{marginTop:'16px',display:'flex',justifyContent:'flex-end'}}>
                <Btn variant="primary" onClick={salvar} disabled={saving}>
                  {saving ? 'Salvando…' : '💾 Salvar Checklist'}
                </Btn>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
