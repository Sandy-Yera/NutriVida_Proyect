package cl.duoc.nutrivida.citas.client;

/**
 * Lo que ms-citas pregunta a ms-usuarios (Gabriel): si la cuenta del token sigue activa.
 * Decisión del equipo (13/11): un usuario desactivado pierde el acceso al instante, aunque su
 * JWT de 8 h siga vigente. El token solo dice quién es; si puede entrar lo dice ms-usuarios.
 *
 * <p>En la app la implementación es {@link UsuariosHttp} (503 si ms-usuarios no responde). Las
 * pruebas usan un doble con las cuentas de EP2 (UsuariosSimulado, en src/test).
 */
public interface UsuariosClient {

    enum EstadoCuenta {
        ACTIVA,
        DESACTIVADA,
        /** Solo en el doble de prueba: un usuario que no está en sus cuentas. */
        DESCONOCIDA
    }

    EstadoCuenta estado(String usuarioId);
}
