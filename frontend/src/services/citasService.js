import * as citasUtils from "../utils/citas.js";
import { apiFetch, apiFetchONull, query } from "./http.js";
import { obtenerSesion } from "../auth/auth.js";
import { listarServicios } from "./serviciosService.js";

// Citas y disponibilidad contra ms-citas (R9). Las reglas (24 h, choques de horario, quién
// puede cambiar qué, reembolso al cancelar) las aplica el backend con el usuario del token, no
// con un id que entregue la página. Si ms-citas no responde, el error sube a la vista.

const esPresencial = (servicio) => servicio.modalidad.startsWith("Presencial");

// Cada rol tiene su ruta (contrato §6): el paciente /mias, el nutricionista /agenda y la
// secretaria y el admin la búsqueda con filtros. Los filtros se vuelven a aplicar aquí, así una
// página que pide { estado } a /mias recibe solo esas citas.
export async function listarCitas(filtros = {}) {
  const rol = obtenerSesion()?.rol;
  const { desde, hasta } = filtros;
  const ruta =
    rol === "PACIENTE"
      ? "/api/citas/mias"
      : rol === "NUTRICIONISTA"
        ? `/api/citas/agenda${query({ desde, hasta })}`
        : `/api/citas${query(filtros)}`;
  return citasUtils.filtrarCitas(await apiFetch(ruta), filtros);
}

export async function obtenerCita(id) {
  return apiFetchONull(`/api/citas/${encodeURIComponent(id)}`);
}

// RN-16: los servicios no presenciales (hoy solo CN004) exigen una atención presencial previa.
// Combina el catálogo de Catalina con las citas del paciente, por eso vive en el service.
// Es una función nueva: no cambia ninguna firma del contrato. La usa el asistente (paso 1).
export async function puedeAgendarTeleconsulta(pacienteId) {
  const [servicios, citas] = await Promise.all([
    listarServicios({ soloActivos: false }),
    listarCitas({ pacienteId }),
  ]);
  const noPresenciales = servicios.filter((s) => !esPresencial(s)).map((s) => s.codigo);
  return citasUtils.puedeAgendarTeleconsulta(citas, noPresenciales);
}

// S-04 (decisión 6): POST /api/citas cobra y crea la cita en una sola transacción de ms-citas.
// El paciente sale del token. Devuelve { aprobado: true, cita }, o { aprobado: false, motivo }
// si el banco rechazó (402: el pago RECHAZADO queda guardado y la cita no se crea). Lanza un
// ErrorApi si la tarjeta o la reserva no son válidas (400, 409) o si ms-citas no responde.
export async function pagarYCrearCita({ reserva, tarjeta }) {
  try {
    const cita = await apiFetch("/api/citas", {
      method: "POST",
      body: {
        servicioCodigo: reserva.servicioCodigo,
        nutricionistaId: reserva.nutricionistaId,
        fecha: reserva.fecha,
        hora: reserva.hora,
        motivo: reserva.motivo,
        tarjeta,
      },
    });
    return { aprobado: true, cita };
  } catch (error) {
    if (error.estado === 402) return { aprobado: false, motivo: error.message };
    throw error;
  }
}

export const MENSAJE_24H =
  "Solo puedes cancelar o reprogramar con más de 24 horas de anticipación. Llama a la clínica.";

// RN-02 a RN-08: PATCH /api/citas/{id}/estado. ms-citas revisa el rol, que la cita sea
// propia, la transición, la regla de 24 h y reembolsa el pago al cancelar (409 o 403 si no).
// usuarioId se mantiene en la firma para no cambiar las páginas; el backend usa el token.
export async function cambiarEstado(id, nuevoEstado, usuarioId) {
  return apiFetch(`/api/citas/${encodeURIComponent(id)}/estado`, {
    method: "PATCH",
    body: { estado: nuevoEstado },
  });
}

// RN-05 y RN-10 a RN-13: la nueva hora debe estar libre; el paciente solo reprograma con más
// de 24 h (RN-06) y el nutricionista no reprograma (RN-26). Lo revisa ms-citas.
export async function reprogramarCita(id, fecha, hora, usuarioId) {
  return apiFetch(`/api/citas/${encodeURIComponent(id)}/reprogramar`, {
    method: "PATCH",
    body: { fecha, hora },
  });
}

// RN-10 a RN-12: horas libres del nutricionista ese día, sin choques ni horas pasadas.
// idExcluido sirve para reprogramar: la propia cita no ocupa su horario. Público: sin token.
export async function horariosDisponibles(
  nutricionistaId,
  fecha,
  duracionMin = 30,
  idExcluido = null,
) {
  const parametros = { nutricionistaId, fecha, duracion: duracionMin, excluir: idExcluido };
  return apiFetch(`/api/disponibilidad${query(parametros)}`);
}

// Agenda rápida del Inicio (Catalina): las próximas horas libres de cualquier nutricionista,
// en una sola llamada pública (decisión del equipo 3).
export async function proximasHorasLibres(cantidad) {
  return apiFetch(`/api/disponibilidad/proximas${query({ cantidad })}`);
}

export async function estadisticas(desde, hasta) {
  return apiFetch(`/api/citas/estadisticas${query({ desde, hasta })}`);
}
