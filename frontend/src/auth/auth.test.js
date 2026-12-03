import { describe, expect, it } from "vitest";
import {
  cerrarSesion,
  ingresar,
  obtenerSesion,
  rutaInicioPorRol,
  tieneRol,
  verificarSesion,
} from "./auth.js";
import { leerToken } from "../services/http.js";
import {
  SESIONES,
  entrarComo,
  errorApi,
  simularApi,
  sinServidor,
  tokenDePrueba,
} from "../test/apiFalsa.js";

const DANIELA = {
  id: "U012",
  nombre: "Daniela",
  apellido: "Morales C.",
  rol: "NUTRICIONISTA",
  nutricionistaId: "NUT003",
};

describe("auth (sesión con el JWT de ms-usuarios)", () => {
  it("ingresar pide el token a ms-usuarios y guarda solo id, nombre, rol y nutricionistaId", async () => {
    const api = simularApi({
      "POST /api/auth/login": { token: tokenDePrueba("U012"), usuario: DANIELA },
    });

    const resultado = await ingresar("DMORALES@nutrivida.cl", "Nutri2026!");

    expect(resultado.ok).toBe(true);
    expect(api.pedidos()[0].cuerpo).toEqual({
      correo: "DMORALES@nutrivida.cl",
      clave: "Nutri2026!",
    });
    expect(leerToken()).toBe(tokenDePrueba("U012"));
    expect(JSON.parse(localStorage.getItem("usuarioActual"))).toEqual({
      id: "U012",
      nombre: "Daniela",
      rol: "NUTRICIONISTA",
      nutricionistaId: "NUT003",
    });
  });

  it("una clave incorrecta o una cuenta desactivada no crean sesión y muestran el mensaje del backend", async () => {
    simularApi({ "POST /api/auth/login": errorApi(401, "Correo o contraseña incorrectos.") });
    expect(await ingresar("admin@nutrivida.cl", "admin2026!")).toEqual({
      ok: false,
      error: "Correo o contraseña incorrectos.",
    });
    expect(obtenerSesion()).toBeNull();

    simularApi({
      "POST /api/auth/login": errorApi(403, "Tu cuenta está desactivada. Contacta a la clínica."),
    });
    expect((await ingresar("pedro.lagos@correo.cl", "Paciente2026!")).error).toBe(
      "Tu cuenta está desactivada. Contacta a la clínica.",
    );
  });

  it("sin servidor no hay login local: informa que no se pudo conectar", async () => {
    sinServidor();
    const resultado = await ingresar("admin@nutrivida.cl", "Admin2026!");
    expect(resultado.ok).toBe(false);
    expect(resultado.error).toMatch(/conectar/i);
    expect(obtenerSesion()).toBeNull();
  });

  it("sin token o con el token vencido no hay sesión", () => {
    localStorage.setItem("usuarioActual", JSON.stringify(SESIONES.ADMIN));
    expect(obtenerSesion()).toBeNull();

    entrarComo(SESIONES.ADMIN, { horas: -1 });
    expect(obtenerSesion()).toBeNull();
    expect(localStorage.getItem("usuarioActual")).toBeNull();
  });

  it("verificarSesion cierra la sesión si /api/auth/me responde 401 y la mantiene si no hay conexión", async () => {
    entrarComo(SESIONES.PACIENTE_101);
    sinServidor();
    expect(await verificarSesion()).toEqual(SESIONES.PACIENTE_101);

    simularApi({ "GET /api/auth/me": errorApi(401, "Tu cuenta está desactivada.") });
    expect(await verificarSesion()).toBeNull();
    expect(obtenerSesion()).toBeNull();
  });

  it("tieneRol responde según la sesión y cerrarSesion la elimina", () => {
    entrarComo(SESIONES.SECRETARIA);

    expect(tieneRol("SECRETARIA", "ADMIN")).toBe(true);
    expect(tieneRol("ADMIN")).toBe(false);

    cerrarSesion();

    expect(tieneRol("SECRETARIA")).toBe(false);
    expect(leerToken()).toBeNull();
  });

  it("lleva a cada rol a su vista de inicio", () => {
    expect(rutaInicioPorRol("ADMIN")).toBe("/admin");
    expect(rutaInicioPorRol("SECRETARIA")).toBe("/secretaria/agenda");
    expect(rutaInicioPorRol("NUTRICIONISTA")).toBe("/nutricionista/agenda");
    expect(rutaInicioPorRol("PACIENTE")).toBe("/mis-citas");
    expect(rutaInicioPorRol("OTRO")).toBe("/");
  });
});
