package cl.duoc.nutrivida.clinica;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import cl.duoc.nutrivida.clinica.security.JwtService;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.MountableFile;

/**
 * Persistencia real: MySQL 8.4 en un contenedor, con las tablas y semillas de database/*.sql y
 * ddl-auto=validate. Se crea y edita un servicio y se crea y elimina un contacto por la API; cada
 * paso se comprueba con SQL directo a nutrivida_clinica. Corre con mvnw verify y necesita Docker.
 */
@SpringBootTest(properties = {"spring.jpa.hibernate.ddl-auto=validate", "spring.sql.init.mode=never",
        "spring.jpa.defer-datasource-initialization=false"})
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
                + "/nutrivida_clinica?serverTimezone=America/Santiago&allowPublicKeyRetrieval=true&useSSL=false");
        registro.add("spring.datasource.username", MYSQL::getUsername);
        registro.add("spring.datasource.password", MYSQL::getPassword);
    }

    @Autowired WebApplicationContext contexto;
    @Autowired JwtService jwt;
    @Autowired JdbcTemplate sql;

    static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder p, String cuerpo) {
        return p.contentType(MediaType.APPLICATION_JSON).content(cuerpo);
    }

    @Test
    @DisplayName("servicio creado y editado, contacto creado y eliminado: cada cambio queda en MySQL")
    void crudEnMysql() throws Exception {
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(contexto).apply(springSecurity()).build();
        String admin = ApoyoApi.admin(jwt);
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM servicio", Integer.class))
                .as("los 18 servicios de database/03_clinica.sql").isEqualTo(18);

        mvc.perform(json(post("/api/servicios"), """
                {"codigo":"CN006","tipo":"CONSULTA","nombre":"Consulta geriátrica","duracionMin":40,
                 "modalidad":"Presencial","precio":30000,"descripcion":"Plan adaptado a mayores de 65 años."}""")
                .header("Authorization", admin)).andExpect(status().isCreated());
        assertThat(sql.queryForObject("SELECT precio FROM servicio WHERE codigo = 'CN006'", Integer.class)).isEqualTo(30000);
        assertThat(sql.queryForObject("SELECT nombre FROM servicio WHERE codigo = 'CN006'", String.class))
                .as("las tildes llegan bien a la base (utf8mb4)").isEqualTo("Consulta geriátrica");

        mvc.perform(json(patch("/api/servicios/CN006"), "{\"precio\":32000}").header("Authorization", admin))
                .andExpect(status().isOk());
        assertThat(sql.queryForObject("SELECT precio FROM servicio WHERE codigo = 'CN006'", Integer.class)).isEqualTo(32000);

        String contacto = mvc.perform(json(post("/api/contactos"), """
                {"nombre":"Ana Pérez","correo":"ana@correo.cl","telefono":"+56 9 1234 5678",
                 "motivo":"Planes y precios","mensaje":"¿Tienen planes para deportistas?"}"""))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = JsonPath.read(contacto, "$.id");
        assertThat(sql.queryForObject("SELECT correo FROM contacto WHERE id = ?", String.class, id)).isEqualTo("ana@correo.cl");

        mvc.perform(delete("/api/contactos/" + id).header("Authorization", admin)).andExpect(status().isNoContent());
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM contacto WHERE id = ?", Integer.class, id)).isZero();
    }
}
