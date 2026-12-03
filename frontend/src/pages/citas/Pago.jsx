import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import FormPago from "../../components/citas/FormPago.jsx";
import ResumenCita from "../../components/citas/ResumenCita.jsx";
import { obtenerSesion } from "../../auth/auth.js";
import { borrarReserva, guardarReserva, leerReserva } from "../../data/reservaData.js";
import {
  horariosDisponibles,
  pagarYCrearCita,
  puedeAgendarTeleconsulta,
} from "../../services/citasService.js";
import { obtenerNutricionista, obtenerServicio } from "../../services/serviciosService.js";
import { primerPasoIncompleto, validarFechaCita, validarMotivo } from "../../utils/citas.js";

const esPresencial = (servicio) => servicio.modalidad.startsWith("Presencial");

// Los campos que FormPago muestra bajo cada input. Otro error (por ejemplo, 409 de "hora")
// se muestra arriba del formulario, así nunca queda un error sin mostrar.
const CAMPOS_TARJETA = ["titular", "numero", "vencimiento", "cvv"];

// Antes de cobrar se revisa que la reserva siga siendo válida (RN-10 a RN-14 y RN-16).
// Así no se intenta cobrar una reserva que ms-citas rechazaría. Devuelve "" si está todo bien.
async function revisarReserva(reserva, servicio, nutricionista, pacienteId) {
  if (!servicio || !servicio.activo) return "El servicio elegido ya no está disponible.";
  if (!nutricionista) return "El nutricionista elegido no existe.";
  const errorFecha = validarFechaCita(reserva.fecha, new Date());
  if (errorFecha) return errorFecha;
  const errorMotivo = validarMotivo(reserva.motivo);
  if (errorMotivo) return errorMotivo;
  if (!esPresencial(servicio) && !(await puedeAgendarTeleconsulta(pacienteId))) {
    return "La teleconsulta requiere haber tenido antes una consulta presencial.";
  }
  const libres = await horariosDisponibles(nutricionista.id, reserva.fecha, servicio.duracionMin);
  if (!libres.includes(reserva.hora)) return `La hora ${reserva.hora} ya no está disponible.`;
  return "";
}

// S-04 (RN-03, RN-18 a RN-23): paga la reserva guardada en nv_reserva y, si el pago se
// aprueba, crea la cita PENDIENTE. Si se rechaza, va a /citas/pago/error con el motivo.
export default function Pago() {
  const navigate = useNavigate();
  const [sesion] = useState(() => obtenerSesion());
  const [reserva] = useState(() => leerReserva(sesion?.id));
  const completa = Boolean(reserva) && primerPasoIncompleto(reserva) === 4;
  const [carga, setCarga] = useState(null);
  const [procesando, setProcesando] = useState(false);
  const [errores, setErrores] = useState({});
  const [errorGeneral, setErrorGeneral] = useState("");

  useEffect(() => {
    if (!completa) return undefined;
    let vigente = true;
    Promise.all([
      obtenerServicio(reserva.servicioCodigo),
      obtenerNutricionista(reserva.nutricionistaId),
    ])
      .then(async ([servicio, nutricionista]) => {
        const problema = await revisarReserva(reserva, servicio, nutricionista, sesion.id);
        if (vigente) setCarga({ servicio, nutricionista, problema });
      })
      .catch((error) => {
        // Sin conexión: "No se pudo conectar con el servidor." Nunca datos locales.
        if (vigente) setCarga({ problema: error.message || "No pudimos cargar tu solicitud." });
      });
    return () => {
      vigente = false;
    };
  }, [completa, reserva, sesion?.id]);

  function volverASolicitud() {
    guardarReserva(sesion.id, { ...reserva, hora: undefined, paso: 3 });
    navigate("/citas/solicitar");
  }

  // R9: una sola llamada. ms-citas valida, cobra y crea la cita en una transacción, así que no
  // puede quedar un pago aprobado sin cita. Si ms-citas no responde, se muestra el error.
  async function pagar(datosTarjeta) {
    setProcesando(true);
    setErrores({});
    setErrorGeneral("");
    try {
      const resultado = await pagarYCrearCita({ reserva, tarjeta: datosTarjeta });
      // RN-22: rechazado → pantalla de error; la reserva sigue guardada para reintentar.
      if (!resultado.aprobado) {
        navigate("/citas/pago/error", { state: { motivo: resultado.motivo } });
        return;
      }
      borrarReserva();
      navigate(`/citas/pago/exito/${resultado.cita.id}`, { replace: true });
    } catch (error) {
      const deTarjeta = Object.keys(error.errores ?? {}).some((c) => CAMPOS_TARJETA.includes(c));
      if (deTarjeta) setErrores(error.errores);
      else setErrorGeneral(`${error.message} No se hizo ningún cobro.`);
      setProcesando(false);
    }
  }

  if (!completa) {
    return (
      <section className="container py-4">
        <h1>Pago</h1>
        <p>No tienes una solicitud de cita en curso.</p>
        <Link className="btn btn-primary" to="/citas/solicitar">
          Solicitar cita
        </Link>
      </section>
    );
  }

  if (!carga) {
    return (
      <section className="container py-4">
        <h1>Pago</h1>
        <p role="status">Preparando el pago...</p>
      </section>
    );
  }

  if (carga.problema) {
    return (
      <section className="container py-4">
        <h1>Pago</h1>
        <p role="alert" className="alert alert-danger">
          {carga.problema} No se hizo ningún cobro.
        </p>
        <button type="button" className="btn btn-primary" onClick={volverASolicitud}>
          Volver a la solicitud
        </button>
      </section>
    );
  }

  return (
    <section className="container py-4">
      <h1>Pago</h1>
      <div className="row g-4">
        <div className="col-12 col-lg-6">
          <div className="bg-white border rounded-3 p-3">
            <h2 className="h5">Tu solicitud</h2>
            <ResumenCita
              servicio={carga.servicio}
              nutricionista={carga.nutricionista}
              fecha={reserva.fecha}
              hora={reserva.hora}
              motivo={reserva.motivo}
            />
            <Link to="/citas/solicitar" className="d-inline-block mt-3">
              Cambiar la solicitud
            </Link>
          </div>
        </div>
        <div className="col-12 col-lg-6">
          <div className="bg-white border rounded-3 p-3">
            <h2 className="h5">Datos de la tarjeta</h2>
            {errorGeneral && (
              <p role="alert" className="alert alert-danger">
                {errorGeneral}
              </p>
            )}
            <FormPago
              monto={carga.servicio.precio}
              procesando={procesando}
              errores={errores}
              onPagar={pagar}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
