import { vi } from "vitest";
import { CLAVE_TOKEN } from "../services/http.js";
import * as utilsCitas from "../utils/citas.js";
import { filtrarServicios, pacientesDeNutricionista } from "../utils/clinica.js";
import { simularPago, soloDigitos, validarPago } from "../utils/pagos.js";
import { citasSemilla } from "./datos/citas.js";
import { pagosSemilla } from "./datos/pagos.js";
import { articulosSemilla } from "./datos/articulos.js";
import { fichasSemilla, medicionesSemilla, planesSemilla } from "./datos/fichas.js";
import { nutricionistasSemilla } from "./datos/nutricionistas.js";
import { serviciosSemilla } from "./datos/servicios.js";
import { usuariosSemilla } from "./datos/usuarios.js";

// Apoyo de las pruebas de Vitest. La app ya no tiene datos locales: todo pasa por apiFetch. Aquí
// se reemplaza fetch por un backend falso con respuestas fijas por ruta, así las pruebas de
// páginas y services no dependen de que los microservicios estén encendidos.

// Sesiones de las cuentas demo (lo que guarda el login real en localStorage).
export const SESIONES = {
  ADMIN: { id: "U001", nombre: "Administración", rol: "ADMIN", nutricionistaId: null },
  SECRETARIA: { id: "U002", nombre: "Marta", rol: "SECRETARIA", nutricionistaId: null },
  NUTRICIONISTA: {
    id: "U010",
    nombre: "Carolina",
    rol: "NUTRICIONISTA",
    nutricionistaId: "NUT001",
  },
  NUTRICIONISTA_3: {
    id: "U012",
    nombre: "Daniela",
    rol: "NUTRICIONISTA",
    nutricionistaId: "NUT003",
  },
  PACIENTE: { id: "U100", nombre: "Javiera", rol: "PACIENTE", nutricionistaId: null },
  PACIENTE_101: { id: "U101", nombre: "Tomás", rol: "PACIENTE", nutricionistaId: null },
  PACIENTE_102: { id: "U102", nombre: "Ana", rol: "PACIENTE", nutricionistaId: null },
};

// JWT con la forma real (cabecera.datos.firma) y vencimiento en `horas`. La firma no se revisa
// en el navegador: eso lo hace el backend.
export function tokenDePrueba(sub, rol = "X", horas = 8) {
  const exp = Math.floor(Date.now() / 1000) + horas * 3600;
  return `x.${btoa(JSON.stringify({ sub, rol, exp }))}.firma`;
}

// Deja la sesión como la dejaría Login.jsx después de POST /api/auth/login.
export function entrarComo(sesion, { horas = 8 } = {}) {
  localStorage.setItem("usuarioActual", JSON.stringify(sesion));
  localStorage.setItem(CLAVE_TOKEN, tokenDePrueba(sesion.id, sesion.rol, horas));
  return sesion;
}

// Respuesta con un código distinto de 200: respuesta(409, { mensaje: "..." }).
export function respuesta(status, cuerpo) {
  return { __respuesta: true, status, cuerpo };
}

// Error con el formato común de los microservicios.
export function errorApi(status, mensaje, errores) {
  return respuesta(status, { status, mensaje, ...(errores ? { errores } : {}) });
}

function responder(status, cuerpo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => (cuerpo === undefined || cuerpo === null ? "" : "application/json") },
    json: async () => cuerpo,
  };
}

function leerCuerpo(body) {
  if (body === undefined || body === null) return undefined;
  if (typeof body !== "string") return body; // FormData
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

// simularApi({ "GET /api/servicios": [...], "POST /api/citas": (pedido) => respuesta(201, {...}) })
// La clave es "MÉTODO ruta" sin query. El valor es el cuerpo (200) o una función que recibe
// { metodo, ruta, query, cuerpo, token } y devuelve el cuerpo o respuesta(status, cuerpo).
// Una función que devuelve undefined responde 204. Lo que no está responde 404 con el JSON común.
export function simularApi(rutas = {}) {
  const fetchFalso = vi.fn(async (url, opciones = {}) => {
    const [ruta, textoQuery = ""] = String(url).split("?");
    const metodo = opciones.method ?? "GET";
    let definida = rutas[`${metodo} ${ruta}`];
    let params = {};
    if (definida === undefined) {
      // Rutas con parámetros: "GET /api/servicios/:codigo".
      for (const [clave, valor] of Object.entries(rutas)) {
        const [m, patron] = clave.split(" ");
        if (m !== metodo || !patron.includes(":")) continue;
        const nombres = [];
        const regex = new RegExp(
          "^" + patron.replace(/:(\w+)/g, (_, n) => (nombres.push(n), "([^/]+)")) + "$",
        );
        const encontrada = ruta.match(regex);
        if (encontrada) {
          definida = valor;
          params = Object.fromEntries(
            nombres.map((n, i) => [n, decodeURIComponent(encontrada[i + 1])]),
          );
          break;
        }
      }
    }
    if (definida === undefined) {
      return responder(404, { status: 404, mensaje: "La ruta solicitada no existe." });
    }
    const pedido = {
      metodo,
      ruta,
      params,
      query: new URLSearchParams(textoQuery),
      cuerpo: leerCuerpo(opciones.body),
      token: opciones.headers?.Authorization,
    };
    const resultado = typeof definida === "function" ? await definida(pedido) : definida;
    if (resultado?.__respuesta) return responder(resultado.status, resultado.cuerpo);
    if (resultado === undefined) return responder(204, undefined);
    return responder(metodo === "POST" ? 201 : 200, resultado);
  });
  vi.stubGlobal("fetch", fetchFalso);
  return {
    fetch: fetchFalso,
    // Lista de { metodo, ruta, query, cuerpo, token } en el orden en que se pidieron.
    pedidos() {
      return fetchFalso.mock.calls.map(([url, opciones = {}]) => {
        const [ruta, textoQuery = ""] = String(url).split("?");
        return {
          metodo: opciones.method ?? "GET",
          ruta,
          query: Object.fromEntries(new URLSearchParams(textoQuery)),
          cuerpo: leerCuerpo(opciones.body),
          token: opciones.headers?.Authorization,
        };
      });
    },
  };
}

// El backend está apagado: fetch falla como cuando no hay conexión.
export function sinServidor() {
  const fetchFalso = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  vi.stubGlobal("fetch", fetchFalso);
  return fetchFalso;
}

// Quién hace el pedido según el token ("Bearer x.<datos>.firma"), como lo leería el backend.
export function subDe(token) {
  try {
    return JSON.parse(atob(token.replace("Bearer ", "").split(".")[1])).sub;
  } catch {
    return null;
  }
}

const no = (mensaje) => errorApi(404, mensaje);
const copia = (valor) => structuredClone(valor);

// Lecturas de los microservicios con los datos de prueba (los mismos de database/*.sql):
// catálogo, nutricionistas, consejos, cuentas y fichas. Cada prueba agrega o reemplaza rutas:
// simularApi({ ...backendDeLectura(), "POST /api/contactos": ... }).
export function backendDeLectura() {
  return {
    "GET /api/servicios": ({ query }) =>
      filtrarServicios(
        serviciosSemilla.filter((s) => query.get("soloActivos") === "false" || s.activo),
        { tipo: query.get("tipo") ?? undefined, texto: query.get("texto") ?? undefined },
      ).map(copia),
    "GET /api/servicios/:codigo": ({ params }) =>
      copia(serviciosSemilla.find((s) => s.codigo === params.codigo.toUpperCase())) ??
      no(`El servicio ${params.codigo} no existe.`),
    "GET /api/nutricionistas": () => copia(nutricionistasSemilla),
    "GET /api/nutricionistas/:id": ({ params }) =>
      copia(nutricionistasSemilla.find((n) => n.id === params.id)) ??
      no("El nutricionista no existe."),
    "GET /api/articulos": () =>
      copia([...articulosSemilla].sort((a, b) => b.fecha.localeCompare(a.fecha))),
    "GET /api/articulos/:id": ({ params }) =>
      copia(articulosSemilla.find((a) => a.id === params.id)) ?? no("El consejo no existe."),
    "GET /api/usuarios": ({ query }) =>
      usuariosSemilla.filter((u) => !query.get("rol") || u.rol === query.get("rol")).map(copia),
    "GET /api/usuarios/:id": ({ params }) =>
      copia(usuariosSemilla.find((u) => u.id === params.id)) ??
      no(`El usuario ${params.id} no existe.`),
    "GET /api/pacientes": ({ query }) =>
      copia(
        query.get("nutricionistaId")
          ? pacientesDeNutricionista(fichasSemilla, query.get("nutricionistaId"))
          : fichasSemilla,
      ),
    "GET /api/pacientes/:id": ({ params }) =>
      copia(fichasSemilla.find((f) => f.id === params.id)) ??
      no("El paciente no tiene ficha: créala antes de continuar."),
    "GET /api/pacientes/:id/mediciones": ({ params }) =>
      copia(medicionesSemilla.filter((m) => m.pacienteId === params.id)),
    "GET /api/pacientes/:id/plan": ({ params }) =>
      copia(planesSemilla.find((pl) => pl.pacienteId === params.id)) ??
      no("El paciente no tiene plan."),
  };
}

// Catálogo de ms-clinica con estado: crear, editar y desactivar cambian lo que responden las
// lecturas siguientes, como en la base real.
export function serviciosConEstado() {
  const servicios = structuredClone(serviciosSemilla);
  const buscar = (codigo) => servicios.find((s) => s.codigo === codigo.toUpperCase());
  return {
    "GET /api/servicios": ({ query }) =>
      filtrarServicios(
        servicios.filter((s) => query.get("soloActivos") === "false" || s.activo),
        { tipo: query.get("tipo") ?? undefined, texto: query.get("texto") ?? undefined },
      ).map(copia),
    "GET /api/servicios/:codigo": ({ params }) =>
      copia(buscar(params.codigo)) ?? no(`El servicio ${params.codigo} no existe.`),
    "POST /api/servicios": ({ cuerpo }) => {
      const nuevo = {
        activo: true,
        destacado: false,
        ...cuerpo,
        codigo: cuerpo.codigo.toUpperCase(),
      };
      servicios.push(nuevo);
      return copia(nuevo);
    },
    "PATCH /api/servicios/:codigo": ({ params, cuerpo }) => {
      const servicio = buscar(params.codigo);
      if (!servicio) return no(`El servicio ${params.codigo} no existe.`);
      Object.assign(servicio, cuerpo);
      return copia(servicio);
    },
    "PATCH /api/servicios/:codigo/estado": ({ params, cuerpo }) => {
      const servicio = buscar(params.codigo);
      if (!servicio) return no(`El servicio ${params.codigo} no existe.`);
      servicio.activo = cuerpo.activo;
      return copia(servicio);
    },
  };
}

// ms-citas con estado, con las mismas reglas que aplica el backend (RN-02 a RN-08, RN-10 a
// RN-13, RN-18 a RN-22 y RN-35). Usa las funciones de utils/citas.js, así la agenda que calcula
// coincide con la del asistente. Quién pide sale del token, como en ms-citas.
const ACCIONES_POR_ROL = {
  PACIENTE: ["CANCELADA"],
  NUTRICIONISTA: ["ATENDIDA", "INASISTENCIA"],
  SECRETARIA: ["CONFIRMADA", "CANCELADA", "INASISTENCIA"],
  ADMIN: ["CONFIRMADA", "CANCELADA", "ATENDIDA", "INASISTENCIA"],
};
const MENSAJE_24H =
  "Solo puedes cancelar o reprogramar con más de 24 horas de anticipación. Llama a la clínica.";

export function citasConEstado({ citas = citasSemilla, pagos = pagosSemilla } = {}) {
  const estado = { citas: structuredClone(citas), pagos: structuredClone(pagos) };
  const actor = (token) => {
    const id = subDe(token ?? "");
    const usuario = usuariosSemilla.find((u) => u.id === id);
    return usuario ? { id, rol: usuario.rol, nutricionistaId: usuario.nutricionistaId } : null;
  };
  const buscar = (id) => estado.citas.find((c) => c.id === id);
  const propia = (quien, cita) =>
    (quien.rol !== "PACIENTE" || cita.pacienteId === quien.id) &&
    (quien.rol !== "NUTRICIONISTA" || cita.nutricionistaId === quien.nutricionistaId);
  const nutricionista = (id) => nutricionistasSemilla.find((n) => n.id === id);
  const libres = (nutricionistaId, fecha, duracion, excluir) =>
    nutricionista(nutricionistaId)
      ? utilsCitas.horariosDisponibles(
          nutricionista(nutricionistaId),
          fecha,
          estado.citas.filter((c) => c.id !== excluir),
          duracion,
          new Date(),
        )
      : [];
  const siguiente = (lista, prefijo) =>
    `${prefijo}${String(lista.reduce((m, x) => Math.max(m, Number(x.id.slice(1)) || 0), 0) + 1).padStart(4, "0")}`;
  const historial = (cita, a, por) => [
    ...cita.historial,
    { fecha: new Date().toISOString(), de: cita.estado, a, por },
  ];

  const rutas = {
    "GET /api/citas/mias": ({ token }) =>
      copia(estado.citas.filter((c) => c.pacienteId === actor(token)?.id)),
    "GET /api/citas/agenda": ({ token, query }) =>
      copia(
        utilsCitas.filtrarCitas(estado.citas, {
          nutricionistaId: actor(token)?.nutricionistaId,
          desde: query.get("desde") ?? undefined,
          hasta: query.get("hasta") ?? undefined,
        }),
      ),
    "GET /api/citas": ({ query }) =>
      copia(utilsCitas.filtrarCitas(estado.citas, Object.fromEntries(query))),
    "GET /api/citas/estadisticas": ({ query }) =>
      utilsCitas.calcularEstadisticas(
        estado.citas,
        query.get("desde"),
        query.get("hasta"),
        nutricionistasSemilla.map((n) => n.id),
      ),
    "GET /api/citas/:id": ({ params, token }) => {
      const cita = buscar(params.id);
      if (!cita) return no(`La cita ${params.id} no existe.`);
      const quien = actor(token);
      if (quien && !propia(quien, cita)) return errorApi(403, "Esa cita no es tuya.");
      return copia(cita);
    },
    "PATCH /api/citas/:id/estado": ({ params, cuerpo, token }) => {
      const cita = buscar(params.id);
      const quien = actor(token);
      if (!quien) return errorApi(401, "Debes iniciar sesión.");
      if (!cita) return no(`La cita ${params.id} no existe.`);
      if (!propia(quien, cita)) return errorApi(403, "Esa cita no es tuya.");
      if (!(ACCIONES_POR_ROL[quien.rol] ?? []).includes(cuerpo.estado)) {
        return errorApi(403, "Tu rol no puede hacer ese cambio en la cita.");
      }
      if (!utilsCitas.puedeTransicionar(cita.estado, cuerpo.estado)) {
        return errorApi(
          409,
          `No se puede pasar una cita ${cita.estado.toLowerCase()} a ${cuerpo.estado.toLowerCase()}.`,
        );
      }
      if (quien.rol === "PACIENTE" && !utilsCitas.puedeCancelar(cita, new Date())) {
        return errorApi(409, MENSAJE_24H);
      }
      cita.historial = historial(cita, cuerpo.estado, quien.id);
      cita.estado = cuerpo.estado;
      const pago = estado.pagos.find((p) => p.id === cita.pagoId);
      if (cuerpo.estado === "CANCELADA" && pago) pago.estado = "REEMBOLSADO";
      return copia(cita);
    },
    "PATCH /api/citas/:id/reprogramar": ({ params, cuerpo, token }) => {
      const cita = buscar(params.id);
      const quien = actor(token);
      if (!quien) return errorApi(401, "Debes iniciar sesión.");
      if (!cita) return no(`La cita ${params.id} no existe.`);
      if (quien.rol === "NUTRICIONISTA") return errorApi(403, "Tu rol no puede reprogramar citas.");
      if (!propia(quien, cita)) return errorApi(403, "Esa cita no es tuya.");
      if (!utilsCitas.ESTADOS_QUE_OCUPAN.includes(cita.estado)) {
        return errorApi(409, "Solo se puede reprogramar una cita pendiente o confirmada.");
      }
      if (quien.rol === "PACIENTE" && !utilsCitas.puedeCancelar(cita, new Date())) {
        return errorApi(409, MENSAJE_24H);
      }
      if (
        !libres(cita.nutricionistaId, cuerpo.fecha, cita.duracionMin, cita.id).includes(cuerpo.hora)
      ) {
        return errorApi(409, "Esa hora no está disponible con este nutricionista. Elige otra.", {
          hora: "Esa hora no está disponible con este nutricionista. Elige otra.",
        });
      }
      cita.historial = historial(cita, "PENDIENTE", quien.id);
      Object.assign(cita, { fecha: cuerpo.fecha, hora: cuerpo.hora, estado: "PENDIENTE" });
      return copia(cita);
    },
    "POST /api/citas": ({ cuerpo, token }) => {
      const quien = actor(token);
      if (!quien) return errorApi(401, "Debes iniciar sesión.");
      const errores = validarPago(cuerpo.tarjeta ?? {});
      if (Object.keys(errores).length > 0)
        return errorApi(400, "Revisa los datos de la tarjeta.", errores);
      const servicio = serviciosSemilla.find((s) => s.codigo === cuerpo.servicioCodigo);
      if (
        !libres(cuerpo.nutricionistaId, cuerpo.fecha, servicio?.duracionMin ?? 30).includes(
          cuerpo.hora,
        )
      ) {
        return errorApi(409, "Esa hora no está disponible con este nutricionista. Elige otra.", {
          hora: "Esa hora no está disponible con este nutricionista. Elige otra.",
        });
      }
      const resultado = simularPago(cuerpo.tarjeta.numero);
      const pago = {
        id: siguiente(estado.pagos, "P"),
        pacienteId: quien.id,
        monto: servicio?.precio ?? 0,
        ultimos4: soloDigitos(cuerpo.tarjeta.numero).slice(-4),
        estado: resultado.estado,
        motivo: resultado.motivo ?? null,
        citaId: null,
        fecha: new Date().toISOString(),
      };
      estado.pagos.push(pago);
      if (resultado.estado !== "APROBADO") return errorApi(402, resultado.motivo);
      const cita = {
        id: siguiente(estado.citas, "C"),
        pacienteId: quien.id,
        nutricionistaId: cuerpo.nutricionistaId,
        servicioCodigo: cuerpo.servicioCodigo,
        fecha: cuerpo.fecha,
        hora: cuerpo.hora,
        duracionMin: servicio?.duracionMin ?? null,
        motivo: cuerpo.motivo.trim(),
        estado: "PENDIENTE",
        pagoId: pago.id,
        historial: [],
        creadaEn: new Date().toISOString().slice(0, 10),
      };
      pago.citaId = cita.id;
      estado.citas.push(cita);
      return respuesta(201, copia(cita));
    },
    "DELETE /api/citas/:id": ({ params }) => {
      const cita = buscar(params.id);
      if (!cita) return no(`La cita ${params.id} no existe.`);
      if (cita.estado !== "CANCELADA")
        return errorApi(409, "Solo se puede eliminar una cita cancelada.");
      estado.citas = estado.citas.filter((c) => c.id !== params.id);
      return undefined;
    },
    "GET /api/disponibilidad": ({ query }) =>
      libres(
        query.get("nutricionistaId"),
        query.get("fecha"),
        Number(query.get("duracion") ?? 30),
        query.get("excluir"),
      ),
    "GET /api/disponibilidad/proximas": ({ query }) =>
      utilsCitas.buscarProximasHorasLibres(
        nutricionistasSemilla,
        estado.citas,
        new Date(),
        Number(query.get("cantidad")),
      ),
    "GET /api/pagos": ({ query }) => {
      const ids = query.get("citaIds")?.split(",");
      return copia(ids ? estado.pagos.filter((p) => ids.includes(p.citaId)) : estado.pagos);
    },
    "GET /api/pagos/:id": ({ params }) =>
      copia(estado.pagos.find((p) => p.id === params.id)) ?? no(`El pago ${params.id} no existe.`),
  };
  return { rutas, estado };
}

// Los 3 microservicios falsos juntos (lecturas + ms-citas con estado). Devuelve funciones para
// preparar datos sin pasar por la UI, como haría un INSERT en la base de prueba:
//   const ms = backendCompleto(); ms.citas.crear({...}); ms.pagos.obtener("P0006");
export function backendCompleto({ citas, pagos } = {}) {
  const msCitas = citasConEstado({ citas, pagos });
  const { estado } = msCitas;
  const api = simularApi({ ...backendDeLectura(), ...msCitas.rutas });
  const siguiente = (lista, prefijo) =>
    `${prefijo}${String(lista.reduce((m, x) => Math.max(m, Number(x.id.slice(1)) || 0), 0) + 1).padStart(4, "0")}`;
  return {
    api,
    estado,
    citas: {
      listar: () => copia(estado.citas),
      obtener: (id) => copia(estado.citas.find((c) => c.id === id)) ?? null,
      crear(datos) {
        const cita = {
          id: siguiente(estado.citas, "C"),
          duracionMin: null,
          pagoId: null,
          historial: [],
          creadaEn: new Date().toISOString().slice(0, 10),
          ...datos,
          motivo: String(datos.motivo ?? "").trim(),
          estado: "PENDIENTE",
        };
        estado.citas.push(cita);
        return copia(cita);
      },
      cambiarEstado(id, nuevo, por = null) {
        const cita = estado.citas.find((c) => c.id === id);
        cita.historial = [
          ...cita.historial,
          { fecha: new Date().toISOString(), de: cita.estado, a: nuevo, por },
        ];
        cita.estado = nuevo;
        return copia(cita);
      },
      vaciar() {
        estado.citas.length = 0;
      },
    },
    pagos: {
      obtener: (id) => copia(estado.pagos.find((p) => p.id === id)) ?? null,
      crear(datos) {
        const pago = {
          id: siguiente(estado.pagos, "P"),
          citaId: null,
          fecha: new Date().toISOString(),
          ...datos,
        };
        estado.pagos.push(pago);
        return copia(pago);
      },
      actualizar(id, cambios) {
        const pago = estado.pagos.find((p) => p.id === id);
        Object.assign(pago, cambios);
        return copia(pago);
      },
    },
  };
}
