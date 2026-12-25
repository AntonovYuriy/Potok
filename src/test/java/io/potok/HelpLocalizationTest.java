package io.potok;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import io.potok.execution.ExecutionStatus;
import io.potok.execution.StepStatus;
import io.potok.recipient.Recipient;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The dashboard ships in English and Ukrainian. Translations live next to the
 * originals and replace wording only, so these checks keep them from drifting:
 * both dictionaries carry the same keys and placeholders, every key the UI asks
 * for exists, every status the server can report has a label, the help overlays
 * cover every card and form field, and code in the translated docs stays
 * byte-identical to the original.
 */
class HelpLocalizationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Path STATIC = Path.of("src/main/resources/static");
    private static final Pattern PLACEHOLDER = Pattern.compile("\\{(\\w+)}");
    private static final Pattern CODE_BLOCK =
            Pattern.compile("(?ms)^( *)```[^\\n]*\\n.*?^\\1```[ \\t]*$");

    @Test
    void dictionariesHaveTheSameKeysAndPlaceholders() throws IOException {
        JsonNode en = read("i18n/en.json");
        JsonNode uk = read("i18n/uk.json");

        assertThat(fieldNames(uk)).isEqualTo(fieldNames(en));
        for (String key : fieldNames(en)) {
            assertThat(en.path(key).asString()).as("en %s", key).isNotBlank();
            assertThat(uk.path(key).asString()).as("uk %s", key).isNotBlank();
            assertThat(placeholders(uk.path(key).asString()))
                    .as("placeholders of %s", key)
                    .isEqualTo(placeholders(en.path(key).asString()));
        }
    }

    @Test
    void everyKeyTheUiAsksForExists() throws IOException {
        Set<String> known = fieldNames(read("i18n/en.json"));
        Set<String> used = new TreeSet<>();
        try (Stream<Path> scripts = Files.list(STATIC.resolve("js"))) {
            for (Path script : scripts.filter(p -> p.toString().endsWith(".js")).toList()) {
                collect(Files.readString(script), Pattern.compile("\\bt\\('([^']+)'[,)]"), used);
            }
        }
        collect(Files.readString(STATIC.resolve("index.html")),
                Pattern.compile("data-i18n(?:-html|-placeholder|-title)?=\"([^\"]+)\""), used);

        assertThat(used).isNotEmpty();
        assertThat(known).containsAll(used);
    }

    @Test
    void everyStatusTheServerReportsHasALabel() throws IOException {
        JsonNode en = read("i18n/en.json");
        for (ExecutionStatus status : ExecutionStatus.values()) {
            assertThat(en.has("status." + status)).as("status.%s", status).isTrue();
        }
        for (StepStatus status : StepStatus.values()) {
            assertThat(en.has("status." + status)).as("status.%s", status).isTrue();
        }
        for (Recipient.Status status : Recipient.Status.values()) {
            assertThat(en.has("rstatus." + status)).as("rstatus.%s", status).isTrue();
            assertThat(en.has("recipients.empty." + status)).as("recipients.empty.%s", status).isTrue();
        }
    }

    @Test
    void templateOverlayCoversEveryCardAndField() throws IOException {
        JsonNode manifest = read("help/templates.json");
        JsonNode overlay = read("help/templates.uk.json");
        Set<String> ids = new TreeSet<>();

        for (JsonNode card : manifest) {
            String id = card.path("id").asString();
            ids.add(id);
            JsonNode translated = overlay.path(id);
            assertThat(translated.isObject()).as("uk overlay for %s", id).isTrue();
            assertThat(fieldNames(translated)).as("%s overlays wording only", id)
                    .isSubsetOf(Set.of("title", "problem", "trigger", "params"));
            for (String field : List.of("title", "problem", "trigger")) {
                assertThat(translated.path(field).asString()).as("%s.%s", id, field).isNotBlank();
            }

            Set<String> keys = new TreeSet<>();
            for (JsonNode param : card.path("params")) {
                String key = param.path("key").asString();
                keys.add(key);
                JsonNode field = translated.path("params").path(key);
                assertThat(fieldNames(field)).as("%s.%s overlays wording only", id, key)
                        .isSubsetOf(Set.of("label", "help"));
                assertThat(field.path("label").asString()).as("%s.%s label", id, key).isNotBlank();
                if (!param.path("help").asString().isBlank()) {
                    assertThat(field.path("help").asString()).as("%s.%s help", id, key).isNotBlank();
                }
            }
            assertThat(fieldNames(translated.path("params"))).as("%s param keys", id).isEqualTo(keys);
        }
        assertThat(fieldNames(overlay)).as("one overlay per card, none for removed cards").isEqualTo(ids);
    }

    @Test
    void referenceTranslationKeepsTheCodeIdentical() throws IOException {
        JsonNode en = read("help/reference.json");
        JsonNode uk = read("help/reference.uk.json");

        assertThat(fieldNames(uk)).isEqualTo(fieldNames(en));
        for (String section : List.of("triggers", "stepFields", "templating", "actions")) {
            assertThat(uk.path(section).size()).as(section).isEqualTo(en.path(section).size());
            for (int i = 0; i < en.path(section).size(); i++) {
                JsonNode original = en.path(section).get(i);
                JsonNode translated = uk.path(section).get(i);
                assertThat(fieldNames(translated)).as("%s[%d] fields", section, i)
                        .isEqualTo(fieldNames(original));
                for (String code : List.of("name", "syntax", "field")) {
                    if (original.has(code)) {
                        assertThat(translated.path(code).asString()).as("%s[%d].%s", section, i, code)
                                .isEqualTo(original.path(code).asString());
                    }
                }
                for (String field : fieldNames(translated)) {
                    assertThat(translated.path(field).asString()).as("%s[%d].%s", section, i, field)
                            .isNotBlank();
                }
            }
        }
        assertThat(fieldNames(uk.path("conditions"))).isEqualTo(fieldNames(en.path("conditions")));
        assertThat(uk.path("conditions").path("grammar").asString())
                .isEqualTo(en.path("conditions").path("grammar").asString());
    }

    @Test
    void translatedConnectDocKeepsEveryCodeSampleIdentical() throws IOException {
        String en = Files.readString(STATIC.resolve("help/connect.md"));
        String uk = Files.readString(STATIC.resolve("help/connect.uk.md"));

        assertThat(codeBlocks(uk)).isNotEmpty().isEqualTo(codeBlocks(en));
    }

    private static JsonNode read(String relative) throws IOException {
        return MAPPER.readTree(Files.readString(STATIC.resolve(relative)));
    }

    private static Set<String> fieldNames(JsonNode node) {
        Set<String> names = new TreeSet<>();
        names.addAll(node.propertyNames());
        return names;
    }

    private static Set<String> placeholders(String text) {
        Set<String> names = new TreeSet<>();
        collect(text, PLACEHOLDER, names);
        return names;
    }

    private static void collect(String text, Pattern pattern, Set<String> into) {
        Matcher matcher = pattern.matcher(text);
        while (matcher.find()) {
            into.add(matcher.group(1));
        }
    }

    private static List<String> codeBlocks(String markdown) {
        List<String> blocks = new ArrayList<>();
        Matcher matcher = CODE_BLOCK.matcher(markdown);
        while (matcher.find()) {
            blocks.add(matcher.group());
        }
        return blocks;
    }
}
