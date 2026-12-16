import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import axios from "axios";
import { useParams } from "react-router-dom";
import Pregunta from "./Pregunta";
import './Evaluacion.css';

// datetime-local necesita "YYYY-MM-DDTHH:mm" en hora local
const aFechaHoraLocal = (valor) => {
    if (!valor) return '';
    const fecha = new Date(valor);
    if (isNaN(fecha)) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}T${pad(fecha.getHours())}:${pad(fecha.getMinutes())}`;
}

// Modo carga: /evaluacion-desempenio/:id/:usuario
// Modo edición (solo Sistemas, hasta fin de ciclo): /editar-evaluacion-desempenio/:registro
function Evaluacion(){

    let navigate = useNavigate()
    let { id, usuario, registro } = useParams();
    const modoEdicion = !!registro;

    const [preguntas, setPreguntas] = useState([])
    const [info, setInfo] = useState({})
    const [autoEval, setAutoEval] = useState(false)
    const [usuarioEvaluar, setUsuarioEvaluar] = useState(usuario || '')
    const [fechaFin, setFechaFin] = useState(null)
    const [respuestas, setRespuestas] = useState({})      // { [preguntaId]: respuestaId }
    const [observaciones, setObservaciones] = useState({}) // { [preguntaId]: texto }
    const [feedbackFecha, setFeedbackFecha] = useState('')
    const [faltantes, setFaltantes] = useState([])         // ids de preguntas sin nivel
    const [obsLargas, setObsLargas] = useState([])         // ids de preguntas con observación demasiado larga
    const [largoMaximo, setLargoMaximo] = useState(null)   // largo máximo de cada observación (null = sin límite)
    const [errorFecha, setErrorFecha] = useState(false)
    const [mensajeError, setMensajeError] = useState('')
    const [errorCarga, setErrorCarga] = useState('')
    const [enviando, setEnviando] = useState(false)
    const [enviada, setEnviada] = useState(false)

    const mostrarPregunta = (event) => {
        setInfo(event);
    }

    const getCuestionarios = async () => {
        try {
            const token = localStorage.getItem('token');
            const response = await fetch(process.env.REACT_APP_BASE_URL+"/evaluacion-desempenio-det",{
                headers: {
                    Authorization: token,
                    Cuestionario: id,
                    Usuario: usuario
                }
            })
            const jsonData = await response.json();
            setPreguntas(jsonData[0] ? jsonData[0].preguntas : []);
            setAutoEval(jsonData[0] ? jsonData[0].autoevaluacion : false);
            setLargoMaximo(jsonData[0] ? (jsonData[0].largoMaximoObservacion || null) : null);
        } catch (err) {
            console.log(err.message)
        }
    }

    const getEvaluacionEdicion = async () => {
        try {
            const token = localStorage.getItem('token');
            const response = await fetch(process.env.REACT_APP_BASE_URL+"/evaluacion-desempenio-edicion",{
                headers: {
                    Authorization: token,
                    Registro: registro
                }
            })
            const jsonData = await response.json();
            if (!response.ok) {
                setErrorCarga(jsonData.error || 'No se pudo cargar la evaluación');
                return;
            }
            const resp = {};
            const obs = {};
            jsonData.respuestas.forEach(r => {
                resp[r.pregunta_id] = String(r.respuesta_id);
                obs[r.pregunta_id] = r.feedback || '';
            });
            setPreguntas(jsonData.preguntas);
            setAutoEval(jsonData.registro.autoevaluacion);
            setUsuarioEvaluar(jsonData.registro.usuario_evaluar);
            setFechaFin(jsonData.registro.fechaFin);
            setFeedbackFecha(aFechaHoraLocal(jsonData.registro.fechaFeedback));
            setRespuestas(resp);
            setObservaciones(obs);
            setLargoMaximo(jsonData.largoMaximoObservacion || null);
        } catch (err) {
            console.log(err.message)
            setErrorCarga('No se pudo cargar la evaluación');
        }
    }

    const cambiarRespuesta = (preguntaId, respuestaId) => {
        setRespuestas(prev => ({ ...prev, [preguntaId]: respuestaId }));
        setFaltantes(prev => prev.filter(p => p !== preguntaId));
    }

    const cambiarObservacion = (preguntaId, texto) => {
        setObservaciones(prev => ({ ...prev, [preguntaId]: texto }));
        if (!largoMaximo || texto.length <= largoMaximo) {
            setObsLargas(prev => prev.filter(p => p !== preguntaId));
        }
    }

    const irAPregunta = (preguntaId) => {
        const elemento = document.getElementById("pregunta-" + preguntaId);
        if (elemento) elemento.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    const mostrarErrores = (idsFaltantes, faltaFecha, idsLargas = [], maximo = largoMaximo) => {
        setFaltantes(idsFaltantes);
        setErrorFecha(faltaFecha);
        setObsLargas(idsLargas);
        const partes = [];
        if (idsFaltantes.length > 0) {
            partes.push(idsFaltantes.length === 1
                ? 'Falta cargar el nivel de 1 pregunta.'
                : `Falta cargar el nivel de ${idsFaltantes.length} preguntas.`);
        }
        if (faltaFecha) {
            partes.push('Falta definir la fecha de la reunión de feedback.');
        }
        if (idsLargas.length > 0) {
            partes.push(idsLargas.length === 1
                ? `Hay 1 observación que supera el máximo de ${maximo} caracteres.`
                : `Hay ${idsLargas.length} observaciones que superan el máximo de ${maximo} caracteres.`);
        }
        setMensajeError(partes.join(' '));
        const primera = idsFaltantes[0] || idsLargas[0];
        if (primera) irAPregunta(primera);
    }

    const enviarFormulario = async () => {
        const idsFaltantes = preguntas.filter(p => !respuestas[p.id]).map(p => p.id);
        const faltaFecha = !autoEval && !feedbackFecha;
        const idsLargas = largoMaximo
            ? preguntas.filter(p => (observaciones[p.id] || '').length > largoMaximo).map(p => p.id)
            : [];
        if (idsFaltantes.length > 0 || faltaFecha || idsLargas.length > 0) {
            mostrarErrores(idsFaltantes, faltaFecha, idsLargas);
            return;
        }

        const json = {
            'feedbackFecha': autoEval ? '' : feedbackFecha,
            'respuestas': preguntas.map(p => ({
                "preguntaId": p.id,
                "respuestaId": respuestas[p.id],
                "feedback": observaciones[p.id] || '',
            }))
        }

        setEnviando(true);
        setMensajeError('');
        try {
            const token = localStorage.getItem('token');
            const headers = modoEdicion
                ? { Authorization: token, Registro: registro, 'Content-Type': 'application/json' }
                : { Authorization: token, Cuestionario: id, Usuario: usuario, 'Content-Type': 'application/json' };
            const response = await fetch(process.env.REACT_APP_BASE_URL + (modoEdicion ? '/editar-evaluacion' : '/enviar-evaluacion'), {
                method: modoEdicion ? 'PUT' : 'POST',
                headers,
                body: JSON.stringify(json)
            });
            if (!response.ok) {
                let data = {};
                try { data = await response.json(); } catch (e) {}
                if (data.largoMaximo) setLargoMaximo(data.largoMaximo);
                if (data.faltantes || data.faltaFechaFeedback || data.observacionesLargas) {
                    mostrarErrores(
                        (data.faltantes || []).map(f => f.id),
                        !!data.faltaFechaFeedback,
                        (data.observacionesLargas || []).map(f => f.id),
                        data.largoMaximo || largoMaximo
                    );
                } else {
                    setMensajeError(data.error || 'No se pudo guardar la evaluación. Intentá nuevamente.');
                }
                return;
            }
            setEnviada(true);
        } catch (err) {
            console.log(err)
            setMensajeError('No se pudo guardar la evaluación. Intentá nuevamente.');
        } finally {
            setEnviando(false);
        }
    }

    useEffect(() => {
        if (modoEdicion) {
            getEvaluacionEdicion();
            return;
        }
        const token = localStorage.getItem('token');
        axios.get(process.env.REACT_APP_BASE_URL+"/validar-eval", {
        headers: {
            Authorization: token,
            Cuestionario: id,
            Usuario: usuario
        }
        }).then(res => {}).catch(err => {
            navigate('/')
        })
        getCuestionarios();
      }, []);

    const cantRespondidas = preguntas.filter(p => respuestas[p.id]).length;
    const porcentajeProgreso = preguntas.length > 0 ? (cantRespondidas / preguntas.length) * 100 : 0;

    if (errorCarga) {
        return(
            <div className="container">
                <div className="seccion">
                    <i className="material-symbols-outlined seccion-icon">edit_square</i>
                    <p className="seccion-titulo">EDITAR EVALUACION</p>
                </div>
                <div className="evaluacion-error evaluacion-error-carga">
                    <i className="material-symbols-outlined">error</i>
                    <p>{errorCarga}</p>
                </div>
            </div>
        );
    }

    return(
    <div className="container">
        <div className="seccion">
            <i className="material-symbols-outlined seccion-icon">edit_square</i>
            <p className="seccion-titulo">
                {modoEdicion ? "EDITAR EVALUACION, EVALUADO: " : "EVALUACION, A EVALUAR: "}{usuarioEvaluar}
                {modoEdicion && fechaFin
                    ? " (editable hasta el " + new Date(String(fechaFin).substring(0, 10)).toLocaleDateString('es-ES', {timeZone: 'UTC'}) + ")"
                    : ""}
            </p>
        </div>
        <div className={enviada ? "display-evaluacion hide" : "display-evaluacion show"} id='display-evaluacion'>
            <div className="formulario">
                <div className="formulario-lateral"></div>
                <div className="formulario-container">
                    <div className="progress-bar">
                        <div className="progress" id='progress' style={{ width: porcentajeProgreso + "%" }}></div>
                    </div>
                    <div className="evaluacion">
                        {
                            preguntas.map(pre => (
                                <Pregunta
                                    key={pre.id}
                                    value={pre}
                                    respuestaId={respuestas[pre.id]}
                                    feedback={observaciones[pre.id]}
                                    error={faltantes.includes(pre.id)}
                                    errorObservacion={obsLargas.includes(pre.id)}
                                    largoMaximo={largoMaximo}
                                    onSeleccionarPregunta={mostrarPregunta}
                                    onCambiarRespuesta={cambiarRespuesta}
                                    onCambiarFeedback={cambiarObservacion}
                                />
                            ))
                        }
                    </div>
                    {
                        !autoEval
                        ?<div className={errorFecha ? "feedback feedback-error" : "feedback"}>
                            <div className="feedback-titulo">Definir reunion de feedback</div>
                            <input
                                type="datetime-local"
                                className="feedback-fecha"
                                id="feedback-fecha"
                                value={feedbackFecha}
                                onChange={(e) => { setFeedbackFecha(e.target.value); if (e.target.value) setErrorFecha(false); }}
                            />
                        </div>
                        :<></>
                    }
                    {
                        mensajeError
                        ? <div className="evaluacion-error" role="alert">
                            <i className="material-symbols-outlined">error</i>
                            <div>
                                <p>{mensajeError}</p>
                                {faltantes.length > 0 || obsLargas.length > 0
                                    ? <ul className="evaluacion-error-lista">
                                        {preguntas.filter(p => faltantes.includes(p.id) || obsLargas.includes(p.id)).map(p => (
                                            <li key={p.id} onClick={() => irAPregunta(p.id)}>{p.pregunta}</li>
                                        ))}
                                    </ul>
                                    : null}
                            </div>
                        </div>
                        : null
                    }
                    <div>
                        <button className="boton-enviar" onClick={enviarFormulario} disabled={enviando}>
                            {enviando ? "GUARDANDO..." : (modoEdicion ? "GUARDAR CAMBIOS" : "ENVIAR")}
                        </button>
                    </div>
                </div>
            </div>
            <div className="eval-detalle">
                    <div className="eval-detalle-pregunta">
                        <div className="eval-detalle-pregunta-titulo">{info.pregunta}</div>
                        <div className="eval-detalle-pregunta-contenido" dangerouslySetInnerHTML={{
                            __html:info.detalle?info.detalle.replace(/\*(.*?)\*/g, '<strong>$1</strong>') :""
                        }}></div>
                    </div>
                    <div className="eval-detalle-niveles">
                    {
                        (info.niveles || []).map(nivel => (
                        <div className="eval-detalle-nivel" key={nivel.id}>
                            <div className="eval-detalle-nivel-titulo">{nivel.respuesta}</div>
                            <div className="eval-detalle-nivel-contenido" dangerouslySetInnerHTML={{
                                __html:nivel.detalle?nivel.detalle.replace(/\*(.*?)\*/g, '<strong>$1</strong>'):""
                            }}></div>
                        </div>
                        ))
                    }
                    </div>
            </div>
        </div>
        <div className={enviada ? "evaluacion-conf show" : "evaluacion-conf hide"} id='evaluacion-conf'>
            <p className="evaluacion-texto">{modoEdicion ? "EVALUACION ACTUALIZADA" : "EVALUACION ENVIADA, GRACIAS!"}</p>
            <div className="check">
                <svg xmlns="http://www.w3.org/2000/svg" className="svg-success" viewBox="0 0 24 24">
                    <g strokeLinecap="round" strokeLinejoin="round" strokeMiterlimit="10">
                    <circle className="success-circle-outline" cx="12" cy="12" r="11.5"/>
                    <circle className="success-circle-fill" cx="12" cy="12" r="11.5"/>
                    <polyline className="success-tick" points="17,8.5 9.5,15.5 7,13"/>
                    </g>
                </svg>
            </div>
            {modoEdicion
                ? <a href={'/respuestas-evaluacion-desempenio/' + registro} className="boton-inicio">VOLVER A LA EVALUACION</a>
                : <a href='/evaluaciones-desempenio' className="boton-inicio">VOLVER A LAS EVALUACIONES</a>}
        </div>
    </div>
    );
}

export default Evaluacion;
