import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import ConsejoDetalle from "./ConsejoDetalle.jsx";
import { backendDeLectura, simularApi } from "../../test/apiFalsa.js";

// Microservicios falsos con los datos de prueba (ver src/test/apiFalsa.js).
beforeEach(() => {
  simularApi(backendDeLectura());
});

function renderizarEn(ruta) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="/consejos/:id" element={<ConsejoDetalle />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ConsejoDetalle", () => {
  it("lee el id con useParams y muestra el consejo con la invitación a agendar con su autora", async () => {
    renderizarEn("/consejos/colaciones-jornada-laboral");

    // El consejo llega desde articulosService (async), por eso se espera con findBy.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Colaciones para la jornada laboral" }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Por Daniela Morales C\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Solicitar cita con Daniela" })).toHaveAttribute(
      "href",
      "/citas/solicitar?nutricionista=NUT003",
    );
  });

  it("con un id que no existe muestra el aviso y el enlace a la lista", async () => {
    renderizarEn("/consejos/no-existe");

    expect(await screen.findByText("El consejo que buscas no existe.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver todos los consejos" })).toHaveAttribute(
      "href",
      "/consejos",
    );
  });
});
