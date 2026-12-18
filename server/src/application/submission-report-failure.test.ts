jest.mock('@src/database');
jest.mock('@src/logger');

import { sanitizeErrorMessage } from './submission-report-failure';

describe('sanitizeErrorMessage', () => {
  it('redacts email addresses in SMTP style errors', () => {
    expect(
      sanitizeErrorMessage(
        "Can't send mail - all recipients were rejected: 550 5.1.1 <matti.meikalainen@example.fi>: Recipient address rejected",
      ),
    ).toBe(
      "Can't send mail - all recipients were rejected: 550 5.1.1 <[redacted]>: Recipient address rejected",
    );
  });

  it('redacts bare and multiple addresses', () => {
    expect(sanitizeErrorMessage('to a.b+c@x.com, d@y.org failed')).toBe(
      'to [redacted], [redacted] failed',
    );
  });

  it('keeps messages without addresses intact', () => {
    expect(sanitizeErrorMessage('Connection timeout')).toBe(
      'Connection timeout',
    );
  });

  it('truncates long messages and handles empty input', () => {
    expect(sanitizeErrorMessage('x'.repeat(5000))).toHaveLength(1000);
    expect(sanitizeErrorMessage(undefined)).toBeNull();
  });
});
