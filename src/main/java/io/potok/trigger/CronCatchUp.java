package io.potok.trigger;

import org.springframework.scheduling.support.CronExpression;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

/**
 * Which scheduled run, if any, was missed and should fire now. Only the latest
 * occurrence counts: a workflow that missed ten runs while the server was off
 * fires once, not ten times. The current minute is never a miss — the regular
 * schedule owns it — and nothing before the workflow's last change counts,
 * so enabling or editing a workflow does not fire it retroactively.
 */
public final class CronCatchUp {

    /** Older cron_fire claims are purged, so a longer window could double-fire. */
    static final Duration MAX_WINDOW = Duration.ofHours(23);

    private CronCatchUp() {
    }

    public static Optional<Instant> missedRun(CronExpression cron, Instant now, Instant notBefore,
                                              Duration window, ZoneId zone) {
        if (window == null || window.isZero() || window.isNegative()) {
            return Optional.empty();
        }
        Duration effective = window.compareTo(MAX_WINDOW) > 0 ? MAX_WINDOW : window;
        Instant currentMinute = now.truncatedTo(ChronoUnit.MINUTES);
        Instant from = now.minus(effective);
        if (notBefore != null && notBefore.isAfter(from)) {
            from = notBefore;
        }
        ZonedDateTime cursor = from.atZone(zone);
        Instant latest = null;
        while (true) {
            ZonedDateTime next = cron.next(cursor);
            if (next == null || !next.toInstant().isBefore(currentMinute)) {
                break;
            }
            latest = next.toInstant();
            cursor = next;
        }
        return Optional.ofNullable(latest);
    }
}
