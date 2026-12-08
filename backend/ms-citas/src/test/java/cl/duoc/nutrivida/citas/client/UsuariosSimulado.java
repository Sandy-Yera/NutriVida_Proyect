package cl.duoc.nutrivida.citas.client;

import java.util.Map;

/**
 * Doble de prueba de ms-usuarios con las 9 cuentas activas de EP2. Un usuario que no está en la
 * lista queda DESCONOCIDA. Solo existe en src/test: la app siempre llama a ms-usuarios por HTTP.
 */
public class UsuariosSimulado implements UsuariosClient {

    private static final Map<String, Boolean> ACTIVOS = Map.of(
            "U001", true,   // admin
            "U002", true,   // secretaria
            "U010", true, "U011", true, "U012", true, "U013", true,   // nutricionistas
            "U100", true, "U101", true, "U102", true);                // pacientes

    @Override
    public EstadoCuenta estado(String usuarioId) {
        Boolean activo = usuarioId == null ? null : ACTIVOS.get(usuarioId);
        if (activo == null) return EstadoCuenta.DESCONOCIDA;
        return activo ? EstadoCuenta.ACTIVA : EstadoCuenta.DESACTIVADA;
    }
}
