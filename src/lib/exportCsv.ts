// Exporta dados pra CSV que o Excel abre direto (com acento e separador BR).
// Sem dependência externa — JS puro. Usa ; como separador (padrão Excel pt-BR)
// e BOM UTF-8 pra acento não quebrar.

export function exportCsv(
  nomeArquivo: string,
  colunas: { chave: string; titulo: string }[],
  linhas: any[]
) {
  const sep = ';'
  const esc = (v: any) => {
    if (v === null || v === undefined) return ''
    let s = String(v)
    // número com ponto decimal -> vírgula (padrão BR no Excel)
    if (typeof v === 'number') s = v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })
    // escapa aspas e envolve se tiver separador/quebra
    if (s.includes('"') || s.includes(sep) || s.includes('\n')) {
      s = '"' + s.replace(/"/g, '""') + '"'
    }
    return s
  }

  const cabecalho = colunas.map(c => esc(c.titulo)).join(sep)
  const corpo = linhas.map(row =>
    colunas.map(c => esc(row[c.chave])).join(sep)
  ).join('\n')

  const conteudo = '﻿' + cabecalho + '\n' + corpo  // BOM + dados
  const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const data = new Date().toISOString().slice(0,10)
  a.download = `${nomeArquivo}_${data}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
