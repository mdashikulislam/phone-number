import { fileURLToPath } from 'node:url';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { renderHomePage } from './homePage.js';
import { createPhoneEvents } from './phoneEvents.js';
import { validatePhoneNumber, validatePhoneNumberList, validatePhonePayload } from './validation.js';

const PUBLIC_DIRECTORY = fileURLToPath(new URL('../public', import.meta.url));
const JSON_BODY_LIMIT = '10kb';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 120;

const successBody = (data) => ({ success: true, data, error: null });
const errorBody = (message) => ({ success: false, data: null, error: message });

/**
 * Builds the Express app: POST /api/phones, DELETE /api/phones/:phoneNumber,
 * POST /api/phones/delete (bulk), the HTML homepage at GET /
 * and the GET /events stream that keeps open homepages up to date.
 * @param {{
 *   phoneRepository: {
 *     upsert: (input: { phoneNumber: string, phoneModel: string }) => Promise<object>,
 *     findAll: () => Promise<object[]>,
 *     deleteByPhoneNumber: (phoneNumber: string) => Promise<boolean>,
 *     deleteManyByPhoneNumbers: (phoneNumbers: string[]) => Promise<number>,
 *   },
 *   logger?: { error: (...args: unknown[]) => void },
 *   trustProxy?: number,
 * }} dependencies
 * @returns {import('express').Express}
 */
export function createApp({ phoneRepository, logger = console, trustProxy = 0 }) {
  const app = express();
  const phoneEvents = createPhoneEvents();
  app.disable('x-powered-by');
  // Behind a reverse proxy, this makes req.ip (and the rate limit) use the real client address.
  app.set('trust proxy', trustProxy);
  app.use(
    rateLimit({
      windowMs: RATE_LIMIT_WINDOW_MS,
      limit: RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: true,
      legacyHeaders: false,
      message: errorBody('Too many requests, please try again later'),
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.use(express.static(PUBLIC_DIRECTORY, { index: false }));

  app.get('/', async (req, res) => {
    const records = await phoneRepository.findAll();
    res.type('html').send(renderHomePage(records));
  });

  app.get('/events', phoneEvents.handleStream);

  app.post('/api/phones', async (req, res) => {
    const validation = validatePhonePayload(req.body);
    if (!validation.ok) {
      res.status(400).json(errorBody(validation.error));
      return;
    }
    const record = await phoneRepository.upsert(validation.value);
    phoneEvents.publish(record);
    res.status(record.created ? 201 : 200).json(successBody(record));
  });

  // POST rather than DELETE, because a request body on DELETE is not reliably delivered.
  app.post('/api/phones/delete', async (req, res) => {
    const validation = validatePhoneNumberList(req.body);
    if (!validation.ok) {
      res.status(400).json(errorBody(validation.error));
      return;
    }
    const deletedCount = await phoneRepository.deleteManyByPhoneNumbers(validation.value);
    if (deletedCount > 0) {
      phoneEvents.publish({ deleted_count: deletedCount });
    }
    res.json(successBody({ deleted_count: deletedCount }));
  });

  app.delete('/api/phones/:phoneNumber', async (req, res) => {
    const validation = validatePhoneNumber(req.params.phoneNumber);
    if (!validation.ok) {
      res.status(400).json(errorBody(validation.error));
      return;
    }
    const wasDeleted = await phoneRepository.deleteByPhoneNumber(validation.value);
    if (!wasDeleted) {
      res.status(404).json(errorBody('Phone number not found'));
      return;
    }
    const result = { phone_number: validation.value, deleted: true };
    phoneEvents.publish(result);
    res.json(successBody(result));
  });

  app.use((req, res) => {
    res.status(404).json(errorBody('Not found'));
  });

  // Express 5 forwards rejected async handlers here.
  app.use((error, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const isClientError = Number.isInteger(error.status) && error.status >= 400 && error.status < 500;
    if (isClientError) {
      const message = error.type === 'entity.parse.failed' ? 'Request body is not valid JSON' : 'Invalid request';
      res.status(error.status).json(errorBody(message));
      return;
    }
    logger.error('Request failed', { method: req.method, path: req.path, error });
    res.status(500).json(errorBody('Internal server error'));
  });

  return app;
}
