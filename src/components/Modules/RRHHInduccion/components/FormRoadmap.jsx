import axios from 'axios';
import { useState } from 'react';
import { TIPOS_INDUCCION, PLANTAS, ENCUESTA_1MES_URL } from '../constants';
import { calcularProgreso, sumarDias, fmtFecha } from '../utils';
import InduccionConfig from './InduccionConfig';
import InfoUtil from './InfoUtil';
import ProgresoInduccion from './ProgresoInduccion';
import RoadmapTimeline from './RoadmapTimeline';
import SelectorEmpleado from './SelectorEmpleado';

let contadorClaves = 0;
const nuevaClave = () => `nuevo-${++contadorClaves}`;

function itemDesdeCatalogo(c) {
    return {
        key: nuevaClave(),
        catalogo_id: c.id,
        nombre: c.nombre,
        fecha: '',
        horario: '',
        duracion_min: c.duracion_min,
        ubicacion: '',
        facilitador: '',
        material_url: c.material_url || '',
        evaluacion_tipo: c.evaluacion_tipo || '',
        observaciones: '',
        completada: false,
    };
}

function itemDesdeRoadmap(i) {
    return { ...i, key: i.id };
}

// Alta (a partir de un empleado seleccionado) y edición de un roadmap.
// Secciones: 1. Datos del colaborador, 2. Tipo, 3. Inducciones, 4. Información útil.
function FormRoadmap({ empleado, roadmap, catalogo, guardando, teamsHabilitado, onGuardar, onCancelar }) {
    const generales = catalogo.filter(c => c.categoria === 'general');
    const especificas = catalogo.filter(c => c.categoria === 'especifica');
    const categoriaPorId = Object.fromEntries(catalogo.map(c => [c.id, c.categoria]));

    const [datos, setDatos] = useState(() => roadmap ? {
        nombre: roadmap.nombre_snapshot,
        legajo: roadmap.legajo_snapshot,
        puesto: roadmap.puesto_snapshot,
        sector: roadmap.sector || '',
        planta: roadmap.planta || PLANTAS[0],
        fecha_ingreso: roadmap.fecha_ingreso || '',
        jefe_directo: roadmap.jefe_directo || '',
        tutor_rrhh: roadmap.tutor_rrhh || '',
    } : {
        nombre: empleado.nombre,
        legajo: empleado.legajo,
        puesto: empleado.puesto,
        sector: empleado.sector || '',
        planta: PLANTAS[0],
        fecha_ingreso: empleado.fecha_ingreso || '',
        jefe_directo: empleado.jefe_directo || '',
        tutor_rrhh: '',
    });
    const [tipo, setTipo] = useState(roadmap ? roadmap.tipo : 'estandar');
    // Un roadmap nuevo arranca sin inducciones: RRHH agrega las que correspondan.
    const [items, setItems] = useState(() => roadmap ? roadmap.items.map(itemDesdeRoadmap) : []);
    const [infoUtil, setInfoUtil] = useState(roadmap ? roadmap.info_util : {});
    const [agregarId, setAgregarId] = useState('');
    const [nombreNueva, setNombreNueva] = useState('');
    const [arrastrable, setArrastrable] = useState(null);
    const [arrastrando, setArrastrando] = useState(null);

    const yaPublicado = roadmap && roadmap.estado !== 'borrador';
    const setDato = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value });

    // Provisorio: la persona todavía no está en la tabla empleado. Se edita el nombre a mano y
    // solo se puede guardar como borrador hasta asignarle un empleado.
    const provisorio = roadmap ? !roadmap.empleado_id : !empleado.id;
    const [empleadoAsignado, setEmpleadoAsignado] = useState(null);
    const [errorAsignacion, setErrorAsignacion] = useState(null);
    const sinEmpleado = provisorio && !empleadoAsignado;

    const asignarEmpleado = async (seleccionado) => {
        setErrorAsignacion(null);
        try {
            const response = await axios.get(`${process.env.REACT_APP_BASE_URL}/induccion/empleados/${seleccionado.id}/datos`,
                { headers: { Authorization: localStorage.getItem('token') } });
            const e = response.data.empleado;
            setEmpleadoAsignado(e);
            // Toma los datos del empleado; los que RRHH ya completó a mano se conservan.
            setDatos({
                ...datos,
                nombre: e.nombre,
                legajo: e.legajo,
                puesto: e.puesto,
                sector: datos.sector || e.sector || '',
                fecha_ingreso: datos.fecha_ingreso || e.fecha_ingreso || '',
                jefe_directo: datos.jefe_directo || e.jefe_directo || '',
            });
        } catch (err) {
            console.log(err);
            setErrorAsignacion('No se pudieron obtener los datos del empleado');
        }
    };

    const quitarAsignacion = () => {
        setEmpleadoAsignado(null);
        setDatos({ ...datos, nombre: roadmap ? roadmap.nombre_snapshot : empleado.nombre, legajo: '',
                   puesto: roadmap ? (roadmap.puesto_snapshot || '') : '' });
    };

    const cambiarTipo = (nuevoTipo) => {
        setTipo(nuevoTipo);
        // Al volver a Estándar se quitan las inducciones específicas del catálogo.
        if (nuevoTipo === 'estandar') {
            setItems(items.filter(i => categoriaPorId[i.catalogo_id] !== 'especifica'));
        }
    };

    const actualizarItem = (index, item) => setItems(items.map((i, idx) => idx === index ? item : i));
    const quitarItem = (index) => setItems(items.filter((_, idx) => idx !== index));
    const moverItem = (desde, hasta) => {
        if (hasta < 0 || hasta >= items.length || desde === hasta) return;
        const copia = [...items];
        const [movido] = copia.splice(desde, 1);
        copia.splice(hasta, 0, movido);
        setItems(copia);
    };

    const disponibles = [...generales, ...(tipo === 'jefatura' ? especificas : [])]
        .filter(c => !items.some(i => i.catalogo_id === c.id));

    const agregarDesdeCatalogo = () => {
        const c = catalogo.find(x => x.id === agregarId);
        if (!c) return;
        setItems([...items, itemDesdeCatalogo(c)]);
        setAgregarId('');
    };

    const agregarPersonalizada = () => {
        const nombre = nombreNueva.trim();
        if (!nombre) return;
        setItems([...items, itemDesdeCatalogo({ id: null, nombre, duracion_min: 30, evaluacion_tipo: null })]);
        setNombreNueva('');
    };

    const guardar = (estado) => {
        const payload = {
            empleado_id: empleadoAsignado ? empleadoAsignado.id : (roadmap ? roadmap.empleado_id : empleado.id),
            nombre_provisorio: sinEmpleado ? datos.nombre : undefined,
            puesto_provisorio: sinEmpleado ? datos.puesto : undefined,
            tipo,
            sector: datos.sector,
            planta: datos.planta,
            fecha_ingreso: datos.fecha_ingreso || null,
            jefe_directo: datos.jefe_directo,
            tutor_rrhh: datos.tutor_rrhh,
            info_util: infoUtil,
            estado,
            items: items.map(({ key, ...resto }) => resto),
        };
        onGuardar(payload);
    };

    const progreso = calcularProgreso(items, roadmap && roadmap.encuesta_completada);
    // Vista previa: la fecha de habilitación se recalcula con la fecha de ingreso del formulario.
    const encuesta1Mes = roadmap ? roadmap.encuesta_1mes : { estado: 'no_corresponde' };
    const encuesta1MesPreview = { ...encuesta1Mes, disponible_desde: sumarDias(datos.fecha_ingreso, 30) };

    const faltanFechas = items.some(i => !i.fecha || !i.horario);

    return (
        <div className="ri-form">
            <ProgresoInduccion progreso={progreso} estado={roadmap ? roadmap.estado : 'borrador'} />

            <section className="ri-card">
                <div className="ri-card-titulo">1. Datos del colaborador</div>
                {provisorio && (
                    <div className="ri-provisorio">
                        {empleadoAsignado ? (
                            <>
                                <div className="ri-provisorio-texto">
                                    <strong>Empleado asignado.</strong> Al guardar, el roadmap queda vinculado a este empleado y ya se puede publicar.
                                </div>
                                <button type="button" className="ri-boton" onClick={quitarAsignacion}>Quitar asignación</button>
                            </>
                        ) : (
                            <>
                                <div className="ri-provisorio-texto">
                                    <strong>Roadmap provisorio:</strong> la persona todavía no está cargada en el sistema. Se puede guardar
                                    como borrador (y reservar salas); para publicarlo, asignale el empleado cuando esté dado de alta.
                                </div>
                                <div className="ri-provisorio-asignar">
                                    <label className="ri-label">Asignar empleado</label>
                                    <SelectorEmpleado value="" onChange={() => {}} onSeleccionar={asignarEmpleado}
                                                      placeholder="Buscar por nombre o legajo..." />
                                    {errorAsignacion && <div className="ri-nota ri-texto-alerta">{errorAsignacion}</div>}
                                </div>
                            </>
                        )}
                    </div>
                )}
                <div className="ri-grid">
                    <div>
                        <label className="ri-label">Nombre y apellido</label>
                        <input className="ri-input" value={datos.nombre || ''} readOnly={!sinEmpleado}
                               placeholder="Nombre y apellido" onChange={setDato('nombre')} />
                    </div>
                    <div>
                        <label className="ri-label">Legajo</label>
                        <input className="ri-input" value={sinEmpleado ? 'Sin legajo (provisorio)' : (datos.legajo || '')} readOnly />
                    </div>
                    <div>
                        <label className="ri-label">Puesto</label>
                        <input className="ri-input" value={datos.puesto || ''} readOnly={!sinEmpleado}
                               placeholder={sinEmpleado ? 'Completar' : ''} onChange={setDato('puesto')} />
                    </div>
                    <div>
                        <label className="ri-label">Sector</label>
                        <input className="ri-input" placeholder="Completar" value={datos.sector} onChange={setDato('sector')} />
                    </div>
                    <div>
                        <label className="ri-label">Planta</label>
                        <select className="ri-input" value={datos.planta} onChange={setDato('planta')}>
                            {PLANTAS.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="ri-label">Fecha de ingreso</label>
                        <input className="ri-input" type="date" value={datos.fecha_ingreso} onChange={setDato('fecha_ingreso')} />
                    </div>
                    <div>
                        <label className="ri-label">Jefe directo</label>
                        <input className="ri-input" value={datos.jefe_directo} onChange={setDato('jefe_directo')} />
                    </div>
                    <div>
                        <label className="ri-label">Tutor RRHH</label>
                        <input className="ri-input" placeholder="Nombre del tutor" value={datos.tutor_rrhh} onChange={setDato('tutor_rrhh')} />
                    </div>
                </div>
            </section>

            <section className="ri-card">
                <div className="ri-card-titulo">2. Tipo de inducción</div>
                <div className="ri-tipos">
                    {TIPOS_INDUCCION.map(t => (
                        <label key={t.value} className={`ri-tipo ${tipo === t.value ? 'active' : ''}`}>
                            <input type="radio" name="tipo-induccion" checked={tipo === t.value} onChange={() => cambiarTipo(t.value)} />
                            <strong>{t.label}</strong>
                            <small>{t.descripcion}</small>
                        </label>
                    ))}
                </div>
                <div className="ri-info">
                    El tipo define qué inducciones del catálogo se pueden agregar (las específicas son solo para Jefatura).
                </div>
            </section>

            <section className="ri-card">
                <div className="ri-card-titulo">3. Configurar inducciones</div>

                {items.length === 0 && (
                    <div className="ri-vacio">Todavía no hay inducciones. Agregalas desde el catálogo o creá una nueva.</div>
                )}

                {items.map((item, index) => (
                    <InduccionConfig
                        key={item.key}
                        item={item}
                        index={index}
                        teamsHabilitado={teamsHabilitado}
                        esPrimera={index === 0}
                        esUltima={index === items.length - 1}
                        onChange={(nuevo) => actualizarItem(index, nuevo)}
                        onQuitar={() => quitarItem(index)}
                        onSubir={() => moverItem(index, index - 1)}
                        onBajar={() => moverItem(index, index + 1)}
                        onAgarrar={() => setArrastrable(item.key)}
                        drag={{
                            draggable: arrastrable === item.key,
                            onDragStart: () => setArrastrando(index),
                            onDragOver: (e) => e.preventDefault(),
                            onDrop: (e) => { e.preventDefault(); if (arrastrando !== null) moverItem(arrastrando, index); },
                            onDragEnd: () => { setArrastrando(null); setArrastrable(null); },
                            onMouseUp: () => setArrastrable(null),
                        }}
                    />
                ))}

                <div className="ri-agregar">
                    <div className="ri-agregar-fila">
                        <select className="ri-input" value={agregarId} onChange={(e) => setAgregarId(e.target.value)}>
                            <option value="">Agregar desde el catálogo...</option>
                            {disponibles.map(c => (
                                <option key={c.id} value={c.id}>
                                    {c.nombre}{c.categoria === 'especifica' ? ' (específica)' : ''}
                                </option>
                            ))}
                        </select>
                        <button type="button" className="ri-boton-secundario" disabled={!agregarId} onClick={agregarDesdeCatalogo}>＋ Agregar</button>
                    </div>
                    <div className="ri-agregar-fila">
                        <input className="ri-input" placeholder="Nombre de una nueva inducción" value={nombreNueva}
                               onChange={(e) => setNombreNueva(e.target.value)}
                               onKeyDown={(e) => { if (e.key === 'Enter') agregarPersonalizada(); }} />
                        <button type="button" className="ri-boton-secundario" disabled={!nombreNueva.trim()} onClick={agregarPersonalizada}>＋ Agregar inducción</button>
                    </div>
                </div>

                <div className="ri-info">
                    Podés modificar el orden, fecha, horario, ubicación y facilitador. También podés quitar inducciones o agregar otras según corresponda.
                    {teamsHabilitado && (
                        <> Al guardar (también como borrador), cada inducción con fecha y horario agenda una reunión de Teams para RRHH (el colaborador no se invita).
                        Si elegís una sala libre se reserva; si se ocupa antes de guardar, la reunión queda solo por Teams.</>
                    )}
                </div>

                <div className="ri-encuesta-card">
                    <div className="ri-encuesta-icono">✓</div>
                    <div>
                        <div className="ri-encuesta-titulo">Encuesta de satisfacción</div>
                        <div className="ri-encuesta-texto">Se incorpora automáticamente al final del recorrido y deberá ser completada por el colaborador para finalizar el proceso.</div>
                        <div className="ri-encuesta-estado">Estado: <strong>{roadmap && roadmap.encuesta_completada ? 'Completada' : 'Pendiente'}</strong></div>
                    </div>
                </div>

                <div className="ri-encuesta-card">
                    <div className="ri-encuesta-icono"><i className="material-symbols-outlined">calendar_month</i></div>
                    <div>
                        <div className="ri-encuesta-titulo">Encuesta de 1.er mes</div>
                        <div className="ri-encuesta-texto">
                            Se habilita automáticamente a los 30 días del ingreso
                            {encuesta1MesPreview.disponible_desde && <> (desde el <strong>{fmtFecha(encuesta1MesPreview.disponible_desde)}</strong>)</>}.
                            El colaborador la responde en <a href={ENCUESTA_1MES_URL} target="_blank" rel="noreferrer">Forms</a> desde su Perfil.
                        </div>
                        <div className="ri-encuesta-estado">Estado: <strong>{encuesta1Mes.estado === 'completada' ? 'Completada' : 'Pendiente'}</strong></div>
                    </div>
                </div>

                <div className="ri-card-titulo ri-mt">Vista previa del roadmap</div>
                {items.length === 0
                    ? <div className="ri-vacio">Agregá al menos una inducción.</div>
                    : <RoadmapTimeline items={items.map((i, idx) => ({ ...i, id: i.key, orden: idx + 1 }))}
                                       encuestaCompletada={roadmap && roadmap.encuesta_completada}
                                       encuestaFecha={roadmap && roadmap.encuesta_fecha}
                                       encuesta1Mes={encuesta1MesPreview} />}

                <div className="ri-card-titulo ri-mt">4. Información útil</div>
                <InfoUtil infoUtil={infoUtil} onChange={setInfoUtil} />

                {faltanFechas && (
                    <div className="ri-alerta">Para publicar, todas las inducciones deben tener fecha y horario.</div>
                )}
                {sinEmpleado && (
                    <div className="ri-alerta">Para publicar, asigná un empleado cargado en el sistema (sección 1).</div>
                )}

                <div className="ri-acciones">
                    <button type="button" className="ri-boton" disabled={guardando} onClick={onCancelar}>Cancelar</button>
                    {!yaPublicado && (
                        <button type="button" className="ri-boton" disabled={guardando || items.length === 0 || (sinEmpleado && !(datos.nombre || '').trim())}
                                onClick={() => guardar('borrador')}>
                            Guardar borrador
                        </button>
                    )}
                    <button type="button" className="ri-boton-primario" disabled={guardando || items.length === 0 || faltanFechas || sinEmpleado}
                            onClick={() => guardar('publicado')}>
                        {yaPublicado ? 'Guardar cambios' : 'Publicar checklist'}
                    </button>
                </div>
            </section>
        </div>
    );
}

export default FormRoadmap;
