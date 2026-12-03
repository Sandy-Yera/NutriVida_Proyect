import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cambiarEstado,
  estadisticas,
  horariosDisponibles,
  listarCitas,
  obtenerCita,
  pagarYCrearCita,
  proximasHorasLibres,
  reprogramarCita,
} from "./citasService.js";
import { listarPagos, obtenerPago } from "./pagosService.js";
import { SESIONES, entrarComo, sinServidor } from "../test/apiFalsa.js";

// R9: los services de citas y pagos contra un ms-citas simulado con fetch. El token es el del
// login real (G-32): entrarComo() lo deja guardado como lo haría Login.jsx.

const CITA = {
  id: "C0006",
  pacienteId: "U100",
  nutricionistaId: "NUT001",
  servicioCodigo: "CN002",
  fecha: "2026-11-25",
  hora: "10:00",
  duracionMin: 30,
  motivo: "Control mensual de peso",
  estado: "PENDIENTE",
  pagoId: "P0006",
  historial: [],
  creadaEn: "2026-11-12",
};

// Respuestas por "MÉTODO ruta" (sin query). Lo que no está responde 404 con el JSON común.
let rutas;
let fetchMock;

function responder(status, cuerpo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => (cuerpo === undefined ? "" : "application/json") },
    json: async () => cuerpo,
  };
}

function llamadas() {
  return fetchMock.mock.calls.map(([url, opciones]) => ({
    url,
    metodo: opciones?.method ?? "GET",
    token: opciones?.headers?.Authorization,
    cuerpo: opciones?.body ? JSON.parse(opciones.body) : undefined,
  }));
}

const aApi = () => llamadas();

beforeEach(() => {
  rutas = {};
  fetchMock = vi.fn(async (url, opciones) => {
    const clave = `${opciones?.method ?? "GET"} ${url.split("?")[0]}`;
    const [status, cuerpo] = rutas[clave] ?? [
      404,
      { status: 404, mensaje: "La ruta solicitada no existe." },
    ];
    return responder(status, cuerpo);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API: token del login", () => {
  it("usa el token guardado por el login y no pide /api/dev/token", async () => {
    entrarComo(SESIONES.PACIENTE);
    rutas["GET /api/citas/mias"] = [200, [CITA]];

    await listarCitas({ pacienteId: "U100" });

    expect(llamadas().map((l) => l.url)).toEqual(["/api/citas/mias"]);
    expect(llamadas()[0].token).toBe(`Bearer ${localStorage.getItem("tokenSesion")}`);
  });
});

describe("API: citasService", () => {
  it("cada rol lista por su ruta del contrato §6 y se aplican los mismos filtros", async () => {
    rutas["GET /api/citas/mias"] = [200, [CITA, { ...CITA, id: "C0007", estado: "CANCELADA" }]];
    rutas["GET /api/citas/agenda"] = [200, [CITA]];
    rutas["GET /api/citas"] = [200, [CITA]];

    entrarComo(SESIONES.PACIENTE);
    expect(await listarCitas({ pacienteId: "U100", estado: "PENDIENTE" })).toEqual([CITA]);

    entrarComo(SESIONES.NUTRICIONISTA);
    await listarCitas({ nutricionistaId: "NUT001", desde: "2026-11-23", hasta: "2026-11-29" });

    entrarComo(SESIONES.SECRETARIA);
    await listarCitas({ estado: "PENDIENTE" });

    expect(aApi().map((l) => l.url)).toEqual([
      "/api/citas/mias",
      "/api/citas/agenda?desde=2026-11-23&hasta=2026-11-29",
      "/api/citas?estado=PENDIENTE",
    ]);
  });

  it("obtenerCita devuelve null con 404", async () => {
    entrarComo(SESIONES.SECRETARIA);
    rutas["GET /api/citas/C0006"] = [200, CITA];

    expect(await obtenerCita("C0006")).toEqual(CITA);
    expect(await obtenerCita("C9999")).toBeNull();
  });

  it("pagarYCrearCita: una sola llamada con la reserva y la tarjeta; 201 → aprobado", async () => {
    entrarComo(SESIONES.PACIENTE);
    rutas["POST /api/citas"] = [201, CITA];
    const reserva = {
      servicioCodigo: "CN002",
      nutricionistaId: "NUT001",
      fecha: "2026-11-25",
      hora: "10:00",
      motivo: "Control mensual de peso",
      paso: 4,
    };
    const tarjeta = {
      titular: "Javiera Soto",
      numero: "4242 4242 4242 4242",
      vencimiento: "12/28",
      cvv: "123",
    };

    expect(await pagarYCrearCita({ reserva, tarjeta })).toEqual({ aprobado: true, cita: CITA });
    const [post] = aApi();
    expect(post.metodo).toBe("POST");
    expect(post.cuerpo).toEqual({
      servicioCodigo: "CN002",
      nutricionistaId: "NUT001",
      fecha: "2026-11-25",
      hora: "10:00",
      motivo: "Control mensual de peso",
      tarjeta,
    });
  });

  it("pagarYCrearCita: 402 → { aprobado: false, motivo }; 409 se lanza con su campo", async () => {
    entrarComo(SESIONES.PACIENTE);
    const reserva = {
      servicioCodigo: "CN002",
      nutricionistaId: "NUT001",
      fecha: "2026-11-25",
      hora: "10:00",
      motivo: "x",
    };
    rutas["POST /api/citas"] = [402, { status: 402, mensaje: "El banco rechazó la tarjeta." }];
    expect(await pagarYCrearCita({ reserva, tarjeta: {} })).toEqual({
      aprobado: false,
      motivo: "El banco rechazó la tarjeta.",
    });

    rutas["POST /api/citas"] = [
      409,
      {
        status: 409,
        mensaje: "Esa hora no está disponible.",
        errores: { hora: "Esa hora no está disponible." },
      },
    ];
    await expect(pagarYCrearCita({ reserva, tarjeta: {} })).rejects.toMatchObject({
      estado: 409,
      campo: "hora",
    });
  });

  it("cambiarEstado y reprogramarCita mandan solo el dato que cambia: el usuario sale del token", async () => {
    entrarComo(SESIONES.SECRETARIA);
    rutas["PATCH /api/citas/C0006/estado"] = [200, { ...CITA, estado: "CONFIRMADA" }];
    rutas["PATCH /api/citas/C0006/reprogramar"] = [200, { ...CITA, hora: "11:00" }];

    expect((await cambiarEstado("C0006", "CONFIRMADA", "U002")).estado).toBe("CONFIRMADA");
    expect((await reprogramarCita("C0006", "2026-11-25", "11:00", "U002")).hora).toBe("11:00");
    expect(aApi().map((l) => [l.metodo, l.cuerpo])).toEqual([
      ["PATCH", { estado: "CONFIRMADA" }],
      ["PATCH", { fecha: "2026-11-25", hora: "11:00" }],
    ]);
  });

  it("disponibilidad y próximas horas son públicas: sin token ni puente", async () => {
    rutas["GET /api/disponibilidad"] = [200, ["09:00", "09:30"]];
    rutas["GET /api/disponibilidad/proximas"] = [
      200,
      [{ nutricionistaId: "NUT003", fecha: "2026-11-16", hora: "08:30" }],
    ];

    expect(await horariosDisponibles("NUT001", "2026-11-25", 50, "C0006")).toEqual([
      "09:00",
      "09:30",
    ]);
    expect(await proximasHorasLibres(6)).toHaveLength(1);
    expect(llamadas().map((l) => l.url)).toEqual([
      "/api/disponibilidad?nutricionistaId=NUT001&fecha=2026-11-25&duracion=50&excluir=C0006",
      "/api/disponibilidad/proximas?cantidad=6",
    ]);
    expect(llamadas().every((l) => l.token === undefined)).toBe(true);
  });

  it("estadisticas va a /api/citas/estadisticas con el período", async () => {
    entrarComo(SESIONES.ADMIN);
    rutas["GET /api/citas/estadisticas"] = [200, { total: 0 }];

    expect(await estadisticas("2026-11-01", "2026-11-30")).toEqual({ total: 0 });
    expect(aApi()[0].url).toBe("/api/citas/estadisticas?desde=2026-11-01&hasta=2026-11-30");
  });

  it("si ms-citas no responde, las citas informan el error y no se inventan datos", async () => {
    entrarComo(SESIONES.PACIENTE);
    sinServidor();
    await expect(listarCitas({ pacienteId: "U100" })).rejects.toMatchObject({
      codigo: "SIN_CONEXION",
    });
    await expect(horariosDisponibles("NUT001", "2026-11-25")).rejects.toMatchObject({
      codigo: "SIN_CONEXION",
    });
  });
});

describe("API: pagosService", () => {
  it("comprobante y lista del admin se leen de ms-citas", async () => {
    entrarComo(SESIONES.ADMIN);
    rutas["GET /api/pagos/P0006"] = [200, { id: "P0006", citaId: "C0006" }];
    rutas["GET /api/pagos"] = [200, []];

    expect(await obtenerPago("P0006")).toMatchObject({ citaId: "C0006" });
    expect(await obtenerPago("P9999")).toBeNull();
    await listarPagos({ citaIds: ["C0001", "C0006"] });
    expect(aApi().at(-1).url).toBe("/api/pagos?citaIds=C0001%2CC0006");
  });
});
