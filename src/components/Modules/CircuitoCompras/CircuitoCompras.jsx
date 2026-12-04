import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { TabulatorFull as Tabulator } from 'tabulator-tables';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './CircuitoCompras.css';
import {
    AGRUPABLES, OCULTAS_DEFECTO, RAPIDOS, aObjetos, crearPredicados, definirColumna, escapar, fmtHora, hashTexto,
} from './columnas';
import { exportarExcel } from './exportarExcel';

/* CIRCUITO DE COMPRAS — seguimiento SC → OC → recepción (CSC).
   Migrado del tablero independiente ngerez/Compras (reemplaza al Power BI que había en esta solapa).
   Grilla tipo planilla con Tabulator: filtros por columna, filtros rápidos, búsqueda, orden, agrupado,
   columnas, selección de rango + Ctrl+C, vistas guardadas por usuario y exportación a Excel.
   Las filas y columnas que llegan ya vienen filtradas por los permisos del ERP (lo resuelve la API). */

const almacen = {
    get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (_) { return def; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { } },
};

const RECARGA_MS = 2 * 60 * 1000;   // cada cuánto se pregunta si el servidor tiene datos nuevos

function textoActualizado(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
    const esHoy = d.toDateString() === new Date().toDateString();
    const min = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
    const hace = min < 1 ? 'recién' : min < 60 ? `hace ${min} min` : `hace ${Math.floor(min / 60)} h ${min % 60} min`;
    return { cuando: `${esHoy ? '' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' '}${hora}`, hace, viejo: min > 30 };
}

function CircuitoCompras() {
    const navigate = useNavigate();
    const baseURL = process.env.REACT_APP_BASE_URL;

    // ── Estado de pantalla ──
    const [alcance, setAlcance] = useState('');
    const [mensaje, setMensaje] = useState(null);            // { texto, tipo: 'error' | 'info' }
    const [contador, setContador] = useState('');
    const [actualizado, setActualizado] = useState(null);    // { iso, proxima }
    const [aviso, setAviso] = useState('');
    const [rapidos, setRapidos] = useState(() => new Set());
    const [busqueda, setBusqueda] = useState('');
    const [agrupar, setAgrupar] = useState('');
    const [misVistas, setMisVistas] = useState({ vistas: {}, inicial: null });
    const [vistaSel, setVistaSel] = useState('');
    const [panelColumnas, setPanelColumnas] = useState(false);
    const [columnasTabla, setColumnasTabla] = useState([]);  // [{ field, titulo, visible }] para el panel
    const [exportando, setExportando] = useState(false);
    const [, setTick] = useState(0);                         // repinta "hace X min"

    // ── Estado de la grilla (Tabulator vive fuera de React) ──
    const divTabla = useRef(null);
    const tabla = useRef(null);
    const columnas = useRef([]);           // [{ nombre, tipo }]
    const F = useRef({});                  // nombre de columna → field
    const total = useRef(0);
    const filtros = useRef({ rapidos: new Set(), busqueda: '' });
    const predicados = useRef(crearPredicados({}));
    const usuario = useRef('');
    const vistasRef = useRef({ vistas: {}, inicial: null });
    const vistaInicialAplicada = useRef(false);
    const ultimoActualizado = useRef(null);
    const panelRef = useRef(null);
    const tBusqueda = useRef(null);
    const montado = useRef(true);
    const sesion = useRef(0);              // cambia en cada montaje/desmontaje: descarta respuestas viejas
    const tablaLista = useRef(false);      // tableBuilt ya corrió (antes no se puede usar replaceData)

    const config = () => ({ headers: { Authorization: localStorage.getItem('token') } });
    const tieneVista = n => !!n && Object.prototype.hasOwnProperty.call(vistasRef.current.vistas, n);
    const nombreDeField = field => columnas.current[Number(String(field).slice(1))]?.nombre;

    const api = useCallback(async (metodo, ruta, body) => {
        try {
            const r = await axios({ method: metodo, url: `${baseURL}${ruta}`, data: body, ...config() });
            return { ok: true, status: r.status, data: r.data };
        } catch (err) {
            const status = err.response?.status || 0;
            if (status === 401) navigate('/login');
            return { ok: false, status, data: err.response?.data || { error: 'No hay conexión con el servidor.' } };
        }
    }, [baseURL, navigate]);

    // ── Grilla ──
    const actualizarContador = useCallback(() => {
        if (!tabla.current || !montado.current) return;
        const n = tabla.current.getDataCount('active');
        const t = total.current;
        setContador(n === t ? `${t.toLocaleString('es-AR')} filas` : `${n.toLocaleString('es-AR')} de ${t.toLocaleString('es-AR')} filas`);
    }, []);

    const leerColumnasTabla = useCallback(() => {
        if (!tabla.current) return setColumnasTabla([]);
        setColumnasTabla(tabla.current.getColumns().map(c => ({
            field: c.getField(), titulo: c.getDefinition().title, visible: c.isVisible(),
        })));
    }, []);

    const filtroGlobal = useCallback(d => {
        for (const r of filtros.current.rapidos) {
            const fn = predicados.current.rapidos[r];
            if (fn && !fn(d)) return false;
        }
        if (filtros.current.busqueda && !d._txt.includes(filtros.current.busqueda)) return false;
        return true;
    }, []);

    const cambiarAgrupar = useCallback(n => {
        setAgrupar(n);
        almacen.set(`compras.u.${usuario.current}.agrupar`, n);
        if (tabla.current) tabla.current.setGroupBy(n && F.current[n] ? F.current[n] : false);
    }, []);

    const aplicarVista = useCallback(v => {
        const t = tabla.current;
        if (!t) return;
        t.getColumns().forEach(c => {
            const n = nombreDeField(c.getField());
            (n === 'SC' || v.columnas.includes(n)) ? c.show() : c.hide();
        });
        t.clearHeaderFilter();
        v.filtros.forEach(f => { if (F.current[f.col]) t.setHeaderFilterValue(F.current[f.col], f.valor); });
        t.setSort(v.orden.filter(o => F.current[o.col]).map(o => ({ column: F.current[o.col], dir: o.dir })));
        filtros.current = { rapidos: new Set(v.rapidos || []), busqueda: (v.busqueda || '').toLowerCase() };
        setRapidos(new Set(filtros.current.rapidos));
        setBusqueda(v.busqueda || '');
        cambiarAgrupar(v.agrupar && F.current[v.agrupar] ? v.agrupar : '');
        t.refreshFilter();
        leerColumnasTabla();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cambiarAgrupar, leerColumnasTabla]);

    const crearTabla = useCallback(filas => {
        const t = new Tabulator(divTabla.current, {
            data: filas,
            columns: columnas.current.map(definirColumna),
            height: '100%',
            layout: 'fitData',
            placeholder: 'No hay filas para los filtros aplicados',
            columnDefaults: { headerTooltip: true, tooltip: true, resizable: true },
            rowFormatter: row => {
                const d = row.getData();
                const el = row.getElement();
                el.classList.toggle('cc-fila-vencida', predicados.current.esVencida(d));
                el.classList.toggle('cc-fila-urgente', d[F.current['URGENTE']] === 'SI');
            },
            groupHeader: (valor, cantidad) => `${valor == null || valor === '' ? '(vacío)' : escapar(valor)} <span class="cc-grupo-cant">— ${cantidad} fila${cantidad === 1 ? '' : 's'}</span>`,
            selectableRange: 1,
            selectableRangeColumns: false,
            selectableRangeRows: false,
            clipboard: 'copy',
            clipboardCopyRowRange: 'range',
            clipboardCopyConfig: { columnHeaders: false, rowGroups: false },
            persistence: { sort: true, headerFilter: true, columns: ['width', 'visible'] },
            // Campos posicionales (c0, c1…): si cambia el juego de columnas (p. ej. sin montos) se usa otra
            // clave para no mezclar anchos/visibilidad guardados. También por usuario.
            persistenceID: `compras-v1-${hashTexto(usuario.current + '|' + columnas.current.map(c => c.nombre).join('|'))}`,
        });
        tabla.current = t;
        tablaLista.current = false;
        t.on('tableBuilt', () => {
            if (tabla.current !== t) return;
            tablaLista.current = true;
            t.setFilter(filtroGlobal);
            const g = almacen.get(`compras.u.${usuario.current}.agrupar`, '');
            if (g && F.current[g]) cambiarAgrupar(g);
            // Vista "Al abrir": una vez, al entrar
            const mv = vistasRef.current;
            if (!vistaInicialAplicada.current && tieneVista(mv.inicial)) {
                aplicarVista(mv.vistas[mv.inicial]);
                setVistaSel(mv.inicial);
            }
            vistaInicialAplicada.current = true;
            leerColumnasTabla();
            actualizarContador();
        });
        t.on('dataFiltered', () => setTimeout(actualizarContador, 0));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [actualizarContador, aplicarVista, cambiarAgrupar, filtroGlobal, leerColumnasTabla]);

    const cargarDatos = useCallback(async () => {
        const mi = sesion.current;
        setMensaje(null);
        setContador('Cargando datos…');
        const { ok, status, data } = await api('get', '/circuito-compras/datos');
        if (sesion.current !== mi) return;
        if (!ok) {
            if (status === 401) return;
            setContador('');
            setMensaje({ texto: data.error || 'No se pudieron cargar los datos.', tipo: 'error' });
            if (status === 403 && tabla.current) { tabla.current.destroy(); tabla.current = null; }
            return;
        }
        setAlcance(data.alcance?.texto || '');
        ultimoActualizado.current = data.actualizado;
        setActualizado({ iso: data.actualizado, proxima: data.proximaActualizacion });
        setAviso(data.errorActualizacion ? `⚠ Falló la última actualización (${fmtHora(data.errorActualizacion)})` : '');

        const mismoEsquema = tabla.current && tablaLista.current && JSON.stringify(data.columnas) === JSON.stringify(columnas.current);
        columnas.current = data.columnas;
        F.current = {};
        columnas.current.forEach((c, i) => { F.current[c.nombre] = `c${i}`; });
        predicados.current = crearPredicados(F.current);
        const filas = aObjetos(columnas.current, data.filas);
        total.current = filas.length;
        if (filas.length === 0) setMensaje({ texto: 'No hay solicitudes de compra del último año que puedas ver con tus permisos del ERP.', tipo: 'info' });

        if (mismoEsquema) {
            await tabla.current.replaceData(filas);   // conserva filtros, orden y scroll
            actualizarContador();
        } else {
            if (tabla.current) tabla.current.destroy();
            crearTabla(filas);
        }
    }, [api, actualizarContador, crearTabla]);

    const cargarVistas = useCallback(async () => {
        const mi = sesion.current;
        const { ok, data } = await api('get', '/circuito-compras/vistas');
        if (sesion.current !== mi) return;
        const mv = ok ? { vistas: data.vistas || {}, inicial: data.inicial || null } : { vistas: {}, inicial: null };
        vistasRef.current = mv;
        setMisVistas(mv);
        if (!ok) setAviso('No se pudieron leer tus vistas guardadas.');
    }, [api]);

    // ── Inicio ──
    useEffect(() => {
        montado.current = true;
        const mi = ++sesion.current;
        if (!localStorage.getItem('token')) { navigate('/login'); return undefined; }
        (async () => {
            const r = await api('get', '/main');
            if (!r.ok || sesion.current !== mi) return;
            usuario.current = String(r.data.user?.username || '').toLowerCase();
            await cargarVistas();   // antes de los datos, para aplicar la vista "Al abrir"
            if (sesion.current !== mi) return;
            await cargarDatos();
        })();

        const tickTimer = setInterval(() => setTick(x => x + 1), 30 * 1000);
        // Recarga sola cuando el servidor tiene datos nuevos (no fuerza una consulta al ERP)
        const recargaTimer = setInterval(async () => {
            if (!tabla.current || document.hidden) return;
            const { ok, data } = await api('get', '/circuito-compras/estado');
            if (ok && data.actualizado && data.actualizado !== ultimoActualizado.current) await cargarDatos();
        }, RECARGA_MS);

        return () => {
            montado.current = false;
            sesion.current++;
            clearInterval(tickTimer);
            clearInterval(recargaTimer);
            clearTimeout(tBusqueda.current);
            if (tabla.current) { tabla.current.destroy(); tabla.current = null; }
            tablaLista.current = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Cerrar el panel de columnas al hacer click afuera
    useEffect(() => {
        if (!panelColumnas) return undefined;
        const cerrar = e => { if (panelRef.current && !panelRef.current.contains(e.target)) setPanelColumnas(false); };
        document.addEventListener('mousedown', cerrar);
        return () => document.removeEventListener('mousedown', cerrar);
    }, [panelColumnas]);

    // ── Toolbar ──
    const onBuscar = e => {
        const v = e.target.value;
        setBusqueda(v);
        clearTimeout(tBusqueda.current);
        tBusqueda.current = setTimeout(() => {
            filtros.current.busqueda = v.trim().toLowerCase();
            if (tabla.current) tabla.current.refreshFilter();
        }, 250);
    };

    const toggleRapido = k => {
        if (!tabla.current) return;
        const s = new Set(filtros.current.rapidos);
        s.has(k) ? s.delete(k) : s.add(k);
        filtros.current.rapidos = s;
        setRapidos(new Set(s));
        tabla.current.refreshFilter();
    };

    const limpiar = () => {
        const t = tabla.current;
        if (!t) return;
        t.clearHeaderFilter();
        t.clearSort();
        clearTimeout(tBusqueda.current);
        filtros.current = { rapidos: new Set(), busqueda: '' };
        setRapidos(new Set());
        setBusqueda('');
        t.refreshFilter();
    };

    const mostrarColumnas = criterio => {
        if (!tabla.current) return;
        tabla.current.getColumns().forEach(c => {
            if (c.getField() === F.current['SC']) return;
            criterio(c) ? c.show() : c.hide();
        });
        leerColumnasTabla();
    };

    const toggleColumna = field => {
        const c = tabla.current?.getColumn(field);
        if (!c) return;
        c.isVisible() ? c.hide() : c.show();
        leerColumnasTabla();
    };

    const onExcel = async () => {
        if (!tabla.current || exportando) return;
        setExportando(true);
        try { await exportarExcel(tabla.current, columnas.current); }
        catch (err) { console.error(err); alert('No se pudo exportar a Excel.'); }
        finally { if (montado.current) setExportando(false); }
    };

    // ── Vistas guardadas ──
    const actualizarVistas = mv => {
        const v = { vistas: mv.vistas || {}, inicial: mv.inicial || null };
        vistasRef.current = v;
        setMisVistas(v);
    };

    const vistaDefecto = () => ({
        columnas: columnas.current.map(c => c.nombre).filter(n => !OCULTAS_DEFECTO.has(n)),
        filtros: [], orden: [], rapidos: [], busqueda: '', agrupar: '',
    });

    const capturarVista = () => {
        const t = tabla.current;
        return {
            columnas: t.getColumns().filter(c => c.isVisible()).map(c => nombreDeField(c.getField())),
            filtros: t.getHeaderFilters().map(f => ({ col: nombreDeField(f.field), valor: f.value })),
            orden: t.getSorters().map(s => ({ col: nombreDeField(s.field), dir: s.dir })),
            rapidos: [...filtros.current.rapidos],
            busqueda: filtros.current.busqueda,
            agrupar,
        };
    };

    const onElegirVista = n => {
        setVistaSel(n);
        if (!tabla.current || !n) return;
        if (n === '__defecto') return aplicarVista(vistaDefecto());
        if (tieneVista(n)) aplicarVista(vistasRef.current.vistas[n]);
    };

    const rutaVista = n => `/circuito-compras/vistas/${encodeURIComponent(n)}`;

    const guardarVista = async () => {
        if (!tabla.current) return;
        const actual = tieneVista(vistaSel) ? vistaSel : '';
        const nombre = (prompt('Nombre de la vista (se guarda con tu usuario):', actual) || '').trim().slice(0, 60);
        if (!nombre) return;
        if (tieneVista(nombre) && nombre !== actual && !window.confirm(`Ya tenés una vista "${nombre}". ¿Reemplazarla?`)) return;
        const { ok, data } = await api('put', rutaVista(nombre), capturarVista());
        if (!ok) return alert(data.error || 'No se pudo guardar la vista.');
        actualizarVistas(data);
        setVistaSel(nombre);
    };

    const borrarVista = async () => {
        const n = vistaSel;
        if (!tieneVista(n) || !window.confirm(`¿Borrar la vista "${n}"?`)) return;
        const { ok, data } = await api('delete', rutaVista(n));
        if (!ok) return alert(data.error || 'No se pudo borrar la vista.');
        actualizarVistas(data);
        setVistaSel('');
    };

    const toggleInicial = async () => {
        const n = vistaSel;
        if (!tieneVista(n)) return;
        const nueva = misVistas.inicial === n ? null : n;
        const { ok, data } = await api('put', '/circuito-compras/vistas-inicial', { nombre: nueva });
        if (!ok) return alert(data.error || 'No se pudo cambiar la vista inicial.');
        actualizarVistas(data);
    };

    // ── Render ──
    const act = textoActualizado(actualizado?.iso);
    const proxima = actualizado?.proxima ? new Date(actualizado.proxima).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : null;
    const vistaGuardada = tieneVista(vistaSel);
    const esInicial = vistaGuardada && misVistas.inicial === vistaSel;
    const agrupables = AGRUPABLES.filter(n => F.current[n]);
    const nombresVistas = Object.keys(misVistas.vistas).sort((a, b) => a.localeCompare(b, 'es'));

    return (
        <div className="cc-circuito">
            <div className="cc-hdr">
                <div className="seccion cc-seccion">
                    <i className="material-symbols-outlined seccion-icon">card_travel</i>
                    <p className="seccion-titulo">CIRCUITO COMPRAS</p>
                </div>
                {alcance && <span className="cc-chip" title="Qué solicitudes podés ver (permisos del ERP)">{alcance}</span>}
                <span className="cc-espacio" />
                {act && (
                    <span className={`cc-actualizado${act.viejo ? ' cc-viejo' : ''}`} title={proxima ? `Próxima actualización automática: ${proxima}` : ''}>
                        Actualizado <b>{act.cuando}</b> ({act.hace})
                    </span>
                )}
            </div>

            <div className="cc-toolbar">
                <input className="cc-buscar" type="search" placeholder="Buscar en todas las columnas…"
                    title="Busca el texto en cualquier columna" value={busqueda} onChange={onBuscar} />
                <div className="cc-rapidos" role="group" aria-label="Filtros rápidos">
                    {RAPIDOS.map(r => (
                        <button key={r.clave} type="button" title={r.ayuda} aria-pressed={rapidos.has(r.clave)}
                            onClick={() => toggleRapido(r.clave)}>{r.texto}</button>
                    ))}
                </div>
                <span className="cc-sep" />
                <label>Agrupar
                    <select value={agrupar} onChange={e => cambiarAgrupar(e.target.value)}>
                        <option value="">(no)</option>
                        {agrupables.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                </label>
                <label>Vista
                    <select value={vistaSel} onChange={e => onElegirVista(e.target.value)}>
                        <option value="">—</option>
                        <option value="__defecto">Predeterminada</option>
                        {nombresVistas.map(n => <option key={n} value={n}>{n}{misVistas.inicial === n ? ' ★' : ''}</option>)}
                    </select>
                </label>
                <button type="button" onClick={guardarVista}
                    title="Guarda filtros, orden, columnas y agrupado con tu usuario (las ves desde cualquier PC)">Guardar vista</button>
                {vistaGuardada && (
                    <button type="button" className="cc-btn-inicial" aria-pressed={esInicial} onClick={toggleInicial}
                        title={esInicial ? 'La solapa abre con esta vista. Click para dejar de usarla al abrir.' : 'Abrir siempre la solapa con esta vista'}>
                        {esInicial ? '★ Al abrir' : '☆ Al abrir'}
                    </button>
                )}
                {vistaGuardada && <button type="button" onClick={borrarVista} title="Borra la vista seleccionada">Borrar</button>}
                <span className="cc-espacio" />
                <div className="cc-desplegable" ref={panelRef}>
                    <button type="button" onClick={() => setPanelColumnas(p => !p)}>Columnas ▾</button>
                    {panelColumnas && (
                        <div className="cc-panel">
                            <div className="cc-panel-acciones">
                                <button type="button" className="cc-btn-chico" onClick={() => mostrarColumnas(() => true)}>Todas</button>
                                <button type="button" className="cc-btn-chico" onClick={() => mostrarColumnas(() => false)}>Ninguna</button>
                                <button type="button" className="cc-btn-chico"
                                    onClick={() => mostrarColumnas(c => !OCULTAS_DEFECTO.has(nombreDeField(c.getField())))}>Por defecto</button>
                            </div>
                            {columnasTabla.map(c => (
                                <label key={c.field}>
                                    <input type="checkbox" checked={c.visible} disabled={c.field === F.current['SC']}
                                        onChange={() => toggleColumna(c.field)} />
                                    {c.titulo}
                                </label>
                            ))}
                        </div>
                    )}
                </div>
                <button type="button" onClick={limpiar}>Limpiar filtros</button>
                <button type="button" className="cc-btn-primario" onClick={onExcel} disabled={exportando}>
                    {exportando ? 'Exportando…' : 'Exportar Excel'}
                </button>
            </div>

            {mensaje && <div className={`cc-mensaje${mensaje.tipo === 'info' ? ' cc-info' : ''}`}>{mensaje.texto}</div>}
            <div className="cc-tabla" ref={divTabla} />

            <div className="cc-estado">
                <span>{contador}</span>
                <span className="cc-espacio" />
                <span className="cc-aviso">{aviso}</span>
                {actualizado && <span>Datos del ERP: {fmtHora(actualizado.iso)}</span>}
                <span className="cc-leyenda"><i className="cc-ley-urgente" /> urgente <i className="cc-ley-vencida" /> necesidad vencida sin recepción</span>
            </div>
        </div>
    );
}

export default CircuitoCompras;
