import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import Planes from "./Planes.jsx";
import { serviciosSemilla } from "../../test/datos/servicios.js";
import { backendDeLectura, simularApi } from "../../test/apiFalsa.js";

// Microservicios falsos con los datos de prueba (ver src/test/apiFalsa.js).
beforeEach(() => {
  simularApi(backendDeLectura());
});

// ms-clinica responde el servicio como desactivado (activo: false).
function desactivar(codigo) {
  const rutas = backendDeLectura();
  const servicios = serviciosSemilla.map((s) =>
    s.codigo === codigo ? { ...s, activo: false } : s,
  );
  simularApi({
    ...rutas,
    "GET /api/servicios": ({ query }) =>
      servicios
        .filter((s) => query.get("soloActivos") === "false" || s.activo)
        .filter((s) => !query.get("tipo") || s.tipo === query.get("tipo")),
    "GET /api/servicios/:codigo": ({ params }) => servicios.find((s) => s.codigo === params.codigo),
  });
}

function renderizarPlanes() {
  render(
    <MemoryRouter>
      <Planes />
    </MemoryRouter>,
  );
}

describe("Planes", () => {
  it("muestra los 6 planes con su precio y Contratar plan hacia el asistente de citas", async () => {
    renderizarPlanes();

    const contratar = await screen.findAllByRole("link", { name: /^Contratar plan:/ });
    expect(contratar).toHaveLength(6);
    expect(
      screen.getByRole("link", { name: "Contratar plan: Plan pérdida de peso (3 meses)" }),
    ).toHaveAttribute("href", "/citas/solicitar?servicio=PL002");
    expect(screen.getByText("$170.000")).toBeInTheDocument();
  });

  it("lista qué incluye un plan cuando su descripción lo detalla", async () => {
    renderizarPlanes();

    const plan = await screen.findByRole("article", { name: "Plan pérdida de peso (1 mes)" });
    expect(
      within(plan)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Primera consulta",
      "1 control quincenal",
      "Plan alimenticio personalizado",
      "Seguimiento por WhatsApp",
    ]);
  });

  it("un plan desactivado no aparece", async () => {
    desactivar("PL006");
    renderizarPlanes();

    expect(await screen.findAllByRole("article")).toHaveLength(5);
    expect(screen.queryByText("Plan alimentación infantil (2-12 años)")).not.toBeInTheDocument();
  });
});
