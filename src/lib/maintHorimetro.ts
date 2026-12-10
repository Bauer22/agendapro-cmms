import { supabase } from '@/lib/supabase'

const hoje = () => new Date().toISOString().slice(0,10)

/**
 * Verifica itens de manutenção por horímetro vencidos e gera OS automática.
 * Não duplica: marca os_gerada_em_horas com a hora da geração; só gera de novo
 * depois que o ciclo reinicia (registrar troca zera esse campo).
 * Retorna quantas OS foram geradas.
 */
export async function verificarHorimetroGerarOS(companyId?: string|null, createdBy?: string|null): Promise<number> {
  try {
    // itens ativos + horímetro atual da máquina
    const { data: itens } = await supabase
      .from('maint_horimetro')
      .select('id,machine_id,nome,intervalo_horas,ultima_troca_horas,os_gerada_em_horas,machines(name,current_hours,company_id)')
      .eq('ativo', true)
    if (!itens || !itens.length) return 0

    const vencidos: any[] = []
    for (const it of itens as any[]) {
      const m = it.machines
      if (!m) continue
      const atual = Number(m.current_hours) || 0
      const proxima = Number(it.ultima_troca_horas) + Number(it.intervalo_horas)
      const jaGerou = it.os_gerada_em_horas != null
      if (atual >= proxima && !jaGerou) {
        vencidos.push({ ...it, atual, proxima, machine_name: m.name, company_id: m.company_id })
      }
    }
    if (!vencidos.length) return 0

    // contador de OS
    const { data: ct } = await supabase.from('os_counter').select('val').single()
    let counter = (ct?.val || 1)
    let geradas = 0

    for (const v of vencidos) {
      const { error } = await supabase.from('work_orders').insert({
        company_id: v.company_id || companyId,
        number: `OS-${String(counter).padStart(4,'0')}`,
        title: `Preventiva: trocar ${v.nome}`,
        description: `${v.machine_name} atingiu ${v.atual}h. Troca de "${v.nome}" prevista para ${v.proxima}h (intervalo ${v.intervalo_horas}h). OS gerada automaticamente pelo horímetro.`,
        machine_id: v.machine_id,
        machine_name: v.machine_name,
        status: 'open',
        priority: 'high',
        type: 'Preventiva',
        open_date: hoje(),
        created_by: createdBy || 'Sistema (horímetro)',
      })
      if (error) { console.warn('OS horímetro:', error.message); continue }
      // marca que já gerou (evita duplicar até reiniciar o ciclo)
      await supabase.from('maint_horimetro').update({ os_gerada_em_horas: v.atual }).eq('id', v.id)
      counter++; geradas++
    }
    if (geradas>0) await supabase.from('os_counter').upsert({ id:1, val: counter })
    return geradas
  } catch (e:any) {
    console.warn('verificarHorimetroGerarOS:', e?.message)
    return 0
  }
}
