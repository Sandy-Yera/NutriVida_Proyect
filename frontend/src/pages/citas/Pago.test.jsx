import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Pago from "./Pago.jsx";
import SesionExpirada from "../../components/comunes/SesionExpirada.jsx";
import { guardarReserva } from "../../data/reservaData.js";
import {
  horariosDisponibles,
  pagarYCrearCita,
  puedeAgendarTeleconsulta,
} from "../../services/citasService.js";
import { EVENTO_SESION_EXPIRADA } from "../../services/http.js";
import { aFechaIso } from "../../utils/formato.js";
import {
  SESIONES,
  backendDeLectura,
  entrarComo,
  simularApi,
  sinServidor,
} from "../../test/apiFalsa.js";

// R9: Pago.jsx hace una sola llamada (pagarYCrearCita → POST /api/citas): ms-citas valida, cobra
// y crea la cita en una transacción. El servicio y el nutricionista vienen de ms-clinica (falso).
vi.mock("../../services/citasService.js", () => ({
  horariosDisponibles: vi.fn(),
  pagarYCrearCita: vi.fn(),
  puedeAgendarTeleconsulta: vi.fn(),
}));

function fechaEnDiezDias() {
  const dia = new Date();
  dia.setDate(dia.getDate() + 10);
  return aFechaIso(dia);
}

const reserva = {
  servicioCodigo: "CN001",
  nutricionistaId: "NUT003",
  fecha: fechaEnDiezDias(),
  hora: "10:00",
  motivo: "Quiero ordenar mi alimentación",
  paso: 4,
};

function Error_() {
  return <p>Pago rechazado: {useLocation().state?.motivo}</p>;
}

function renderizar() {
  render(
    <MemoryRouter initialEntries={["/citas/pago"]}>
      <Routes>
        <Route path="/citas/pago" element={<Pago />} />
        <Route path="/citas/pago/error" element={<Error_ />} />
        <Route path="/citas/pago/exito/:citaId" element={<p>Pantalla de éxito</p>} />
        <Route path="/citas/solicitar" element={<p>Pantalla del asistente</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function pagarCon(numero) {
  await screen.findByLabelText("Número de tarjeta");
  fireEvent.change(screen.getByLabelText("Nombre del titular"), { target: { value: "Ana Pérez" } });
  fireEvent.change(screen.getByLabelText("Número de tarjeta"), { target: { value: numero } });
  fireEvent.change(screen.getByLabelText("Vencimiento (MM/AA)"), { target: { value: "12/30" } });
  fireEvent.change(screen.getByLabelText("CVV"), { target: { value: "123" } });
  fireEvent.click(screen.getByRole("button", { name: /Pagar/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  simularApi(backendDeLectura());
  entrarComo(SESIONES.PACIENTE_102);
  guardarReserva("U102", reserva);
  horariosDisponibles.mockResolvedValue(["10:00"]);
  puedeAgendarTeleconsulta.mockResolvedValue(false);
});

afterEach(() => {
  sessionStorage.clear();
});

describe("Pago (R9, S-04)", () => {
  it("una sola llamada con la reserva y la tarjeta; aprobada → éxito y borra la reserva", async () => {
    pagarYCrearCita.mockResolvedValue({ aprobado: true, cita: { id: "C0006" } });
    renderizar();
    await pagarCon("4242 4242 4242 4242");

    expect(await screen.findByText("Pantalla de éxito")).toBeInTheDocument();
    expect(pagarYCrearCita).toHaveBeenCalledTimes(1);
    expect(pagarYCrearCita).toHaveBeenCalledWith({
      reserva: expect.objectContaining({ hora: "10:00", servicioCodigo: "CN001" }),
      tarjeta: expect.objectContaining({ numero: "4242 4242 4242 4242", cvv: "123" }),
    });
    expect(sessionStorage.getItem("nv_reserva")).toBeNull();
  });

  it("402 → pantalla de pago rechazado con el motivo del backend; la reserva se conserva", async () => {
    pagarYCrearCita.mockResolvedValue({ aprobado: false, motivo: "El banco rechazó la tarjeta." });
    renderizar();
    await pagarCon("4000 0000 0000 0002");

    expect(
      await screen.findByText("Pago rechazado: El banco rechazó la tarjeta."),
    ).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem("nv_reserva"))).toMatchObject({ hora: "10:00" });
  });

  it("un 409 de la hora se muestra arriba del formulario y aclara que no hubo cobro", async () => {
    const error = new Error("Esa hora no está disponible con este nutricionista. Elige otra.");
    error.errores = { hora: error.message };
    pagarYCrearCita.mockRejectedValue(error);
    renderizar();
    await pagarCon("4242 4242 4242 4242");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Elige otra. No se hizo ningún cobro.",
    );
    expect(screen.getByRole("button", { name: /Pagar/ })).toBeEnabled();
  });

  it("los errores de la tarjeta del backend van bajo cada campo", async () => {
    const error = new Error("Revisa los datos de la tarjeta.");
    error.errores = { vencimiento: "La tarjeta está vencida." };
    pagarYCrearCita.mockRejectedValue(error);
    renderizar();
    await pagarCon("4242 4242 4242 4242");

    expect(await screen.findByText("La tarjeta está vencida.")).toBeInTheDocument();
  });

  it("muestra el aviso de pago simulado y el monto del servicio en el botón (RN-21, RN-23)", async () => {
    renderizar();

    expect(
      await screen.findByText("Pago simulado: no se envían datos a ningún banco."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pagar/ })).toHaveTextContent("Pagar $35.000");
  });

  it("deshabilita el botón mientras ms-citas procesa (RN-21)", async () => {
    pagarYCrearCita.mockReturnValue(new Promise(() => {}));
    renderizar();
    await pagarCon("4242 4242 4242 4242");

    expect(await screen.findByRole("button", { name: "Procesando pago..." })).toBeDisabled();
  });

  it("no llama al backend si la tarjeta no es válida y muestra el error del campo (RN-18)", async () => {
    renderizar();
    await pagarCon("4242 4242 4242 4241");

    expect(screen.getByRole("alert")).toHaveTextContent("no es válido");
    expect(pagarYCrearCita).not.toHaveBeenCalled();
  });

  it("no ofrece pagar si la hora ya no está disponible (RN-10)", async () => {
    horariosDisponibles.mockResolvedValue(["09:30"]);
    renderizar();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La hora 10:00 ya no está disponible",
    );
    expect(screen.queryByLabelText("Número de tarjeta")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Volver a la solicitud" }));
    expect(await screen.findByText("Pantalla del asistente")).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem("nv_reserva"))).toMatchObject({ paso: 3 });
    expect(pagarYCrearCita).not.toHaveBeenCalled();
  });

  it("con ms-clinica apagado informa el error y no ofrece pagar", async () => {
    sinServidor();
    renderizar();

    expect(await screen.findByRole("alert")).toHaveTextContent(/conectar/i);
    expect(screen.queryByLabelText("Número de tarjeta")).not.toBeInTheDocument();
  });

  it("sin una solicitud en curso ofrece ir a solicitar una cita (RN-32)", () => {
    sessionStorage.clear();
    renderizar();

    expect(screen.getByText("No tienes una solicitud de cita en curso.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Solicitar cita" })).toHaveAttribute(
      "href",
      "/citas/solicitar",
    );
  });
});

describe("SesionExpirada (R9: 401 → /login)", () => {
  it("al recibir el aviso de apiFetch lleva a /login recordando de dónde venía", async () => {
    function Login() {
      const { state } = useLocation();
      return (
        <p>
          Login desde {state?.desde} · {state?.aviso}
        </p>
      );
    }
    render(
      <MemoryRouter initialEntries={["/mis-citas?vista=proximas"]}>
        <SesionExpirada />
        <Routes>
          <Route path="/mis-citas" element={<p>Mis citas</p>} />
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>,
    );

    window.dispatchEvent(
      new CustomEvent(EVENTO_SESION_EXPIRADA, {
        detail: "Tu cuenta está desactivada. Contacta a la clínica.",
      }),
    );

    expect(
      await screen.findByText(
        "Login desde /mis-citas?vista=proximas · Tu cuenta está desactivada. Contacta a la clínica.",
      ),
    ).toBeInTheDocument();
  });
});
