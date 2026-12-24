package io.github.szino.timeledger;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class TimeledgerApplicationTest {

  @Test
  void anUnknownCommandPrintsTheUsageAndExitsWith64() {
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    int exitCode =
        TimeledgerApplication.dispatch(
            new String[] {"launch-rockets"}, new PrintStream(bytes, true, StandardCharsets.UTF_8));

    assertThat(exitCode).isEqualTo(64);
    assertThat(bytes.toString(StandardCharsets.UTF_8))
        .contains("Unknown command: launch-rockets")
        .contains("api        run the web application")
        .contains("migrate    apply the database migrations")
        .contains("seed-demo  write the demo tenants");
  }
}
