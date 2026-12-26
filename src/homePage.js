const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} value @returns {string} */
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);

/** "2026-12-26T09:01:08.746Z" -> "2026-12-26 09:01:08 UTC" (replaced by local time in the browser). */
const formatUtc = (isoDate) => `${isoDate.slice(0, 10)} ${isoDate.slice(11, 19)} UTC`;

const renderTime = (isoDate) =>
  `<time datetime="${escapeHtml(isoDate)}">${escapeHtml(formatUtc(isoDate))}</time>`;

const distinctModels = (records) =>
  [...new Set(records.map((record) => record.phone_model))].sort((a, b) => a.localeCompare(b));

const renderStats = (records, models) => `
      <section class="stats" aria-label="Summary">
        <div class="stat"><span class="stat-label">Total numbers</span><span class="stat-value">${records.length}</span></div>
        <div class="stat"><span class="stat-label">Phone models</span><span class="stat-value">${models.length}</span></div>
        <div class="stat"><span class="stat-label">Latest update</span><span class="stat-value stat-time">${
          records.length === 0 ? '—' : renderTime(records[0].last_updated_at)
        }</span></div>
      </section>`;

const renderToolbar = (models) => `
        <div class="toolbar">
          <label class="field field-search">
            <span class="field-label">Search</span>
            <input id="phone-search" type="search" placeholder="Search number or model…" autocomplete="off">
          </label>
          <label class="field">
            <span class="field-label">Model</span>
            <select id="model-filter">
              <option value="">All models</option>${models
                .map((model) => `\n              <option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`)
                .join('')}
            </select>
          </label>
          <label class="field">
            <span class="field-label">Updated</span>
            <select id="updated-filter">
              <option value="">Any time</option>
              <option value="1">Last 24 hours</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
            </select>
          </label>
          <button id="clear-filters" type="button" class="button">Clear</button>
        </div>
        <p class="result-count" id="result-count" aria-live="polite"></p>
        <div class="bulk-bar" id="bulk-bar" hidden>
          <span id="selected-count" aria-live="polite"></span>
          <button id="delete-selected" type="button" class="button button-danger">Delete selected</button>
        </div>
        <p class="action-error" id="action-error" role="alert" hidden></p>`;

const renderRow = (record) => `
            <tr data-number="${escapeHtml(record.phone_number)}" data-model="${escapeHtml(record.phone_model)}" data-updated="${escapeHtml(record.last_updated_at)}">
              <td class="select"><input type="checkbox" class="row-select" value="${escapeHtml(record.phone_number)}" aria-label="Select ${escapeHtml(record.phone_number)}"></td>
              <td class="number"><button type="button" class="copy-number" data-copy="${escapeHtml(record.phone_number)}" title="Click to copy"><span class="copy-text">${escapeHtml(record.phone_number)}</span><span class="copy-status" aria-live="polite"></span></button></td>
              <td class="model"><span class="pill">${escapeHtml(record.phone_model)}</span></td>
              <td class="time">${renderTime(record.last_updated_at)}</td>
              <td class="actions"><button type="button" class="delete-number" data-number="${escapeHtml(record.phone_number)}" aria-label="Delete ${escapeHtml(record.phone_number)}">Delete</button></td>
            </tr>`;

const renderTable = (records) => `
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th class="select"><input type="checkbox" id="select-all" aria-label="Select all shown numbers"></th><th>Phone number</th><th>Phone model</th><th>Last updated</th><th class="actions"><span class="visually-hidden">Actions</span></th></tr>
            </thead>
            <tbody id="phone-rows">${records.map(renderRow).join('')}
            </tbody>
          </table>
        </div>
        <p class="empty" id="no-matches" hidden>No phone numbers match these filters.</p>`;

const EMPTY_STATE = `
        <p class="empty">No phone numbers yet. Send a <code>POST /api/phones</code> request to add one.</p>`;

/**
 * Renders the homepage listing every phone record in the order given (latest update first).
 * @param {Array<{ phone_number: string, phone_model: string, last_updated_at: string }>} records
 * @returns {string}
 */
export function renderHomePage(records) {
  const models = distinctModels(records);
  const hasRecords = records.length > 0;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Phone numbers</title>
  <link rel="stylesheet" href="/home.css">
</head>
<body>
  <div class="hero">
    <div class="container">
      <p class="eyebrow">Device registry <span class="live" id="live-status" hidden></span></p>
      <h1>Phone numbers</h1>
      <p class="subtitle">Every registered phone, with the most recently updated first.</p>
    </div>
  </div>
  <main class="container">${renderStats(records, models)}
      <section class="card" aria-label="Phone numbers">${hasRecords ? renderToolbar(models) + renderTable(records) : EMPTY_STATE}
      </section>
  </main>
  <script src="/home.js" defer></script>
</body>
</html>`;
}
