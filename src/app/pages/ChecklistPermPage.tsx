'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Empty } from '@/components/ui'
import toast from 'react-hot-toast'
import type { Machine, UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }
interface Operador { id: string; display_name: string; email: string; role: string }

export default function ChecklistPermPage({ profile, can }: Props) {
  const [operadores, setOperadores] = useState<Operador[]>([])
  const [machines, setMachines]     = useState<Machine[]>([])
  const [sel, setSel]               = useState<Operador|null>(null)
  const [liberadas, setLiberadas]   = useState<Set<string>>(new Set())
  const [loading, setLoading]       = useState(true)
  const [saving, setSaving]         = useState(false)

  useEffect(() => { load() }, [])

  async function load() {
    const [{ data: profs }, { data: maqs }] = await Promise.all([
      supabase.from('profiles').select('id,display_name,email,role').order('display_name'),
      supabase.from('machines').select('*').order('name'),
    ])
    setOperadores((profs || []) as Operador[])
    setMachines(maqs || [])
    setLoading(false)
  }

  async function abrir(op: Operador) {
    setSel(op)
    const { data } = await supabase.from('operador_maquinas').select('machine_id').eq('operador_id', op.id)
    setLiberadas(new Set((data || []).map((r:any)=>r.machine_id)))
  }

  function toggle(mid: string) {
    const s = new Set(liberadas)
    s.has(mid) ? s.delete(mid) : s.add(mid)
    setLiberadas(s)
  }
  function marcarTodas() { setLiberadas(new Set(machines.map(m=>m.id))) }
  function limparTodas() { setLiberadas(new Set()) }

  async function salvar() {
    if (!sel) return
    setSaving(true)
    try {
      await supabase.from('operador_maquinas').delete().eq('operador_id', sel.id)
      const arr = Array.from(liberadas)
      if (arr.length) {
        const rows = arr.map(mid => ({ company_id: profile?.company_id, operador_id: sel.id, machine_id: mid }))
        const { error } = await supabase.from('operador_maquinas').insert(rows)
        if (error) throw error
      }
      toast.success('Permissões salvas')
    } catch (e:any) {
      toast.error('Erro: ' + (e.message||e))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div style={{padding:'20px',color:'var(--t3)'}}>Carregando…</div>

  return (
    <div>
      <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)',marginBottom:'4px'}}>Permissões do Checklist</div>
      <div style={{fontSize:'13px',color:'var(--t3)',marginBottom:'16px'}}>Escolha o operador e marque quais máquinas ele pode preencher.</div>

      <div style={{display:'grid',gridTemplateColumns:'minmax(200px,260px) 1fr',gap:'16px',alignItems:'start'}}>
        {/* Operadores */}
        <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',padding:'8px',maxHeight:'70vh',overflowY:'auto'}}>
          {operadores.map(op=>(
            <button key={op.id} onClick={()=>abrir(op)}
              style={{display:'block',width:'100%',textAlign:'left',padding:'10px 12px',marginBottom:'4px',borderRadius:'8px',border:'none',cursor:'pointer',
                background: sel?.id===op.id?'var(--ac)':'transparent', color: sel?.id===op.id?'#fff':'var(--t1)'}}>
              <div style={{fontWeight:600,fontSize:'13px'}}>{op.display_name||op.email}</div>
              <div style={{fontSize:'11px',opacity:.7}}>{op.role}</div>
            </button>
          ))}
        </div>

        {/* Máquinas */}
        <div>
          {!sel ? (
            <Empty icon="👷" text="Selecione um operador." />
          ) : (
            <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',padding:'16px'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'8px',marginBottom:'14px'}}>
                <div style={{fontWeight:800,fontSize:'15px',color:'var(--t1)'}}>{sel.display_name||sel.email}</div>
                <div style={{display:'flex',gap:'8px'}}>
                  <button onClick={marcarTodas} style={{border:'1px solid var(--bd)',background:'transparent',borderRadius:'8px',padding:'5px 10px',cursor:'pointer',fontSize:'12px',color:'var(--t3)'}}>Todas</button>
                  <button onClick={limparTodas} style={{border:'1px solid var(--bd)',background:'transparent',borderRadius:'8px',padding:'5px 10px',cursor:'pointer',fontSize:'12px',color:'var(--t3)'}}>Limpar</button>
                </div>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))',gap:'8px',marginBottom:'16px'}}>
                {machines.map(m=>{
                  const on = liberadas.has(m.id)
                  return (
                    <button key={m.id} onClick={()=>toggle(m.id)}
                      style={{display:'flex',alignItems:'center',gap:'8px',padding:'10px 12px',borderRadius:'10px',cursor:'pointer',textAlign:'left',
                        border:'1px solid', borderColor: on?'var(--ac)':'var(--bd)',
                        background: on?'rgba(13,148,136,.08)':'var(--bg)'}}>
                      <span style={{fontSize:'16px'}}>{on?'✅':'⬜'}</span>
                      <span style={{fontSize:'13px',fontWeight:600,color:'var(--t1)'}}>{m.name}</span>
                    </button>
                  )
                })}
              </div>
              <div style={{display:'flex',justifyContent:'flex-end'}}>
                <button onClick={salvar} disabled={saving}
                  style={{padding:'8px 18px',borderRadius:'10px',border:'none',cursor:'pointer',fontWeight:700,fontSize:'13px',
                    background:'linear-gradient(135deg,var(--cy),var(--cy2))',color:'#fff',opacity:saving?.6:1}}>
                  {saving?'Salvando…':`💾 Salvar (${liberadas.size})`}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
