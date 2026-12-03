import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import Login from "./Login.jsx";
import { SESIONES, errorApi, simularApi, sinServidor, tokenDePrueba } from "../../test/apiFalsa.js";

// ms-usuarios falso: las cuentas demo con su clave; U102 está desactivada.
const CUENTAS = {
  "recepcion@nutrivida.cl": ["Recepcion2026!", SESIONES.SECRETARIA],
  "javiera.soto@correo.cl": ["Paciente2026!", SESIONES.PACIENTE],
  "ana.perez@correo.cl": ["Paciente2026!", null],
};

function loginFalso({ cuerpo }) {
  const [clave, usuario] = CUENTAS[cuerpo.correo] ?? [];
  if (clave !== cuerpo.clave) return errorApi(401, "Correo o contraseña incorrectos.");
  if (!usuario) return errorApi(403, "Tu cuenta está desactivada. Contacta a la clínica.");
  return { token: tokenDePrueba(usuario.id), usuario };
}

function UbicacionActual() {
  const location = useLocation();
  return <p>Estás en {location.pathname + location.search}</p>;
}

function renderizarLogin(entrada = "/login") {
  render(
    <MemoryRouter initialEntries={[entrada]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<UbicacionActual />} />
      </Routes>
    </MemoryRouter>,
  );
}

function ingresar(correo, clave) {
  fireEvent.change(screen.getByLabelText("Correo"), { target: { value: correo } });
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: clave } });
  fireEvent.click(screen.getByRole("button", { name: "Ingresar" }));
}

beforeEach(() => {
  simularApi({ "POST /api/auth/login": loginFalso });
});

describe("Login (G-T3)", () => {
  it("con las credenciales de la secretaria navega a /secretaria/agenda", async () => {
    renderizarLogin();

    ingresar("recepcion@nutrivida.cl", "Recepcion2026!");

    expect(await screen.findByText("Estás en /secretaria/agenda")).toBeInTheDocument();
  });

  it("con una clave incorrecta muestra la alerta y no navega", async () => {
    renderizarLogin();

    ingresar("recepcion@nutrivida.cl", "ClaveMala1");

    expect(await screen.findByRole("alert")).toHaveTextContent("Correo o contraseña incorrectos.");
    expect(screen.getByRole("heading", { name: "Iniciar sesión" })).toBeInTheDocument();
  });
});

describe("Login, casos extra", () => {
  it("pide completar correo y contraseña si falta alguno", () => {
    renderizarLogin();

    ingresar("admin@nutrivida.cl", "");

    expect(screen.getByRole("alert")).toHaveTextContent("Debe completar correo y contraseña.");
  });

  it("avisa cuando la cuenta está desactivada", async () => {
    renderizarLogin();

    ingresar("ana.perez@correo.cl", "Paciente2026!");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Tu cuenta está desactivada. Contacta a la clínica.",
    );
  });

  it("vuelve a la ruta protegida desde la que venía", async () => {
    renderizarLogin({ pathname: "/login", state: { desde: "/citas/solicitar?servicio=CN001" } });

    ingresar("javiera.soto@correo.cl", "Paciente2026!");

    expect(await screen.findByText("Estás en /citas/solicitar?servicio=CN001")).toBeInTheDocument();
  });

  it("con ms-usuarios apagado informa el error y no entra", async () => {
    sinServidor();
    renderizarLogin();

    ingresar("javiera.soto@correo.cl", "Paciente2026!");

    expect(await screen.findByRole("alert")).toHaveTextContent(/conectar/i);
    expect(screen.getByRole("heading", { name: "Iniciar sesión" })).toBeInTheDocument();
  });
});
