package io.potok.api;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** The dashboard links the two editions only when it is told both halves. */
class MetaControllerTest {

    private final ApiKeyAuthFilter auth = mock(ApiKeyAuthFilter.class);

    private Map<String, Object> meta(String edition, String alternateUrl) {
        return new MetaController(auth, "potok", edition, alternateUrl).meta();
    }

    @Test
    void aSingleInstanceSaysNothingAboutEditions() {
        assertThat(meta("", "")).containsOnlyKeys("app", "authRequired");
    }

    @Test
    void eachEditionPointsAtTheOther() {
        assertThat(meta("classic", "http://100.64.0.1:8080/"))
                .containsEntry("edition", "classic")
                .containsEntry("alternateUrl", "http://100.64.0.1:8080/");
        assertThat(meta("current", "https://potok.example/classic/"))
                .containsEntry("edition", "current")
                .containsEntry("alternateUrl", "https://potok.example/classic/");
    }

    @Test
    void anEditionWithoutAnAddressShowsOnlyItsName() {
        assertThat(meta("classic", "")).containsEntry("edition", "classic").doesNotContainKey("alternateUrl");
    }

    @Test
    void unknownEditionsAndNonWebAddressesAreIgnored() {
        assertThat(meta("beta", "http://x/")).doesNotContainKeys("edition", "alternateUrl");
        assertThat(meta("current", "javascript:alert(1)")).doesNotContainKey("alternateUrl");
    }
}
