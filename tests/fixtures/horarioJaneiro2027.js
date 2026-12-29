// Horário de janeiro de 2027 tal como o Joel o começou (transcrito do print do Google Sheets, 29/12/2026).
// Uma linha por dia, de 28/12 a 31/01. Códigos: "7-15" turno, "*" folga, "F" férias, "H" feriado,
// "g" cinzento (indisponível), "" vazio.
export const LIMPEZA = ['Galia', 'Nádia', 'Anilta', 'Joelma', 'Dakshina', 'Swikriti', 'Silvia']
export const RECECAO = ['Erik', 'René', 'Guilherme', 'João', 'Luiz', 'Manuel', 'Juan', 'Fábio', 'Felipe']
const L = s => s.split('|').map(x => x.trim())
export const DIAS = [
  // dia | limpeza (7) || receção (9)
  [28, L('7-15.5|9-17.5|7-15.5|F|8-16.5|*|9-17.5'), L('*|15-23|F|12-20|7-15|||*|23-7')],
  [29, L('7-15.5|9-17.5|7-15.5|F|*|8-16.5|9-17.5'), L('7-15|*|F|12-20|15-23|||23-7|*')],
  [30, L('7-15.5|9-17.5|7-15.5|*|*|8-16.5|9-17.5'), L('7-15|15-23|F|*|12-20|||23-7|*')],
  [31, L('*|7-15.5|7-15.5|*|9-17.5|8-16.5|*'), L('7-15|*|F|15-23|*|||23-7|12-20')],
  [1, L('*|8-16.5|*|H|7-15.5|7-15.5|9-17.5'), L('*|15-23|H|23-7|7-15|*|g|*|12-20')],
  [2, L('*|9-17.5|*|8-16.5|7-15.5|7-15.5|*'), L('F|12-20|*|23-7|*|g|g|15-23|7-15')],
  [3, L('7-15.5|*|7-15.5|8-16.5|9-17.5|*|9-17.5'), L('F|12-20|*|*|15-23|g|g|23-7|7-15')],
  [4, L('||||||'), L('15-23|7-15|F|*|12-20|9-17|g|23-7|')],
  [5, L('||||||'), L('12-20|*|F|15-23|7-15|8-16|7-15|23-7|')],
  [6, L('||||||'), L('7-15|*|F|15-23|12-20|*|7-15|23-7|')],
  [7, L('F||||||'), L('F|23-7|F|15-23|*|7-15|12-20|*|')],
  [8, L('F|*|||||'), L('F|23-7|F|*|15-23|11-19|g|*|')],
  [9, L('*||||||'), L('*|23-7|*|15-23|7-15|7-15||15-23|')],
  [10, L('*||||||'), L('*|23-7|*|12-20|7-15|*|8-12|15-23|')],
  [11, L('F|*||*|||'), L('*|*|F|15-23|7-15|12-20|g|23-7|')],
  [12, L('F||||||'), L('*|*|F|15-23|*|12-20|7-15|23-7|')],
  [13, L('F||||||'), L('7-15|15-23|F|12-20|*|23-7|8-12|23-7|')],
  [14, L('*|||*|||'), L('12-20|15-23|F|*|7-15|23-7||*|')],
  [15, L('*||||||'), L('12-20|15-23|F|23-7|7-15|*|g|*|')],
  [16, L('||||||'), L('7-15|15-23|*|23-7|7-15|*|g|15-23|')],
  [17, L('||||||'), L('7-15|15-23|*|*|*|12-20|8-12|23-7|')],
  [18, L('|||*|||'), L('*|15-23|F|*|7-15|12-20|g|23-7|')],
  [19, L('|*|||||'), L('12-20|*|F|15-23|7-15|*|g|23-7|')],
  [20, L('||||||'), L('15-23|7-15|F|12-20|*|*||23-7|')],
  [21, L('||||||'), L('23-7|7-15|F|15-23|*|12-20|8-12|*|')],
  [22, L('|F|||||'), L('23-7|15-23|F|15-23|7-15|7-15|g|*|')],
  [23, L('|*|||||'), L('23-7|15-23|*|*|7-15|7-15|g|15-23|')],
  [24, L('|*|||||'), L('*|*|*|15-23|7-15|12-20|8-12|23-7|')],
  [25, L('||||||'), L('*|7-15|F|15-23|7-15|15-23|g|23-7|')],
  [26, L('||||||'), L('7-15|12-20|F|15-23|*|*|8-12|23-7|')],
  [27, L('||||||'), L('*|12-20|*|*|7-15|15-23|8-12|23-7|')],
  [28, L('||||||'), L('7-15|12-20|*|*|15-23|23-7|8-12|*|')],
  [29, L('||||||'), L('7-15|7-15|15-23|15-23|*|23-7|g|*|')],
  [30, L('||||||'), L('7-15|*|15-23|15-23|7-15|23-7||F|')],
  [31, L('||||||'), L('12-20|*|15-23|23-7|7-15|*|8-12|F|')],
]

// Constrói o Excel como o Google Sheets o descarrega: dois blocos, cada um com a sua coluna DIA.
export async function workbookJaneiro() {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Janeiro 2027')
  const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
  const COR = { '*': 'FF6AA84F', F: 'FF0000FF', H: 'FFF6B26B', g: 'FFB7B7B7' }
  const bloco = (col0, nomes, idx) => {
    ws.getCell(1, col0).value = 'DIA'
    ws.mergeCells(1, col0, 2, col0 + 1)
    nomes.forEach((n, i) => { const c = col0 + 2 + i * 2; ws.getCell(1, c).value = n; ws.mergeCells(1, c, 1, c + 1); ws.getCell(2, c).value = 'Entrada'; ws.getCell(2, c + 1).value = 'Saída' })
    DIAS.forEach((linha, j) => {
      const r = j + 3
      ws.getCell(r, col0 + 1).value = linha[0]
      linha[idx].forEach((v, i) => {
        const c = col0 + 2 + i * 2
        const e = ws.getCell(r, c), s = ws.getCell(r, c + 1)
        if (/^\d/.test(v)) { const [a, b] = v.split('-').map(Number); e.value = a % 1 ? `${Math.floor(a)}h30` : a; s.value = b % 1 ? `${Math.floor(b)}h30` : b; return }
        if (!v) { if ([2, 3, 9, 10, 16, 17, 23, 24, 30, 31].includes(linha[0])) e.fill = fill('FFF8CBAD'); return }
        e.fill = fill(COR[v]); s.fill = fill(COR[v])
        e.value = v === '*' ? '*' : v === 'F' ? 'Férias' : v === 'H' ? 'feriado' : null
      })
    })
  }
  bloco(1, LIMPEZA, 1)
  bloco(1 + 2 + LIMPEZA.length * 2 + 1, RECECAO, 2)
  return wb
}
