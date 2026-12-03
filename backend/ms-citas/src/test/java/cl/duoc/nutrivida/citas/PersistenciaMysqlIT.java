package cl.duoc.nutrivida.citas;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import cl.duoc.nutrivida.citas.security.JwtService;
import cl.duoc.nutrivida.citas.security.UsuarioAutenticado;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.MountableFile;

/**
 * Persistencia real: MySQL 8.4 en un contenedor, con las tablas y semillas de database/*.sql y
 * ddl-auto=validate. Se reserva, reprograma, cancela y elimina una cita por la API y cada paso
 * se comprueba con SQL directo a nutrivida_citas. Corre con mvnw verify y necesita Docker.
 */
@SpringBootTest(properties = {"spring.jpa.hibernate.ddl-auto=validate", "spring.sql.init.mode=never"})
@Import(ApoyoApi.class)
@Testcontainers(disabledWithoutDocker = true)
class PersistenciaMysqlIT {

    @Container
    static final MySQLContainer MYSQL = new MySQLContainer("mysql:8.4")
            .withCopyFileToContainer(MountableFile.forHostPath("../../database"), "/docker-entrypoint-initdb.d")
            .withCommand("--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci");

    @DynamicPropertySource
    static void base(DynamicPropertyRegistry registro) {
        registro.add("spring.datasource.url", () -> "jdbc:mysql://" + MYSQL.getHost() + ":" + MYSQL.getMappedPort(3306)
                + "/nutrivida_citas?serverTimezone=America/Santiago&allowPublicKeyRetrieval=true&useSSL=false");
        registro.add("spring.datasource.username", MYSQL::getUsername);
        registro.add("spring.datasource.password", MYSQL::getPassword);
    }

    @Autowired WebApplicationContext contexto;
    @Autowired JwtService jwt;
    @Autowired JdbcTemplate sql;

    String token(String id, String rol) {
        return "Bearer " + jwt.generar(new UsuarioAutenticado(id, rol, id, null));
    }

    @Test
    @DisplayName("reservar, reprogramar, cancelar y eliminar: cada cambio queda en las tablas cita y pago")
    void ciclo() throws Exception {
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(contexto).apply(springSecurity()).build();
        String paciente = token("U100", "PACIENTE");
        String admin = token("U001", "ADMIN");
        int semillas = sql.queryForObject("SELECT COUNT(*) FROM cita", Integer.class);
        assertThat(semillas).as("las citas de database/02_citas.sql").isPositive();

        String creada = mvc.perform(post("/api/citas").header("Authorization", paciente).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"servicioCodigo":"CN002","nutricionistaId":"NUT001","fecha":"2026-11-18","hora":"15:00",
                         "motivo":"Prueba de persistencia","tarjeta":{"titular":"Javiera Soto",
                         "numero":"4242 4242 4242 4242","vencimiento":"12/28","cvv":"123"}}"""))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = JsonPath.read(creada, "$.id");
        assertThat(sql.queryForMap("SELECT estado, TIME_FORMAT(hora, '%H:%i') AS hora FROM cita WHERE id = ?", id))
                .containsEntry("estado", "PENDIENTE").containsEntry("hora", "15:00");
        assertThat(sql.queryForObject("SELECT p.estado FROM pago p JOIN cita c ON c.pago_id = p.id WHERE c.id = ?",
                String.class, id)).isEqualTo("APROBADO");

        mvc.perform(patch("/api/citas/" + id + "/reprogramar").header("Authorization", paciente)
                .contentType(MediaType.APPLICATION_JSON).content("{\"fecha\":\"2026-11-18\",\"hora\":\"16:00\"}"))
                .andExpect(status().isOk());
        assertThat(sql.queryForObject("SELECT TIME_FORMAT(hora, '%H:%i') FROM cita WHERE id = ?", String.class, id))
                .isEqualTo("16:00");

        mvc.perform(patch("/api/citas/" + id + "/estado").header("Authorization", paciente)
                .contentType(MediaType.APPLICATION_JSON).content("{\"estado\":\"CANCELADA\"}"))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/citas/" + id).header("Authorization", admin)).andExpect(status().isNoContent());
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM cita WHERE id = ?", Integer.class, id)).isZero();
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM cita", Integer.class)).isEqualTo(semillas);
    }
}
