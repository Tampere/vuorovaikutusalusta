import { AnswerEntry, LanguageCode, Survey } from '@interfaces/survey';
import logger from '@src/logger';
import MarkdownIt from 'markdown-it';
import { Attachment } from 'nodemailer/lib/mailer';
import { throwIfSimulatedFailure } from '@src/application/report-failure-simulation';
import { sanitizeErrorMessage } from '@src/application/submission-report-failure';
import { sendMail } from './email';
import useTranslations from '@src/translations/useTranslations';

// Markdown renderer
const md = new MarkdownIt({ breaks: true });

/**
 * Turns a file string stored in base64 into a buffer
 * @param fileString
 * @returns
 */
function fileStringToBuffer(fileString: string) {
  // Remove the data indicator prefix to get the base64 data string
  const [, data] = fileString.split(/data:.*;base64,/);
  return Buffer.from(data, 'base64');
}

/**
 * Turns all 'attachment' type answer entries to Attachment objects to be sent via nodemailer
 * @param answerEntries Answer entries
 * @returns
 */
function getAttachments(answerEntries: AnswerEntry[]) {
  return answerEntries
    .filter(
      (entry): entry is AnswerEntry & { type: 'attachment' } =>
        entry.type === 'attachment',
    )
    .reduce((files, entry) => {
      return [
        ...files,
        ...entry.value.map(
          (file) =>
            ({
              filename: file.fileName,
              content: fileStringToBuffer(file.fileString),
            }) as Attachment,
        ),
      ];
    }, [] as Attachment[]);
}

/**
 * Send submission report to given address.
 * Throws if sending fails.
 */
export async function sendSubmissionReport({
  to,
  pdfFile,
  language,
  survey,
  submissionId,
  answerEntries,
  includeAttachments,
}: {
  to: string;
  pdfFile: Buffer;
  language: LanguageCode;
  survey: Survey;
  submissionId: number;
  answerEntries: AnswerEntry[];
  includeAttachments: boolean;
}) {
  const subject = survey.email.subject?.[language] ?? survey.title[language];
  const body = md.render(survey.email.body?.[language] ?? '');
  const tr = useTranslations(language);
  const noReply = tr.noReply;
  const attachments: Attachment[] = [
    { filename: `${survey.name}-${submissionId}.pdf`, content: pdfFile },
    ...(includeAttachments ? getAttachments(answerEntries) : []),
  ];

  try {
    throwIfSimulatedFailure('send');
    await sendMail({
      message: {
        to,
        attachments,
      },
      template: 'submission-report',
      locals: {
        body,
        subject,
        noReply,
      },
    });
  } catch (error) {
    logger.error(
      `Error sending submission report mail for submission ${submissionId}: ${sanitizeErrorMessage(String(error))}`,
    );
    // Let the caller decide how to handle (and record) the failure
    throw error;
  }
}

/**
 * Notify the submitter that their submission report could not be created.
 * Throws if sending fails.
 */
export async function sendSubmissionReportFailedNotice({
  to,
  language,
  survey,
  submissionId,
}: {
  to: string;
  language: LanguageCode;
  survey: Survey;
  submissionId: number;
}) {
  const tr = useTranslations(language);
  const subject = survey.email.subject?.[language] ?? survey.title[language];
  try {
    throwIfSimulatedFailure('notice');
    await sendMail({
      message: { to },
      template: 'submission-report',
      locals: {
        body: md.render(tr.submissionReportFailed),
        subject,
        noReply: tr.noReply,
      },
    });
  } catch (error) {
    logger.error(
      `Error sending submission report failure notice for submission ${submissionId}: ${sanitizeErrorMessage(String(error))}`,
    );
    throw error;
  }
}
