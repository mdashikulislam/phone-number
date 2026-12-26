// Client-side behaviour of the homepage: local timestamps, filtering, click-to-copy, deleting and live updates.
(() => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const COPY_FEEDBACK_MS = 1500;
  const ROW_HIGHLIGHT_MS = 2500;
  // How long a delete button waits for the confirming second click.
  const CONFIRM_WINDOW_MS = 3000;
  const TOAST_VISIBLE_MS = 3500;
  // Keeps a burst of API calls from reloading the list more than once a second.
  const MIN_REFRESH_INTERVAL_MS = 1000;
  const FILTER_IDS = ['phone-search', 'model-filter', 'updated-filter'];

  const byId = (id) => document.getElementById(id);

  const localizeTimes = () => {
    document.querySelectorAll('time[datetime]').forEach((element) => {
      const date = new Date(element.dateTime);
      if (!Number.isNaN(date.getTime())) element.textContent = date.toLocaleString();
    });
  };

  // ---- Filtering -------------------------------------------------------------------------

  // Lets "+880 1712" or "(017) 12-34" match the stored 01XXXXXXXXX number.
  const toStoredNumberForm = (text) => text.replace(/[\s\-().]/g, '').replace(/^(\+|00)?880/, '0');

  const matchesSearch = (row, query) => {
    if (query === '') return true;
    const numberQuery = toStoredNumberForm(query);
    return (
      row.dataset.model.toLowerCase().includes(query) ||
      (numberQuery !== '' && row.dataset.number.includes(numberQuery))
    );
  };

  const matchesUpdated = (row, days) => {
    if (days === '') return true;
    return Date.now() - new Date(row.dataset.updated).getTime() <= Number(days) * MS_PER_DAY;
  };

  // ---- Selection ------------------------------------------------------------------------

  const rowCheckboxes = () => Array.from(document.querySelectorAll('.row-select'));
  const selectedNumbers = () =>
    rowCheckboxes()
      .filter((checkbox) => checkbox.checked)
      .map((checkbox) => checkbox.value);

  const disarm = (button) => {
    if (!button || !button.classList.contains('is-armed')) return;
    clearTimeout(button.armTimer);
    button.classList.remove('is-armed');
    button.textContent = button.dataset.label;
  };

  const updateSelectionUi = () => {
    const bulkBar = byId('bulk-bar');
    if (!bulkBar) return;
    const visibleCheckboxes = rowCheckboxes().filter((checkbox) => !checkbox.closest('tr').hidden);
    const selectedCount = visibleCheckboxes.filter((checkbox) => checkbox.checked).length;
    const selectAll = byId('select-all');

    rowCheckboxes().forEach((checkbox) => {
      checkbox.closest('tr').classList.toggle('is-selected', checkbox.checked);
    });
    selectAll.checked = visibleCheckboxes.length > 0 && selectedCount === visibleCheckboxes.length;
    selectAll.indeterminate = selectedCount > 0 && selectedCount < visibleCheckboxes.length;
    bulkBar.hidden = selectedCount === 0;
    byId('selected-count').textContent = selectedCount + ' selected';
    // The armed label names a count, so a changed selection must be confirmed afresh.
    disarm(byId('delete-selected'));
  };

  const applyFilters = () => {
    const searchInput = byId('phone-search');
    if (!searchInput) return; // Empty state: nothing to filter.

    const query = searchInput.value.trim().toLowerCase();
    const model = byId('model-filter').value;
    const days = byId('updated-filter').value;
    const rows = Array.from(document.querySelectorAll('#phone-rows tr'));
    let visibleCount = 0;

    rows.forEach((row) => {
      const isVisible =
        matchesSearch(row, query) && (model === '' || row.dataset.model === model) && matchesUpdated(row, days);
      row.hidden = !isVisible;
      // A filtered-out row is never left selected, so only visible rows can be bulk deleted.
      if (!isVisible) row.querySelector('.row-select').checked = false;
      if (isVisible) visibleCount += 1;
    });

    byId('result-count').textContent = 'Showing ' + visibleCount + ' of ' + rows.length;
    byId('no-matches').hidden = visibleCount !== 0;
    document.querySelector('.table-wrap').hidden = visibleCount === 0;
    updateSelectionUi();
  };

  const clearFilters = () => {
    FILTER_IDS.forEach((id) => {
      byId(id).value = '';
    });
    applyFilters();
    byId('phone-search').focus();
  };

  // Delegated, because live updates replace the filter controls.
  const onFilterEvent = (event) => {
    if (FILTER_IDS.includes(event.target.id)) applyFilters();
  };
  document.addEventListener('input', onFilterEvent);
  document.addEventListener('change', onFilterEvent);

  document.addEventListener('change', (event) => {
    if (event.target.id === 'select-all') {
      rowCheckboxes().forEach((checkbox) => {
        if (!checkbox.closest('tr').hidden) checkbox.checked = event.target.checked;
      });
      updateSelectionUi();
    } else if (event.target.classList.contains('row-select')) {
      updateSelectionUi();
    }
  });

  // ---- Click to copy ---------------------------------------------------------------------

  // Fallback for browsers or contexts without the async Clipboard API.
  const copyWithSelection = (text) => {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    const succeeded = document.execCommand('copy');
    helper.remove();
    if (!succeeded) throw new Error('Copy command was rejected');
  };

  const copyText = async (text) => {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch (error) {
        // Permission denied or document not focused: try the selection fallback.
      }
    }
    copyWithSelection(text);
  };

  const showCopyStatus = (button, message, stateClass) => {
    const status = button.querySelector('.copy-status');
    status.textContent = message;
    button.classList.add(stateClass);
    clearTimeout(button.copyTimer);
    button.copyTimer = setTimeout(() => {
      status.textContent = '';
      button.classList.remove(stateClass);
    }, COPY_FEEDBACK_MS);
  };

  document.addEventListener('click', async (event) => {
    if (event.target.id === 'clear-filters') {
      clearFilters();
      return;
    }
    if (event.target.id === 'delete-selected') {
      deleteSelected(event.target);
      return;
    }
    const deleteButton = event.target.closest('.delete-number');
    if (deleteButton) {
      deleteOne(deleteButton);
      return;
    }
    const button = event.target.closest('.copy-number');
    if (!button) return;
    try {
      await copyText(button.dataset.copy);
      showCopyStatus(button, 'Copied', 'is-copied');
    } catch (error) {
      showCopyStatus(button, 'Copy failed', 'is-failed');
    }
  });

  // ---- Live updates ----------------------------------------------------------------------

  const readFilterValues = () => FILTER_IDS.map((id) => (byId(id) ? byId(id).value : ''));

  const restoreFilterValues = (values) => {
    FILTER_IDS.forEach((id, index) => {
      const control = byId(id);
      // A select silently keeps "All" when the previously chosen model no longer exists.
      if (control) control.value = values[index];
    });
  };

  const highlightRows = (phoneNumbers) => {
    document.querySelectorAll('#phone-rows tr').forEach((row) => {
      if (!phoneNumbers.has(row.dataset.number)) return;
      row.classList.add('is-fresh');
      setTimeout(() => row.classList.remove('is-fresh'), ROW_HIGHLIGHT_MS);
    });
  };

  // Re-reads the server-rendered page and swaps in its <main>, keeping the chosen filters.
  const reloadList = async (changedNumbers) => {
    const response = await fetch('/', { headers: { accept: 'text/html' } });
    if (!response.ok) throw new Error('Reload failed with status ' + response.status);
    const freshDocument = new DOMParser().parseFromString(await response.text(), 'text/html');
    const freshMain = freshDocument.querySelector('main');
    if (!freshMain) throw new Error('Reloaded page has no main element');

    const filterValues = readFilterValues();
    const previouslySelected = new Set(selectedNumbers());
    const searchHadFocus = document.activeElement && document.activeElement.id === 'phone-search';
    document.querySelector('main').replaceWith(document.importNode(freshMain, true));
    restoreFilterValues(filterValues);
    rowCheckboxes().forEach((checkbox) => {
      checkbox.checked = previouslySelected.has(checkbox.value);
    });
    if (searchHadFocus && byId('phone-search')) byId('phone-search').focus();
    localizeTimes();
    applyFilters();
    highlightRows(changedNumbers);
  };

  const liveStatus = byId('live-status');
  const setLiveStatus = (isConnected) => {
    if (!liveStatus) return;
    liveStatus.hidden = false;
    liveStatus.textContent = isConnected ? 'Live' : 'Reconnecting…';
    liveStatus.classList.toggle('is-offline', !isConnected);
  };

  let pendingNumbers = new Set();
  let refreshTimer = null;
  let lastRefreshAt = 0;

  const runRefresh = async () => {
    const changedNumbers = pendingNumbers;
    pendingNumbers = new Set();
    refreshTimer = null;
    lastRefreshAt = Date.now();
    try {
      await reloadList(changedNumbers);
    } catch (error) {
      setLiveStatus(false);
    }
  };

  const scheduleRefresh = (phoneNumber) => {
    if (phoneNumber) pendingNumbers.add(phoneNumber);
    if (refreshTimer !== null) return;
    const waitMs = Math.max(0, MIN_REFRESH_INTERVAL_MS - (Date.now() - lastRefreshAt));
    refreshTimer = setTimeout(runRefresh, waitMs);
  };

  // ---- Deleting -------------------------------------------------------------------------

  // First click arms the button and returns false; a second click within the window returns true.
  const confirmByClickingTwice = (button, confirmLabel) => {
    if (button.classList.contains('is-armed')) {
      disarm(button);
      return true;
    }
    button.dataset.label = button.textContent;
    button.textContent = confirmLabel;
    button.classList.add('is-armed');
    button.armTimer = setTimeout(() => disarm(button), CONFIRM_WINDOW_MS);
    return false;
  };

  const showActionError = (message) => {
    const errorElement = byId('action-error');
    if (!errorElement) return;
    errorElement.textContent = message;
    errorElement.hidden = message === '';
  };

  // The toast lives outside <main>, so a live reload of the list does not remove it.
  let toastTimer = null;
  const showSuccessToast = (message) => {
    let toast = byId('toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toast';
      toast.className = 'toast';
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), TOAST_VISIBLE_MS);
  };

  const sendDeleteRequest = async (url, options) => {
    const response = await fetch(url, options);
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || !body.success) {
      throw new Error(body && body.error ? body.error : 'Request failed with status ' + response.status);
    }
    return body.data;
  };

  const runDelete = async (button, url, options, describeSuccess) => {
    button.disabled = true;
    showActionError('');
    try {
      const result = await sendDeleteRequest(url, options);
      showSuccessToast(describeSuccess(result));
    } catch (error) {
      showActionError('Could not delete: ' + error.message);
    } finally {
      button.disabled = false;
      // Reload either way, so the list matches the server even after a failure.
      scheduleRefresh(null);
    }
  };

  const deleteOne = (button) => {
    if (!confirmByClickingTwice(button, 'Confirm?')) return;
    runDelete(
      button,
      '/api/phones/' + encodeURIComponent(button.dataset.number),
      { method: 'DELETE' },
      (result) => 'Deleted ' + result.phone_number,
    );
  };

  const deleteSelected = (button) => {
    const phoneNumbers = selectedNumbers();
    if (phoneNumbers.length === 0) return;
    const noun = phoneNumbers.length === 1 ? ' number' : ' numbers';
    if (!confirmByClickingTwice(button, 'Confirm: delete ' + phoneNumbers.length + noun + '?')) return;
    runDelete(
      button,
      '/api/phones/delete',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone_numbers: phoneNumbers }),
      },
      // The server's count, since another dashboard may have removed some of them first.
      (result) => 'Deleted ' + result.deleted_count + (result.deleted_count === 1 ? ' number' : ' numbers'),
    );
  };

  const readChangedNumber = (event) => {
    try {
      return JSON.parse(event.data).phone_number;
    } catch (error) {
      return null; // Unreadable payload: still reload, just without a highlight.
    }
  };

  const startLiveUpdates = () => {
    if (!('EventSource' in window)) return;
    const source = new EventSource('/events');
    let hasConnectedBefore = false;
    source.addEventListener('open', () => {
      setLiveStatus(true);
      // Catch up on anything saved while the connection was down.
      if (hasConnectedBefore) scheduleRefresh(null);
      hasConnectedBefore = true;
    });
    source.addEventListener('error', () => setLiveStatus(false));
    source.addEventListener('phones-changed', (event) => scheduleRefresh(readChangedNumber(event)));
  };

  localizeTimes();
  applyFilters();
  startLiveUpdates();
})();
