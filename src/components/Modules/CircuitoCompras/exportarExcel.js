// Exporta lo que se ve en la grilla: filas filtradas, en el orden de pantalla, columnas visibles.
// Vacíos como celdas vacías (no "null"), fechas reales dd/mm/aaaa, anchos y autofiltro.
// exceljs se carga bajo demanda para no sumarlo al bundle inicial de la intranet.

const BG_HDR = 'FF145A99';
const FG_HDR = 'FFFFFFFF';

export async function exportarExcel(tabla, columnas) {
    const { default: ExcelJS } = await import('exceljs');

    const cols = tabla.getColumns().filter(c => c.isVisible());
    const tipos = cols.map(c => columnas[Number(c.getField().slice(1))]?.tipo);
    const enc = cols.map(c => c.getDefinition().title);
    const cuerpo = tabla.getRows('active').map(r => {
        const d = r.getData();
        return cols.map((c, i) => {
            const v = d[c.getField()];
            if (v == null || v === '') return null;
            const m = tipos[i] === 'fecha' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
            // UTC: exceljs escribe las fechas en UTC; así no se corre un día por el huso horario
            return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : v;
        });
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Escorial Intranet — Circuito de compras';
    wb.created = new Date();
    const ws = wb.addWorksheet('Compras', { views: [{ state: 'frozen', ySplit: 1 }] });

    ws.columns = enc.map((titulo, i) => {
        let ancho = titulo.length;
        for (let k = 0; k < Math.min(cuerpo.length, 300); k++) {
            const v = cuerpo[k][i];
            ancho = Math.max(ancho, v instanceof Date ? 10 : String(v ?? '').length);
        }
        return {
            header: titulo,
            width: Math.min(ancho + 2, 50),
            style: tipos[i] === 'fecha' ? { numFmt: 'dd/mm/yyyy' } : {},
        };
    });
    const hdr = ws.getRow(1);
    hdr.font = { bold: true, color: { argb: FG_HDR } };
    hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BG_HDR } };
    ws.addRows(cuerpo);
    if (enc.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: enc.length } };

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const f = new Date();
    const p = n => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `compras_${f.getFullYear()}${p(f.getMonth() + 1)}${p(f.getDate())}_${p(f.getHours())}${p(f.getMinutes())}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
