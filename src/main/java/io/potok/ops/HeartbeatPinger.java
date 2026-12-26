package io.potok.ops;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Dead man's switch. While the scheduler runs and the database answers, Potok
 * calls {@code potok.heartbeat.url} every interval (an Uptime Kuma push
 * monitor, say). When the calls stop — the instance is down, asleep or stuck —
 * the monitor raises the alarm. Potok cannot report its own absence; this is
 * how its absence gets noticed. Empty URL = off.
 */
@Component
public class HeartbeatPinger {

    private static final Logger log = LoggerFactory.getLogger(HeartbeatPinger.class);

    private final String url;
    private final JdbcClient jdbc;
    // HTTP/1.1: over plain http the HTTP/2 default sends "Upgrade: h2c", and
    // Uptime Kuma drops such a request (2026-12-26: every beat failed)
    private final HttpClient http = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public HeartbeatPinger(@Value("${potok.heartbeat.url:}") String url, JdbcClient jdbc) {
        this.url = url == null ? "" : url.trim();
        this.jdbc = jdbc;
    }

    public boolean enabled() {
        return url.startsWith("http://") || url.startsWith("https://");
    }

    @Scheduled(initialDelayString = "PT30S", fixedDelayString = "${potok.heartbeat.interval:PT5M}")
    public void beat() {
        if (!enabled()) {
            return;
        }
        try {
            jdbc.sql("select 1").query(Integer.class).single();
            HttpResponse<Void> response = http.send(
                    HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15)).GET().build(),
                    HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() >= 300) {
                log.warn("heartbeat_rejected status={}", response.statusCode());
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            // a missed beat is exactly what the monitor is for; keep it quiet here
            log.warn("heartbeat_failed: {}", e.getMessage());
        }
    }
}
