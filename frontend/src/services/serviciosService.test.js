import { describe, expect, it } from "vitest";
import {
  actualizarFotoNutricionista,
  listarNutricionistas,
  listarServicios,
  obtenerServicio,
  registrarContacto,
} from "./serviciosService.js";
import { errorApi, simularApi, sinServidor } from "../test/apiFalsa.js";
import { serviciosSemilla } from "../test/datos/servicios.js";

// El catálogo viene solo de ms-clinica: sin servidor, el error sube a la vista (no hay semillas).
describe("serviciosService sin datos locales", () => {
  it("lista y busca servicios en ms-clinica; un código que no existe da null", async () => {
    const api = simularApi({
      "GET /api/servicios": serviciosSemilla,
      "GET /api/servicios/CN001": serviciosSemilla[0],
      "GET /api/servicios/XX999": errorApi(404, "El servicio XX999 no existe."),
    });

    expect(await listarServicios({ tipo: "CONSULTA" })).toHaveLength(serviciosSemilla.length);
    expect(api.pedidos()[0].query).toEqual({ tipo: "CONSULTA" });
    expect((await obtenerServicio("CN001")).nombre).toBe("Primera consulta nutricional");
    expect(await obtenerServicio("XX999")).toBeNull();
  });

  it("si ms-clinica no responde, el catálogo y los nutricionistas informan el error", async () => {
    sinServidor();
    await expect(listarServicios()).rejects.toMatchObject({ codigo: "SIN_CONEXION" });
    await expect(listarNutricionistas()).rejects.toMatchObject({ codigo: "SIN_CONEXION" });
  });

  it("el contacto siempre va a POST /api/contactos y sin servidor no se guarda en el navegador", async () => {
    const api = simularApi({ "POST /api/contactos": (p) => ({ id: "CT003", ...p.cuerpo }) });
    const datos = {
      nombre: "Ana",
      correo: "ana@correo.cl",
      motivo: "Planes y precios",
      mensaje: "Hola, consulto por planes.",
    };
    expect((await registrarContacto(datos)).id).toBe("CT003");
    expect(api.pedidos()[0]).toMatchObject({
      metodo: "POST",
      ruta: "/api/contactos",
      cuerpo: datos,
    });

    sinServidor();
    await expect(registrarContacto(datos)).rejects.toMatchObject({ codigo: "SIN_CONEXION" });
    expect(localStorage.length).toBe(0);
  });

  it("la foto se valida antes de enviarla: tipo no soportado o más de 2 MB", async () => {
    const api = simularApi({});
    const gif = new File(["x"], "foto.gif", { type: "image/gif" });
    const grande = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "foto.jpg", {
      type: "image/jpeg",
    });
    await expect(actualizarFotoNutricionista("NUT001", gif)).rejects.toMatchObject({
      codigo: "TIPO_NO_SOPORTADO",
    });
    await expect(actualizarFotoNutricionista("NUT001", grande)).rejects.toMatchObject({
      codigo: "MUY_GRANDE",
    });
    expect(api.fetch).not.toHaveBeenCalled();
  });
});
