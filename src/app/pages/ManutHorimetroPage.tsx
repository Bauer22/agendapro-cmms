'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Empty, Btn, useConfirm } from '@/components/ui'
import toast from 'react-hot-toast'
import type { Machine, UserProfile } from '@/types'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

interface ItemH {
  id?: string
  machine_id: string
  nome: string
  intervalo_horas: number
  ultima_troca_horas: number
  ultima_troca_data?: string|null
  ativo: boolean
}

const hoje = () => new Date().toISOString().slice(0,10)

export default function ManutHorimetroPage({ profile, can }: Props) {
  const [machines, setMachines] = useState<Machine[]>([])
  const [selMaq, setSelMaq]     = useState<Machine|null>(null)
  const [itens, setItens]       = useState<ItemH[]>([])
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [novo, setNovo]         = useState({ nome:'', intervalo:'', atual:'' })
  const { confirm, dialog }     = useConfirm()

  useEffect(() => { load() }, [])

  async function load() {
    // só máquinas que têm horímetro (carregadeiras/empilhadeiras) ou já têm itens
    const { data } = await supabase.from('machines').select('*').order('name')
    setMachines(data || [])
    setLoading(false)
  }

  async function abrir(m: Machine) {
    setSelMaq(m)
    const { data } = await supabase.from('maint_horimetro').select('*').eq('machine_id', m.id).order('nome')
    setItens((data || []) as ItemH[])
  }

  const horaAtual = Number(selMaq?.current_hours) || 0

  function statusItem(it: ItemH) {
    const proxima = Number(it.ultima_troca_horas) + Number(it.intervalo_horas)
    const faltam = proxima - horaAtual
    if (faltam <= 0) return { cor:'#ef4444', txt:`VENCIDO há ${Math.abs(faltam).toFixed(0)}h`, venc:true }
    if (faltam <= it.intervalo_horas*0.1) return { cor:'#f59e0b', txt:`Faltam ${faltam.toFixed(0)}h`, venc:false }
    return { cor:'#16a34a', txt:`Faltam ${faltam.toFixed(0)}h`, venc:false }
  }

  async function registrarTroca(it: ItemH) {
    const ok = await confirm(`Registrar troca de "${it.nome}" agora (horímetro ${horaAtual}h)? Isso reinicia o ciclo.`)
    if (!ok) return
    const { error } = await supabase.from('maint_horimetro')
      .update({ ultima_troca_horas: horaAtual, ultima_troca_data: hoje(), os_gerada_em_horas: null })
      .eq('id', it.id)
    if (error) { toast.error('Erro: '+error.message); return }
    toast.success('Troca registrada — ciclo reiniciado')
    if (selMaq) abrir(selMaq)
  }

  async function addItem() {
    if (!selMaq) return
    const nome = novo.nome.trim()
    const intervalo = parseFloat(novo.intervalo.replace(',','.'))
    const atual = novo.atual.trim() ? parseFloat(novo.atual.replace(',','.')) : horaAtual
    if (!nome || !intervalo) { toast.error('Preencha nome e intervalo'); return }
    const { error } = await supabase.from('maint_horimetro').insert({
      company_id: profile?.company_id,
      machine_id: selMaq.id,
      nome, intervalo_horas: intervalo,
      ultima_troca_horas: atual, ultima_troca_data: hoje(), ativo: true,
    })
    if (error) { toast.error('Erro: '+error.message); return }
    setNovo({ nome:'', intervalo:'', atual:'' })
    abrir(selMaq)
    toast.success('Item adicionado')
  }

  function setIntervalo(it: ItemH, v: string) {
    const n = parseFloat(v.replace(',','.')) || 0
    setItens(itens.map(x=> x.id===it.id ? { ...x, intervalo_horas: n } : x))
  }
  function setNome(it: ItemH, v: string) {
    setItens(itens.map(x=> x.id===it.id ? { ...x, nome: v } : x))
  }
  function setUltima(it: ItemH, v: string) {
    const n = parseFloat(v.replace(',','.')) || 0
    setItens(itens.map(x=> x.id===it.id ? { ...x, ultima_troca_horas: n } : x))
  }
  async function salvarIntervalos() {
    setSaving(true)
    try {
      for (const it of itens) {
        await supabase.from('maint_horimetro').update({
          nome: (it.nome||'').trim(),
          intervalo_horas: it.intervalo_horas,
          ultima_troca_horas: it.ultima_troca_horas,
          // reseta o controle de OS para recalcular com a nova última-troca
          os_gerada_em_horas: null,
        }).eq('id', it.id)
      }
      toast.success('Alterações salvas')
    } catch(e:any){ toast.error('Erro: '+(e.message||e)) }
    finally { setSaving(false) }
  }

  async function removerItem(it: ItemH) {
    const ok = await confirm(`Remover "${it.nome}"?`)
    if (!ok) return
    await supabase.from('maint_horimetro').delete().eq('id', it.id)
    if (selMaq) abrir(selMaq)
  }

  if (loading) return <div style={{padding:'20px',color:'var(--t3)'}}>Carregando…</div>

  return (
    <div>
      {dialog}
      <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)',marginBottom:'4px'}}>Manutenção por horímetro</div>
      <div style={{fontSize:'13px',color:'var(--t3)',marginBottom:'16px'}}>Trocas por hora de uso. O horímetro vem do combustível. Ao vencer, gera OS automática.</div>

      <div style={{display:'grid',gridTemplateColumns:'minmax(220px,300px) 1fr',gap:'16px',alignItems:'start'}}>
        {/* Máquinas */}
        <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',padding:'8px',maxHeight:'70vh',overflowY:'auto'}}>
          {machines.map(m=>(
            <button key={m.id} onClick={()=>abrir(m)}
              style={{display:'flex',justifyContent:'space-between',alignItems:'center',width:'100%',textAlign:'left',padding:'10px 12px',marginBottom:'4px',borderRadius:'8px',border:'none',cursor:'pointer',
                background: selMaq?.id===m.id?'var(--ac)':'transparent', color: selMaq?.id===m.id?'#fff':'var(--t1)'}}>
              <span style={{fontWeight:600,fontSize:'13px'}}>{m.name}</span>
              {m.current_hours ? <span style={{fontSize:'10px',opacity:.8}}>{m.current_hours}h</span> : null}
            </button>
          ))}
        </div>

        {/* Itens da máquina */}
        <div>
          {!selMaq ? (
            <Empty icon="⏱️" text="Selecione uma máquina." />
          ) : (
            <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',padding:'16px'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'14px',flexWrap:'wrap',gap:'8px'}}>
                <div>
                  <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)'}}>{selMaq.name}</div>
                  <div style={{fontSize:'12px',color:'var(--t3)'}}>Horímetro atual: <b style={{color:'var(--ac)'}}>{horaAtual}h</b></div>
                </div>
              </div>

              {itens.length===0 ? (
                <Empty icon="⏱️" text="Nenhum item de troca. Adicione abaixo." />
              ) : (
                <div style={{display:'flex',flexDirection:'column',gap:'8px',marginBottom:'16px'}}>
                  {itens.map(it=>{
                    const st = statusItem(it)
                    return (
                      <div key={it.id} style={{padding:'10px 12px',borderRadius:'10px',border:`1px solid ${st.cor}`,background:'var(--bg)'}}>
                        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
                          {/* nome editável */}
                          <input value={it.nome} onChange={e=>setNome(it,e.target.value)}
                            style={{flex:1,minWidth:'150px',fontWeight:700,fontSize:'14px',color:'var(--t1)',padding:'6px 8px',borderRadius:'6px',border:'1px solid var(--bd)',background:'var(--bg2)'}} />
                          <div style={{display:'flex',alignItems:'center',gap:'6px',flexWrap:'wrap'}}>
                            <button onClick={()=>registrarTroca(it)} title="Registrar troca agora (usa o horímetro atual)"
                              style={{border:'1px solid var(--ac)',background:'transparent',color:'var(--ac)',borderRadius:'8px',padding:'5px 10px',cursor:'pointer',fontSize:'12px',fontWeight:700,whiteSpace:'nowrap'}}>🔧 Troquei</button>
                            <button onClick={()=>removerItem(it)} style={{border:'none',background:'none',cursor:'pointer',fontSize:'14px',color:'#ef4444'}}>🗑️</button>
                          </div>
                        </div>

                        {/* campos editáveis: intervalo + última troca */}
                        <div style={{display:'flex',alignItems:'center',gap:'10px',marginTop:'8px',flexWrap:'wrap'}}>
                          <div style={{display:'flex',alignItems:'center',gap:'5px'}}>
                            <span style={{fontSize:'11px',color:'var(--t3)'}}>Trocar a cada</span>
                            <input value={String(it.intervalo_horas)} onChange={e=>setIntervalo(it,e.target.value)} inputMode="numeric"
                              style={{width:'70px',padding:'5px 6px',borderRadius:'6px',border:'1px solid var(--bd)',background:'var(--bg2)',color:'var(--t1)',fontSize:'12px',textAlign:'right'}} />
                            <span style={{fontSize:'11px',color:'var(--t3)'}}>h</span>
                          </div>
                          <div style={{display:'flex',alignItems:'center',gap:'5px'}}>
                            <span style={{fontSize:'11px',color:'var(--t3)'}}>Última troca</span>
                            <input value={String(it.ultima_troca_horas)} onChange={e=>setUltima(it,e.target.value)} inputMode="numeric"
                              style={{width:'90px',padding:'5px 6px',borderRadius:'6px',border:'1px solid var(--bd)',background:'var(--bg2)',color:'var(--t1)',fontSize:'12px',textAlign:'right'}} />
                            <span style={{fontSize:'11px',color:'var(--t3)'}}>h</span>
                          </div>
                          <span style={{fontSize:'11px',color:st.cor,fontWeight:700}}>{st.txt}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {itens.length>0 && (
                <div style={{display:'flex',justifyContent:'flex-end',marginBottom:'16px'}}>
                  <Btn variant="primary" onClick={salvarIntervalos} disabled={saving}>{saving?'Salvando…':'💾 Salvar alterações'}</Btn>
                </div>
              )}

              {/* Adicionar item */}
              <div style={{borderTop:'1px solid var(--bd)',paddingTop:'12px'}}>
                <div style={{fontSize:'12px',fontWeight:700,color:'var(--t2)',marginBottom:'8px'}}>Adicionar item de troca</div>
                <div style={{display:'flex',gap:'8px',flexWrap:'wrap'}}>
                  <input value={novo.nome} onChange={e=>setNovo({...novo,nome:e.target.value})} placeholder="Nome (ex: Filtro combustível)"
                    style={{flex:2,minWidth:'160px',padding:'8px 10px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px'}} />
                  <input value={novo.intervalo} onChange={e=>setNovo({...novo,intervalo:e.target.value})} placeholder="Intervalo (h)" inputMode="numeric"
                    style={{width:'110px',padding:'8px 10px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px'}} />
                  <input value={novo.atual} onChange={e=>setNovo({...novo,atual:e.target.value})} placeholder={`Hora atual (${horaAtual})`} inputMode="numeric"
                    style={{width:'130px',padding:'8px 10px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px'}} />
                  <Btn variant="primary" onClick={addItem}>+ Adicionar</Btn>
                </div>
                <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'6px'}}>Deixe "hora atual" vazio para usar o horímetro atual da máquina como ponto de partida.</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
