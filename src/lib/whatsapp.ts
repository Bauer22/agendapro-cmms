// Abre o WhatsApp (app ou web) com a mensagem pronta pro número informado.
// Grátis, sem API — usa o link oficial wa.me. O usuário só confere e clica enviar.

// Normaliza telefone BR pro formato do wa.me (55 + DDD + número, só dígitos)
function normalizarTelefone(tel: string): string {
  let n = String(tel || '').replace(/\D/g, '')
  if (!n) return ''
  // remove zeros à esquerda
  n = n.replace(/^0+/, '')
  // se já começa com 55 e tem tamanho de internacional, mantém
  if (n.startsWith('55') && n.length >= 12) return n
  // senão, assume Brasil e prefixa 55
  return '55' + n
}

export function abrirWhatsApp(telefone: string, mensagem: string) {
  const fone = normalizarTelefone(telefone)
  const texto = encodeURIComponent(mensagem)
  const url = fone ? `https://wa.me/${fone}?text=${texto}` : `https://wa.me/?text=${texto}`
  window.open(url, '_blank')
}

// Monta a mensagem de um romaneio/entrega
export function msgRomaneio(p: {cliente?:string; numero?:string|number; data?:string; volume?:string; placa?:string}) {
  return [
    `Olá${p.cliente?`, ${p.cliente}`:''}! 👋`,
    '',
    `Segue o romaneio da sua carga:`,
    p.numero ? `• Romaneio: #${p.numero}` : '',
    p.data ? `• Data: ${p.data}` : '',
    p.volume ? `• Volume: ${p.volume}` : '',
    p.placa ? `• Placa: ${p.placa}` : '',
    '',
    'Qualquer dúvida, estamos à disposição.',
  ].filter(Boolean).join('\n')
}

// Monta a mensagem de cobrança
export function msgCobranca(p: {cliente?:string; valor?:string; vencimento?:string; descricao?:string}) {
  return [
    `Olá${p.cliente?`, ${p.cliente}`:''}! 👋`,
    '',
    `Passando pra lembrar do pagamento:`,
    p.descricao ? `• ${p.descricao}` : '',
    p.valor ? `• Valor: ${p.valor}` : '',
    p.vencimento ? `• Vencimento: ${p.vencimento}` : '',
    '',
    'Obrigado!',
  ].filter(Boolean).join('\n')
}
