package io.potok.trigger;

import org.junit.jupiter.api.Test;
import org.springframework.scheduling.support.CronExpression;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;

class CronCatchUpTest {

    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");
    private static final CronExpression DAILY_7 = CronExpression.parse("0 0 7 * * *");
    private static final Duration WINDOW = Duration.ofHours(12);

    // 2026-12-26 07:00 Warsaw = 06:00Z
    private static final Instant SEVEN = Instant.parse("2026-12-26T06:00:00Z");
    private static final Instant LONG_AGO = Instant.parse("2026-11-01T00:00:00Z");

    @Test
    void theMorningRunMissedWhileDownFiresWhenBack() {
        Instant now = Instant.parse("2026-12-26T08:07:00Z");
        assertThat(CronCatchUp.missedRun(DAILY_7, now, LONG_AGO, WINDOW, WARSAW)).contains(SEVEN);
    }

    @Test
    void onlyTheLatestOfManyMissedRunsFires() {
        CronExpression hourly = CronExpression.parse("0 0 * * * *");
        Instant now = Instant.parse("2026-12-26T10:30:00Z");
        assertThat(CronCatchUp.missedRun(hourly, now, LONG_AGO, WINDOW, WARSAW))
                .contains(Instant.parse("2026-12-26T10:00:00Z"));
    }

    @Test
    void theCurrentMinuteBelongsToTheRegularSchedule() {
        CronExpression hourly = CronExpression.parse("0 0 * * * *");
        Instant now = Instant.parse("2026-12-26T10:00:20Z");
        assertThat(CronCatchUp.missedRun(hourly, now, LONG_AGO, WINDOW, WARSAW))
                .contains(Instant.parse("2026-12-26T09:00:00Z"));
    }

    @Test
    void aMissOlderThanTheWindowIsLetGo() {
        Instant now = Instant.parse("2026-12-26T19:00:00Z");
        assertThat(CronCatchUp.missedRun(DAILY_7, now, LONG_AGO, WINDOW, WARSAW)).isEmpty();
    }

    @Test
    void nothingBeforeTheLastChangeOfTheWorkflowCounts() {
        Instant now = Instant.parse("2026-12-26T08:00:00Z");
        Instant editedAfterSeven = Instant.parse("2026-12-26T07:30:00Z");
        assertThat(CronCatchUp.missedRun(DAILY_7, now, editedAfterSeven, WINDOW, WARSAW)).isEmpty();
    }

    @Test
    void zeroWindowTurnsItOff() {
        Instant now = Instant.parse("2026-12-26T08:07:00Z");
        assertThat(CronCatchUp.missedRun(DAILY_7, now, LONG_AGO, Duration.ZERO, WARSAW)).isEmpty();
    }

    @Test
    void theWindowIsCappedBelowTheClaimRetention() {
        Instant now = Instant.parse("2026-12-27T05:30:00Z"); // 23.5 h after the run
        assertThat(CronCatchUp.missedRun(DAILY_7, now, LONG_AGO, Duration.ofDays(3), WARSAW)).isEmpty();
    }
}
