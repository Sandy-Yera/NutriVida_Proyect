import { apiFetch, apiFetchONull, query } from "./http.js";

// Ficha clínica, mediciones y plan contra /api/pacientes de ms-clinica (C-34). Las reglas de
// acceso las aplica el backend con el usuario del token: el nutricionista a cargo lee y
// escribe, el propio paciente lee sus mediciones y su plan, y el administrador lee (403 si no).

const rutaPaciente = (pacienteId) => `/api/pacientes/${encodeURIComponent(pacienteId)}`;

// Los inputs numéricos llegan como texto; la API recibe números o null.
function numeroONull(valor) {
  if (valor === undefined || valor === null || valor === "") return null;
  const numero = Number(valor);
  return Number.isNaN(numero) ? null : numero;
}

export async function listarPacientes(nutricionistaId) {
  return apiFetch(`/api/pacientes${query({ nutricionistaId })}`);
}

// Un nutricionista que no está a cargo solo recibe a quién pertenece la ficha (para el aviso
// "Ficha de otro nutricionista"). null si el paciente no tiene ficha (404).
export async function obtenerFicha(pacienteId) {
  return apiFetchONull(rutaPaciente(pacienteId));
}

// El nutricionista crea la ficha a su propio nombre.
export async function crearFicha(datos) {
  return apiFetch("/api/pacientes", { method: "POST", body: datos });
}

export async function listarMediciones(pacienteId) {
  return apiFetch(`${rutaPaciente(pacienteId)}/mediciones`);
}

export async function registrarMedicion(pacienteId, datos) {
  return apiFetch(`${rutaPaciente(pacienteId)}/mediciones`, {
    method: "POST",
    body: {
      fecha: datos.fecha,
      pesoKg: numeroONull(datos.pesoKg),
      tallaCm: numeroONull(datos.tallaCm),
      cinturaCm: numeroONull(datos.cinturaCm),
      caderaCm: numeroONull(datos.caderaCm),
      grasaPct: numeroONull(datos.grasaPct),
      notas: datos.notas ?? "",
    },
  });
}

// Sin plan, ms-clinica responde 404 y aquí queda null.
export async function obtenerPlan(pacienteId) {
  return apiFetchONull(`${rutaPaciente(pacienteId)}/plan`);
}

export async function guardarPlan(pacienteId, plan) {
  return apiFetch(`${rutaPaciente(pacienteId)}/plan`, {
    method: "PUT",
    body: { ...plan, kcalDiarias: numeroONull(plan.kcalDiarias) },
  });
}
