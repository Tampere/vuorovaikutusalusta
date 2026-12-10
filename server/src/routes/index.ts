import { Router } from 'express';
import answersRouter from './answers.routes';
import featureStylesRouter from './feature-styles.routes';
import fileRouter from './file.routes';
import healthRouter from './health.routes';
import mapRouter from './map.routes';
import publishedSurveyRouter from './published-survey.routes';
import surveyRouter from './survey.routes';
import themesRouter from './themes.routes';
import userRouter from './user.routes';
import generalNotificationsRouter from './generalNotification.routes';
import mapPublicationsRouter from './map-publications.routes';
import emailErrorsRouter from './email-errors.routes';

const router = Router();

router.use('/surveys', surveyRouter);
router.use('/published-surveys', publishedSurveyRouter);
router.use('/map', mapRouter);
router.use('/file', fileRouter);
router.use('/users', userRouter);
router.use('/answers', answersRouter);
router.use('/themes', themesRouter);
router.use('/feature-styles', featureStylesRouter);
router.use('/health', healthRouter);
router.use('/general-notifications', generalNotificationsRouter);
router.use('/map-publications', mapPublicationsRouter);
router.use('/email-errors', emailErrorsRouter);

export default router;
