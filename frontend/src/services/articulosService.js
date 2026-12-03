import { apiFetch, apiFetchONull } from "./http.js";

// Consejos nutricionales (RF-ACC-09): GET /api/articulos de ms-usuarios, público y de solo
// lectura. El backend ya los entrega del más reciente al más antiguo.

export async function listarArticulos() {
  return apiFetch("/api/articulos");
}

// null si no existe (404).
export async function obtenerArticulo(id) {
  return apiFetchONull(`/api/articulos/${encodeURIComponent(id)}`);
}
