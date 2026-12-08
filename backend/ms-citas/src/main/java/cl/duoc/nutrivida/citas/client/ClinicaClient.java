package cl.duoc.nutrivida.citas.client;

import cl.duoc.nutrivida.citas.dto.HorarioNutricionista;
import cl.duoc.nutrivida.citas.dto.ServicioClinica;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Lo que ms-citas necesita de ms-clinica (Catalina): el horario de cada nutricionista y la
 * duración, el precio y la modalidad de cada servicio. ms-citas no guarda una copia de esos
 * datos, porque su dueño es ms-clinica (no hay claves foráneas entre esquemas, contrato §1).
 *
 * <p>En la app la implementación es {@link ClinicaHttp} (REST a ms-clinica, 503 si no responde).
 * Las pruebas usan un doble con las semillas de EP2 (ClinicaSimulada, en src/test). Los services
 * (R7) dependen de esta interfaz.
 */
public interface ClinicaClient {

    /** Todos los nutricionistas con su jornada. */
    List<HorarioNutricionista> nutricionistas();

    /** Todo el catálogo de servicios. */
    List<ServicioClinica> servicios();

    default Optional<HorarioNutricionista> nutricionista(String id) {
        return nutricionistas().stream().filter(n -> n.id().equals(id)).findFirst();
    }

    default Optional<ServicioClinica> servicio(String codigo) {
        return servicios().stream().filter(s -> s.codigo().equals(codigo)).findFirst();
    }

    /** RN-16: códigos de los servicios no presenciales (hoy solo CN004), para ReglasCita.puedeAgendarTeleconsulta. */
    default Set<String> codigosNoPresenciales() {
        return servicios().stream()
                .filter(s -> !s.esPresencial())
                .map(ServicioClinica::codigo)
                .collect(Collectors.toUnmodifiableSet());
    }
}
