// Definición de columnas, formatos y filtros de la grilla del Circuito de compras.
// Portado de public/app.js del tablero independiente (repo ngerez/Compras).

const fmtNum2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtNum = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const COLS_IMPORTE = /PRECIO|MONTO|COTIZACION/;

export const fmtFecha = iso => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : (iso || '');
export const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const escapar = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const hashTexto = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
export const fmtHora = iso => iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';

const TITULOS = { codigoproyecto: 'PROYECTO', descripproyecto: 'DESC. PROYECTO', JUSTIFICACION_CRITICIDAD: 'JUSTIF. CRITICIDAD' };
// Columnas con pocos valores distintos: filtro de lista con selección múltiple
const COLS_LISTA = new Set(['COMPRADOR SC', 'ESTADO SC', 'URGENTE', 'CRITICIDAD', 'SALDADO SC', 'DEPTO SOLICITANTE',
    'GERENCIA SOLICITANTE', 'ESTADO OC', 'DIGITALIZADA', 'COMPRADOR', 'MONEDA', 'SALDADO OC', 'CLASIFICACION DE OC',
    'ESTADO CSC', 'CONDICION PAGO']);
export const OCULTAS_DEFECTO = new Set(['JUSTIFICACION_CRITICIDAD', 'codigoproyecto', 'descripproyecto', 'SWIFT PAGADO', 'SEPAIMPO',
    'COTIZACION', 'MONTO BONIFICACION', 'FECHA LIB OC-COMPRAS', 'FECHA LIB OC-GERENCIA', 'FECHA LIB OC-DIRECCION',
    'FECHA CSC', 'FECHA CSC CUMPLIDA', 'CANT OC VS CSC', 'CONDICION PAGO', 'CENTRO COSTOS']);
const ANCHOS = { 'DESCRIPCION SC': 220, 'DESCRIPCION CODIGO': 220, 'PROVEEDOR': 180, 'SOLICITANTE': 150, 'JUSTIFICACION_CRITICIDAD': 200 };
export const AGRUPABLES = ['SC', 'OC', 'PROVEEDOR', 'COMPRADOR', 'GERENCIA SOLICITANTE', 'DEPTO SOLICITANTE', 'ESTADO SC', 'ESTADO OC', 'SOLICITANTE', 'CENTRO COSTOS'];

export const RAPIDOS = [
    { clave: 'urgentes', texto: 'Urgentes', ayuda: 'URGENTE = SI y SC no saldada' },
    { clave: 'sinOc', texto: 'Sin OC', ayuda: 'SC sin orden de compra' },
    { clave: 'pendRecepcion', texto: 'Pend. recepción', ayuda: 'Con OC, sin recepción completa' },
    { clave: 'vencidas', texto: 'Vencidas', ayuda: 'Fecha de necesidad pasada y sin recepción' },
];

const vacioEsFiltro = v => v == null || v === '' || (Array.isArray(v) && v.length === 0);

export function filtroNumero(texto, valor) {
    const t = String(texto).trim().replace(',', '.');
    const m = /^(>=|<=|>|<|=)?\s*(-?\d+(\.\d+)?)$/.exec(t);
    if (!m) return valor != null && String(valor).includes(t);
    if (valor == null) return false;
    const n = Number(m[2]);
    switch (m[1]) {
        case '>': return valor > n;
        case '<': return valor < n;
        case '>=': return valor >= n;
        case '<=': return valor <= n;
        default: return valor === n;
    }
}

/** Predicados de los filtros rápidos. F: nombre de columna → field (c0, c1…) */
export function crearPredicados(F) {
    const esVencida = d => {
        const fn = d[F['FECHA NECESIDAD']];
        return !!fn && fn < hoyISO() && !d[F['FECHA RECEPCION']] && d[F['SALDADO SC']] !== 'SI';
    };
    return {
        esVencida,
        rapidos: {
            urgentes: d => d[F['URGENTE']] === 'SI' && d[F['SALDADO SC']] !== 'SI',
            sinOc: d => !d[F['OC']] && d[F['SALDADO SC']] !== 'SI',
            pendRecepcion: d => !!d[F['OC']] && d[F['SALDADO OC']] === 'NO',
            vencidas: esVencida,
        },
    };
}

export function definirColumna(col, i) {
    const field = `c${i}`;
    const def = {
        title: TITULOS[col.nombre] || col.nombre,
        field,
        visible: !OCULTAS_DEFECTO.has(col.nombre),
        headerFilterEmptyCheck: vacioEsFiltro,
        headerFilterPlaceholder: '',
        maxWidth: 360,
    };
    if (ANCHOS[col.nombre]) def.width = ANCHOS[col.nombre];

    if (col.tipo === 'num') {
        const esImporte = COLS_IMPORTE.test(col.nombre);
        Object.assign(def, {
            hozAlign: 'right', sorter: 'number',
            formatter: c => { const v = c.getValue(); return v == null ? '' : (esImporte ? fmtNum2 : fmtNum).format(v); },
            headerFilter: 'input', headerFilterPlaceholder: '>, <, =',
            headerFilterFunc: (h, v) => filtroNumero(h, v),
            // Ctrl+C: coma decimal y sin separador de miles, para que Excel en español lo tome como número
            accessorClipboard: v => v == null ? '' : String(v).replace('.', ','),
        });
    } else if (col.tipo === 'fecha') {
        Object.assign(def, {
            sorter: 'string', hozAlign: 'center', minWidth: 96,
            formatter: c => fmtFecha(c.getValue()),
            accessorClipboard: v => fmtFecha(v),
            headerFilter: 'input', headerFilterPlaceholder: 'dd/mm/aaaa',
            headerFilterFunc: (h, v) => fmtFecha(v).includes(String(h).trim()),
        });
    } else if (COLS_LISTA.has(col.nombre)) {
        Object.assign(def, {
            headerFilter: 'list',
            headerFilterParams: { valuesLookup: true, multiselect: true, clearable: true, sort: 'asc' },
            headerFilterFunc: 'in',
        });
        if (col.nombre === 'URGENTE') {
            def.hozAlign = 'center';
            def.formatter = c => { const s = document.createElement('span'); s.textContent = c.getValue() || ''; if (c.getValue() === 'SI') s.className = 'cc-marca-si'; return s; };
        }
    } else {
        Object.assign(def, { headerFilter: 'input', headerFilterFunc: 'like' });
    }
    if (col.nombre === 'SC') def.frozen = true;
    return def;
}

/** Filas posicionales → objetos {c0, c1, …, _txt} (_txt: texto para la búsqueda global) */
export function aObjetos(columnas, filas) {
    const fechas = columnas.map(c => c.tipo === 'fecha');
    return filas.map(f => {
        const o = {};
        const partes = [];
        for (let i = 0; i < f.length; i++) {
            o[`c${i}`] = f[i];
            if (f[i] != null) partes.push(fechas[i] ? fmtFecha(f[i]) : String(f[i]));
        }
        o._txt = partes.join(' | ').toLowerCase();
        return o;
    });
}
