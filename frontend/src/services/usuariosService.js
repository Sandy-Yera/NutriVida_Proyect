import { refrescarSesion } from "../auth/auth.js";
import { apiFetch, apiFetchONull, query } from "./http.js";

// Cuentas contra ms-usuarios (G-33 y G-35). Las reglas (quién edita qué, no desactivar ni
// eliminar la propia cuenta, eliminar solo cuentas desactivadas) las aplica el backend con el
// token; los errores llegan con el formato común.

// Sin campos vacíos, de solo lectura ni la clave. En un PATCH, campo ausente = sin cambio.
function aCuerpo(datos, { conClave = false } = {}) {
  const cuerpo = {};
  Object.entries(datos).forEach(([campo, valor]) => {
    if (valor === "" || valor === undefined || ["id", "creadoEn", "confirmacion"].includes(campo))
      return;
    if (campo === "clave" && !conClave) return;
    cuerpo[campo] = valor;
  });
  return cuerpo;
}

export async function listarUsuarios({ rol, activo, texto } = {}) {
  return apiFetch(`/api/usuarios${query({ rol, activo, texto })}`);
}

// Convención de los services: obtener devuelve null si no existe (404).
export async function obtenerUsuario(id) {
  return apiFetchONull(`/api/usuarios/${encodeURIComponent(id)}`);
}

export async function crearUsuario(datos) {
  return apiFetch("/api/usuarios", { method: "POST", body: aCuerpo(datos, { conClave: true }) });
}

// El admin edita cualquier cuenta; los demás roles, solo nombre, apellido y teléfono de la suya.
export async function actualizarUsuario(id, cambios) {
  const actualizado = await apiFetch(`/api/usuarios/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: aCuerpo(cambios),
  });
  refrescarSesion(actualizado);
  return actualizado;
}

export async function cambiarEstado(id, activo) {
  return apiFetch(`/api/usuarios/${encodeURIComponent(id)}/estado`, {
    method: "PATCH",
    body: { activo: Boolean(activo) },
  });
}

export async function cambiarRol(id, rol) {
  return apiFetch(`/api/usuarios/${encodeURIComponent(id)}/rol`, {
    method: "PATCH",
    body: { rol },
  });
}

// Solo el admin, nunca su propia cuenta y solo cuentas ya desactivadas (409 si está activa).
export async function eliminarUsuario(id) {
  await apiFetch(`/api/usuarios/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function registrarPaciente(datos) {
  return apiFetch("/api/auth/registro", {
    method: "POST",
    body: aCuerpo(datos, { conClave: true }),
  });
}

// Cada persona cambia solo su propia clave.
export async function cambiarClave(id, claveActual, claveNueva) {
  return apiFetch(`/api/usuarios/${encodeURIComponent(id)}/clave`, {
    method: "PUT",
    body: { claveActual, claveNueva },
  });
}
