package io.potok.api;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * Public bootstrap info for the dashboard: is auth on, what version runs, and
 * where the other edition lives. Two editions can run side by side (the
 * frozen classic one and the current one); each is told which it is and the
 * address of the other, and the dashboard shows a link between them.
 */
@RestController
public class MetaController {

    private static final Set<String> EDITIONS = Set.of("classic", "current");

    private final ApiKeyAuthFilter authFilter;
    private final String version;
    private final String edition;
    private final String alternateUrl;

    public MetaController(ApiKeyAuthFilter authFilter,
                          @Value("${spring.application.name:potok}") String appName,
                          @Value("${potok.edition:}") String edition,
                          @Value("${potok.alternate-url:}") String alternateUrl) {
        this.authFilter = authFilter;
        this.version = appName;
        this.edition = EDITIONS.contains(edition) ? edition : "";
        this.alternateUrl = isWebAddress(alternateUrl) ? alternateUrl : "";
    }

    @GetMapping("/api/meta")
    public Map<String, Object> meta() {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("app", version);
        meta.put("authRequired", authFilter.isEnabled());
        if (!edition.isEmpty()) {
            meta.put("edition", edition);
            if (!alternateUrl.isEmpty()) {
                meta.put("alternateUrl", alternateUrl);
            }
        }
        return meta;
    }

    private static boolean isWebAddress(String url) {
        return url != null && (url.startsWith("http://") || url.startsWith("https://"));
    }
}
