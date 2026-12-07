'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { UserProfile } from '@/types'

interface Props { profile: UserProfile|null; onLogout: ()=>void }

const money = (v:number) => `R$ ${(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}`
const n3    = (v:number) => (Number(v)||0).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})
const fmtBR = (d:string) => d ? new Date(d+'T00:00:00').toLocaleDateString('pt-BR') : '—'

type Aba = 'romaneios'|'saldo'|'pedidos'

export default function PortalCliente({ profile, onLogout }: Props) {
  const cadId = (profile as any)?.cliente_cadastro_id || null
  const [aba, setAba] = useState<Aba>('romaneios')
  const [loading, setLoad] = useState(true)
  const [nome, setNome] = useState('')
  const [romaneios, setRomaneios] = useState<any[]>([])
  const [vendas, setVendas] = useState<any[]>([])
  const [recebimentos, setRecebimentos] = useState<any[]>([])

  useEffect(()=>{ load() }, [])

  async function load() {
    setLoad(true)
    try {
      // O RLS já restringe tudo ao cadastro do cliente logado.
      const [cad, rom, ven, rec] = await Promise.all([
        supabase.from('cadastros').select('nome_razao').limit(1).maybeSingle(),
        supabase.from('romaneios_lamina').select('*').order('data',{ascending:false}).limit(200),
        supabase.from('sales_orders').select('*').order('sale_date',{ascending:false}).limit(300),
        supabase.from('client_payments').select('*').order('payment_date',{ascending:false}).limit(300),
      ])
      setNome(cad.data?.nome_razao || profile?.display_name || 'Cliente')
      setRomaneios(rom.data || [])
      setVendas(ven.data || [])
      setRecebimentos(rec.data || [])
    } catch {}
    finally { setLoad(false) }
  }

  // Saldo = total vendido - total recebido (visão do cliente)
  const totalVendido = vendas.reduce((s,v)=> s + (Number(v.total_value)||0), 0)
  const totalRecebido = recebimentos.reduce((s,r)=> s + (Number(r.value)||0), 0)
  const aReceber = totalVendido - totalRecebido

  const pedidosAbertos = vendas.filter(v => v.status && !['delivered','entregue','cancelled','cancelado'].includes(String(v.status).toLowerCase()))

  // PDF simples do romaneio (autocontido no portal)
  async function baixarPDF(rom:any) {
    try {
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      const { data: itens } = await supabase.from('romaneios_lamina_itens').select('*').eq('romaneio_id', rom.id).order('ordem')
      const doc = new jsPDF()
      const pageW = doc.internal.pageSize.getWidth()
      doc.setFillColor(6,13,26); doc.rect(0,0,pageW,20,'F')
      doc.setTextColor(232,130,44); doc.setFontSize(13); doc.setFont('helvetica','bold')
      doc.text('ROMANEIO DE LÂMINA', 12, 9)
      doc.setTextColor(226,232,240); doc.setFontSize(8); doc.setFont('helvetica','normal')
      doc.text(`Nº ${rom.numero}   Data: ${fmtBR(rom.data)}   Cliente: ${nome}   Placa: ${rom.placa||'—'}`, 12, 15)
      const body = (itens||[]).map((i:any,idx:number)=>[
        String(idx+1),
        (i.tipo||'').toUpperCase(),
        i.espessura_mm ? String(i.espessura_mm) : (i.altura ? String(i.altura) : '—'),
        String(i.comprimento||''), String(i.largura||''),
        i.n_folhas ? String(i.n_folhas) : '—',
        n3(Number(i.metragem)||0),
      ])
      autoTable(doc, {
        startY: 26,
        head: [['#','Tipo','Esp/Alt','Comp','Larg','Folhas','m³']],
        body,
        foot: [['','','','','','TOTAL', n3(Number(rom.carga_total)||0)]],
        theme:'grid',
        headStyles:{fillColor:[232,130,44],fontSize:8},
        footStyles:{fillColor:[30,58,95],textColor:[255,255,255],halign:'right'},
        styles:{fontSize:8,textColor:[20,20,20]},
      })
      doc.save(`romaneio_${rom.numero}.pdf`)
    } catch(e:any){ alert('Erro ao gerar PDF: '+e.message) }
  }

  const TABS: {k:Aba;label:string;icon:string}[] = [
    {k:'romaneios', label:'Romaneios', icon:'📋'},
    {k:'saldo',     label:'Saldo',     icon:'💰'},
    {k:'pedidos',   label:'Pedidos',   icon:'📦'},
  ]

  return (
    <div className="fixed inset-0 flex flex-col" style={{background:'var(--bg)'}}>
      {/* HEADER */}
      <header className="flex-shrink-0" style={{paddingTop:'var(--sat)',background:'rgba(255,255,255,.9)',backdropFilter:'blur(18px)',borderBottom:'1px solid var(--bd)',zIndex:50}}>
        <div style={{height:'2px',background:'linear-gradient(90deg,transparent,var(--cy),var(--cy2,#2fa89a),var(--cy),transparent)'}}/>
        <div className="h-14 flex items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <span style={{fontSize:'20px'}}>🏭</span>
            <div style={{display:'flex',flexDirection:'column'}}>
              <span style={{fontSize:'15px',fontWeight:800,color:'var(--t1)',fontFamily:"'Sora',system-ui",lineHeight:1}}>
                Portal do Cliente
              </span>
              <span style={{fontSize:'10px',color:'var(--t3)'}}>{nome}</span>
            </div>
          </div>
          <button onClick={onLogout} title="Sair"
            style={{background:'var(--s2)',border:'1px solid var(--bd)',borderRadius:'9px',padding:'7px 12px',cursor:'pointer',color:'var(--rd)',fontSize:'12px',fontWeight:700}}>
            Sair ⎋
          </button>
        </div>
      </header>

      {/* CONTEÚDO */}
      <main className="flex-1 overflow-y-auto p-3" style={{WebkitOverflowScrolling:'touch'}}>
        {!cadId ? (
          <div className="rounded-xl p-4 text-center" style={{background:'var(--s1)',border:'1px solid var(--bd)',color:'var(--t2)',fontSize:'13px'}}>
            Seu acesso ainda não está vinculado a um cadastro de cliente. Fale com a empresa.
          </div>
        ) : loading ? (
          <div className="text-center py-10" style={{color:'var(--t3)'}}>Carregando...</div>
        ) : (
          <>
            {/* KPIs topo */}
            <div className="grid grid-cols-3 gap-2 mb-3">
              <KpiP label="Romaneios" valor={String(romaneios.length)} cor="#2fa89a" />
              <KpiP label="A receber" valor={money(aReceber)} cor={aReceber>0?'#e8822c':'#22c55e'} />
              <KpiP label="Pedidos abertos" valor={String(pedidosAbertos.length)} cor="#38bdf8" />
            </div>

            {/* abas */}
            <div className="flex gap-2 mb-3">
              {TABS.map(t=>(
                <div key={t.k} onClick={()=>setAba(t.k)}
                  style={{flex:1,textAlign:'center',padding:'9px',borderRadius:'10px',fontSize:'12px',fontWeight:700,cursor:'pointer',
                    background: aba===t.k?'rgba(47,168,154,.12)':'var(--s1)',
                    border:`1px solid ${aba===t.k?'rgba(47,168,154,.45)':'var(--bd)'}`,
                    color: aba===t.k?'var(--cy)':'var(--t2)'}}>
                  {t.icon} {t.label}
                </div>
              ))}
            </div>

            {aba==='romaneios' && (
              romaneios.length===0 ? <Vazio icon="📋" txt="Nenhum romaneio ainda" />
              : <div className="flex flex-col gap-2">
                  {romaneios.map(r=>(
                    <div key={r.id} className="rounded-xl p-3 flex justify-between items-center gap-2" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                      <div>
                        <div style={{fontSize:'13px',fontWeight:800,color:'var(--t1)'}}>Romaneio #{r.numero}</div>
                        <div style={{fontSize:'11px',color:'var(--t3)'}}>{fmtBR(r.data)} · {r.placa||'—'}</div>
                        <div style={{fontSize:'12px',color:'var(--gn)',fontWeight:700,marginTop:'2px'}}>{n3(Number(r.carga_total)||0)} m³</div>
                      </div>
                      <button onClick={()=>baixarPDF(r)}
                        style={{background:'var(--br,#e8822c)',color:'#fff',border:'none',borderRadius:'9px',padding:'8px 12px',cursor:'pointer',fontSize:'12px',fontWeight:700}}>
                        📄 PDF
                      </button>
                    </div>
                  ))}
                </div>
            )}

            {aba==='saldo' && (
              <div className="rounded-xl p-3" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                <Linha lbl="Total comprado" val={money(totalVendido)} cor="var(--cy)" />
                <Linha lbl="Total pago" val={`− ${money(totalRecebido)}`} cor="var(--gn)" />
                <div style={{height:'1px',background:'var(--bd)',margin:'8px 0'}} />
                <div className="flex justify-between items-center">
                  <span style={{fontSize:'14px',fontWeight:800,color:'var(--t1)'}}>Saldo em aberto</span>
                  <span style={{fontSize:'16px',fontWeight:800,color: aReceber>0?'var(--br,#e8822c)':'var(--gn)'}}>{money(aReceber)}</span>
                </div>
                <div style={{fontSize:'10px',color:'var(--t3)',textAlign:'right',marginTop:'2px'}}>
                  {aReceber>0?'valor em aberto':'em dia'}
                </div>
              </div>
            )}

            {aba==='pedidos' && (
              pedidosAbertos.length===0 ? <Vazio icon="📦" txt="Nenhum pedido em aberto" />
              : <div className="flex flex-col gap-2">
                  {pedidosAbertos.map(v=>(
                    <div key={v.id} className="rounded-xl p-3 flex justify-between items-center" style={{background:'var(--s1)',border:'1px solid var(--bd)'}}>
                      <div>
                        <div style={{fontSize:'13px',fontWeight:700,color:'var(--t1)'}}>{v.product_name||'Pedido'}</div>
                        <div style={{fontSize:'11px',color:'var(--t3)'}}>{fmtBR(v.sale_date)}{v.volume_m3?` · ${n3(Number(v.volume_m3)||0)} m³`:''}</div>
                      </div>
                      <span style={{fontSize:'11px',fontWeight:700,color:'var(--am,#e8a21c)',textTransform:'uppercase'}}>{v.status||'—'}</span>
                    </div>
                  ))}
                </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}

function KpiP({ label, valor, cor }:{ label:string; valor:string; cor:string }) {
  return (
    <div className="rounded-xl p-2.5" style={{background:'var(--s1)',border:'1px solid var(--bd)',position:'relative',overflow:'hidden'}}>
      <div style={{position:'absolute',top:0,left:0,width:'3px',height:'100%',background:cor}} />
      <div style={{fontSize:'8.5px',color:'var(--t3)',textTransform:'uppercase',letterSpacing:'.4px',fontWeight:700}}>{label}</div>
      <div style={{fontSize:'15px',fontWeight:800,color:'var(--t1)',marginTop:'2px',fontFamily:"'Sora',system-ui"}}>{valor}</div>
    </div>
  )
}

function Linha({ lbl, val, cor }:{ lbl:string; val:string; cor:string }) {
  return (
    <div className="flex justify-between py-1" style={{fontSize:'12px'}}>
      <span style={{color:'var(--t3)'}}>{lbl}</span>
      <span style={{fontWeight:700,color:cor}}>{val}</span>
    </div>
  )
}

function Vazio({ icon, txt }:{ icon:string; txt:string }) {
  return <div className="text-center py-10" style={{color:'var(--t3)'}}><div style={{fontSize:'32px',marginBottom:'6px'}}>{icon}</div><div style={{fontSize:'13px'}}>{txt}</div></div>
}
