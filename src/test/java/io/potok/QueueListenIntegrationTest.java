package io.potok;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * With workers idle on a long poll, a webhook still starts at once: the
 * enqueue NOTIFYs and the listener wakes them (LISTEN/NOTIFY).
 */
class QueueListenIntegrationTest extends IntegrationTestBase {

    @DynamicPropertySource
    static void slowPolling(DynamicPropertyRegistry registry) {
        registry.add("potok.queue.poll-interval", () -> "PT30S");
        registry.add("potok.queue.idle-poll-cap", () -> "PT30S");
    }

    @Test
    void aWebhookRunStartsWithoutWaitingForThePoll() throws InterruptedException {
        postYaml("/api/workflows", """
                name: listen-wakeup
                trigger:
                  webhook: { path: "listen-wakeup" }
                steps:
                  - name: skipped
                    action: http
                    if: "{{ trigger.payload.x }} == 'never'"
                    with: { url: "https://example.com" }
                """);
        Thread.sleep(2_000); // let the workers go idle on their 30 s poll

        var accepted = postJson("/hooks/listen-wakeup", Map.of("x", "now"));
        String executionId = (String) accepted.getBody().get("executionId");

        await().atMost(Duration.ofSeconds(8)).untilAsserted(() ->
                assertThat(getExecution(executionId).get("status")).isEqualTo("SUCCEEDED"));
    }
}
