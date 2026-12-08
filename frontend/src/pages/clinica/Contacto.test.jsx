import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Contacto from "./Contacto.jsx";
import { simularApi, sinServidor } from "../../test/apiFalsa.js";

vi.mock("../../components/clinica/MapaDiferido.jsx", () => ({
  default: () => <div data-testid="mapa" />,
}));

function enviarMensaje() {
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Pedro Lagos" } });
  fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "pedro@correo.cl" } });
  fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Planes y precios" } });
  fireEvent.change(screen.getByLabelText("Mensaje"), {
    target: { value: "Quiero saber más del plan deportivo." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
}

describe("Contacto", () => {
  it("envía el mensaje a ms-clinica (POST /api/contactos) y muestra el mapa y el botón Cómo llegar", async () => {
    const api = simularApi({ "POST /api/contactos": ({ cuerpo }) => ({ id: "CT003", ...cuerpo }) });
    render(<Contacto />);

    expect(screen.getByTestId("mapa")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cómo llegar" })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&destination=-38.739,-72.599",
    );

    enviarMensaje();

    expect(await screen.findByRole("status")).toHaveTextContent("Mensaje enviado.");
    expect(api.pedidos()[0]).toMatchObject({ metodo: "POST", ruta: "/api/contactos" });
    expect(api.pedidos()[0].cuerpo).toMatchObject({
      nombre: "Pedro Lagos",
      motivo: "Planes y precios",
    });
    expect(localStorage.length).toBe(0);
  });

  it("con ms-clinica apagado avisa el error y no muestra el mensaje como enviado", async () => {
    sinServidor();
    render(<Contacto />);

    enviarMensaje();

    expect(await screen.findByText(/conectar/i)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });
});
