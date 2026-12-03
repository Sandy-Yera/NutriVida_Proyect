package cl.duoc.nutrivida.citas.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import cl.duoc.nutrivida.citas.client.ClinicaHttp;
import java.time.Duration;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** R6: ms-citas habla con ms-clinica solo por HTTP; sin URL no arranca. */
class ClinicaConfigTest {

    static final Duration ESPERA = Duration.ofSeconds(1);

    @Test
    @DisplayName("con URL (con o sin / final) el cliente es HTTP")
    void conUrl() {
        assertThat(ClinicaConfig.crear("http://ms-clinica:8083", ESPERA)).isInstanceOf(ClinicaHttp.class);
        assertThat(ClinicaConfig.crear(" http://ms-clinica:8083/ ", ESPERA)).isInstanceOf(ClinicaHttp.class);
    }

    @Test
    @DisplayName("sin URL no arranca y dice qué variable falta: no hay datos de respaldo")
    void sinUrl() {
        assertThatThrownBy(() -> ClinicaConfig.crear(" ", ESPERA))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("NUTRIVIDA_CLINICA_URL");
        assertThatThrownBy(() -> ClinicaConfig.crear(null, ESPERA))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("limpiarUrl quita espacios y la / final")
    void limpiar() {
        assertThat(ClinicaConfig.limpiarUrl(" http://a:1// ")).isEqualTo("http://a:1");
        assertThat(ClinicaConfig.limpiarUrl(null)).isEmpty();
    }
}
