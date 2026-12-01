window.CentrebookI18n.ready.then(() => {
  'use strict';

  const { t, locale, count: counted } = window.CentrebookI18n;

  const byId = (id) => document.getElementById(id);
  const notice = byId('dashboard-notice');
  const data = window.CentrebookData;
  if (!data) {
    notice.textContent = t('The dashboard could not load. Refresh the page to try again.');
    notice.hidden = false;
    return;
  }

  const kitchen = window.CentrebookKitchen;
  const growth = window.CentrebookGrowth;
  let store = data.createStore();
  let cloudStatus;
  let growthReadings = [];
  let growthMeasure = 'height';

  const childSelect = byId('growth-child');
  const chart = byId('growth-chart');
  const plot = byId('growth-plot');
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const sessionDay = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const recordDay = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 17 });
  const axisNumber = new Intl.NumberFormat(locale, { maximumSignificantDigits: 4 });
  const units = { height: t('cm'), weight: t('kg') };
  const chartIndicators = { height: 'height-for-age', weight: 'weight-for-age' };
  const referenceDashes = [[1, 3], [5, 3], []];
  const scoreNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

  const mealReasons = {
    stock: t('Too few portions prepared'),
    late: t('Meal was delayed'),
    delivery: t('Supply did not arrive'),
    other: t('Other reason recorded'),
  };

  const attendanceLabels = {
    absent: t('Absent today'),
    unmarked: t('Attendance not marked'),
  };
  const priorityLevels = ['urgent', 'review', 'followup'];
  const priorityLabels = { urgent: t('Urgent'), review: t('Review'), followup: t('Follow-up') };

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function formatReading(value) {
    return value < 0.0001 || value >= 1e6 ? value.toExponential() : number.format(value);
  }

  function time(date, formatter) {
    const node = element('time', formatter.format(new Date(date)));
    node.dateTime = date;
    return node;
  }

  function replaceText(id, text) {
    byId(id).textContent = text;
  }

  function renderNotice() {
    const messages = {
      offline: t('Database temporarily unavailable. Showing records from this browser.'),
      conflict: t('Browser and database records differ. Open the register to resolve the difference.'),
    };
    const storage = store.getState().storageStatus;
    notice.textContent = messages[cloudStatus] ?? t(storage?.message ?? '');
    notice.hidden = !notice.textContent;
  }

  function renderService(service, planned) {
    const { presentCount, prepared, fullCount, partialCount, missedCount, unloggedCount,
      recoveredCount, remainingPortions, children } = service;
    const scale = Math.max(presentCount, prepared ?? 0, planned ?? 0, fullCount, 1);

    replaceText('service-headcount', t('{0} marked present', [number.format(presentCount)]));
    replaceText('service-scale', t('All three gauges use a scale of 0 to {0} portions.', [number.format(scale)]));
    for (const [stage, value] of Object.entries({ planned, prepared, full: fullCount })) {
      replaceText(`${stage}-count`, value === null ? '–' : number.format(value));
      byId(`${stage}-meter`).style.width = `${(value ?? 0) / scale * 100}%`;
    }
    replaceText('planned-detail', planned === null ? t('Pantry preview unavailable')
      : presentCount ? t('Next batch from the pantry') : t('Mark attendance to plan'));
    replaceText('prepared-detail', prepared === null
      ? t('No cooked count recorded')
      : t('{0} left to confirm', [counted(remainingPortions, 'portion')]));

    replaceText('partial-count', number.format(partialCount));
    replaceText('missed-count', number.format(missedCount));
    replaceText('unlogged-count', number.format(unloggedCount));

    const recovered = children.filter(({ recovered, outcome, firstGap }) => (
      recovered && outcome === 'full' && ['partial', 'missed'].includes(firstGap?.outcome)
    ));
    const list = byId('recovery-list');
    const recoveryTitle = recoveredCount > 0
      ? t('{0} closed today', [counted(recoveredCount, 'meal gap')])
      : t('Gaps closed today');
    replaceText('recovery-title', recoveryTitle);
    byId('recovery').classList.toggle('has-recovery', recoveredCount > 0);
    list.hidden = recovered.length === 0;
    list.replaceChildren(...recovered.map(({ name, firstGap }) => {
      const item = element('li');
      const initial = firstGap.outcome === 'partial' ? t('Partial serving') : t('Missed meal');
      const reason = mealReasons[firstGap.reason];
      item.append(element('strong', name),
        element('span', t('{0}{1}, then confirmed full.', [initial, reason ? ` (${reason.toLowerCase()})` : ''])));
      return item;
    }));
  }

  function renderKitchen(state, service, unmarked, preparedForPresent) {
    const enrolled = state.children.length;
    const { presentCount, prepared } = service;
    const scenario = enrolled > 0 && unmarked === enrolled && !prepared;
    const demand = scenario ? enrolled : Math.max(0, presentCount - preparedForPresent);
    const menu = document.querySelector('input[name="preview-menu"]:checked').value;

    const query = new URLSearchParams({ menu });
    if (document.documentElement.lang !== 'en') query.set('lang', document.documentElement.lang);
    if (scenario) query.set('scenario', '1');
    byId('kitchen-plan-link').href = `planner.html?${query}`;
    replaceText('plan-basis', scenario
      ? t('Illustrative scenario for {0} enrolled before roll call.', [number.format(enrolled)])
      : demand ? t('{0} still needed for today’s roll call.', [counted(demand, 'portion')])
        : presentCount ? t('Recorded meals and prepared portions cover today’s roll call.')
          : t('Mark children present to plan a batch.'));
    byId('menu-board').classList.toggle('is-scenario', scenario);

    const stock = state.pantry ?? kitchen?.sampleStock;
    const options = [
      ['rice-dal', 'rice'],
      ['mixed', 'mixed'],
    ];
    let plan;
    for (const [id, key] of options) {
      const result = kitchen?.calculate({ stock, demand, menu: id });
      if (id === menu) plan = result;
      const total = demand && result?.ok ? `${number.format(result.planned)} / ${number.format(demand)}` : '–';
      replaceText(`${key}-plan-count`, total);
      replaceText(`${key}-plan-reading`, demand && result?.ok
        ? t('{0} of {1}', [number.format(result.planned), counted(demand, 'portion')])
        : demand ? t('Preview unavailable') : t('No portions to plan'));
    }

    const batches = byId('portion-batches');
    const menuName = menu === 'mixed' ? t('Mixed menu') : t('Rice & dal');
    batches.hidden = !plan?.batches?.length;
    byId('menu-results').classList.toggle('has-shortfall', Boolean(plan?.shortfall));
    if (!plan?.ok) {
      replaceText('menu-summary', t('Kitchen preview unavailable'));
      replaceText('plan-restock', '');
      return demand && !scenario ? null : 0;
    }

    if (demand === 0) {
      replaceText('menu-summary', presentCount ? t('No new batch needed') : t('Waiting for attendance'));
      replaceText('plan-restock', '');
      return 0;
    }

    replaceText('menu-summary', plan.shortfall
      ? t('{0} is {1} short.', [menuName, counted(plan.shortfall, 'portion')])
      : demand === 1 ? t('{0} covers the portion needed.', [menuName])
        : t('{0} covers all {1}.', [menuName, counted(demand, 'portion')]));
    batches.textContent = plan.batches.map(({ label, portions }) => t('{0} {1}', [portions, t(label).toLowerCase()])).join(' + ');
    const restock = plan.restock.map(({ label, grams }) => t('{0} g {1}', [grams, t(label).toLowerCase()]));
    replaceText('plan-restock', restock.length ? t('Restock {0}.', [restock.join(', ')]) : t('No restock needed.'));
    return scenario ? 0 : plan.planned;
  }

  function renderCurrentService(state) {
    const service = store.getServiceStatus();
    const unmarked = state.children.filter(({ attendance }) => attendance === 'unmarked').length;

    replaceText('present-count', number.format(service.presentCount));
    replaceText('unmarked-count', number.format(unmarked));
    replaceText('absent-count', number.format(state.children.length - service.presentCount - unmarked));

    const planned = renderKitchen(state, service, unmarked, store.getMealPlan().preparedForPresent);
    renderService(service, planned);
  }

  function chartScale(readings, measure) {
    const values = readings.flatMap((reading) => [reading[measure], ...(reading.reference ?? [])]);
    const highest = values.reduce((max, value) => Math.max(max, value), 0);
    const lowest = values.reduce((min, value) => Math.min(min, value), highest);
    const factor = highest < 0.01 || highest > 1e5 ? highest : 1;
    const low = lowest / factor;
    const high = highest / factor;
    const minimumSpan = factor !== 1 ? 0.25 : measure === 'height' ? 2 : 0.4;
    const rawStep = Math.max(high - low, minimumSpan) / 3;
    const base = 10 ** Math.floor(Math.log10(rawStep));
    const step = [1, 2, 2.5, 5, 10].find((amount) => amount * base >= rawStep) * base;
    const first = Math.max(0, Math.floor((low - step * 0.35) / step));
    const last = Math.ceil((high + step * 0.35) / step);

    return {
      low: first * step,
      high: last * step,
      factor,
      ticks: Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step),
    };
  }

  function drawGrowthChart() {
    if (plot.hidden || !growthReadings.length || !chart.clientWidth) return;

    const context = chart.getContext('2d');
    if (!context) return;
    const width = chart.clientWidth;
    const height = chart.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    chart.width = Math.round(width * ratio);
    chart.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    const palette = getComputedStyle(chart);
    const ink = palette.getPropertyValue('--muted').trim();
    const traceColor = palette.getPropertyValue('--chart-trace').trim();
    const line = palette.getPropertyValue('--line').trim();
    const { low, high, factor, ticks } = chartScale(growthReadings, growthMeasure);
    const tickLabel = (tick) => {
      const value = tick * factor;
      if (!Number.isFinite(value)) return '';
      if (value > 0 && (value < 0.001 || value >= 1e6)) return value.toExponential(1);
      return axisNumber.format(value);
    };

    const fontSize = width < 260 ? 10 : 11;
    context.font = `${fontSize}px system-ui, sans-serif`;
    const tickWidth = Math.max(...ticks.map((tick) => context.measureText(tickLabel(tick)).width));
    const left = Math.max(tickWidth + 11, 20);
    const right = width - 11;
    const top = 10;
    const bottom = height - 25;
    const toY = (value) => bottom - (value - low) * (bottom - top) / (high - low);

    context.textBaseline = 'middle';
    context.textAlign = 'right';
    context.fillStyle = ink;
    context.strokeStyle = line;

    for (const tick of ticks) {
      const y = toY(tick);
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      context.fillText(tickLabel(tick), left - 7, y);
    }

    const firstDate = Date.parse(growthReadings[0].date);
    const lastDate = Date.parse(growthReadings.at(-1).date);
    const points = growthReadings.map((reading) => ({
      reference: reading.reference,
      referenceYear: reading.referenceYear,
      x: firstDate === lastDate ? (left + right) / 2
        : left + (Date.parse(reading.date) - firstDate) * (right - left) / (lastDate - firstDate),
      y: toY(reading[growthMeasure] / factor),
      date: reading.date,
    }));

    function trace() {
      context.beginPath();
      context.moveTo(points[0].x, points[0].y);
      for (const point of points.slice(1)) context.lineTo(point.x, point.y);
    }

    if (firstDate !== lastDate) {
      trace();
      context.lineTo(points.at(-1).x, bottom);
      context.lineTo(points[0].x, bottom);
      context.closePath();
      context.fillStyle = palette.getPropertyValue('--chart-fill').trim();
      context.fill();

    }

    context.strokeStyle = ink;
    context.lineWidth = 1.25;
    for (const [index, dash] of referenceDashes.entries()) {
      context.setLineDash(dash);
      for (const [pointIndex, point] of points.entries()) {
        if (!point.reference) continue;
        const y = toY(point.reference[index] / factor);
        const next = points[pointIndex + 1];
        const previous = points[pointIndex - 1];
        context.beginPath();
        if (next?.reference && next.referenceYear === point.referenceYear) {
          context.moveTo(point.x, y);
          context.lineTo(next.x, toY(next.reference[index] / factor));
        } else if (!previous?.reference || previous.referenceYear !== point.referenceYear) {
          context.moveTo(Math.max(left, point.x - 12), y);
          context.lineTo(Math.min(right, point.x + 12), y);
        }
        context.stroke();
      }
    }
    context.setLineDash([]);

    if (firstDate !== lastDate) {
      trace();
      context.strokeStyle = traceColor;
      context.lineWidth = 2.5;
      context.lineJoin = 'round';
      context.stroke();
    }

    for (const [index, point] of points.entries()) {
      context.beginPath();
      context.arc(point.x, point.y, index === points.length - 1 ? 4 : 2.7, 0, Math.PI * 2);
      context.fillStyle = traceColor;
      context.fill();
      context.strokeStyle = '#fff';
      context.lineWidth = 1.2;
      context.stroke();
    }

    context.fillStyle = ink;
    const dateY = bottom + 15;
    const dateText = (point) => day.format(new Date(point.date));
    if (firstDate === lastDate) {
      context.textAlign = 'center';
      context.fillText(dateText(points[0]), points[0].x, dateY);
      return;
    }

    context.textAlign = 'left';
    context.fillText(dateText(points[0]), left, dateY);
    context.textAlign = 'right';
    context.fillText(dateText(points.at(-1)), right, dateY);
    const innerTicks = points.filter((point) => point.x - left >= 74 && right - point.x >= 74);
    if (innerTicks.length) {
      const midPoint = innerTicks[Math.floor(innerTicks.length / 2)];
      context.textAlign = 'center';
      context.fillText(dateText(midPoint), midPoint.x, dateY);
    }
  }

  function renderGrowth(children) {
    const child = children.find(({ id }) => id === childSelect.value) ?? children[0];
    growthMeasure = document.querySelector('input[name="measure"]:checked').value;
    const indicator = chartIndicators[growthMeasure];
    growthReadings = [...(child?.measurements ?? [])]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((reading) => {
        const screen = growth?.displayScreen(growth.screenReading(child, reading), t);
        const reference = growth?.referenceValues(indicator, child.sex, screen.ageMonths);
        return { ...reading, screen, reference, referenceYear: screen?.ageMonths <= 60 ? 2006 : 2007 };
      });
    const latest = growthReadings.at(-1);
    const summary = byId('growth-latest');
    const table = byId('growth-table-body');
    const recordDetails = byId('growth-records');

    plot.hidden = recordDetails.hidden = !latest;
    summary.replaceChildren();
    table.replaceChildren();
    if (!latest) {
      summary.textContent = t('No growth measurements recorded.');
      return;
    }

    const value = element('strong', `${formatReading(latest[growthMeasure])} ${units[growthMeasure]}`);
    summary.append(value, t('Recorded on {0}', [day.format(new Date(latest.date))]));
    replaceText('growth-caption', t('Recorded measurements for {0}', [child.name]));
    const referenceYears = new Set(growthReadings.filter(({ reference }) => reference).map(({ referenceYear }) => referenceYear));
    byId('growth-reference-key').hidden = referenceYears.size === 0;
    let note = t('WHO reference lines are unavailable for these readings.');
    if (referenceYears.size === 1) note = t('WHO {0} {1} for age.', [[...referenceYears][0], t(growthMeasure)]);
    if (referenceYears.size === 2) note = t('WHO {0} for age. The reference changes from WHO 2006 to WHO 2007 after 60 months.', [t(growthMeasure)]);
    if (referenceYears.size && growthReadings.some(({ reference }) => !reference)) {
      note += ' ' + t('The reference covers only some of these dates.');
    }
    replaceText('growth-reference-note', note);

    const rows = growthReadings.slice().reverse().map((reading) => {
      const row = element('tr');
      const date = element('td');
      date.append(time(reading.date, recordDay));
      const status = element('td', reading.screen?.label ?? t('Screening unavailable'));
      const z = reading.screen?.zScores[indicator];
      if (Number.isFinite(z) && !reading.screen.error) {
        const measure = growthMeasure === 'height' && growth.usesLength(reading.screen.ageMonths) ? t('Length')
          : growthMeasure === 'height' ? t('Height') : t('Weight');
        status.append(element('small', t('{0} z-score {1}', [measure, scoreNumber.format(z)])));
      }
      row.append(date, element('td', formatReading(reading.height)), element('td', formatReading(reading.weight)), status);
      return row;
    });
    table.append(...rows);
    drawGrowthChart();
  }

  function updateChildren(children) {
    const selected = childSelect.value;
    const rosterMatches = children.length === childSelect.options.length
      && children.every(({ id, name }, index) => {
        const option = childSelect.options[index];
        return option.value === id && option.textContent === name;
      });
    if (!rosterMatches) {
      childSelect.replaceChildren(...children.map(({ id, name }) => new Option(name, id)));
      if (children.some(({ id }) => id === selected)) childSelect.value = selected;
    }
    childSelect.disabled = children.length === 0;
  }

  function renderMeals(children) {
    const countsByDate = new Map();
    for (const child of children) {
      const savedMeals = new Map(child.meals.map(({ date, outcome }) => [date, outcome]));
      for (const [date, outcome] of savedMeals) {
        if (!countsByDate.has(date)) countsByDate.set(date, { full: 0, partial: 0, missed: 0 });
        countsByDate.get(date)[outcome] += 1;
      }
    }
    const recentDates = [...countsByDate.keys()].sort().reverse().slice(0, 5);
    let hasUnrecorded = false;
    const rows = recentDates.map((date) => {
      const counts = countsByDate.get(date);
      const item = element('li');
      const bar = element('span', undefined, 'meal-bar');
      bar.setAttribute('role', 'img');
      bar.tabIndex = 0;

      let unusedWidth = children.length;
      for (const [outcome, count] of Object.entries(counts)) {
        if (!count) continue;
        const segment = element('span', count, `meal-segment meal-${outcome}`);
        segment.style.setProperty('--portion-count', count);
        segment.setAttribute('aria-hidden', 'true');
        bar.append(segment);
        unusedWidth -= count;
      }
      if (unusedWidth > 0) {
        hasUnrecorded = true;
        const remainder = element('span', unusedWidth, 'meal-segment meal-unrecorded');
        remainder.style.setProperty('--portion-count', unusedWidth);
        remainder.setAttribute('aria-hidden', 'true');
        bar.append(remainder);
      }
      const labels = Object.entries(counts).map(([outcome, count]) => t('{0} {1}', [count, t(outcome)]));
      if (unusedWidth > 0) labels.push(t('{0} without a record', [unusedWidth]));
      bar.setAttribute('aria-label', `${recordDay.format(new Date(date))}: ${labels.join(', ')}`);
      item.append(time(date, day), bar);
      return item;
    });
    byId('meal-history').replaceChildren(...rows);
    byId('meals-empty').hidden = rows.length > 0;
    byId('meal-unrecorded-key').hidden = !hasUnrecorded;
  }

  function renderFollowUps(state) {
    const priorities = [];
    const waiting = [];
    let presentCount = 0;
    let growthCount = 0;
    let mealCount = 0;
    for (const child of state.children) {
      const present = child.attendance === 'present';
      const actions = store.getActions(child.id);
      const meal = store.getMealAlert(child.id);
      if (present) {
        presentCount += 1;
        growthCount += Number(actions.growth);
        mealCount += Number(actions.meal);
      }
      const reasons = [];
      if (meal.level !== 'clear') {
        let detail = t('Meal follow-up open');
        if (meal.level === 'urgent') detail = t('Meal missed today');
        else if (meal.level === 'review') detail = t('{0} recorded meals in a row were partial or missed', [meal.streak]);
        else if (meal.streak) {
          const latest = child.meals.reduce((last, record) => record.date >= last.date ? record : last);
          detail = latest.outcome === 'partial' ? t('Last recorded portion was partial') : t('Last recorded meal was missed');
        }
        if (mealReasons[meal.reason]) detail += `. ${mealReasons[meal.reason]}`;
        reasons.push(`${detail}.`);
      }
      if (actions.growthPending) {
        reasons.push(child.dueDate === state.date ? t('Growth check due today.')
          : t('Growth check overdue since {0}.', [day.format(new Date(child.dueDate))]));
      }
      const latest = growth?.latestReading(child);
      const screen = latest && growth.displayScreen(growth.screenReading(child, latest), t);
      const growthSeverity = screen?.severity ?? 0;
      if (growthSeverity) reasons.push(t('Growth screening. {0}', [screen.message]));
      if (!reasons.length) continue;
      const level = meal.level === 'urgent' ? 'urgent'
        : (meal.level === 'review' || growthSeverity ? 'review' : 'followup');
      (present ? priorities : waiting).push({ child, level, reasons });
    }

    priorities.sort((a, b) => priorityLevels.indexOf(a.level) - priorityLevels.indexOf(b.level));
    replaceText('priority-summary', t('{0} present · {1} due · {2} open', [number.format(presentCount), counted(growthCount, 'check'), counted(mealCount, 'meal gap')]));
    replaceText('follow-up-empty', presentCount ? t('No checks or meal follow-ups are due for children who are here.')
      : t('Mark children present to see what’s due for their visit.'));
    byId('follow-up-empty').hidden = priorities.length > 0;

    function priorityRow({ child, level, reasons }) {
      const item = element('li');
      const heading = element('div', undefined, 'follow-child');
      heading.append(element('strong', child.name));
      heading.append(child.attendance === 'present'
        ? element('span', priorityLabels[level], `follow-level follow-${level}`)
        : element('span', attendanceLabels[child.attendance], 'follow-attendance'));
      item.append(heading, ...reasons.map((reason) => element('p', reason)));
      return item;
    }

    byId('follow-up-list').replaceChildren(...priorities.map(priorityRow));
    byId('waiting-list').replaceChildren(...waiting.map(priorityRow));
    byId('waiting-panel').hidden = waiting.length === 0;
    replaceText('waiting-title', t('Waiting for next visit ({0})', [number.format(waiting.length)]));
  }

  function render() {
    const state = store.getState();
    const date = byId('session-date');
    date.dateTime = state.date;
    date.textContent = sessionDay.format(new Date(state.date));

    renderCurrentService(state);
    updateChildren(state.children);
    renderGrowth(state.children);
    renderMeals(state.children);
    renderFollowUps(state);
    renderNotice();
  }

  function reloadLocalRecords() {
    store = data.createStore();
    render();
  }

  byId('menu-options').addEventListener('change', () => renderCurrentService(store.getState()));
  const glossaryButton = byId('open-glossary');
  glossaryButton.hidden = false;
  glossaryButton.addEventListener('click', () => byId('glossary').showModal());
  document.querySelector('.growth-panel').addEventListener('change', () => renderGrowth(store.getState().children));
  if (typeof ResizeObserver === 'function') new ResizeObserver(drawGrowthChart).observe(chart);
  else window.addEventListener('resize', drawGrowthChart);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) reloadLocalRecords();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === 'centrebook-demo-v1') reloadLocalRecords();
  });

  render();
  window.CentrebookCloud?.connect({
    onRemote(snapshot) {
      const restored = store.restore(snapshot);
      if (restored) render();
      return restored;
    },
    onStatus(status) {
      cloudStatus = status;
      renderNotice();
    },
  });
}).finally(window.CentrebookI18n.finishLoading);
