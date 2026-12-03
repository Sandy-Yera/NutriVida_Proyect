import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import AvisoConexion from "./AvisoConexion.jsx";
import Servicios from "../../pages/clinica/Servicios.jsx";
import { listarServicios } from "../../services/serviciosService.js";
import { backendDeLectura, errorApi, simularApi, sinServidor } from "../../test/apiFalsa.js";

// Prueba adicional del EFT: con el backend detenido la app informa el error y no muestra datos.
describe("AvisoConexion", () => {
  it("con el backend apagado avisa el error; la vista no muestra el catálogo ni queda cargando sin aviso", async () => {
    sinServidor();
    render(
      <MemoryRouter>
        <AvisoConexion />
        <Servicios />
      </MemoryRouter>,
    );

    const avisos = await screen.findAllByRole("alert");
    expect(avisos.length).toBeGreaterThanOrEqual(1);
    expect(avisos[0]).toHaveTextContent(/conectar con el servidor/i);
    expect(screen.queryByText("Primera consulta nutricional")).not.toBeInTheDocument();
  });

  it("un 503 también se informa y el aviso se va cuando el servidor vuelve a responder", async () => {
    simularApi({ "GET /api/servicios": errorApi(503, "ms-clinica no responde.") });
    render(<AvisoConexion />);

    await expect(listarServicios()).rejects.toMatchObject({ estado: 503 });
    expect(await screen.findByRole("alert")).toHaveTextContent(/no está disponible/);

    simularApi(backendDeLectura());
    await listarServicios();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
