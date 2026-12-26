import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createPool, ensureSchema } from '../src/db.js';
import { createPhoneRepository } from '../src/phoneRepository.js';
import { loadConfig } from '../src/config.js';

const TEST_DATABASE = 'phone_number_test';

let pool;
let server;
let baseUrl;

const postPhone = async (body) => {
  const response = await fetch(`${baseUrl}/api/phones`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, json: await response.json() };
};

before(async () => {
  const config = loadConfig({ ...process.env, DB_NAME: TEST_DATABASE });
  pool = createPool(config.db);
  await ensureSchema(pool);
  const app = createApp({ phoneRepository: createPhoneRepository(pool) });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await pool.query('TRUNCATE TABLE phones');
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('creates a new record when the phone number does not exist', async () => {
  const { status, json } = await postPhone({ phone_number: '+8801712345678', phone_model: 'Pixel 9' });

  assert.equal(status, 201);
  assert.equal(json.success, true);
  assert.equal(json.error, null);
  assert.equal(json.data.created, true);
  assert.equal(json.data.phone_number, '01712345678');
  assert.equal(json.data.phone_model, 'Pixel 9');
  assert.ok(!Number.isNaN(Date.parse(json.data.last_updated_at)));
});

test('updates the existing record instead of creating a duplicate', async () => {
  const first = await postPhone({ phone_number: '+8801712345678', phone_model: 'Pixel 9' });
  await new Promise((resolve) => setTimeout(resolve, 20));

  const second = await postPhone({ phone_number: '+880 1712-345678', phone_model: 'iPhone 17' });

  assert.equal(second.status, 200);
  assert.equal(second.json.data.created, false);
  assert.equal(second.json.data.id, first.json.data.id);
  assert.equal(second.json.data.phone_model, 'iPhone 17');
  assert.ok(Date.parse(second.json.data.last_updated_at) > Date.parse(first.json.data.last_updated_at));
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM phones');
  assert.equal(rows[0].total, 1);
});

test('an updated record sorts first by last update time', async () => {
  await postPhone({ phone_number: '01711111111', phone_model: 'A' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await postPhone({ phone_number: '01722222222', phone_model: 'B' });
  await new Promise((resolve) => setTimeout(resolve, 20));

  await postPhone({ phone_number: '01711111111', phone_model: 'A2' });

  const [rows] = await pool.query('SELECT phone_number FROM phones ORDER BY last_updated_at DESC');
  assert.deepEqual(rows.map((row) => row.phone_number), ['01711111111', '01722222222']);
});

test('homepage lists all phone records with the latest update first', async () => {
  await postPhone({ phone_number: '01711111111', phone_model: 'Model A' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await postPhone({ phone_number: '01722222222', phone_model: 'Model B' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await postPhone({ phone_number: '01711111111', phone_model: 'Model A2' });

  const response = await fetch(`${baseUrl}/`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.ok(html.includes('Model A2'));
  assert.ok(html.includes('Model B'));
  assert.ok(html.indexOf('01711111111') < html.indexOf('01722222222'));
});

test('homepage renders filter controls and filterable row data', async () => {
  await postPhone({ phone_number: '01711111111', phone_model: 'Model A' });
  await postPhone({ phone_number: '01722222222', phone_model: 'Model B' });
  await postPhone({ phone_number: '01733333333', phone_model: 'Model B' });

  const html = await (await fetch(`${baseUrl}/`)).text();

  assert.ok(html.includes('id="phone-search"'));
  assert.ok(html.includes('id="model-filter"'));
  assert.ok(html.includes('id="updated-filter"'));
  assert.ok(html.includes('data-number="01722222222"'));
  assert.ok(html.includes('class="copy-number" data-copy="01722222222"'));
  assert.ok(html.includes('data-model="Model B"'));
  assert.equal(html.split('<option value="Model B">').length - 1, 1);
});

test('serves the homepage stylesheet and filter script', async () => {
  const css = await fetch(`${baseUrl}/home.css`);
  const script = await fetch(`${baseUrl}/home.js`);

  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /javascript/);
});

test('homepage shows an empty message when there are no records', async () => {
  const response = await fetch(`${baseUrl}/`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /No phone numbers yet/);
});

test('homepage escapes HTML in stored values', async () => {
  await postPhone({ phone_number: '01711111111', phone_model: '<script>alert(1)</script>' });

  const html = await (await fetch(`${baseUrl}/`)).text();

  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('event stream announces a saved phone record to connected dashboards', async () => {
  const abortController = new AbortController();
  const response = await fetch(`${baseUrl}/events`, { signal: abortController.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const readUntil = async (marker) => {
    let received = '';
    while (!received.includes(marker)) {
      const { value, done } = await reader.read();
      if (done) break;
      received += decoder.decode(value, { stream: true });
    }
    return received;
  };
  await readUntil(': connected');

  await postPhone({ phone_number: '01712345678', phone_model: 'Pixel 9' });
  const received = await readUntil('\n\n');
  abortController.abort();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  assert.match(received, /event: phones-changed/);
  assert.match(received, /"phone_number":"01712345678"/);
});

const deletePhone = async (phoneNumber) => {
  const response = await fetch(`${baseUrl}/api/phones/${encodeURIComponent(phoneNumber)}`, { method: 'DELETE' });
  return { status: response.status, json: await response.json() };
};

test('deletes an existing phone record', async () => {
  await postPhone({ phone_number: '01712345678', phone_model: 'Pixel 9' });
  await postPhone({ phone_number: '01799999999', phone_model: 'Other' });

  const { status, json } = await deletePhone('+8801712345678');

  assert.equal(status, 200);
  assert.deepEqual(json, { success: true, data: { phone_number: '01712345678', deleted: true }, error: null });
  const [rows] = await pool.query('SELECT phone_number FROM phones');
  assert.deepEqual(rows.map((row) => row.phone_number), ['01799999999']);
});

test('returns 404 when deleting a phone number that does not exist', async () => {
  const { status, json } = await deletePhone('01712345678');

  assert.equal(status, 404);
  assert.equal(json.success, false);
});

test('returns 400 when deleting an invalid phone number', async () => {
  const { status, json } = await deletePhone('abc');

  assert.equal(status, 400);
  assert.match(json.error, /phone_number/);
});

const deleteManyPhones = async (body) => {
  const response = await fetch(`${baseUrl}/api/phones/delete`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: await response.json() };
};

test('deletes several phone records in one request', async () => {
  await postPhone({ phone_number: '01711111111', phone_model: 'A' });
  await postPhone({ phone_number: '01722222222', phone_model: 'B' });
  await postPhone({ phone_number: '01733333333', phone_model: 'C' });

  const { status, json } = await deleteManyPhones({ phone_numbers: ['01711111111', '+8801733333333', '01744444444'] });

  assert.equal(status, 200);
  assert.deepEqual(json, { success: true, data: { deleted_count: 2 }, error: null });
  const [rows] = await pool.query('SELECT phone_number FROM phones');
  assert.deepEqual(rows.map((row) => row.phone_number), ['01722222222']);
});

test('rejects a bulk delete with an empty, missing or invalid list', async () => {
  const bodies = [{}, { phone_numbers: [] }, { phone_numbers: 'x' }, { phone_numbers: ['01711111111', 'abc'] }];

  for (const body of bodies) {
    const { status, json } = await deleteManyPhones(body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.equal(json.success, false);
  }
});

test('homepage renders a select checkbox for each record and a select-all checkbox', async () => {
  await postPhone({ phone_number: '01712345678', phone_model: 'Pixel 9' });

  const html = await (await fetch(`${baseUrl}/`)).text();

  assert.ok(html.includes('class="row-select" value="01712345678"'));
  assert.ok(html.includes('id="select-all"'));
  assert.ok(html.includes('id="delete-selected"'));
});

test('homepage renders a delete button for each record', async () => {
  await postPhone({ phone_number: '01712345678', phone_model: 'Pixel 9' });

  const html = await (await fetch(`${baseUrl}/`)).text();

  assert.ok(html.includes('class="delete-number" data-number="01712345678"'));
});

test('returns 400 with an error message for invalid input', async () => {
  const { status, json } = await postPhone({ phone_number: 'not-a-number', phone_model: 'Pixel 9' });

  assert.equal(status, 400);
  assert.equal(json.success, false);
  assert.equal(json.data, null);
  assert.match(json.error, /phone_number/);
});

test('returns 400 for malformed JSON', async () => {
  const { status, json } = await postPhone('{ broken');

  assert.equal(status, 400);
  assert.equal(json.success, false);
});

test('returns 404 for any other route', async () => {
  const response = await fetch(`${baseUrl}/api/other`);

  assert.equal(response.status, 404);
  assert.equal((await response.json()).success, false);
});

test('returns 500 without leaking details when the database fails', async () => {
  const failingRepository = {
    upsert: async () => {
      throw new Error('connection refused at 10.0.0.5');
    },
  };
  const app = createApp({ phoneRepository: failingRepository, logger: { error: () => {} } });
  const failingServer = await new Promise((resolve) => {
    const started = app.listen(0, () => resolve(started));
  });

  const response = await fetch(`http://127.0.0.1:${failingServer.address().port}/api/phones`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone_number: '01712345678', phone_model: 'Pixel 9' }),
  });
  const json = await response.json();
  await new Promise((resolve) => failingServer.close(resolve));

  assert.equal(response.status, 500);
  assert.equal(json.success, false);
  assert.doesNotMatch(json.error, /10\.0\.0\.5/);
});
