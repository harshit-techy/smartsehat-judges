window.CentrebookI18n.ready.then(() => {
  'use strict';

  const { t, locale, count: counted, forms } = window.CentrebookI18n;

  const byId = (id) => document.getElementById(id);
  const model = window.CentrebookKitchen;
  const store = window.CentrebookData?.createStore();
  if (!model || !store?.setPantry || !store?.commitBatch) {
    const notice = byId('load-error');
    notice.textContent = t('The kitchen planner could not load. Reload the page to try again.');
    notice.hidden = false;
    return;
  }

  const { ingredients, recipes, calculate } = model;
  const recipeLabels = new Map(recipes.map(({ id, label }) => [id, t(label)]));
  const numbers = new Intl.NumberFormat(locale);
  const dates = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const form = byId('pantry-form');
  const menu = byId('menu');
  const scenario = byId('scenario');
  const query = new URLSearchParams(window.location.search);
  const requestedMenu = query.get('menu');
  if (requestedMenu && [...menu.options].some(({ value }) => value === requestedMenu)) menu.value = requestedMenu;
  scenario.checked = query.get('scenario') === '1';
  const savePantry = byId('save-pantry');
  const discardPantry = byId('discard-pantry');
  const saveBatch = byId('save-batch');
  const pantryFeedback = byId('pantry-feedback');
  const batchFeedback = byId('batch-feedback');
  const stockInputs = new Map();
  let cloud;

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function write(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function showMessage(node, text) {
    write(node, text);
    node.hidden = !text;
  }

  function feedback(node, text, tone = '') {
    node.dataset.tone = tone;
    write(node, text);
  }

  function grams(amount) {
    return t('{0} g', [amount]);
  }

  function makeStockFields() {
    const fields = byId('stock-fields');
    for (const { id, label } of ingredients) {
      const row = element('div');
      const name = element('label', t(label));
      const unit = element('span', ' ' + t('in grams'));
      const field = element('div');
      const input = element('input');
      const suffix = element('span', t('g'));
      row.className = 'stock-field';
      name.htmlFor = `stock-${id}`;
      unit.className = 'visually-hidden';
      name.append(unit);
      field.className = 'gram-field';
      input.id = name.htmlFor;
      input.name = id;
      input.type = 'number';
      input.inputMode = 'numeric';
      input.min = '0';
      input.max = '999999';
      input.step = '1';
      input.required = true;
      input.autocomplete = 'off';
      suffix.setAttribute('aria-hidden', 'true');
      stockInputs.set(id, input);
      field.append(input, suffix);
      row.append(name, field);
      fields.append(row);
    }
  }

  function replaceStock(stock) {
    for (const [id, input] of stockInputs) input.value = stock[id];
  }

  function readStock(saved) {
    const stock = {};
    let dirty = false;
    let valid = true;
    for (const [id, input] of stockInputs) {
      const value = input.valueAsNumber;
      const isValid = input.validity.valid;
      stock[id] = value;
      valid &&= isValid;
      dirty ||= value !== saved[id];
      if (isValid) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid', 'true');
    }
    return { stock, dirty, valid };
  }

  function tableHeader(label, scope) {
    const th = element('th', label);
    th.scope = scope;
    return th;
  }

  function quantityRows(rows, value) {
    return rows.map((row) => {
      const item = element('li');
      item.append(element('span', t(row.label)), element('strong', value(row)));
      return item;
    });
  }

  function recipeMix(batches) {
    return batches.map(({ id, portions }) => t('{0} of {1}', [counted(portions, 'portion'), recipeLabels.get(id)])).join(' + ');
  }

  function renderRecipeReference() {
    byId('recipe-head').append(...recipes.map(({ label }) => tableHeader(t(label), 'col')));
    const rows = ingredients.map(({ id, label }) => {
      const row = element('tr');
      row.append(tableHeader(t(label), 'row'));
      for (const recipe of recipes) row.append(element('td', grams(recipe.grams[id])));
      return row;
    });
    byId('recipe-rows').replaceChildren(...rows);
  }

  function renderAttendance(state) {
    const present = state.children.filter(({ attendance }) => attendance === 'present').length;
    const unmarked = state.children.filter(({ attendance }) => attendance === 'unmarked').length;
    const prepared = state.preparedPortions ?? 0;
    const needed = Math.max(0, present - store.getMealPlan().preparedForPresent);
    const enrolled = state.children.length;
    const showScenario = present === 0 && enrolled > 0;
    if (!showScenario) scenario.checked = false;
    byId('scenario-choice').hidden = !showScenario;
    write(byId('scenario-label'), forms(enrolled, 'Preview a batch for {0} enrolled child', 'Preview a batch for {0} enrolled children'));
    write(byId('present-count'), numbers.format(present));
    write(byId('prepared-count'), numbers.format(prepared));
    write(byId('needed-count'), numbers.format(needed));
    showMessage(byId('attendance-note'), unmarked ? t('Attendance still to mark for {0}', [numbers.format(unmarked)]) : '');
    return { present, unmarked, demand: scenario.checked ? enrolled : needed };
  }

  function renderHistory(batches) {
    const rows = [...batches].reverse().map(({ portions, recipes: batchRecipes }) => {
      const row = element('li');
      row.append(element('strong', counted(portions, 'portion')), element('span', recipeMix(batchRecipes)));
      return row;
    });
    const history = byId('history-list');
    history.replaceChildren(...rows);
    history.hidden = !rows.length;
    byId('history-empty').hidden = rows.length > 0;
  }

  function renderDocketDetails(result) {
    const showStockUse = result?.planned > 0;
    const showRestock = result?.restock.length > 0;
    byId('docket-lines').hidden = !showStockUse && !showRestock;
    byId('allocation').hidden = !showStockUse;
    byId('stock-use').hidden = !showStockUse;
    byId('restock').hidden = !showRestock;

    if (showStockUse) {
      byId('planned-batches').replaceChildren(...quantityRows(result.batches, ({ portions }) => counted(portions, 'portion')));
      const rows = ingredients.map(({ id, label }) => {
        const row = element('tr');
        row.append(tableHeader(t(label), 'row'), element('td', grams(result.used[id])), element('td', grams(result.remaining[id])));
        return row;
      });
      byId('stock-use-rows').replaceChildren(...rows);
    }

    if (showRestock) {
      byId('restock-list').replaceChildren(...quantityRows(result.restock, ({ grams: amount }) => grams(amount)));
      write(byId('restock-batches'), t('For full coverage, make {0}.', [recipeMix(result.restockBatches)]));
    }
  }

  function renderDocket({ present, unmarked, demand }, draft) {
    const plan = demand && draft.valid ? calculate({ stock: draft.stock, demand, menu: menu.value }) : null;
    const result = plan?.ok ? plan : null;
    let title;
    let note;
    if (result) {
      title = t('{0} of {1}', [numbers.format(result.planned), counted(demand, 'portion')]);
      note = result.shortfall
        ? t(draft.dirty ? '{0} short with these pantry edits.' : '{0} short with current stock.', [counted(result.shortfall, 'portion')])
        : t(scenario.checked ? 'This batch covers the enrolled-children scenario.' : 'This batch covers all portions still needed.');
    } else if (demand) {
      title = t('Check pantry quantities');
      note = plan?.error ?? t('Enter whole grams from 0 to 9,99,999 in each field.');
    } else if (present) {
      title = t('No portions still needed');
      note = t('Cooked portions cover the children marked present.');
    } else if (unmarked) {
      title = t('Waiting for attendance');
      note = t('Mark children present in the register to plan a batch.');
    } else {
      title = t('No children present');
      note = t('A batch can be saved once a child is marked present.');
    }

    const coverage = byId('coverage');
    coverage.dataset.tone = result?.shortfall ? 'short' : result ? 'full' : 'idle';
    write(byId('coverage-title'), title);
    write(byId('coverage-note'), note);
    byId('coverage-track').hidden = !result;
    if (result) byId('coverage-fill').style.setProperty('--coverage', `${result.planned / demand * 100}%`);
    renderDocketDetails(result);

    byId('docket-actions').hidden = demand === 0;
    saveBatch.disabled = scenario.checked || draft.dirty || !result?.planned;
    write(saveBatch, scenario.checked || !result?.planned ? t('Save batch') : t('Save {0}', [counted(result.planned, 'portion')]));
    let actionNote = t('Saving subtracts stock and updates prepared portions.');
    if (scenario.checked) actionNote = t('Scenario only. Mark attendance to save a batch.');
    else if (!draft.valid) actionNote = t('Correct the pantry quantities, then save the pantry.');
    else if (draft.dirty) actionNote = t('This preview uses unsaved stock. Save the pantry first.');
    else if (!result?.planned) actionNote = t('Restock or change the menu to make a batch.');
    write(byId('batch-note'), actionNote);
    return { result, demand };
  }

  function render() {
    const state = store.getState();
    const draft = readStock(state.pantry);
    const attendance = renderAttendance(state);
    const day = byId('session-date');
    day.dateTime = state.date;
    write(day, dates.format(new Date(state.date)));
    savePantry.disabled = !draft.dirty;
    discardPantry.hidden = !draft.dirty;
    showMessage(byId('storage-note'), t(state.storageStatus?.message ?? ''));
    renderHistory(state.batches);
    return renderDocket(attendance, draft);
  }

  function saveToCloud() {
    if (!cloud) return;
    const { storageStatus, ...snapshot } = store.getState();
    cloud.save(snapshot);
  }

  function showCloudStatus(status) {
    const messages = {
      offline: t('Database connection unavailable. Retry when you’re back online.'),
      conflict: t('The browser and database copies differ. Choose which copy to keep.'),
    };
    const panel = byId('cloud-status');
    panel.hidden = !messages[status];
    panel.dataset.status = status;
    write(byId('cloud-message'), messages[status] ?? '');
    byId('cloud-retry').hidden = status !== 'offline';
    byId('cloud-browser').hidden = status !== 'conflict';
    byId('cloud-database').hidden = status !== 'conflict';
  }

  function onRemote(snapshot) {
    const before = store.getState().pantry;
    const draft = readStock(before);
    const restored = snapshot === null ? store.reset().ok : store.restore(snapshot);
    if (!restored) return false;

    const after = store.getState().pantry;
    const stockChanged = ingredients.some(({ id }) => before[id] !== after[id]);
    for (const [id, input] of stockInputs) {
      if (draft.stock[id] === before[id]) input.value = after[id];
    }
    if (stockChanged) {
      const { dirty, valid } = readStock(after);
      const message = dirty ? t('Pantry stock changed during sync. Review your edits before saving.') : '';
      feedback(pantryFeedback, message, valid ? '' : 'error');
    }
    feedback(batchFeedback, '');
    render();
    return true;
  }

  makeStockFields();
  renderRecipeReference();
  replaceStock(store.getState().pantry);
  render();
  byId('kitchen-workspace').hidden = false;

  form.addEventListener('input', () => {
    const { valid, dirty } = readStock(store.getState().pantry);
    const message = valid ? (dirty ? t('Unsaved pantry edits.') : '') : t('Enter whole grams from 0 to 9,99,999.');
    feedback(pantryFeedback, message, valid ? '' : 'error');
    feedback(batchFeedback, '');
    render();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const draft = readStock(store.getState().pantry);
    if (!draft.dirty || !draft.valid) return;
    const result = store.setPantry(draft.stock);
    if (!result.ok) {
      feedback(pantryFeedback, t(result.error ?? '') || t('Pantry stock could not be saved.'), 'error');
      return;
    }
    replaceStock(store.getState().pantry);
    feedback(pantryFeedback, t('Pantry saved.'));
    render();
    pantryFeedback.focus();
    saveToCloud();
  });

  discardPantry.addEventListener('click', () => {
    replaceStock(store.getState().pantry);
    feedback(pantryFeedback, t('Pantry edits discarded.'));
    render();
    stockInputs.values().next().value.focus();
  });

  [menu, scenario].forEach((control) => control.addEventListener('change', () => {
    feedback(batchFeedback, '');
    render();
  }));

  saveBatch.addEventListener('click', () => {
    const { result, demand } = render();
    if (saveBatch.disabled) return;

    const saved = store.commitBatch(menu.value);
    if (!saved.ok) {
      feedback(batchFeedback, t(saved.error ?? '') || t('The batch could not be saved.'), 'error');
      render();
      batchFeedback.focus();
      return;
    }

    const planned = saved.planned ?? result.planned;
    const stillNeeded = Math.max(0, demand - planned);
    replaceStock(store.getState().pantry);
    feedback(pantryFeedback, '');
    const next = stillNeeded ? t('{0} still needed.', [counted(stillNeeded, 'portion')]) : t('All needed portions are prepared.');
    feedback(batchFeedback, t('Saved {0}. {1}', [counted(planned, 'portion'), next]));
    render();
    batchFeedback.focus();
    saveToCloud();
  });

  cloud = window.CentrebookCloud?.connect({ onRemote, onStatus: showCloudStatus });
  byId('cloud-retry').addEventListener('click', () => cloud.retry());
  byId('cloud-browser').addEventListener('click', () => cloud.useBrowser());
  byId('cloud-database').addEventListener('click', () => cloud.useDatabase());
});
