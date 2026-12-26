package io.potok;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.time.Duration;

import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.ok;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.awaitility.Awaitility.await;

/** While alive, Potok pings the heartbeat URL — the monitor alarms when it stops. */
class HeartbeatIntegrationTest extends IntegrationTestBase {

    @DynamicPropertySource
    static void heartbeat(DynamicPropertyRegistry registry) {
        registry.add("potok.heartbeat.url", () -> WIRE_MOCK.baseUrl() + "/api/push/test-token");
        registry.add("potok.heartbeat.interval", () -> "PT1S");
    }

    @Test
    void pingsTheMonitorWhileAlive() {
        WIRE_MOCK.stubFor(get(urlPathEqualTo("/api/push/test-token")).willReturn(ok()));
        await().atMost(Duration.ofSeconds(60)).untilAsserted(() ->
                WIRE_MOCK.verify(getRequestedFor(urlPathEqualTo("/api/push/test-token"))));
    }
}
