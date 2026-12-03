import { apiFetch, borrarToken, guardarToken, leerToken } from "../services/http.js";
import { recordarVencida, tokenVencido } from "./token.js";

// Sesión del frontend. La cuenta y la clave las valida ms-usuarios (POST /api/auth/login); el
// navegador solo guarda el JWT y una copia de id, nombre, rol y nutricionistaId para dibujar la
// barra y las rutas. localStorage se usa solo para la sesión, nunca como base de datos.

const CLAVE_SESION = "usuarioActual";

const RUTA_INICIO = {
  ADMIN: "/admin",
  SECRETARIA: "/secretaria/agenda",
  NUTRICIONISTA: "/nutricionista/agenda",
  PACIENTE: "/mis-citas",
};

function aSesion(usuario) {
  return {
    id: usuario.id,
    nombre: usuario.nombre,
    rol: usuario.rol,
    nutricionistaId: usuario.nutricionistaId ?? null,
  };
}

function leerSesionGuardada() {
  const guardada = localStorage.getItem(CLAVE_SESION);
  if (!guardada) return null;
  try {
    return JSON.parse(guardada);
  } catch {
    return null;
  }
}

function guardarSesion(usuario) {
  const sesion = aSesion(usuario);
  localStorage.setItem(CLAVE_SESION, JSON.stringify(sesion));
  return sesion;
}

// G-35: pide el JWT a ms-usuarios y lo guarda. Responde { ok, usuario } o { ok, error }; si
// ms-usuarios no responde, el error es "No se pudo conectar con el servidor".
export async function ingresar(correo, clave) {
  borrarToken(); // un token viejo haría que un 401 se lea como "sesión expirada"
  try {
    const { token, usuario } = await apiFetch("/api/auth/login", {
      method: "POST",
      body: { correo, clave },
    });
    guardarToken(token);
    recordarVencida(false);
    return { ok: true, usuario: guardarSesion(usuario) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

// Síncrono para RutaProtegida, Navbar y las páginas: la sesión guardada en el login, mientras
// haya token y no haya vencido.
export function obtenerSesion() {
  const guardada = leerSesionGuardada();
  if (!leerToken() || !guardada?.id || tokenVencido()) {
    if (leerToken() && tokenVencido()) recordarVencida(true);
    if (guardada || leerToken()) cerrarSesion();
    return null;
  }
  return guardada;
}

// Tras F5: confirma con GET /api/auth/me que la cuenta sigue activa y refresca nombre y rol.
// Un 401 lo resuelve apiFetch (cierra la sesión y avisa a SesionExpirada → /login). Si
// ms-usuarios no responde se mantiene la sesión (es sesión, no datos de negocio) y cada vista
// muestra su propio error de conexión.
export async function verificarSesion() {
  const actual = obtenerSesion();
  if (!actual) return null;
  try {
    return guardarSesion(await apiFetch("/api/auth/me"));
  } catch (error) {
    return error.estado === 401 ? null : actual;
  }
}

// Mi perfil y Editar usuario: la barra superior muestra el nombre nuevo sin recargar.
export function refrescarSesion(usuario) {
  const actual = leerSesionGuardada();
  if (usuario && actual?.id === usuario.id) guardarSesion(usuario);
}

// Borra la sesión visible y el JWT.
export function cerrarSesion() {
  localStorage.removeItem(CLAVE_SESION);
  borrarToken();
}

export function tieneRol(...roles) {
  const sesion = obtenerSesion();
  return sesion !== null && roles.includes(sesion.rol);
}

export function rutaInicioPorRol(rol) {
  return RUTA_INICIO[rol] ?? "/";
}
