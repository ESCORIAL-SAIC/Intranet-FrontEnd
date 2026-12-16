function Pregunta({value, respuestaId, feedback, error, onSeleccionarPregunta, onCambiarRespuesta, onCambiarFeedback}){

    const completa = !!respuestaId

    const handleRespuesta = () =>{
        onSeleccionarPregunta({
            "niveles": value.respuestas,
            "pregunta": value.pregunta,
            "detalle": value.detalle
        });
    }

    return(
        <div className={error ? "pregunta pregunta-error" : "pregunta"} id={"pregunta-" + value.id}>
            <div className='pregunta-container'>
                <div className='pregunta-completa'><i className={
                    completa
                    ? "material-symbols-outlined pregunta-check show"
                    : "material-symbols-outlined pregunta-check hide"
                }>check</i></div>
                <p className='pregunta-texto'>{value.pregunta}</p>
            </div>
            <div className="seleccionador">
                <select
                    value={respuestaId || ''}
                    onClick={handleRespuesta}
                    onFocus={handleRespuesta}
                    onChange={(e) => onCambiarRespuesta(value.id, e.target.value)}
                >
                <option disabled value=''>SELECCIONE UNA RESPUESTA</option>
                {
                    value.respuestas.map(res => (
                        <option key={res.id} value={res.id}>{res.respuesta}</option>
                    ))
                }
                </select>
                {error ? <p className='pregunta-error-texto'>Seleccioná un nivel para esta pregunta</p> : null}
            </div>
            <div className='feedback-pregunta'>
                <div className="feedback-pregunta-titulo">Observaciones: </div>
                <textarea
                    className="feedback-pregunta-texto"
                    value={feedback || ''}
                    onChange={(e) => onCambiarFeedback(value.id, e.target.value)}
                />
            </div>
        </div>
    );
}

export default Pregunta;
