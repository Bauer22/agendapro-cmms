'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Empty, Modal, Btn } from '@/components/ui'
import toast from 'react-hot-toast'
import type { UserProfile } from '@/types'
import { verificarHorimetroGerarOS } from '@/lib/maintHorimetro'

interface Props { profile: UserProfile|null; can:(p:string)=>boolean }

interface Preench {
  id: string; machine_nome: string; operador_nome: string; data: string; turno: string|null; created_at: string;
  n_conf?: number; n_nao?: number; n_total?: number;
  aval_status?: string|null; aval_mensagem?: string|null; aval_por_nome?: string|null; aval_em?: string|null;
  reaberto?: boolean;
}
interface RespDet { item_descricao: string; status: string; procedimento: string|null }

const AVAL: Record<string,{cor:string;lbl:string}> = {
  aprovado:  { cor:'#16a34a', lbl:'Aprovado' },
  ressalvas: { cor:'#f59e0b', lbl:'Com ressalvas' },
  reprovado: { cor:'#ef4444', lbl:'Reprovado' },
}
interface Ocorr {
  id: string; machine_nome: string; operador_nome: string; descricao: string; avisado_quem: string|null; gravidade: string; data: string; resolvido: boolean;
}

const hoje = () => new Date().toISOString().slice(0,10)
const diasAtras = (n:number) => { const d=new Date(); d.setDate(d.getDate()-n); return d.toISOString().slice(0,10) }
const fmtData = (s:string) => s ? s.split('-').reverse().join('/') : ''
const fmtHora = (s:string) => s ? new Date(s).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}) : ''

const GRAV: Record<string,{cor:string;lbl:string}> = {
  alta:  { cor:'#ef4444', lbl:'Alta' },
  media: { cor:'#f59e0b', lbl:'Média' },
  baixa: { cor:'#10b981', lbl:'Baixa' },
}

function Painel({ titulo, valor, cor, sub }: any) {
  return (
    <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'14px',padding:'16px'}}>
      <div style={{fontSize:'11px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.5px',fontWeight:700}}>{titulo}</div>
      <div style={{fontSize:'26px',fontWeight:800,color:cor||'var(--t1)',fontFamily:"'Sora',system-ui",marginTop:'4px'}}>{valor}</div>
      {sub && <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'2px'}}>{sub}</div>}
    </div>
  )
}

export default function ChecklistDashPage({ profile, can }: Props) {
  const [periodo, setPeriodo] = useState('hoje')
  const [preench, setPreench] = useState<Preench[]>([])
  const [ocorr, setOcorr]     = useState<Ocorr[]>([])
  const [loading, setLoading] = useState(true)
  // avaliação do supervisor
  const [modalAval, setModalAval] = useState<Preench|null>(null)
  const [detResp, setDetResp]     = useState<RespDet[]>([])
  const [avStatus, setAvStatus]   = useState('aprovado')
  const [avMsg, setAvMsg]         = useState('')
  const [savingAval, setSavingAval] = useState(false)
  const [modoVer, setModoVer] = useState(false)   // modal aberto só para visualizar

  useEffect(() => { load() }, [periodo])
  useEffect(() => { checarHorimetro() }, [])

  async function checarHorimetro() {
    const n = await verificarHorimetroGerarOS(profile?.company_id, profile?.display_name || profile?.email)
    if (n>0) toast.success(`${n} OS de manutenção preventiva aberta(s) por horímetro 🔧`)
  }

  function range(): [string,string] {
    if (periodo==='hoje') return [hoje(), hoje()]
    if (periodo==='7d')   return [diasAtras(6), hoje()]
    return [diasAtras(29), hoje()]
  }

  async function load() {
    setLoading(true)
    const [de, ate] = range()
    const { data: pre } = await supabase
      .from('checklist_preenchimentos')
      .select('id,machine_nome,operador_nome,data,turno,created_at,aval_status,aval_mensagem,aval_por_nome,aval_em,reaberto')
      .gte('data', de).lte('data', ate)
      .order('created_at', { ascending:false })
    const lista = (pre || []) as Preench[]

    // contar respostas por preenchimento
    if (lista.length) {
      const ids = lista.map(p=>p.id)
      const { data: resps } = await supabase
        .from('checklist_respostas')
        .select('preenchimento_id,status')
        .in('preenchimento_id', ids)
      const cont: Record<string,{c:number;n:number}> = {}
      ;(resps||[]).forEach((r:any)=>{
        cont[r.preenchimento_id] = cont[r.preenchimento_id] || {c:0,n:0}
        if (r.status==='conforme') cont[r.preenchimento_id].c++
        else if (r.status==='nao_conforme') cont[r.preenchimento_id].n++
      })
      lista.forEach(p=>{
        const c = cont[p.id]||{c:0,n:0}
        p.n_conf=c.c; p.n_nao=c.n; p.n_total=c.c+c.n
      })
    }
    setPreench(lista)

    const { data: oc } = await supabase
      .from('checklist_ocorrencias')
      .select('*')
      .gte('data', de).lte('data', ate)
      .order('created_at', { ascending:false })
    setOcorr((oc || []) as Ocorr[])
    setLoading(false)
  }

  async function resolver(id: string, atual: boolean) {
    const { error } = await supabase.from('checklist_ocorrencias').update({ resolvido: !atual }).eq('id', id)
    if (error) { toast.error('Erro: '+error.message); return }
    setOcorr(ocorr.map(o=> o.id===id ? { ...o, resolvido: !atual } : o))
  }

  async function carregarRespostas(p: Preench) {
    const { data } = await supabase
      .from('checklist_respostas')
      .select('item_descricao,status,procedimento')
      .eq('preenchimento_id', p.id)
    setDetResp((data || []) as RespDet[])
  }

  async function abrirAval(p: Preench) {
    setModoVer(false)
    setModalAval(p)
    setAvStatus(p.aval_status || 'aprovado')
    setAvMsg(p.aval_mensagem || '')
    carregarRespostas(p)
  }

  async function abrirVer(p: Preench) {
    setModoVer(true)
    setModalAval(p)
    carregarRespostas(p)
  }

  async function reabrir(p: Preench) {
    const motivo = window.prompt('Reabrir para o operador corrigir. Motivo (opcional):')
    if (motivo === null) return   // cancelou
    const patch = { reaberto: true, reaberto_motivo: motivo.trim() || null, reaberto_em: new Date().toISOString() }
    const { error } = await supabase.from('checklist_preenchimentos').update(patch).eq('id', p.id)
    if (error) { toast.error('Erro: '+error.message); return }
    setPreench(preench.map(x=> x.id===p.id ? { ...x, reaberto: true } : x))
    toast.success('Checklist reaberto para o operador corrigir ↩')
  }

  async function salvarAval() {
    if (!modalAval) return
    setSavingAval(true)
    try {
      const patch = {
        aval_status: avStatus,
        aval_mensagem: avMsg.trim() || null,
        aval_por_id: profile?.id,
        aval_por_nome: profile?.display_name || profile?.email,
        aval_em: new Date().toISOString(),
      }
      const { error } = await supabase.from('checklist_preenchimentos').update(patch).eq('id', modalAval.id)
      if (error) throw error
      setPreench(preench.map(x=> x.id===modalAval.id ? { ...x, ...patch } : x))
      toast.success('Avaliação salva')
      setModalAval(null)
    } catch (e:any) {
      toast.error('Erro: ' + (e.message||e))
    } finally {
      setSavingAval(false)
    }
  }

  const totalPreench = preench.length
  const totalNaoConf = preench.reduce((s,p)=>s+(p.n_nao||0),0)
  const ocorrAbertas = ocorr.filter(o=>!o.resolvido)

  if (loading) return <div style={{padding:'20px',color:'var(--t3)'}}>Carregando…</div>

  return (
    <div>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'10px',marginBottom:'16px'}}>
        <div style={{fontWeight:800,fontSize:'16px',color:'var(--t1)'}}>Dashboard de Checklists</div>
        <div style={{display:'flex',gap:'6px'}}>
          {[['hoje','Hoje'],['7d','7 dias'],['30d','30 dias']].map(([v,l])=>(
            <button key={v} onClick={()=>setPeriodo(v)}
              style={{padding:'6px 14px',borderRadius:'20px',border:'1px solid var(--bd)',cursor:'pointer',fontSize:'12px',fontWeight:600,
                background: periodo===v?'var(--ac)':'transparent', color: periodo===v?'#fff':'var(--t3)'}}>{l}</button>
          ))}
        </div>
      </div>

      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:'12px',marginBottom:'20px'}}>
        <Painel titulo="Checklists" valor={totalPreench} cor="#0d9488" />
        <Painel titulo="Itens não conformes" valor={totalNaoConf} cor={totalNaoConf>0?'#f59e0b':'#10b981'} />
        <Painel titulo="Ocorrências abertas" valor={ocorrAbertas.length} cor={ocorrAbertas.length>0?'#ef4444':'#10b981'} />
      </div>

      {/* Ocorrências em aberto */}
      {ocorrAbertas.length>0 && (
        <div style={{marginBottom:'24px'}}>
          <div style={{fontWeight:700,fontSize:'14px',color:'var(--t1)',marginBottom:'10px'}}>⚠️ Ocorrências em aberto</div>
          <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
            {ocorrAbertas.map(o=>{
              const g = GRAV[o.gravidade]||GRAV.media
              return (
                <div key={o.id} style={{padding:'12px',borderRadius:'12px',border:'1px solid',borderColor:g.cor,background:'var(--bg2)'}}>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'10px',flexWrap:'wrap'}}>
                    <div style={{flex:1,minWidth:'200px'}}>
                      <div style={{display:'flex',gap:'8px',alignItems:'center',marginBottom:'4px'}}>
                        <span style={{fontSize:'11px',fontWeight:800,color:g.cor,border:`1px solid ${g.cor}`,borderRadius:'6px',padding:'1px 7px'}}>{g.lbl}</span>
                        <span style={{fontWeight:700,fontSize:'13px',color:'var(--t1)'}}>{o.machine_nome}</span>
                        <span style={{fontSize:'11px',color:'var(--t3)'}}>{fmtData(o.data)}</span>
                      </div>
                      <div style={{fontSize:'13px',color:'var(--t1)',marginBottom:'4px'}}>{o.descricao}</div>
                      <div style={{fontSize:'11px',color:'var(--t3)'}}>
                        Operador: {o.operador_nome}{o.avisado_quem?` · Avisado: ${o.avisado_quem}`:''}
                      </div>
                    </div>
                    <button onClick={()=>resolver(o.id,o.resolvido)}
                      style={{border:'1px solid #10b981',background:'transparent',color:'#10b981',borderRadius:'8px',padding:'6px 12px',cursor:'pointer',fontSize:'12px',fontWeight:600,whiteSpace:'nowrap'}}>
                      ✓ Resolver
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Preenchimentos */}
      <div style={{fontWeight:700,fontSize:'14px',color:'var(--t1)',marginBottom:'10px'}}>Checklists preenchidos</div>
      {preench.length===0 ? (
        <Empty icon="📋" text="Nenhum checklist no período." />
      ) : (
        <div style={{background:'var(--bg2)',border:'1px solid var(--bd)',borderRadius:'12px',overflow:'hidden'}}>
          <div style={{display:'grid',gridTemplateColumns:'1.3fr 1.2fr .8fr .5fr .5fr 1fr',gap:'8px',padding:'10px 14px',borderBottom:'1px solid var(--bd)',fontSize:'11px',fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
            <span>Máquina</span><span>Operador</span><span>Data/Hora</span><span style={{textAlign:'center'}}>Conf.</span><span style={{textAlign:'center'}}>N.C.</span><span style={{textAlign:'center'}}>Avaliação</span>
          </div>
          {preench.map(p=>{
            const av = p.aval_status ? AVAL[p.aval_status] : null
            return (
            <div key={p.id} style={{display:'grid',gridTemplateColumns:'1.3fr 1.2fr .8fr .5fr .5fr 1fr',gap:'8px',padding:'10px 14px',borderBottom:'1px solid var(--bd)',fontSize:'13px',alignItems:'center'}}>
              <span style={{fontWeight:600,color:'var(--t1)'}}>{p.machine_nome}{p.turno?` · ${p.turno}`:''}</span>
              <span style={{color:'var(--t2,var(--t1))'}}>{p.operador_nome}</span>
              <span style={{fontSize:'12px',color:'var(--t3)'}}>{fmtData(p.data)} {fmtHora(p.created_at)}</span>
              <span style={{textAlign:'center',color:'#10b981',fontWeight:700}}>{p.n_conf||0}</span>
              <span style={{textAlign:'center',color:(p.n_nao||0)>0?'#ef4444':'var(--t3)',fontWeight:700}}>{p.n_nao||0}</span>
              <div style={{display:'flex',gap:'5px',justifyContent:'center',flexWrap:'wrap'}}>
                <button onClick={()=>abrirVer(p)} title="Ver checklist"
                  style={{border:'1px solid var(--bd)',background:'transparent',color:'var(--t2,var(--t1))',borderRadius:'8px',padding:'4px 8px',cursor:'pointer',fontSize:'11px',fontWeight:600}}>
                  👁 Ver
                </button>
                {av ? (
                  <button onClick={()=>abrirAval(p)} title={p.aval_mensagem||''}
                    style={{border:`1px solid ${av.cor}`,background:'transparent',color:av.cor,borderRadius:'8px',padding:'4px 8px',cursor:'pointer',fontSize:'11px',fontWeight:700}}>
                    {av.lbl}
                  </button>
                ) : (
                  <button onClick={()=>abrirAval(p)}
                    style={{border:'1px solid var(--ac)',background:'transparent',color:'var(--ac)',borderRadius:'8px',padding:'4px 10px',cursor:'pointer',fontSize:'11px',fontWeight:600}}>
                    Avaliar
                  </button>
                )}
                {p.reaberto ? (
                  <span style={{fontSize:'10px',color:'#f59e0b',fontWeight:700,alignSelf:'center'}}>↩ reaberto</span>
                ) : (
                  <button onClick={()=>reabrir(p)} title="Devolver ao operador para corrigir"
                    style={{border:'1px solid #f59e0b',background:'transparent',color:'#f59e0b',borderRadius:'8px',padding:'4px 8px',cursor:'pointer',fontSize:'11px',fontWeight:600}}>
                    ↩ Reabrir
                  </button>
                )}
              </div>
            </div>
          )})}
        </div>
      )}

      {/* Modal de avaliação do supervisor */}
      <Modal open={!!modalAval} onClose={()=>setModalAval(null)}
        title={modalAval ? `${modoVer?'Checklist':'Avaliar checklist'} — ${modalAval.machine_nome}` : ''}
        footer={
          modoVer ? (
            <div style={{display:'flex',justifyContent:'space-between',gap:'10px'}}>
              <Btn onClick={()=>{ if(modalAval) reabrir(modalAval); setModalAval(null) }}>↩ Reabrir p/ operador</Btn>
              <div style={{display:'flex',gap:'10px'}}>
                <Btn onClick={()=>window.print()}>🖨️ Imprimir</Btn>
                <Btn variant="primary" onClick={()=>setModalAval(null)}>Fechar</Btn>
              </div>
            </div>
          ) : (
            <div style={{display:'flex',justifyContent:'flex-end',gap:'10px'}}>
              <Btn onClick={()=>setModalAval(null)}>Cancelar</Btn>
              <Btn variant="primary" onClick={salvarAval} disabled={savingAval}>{savingAval?'Salvando…':'💾 Salvar avaliação'}</Btn>
            </div>
          )
        }>
        {modalAval && (
          <div>
            <div style={{fontSize:'12px',color:'var(--t3)',marginBottom:'12px'}}>
              Operador: <b style={{color:'var(--t1)'}}>{modalAval.operador_nome}</b> · {fmtData(modalAval.data)} {fmtHora(modalAval.created_at)}
            </div>

            {/* Respostas do operador */}
            <div style={{maxHeight:'34vh',overflowY:'auto',marginBottom:'16px',display:'flex',flexDirection:'column',gap:'6px'}}>
              {detResp.length===0 ? (
                <div style={{fontSize:'12px',color:'var(--t3)'}}>Sem itens respondidos.</div>
              ) : detResp.map((r,i)=>(
                <div key={i} style={{padding:'8px 10px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)'}}>
                  <div style={{display:'flex',justifyContent:'space-between',gap:'8px'}}>
                    <span style={{fontSize:'13px',color:'var(--t1)'}}>{r.item_descricao}</span>
                    <span style={{fontSize:'12px',fontWeight:700,whiteSpace:'nowrap',color: r.status==='conforme'?'#16a34a':'#ef4444'}}>
                      {r.status==='conforme'?'✅':'❌'}
                    </span>
                  </div>
                  {r.status!=='conforme' && r.procedimento && (
                    <div style={{fontSize:'12px',color:'var(--t3)',marginTop:'3px'}}>↳ {r.procedimento}</div>
                  )}
                </div>
              ))}
            </div>

            {/* Avaliação do supervisor — só no modo avaliar */}
            {!modoVer && (
              <>
                <div style={{fontWeight:700,fontSize:'13px',color:'var(--t1)',marginBottom:'8px'}}>Sua avaliação</div>
                <div style={{display:'flex',gap:'8px',marginBottom:'12px',flexWrap:'wrap'}}>
                  {Object.entries(AVAL).map(([k,v])=>(
                    <button key={k} onClick={()=>setAvStatus(k)}
                      style={{padding:'7px 14px',borderRadius:'10px',border:'1px solid',cursor:'pointer',fontSize:'13px',fontWeight:700,
                        borderColor: avStatus===k?v.cor:'var(--bd)',
                        background: avStatus===k?v.cor:'transparent',
                        color: avStatus===k?'#fff':'var(--t3)'}}>{v.lbl}</button>
                  ))}
                </div>
                <textarea value={avMsg} onChange={e=>setAvMsg(e.target.value)} rows={3}
                  placeholder="Mensagem / orientação ao operador (opcional)"
                  style={{width:'100%',padding:'10px 12px',borderRadius:'8px',border:'1px solid var(--bd)',background:'var(--bg)',color:'var(--t1)',fontSize:'13px',resize:'vertical'}} />
              </>
            )}

            {/* No modo ver, mostra a avaliação existente (se houver) */}
            {modoVer && modalAval.aval_status && (
              <div style={{padding:'10px 12px',borderRadius:'10px',border:'1px solid var(--bd)',background:'var(--bg)',fontSize:'12px',color:'var(--t1)'}}>
                <b>Avaliação:</b> {(AVAL as any)[modalAval.aval_status]?.lbl || modalAval.aval_status}
                {modalAval.aval_mensagem ? ` — ${modalAval.aval_mensagem}` : ''}
              </div>
            )}

            {modalAval.aval_em && !modoVer && (
              <div style={{fontSize:'11px',color:'var(--t3)',marginTop:'8px'}}>
                Última avaliação por {modalAval.aval_por_nome} em {fmtData((modalAval.aval_em||'').slice(0,10))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
