package cl.duoc.nutrivida.usuarios;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.MountableFile;

/**
 * Persistencia real: MySQL 8.4 en un contenedor, con las tablas y semillas de database/*.sql y
 * ddl-auto=validate (si una entidad no calza con el script, la prueba no arranca). Se crea,
 * edita y elimina una cuenta por la API y cada paso se comprueba con SQL directo a la tabla.
 * Corre con mvnw verify y necesita Docker.
 */
@SpringBootTest(properties = {"spring.jpa.hibernate.ddl-auto=validate", "spring.sql.init.mode=never"})
@ActiveProfiles("mysql")
@Testcontainers(disabledWithoutDocker = true)
class PersistenciaMysqlIT {

    @Container
    static final MySQLContainer MYSQL = new MySQLContainer("mysql:8.4")
            .withCopyFileToContainer(MountableFile.forHostPath("../../database"), "/docker-entrypoint-initdb.d")
            .withCommand("--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci");

    @DynamicPropertySource
    static void base(DynamicPropertyRegistry registro) {
        registro.add("spring.datasource.url", () -> "jdbc:mysql://" + MYSQL.getHost() + ":" + MYSQL.getMappedPort(3306)
                + "/nutrivida_usuarios?serverTimezone=America/Santiago&allowPublicKeyRetrieval=true&useSSL=false");
        registro.add("spring.datasource.username", MYSQL::getUsername);
        registro.add("spring.datasource.password", MYSQL::getPassword);
    }

    @Autowired WebApplicationContext contexto;
    @Autowired JdbcTemplate sql;

    static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder p, String cuerpo) {
        return p.contentType(MediaType.APPLICATION_JSON).content(cuerpo);
    }

    @Test
    @DisplayName("login con una cuenta de la base, crear, editar y eliminar: cada cambio queda en la tabla usuario")
    void crudEnMysql() throws Exception {
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(contexto).apply(springSecurity()).build();

        // Login con la cuenta demo que insertó database/01_usuarios.sql (clave con hash BCrypt).
        String login = mvc.perform(json(post("/api/auth/login"), "{\"correo\":\"admin@nutrivida.cl\",\"clave\":\"Admin2026!\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String admin = "Bearer " + JsonPath.read(login, "$.token");

        String creada = mvc.perform(json(post("/api/usuarios"), """
                {"nombre":"Prueba","apellido":"Persistencia","rut":"11.111.111-1","correo":"prueba@correo.cl",
                 "telefono":"+56 9 3333 0001","rol":"PACIENTE","clave":"Clave2026!"}""").header("Authorization", admin))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = JsonPath.read(creada, "$.id");
        assertThat(sql.queryForObject("SELECT telefono FROM usuario WHERE id = ?", String.class, id))
                .isEqualTo("+56 9 3333 0001");
        assertThat(sql.queryForObject("SELECT LENGTH(clave) FROM usuario WHERE id = ?", Integer.class, id))
                .as("la clave se guarda como hash BCrypt").isEqualTo(60);

        mvc.perform(json(patch("/api/usuarios/" + id), "{\"telefono\":\"+56 9 3333 0002\"}").header("Authorization", admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.telefono").value("+56 9 3333 0002"));
        assertThat(sql.queryForObject("SELECT telefono FROM usuario WHERE id = ?", String.class, id))
                .isEqualTo("+56 9 3333 0002");

        mvc.perform(json(patch("/api/usuarios/" + id + "/estado"), "{\"activo\":false}").header("Authorization", admin))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/usuarios/" + id).header("Authorization", admin)).andExpect(status().isNoContent());
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM usuario WHERE id = ?", Integer.class, id)).isZero();
    }
}
