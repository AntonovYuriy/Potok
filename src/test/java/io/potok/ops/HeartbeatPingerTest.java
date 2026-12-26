package io.potok.ops;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Uptime Kuma drops a plain-http request that asks to upgrade to h2c, which
 * is what Java's HttpClient sends by default; every beat failed on the server
 * (2026-12-26). The stand-in server here behaves the same way.
 */
class HeartbeatPingerTest {

    private ServerSocket server;
    private final AtomicInteger answered = new AtomicInteger();
    private final AtomicInteger dropped = new AtomicInteger();

    @BeforeEach
    void startStrictServer() throws Exception {
        server = new ServerSocket(0);
        Thread.ofVirtual().start(() -> {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    BufferedReader in = new BufferedReader(
                            new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
                    boolean upgrade = false;
                    for (String line = in.readLine(); line != null && !line.isEmpty(); line = in.readLine()) {
                        upgrade |= line.toLowerCase(Locale.ROOT).startsWith("upgrade:");
                    }
                    if (upgrade) {
                        dropped.incrementAndGet();
                        continue; // close without a response, like Kuma
                    }
                    OutputStream out = socket.getOutputStream();
                    out.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok"
                            .getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                    answered.incrementAndGet();
                } catch (Exception ignored) {
                    // server closed
                }
            }
        });
    }

    @AfterEach
    void stop() throws Exception {
        server.close();
    }

    @Test
    void beatsReachAServerThatRefusesAnH2cUpgrade() {
        JdbcClient jdbc = mock(JdbcClient.class, Answers.RETURNS_DEEP_STUBS);
        HeartbeatPinger pinger = new HeartbeatPinger(
                "http://127.0.0.1:" + server.getLocalPort() + "/api/push/token", jdbc);

        pinger.beat();

        assertThat(dropped.get()).isZero();
        assertThat(answered.get()).isEqualTo(1);
    }

    @Test
    void anEmptyUrlTurnsItOff() {
        assertThat(new HeartbeatPinger("", mock(JdbcClient.class)).enabled()).isFalse();
    }
}
