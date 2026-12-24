package io.github.szino.timeledger.web;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.szino.timeledger.support.Http;
import java.io.IOException;
import java.net.ServerSocket;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.core.env.Environment;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * The process starts while the database is unreachable: the platform's first deploy, or an outage
 * of the database, must not keep the pods from starting.
 */
@SpringBootTest(
    webEnvironment = WebEnvironment.RANDOM_PORT,
    properties = "management.server.port=0")
class NoDatabaseAtStartIT {

  @DynamicPropertySource
  static void unreachableDatabase(DynamicPropertyRegistry registry) throws IOException {
    int freePort;
    try (ServerSocket socket = new ServerSocket(0)) {
      freePort = socket.getLocalPort(); // closed again: nothing listens there
    }
    int port = freePort;
    registry.add("timeledger.db.host", () -> "127.0.0.1");
    registry.add("timeledger.db.port", () -> port);
    registry.add("timeledger.db.name", () -> "timeledger");
    registry.add("timeledger.db.user", () -> "timeledger_app");
    registry.add("timeledger.db.password", () -> "unused");
    registry.add("timeledger.db.sslmode", () -> "disable");
  }

  @Autowired Environment environment;

  @Test
  void startsAndIsAliveButNotReady() {
    Http http = new Http(environment);
    assertThat(http.management("/healthz").statusCode()).isEqualTo(200);
    assertThat(http.management("/readyz").statusCode()).isEqualTo(503);
  }
}
