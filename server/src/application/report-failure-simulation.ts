import logger from '@src/logger';
import { ReportFailureStage } from './submission-report-failure';

/**
 * Failure simulation for submission reports, for testing/demoing error logging on a real
 * environment (e.g. test server) without breaking anything.
 *
 * Set environment variable SIMULATE_REPORT_FAILURES to a comma separated list of stages:
 *   pdf    - PDF generation fails (submitter gets the "report could not be created" notice)
 *   send   - sending the report email fails (submitter and auto send recipients)
 *   notice - sending the "report could not be created" notice fails
 * e.g. SIMULATE_REPORT_FAILURES=pdf,notice
 *
 * Simulated failures go through the normal logging and are recorded to
 * data.submission_report_failure with error code ESIMULATED.
 * NEVER set this in production.
 */
const ENV_VAR = 'SIMULATE_REPORT_FAILURES';
const STAGES: ReportFailureStage[] = ['pdf', 'send', 'notice'];

function getSimulatedStages() {
  const values = (process.env[ENV_VAR] ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return new Set(
    values.filter((value): value is ReportFailureStage =>
      (STAGES as string[]).includes(value),
    ),
  );
}

/**
 * Logs a warning on startup if failure simulation is enabled (or misconfigured)
 */
export function warnIfReportFailureSimulationEnabled() {
  const raw = process.env[ENV_VAR];
  if (!raw?.trim()) return;
  const stages = getSimulatedStages();
  const unknown = raw
    .split(',')
    .map((value) => value.trim())
    .filter(
      (value) => value && !(STAGES as string[]).includes(value.toLowerCase()),
    );
  if (unknown.length > 0) {
    logger.warn(
      `${ENV_VAR}: ignoring unknown value(s) ${unknown.join(', ')} - allowed values are ${STAGES.join(', ')}`,
    );
  }
  if (stages.size > 0) {
    logger.warn(
      `${ENV_VAR} is set: submission report failures are SIMULATED for stage(s) ${Array.from(stages).join(', ')}. Do not use in production!`,
    );
  }
}

/**
 * Throws a simulated error if failure simulation is enabled for the given stage
 */
export function throwIfSimulatedFailure(stage: ReportFailureStage) {
  if (!getSimulatedStages().has(stage)) return;
  throw Object.assign(new Error(`Simulated ${stage} failure (${ENV_VAR})`), {
    code: 'ESIMULATED',
  });
}
