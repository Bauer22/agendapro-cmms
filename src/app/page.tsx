'use client'
import { useEffect, useState, useCallback, useRef, lazy, Suspense } from 'react'
import { supabase } from '@/lib/supabase'
import type { UserProfile } from '@/types'
import { ROLES, ROLE_MODULES } from '@/lib/utils'
import toast from 'react-hot-toast'

// ─── Icons ─────────────────────────────────────────────────────────────────
const IC = {
  home: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
  os:   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>,
  mach: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/></svg>,
  maint:<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>,
  pm:   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>,
  task: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>,
  parts:<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>,
  sup:  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>,
  rep:  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
  users:<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  cfg:  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/></svg>,
  bell: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>,
  fin:  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>,
  wood: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
  fuel: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 22V8l9-6 9 6v14"/><path d="M10 22V12h4v10"/></svg>,
  load: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 17H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v3"/><rect x="9" y="11" width="14" height="10" rx="2"/></svg>,
  drv:  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
  cli:  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
  qr:   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="5" height="5"/><rect x="16" y="3" width="5" height="5"/><rect x="3" y="16" width="5" height="5"/><path d="M21 16h-3v3m0-3v-2h-2m5 5v-2m-7 2h2m0-5h2v2m2-2v3"/><rect x="5" y="5" width="1" height="1"/><rect x="18" y="5" width="1" height="1"/><rect x="5" y="18" width="1" height="1"/></svg>,
  down: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  sadm: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>,
  out:  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>,
  chat: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>,
  gear: '⚙️',
}

// ─── Lazy page imports ──────────────────────────────────────────────────────
const DashPage = lazy(() => import('@/app/pages/DashPage'))
const OSPage = lazy(() => import('@/app/pages/OSPage'))
const MachPage = lazy(() => import('@/app/pages/MachPage'))
const MaintPage = lazy(() => import('@/app/pages/MaintPage'))
const PMPage = lazy(() => import('@/app/pages/PMPage'))
const TasksPage = lazy(() => import('@/app/pages/TasksPage'))
const PartsPage = lazy(() => import('@/app/pages/PartsPage'))
const SuppPage = lazy(() => import('@/app/pages/SuppPage'))
const ReportsPage = lazy(() => import('@/app/pages/ReportsPage'))
const UsersPage = lazy(() => import('@/app/pages/UsersPage'))
const SettPage = lazy(() => import('@/app/pages/SettPage'))
const ConfigPage = lazy(() => import('@/app/pages/ConfigPage'))
import LoginPage   from '@/app/pages/LoginPage'
const FinancePage = lazy(() => import('@/app/pages/FinancePage'))
const QRPage = lazy(() => import('@/app/pages/QRPage'))
const DowntimePage = lazy(() => import('@/app/pages/DowntimePage'))
const SuperAdminPage = lazy(() => import('@/app/pages/SuperAdminPage'))
const ChatPage = lazy(() => import('@/app/pages/ChatPage'))
const SchedulingPage = lazy(() => import('@/app/pages/SchedulingPage'))
const DocumentsPage = lazy(() => import('@/app/pages/DocumentsPage'))
const EPIPage = lazy(() => import('@/app/pages/EPIPage'))
const OEEPage = lazy(() => import('@/app/pages/OEEPage'))
const TrainingPage = lazy(() => import('@/app/pages/TrainingPage'))
const AuditPage = lazy(() => import('@/app/pages/AuditPage'))
const EnergyPage = lazy(() => import('@/app/pages/EnergyPage'))
const WoodPage = lazy(() => import('@/app/pages/WoodPage'))
const FretePage = lazy(() => import('@/app/pages/FretePage'))
const CadastrosPage = lazy(() => import('@/app/pages/CadastrosPage'))
const FuelPage = lazy(() => import('@/app/pages/FuelPage'))
const ProductionPage = lazy(() => import('@/app/pages/ProductionPage'))
const GerencialPage = lazy(() => import('@/app/pages/GerencialPage'))
const SalesPage = lazy(() => import('@/app/pages/SalesPage'))
const EstoquePage = lazy(() => import('@/app/pages/EstoquePage'))
const RomaneioLamina = lazy(() => import('@/app/pages/RomaneioLamina'))
const TransportadoraPage = lazy(() => import('@/app/pages/TransportadoraPage'))
const PDVPage = lazy(() => import('@/app/pages/PDVPage'))
import ConnectionBanner from '@/components/ConnectionBanner'
const AuditLogPage = lazy(() => import('@/app/pages/AuditLogPage'))
const FluxoCaixaPage = lazy(() => import('@/app/pages/FluxoCaixaPage'))
const BIPage = lazy(() => import('@/app/pages/BIPage'))
const PortalCliente = lazy(() => import('@/app/pages/PortalCliente'))
const ChecklistFillPage = lazy(() => import('@/app/pages/ChecklistFillPage'))
const ChecklistConfigPage = lazy(() => import('@/app/pages/ChecklistConfigPage'))
const ChecklistPermPage = lazy(() => import('@/app/pages/ChecklistPermPage'))
const ChecklistDashPage = lazy(() => import('@/app/pages/ChecklistDashPage'))
const ManutHorimetroPage = lazy(() => import('@/app/pages/ManutHorimetroPage'))
import AlertBell       from '@/components/AlertBell'

type Page = 'dashboard'|'os'|'machines'|'pm'|'tasks'|'parts'|'suppliers'|'cadastros'|'fuel'|'production'|'gerencial'|'reports'|'users'|'settings'|'finance'|'qr'|'downtime'|'superadmin'|'chat'|'scheduling'|'documents'|'epi'|'oee'|'training'|'audit'|'energy'|'wood'|'sales'|'config'|'frete'|'estoque'|'transportadora'|'pdv'|'maint'|'romlamina'|'historico'|'fluxo'|'bi'|'cad_clientes'|'cad_fornecedores'|'cad_transp'|'cad_motoristas'|'cad_veiculos'|'chk_fill'|'chk_config'|'chk_perm'|'chk_dash'|'manut_hor'


export default function App() {
  const [user, setUser]    = useState<any>(null)
  const [profile, setProfile] = useState<UserProfile|null>(null)
  const [loading, setLoading] = useState(true)
  const [page, setPage]    = useState<Page>('dashboard')
  const [grupoAberto, setGrupoAberto] = useState<string|null>(null)
  const [splashDone, setSplashDone] = useState(false)
  const [permsReady, setPermsReady] = useState(false)  // true só quando perfil + permissões carregaram
  const [userModules, setUserModules] = useState<string[]>([])
  const [companyModules, setCompanyModules] = useState<string[]|null>(null)
  const [roleModules, setRoleModules] = useState<Record<string,string[]>>({})  // abas por perfil (definido pelo master)
  const [userPerms, setUserPerms] = useState<Record<string,{edit:boolean;del:boolean}>>({})

  // Inicializa TODAS as permissões antes de liberar a tela (evita flash de abas).
  // initingFor guarda qual uid já está sendo inicializado, para não rodar 2x
  // (getSession + onAuthStateChange disparam juntos ao montar).
  const initingRef = useRef<string|null>(null)
  async function initUser(uid: string) {
    if (initingRef.current === uid) return   // já inicializando este usuário
    initingRef.current = uid
    setPermsReady(false); setLoading(true); setSplashDone(false)
    try {
      await Promise.all([
        loadRoleModules(),
        loadUserModules(uid),
        loadProfile(uid),   // já aguarda loadCompanyModules internamente
      ])
    } finally {
      setPermsReady(true); setLoading(false); setSplashDone(true)
    }
  }

  // Auth init
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) {
        setUser(data.session.user)
        initUser(data.session.user.id)
      } else {
        setLoading(false)
        setSplashDone(true)
      }
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_ev, session) => {
      if (session?.user) {
        setUser(session.user)
        initUser(session.user.id)
      } else {
        initingRef.current = null
        setUser(null); setProfile(null); setPermsReady(false); setLoading(false); setSplashDone(true)
      }
    })
    return () => subscription.unsubscribe()
  }, [])

  async function loadRoleModules() {
    try {
      const { data } = await supabase.from('role_modules').select('role,modules')
      if (data) {
        const map: Record<string,string[]> = {}
        data.forEach((r:any) => { map[r.role] = r.modules || [] })
        setRoleModules(map)
      }
    } catch { /* tabela pode não existir ainda → usa fallback do código */ }
  }

  async function loadUserModules(uid: string) {
    const { data } = await supabase.from('user_permissions')
      .select('module_id,can_view,can_edit,can_delete')
      .eq('user_id', uid).eq('enabled', true)
    if (data && data.length > 0) {
      setUserModules(data.filter((d:any) => d.can_view !== false).map((d:any) => d.module_id))
      const map: Record<string,{edit:boolean;del:boolean}> = {}
      data.forEach((d:any) => { map[d.module_id] = { edit: d.can_edit !== false, del: !!d.can_delete } })
      setUserPerms(map)
    }
  }

  async function loadCompanyModules(companyId: string) {
    const { data } = await supabase.from('company_modules')
      .select('module_id,enabled').eq('company_id', companyId).eq('enabled', true)
    // null = empresa sem configuração de módulos (libera tudo, retrocompatível)
    if (data && data.length > 0) {
      setCompanyModules(data.map((d:any) => d.module_id))
    } else {
      setCompanyModules(null)
    }
  }

  async function loadProfile(uid: string) {
    try {
      const { data: authUser } = await supabase.auth.getUser()
      const email = authUser?.user?.email || ''
      const { data } = await supabase.from('profiles').select('*').eq('id', uid).single()
      if (data) {
        let name = data.display_name || ''
        if (!name || (name.includes('-') && name.length > 30)) {
          name = email.split('@')[0].replace(/[._]/g,' ').replace(/\w/g,(c:string)=>c.toUpperCase())
          await supabase.from('profiles').update({ display_name: name, email }).eq('id', uid)
        }
        // Carrega os módulos da empresa ANTES de mostrar o menu, senão aparece
        // um flash com todas as abas até a permissão chegar (vazamento visual).
        if (data.company_id) await loadCompanyModules(data.company_id)
        setProfile({ ...data, display_name: name, email: data.email || email })
        // Landing: operador de checklist abre direto na aba Checklist (não vê Início)
        if (data.role === 'op_checklist') setPage('chk_fill')
      } else {
        const name = email.split('@')[0].replace(/[._]/g,' ').replace(/\w/g,(c:string)=>c.toUpperCase())
        // SEGURANÇA: nunca auto-criar perfil como admin. Sem profile = acesso mínimo.
        // O perfil deve ser criado pelo gestor na tela de Usuários (com empresa e cargo).
        setProfile({ id: uid, email, role: 'viewer', display_name: name } as any)
      }
    } catch(e) { console.error(e) }
    // loading/splash são liberados por initUser, após TODAS as permissões carregarem
  }
  const logout = useCallback(async () => {
    await supabase.auth.signOut()
    setUser(null); setProfile(null); setPage('dashboard')
  }, [])

  // can('os')        -> pode editar o módulo os?
  // can('os:view')   -> pode ver?
  // can('os:delete') -> pode excluir?
  const can = useCallback((perm: string) => {
    if (!profile) return false
    if (profile.role === 'superadmin' || profile.role === 'admin') return true

    const [mod, action = 'edit'] = perm.split(':')

    // Permissão granular por usuário (tem prioridade)
    if (Object.keys(userPerms).length > 0) {
      const p = userPerms[mod]
      if (p) {
        if (action === 'view')   return true          // está na lista = pode ver
        if (action === 'delete') return p.del
        return p.edit                                  // edit é o padrão
      }
      // módulo fora da lista: sem acesso (a menos que role antiga permita)
    }

    // Fallback: permissões por perfil (compatibilidade)
    const perms = ROLES[profile.role]?.perms || []
    return perms.includes(mod) || perms.includes('all')
  }, [profile, userPerms])

  // ─── Splash ────────────────────────────────────────────────────────────────
  // Mostra o splash até o splash terminar OU (havendo usuário logado) até as
  // permissões estarem 100% carregadas — assim o menu nunca pisca com abas a mais.
  if (!splashDone || (user && !permsReady)) return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{background:'var(--bg)',overflow:'hidden'}}>
      <style>{`@keyframes splashSpin{to{transform:rotate(360deg)}} @keyframes splashPulse{0%,100%{opacity:.3}50%{opacity:.7}} @keyframes splashFill{from{width:0}to{width:100%}}`}</style>
      {/* Grid */}
      <div style={{position:'absolute',inset:0,backgroundImage:'linear-gradient(rgba(47,168,154,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(47,168,154,.04) 1px,transparent 1px)',backgroundSize:'50px 50px',animation:'splashPulse 4s ease-in-out infinite'}}/>
      {/* Glow */}
      <div style={{position:'absolute',top:'50%',left:'50%',transform:'translate(-50%,-50%)',width:'400px',height:'400px',borderRadius:'50%',background:'radial-gradient(circle,rgba(47,168,154,.12),transparent 65%)',animation:'splashPulse 3s ease-in-out infinite'}}/>
      {/* Content */}
      <div className="relative z-10 text-center px-6">
        {/* Animated gear */}
        <svg width="72" height="72" viewBox="0 0 52 52" fill="none" className="mx-auto mb-4" style={{filter:'drop-shadow(0 0 16px rgba(47,168,154,.5))'}}>
          <g style={{transformOrigin:'26px 26px',animation:'splashSpin 7s linear infinite'}}>
            <path d="M22 1h8l1.5 5.5a18 18 0 0 1 4.5 1.8l5-2.8 5.7 5.7-2.8 5a18 18 0 0 1 1.8 4.5L51 22v8l-5.5 1.5a18 18 0 0 1-1.8 4.5l2.8 5-5.7 5.7-5-2.8a18 18 0 0 1-4.5 1.8L30 51h-8l-1.5-5.5a18 18 0 0 1-4.5-1.8l-5 2.8-5.7-5.7 2.8-5a18 18 0 0 1-1.8-4.5L1 30v-8l5.5-1.5a18 18 0 0 1 1.8-4.5l-2.8-5 5.7-5.7 5 2.8a18 18 0 0 1 4.5-1.8L22 1z" fill="#d7f0ec" stroke="#2fa89a" strokeWidth="1.3"/>
          </g>
          <circle cx="26" cy="26" r="9" fill="#ffffff" stroke="#2fa89a" strokeWidth="1.5"/>
          <g style={{transformOrigin:'26px 26px',animation:'splashSpin 4s linear infinite reverse'}}>
            <circle cx="26" cy="26" r="5.5" fill="none" stroke="rgba(47,168,154,.45)" strokeWidth="1" strokeDasharray="3 2"/>
          </g>
          <circle cx="26" cy="26" r="2.8" fill="#2fa89a"/>
          <circle cx="26" cy="26" r="1.1" fill="#ffffff"/>
        </svg>
        {/* Logo text */}
        <div style={{fontSize:'36px',fontWeight:800,color:'var(--t1)',letterSpacing:'-.5px',lineHeight:1,fontFamily:"'Sora',system-ui"}}>
          industrial<span style={{color:'var(--br)'}}>8</span>
        </div>
        <div style={{fontSize:'9px',letterSpacing:'3.5px',color:'var(--t3)',fontWeight:700,textTransform:'uppercase',marginTop:'6px'}}>
          GESTÃO INDUSTRIAL INTELIGENTE
        </div>
        {/* Progress bar */}
        <div style={{width:'180px',height:'2px',background:'rgba(47,168,154,.18)',borderRadius:'2px',margin:'20px auto 0',overflow:'hidden'}}>
          <div style={{height:'100%',background:'linear-gradient(90deg,var(--cy),var(--cy2))',borderRadius:'2px',animation:'splashFill 1.2s ease-out forwards'}}/>
        </div>
      </div>
    </div>
  )

  // ─── Login ─────────────────────────────────────────────────────────────────
  if (!user) return <LoginPage onLogin={() => {}} />

  // Cliente de portal: vê a área separada, não o sistema completo.
  if (profile?.role === 'cliente') return (
    <Suspense fallback={<div style={{display:'flex',alignItems:'center',justifyContent:'center',minHeight:'60vh',color:'#888'}}>⏳ Carregando…</div>}>
      <PortalCliente profile={profile} onLogout={logout} />
    </Suspense>
  )

  const now = new Date()
  const DPT = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
  const MPT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ALL_NAV: any[] = [
    {id:'dashboard' as Page,  label:'Início',      icon:IC.home},
    {id:'os' as Page,         label:'OS',          icon:IC.os},
    {id:'machines' as Page,   label:'Máquinas',    icon:IC.mach},
    {id:'chk_fill' as Page,   label:'Checklist',       icon:<span>✅</span>, perm:'checklist'},
    {id:'chk_config' as Page, label:'Config Checklist',icon:<span>📝</span>, perm:'machines'},
    {id:'chk_perm' as Page,   label:'Liberar Checklist',icon:<span>🔑</span>, perm:'machines'},
    {id:'chk_dash' as Page,   label:'Painel Checklist', icon:<span>📊</span>, perm:'machines'},
    {id:'manut_hor' as Page,  label:'Preventiva (horímetro)', icon:<span>⏱️</span>, perm:'machines'},
    {id:'maint' as Page,      label:'Manutenção',  icon:IC.maint},
    {id:'pm' as Page,         label:'MP',          icon:IC.pm},
    {id:'tasks' as Page,      label:'Tarefas',     icon:IC.task},
    // {id:'parts' as Page,      label:'Peças',       icon:IC.parts},  // agora dentro de Estoque (sub-aba 🔧 Peças)
    {id:'cadastros' as Page,  label:'Cadastros',   icon:<span>👥</span>},
    {id:'cad_clientes' as Page,     label:'Clientes',       icon:<span>🤝</span>, perm:'cadastros'},
    {id:'cad_fornecedores' as Page, label:'Fornecedores',   icon:<span>🏭</span>, perm:'cadastros'},
    {id:'cad_transp' as Page,       label:'Transportadoras',icon:<span>🚛</span>, perm:'cadastros'},
    {id:'cad_motoristas' as Page,   label:'Motoristas',     icon:<span>🧑‍✈️</span>, perm:'cadastros'},
    {id:'cad_veiculos' as Page,     label:'Veículos',       icon:<span>🚚</span>, perm:'cadastros'},
    {id:'downtime' as Page,   label:'Paradas',     icon:IC.down},
    {id:'finance' as Page,    label:'Financeiro',  icon:IC.fin},
    {id:'fluxo' as Page,      label:'Fluxo de Caixa', icon:<span>💰</span>},
    {id:'bi' as Page,         label:'BI Gerencial', icon:<span>📊</span>},
    {id:'reports' as Page,    label:'Relatórios',  icon:IC.rep},
    {id:'historico' as Page,  label:'Histórico',   icon:<span>📜</span>},
    {id:'qr' as Page,         label:'QR Codes',    icon:IC.qr},
    // {id:'chat' as Page,       label:'Conversas',   icon:IC.chat},  // desativado temporariamente
    // {id:'scheduling' as Page, label:'Agendamentos',icon:<span>📅</span>},  // desativado temporariamente
    // {id:'documents' as Page,  label:'Documentos',  icon:<span>📄</span>},  // desativado temporariamente
    {id:'epi' as Page,        label:'EPI/Seg.',    icon:<span>🦺</span>},
    // {id:'oee' as Page,        label:'OEE',         icon:<span>📈</span>},  // desativado temporariamente
    // {id:'training' as Page,   label:'Treinamentos',icon:<span>🎓</span>},  // desativado temporariamente
    // {id:'audit' as Page,      label:'Auditorias',  icon:<span>🔍</span>},  // desativado temporariamente
    // {id:'energy' as Page,     label:'Energia',     icon:<span>⚡</span>},  // desativado temporariamente
    {id:'wood' as Page,       label:'Madeira',     icon:<span>🪵</span>},
    {id:'production' as Page, label:'Produção',    icon:<span>🏭</span>},
    {id:'fuel' as Page,       label:'Combustível', icon:<span>⛽</span>},
    {id:'gerencial' as Page,  label:'Gerencial',   icon:<span>📈</span>},
    {id:'sales' as Page,      label:'Vendas',      icon:<span>🛒</span>},
    {id:'romlamina' as Page,  label:'Rom. Lâmina', icon:<span>🟫</span>},
    {id:'estoque' as Page,    label:'Estoque',     icon:<span>📦</span>},
    {id:'pdv' as Page,        label:'PDV',         icon:<span>🧾</span>},
    {id:'transportadora' as Page, label:'Transportadora', icon:<span>🚚</span>},
    {id:'frete' as Page,      label:'Frete',       icon:<span>🚚</span>},
    {id:'users' as Page,      label:'Usuários',    icon:IC.users},
    {id:'superadmin' as Page, label:'Super Admin', icon:IC.sadm},
    {id:'settings' as Page,   label:'Config',      icon:IC.cfg},
    {id:'config' as Page,     label:'⚙️ Parâmetros', icon:IC.cfg},
  ]

  const NAV = ALL_NAV.filter(n => {
    // Sem perfil carregado ainda = não mostra NADA (evita flash de abas sem permissão)
    if (!profile) return false
    // id usado para PERMISSÃO: sub-abas virtuais (ex: cad_clientes) herdam de 'cadastros'
    const pid = n.perm || n.id
    if (profile?.role === 'superadmin') return true
    // ── Perfil OPERADOR CHECKLIST: vê SOMENTE a aba Checklist (nem Início) ──
    if (profile?.role === 'op_checklist') return pid === 'checklist'
    if (pid === 'superadmin' || pid === 'config') return false  // só superadmin (tratado acima)
    // Enforcement por empresa: se a empresa tem módulos configurados,
    // o módulo precisa estar liberado (superadmin ignora essa regra).
    if (companyModules !== null && !companyModules.includes(pid) && pid !== 'dashboard') return false

    // ── Permissões por USUÁRIO (botão 🔧 na tela de usuários) MANDAM ──
    // Se este usuário tem permissões próprias cadastradas (user_permissions),
    // elas têm prioridade sobre o cargo. 'dashboard' é sempre liberado.
    if (userModules.length > 0) {
      if (pid === 'dashboard') return true
      return userModules.includes(pid)
    }

    // ── Permissões de abas por PERFIL/CARGO (tabela role_modules) ──
    // Só vale quando o usuário NÃO tem permissões próprias.
    // '*' na lista = vê todas as abas. 'dashboard' é sempre liberado.
    const dbMods = roleModules[profile?.role || '']
    if (dbMods && dbMods.length > 0) {
      if (dbMods.includes('*')) return true
      if (pid === 'dashboard') return true
      return dbMods.includes(pid)
    }

    // ── Fallback (sem nenhuma config): comportamento antigo ──
    if (profile?.role === 'admin') return true
    const roleMods = ROLE_MODULES[profile?.role || '']
    if (roleMods) return roleMods.includes(pid)
    return ['dashboard','os','pm','tasks'].includes(pid)
  })

  // ── GRUPOS DE MENU (abas e sub-abas) ──
  // Cada grupo abre, ao clicar, as sub-abas que o usuário tem permissão.
  // Abas fora de qualquer grupo (ex: Início, Tarefas) ficam soltas no menu.
  const GRUPOS: { id:string; label:string; icon:string; filhos:Page[] }[] = [
    { id:'g_manut',  label:'Manutenção', icon:'🔧', filhos:['os','machines','maint','pm','manut_hor','downtime','epi','qr'] as Page[] },
    { id:'g_chk',    label:'Checklist',  icon:'✅', filhos:['chk_fill','chk_config','chk_perm','chk_dash'] as Page[] },
    { id:'g_prod',   label:'Produção',   icon:'🏭', filhos:['production','wood','estoque','romlamina'] as Page[] },
    { id:'g_comerc', label:'Comercial',  icon:'🛒', filhos:['sales','pdv','reports'] as Page[] },
    { id:'g_fin',    label:'Financeiro', icon:'💰', filhos:['finance','fluxo'] as Page[] },
    { id:'g_cad',    label:'Cadastros',  icon:'👥', filhos:['cad_clientes','cad_fornecedores','cad_transp','cad_motoristas','cad_veiculos','cadastros'] as Page[] },
    { id:'g_log',    label:'Logística',  icon:'🚚', filhos:['transportadora','frete','fuel'] as Page[] },
    { id:'g_ger',    label:'Gerencial',  icon:'📈', filhos:['bi','gerencial','historico'] as Page[] },
    { id:'g_adm',    label:'ADM',        icon:'⚙️', filhos:['users','superadmin','settings','config'] as Page[] },
  ]
  // ids que estão em algum grupo
  const idsEmGrupos = new Set<string>(GRUPOS.flatMap(g => g.filhos as string[]))
  // abas visíveis (já filtradas por permissão) que NÃO estão em grupo → ficam soltas
  const avulsas = NAV.filter(n => !idsEmGrupos.has(n.id))
  // para cada grupo, só os filhos que o usuário realmente vê
  const gruposVisiveis = GRUPOS
    .map(g => ({ ...g, itens: NAV.filter(n => (g.filhos as string[]).includes(n.id)) }))
    .filter(g => g.itens.length > 0)

  const PageMap: Record<Page, React.ReactNode> = {
    dashboard:   <DashPage    profile={profile} can={can} onNavigate={setPage} />,
    os:          <OSPage      profile={profile} can={can} />,
    machines:    <MachPage    profile={profile} can={can} />,
    chk_fill:    <ChecklistFillPage   profile={profile} can={can} />,
    chk_config:  <ChecklistConfigPage profile={profile} can={can} />,
    chk_perm:    <ChecklistPermPage   profile={profile} can={can} />,
    chk_dash:    <ChecklistDashPage   profile={profile} can={can} />,
    manut_hor:   <ManutHorimetroPage  profile={profile} can={can} />,
    maint:       <MaintPage   profile={profile} can={can} />,
    pm:          <PMPage      profile={profile} can={can} />,
    tasks:       <TasksPage   profile={profile} can={can} />,
    parts:       <PartsPage   profile={profile} can={can} />,
    suppliers:   <SuppPage    profile={profile} can={can} />,
    reports:     <ReportsPage profile={profile} can={can} />,
    users:       <UsersPage   profile={profile} can={can} />,
    settings:    <SettPage      profile={profile} onSave={p => setProfile(p)} />,
    config:      <ConfigPage    profile={profile} />,
    qr:          <QRPage        profile={profile} can={can} onNavigate={setPage} />,
    downtime:    <DowntimePage  profile={profile} can={can} />,
    chat:        <ChatPage      profile={profile} />,
    finance:     <FinancePage   profile={profile} can={can} />,
    fluxo:       <FluxoCaixaPage profile={profile} can={can} />,
    bi:          <BIPage         profile={profile} can={can} />,
    scheduling:  <SchedulingPage  profile={profile} can={can} />,
    documents:   <DocumentsPage   profile={profile} can={can} />,
    epi:         <EPIPage         profile={profile} can={can} />,
    oee:         <OEEPage         profile={profile} can={can} />,
    training:    <TrainingPage    profile={profile} can={can} />,
    audit:       <AuditPage       profile={profile} can={can} />,
    historico:   <AuditLogPage    profile={profile} can={can} />,
    energy:      <EnergyPage      profile={profile} can={can} />,
    wood:        <WoodPage        profile={profile} can={can} />,
    frete:       <FretePage       profile={profile} />,
    cadastros:   <CadastrosPage   profile={profile} can={can} />,
    cad_clientes:     <CadastrosPage profile={profile} can={can} filtroInicial="cliente" />,
    cad_fornecedores: <CadastrosPage profile={profile} can={can} filtroInicial="fornecedor" />,
    cad_transp:       <CadastrosPage profile={profile} can={can} filtroInicial="transportador" />,
    cad_motoristas:   <CadastrosPage profile={profile} can={can} filtroInicial="motorista" />,
    cad_veiculos:     <CadastrosPage profile={profile} can={can} abaInicial="veiculos" />,
    fuel:        <FuelPage        profile={profile} can={can} />,
    production:  <ProductionPage  profile={profile} can={can} />,
    gerencial:   <GerencialPage   profile={profile} can={can} />,
    sales:       <SalesPage       profile={profile} can={can} />,
    romlamina:   <RomaneioLamina  profile={profile} can={can} />,
    estoque:     <EstoquePage     profile={profile} can={can} />,
    pdv:         <PDVPage         profile={profile} can={can} />,
    transportadora: <TransportadoraPage profile={profile} can={can} />,
    superadmin:  <SuperAdminPage profile={profile} />,
  }

  return (
    <div className="fixed inset-0 flex flex-col" style={{background:'var(--bg)'}}>
      <ConnectionBanner />
      {/* HEADER */}
      <style>{`@keyframes hdrGearSpin { to { transform: rotate(360deg) } }`}</style>
      <header className="flex-shrink-0" style={{paddingTop:'var(--sat)',background:'rgba(255,255,255,.82)',backdropFilter:'blur(20px)',borderBottom:'1px solid var(--bd)',zIndex:50,boxShadow:'0 2px 16px -6px rgba(0,0,0,.12)'}}>
        {/* Teal top line */}
        <div style={{height:'2px',background:'linear-gradient(90deg,transparent,var(--cy),var(--cy2),var(--cy),transparent)',position:'absolute',top:0,left:0,right:0}}/>
        <div className="h-14 flex items-center justify-between px-3" style={{marginTop:'2px'}}>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2">
              <svg width="30" height="30" viewBox="0 0 52 52" fill="none" style={{flexShrink:0}}>
                <g style={{transformOrigin:'26px 26px',animation:'hdrGearSpin 8s linear infinite'}}>
                  <path d="M22 1h8l1.5 5.5a18 18 0 0 1 4.5 1.8l5-2.8 5.7 5.7-2.8 5a18 18 0 0 1 1.8 4.5L51 22v8l-5.5 1.5a18 18 0 0 1-1.8 4.5l2.8 5-5.7 5.7-5-2.8a18 18 0 0 1-4.5 1.8L30 51h-8l-1.5-5.5a18 18 0 0 1-4.5-1.8l-5 2.8-5.7-5.7 2.8-5a18 18 0 0 1-1.8-4.5L1 30v-8l5.5-1.5a18 18 0 0 1 1.8-4.5l-2.8-5 5.7-5.7 5 2.8a18 18 0 0 1 4.5-1.8L22 1z" fill="#fde3cf" stroke="#e8822c" strokeWidth="1.2"/>
                </g>
                <circle cx="26" cy="26" r="9" fill="#ffffff" stroke="#e8822c" strokeWidth="1.5"/>
                <g style={{transformOrigin:'26px 26px',animation:'hdrGearSpin 5s linear infinite reverse'}}>
                  <circle cx="26" cy="26" r="5.5" fill="none" stroke="rgba(232,130,44,.4)" strokeWidth="1" strokeDasharray="3 2"/>
                </g>
                <circle cx="26" cy="26" r="2.8" fill="#e8822c"/>
                <circle cx="26" cy="26" r="1.1" fill="#ffffff"/>
              </svg>
              <div style={{display:'flex',flexDirection:'column'}}>
                <div style={{fontSize:'15px',fontWeight:800,color:'var(--t1)',letterSpacing:'-.3px',lineHeight:1,fontFamily:"'Sora',system-ui"}}>
                  industrial<span style={{color:'var(--br)'}}>8</span>
                </div>
                <div style={{fontSize:'7px',letterSpacing:'1.5px',color:'var(--t3)',fontWeight:700,textTransform:'uppercase'}}>{DPT[now.getDay()]}, {now.getDate()} {MPT[now.getMonth()]}</div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <AlertBell onNavigate={setPage} />
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs" style={{background:'var(--s2)',border:'1px solid var(--bd)',color:'var(--t2)'}}>
              <div className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold" style={{background:'rgba(47,168,154,.15)',color:'var(--cy)'}}>
                {(profile?.display_name||profile?.email||'?')[0].toUpperCase()}
              </div>
              <div>
                <div className="font-semibold" style={{color:'var(--t1)'}}>{profile?.display_name && !profile.display_name.includes('-') ? profile.display_name : (profile?.email?.split('@')[0] || 'Usuário')}</div>
                <div style={{color:'var(--cy)',fontSize:'9px',fontWeight:700}}>{ROLES[profile?.role||'viewer']?.label}</div>
              </div>
            </div>
            <button onClick={logout} className="w-9 h-9 rounded-lg flex items-center justify-center transition-all" style={{border:'none',background:'transparent',color:'var(--rd)',cursor:'pointer'}} title="Sair">
              {IC.out}
            </button>
          </div>
        </div>
      </header>

      {/* NAV */}
      <nav className="nav-scroll flex-shrink-0 flex overflow-x-auto" style={{background:'var(--s1)',borderBottom:'1px solid var(--bd)',scrollbarWidth:'thin',scrollbarColor:'rgba(47,168,154,.5) transparent',gap:'3px',padding:'7px 8px',boxShadow:'0 4px 16px -10px rgba(0,0,0,.25)',justifyContent:'safe center'}}>
        <style>{`
          .nav-scroll::-webkit-scrollbar{height:7px}
          .nav-scroll::-webkit-scrollbar-track{background:transparent}
          .nav-scroll::-webkit-scrollbar-thumb{background:rgba(47,168,154,.45);border-radius:4px}
          .nav-scroll::-webkit-scrollbar-thumb:hover{background:rgba(47,168,154,.8)}
          .nav-ico{font-size:18px;line-height:1}
          .nav-ico svg{width:19px;height:19px}
        `}</style>
        {/* botão de aba (reutilizado por avulsas e sub-abas) */}
        {avulsas.map(n => {
          const on = page===n.id
          return (
            <button key={n.id} onClick={() => { setPage(n.id); setGrupoAberto(null) }}
              className="flex-shrink-0 flex flex-col items-center justify-center gap-1 cursor-pointer relative"
              style={{
                padding:'9px 15px', borderRadius:'11px',
                background: on ? 'linear-gradient(135deg,var(--cy),var(--cy2))' : 'transparent',
                border: `1px solid ${on ? 'var(--cy)' : 'transparent'}`,
                boxShadow: on ? '0 4px 12px -3px rgba(47,168,154,.45)' : 'none',
                color: on ? '#fff' : 'var(--t2)',
                fontFamily:'Sora,system-ui,sans-serif', fontSize:'10px', fontWeight:700,
                textTransform:'uppercase', letterSpacing:'.3px', minWidth:'64px',
                transition:'all .18s'
              }}>
              <span className="nav-ico">{n.icon}</span>
              <span>{n.label}</span>
            </button>
          )
        })}

        {/* grupos: clicar abre/fecha as sub-abas */}
        {gruposVisiveis.map(g => {
          const aberto = grupoAberto===g.id
          const temAtiva = g.itens.some(i => i.id===page)  // destaca o grupo cuja aba está ativa
          return (
            <button key={g.id} onClick={() => {
                if (aberto) { setGrupoAberto(null) }
                else {
                  setGrupoAberto(g.id)
                  // ao abrir o grupo, já mostra a 1ª sub-aba (se a aba atual não é do grupo)
                  if (!g.itens.some(i => i.id===page) && g.itens[0]) setPage(g.itens[0].id)
                }
              }}
              className="flex-shrink-0 flex flex-col items-center justify-center gap-1 cursor-pointer relative"
              style={{
                padding:'9px 15px', borderRadius:'11px',
                background: (aberto||temAtiva) ? 'rgba(47,168,154,.14)' : 'transparent',
                border: `1px solid ${(aberto||temAtiva) ? 'rgba(47,168,154,.5)' : 'transparent'}`,
                color: (aberto||temAtiva) ? 'var(--cy)' : 'var(--t2)',
                fontFamily:'Sora,system-ui,sans-serif', fontSize:'10px', fontWeight:700,
                textTransform:'uppercase', letterSpacing:'.3px', minWidth:'64px',
                transition:'all .18s'
              }}>
              <span className="nav-ico">{g.icon}</span>
              <span>{g.label} {aberto?'▲':'▾'}</span>
            </button>
          )
        })}
      </nav>

      {/* SUB-ABAS do grupo aberto */}
      {grupoAberto && (() => {
        const g = gruposVisiveis.find(x => x.id===grupoAberto)
        if (!g) return null
        return (
          <nav className="nav-scroll flex-shrink-0 flex overflow-x-auto" style={{background:'var(--s2)',borderBottom:'1px solid var(--bd)',gap:'3px',padding:'6px 8px',justifyContent:'safe center',boxShadow:'0 4px 10px -6px rgba(0,0,0,.25)',zIndex:40}}>
            {g.itens.map(n => {
              const on = page===n.id
              return (
                <button key={n.id} onClick={() => setPage(n.id)}
                  className="flex-shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{
                    padding:'7px 13px', borderRadius:'9px',
                    background: on ? 'linear-gradient(135deg,var(--cy),var(--cy2))' : 'var(--s1)',
                    border: `1px solid ${on ? 'var(--cy)' : 'var(--bd)'}`,
                    boxShadow: on ? '0 4px 12px -3px rgba(47,168,154,.45)' : 'none',
                    color: on ? '#fff' : 'var(--t2)',
                    fontFamily:'Sora,system-ui,sans-serif', fontSize:'10px', fontWeight:700,
                    textTransform:'uppercase', letterSpacing:'.3px',
                    transition:'all .18s'
                  }}>
                  <span className="nav-ico" style={{fontSize:'14px'}}>{n.icon}</span>
                  <span>{n.label}</span>
                </button>
              )
            })}
          </nav>
        )
      })()}

      {/* CONTENT */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden" style={{WebkitOverflowScrolling:'touch',paddingTop:'6px',paddingBottom:'calc(var(--sab) + 24px)'}}>
        <div key={page} className="page-enter p-3 min-h-full">
          <Suspense fallback={<div style={{display:'flex',alignItems:'center',justifyContent:'center',padding:'40px',color:'var(--t3)',fontSize:'13px'}}>⏳ Carregando…</div>}>
            {PageMap[page]}
          </Suspense>
        </div>
      </div>
    </div>
  )
}
