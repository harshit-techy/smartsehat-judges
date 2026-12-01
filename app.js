window.CentrebookI18n.ready.then(() => {
  'use strict';

  const { t, locale, forms } = window.CentrebookI18n;

  const roster = document.querySelector('#roster');
  const workItems = document.querySelector('#work-items');
  const attentionItems = document.querySelector('#attention-items');
  const rationForm = document.querySelector('#ration-form');
  const preparedInput = document.querySelector('#prepared-portions');
  const dialog = document.querySelector('#visit-dialog');
  const dialogBody = document.querySelector('#dialog-body');
  const toast = document.querySelector('#toast');
  const resetButton = document.querySelector('#reset-demo');
  const markAllButton = document.querySelector('#mark-all-present');
  const viewButtons = [...document.querySelectorAll('.view-button')];
  const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const mealLabels = { full: t('Full portion'), partial: t('Partial portion'), missed: t('No portion served') };
  const mealReasons = { stock: t('Too few portions prepared'), late: t('Meal was delayed'), delivery: t('Supply did not arrive'), other: t('Other') };
  const growthScreening = window.CentrebookGrowth;
  let cloud;
  let view = 'all';
  let toastTimer;
  let returnFocus;
  let toastFrame;

  if (window.CentrebookData) {
    start(window.CentrebookData.createStore());
  } else {
    const notice = document.querySelector('#roster-empty');
    notice.textContent = t('The register could not load. Refresh the page to try again.');
    notice.hidden = false;
    for (const button of [resetButton, ...viewButtons, ...rationForm.elements]) button.disabled = true;
  }

  function text(id, value) {
    document.getElementById(id).textContent = value;
  }

  function formatDate(date) {
    return dateFormat.format(new Date(date));
  }

  function fragment(id) {
    return document.getElementById(id).content.cloneNode(true);
  }

  function element(tag, className, label) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (label) node.textContent = label;
    return node;
  }

  function button(className, label, action, child, place) {
    const control = element('button', className, label);
    control.type = 'button';
    control.dataset.action = action;
    control.dataset.child = child.id;
    control.dataset.focusKey = `${place}-${child.id}-${action}`;
    control.setAttribute('aria-label', t('{0} for {1}', [label, child.name]));
    return control;
  }

  function setVisibleText(node, value) {
    node.textContent = value;
    node.hidden = !value;
  }

  function announce(message) {
    cancelAnimationFrame(toastFrame);
    clearTimeout(toastTimer);
    toast.textContent = '';
    toastFrame = requestAnimationFrame(() => {
      toast.textContent = message;
      toastTimer = setTimeout(() => { toast.textContent = ''; }, 5000);
    });
  }

  function syncState(store) {
    if (!cloud) return;
    const { storageStatus, ...snapshot } = store.getState();
    cloud.save(snapshot);
  }

  function showCloudStatus(state) {
    const messages = {
      offline: t('Database connection unavailable. Keep working in this browser and retry sync when ready.'),
      conflict: t('The browser and database copies differ. Choose which copy to keep.'),
    };
    const message = document.querySelector('#cloud-message');
    if (message.textContent !== (messages[state] ?? '')) message.textContent = messages[state] ?? '';
    document.querySelector('#cloud-status').hidden = !messages[state];
    document.querySelector('#cloud-retry').hidden = state !== 'offline';
    document.querySelector('#cloud-browser').hidden = state !== 'conflict';
    document.querySelector('#cloud-database').hidden = state !== 'conflict';
  }

  function rowStatus(child, actions, mealAlert, date) {
    const growthSaved = child.measurements.some((reading) => reading.date === date);
    if (actions.meal && mealAlert.level === 'urgent') return ['urgent', t('Meal missed today')];
    if (actions.meal && mealAlert.level === 'review') return ['review', t('Repeated meal gaps')];
    if (actions.growth) return ['due', t('Growth check due')];
    if (actions.meal) return ['due', growthSaved ? t('Growth check saved') : t('Meal follow-up open')];
    if (child.attendance !== 'present' && (actions.growthPending || mealAlert.level !== 'clear')) {
      const item = actions.growthPending ? t('Growth check') : t('Meal follow-up');
      return ['pending', t('{0} pending until present', [item])];
    }
    if (growthSaved) return ['saved', t('Growth check saved')];
    return ['clear', child.attendance === 'present' ? t('Nothing due today') : t('Next check {0}', [formatDate(child.dueDate)])];
  }

  function renderRow({ child, actions, mealAlert }, date) {
    const row = fragment('child-row-template');
    const profile = row.querySelector('.child-name');
    profile.textContent = child.name;
    profile.dataset.action = 'history';
    profile.dataset.child = child.id;
    profile.dataset.focusKey = `row-${child.id}-history`;
    profile.setAttribute('aria-label', t('View {0}’s record', [child.name]));
    row.querySelector('.child-meta').textContent = t('Age {0}', [child.age]);
    row.querySelector('legend').textContent = t('{0}’s attendance', [child.name]);

    for (const control of row.querySelectorAll('.attendance-button')) {
      control.dataset.child = child.id;
      control.dataset.focusKey = `row-${child.id}-${control.dataset.status}`;
      control.setAttribute('aria-pressed', String(control.dataset.status === child.attendance));
    }

    const [status, label] = rowStatus(child, actions, mealAlert, date);
    const statusNode = row.querySelector('.row-status');
    statusNode.dataset.state = status;
    statusNode.textContent = label;
    const rowButtons = row.querySelector('.row-buttons');
    if (actions.growth) rowButtons.append(button('action-button', t('Record check'), 'growth', child, 'row'));
    if (child.attendance === 'present') rowButtons.append(button('text-button', t('Log meal outcome'), 'meal', child, 'row'));
    if (!rowButtons.childElementCount) rowButtons.remove();
    return row;
  }

  function renderWorkItem({ child, actions }) {
    const item = element('div', 'work-item');
    const descriptions = [];
    if (actions.growth) descriptions.push(t('Growth check'));
    if (actions.meal) descriptions.push(actions.growth ? t('meal follow-up') : t('Meal follow-up'));
    item.append(element('h3', '', child.name), element('p', '', new Intl.ListFormat(locale).format(descriptions)));
    if (actions.growth) item.append(button('text-button', t('Record check'), 'growth', child, 'work'));
    if (actions.meal) item.append(button('text-button', t('Log meal outcome'), 'meal', child, 'work'));
    return item;
  }

  function renderMealAlerts(rows) {
    const alerts = rows.filter(({ actions, mealAlert }) => actions.meal && ['urgent', 'review'].includes(mealAlert.level));
    alerts.sort((a, b) => Number(b.mealAlert.level === 'urgent') - Number(a.mealAlert.level === 'urgent'));
    attentionItems.replaceChildren(...alerts.map(({ child, mealAlert }) => {
      const item = element('li', 'attention-item');
      item.dataset.level = mealAlert.level;
      const copy = element('div', 'attention-copy');
      const label = mealAlert.level === 'urgent' ? t('Meal missed today') : t('Repeated meal gaps');
      const detail = mealAlert.level === 'urgent' ? t('No portion was recorded as served.') : t('{0} logged meals in a row were partial or missed.', [mealAlert.streak]);
      const reason = mealReasons[mealAlert.reason];
      copy.append(element('strong', '', `${child.name} / ${label}`));
      copy.append(element('p', '', reason ? `${detail} ${reason}.` : detail));
      item.append(copy, button('text-button', t('Log meal outcome'), 'meal', child, 'alert'));
      return item;
    }));
    document.querySelector('#meal-attention').hidden = alerts.length === 0;
  }

  function renderRationPlan(plan) {
    const { presentCount, unmarkedCount, prepared, shortfall, extra, fullCount, partialCount, missedCount, unloggedCount } = plan;
    text('ration-needed', presentCount);
    text('ration-prepared', prepared ?? t('Not saved'));
    setVisibleText(document.querySelector('#ration-unmarked'), unmarkedCount === 0 ? ''
      : forms(unmarkedCount, 'Attendance still needs to be marked for {0} child.', 'Attendance still needs to be marked for {0} children.'));

    const status = document.querySelector('#ration-status');
    let message = t('Enter how many portions the centre cooked.');
    let tone = 'idle';
    if (shortfall > 0) {
      message = forms(shortfall, 'Prepare {0} more portion for the children marked present.', 'Prepare {0} more portions for the children marked present.');
      tone = 'short';
    } else if (prepared !== null && presentCount === 0 && unmarkedCount > 0) {
      message = t('Mark attendance to compare the count with today’s needs.');
    } else if (extra > 0) {
      message = forms(extra, '{0} extra portion for the current attendance count.', '{0} extra portions for the current attendance count.');
      tone = 'ready';
    } else if (prepared !== null && presentCount > 0) {
      message = t('Cooked portions cover all children marked present.');
      tone = 'ready';
    } else if (prepared !== null) {
      message = t('No children are marked present.');
    }
    status.dataset.state = tone;
    if (status.textContent !== message) status.textContent = message;

    const count = prepared === null ? '' : String(prepared);
    if (preparedInput.value === preparedInput.defaultValue) preparedInput.value = count;
    preparedInput.defaultValue = count;
    text('meal-full', fullCount);
    text('meal-partial', partialCount);
    text('meal-missed', missedCount);
    text('meal-unlogged', unloggedCount);
  }

  function render(store) {
    const { date, children, storageStatus } = store.getState();
    const dateNode = document.querySelector('#session-date');
    dateNode.dateTime = date;
    dateNode.textContent = `${dayFormat.format(new Date(date))}, ${formatDate(date)}`;
    const rows = children.map((child) => ({ child, actions: store.getActions(child.id), mealAlert: store.getMealAlert(child.id) }));
    const ready = rows.filter(({ actions }) => actions.growth || actions.meal);
    const presentCount = children.filter(({ attendance }) => attendance === 'present').length;
    const waiting = rows.filter(({ child, actions, mealAlert }) => child.attendance !== 'present' && (actions.growthPending || mealAlert.level !== 'clear')).length;
    const visible = view === 'all' ? rows : ready;

    text('register-summary', t('{0} children in this centre', [children.length]));
    markAllButton.setAttribute('aria-disabled', String(presentCount === children.length));
    text('present-count', presentCount);
    text('growth-count', rows.filter(({ actions }) => actions.growth).length);
    text('meal-count', rows.filter(({ actions }) => actions.meal).length);
    roster.replaceChildren(...visible.map((row) => renderRow(row, date)));
    workItems.replaceChildren(...ready.map(renderWorkItem));
    renderMealAlerts(rows);
    renderRationPlan(store.getMealPlan());
    document.querySelector('#roster-empty').hidden = visible.length > 0;
    const workEmpty = document.querySelector('#work-empty');
    workEmpty.hidden = ready.length > 0;
    workEmpty.textContent = presentCount
      ? t('No actions are due for the children marked present.')
      : t('Mark a child present to see any actions due for their visit.');
    setVisibleText(document.querySelector('#pending-note'), waiting
      ? forms(waiting, '{0} child has pending work for their next visit.', '{0} children have pending work for their next visit.')
      : '');
    setVisibleText(document.querySelector('#storage-note'), t(storageStatus.message));
    for (const control of viewButtons) control.setAttribute('aria-pressed', String(control.dataset.view === view));
  }

  function historySection(title, entries, emptyMessage) {
    const section = element('section', 'history-section');
    section.append(element('h3', '', title));
    if (!entries.length) {
      section.append(element('p', '', emptyMessage));
      return section;
    }

    const history = element('ul', 'history-list');
    const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));
    for (const { date, label } of sorted) {
      const item = element('li');
      const time = element('time', '', formatDate(date));
      time.dateTime = date;
      item.append(time, element('span', '', label));
      history.append(item);
    }
    section.append(history);
    return section;
  }

  function historyContent(child) {
    const growth = child.measurements.map((reading) => {
      const { date, height, weight } = reading;
      const screen = growthScreening?.displayScreen(growthScreening.screenReading(child, reading), t);
      const measurements = t('{0} cm / {1} kg', [height, weight]);
      return { date, label: screen ? `${measurements}. ${screen.label}` : measurements };
    });
    const meals = child.meals.map(({ date, outcome, reason, firstGap }) => {
      let label = mealLabels[outcome];
      if (reason) label += ` / ${mealReasons[reason]}`;
      if (outcome === 'full' && firstGap) {
        const earlier = firstGap.outcome === 'partial' ? t('a partial portion') : t('a missed meal');
        label += t('. Earlier that day, staff recorded {0}{1}.', [earlier, firstGap.reason ? ` (${mealReasons[firstGap.reason].toLowerCase()})` : '']);
      }
      return { date, label };
    });
    const content = document.createDocumentFragment();
    const growthHistory = historySection(t('Growth checks'), growth, t('No growth checks recorded.'));
    if (growth.length && growthScreening) {
      growthHistory.append(element('p', 'growth-safety', t('Screening aid. Not a diagnosis. Follow your programme\'s referral protocol.')));
    }
    content.append(growthHistory);
    content.append(historySection(t('Meal outcomes'), meals, t('No meal outcomes recorded.')));
    const actions = element('div', 'dialog-actions');
    if (child.attendance === 'present') {
      actions.append(button('primary-button', t('Log meal outcome'), 'meal', child, 'history'));
    }
    const close = element('button', 'text-button', t('Close record'));
    close.type = 'button';
    close.dataset.close = '';
    actions.append(close);
    content.append(actions);
    return content;
  }

  function showDialog(title, description, content, source) {
    text('dialog-title', title);
    text('dialog-description', description);
    dialogBody.replaceChildren(content);
    if (!dialog.open) {
      returnFocus = { source, key: source.dataset.focusKey, child: source.dataset.child };
      dialog.showModal();
    } else {
      dialogBody.querySelector('[autofocus], button')?.focus();
    }
  }

  function openAction(store, source) {
    const { children, date } = store.getState();
    const child = children.find(({ id }) => id === source.dataset.child);
    if (!child) return;
    const action = source.dataset.action;
    if (action === 'history') {
      const scheduled = store.getActions(child.id).growthPending ? t('Check due since') : t('Next growth check');
      showDialog(t('{0}’s record', [child.name]), t('{0} {1}.', [scheduled, formatDate(child.dueDate)]), historyContent(child), source);
      return;
    }

    const growth = action === 'growth';
    const content = fragment(growth ? 'growth-form-template' : 'meal-form-template');
    const form = content.querySelector('form');
    const error = form.querySelector('.form-error');
    const clearError = () => setVisibleText(error, '');
    form.addEventListener('input', clearError);
    form.addEventListener('change', clearError);
    if (growth) {
      const { height, weight } = form.elements;
      const preview = form.querySelector('#growth-screening-result');
      if (growthScreening?.usesLength(growthScreening.ageAt(child.dateOfBirth, date))) {
        form.querySelector('label[for="height"]').textContent = t('Length lying down (cm)');
      }
      form.addEventListener('input', () => {
        const screen = height.value && weight.value && growthScreening?.screenReading(child, {
          date, height: height.valueAsNumber, weight: weight.valueAsNumber,
        });
        const message = screen ? growthScreening.displayScreen(screen, t).message : '';
        preview.dataset.band = screen ? screen.band : '';
        if (preview.textContent !== message) preview.textContent = message;
      });
    } else {
      const today = child.meals.findLast((meal) => meal.date === date);
      const { outcome, reason } = form.elements;
      const reasonField = form.querySelector('.meal-reason');
      function updateReasonField() {
        const showReason = ['partial', 'missed'].includes(outcome.value);
        reasonField.hidden = !showReason;
        reason.disabled = !showReason;
      }
      if (today) {
        outcome.value = today.outcome;
        reason.value = today.reason ?? '';
      }
      updateReasonField();
      outcome.addEventListener('change', updateReasonField);
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const result = growth
        ? store.recordMeasurement(child.id, form.elements.height.valueAsNumber, form.elements.weight.valueAsNumber)
        : store.recordMeal(child.id, form.elements.outcome.value, form.elements.reason.disabled ? null : form.elements.reason.value || null);
      if (!result.ok) {
        setVisibleText(error, t(result.error));
        return;
      }
      syncState(store);
      dialog.close();
      render(store);
      announce(growth ? t('Growth check saved for {0}.', [child.name]) : t('Meal outcome saved for {0}.', [child.name]));
    });
    showDialog(
      growth ? t('Record check for {0}', [child.name]) : t('Log meal outcome for {0}', [child.name]),
      growth ? t('Enter the readings taken on {0}.', [formatDate(date)]) : t('Choose the portion served today. A full portion closes any open follow-up.'),
      content,
      source,
    );
  }

  function focusControl(key, child) {
    const controls = [...document.querySelectorAll('main [data-focus-key]')];
    const target = controls.find((control) => control.dataset.focusKey === key)
      || controls.find((control) => control.dataset.focusKey === `row-${child}-history`)
      || viewButtons.find((control) => control.dataset.view === view);
    target.focus({ preventScroll: true });
  }

  function start(store) {
    render(store);
    markAllButton.hidden = false;
    markAllButton.addEventListener('click', () => {
      if (markAllButton.getAttribute('aria-disabled') === 'true') return;
      store.markAllPresent();
      view = 'all';
      syncState(store);
      render(store);
      text('attendance-feedback', t('All children marked present. Use Absent for anyone who is away.'));
    });
    for (const control of viewButtons) {
      control.addEventListener('click', () => {
        view = control.dataset.view;
        render(store);
      });
    }

    function handleChildClick(event) {
      const control = event.target.closest('button[data-child]');
      if (!control) return;
      if (control.dataset.action) {
        openAction(store, control);
        return;
      }
      if (control.getAttribute('aria-pressed') === 'true') return;
      const { child, status, focusKey } = control.dataset;
      const result = store.setAttendance(child, status);
      if (!result.ok) {
        announce(t(result.error));
        return;
      }
      const name = store.getState().children.find(({ id }) => id === child).name;
      syncState(store);
      render(store);
      focusControl(focusKey, child);
      text('attendance-feedback', status === 'unmarked' ? t('Attendance cleared for {0}.', [name]) : t('{0} marked {1}.', [name, t(status)]));
    }

    roster.addEventListener('click', handleChildClick);
    workItems.addEventListener('click', handleChildClick);
    attentionItems.addEventListener('click', handleChildClick);
    const rationError = document.querySelector('#ration-error');
    rationForm.addEventListener('input', () => setVisibleText(rationError, ''));
    rationForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const count = preparedInput.value === '' ? null : preparedInput.valueAsNumber;
      const result = store.setPreparedPortions(count);
      if (!result.ok) {
        setVisibleText(rationError, t(result.error));
        return;
      }
      setVisibleText(rationError, '');
      syncState(store);
      render(store);
      announce(count === null ? t('Cooked count cleared.') : t('Cooked count saved.'));
    });
    dialogBody.addEventListener('click', (event) => {
      const control = event.target.closest('button');
      if (!control) return;
      if (control.hasAttribute('data-close')) dialog.close();
      if (control.hasAttribute('data-confirm-reset')) {
        store.reset();
        syncState(store);
        preparedInput.value = '';
        setVisibleText(rationError, '');
        view = 'all';
        dialog.close();
        render(store);
        announce(t('Demo reset. Start by marking attendance.'));
      }
      if (control.dataset.action) openAction(store, control);
    });
    dialog.addEventListener('close', () => {
      if (!returnFocus) return;
      const { source, key, child } = returnFocus;
      if (source.isConnected) source.focus({ preventScroll: true });
      else focusControl(key, child);
      returnFocus = null;
    });
    resetButton.addEventListener('click', () => {
      showDialog(t('Reset the demo?'), t('This clears your attendance, new records and kitchen batches, then restores the sample pantry and history.'), fragment('reset-template'), resetButton);
    });
    cloud = window.CentrebookCloud?.connect({
      onRemote(snapshot) {
        const active = document.activeElement;
        const { focusKey, child } = active.dataset;
        const restored = snapshot === null ? store.reset().ok : store.restore(snapshot);
        if (restored) {
          render(store);
          if (focusKey && !active.isConnected) focusControl(focusKey, child);
        }
        return restored;
      },
      onStatus: showCloudStatus,
    });
    document.querySelector('#cloud-retry').addEventListener('click', () => cloud.retry());
    document.querySelector('#cloud-browser').addEventListener('click', () => cloud.useBrowser());
    document.querySelector('#cloud-database').addEventListener('click', () => cloud.useDatabase());
  }

}).finally(window.CentrebookI18n.finishLoading);
