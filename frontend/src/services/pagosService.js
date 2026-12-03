import { apiFetch, apiFetchONull, query } from "./http.js";

// Comprobantes de pago de ms-citas. El cobro no tiene endpoint propio: se hace junto con la
// cita en POST /api/citas (citasService.pagarYCrearCita), en una sola transacción.

export async function obtenerPago(id) {
  return apiFetchONull(`/api/pagos/${encodeURIComponent(id)}`);
}

// Para la vista del admin (S-08): todos los pagos, o solo los de ciertas citas.
export async function listarPagos({ citaIds } = {}) {
  return apiFetch(`/api/pagos${query({ citaIds: citaIds?.join(",") })}`);
}
