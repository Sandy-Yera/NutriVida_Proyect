package cl.duoc.nutrivida.citas.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import cl.duoc.nutrivida.citas.client.UsuariosHttp;
import java.time.Duration;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** R8: ms-citas revisa la cuenta en ms-usuarios solo por HTTP; sin URL no arranca. */
class UsuariosConfigTest {

    static final Duration ESPERA = Duration.ofSeconds(1);

    @Test
    @DisplayName("con URL el cliente es HTTP")
    void conUrl() {
        assertThat(UsuariosConfig.crear("http://ms-usuarios:8081/", ESPERA)).isInstanceOf(UsuariosHttp.class);
    }

    @Test
    @DisplayName("sin URL no arranca y nombra la variable que falta")
    void sinUrl() {
        assertThatThrownBy(() -> UsuariosConfig.crear("", ESPERA))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("NUTRIVIDA_USUARIOS_URL");
    }
}
