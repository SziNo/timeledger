package io.github.szino.timeledger.support;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** The PostgreSQL of the integration tests: the same major version as production. */
public final class TestDatabase {

  /** postgres:18.7, pinned by digest, so every run uses the same image. */
  public static final DockerImageName IMAGE =
      DockerImageName.parse(
              "postgres@sha256:5bf055c7e002b432aea71501b03b09c53097f68e4456a87529efb48637fae579")
          .asCompatibleSubstituteFor("postgres");

  private TestDatabase() {}

  public static PostgreSQLContainer newContainer() {
    return new PostgreSQLContainer(IMAGE);
  }

  /** Sets the TIMELEDGER_DB_* settings, as the environment variables would. */
  public static void register(DynamicPropertyRegistry registry, PostgreSQLContainer postgres) {
    registry.add("timeledger.db.host", postgres::getHost);
    registry.add("timeledger.db.port", () -> postgres.getMappedPort(5432));
    registry.add("timeledger.db.name", postgres::getDatabaseName);
    registry.add("timeledger.db.user", postgres::getUsername);
    registry.add("timeledger.db.password", postgres::getPassword);
    registry.add("timeledger.db.sslmode", () -> "disable");
  }
}
