package cl.duoc.nutrivida.citas.config;

import cl.duoc.nutrivida.citas.client.ClinicaClient;
import cl.duoc.nutrivida.citas.client.ClinicaHttp;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Cliente de ms-clinica (R6): siempre por HTTP a NUTRIVIDA_CLINICA_URL (en Docker,
 * http://ms-clinica:8083). Si ms-clinica no responde, ms-citas devuelve 503: no hay datos de
 * respaldo. Al arrancar deja en el log "ms-clinica: modo HTTP …", que revisa scripts/verificar.ps1.
 */
@Configuration
public class ClinicaConfig {

    private static final Logger log = LoggerFactory.getLogger(ClinicaConfig.class);

    @Bean
    public ClinicaClient clinicaClient(@Value("${nutrivida.clinica.url:}") String url,
            @Value("${nutrivida.clinica.espera-ms:3000}") long esperaMs) {
        return crear(url, Duration.ofMillis(esperaMs));
    }

    static ClinicaClient crear(String url, Duration espera) {
        String base = limpiarUrl(url);
        if (base.isEmpty()) {
            throw new IllegalStateException(
                    "Falta NUTRIVIDA_CLINICA_URL (por ejemplo http://ms-clinica:8083): ms-citas no tiene datos de respaldo.");
        }
        log.info("ms-clinica: modo HTTP {}", base);
        return new ClinicaHttp(base, espera);
    }

    /** La URL sin espacios ni "/" final; vacía si no hay. */
    static String limpiarUrl(String url) {
        return url == null ? "" : url.trim().replaceAll("/+$", "");
    }
}
