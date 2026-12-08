package cl.duoc.nutrivida.citas.config;

import static org.assertj.core.api.Assertions.assertThat;

import cl.duoc.nutrivida.citas.client.ClinicaClient;
import cl.duoc.nutrivida.citas.client.ClinicaHttp;
import cl.duoc.nutrivida.citas.client.UsuariosClient;
import cl.duoc.nutrivida.citas.client.UsuariosHttp;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;

/** Con application.properties la app arma los clientes HTTP; no existe otra implementación. */
@SpringBootTest
class ClinicaEnLaAppTest {

    @Autowired @Qualifier("clinicaClient") ClinicaClient clinica;
    @Autowired @Qualifier("usuariosClient") UsuariosClient usuarios;

    @Test
    @DisplayName("la app arranca con los clientes HTTP de ms-clinica y ms-usuarios")
    void bean() {
        assertThat(clinica).isInstanceOf(ClinicaHttp.class);
        assertThat(usuarios).isInstanceOf(UsuariosHttp.class);
    }
}
