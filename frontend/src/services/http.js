import { cerrarSesion } from "../auth/auth.js";
import { desdeRespuesta, errorSinConexion } from "../utils/errores.js";

// Cliente HTTP común de los services. Equivale a src/api.js de DoggySpa, más el JWT y el
// formato de error común. Todos los datos de negocio vienen de los microservicios: si no
// responden, apiFetch lanza "No se pudo conectar con el servidor" y la vista lo muestra.

// Vacío = mismo origen: en desarrollo el proxy de Vite (vite.config.js) reparte /api/... a los
// 3 microservicios, así el navegador no necesita CORS.
const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

// El token lo guarda el login (ms-usuarios). Clave propia para no mezclarlo con la sesión visible.
export const CLAVE_TOKEN = "tokenSesion";

export function guardarToken(token) {
  localStorage.setItem(CLAVE_TOKEN, token);
}

export function leerToken() {
  return localStorage.getItem(CLAVE_TOKEN);
}

export function borrarToken() {
  localStorage.removeItem(CLAVE_TOKEN);
}

// Evento que escucha la app para llevar a /login con el aviso "Tu sesión expiró".
export const EVENTO_SESION_EXPIRADA = "nutrivida:sesion-expirada";

// Evento de AvisoConexion: { ok: false, mensaje } si el backend no responde (sin conexión, 502,
// 503 o 504) y { ok: true } en cuanto una petición vuelve a funcionar. Así cualquier vista
// informa el error en vez de quedar cargando o mostrar datos que no vienen de la base.
export const EVENTO_CONEXION = "nutrivida:conexion";
const SIN_SERVIDOR = [502, 503, 504];

function avisarConexion(detalle) {
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(EVENTO_CONEXION, { detail: detalle }));
}

// apiFetch("/api/citas/mias") · apiFetch("/api/citas", { method: "POST", body: { ... } })
// - Agrega Authorization: Bearer <token> si hay sesión.
// - El body se envía como JSON (salvo FormData, para la foto).
// - 204 → null. Error → lanza ErrorApi con status, mensaje y errores del backend.
// - 401 con token → la sesión venció o no es válida: se cierra y se avisa a la app.
export async function apiFetch(ruta, { method = "GET", body, headers = {}, signal } = {}) {
  const token = leerToken();
  const esFormData = typeof FormData !== "undefined" && body instanceof FormData;
  let respuesta;
  try {
    respuesta = await fetch(`${BASE}${ruta}`, {
      method,
      signal,
      headers: {
        Accept: "application/json",
        ...(body !== undefined && !esFormData ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : esFormData ? body : JSON.stringify(body),
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    const sinConexion = errorSinConexion();
    avisarConexion({ ok: false, mensaje: sinConexion.message });
    throw sinConexion;
  }

  if (SIN_SERVIDOR.includes(respuesta.status)) {
    avisarConexion({
      ok: false,
      mensaje: "El servidor no está disponible en este momento. Intenta de nuevo en unos minutos.",
    });
  } else {
    avisarConexion({ ok: true });
  }

  if (respuesta.status === 204) return null;
  const esJson = (respuesta.headers.get("content-type") ?? "").includes("application/json");
  const cuerpo = esJson ? await respuesta.json().catch(() => null) : null;

  if (!respuesta.ok) {
    if (respuesta.status === 401 && token) {
      borrarToken();
      cerrarSesion();
      window.dispatchEvent(new CustomEvent(EVENTO_SESION_EXPIRADA, { detail: cuerpo?.mensaje }));
    }
    throw desdeRespuesta(cuerpo, respuesta.status);
  }
  return cuerpo;
}

// Convención de los services: obtener… devuelve null si no existe (404).
export async function apiFetchONull(ruta, opciones) {
  try {
    return await apiFetch(ruta, opciones);
  } catch (error) {
    if (error.estado === 404) return null;
    throw error;
  }
}

// Arma "?a=1&b=2" omitiendo los valores vacíos.
export function query(parametros = {}) {
  const busqueda = new URLSearchParams();
  Object.entries(parametros).forEach(([clave, valor]) => {
    if (valor !== undefined && valor !== null && valor !== "")
      busqueda.append(clave, String(valor));
  });
  const texto = busqueda.toString();
  return texto ? `?${texto}` : "";
}
