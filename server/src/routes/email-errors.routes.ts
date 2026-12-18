import { getReportFailures } from '@src/application/submission-report-failure';
import { ensureAdminAccess, ensureAuthenticated } from '@src/auth';
import { validateRequest } from '@src/utils';
import { Router } from 'express';
import asyncHandler from 'express-async-handler';
import { query } from 'express-validator';

const router = Router();

/**
 * Endpoint for admins to check the latest submission report email errors (10 per page, latest first)
 */
router.get(
  '/',
  ensureAuthenticated(),
  ensureAdminAccess(),
  validateRequest([
    query('page')
      .optional()
      .isInt({ min: 1 })
      .withMessage('Page must be a positive integer'),
  ]),
  asyncHandler(async (req, res) => {
    const page = req.query.page ? Number(req.query.page) : 1;
    res.json(await getReportFailures(page));
  }),
);

export default router;
