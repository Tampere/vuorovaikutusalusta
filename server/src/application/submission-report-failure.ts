import { getDb } from '@src/database';
import logger from '@src/logger';

export type ReportRecipientType = 'submitter' | 'auto_send';
export type ReportFailureStage = 'pdf' | 'send' | 'notice';

const MAX_ERROR_MESSAGE_LENGTH = 1000;

// Anything that looks like an email address (also inside <...> as SMTP errors often have it)
const EMAIL_PATTERN = /[^\s<>"'(),;:@]+@[^\s<>"'(),;:@]+/g;

/**
 * Removes anything resembling an email address from the error message.
 * Due to GDPR, recipient addresses must not be persisted.
 * @param message Error message
 */
export function sanitizeErrorMessage(message: string | null | undefined) {
  if (!message) return null;
  return message
    .replace(EMAIL_PATTERN, '[redacted]')
    .slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function getErrorDetails(error: unknown) {
  if (error && typeof error === 'object') {
    const err = error as {
      code?: unknown;
      responseCode?: unknown;
      message?: unknown;
    };
    return {
      errorCode: typeof err.code === 'string' ? err.code : null,
      responseCode:
        typeof err.responseCode === 'number' ? err.responseCode : null,
      errorMessage: sanitizeErrorMessage(
        typeof err.message === 'string' ? err.message : String(error),
      ),
    };
  }
  return {
    errorCode: null,
    responseCode: null,
    errorMessage: sanitizeErrorMessage(String(error)),
  };
}

/**
 * Records a failed submission report delivery to the database.
 * Never throws - failure to record is only logged.
 */
export async function recordReportFailure({
  submissionId,
  surveyId,
  recipientType,
  stage,
  error,
}: {
  submissionId: number;
  surveyId: number;
  recipientType: ReportRecipientType;
  stage: ReportFailureStage;
  error: unknown;
}) {
  const { errorCode, responseCode, errorMessage } = getErrorDetails(error);
  try {
    await getDb().none(
      `INSERT INTO data.submission_report_failure
        (submission_id, survey_id, recipient_type, stage, error_code, response_code, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        submissionId,
        surveyId,
        recipientType,
        stage,
        errorCode,
        responseCode,
        errorMessage,
      ],
    );
  } catch (dbError) {
    logger.error(
      `Error recording submission report failure for submission ${submissionId}: ${dbError}`,
    );
  }
}

export const REPORT_FAILURES_PAGE_SIZE = 10;

/**
 * Get submission report failures, latest first
 * @param page Page number, starting from 1
 */
export async function getReportFailures(page: number) {
  const offset = (page - 1) * REPORT_FAILURES_PAGE_SIZE;
  const [{ total }] = await getDb().many<{ total: number }>(
    `SELECT count(*)::int AS total FROM data.submission_report_failure`,
  );
  const errors = await getDb().manyOrNone(
    `SELECT
      f.id,
      f.created_at AS "createdAt",
      f.survey_id AS "surveyId",
      s.name AS "surveyName",
      f.submission_id AS "submissionId",
      f.recipient_type AS "recipientType",
      f.stage,
      f.error_code AS "errorCode",
      f.response_code AS "responseCode",
      f.error_message AS "errorMessage"
    FROM data.submission_report_failure f
    LEFT JOIN data.survey s ON s.id = f.survey_id
    ORDER BY f.created_at DESC, f.id DESC
    LIMIT $1 OFFSET $2`,
    [REPORT_FAILURES_PAGE_SIZE, offset],
  );
  return {
    page,
    pageSize: REPORT_FAILURES_PAGE_SIZE,
    total,
    totalPages: Math.ceil(total / REPORT_FAILURES_PAGE_SIZE),
    errors,
  };
}
