import { MigrationBuilder, ColumnDefinitions } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  // Log of failed submission report (PDF email) deliveries.
  // NOTE: due to GDPR, no recipient email addresses are stored here.
  pgm.sql(`
    CREATE TABLE data.submission_report_failure (
      id SERIAL PRIMARY KEY,
      submission_id INT REFERENCES data.submission(id) ON DELETE CASCADE,
      survey_id INT NOT NULL REFERENCES data.survey(id) ON DELETE CASCADE,
      recipient_type TEXT NOT NULL CHECK (recipient_type IN ('submitter', 'auto_send')),
      stage TEXT NOT NULL CHECK (stage IN ('pdf', 'send')),
      error_code TEXT,
      response_code INT,
      error_message TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT now()
    );
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`DROP TABLE data.submission_report_failure`);
}
