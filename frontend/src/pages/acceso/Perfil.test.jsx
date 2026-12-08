import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import Perfil from "./Perfil.jsx";
import LayoutPrincipal from "../../layouts/LayoutPrincipal.jsx";
import { SESIONES, entrarComo, errorApi, simularApi } from "../../test/apiFalsa.js";

// ms-usuarios falso con la cuenta de Javiera (U100).
let cuenta;
let api;

function simularMsUsuarios() {
  cuenta = {
    id: "U100",
    nombre: "Javiera",
    apellido: "Soto",
    rut: "19.876.543-0",
    correo: "javiera.soto@correo.cl",
    telefono: "+56 9 2222 0100",
    fechaNacimiento: "1997-04-14",
    rol: "PACIENTE",
    nutricionistaId: null,
    activo: true,
  };
  let clave = "Paciente2026!";
  api = simularApi({
    "GET /api/auth/me": () => cuenta,
    "GET /api/usuarios/U100": () => cuenta,
    "PATCH /api/usuarios/U100": ({ cuerpo }) => {
      cuenta = { ...cuenta, ...cuerpo };
      return cuenta;
    },
    "PUT /api/usuarios/U100/clave": ({ cuerpo }) => {
      if (cuerpo.claveActual !== clave) {
        return errorApi(400, "La contraseña actual no es correcta.", {
          claveActual: "La contraseña actual no es correcta.",
        });
      }
      clave = cuerpo.claveNueva;
      return cuenta;
    },
  });
  return () => clave;
}

function renderizarPerfil() {
  render(
    <MemoryRouter initialEntries={["/perfil"]}>
      <Routes>
        <Route element={<LayoutPrincipal />}>
          <Route path="/perfil" element={<Perfil />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function barraSuperior() {
  return within(screen.getByRole("navigation", { name: "Navegación principal" }));
}

describe("Perfil", () => {
  let claveActual;
  beforeEach(() => {
    entrarComo(SESIONES.PACIENTE);
    claveActual = simularMsUsuarios();
  });

  it("guarda los datos, los mantiene y la barra superior muestra el nombre nuevo", async () => {
    renderizarPerfil();
    const nombre = await screen.findByLabelText("Nombre");

    expect(screen.getByText("19.876.543-0")).toBeInTheDocument();

    fireEvent.change(nombre, { target: { value: "Javiera Andrea" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar datos" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Datos actualizados.");
    expect(barraSuperior().getByRole("button", { name: "Javiera Andrea" })).toBeInTheDocument();
    expect(cuenta.nombre).toBe("Javiera Andrea");
    expect(api.pedidos().find((p) => p.metodo === "PATCH").cuerpo).toMatchObject({
      nombre: "Javiera Andrea",
    });
  });

  it("cambia la contraseña solo con la actual correcta y luego limpia el formulario", async () => {
    renderizarPerfil();
    await screen.findByLabelText("Contraseña actual");

    fireEvent.change(screen.getByLabelText("Contraseña actual"), {
      target: { value: "Mala2026!" },
    });
    fireEvent.change(screen.getByLabelText("Nueva contraseña"), {
      target: { value: "Nueva2027!" },
    });
    fireEvent.change(screen.getByLabelText("Repite la nueva contraseña"), {
      target: { value: "Nueva2027!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));

    expect(await screen.findByText("La contraseña actual no es correcta.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Contraseña actual"), {
      target: { value: "Paciente2026!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Contraseña actualizada.");
    expect(screen.getByLabelText("Nueva contraseña")).toHaveValue("");
    expect(claveActual()).toBe("Nueva2027!");
  });
});
