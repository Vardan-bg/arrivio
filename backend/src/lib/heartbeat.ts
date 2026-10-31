import { config } from '../config';
import {
  createHeartbeatSender,
  type HeartbeatOutcome,
  type WorkerName,
} from './heartbeat-core';

/**
 * Configured heartbeat sender (Better Stack / UptimeRobot cron checks).
 * Created lazily so an empty `HEARTBEAT_URL_*` set costs nothing and tests can
 * exercise `heartbeat-core` without loading the environment.
 */

let sender: ReturnType<typeof createHeartbeatSender> | null = null;

function configuredSender(): ReturnType<typeof createHeartbeatSender> {
  if (!sender) {
    sender = createHeartbeatSender({
      urls: config.heartbeats.urls,
      minIntervalMs: config.heartbeats.minIntervalMs,
    });
  }
  return sender;
}

/** Ping the worker's monitor. Fire-and-forget: monitoring never blocks work. */
export function reportHeartbeat(worker: WorkerName, outcome: HeartbeatOutcome = 'ok'): void {
  void configuredSender()(worker, outcome);
}
