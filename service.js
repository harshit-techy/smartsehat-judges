window.CentrebookI18n.ready.then(() => {
  'use strict';

  const { t, locale, count: counted } = window.CentrebookI18n;

  const byId = (id) => document.getElementById(id);
  const store = window.CentrebookData.createStore();
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' });
  const outcomes = { full: t('Full portion'), partial: t('Partial portion'), missed: t('Missed meal'), unlogged: t('No meal record') };
  const reasonKey = 'centrebook-last-meal-gap-reason';
  const selected = new Set();
  const list = byId('serving-list');
  const dialog = byId('gap-dialog');
  const dialogForm = byId('gap-form');
  const outcomeInput = dialogForm.elements.namedItem('outcome');
  const reasonInput = dialogForm.elements.namedItem('reason');
  const sourceOutcomes = { full: 'Full portion', partial: 'Partial portion', missed: 'Missed meal', unlogged: 'Unlogged' };
  const sourceReasons = { stock: 'Too few portions prepared', late: 'Meal was delayed', delivery: 'Supply did not arrive', other: 'Other', '': 'No reason given' };
  const reasons = Object.fromEntries(Object.entries(sourceReasons).map(([code, label]) => [code, t(label)]));
  const selectEveryoneButton = byId('select-everyone');
  const confirmButton = byId('confirm-full');
  const exportButton = byId('export-receipt');
  const plateTally = byId('plate-tally');
  let editingChildId = null;
  let lastReason = '';
  let cloud;

  try {
    const savedReason = window.localStorage.getItem(reasonKey);
    if (Object.hasOwn(reasons, savedReason)) lastReason = savedReason;
  } catch {
    // Keep the preference in memory when browser storage is unavailable.
  }

  function note(element, message = '', isError = false) {
    element.textContent = message;
    element.toggleAttribute('data-error', isError);
  }

  function outcomeText(outcome, reason) {
    const label = outcomes[outcome ?? 'unlogged'];
    return reason && Object.hasOwn(reasons, reason) ? `${label} (${reasons[reason].toLowerCase()})` : label;
  }

  function renderPlate(status) {
    byId('full-count').textContent = status.fullCount;
    byId('partial-count').textContent = status.partialCount;
    byId('missed-count').textContent = status.missedCount;
    byId('unlogged-count').textContent = status.unloggedCount;
    byId('prepared-count').textContent = status.prepared ?? '–';
    byId('remaining-count').textContent = status.remainingPortions ?? '–';

    const marks = status.children.map(({ outcome }) => {
      const mark = document.createElement('span');
      mark.classList.toggle('filled', outcome === 'full');
      return mark;
    });
    plateTally.replaceChildren(...marks);
    plateTally.hidden = marks.length === 0;

    const unconfirmed = status.fullCount < status.presentCount;
    const noPrep = status.prepared === null;
    byId('prep-note').hidden = !unconfirmed || status.remainingPortions !== 0;
    byId('prep-message').textContent = noPrep ? t('No cooked count saved.') : t('No portions left to confirm.');
  }

  function renderSelection(status) {
    const capacity = status.remainingPortions ?? 0;
    const outstanding = status.presentCount - status.fullCount;
    const atLimit = selected.size >= capacity;
    for (const input of list.querySelectorAll('input')) {
      input.checked = selected.has(input.value);
      input.disabled = input.dataset.served === 'true' || (atLimit && !input.checked);
    }

    confirmButton.disabled = selected.size === 0 || selected.size > capacity;
    selectEveryoneButton.setAttribute('aria-disabled', String(capacity < outstanding));

    let message = t('{0} selected, {1} left.', [selected.size, counted(capacity, 'portion')]);
    if (status.prepared === null) message = t('Record the cooked portions before confirming.');
    else if (capacity === 0) message = t('No full portions are available to confirm.');
    else if (capacity < outstanding) message += ' ' + t('Select only the children you served a full portion.');
    byId('selection-note').textContent = message;
  }

  function renderLedger(status) {
    const selectable = status.children.filter(({ outcome }) => outcome !== 'full');
    const eligible = new Set(selectable.map(({ id }) => id));
    for (const id of selected) {
      if (!eligible.has(id)) selected.delete(id);
    }
    if (selected.size > (status.remainingPortions ?? 0)) selected.clear();

    byId('present-count').textContent = status.presentCount;
    byId('empty-ledger').hidden = status.presentCount !== 0;
    byId('full-form').hidden = status.presentCount === 0;
    byId('ledger-instruction').hidden = !selectable.length || !status.remainingPortions;
    byId('confirmation').hidden = selectable.length === 0;

    const rows = status.children.map((child) => {
      const row = byId('serving-row').content.firstElementChild.cloneNode(true);
      const input = row.querySelector('input');
      const button = row.querySelector('.gap-button');
      const hasGap = child.outcome === 'partial' || child.outcome === 'missed';
      row.dataset.childId = child.id;
      row.dataset.outcome = child.outcome ?? 'unlogged';
      input.value = child.id;
      input.dataset.served = child.outcome === 'full';
      row.querySelector('.serve-check').hidden = child.outcome === 'full';
      row.querySelector('.check-name').textContent = t('Select {0} for a full portion', [child.name]);
      row.querySelector('.child-name').textContent = child.name;
      row.querySelector('.outcome-text').textContent = outcomeText(child.outcome, child.reason);
      button.textContent = child.outcome === 'full' ? t('Correct meal') : hasGap ? t('Edit gap') : t('Log gap');
      button.setAttribute('aria-label', t('{0} for {1}', [button.textContent, child.name]));
      return row;
    });
    list.replaceChildren(...rows);
    renderSelection(status);
  }

  function renderReceipt(status) {
    const recoveries = status.children.filter(({ recovered, firstGap }) => recovered && firstGap);
    const rows = recoveries.map((child) => {
      const row = document.createElement('li');
      row.className = 'receipt-row';
      const name = document.createElement('strong');
      name.textContent = child.name;
      const earlier = document.createElement('span');
      earlier.textContent = t('First recorded as a {0}', [outcomeText(child.firstGap.outcome, child.firstGap.reason).toLowerCase()]);
      const later = document.createElement('span');
      later.textContent = t('Full portion confirmed');
      row.append(name, earlier, later);
      return row;
    });
    const receipt = byId('receipt-list');
    receipt.replaceChildren(...rows);
    receipt.hidden = rows.length === 0;
    byId('recovery-summary').textContent = status.recoveredCount
      ? t('{0} closed today', [counted(status.recoveredCount, 'meal gap')])
      : t('The CSV includes the meal outcome of each child present.');
    exportButton.disabled = status.presentCount === 0;
  }

  function render() {
    const state = store.getState();
    const status = store.getServiceStatus();
    const date = byId('session-date');
    date.dateTime = state.date;
    date.textContent = dates.format(new Date(state.date));
    note(byId('storage-note'), t(state.storageStatus?.message ?? ''));
    renderPlate(status);
    renderLedger(status);
    renderReceipt(status);
  }

  function saveToCloud() {
    if (!cloud) return;
    const { storageStatus, ...snapshot } = store.getState();
    cloud.save(snapshot);
  }

  function showCloudStatus(status) {
    const messages = {
      offline: t('Database unavailable. Retry sync when you are back online.'),
      conflict: t('The browser and database copies differ. Choose which copy to keep.'),
    };
    const panel = byId('cloud-status');
    const containedFocus = panel.contains(document.activeElement);
    panel.hidden = !messages[status];
    panel.dataset.status = status;
    byId('cloud-message').textContent = messages[status] ?? '';
    byId('cloud-retry').hidden = status !== 'offline';
    byId('cloud-browser').hidden = status !== 'conflict';
    byId('cloud-database').hidden = status !== 'conflict';
    if (containedFocus && document.activeElement === document.body) byId('cloud-message').focus();
  }

  function onRemote(snapshot) {
    const previous = store.getServiceStatus();
    const restored = snapshot === null ? store.reset().ok : store.restore(snapshot);
    if (!restored) return false;
    const next = store.getServiceStatus();
    if (JSON.stringify(previous) === JSON.stringify(next)) {
      note(byId('storage-note'), t(store.getState().storageStatus?.message ?? ''));
      return true;
    }

    const hadFocus = dialog.open || byId('full-form').contains(document.activeElement);
    const wasEditing = dialog.open || selected.size > 0;
    if (dialog.open) dialog.close();
    selected.clear();
    render();
    note(byId('meal-feedback'), wasEditing ? t('Meal records changed during sync. Review the ledger before saving.') : '');
    if (hadFocus) byId('ledger-title').focus({ preventScroll: true });
    return true;
  }

  function openGapDialog(child) {
    editingChildId = child.id;
    byId('gap-child').textContent = child.name;
    byId('gap-title').textContent = child.outcome === 'full' ? t('Correct the meal outcome') : t('Record a meal gap');
    const hasGap = child.outcome === 'partial' || child.outcome === 'missed';
    dialogForm.reset();
    if (hasGap) outcomeInput.value = child.outcome;
    reasonInput.value = hasGap ? child.reason ?? '' : lastReason;
    note(byId('gap-error'));
    dialog.showModal();
    (Array.from(outcomeInput).find((input) => input.checked) ?? outcomeInput[0]).focus();
  }

  function resetFocusToRow(childId) {
    const row = [...list.children].find((item) => item.dataset.childId === childId);
    (row?.querySelector('.gap-button') ?? byId('ledger-title')).focus({ preventScroll: true });
  }

  function csvCell(value) {
    let plain = String(value ?? '');
    if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(plain)) plain = `'${plain}`;
    return `"${plain.replaceAll('"', '""')}"`;
  }

  function downloadReceipt() {
    const { date } = store.getState();
    const { children } = store.getServiceStatus();
    if (!children.length) return;
    const translate = byId('english-receipt').checked ? (value) => value : t;
    const rows = [
      ['Session date', 'Child ID', 'Child name', 'First gap', 'First gap reason', 'Current meal', 'Current reason', 'Recovered'].map((header) => translate(header)),
      ...children.map(({ id, name, firstGap, outcome, reason, recovered }) => [
        date, id, name, firstGap ? translate(sourceOutcomes[firstGap.outcome]) : '',
        firstGap?.reason ? translate(sourceReasons[firstGap.reason]) : '',
        translate(sourceOutcomes[outcome ?? 'unlogged']), reason ? translate(sourceReasons[reason]) : '',
        translate(recovered ? 'Yes' : 'No'),
      ]),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv, '\r\n'], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `smartsehat-service-${date}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (typeof store.getServiceStatus !== 'function' || typeof store.confirmFullServings !== 'function') {
    note(byId('storage-note'), t('The serving ledger could not load. Reload to get the latest version.'), true);
    return;
  }

  list.addEventListener('change', (event) => {
    const input = event.target;
    if (input.name !== 'full-portion') return;
    const status = store.getServiceStatus();
    const child = status.children.find(({ id }) => id === input.value);
    if (!input.checked) selected.delete(input.value);
    else if (child && child.outcome !== 'full' && selected.size < (status.remainingPortions ?? 0)) {
      selected.add(input.value);
    }
    note(byId('meal-feedback'));
    renderSelection(status);
  });

  selectEveryoneButton.addEventListener('click', () => {
    const status = store.getServiceStatus();
    const outstanding = status.children.filter(({ outcome }) => outcome !== 'full');
    if (outstanding.length > status.remainingPortions) return;
    for (const { id } of outstanding) selected.add(id);
    note(byId('meal-feedback'));
    renderSelection(status);
  });

  list.addEventListener('click', (event) => {
    const button = event.target.closest('.gap-button');
    if (!button) return;
    const childId = button.closest('.serving-row').dataset.childId;
    const child = store.getServiceStatus().children.find(({ id }) => id === childId);
    if (child) openGapDialog(child);
  });

  byId('full-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const ids = [...selected];
    if (ids.length === 0) return;
    const result = store.confirmFullServings(ids);
    if (!result.ok) {
      render();
      note(byId('meal-feedback'), t(result.error), true);
      byId('ledger-title').focus({ preventScroll: true });
      return;
    }
    selected.clear();
    render();
    saveToCloud();
    note(byId('meal-feedback'), t('Confirmed {0}.', [counted(ids.length, 'full portion')]));
    byId('ledger-title').focus({ preventScroll: true });
  });

  byId('cancel-gap').addEventListener('click', () => dialog.close());
  dialogForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const outcome = outcomeInput.value;
    const reason = reasonInput.value || null;
    if (outcome !== 'partial' && outcome !== 'missed') return;
    const child = store.getServiceStatus().children.find(({ id }) => id === editingChildId);
    if (!child) {
      note(byId('gap-error'), t('Mark the child present in the register before recording a meal.'), true);
      return;
    }
    const result = store.recordMeal(child.id, outcome, reason);
    if (!result.ok) {
      note(byId('gap-error'), t(result.error), true);
      return;
    }
    lastReason = reason ?? '';
    try {
      window.localStorage.setItem(reasonKey, lastReason);
    } catch {
      // The in-memory choice still applies to this page.
    }
    selected.delete(child.id);
    dialog.close();
    render();
    saveToCloud();
    note(byId('meal-feedback'), t('{0} recorded for {1}.', [outcomes[outcome], child.name]));
    resetFocusToRow(child.id);
  });

  exportButton.addEventListener('click', downloadReceipt);

  render();
  cloud = window.CentrebookCloud?.connect({ onRemote, onStatus: showCloudStatus });
  byId('cloud-retry').addEventListener('click', () => cloud?.retry());
  byId('cloud-browser').addEventListener('click', () => cloud?.useBrowser());
  byId('cloud-database').addEventListener('click', () => cloud?.useDatabase());
}).finally(window.CentrebookI18n.finishLoading);
