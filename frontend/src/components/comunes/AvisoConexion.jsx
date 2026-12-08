import { useEffect, useState } from "react";
import { EVENTO_CONEXION } from "../../services/http.js";

// Aviso global: si un microservicio no responde, cualquier vista lo informa aquí (y la acción no
// se da por hecha). Desaparece en cuanto una petición vuelve a funcionar.
export default function AvisoConexion() {
  const [mensaje, setMensaje] = useState("");

  useEffect(() => {
    function alCambiar(evento) {
      setMensaje(evento.detail?.ok ? "" : (evento.detail?.mensaje ?? ""));
    }
    window.addEventListener(EVENTO_CONEXION, alCambiar);
    return () => window.removeEventListener(EVENTO_CONEXION, alCambiar);
  }, []);

  if (!mensaje) return null;
  return (
    <div className="alert alert-danger rounded-0 mb-0 text-center sticky-top" role="alert">
      <i className="bi bi-wifi-off me-2" aria-hidden="true" />
      {mensaje}
    </div>
  );
}
