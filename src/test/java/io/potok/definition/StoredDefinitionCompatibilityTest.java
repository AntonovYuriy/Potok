package io.potok.definition;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Definitions are stored as jsonb and read back on every run, and the rows in
 * the database were written by the Jackson 2 version of Potok. Jackson 3
 * changed several defaults, so this pins down that the shapes Jackson 2 wrote
 * still read back unchanged: ISO and numeric durations, snake_case names, and
 * absent optional fields.
 */
class StoredDefinitionCompatibilityTest {

    private final JsonMapper mapper = JsonMapper.builder().build();

    @Test
    void readsADefinitionWrittenByJackson2() {
        String stored = """
                {"name":"coins","trigger":{"poll":{"interval":"PT15M","http":{"url":"https://example.com"},
                "fire_when":"changed","extract":{"css":".price","number":true}}},
                "steps":[{"name":"notify","action":"telegram","with":{"text":"{{ poll.value }}"},
                "max_attempts":3,"retry":{"max_attempts":5,"base_delay":"PT10S"},"wait":"PT1H"}]}
                """;

        WorkflowDefinition definition = mapper.readValue(stored, WorkflowDefinition.class);

        assertThat(definition.trigger().poll().interval()).isEqualTo(Duration.ofMinutes(15));
        assertThat(definition.trigger().poll().fireWhen()).isEqualTo("changed");
        assertThat(definition.trigger().poll().extract().asNumber()).isTrue();
        WorkflowDefinition.Step step = definition.steps().get(0);
        assertThat(step.maxAttempts()).isEqualTo(3);
        assertThat(step.retry().baseDelay()).isEqualTo(Duration.ofSeconds(10));
        assertThat(step.retry().maxDelay()).isNull();
        assertThat(step.waitFor()).isEqualTo(Duration.ofHours(1));
        assertThat(step.needs()).isNull();
    }

    @Test
    void readsDurationsStoredAsSeconds() {
        String stored = """
                {"name":"rates","trigger":{"rss":{"interval":900.000000000,"url":"https://example.com/feed"}},
                "steps":[{"name":"a","action":"http","with":{"url":"https://example.com"}}]}
                """;

        WorkflowDefinition definition = mapper.readValue(stored, WorkflowDefinition.class);

        assertThat(definition.trigger().rss().interval()).isEqualTo(Duration.ofMinutes(15));
    }

    @Test
    void writesWhatItReads() {
        String stored = """
                {"name":"w","trigger":{"cron":"0 0 8 * * *"},
                "steps":[{"name":"a","action":"http","with":{"url":"https://example.com"},"wait":"PT30M"}]}
                """;

        WorkflowDefinition definition = mapper.readValue(stored, WorkflowDefinition.class);
        WorkflowDefinition again = mapper.readValue(mapper.writeValueAsString(definition), WorkflowDefinition.class);

        assertThat(again).isEqualTo(definition);
    }
}
