package io.potok.trigger;

import io.potok.definition.Workflow;
import io.potok.execution.ExecutionService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Cron fire with multi-instance dedupe: the replica that wins the
 * (workflow, scheduled minute) claim starts the execution; others no-op.
 * Cron granularity is minute-level (5-field specs get second 0).
 */
@Service
public class CronFireService {

    private static final Logger log = LoggerFactory.getLogger(CronFireService.class);

    private final TriggerLocks locks;
    private final ExecutionService executions;

    public CronFireService(TriggerLocks locks, ExecutionService executions) {
        this.locks = locks;
        this.executions = executions;
    }

    @Transactional
    public void fire(Workflow workflow) {
        if (!locks.claimCronFire(workflow.id(), Instant.now())) {
            log.info("cron_fire_deduped workflowId={} (another instance fired this minute)", workflow.id());
            return;
        }
        executions.start(workflow, Map.of(
                "type", "cron",
                "cron", workflow.definition().trigger().cron(),
                "payload", Map.of()));
    }

    /**
     * Fires a run that was due at {@code scheduled} but missed (the instance was
     * down). The claim on that minute makes it happen once, whichever replica or
     * refresh gets there first; a run that did happen at the time holds the
     * claim already.
     */
    @Transactional
    public boolean fireMissed(Workflow workflow, Instant scheduled) {
        if (!locks.claimCronFire(workflow.id(), scheduled)) {
            return false;
        }
        Map<String, Object> trigger = new LinkedHashMap<>();
        trigger.put("type", "cron");
        trigger.put("cron", workflow.definition().trigger().cron());
        trigger.put("payload", Map.of());
        trigger.put("catchUp", true);
        trigger.put("scheduledFor", scheduled.toString());
        executions.start(workflow, trigger);
        log.info("cron_catch_up workflowId={} workflow={} scheduledFor={}", workflow.id(), workflow.name(), scheduled);
        return true;
    }
}
