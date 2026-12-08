package cl.duoc.nutrivida.citas.config;

import cl.duoc.nutrivida.citas.client.UsuariosClient;
import cl.duoc.nutrivida.citas.client.UsuariosHttp;
import java.time.Clock;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Cliente de ms-usuarios (R8): siempre por HTTP a NUTRIVIDA_USUARIOS_URL (en Docker,
 * http://ms-usuarios:8081). Si ms-usuarios no responde, 503: no hay cuentas de respaldo.
 * También define el reloj de la clínica: los services leen "ahora" de aquí, así las pruebas
 * pueden fijar la fecha.
 */
@Configuration
public class UsuariosConfig {

    private static final Logger log = LoggerFactory.getLogger(UsuariosConfig.class);

    @Bean
    public UsuariosClient usuariosClient(@Value("${nutrivida.usuarios.url:}") String url,
            @Value("${nutrivida.usuarios.espera-ms:3000}") long esperaMs) {
        return crear(url, Duration.ofMillis(esperaMs));
    }

    @Bean
    public Clock reloj() {
        return Clock.system(cl.duoc.nutrivida.citas.service.ReglasCita.ZONA);
    }

    static UsuariosClient crear(String url, Duration espera) {
        String base = ClinicaConfig.limpiarUrl(url);
        if (base.isEmpty()) {
            throw new IllegalStateException(
                    "Falta NUTRIVIDA_USUARIOS_URL (por ejemplo http://ms-usuarios:8081): ms-citas no tiene cuentas de respaldo.");
        }
        log.info("ms-usuarios: modo HTTP {}", base);
        return new UsuariosHttp(base, espera);
    }
}
