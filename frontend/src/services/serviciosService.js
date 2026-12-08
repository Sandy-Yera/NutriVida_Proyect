import { ErrorApi } from "../utils/errores.js";
import { prepararFoto, TIPOS_FOTO, validarArchivoFoto } from "../utils/fotos.js";
import { apiFetch, apiFetchONull, query } from "./http.js";

// Catálogo, nutricionistas y contacto contra ms-clinica (contrato §1: /api/servicios,
// /api/nutricionistas y /api/contactos). Los permisos los aplica el backend con el token. Si
// ms-clinica no responde, el error sube a la vista ("No se pudo conectar con el servidor"):
// no hay datos de respaldo.

const codigoEnRuta = (codigo) => encodeURIComponent(codigo);

// Los formularios envían texto ("40", ""); la API recibe números o null.
function numeroONull(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "") return null;
  const numero = Number(valor);
  return Number.isNaN(numero) ? null : numero;
}

function cuerpoServicio(datos) {
  return {
    ...datos,
    duracionMin: numeroONull(datos.duracionMin),
    precio: numeroONull(datos.precio),
    cupoMax: numeroONull(datos.cupoMax),
  };
}

// La foto viaja reducida (prepararFoto) como multipart, igual que la elige el usuario.
function dataUrlABlob(dataUrl) {
  const [cabecera, base64] = dataUrl.split(",");
  const tipo = cabecera.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: tipo });
}

// ---- Catálogo de servicios ----

export async function listarServicios({ tipo, texto, soloActivos = true } = {}) {
  const filtros = query({ tipo, texto, soloActivos: soloActivos ? undefined : false });
  return apiFetch(`/api/servicios${filtros}`);
}

// Convención: obtener devuelve null si no existe (apiFetchONull traduce el 404 a null).
export async function obtenerServicio(codigo) {
  return apiFetchONull(`/api/servicios/${codigoEnRuta(codigo)}`);
}

export async function crearServicio(datos) {
  return apiFetch("/api/servicios", { method: "POST", body: cuerpoServicio(datos) });
}

export async function actualizarServicio(codigo, cambios) {
  return apiFetch(`/api/servicios/${codigoEnRuta(codigo)}`, {
    method: "PATCH",
    body: cuerpoServicio(cambios),
  });
}

export async function cambiarEstadoServicio(codigo, activo) {
  return apiFetch(`/api/servicios/${codigoEnRuta(codigo)}/estado`, {
    method: "PATCH",
    body: { activo: Boolean(activo) },
  });
}

// ---- Nutricionistas ----

export async function listarNutricionistas() {
  return apiFetch("/api/nutricionistas");
}

export async function obtenerNutricionista(id) {
  return apiFetchONull(`/api/nutricionistas/${encodeURIComponent(id)}`);
}

// PUT /api/nutricionistas/{id}/foto (multipart/form-data, parte "foto"). Solo el propio
// nutricionista o el administrador (lo decide ms-clinica: 403). Recibe un File del
// <input type="file"> y devuelve el nutricionista con su fotoUrl nueva.
export async function actualizarFotoNutricionista(id, archivo) {
  const error = validarArchivoFoto(archivo);
  if (error) {
    const codigo = archivo && !TIPOS_FOTO.includes(archivo.type) ? "TIPO_NO_SOPORTADO" : null;
    throw new ErrorApi(error, {
      codigo: codigo ?? (archivo ? "MUY_GRANDE" : "VALIDACION"),
      campo: "foto",
    });
  }
  const fotoUrl = await prepararFoto(archivo);
  const formulario = new FormData();
  formulario.append("foto", dataUrlABlob(fotoUrl), archivo.name || "foto.jpg");
  return apiFetch(`/api/nutricionistas/${encodeURIComponent(id)}/foto`, {
    method: "PUT",
    body: formulario,
  });
}

// DELETE /api/nutricionistas/{id}/foto.
export async function eliminarFotoNutricionista(id) {
  await apiFetch(`/api/nutricionistas/${encodeURIComponent(id)}/foto`, { method: "DELETE" });
  return obtenerNutricionista(id);
}

// ---- Contacto ----

// POST /api/contactos es público: el visitante no necesita sesión.
export async function registrarContacto(datos) {
  return apiFetch("/api/contactos", { method: "POST", body: datos });
}

export async function listarContactos() {
  return apiFetch("/api/contactos");
}
