package cl.duoc.nutrivida.citas.config;

import cl.duoc.nutrivida.citas.client.ClinicaClient;
import cl.duoc.nutrivida.citas.client.ClinicaSimulada;
import cl.duoc.nutrivida.citas.client.UsuariosClient;
import cl.duoc.nutrivida.citas.client.UsuariosSimulado;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/**
 * Solo pruebas: en vez de llamar a ms-clinica y ms-usuarios por HTTP, las pruebas de la API usan
 * dobles con las semillas de EP2. La app no tiene estos dobles: ahí solo existe el cliente HTTP.
 */
@Configuration
public class DoblesDePrueba {

    @Bean
    @Primary
    ClinicaClient clinicaDePrueba() {
        return new ClinicaSimulada();
    }

    @Bean
    @Primary
    UsuariosClient usuariosDePrueba() {
        return new UsuariosSimulado();
    }
}
