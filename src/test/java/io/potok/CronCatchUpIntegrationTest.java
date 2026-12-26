package io.potok;

import io.potok.trigger.CronTriggerScheduler;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A scheduled run missed while the instance was down fires once when it is
 * back (2026-12-02..25: Potok slept and the morning reminder never fired).
 */
class CronCatchUpIntegrationTest extends IntegrationTestBase {

    @Autowired
    CronTriggerScheduler scheduler;

    @Autowired
    JdbcClient jdbc;

    private String create(String name) {
        var created = postYaml("/api/workflows", """
                name: %s
                trigger:
                  cron: "0 * * * *"
                steps:
                  - { name: a, action: http, with: { url: "https://example.com" } }
                """.formatted(name));
        return (String) created.getBody().get("id");
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> executionsOf(String workflowId) {
        return rest.getForObject("/api/executions?workflowId=" + workflowId + "&size=20", List.class);
    }

    @Test
    void aRunMissedWhileDownFiresOnceWhenBack() {
        String id = create("catch-up-missed");
        // pretend the workflow has existed, unchanged, since before the last full hour
        jdbc.sql("update workflow set updated_at = now() - interval '3 hours' where id = cast(:id as uuid)")
                .param("id", id).update();

        scheduler.refresh();
        scheduler.refresh();

        List<Map<String, Object>> runs = executionsOf(id);
        assertThat(runs).hasSize(1);
        @SuppressWarnings("unchecked")
        Map<String, Object> trigger = (Map<String, Object>) runs.get(0).get("triggerInfo");
        assertThat(trigger).containsEntry("type", "cron").containsEntry("catchUp", true)
                .containsKey("scheduledFor");
    }

    @Test
    void aWorkflowCreatedAfterTheLastRunTimeDoesNotFireRetroactively() {
        String id = create("catch-up-fresh");

        scheduler.refresh();

        assertThat(executionsOf(id)).isEmpty();
    }
}
