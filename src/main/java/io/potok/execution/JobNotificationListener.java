package io.potok.execution;

import org.postgresql.PGConnection;
import org.postgresql.PGNotification;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.concurrent.locks.LockSupport;

/**
 * Wakes the queue workers the moment a job is enqueued, instead of letting it
 * wait for the next poll (up to idle-poll-cap, 30 s by default): a webhook or a
 * "Run" click starts at once. Polling stays as the safety net — a missed
 * notification only costs the old latency. Holds one pooled connection for
 * LISTEN; {@code potok.queue.listen=false} turns it off.
 */
@Component
public class JobNotificationListener implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(JobNotificationListener.class);
    private static final int WAIT_MS = 10_000;

    private final DataSource dataSource;
    private final QueueWorker workers;
    private final boolean enabled;
    private volatile boolean running;
    private Thread thread;

    public JobNotificationListener(DataSource dataSource, QueueWorker workers,
                                   @Value("${potok.queue.listen:true}") boolean enabled) {
        this.dataSource = dataSource;
        this.workers = workers;
        this.enabled = enabled;
    }

    @Override
    public void start() {
        if (!enabled) {
            return;
        }
        running = true;
        thread = Thread.ofVirtual().name("potok-job-listener").start(this::listenLoop);
    }

    private void listenLoop() {
        while (running) {
            try (Connection connection = dataSource.getConnection()) {
                connection.setAutoCommit(true);
                try (Statement statement = connection.createStatement()) {
                    statement.execute("LISTEN " + JobQueueRepository.JOBS_CHANNEL);
                }
                PGConnection pg = connection.unwrap(PGConnection.class);
                log.info("job_listener_started channel={}", JobQueueRepository.JOBS_CHANNEL);
                while (running) {
                    PGNotification[] notifications = pg.getNotifications(WAIT_MS);
                    if (notifications != null && notifications.length > 0) {
                        workers.wake();
                    }
                }
            } catch (SQLException e) {
                if (running) {
                    log.warn("job_listener_reconnecting error={}", e.getMessage());
                    LockSupport.parkNanos(5_000_000_000L);
                }
            }
        }
    }

    @Override
    public void stop() {
        running = false;
        if (thread != null) {
            thread.interrupt();
        }
    }

    @Override
    public boolean isRunning() {
        return running;
    }
}
