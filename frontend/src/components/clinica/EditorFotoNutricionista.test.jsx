import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EditorFotoNutricionista from "./EditorFotoNutricionista.jsx";
import { SESIONES, entrarComo, errorApi, simularApi, subDe } from "../../test/apiFalsa.js";
import { nutricionistasSemilla } from "../../test/datos/nutricionistas.js";

// ms-clinica falso: PUT de la foto. Solo el propio nutricionista (U010) puede cambiarla.
beforeEach(() => {
  simularApi({
    "PUT /api/nutricionistas/NUT001/foto": ({ token }) =>
      subDe(token) === "U010"
        ? { ...nutricionistasSemilla[0], fotoUrl: "data:image/png;base64,YWJj" }
        : errorApi(403, "Solo puedes cambiar tu propia foto."),
  });
});

function abrir(onCambio = vi.fn()) {
  render(<EditorFotoNutricionista nutricionista={nutricionistasSemilla[0]} onCambio={onCambio} />);
  return onCambio;
}

const png = new File(["abc"], "foto.png", { type: "image/png" });

describe("EditorFotoNutricionista", () => {
  it("sin foto muestra las iniciales y no deja guardar hasta elegir un archivo", () => {
    entrarComo(SESIONES.NUTRICIONISTA);
    abrir();

    expect(screen.getByRole("img", { name: "Carolina Fuentes M., sin foto" })).toHaveTextContent(
      "CF",
    );
    expect(screen.getByRole("button", { name: "Guardar foto" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Quitar foto" })).not.toBeInTheDocument();
  });

  it("avisa si el archivo no es una imagen permitida, sin llamar al service", () => {
    entrarComo(SESIONES.NUTRICIONISTA);
    const onCambio = abrir();

    fireEvent.change(screen.getByLabelText("Elegir foto"), {
      target: { files: [new File(["x"], "a.gif", { type: "image/gif" })] },
    });

    expect(screen.getByRole("alert")).toHaveTextContent("La foto debe ser JPG, PNG o WebP.");
    expect(screen.getByRole("button", { name: "Guardar foto" })).toBeDisabled();
    expect(onCambio).not.toHaveBeenCalled();
  });

  it("guarda la foto elegida y avisa al padre con el nutricionista actualizado", async () => {
    entrarComo(SESIONES.NUTRICIONISTA);
    const onCambio = abrir();

    fireEvent.change(screen.getByLabelText("Elegir foto"), { target: { files: [png] } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar foto" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Foto actualizada.");
    expect(onCambio).toHaveBeenCalledWith(
      expect.objectContaining({ id: "NUT001", fotoUrl: "data:image/png;base64,YWJj" }),
    );
  });

  it("muestra el error del service si no tiene permiso (otro nutricionista)", async () => {
    entrarComo(SESIONES.NUTRICIONISTA_3); // NUT003 intenta cambiar NUT001
    abrir();

    fireEvent.change(screen.getByLabelText("Elegir foto"), { target: { files: [png] } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar foto" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Solo puedes cambiar tu propia foto.",
    );
  });
});
