import { dates, getCentres } from './supervisor-data.js';

await window.CentrebookI18n.ready;
const { t, locale, count: counted } = window.CentrebookI18n;

const byId = (id) => document.getElementById(id);
const datePicker = byId('report-date');
const coverageScroll = byId('coverage-scroll');
const eraseButton = byId('erase-demo');
const dateFormat = new Intl.DateTimeFormat(locale, {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});
const percentFormat = new Intl.NumberFormat(locale, { style: 'percent' });

function supportReason({ urgent, reviews, due, checked, present, full }) {
  if (urgent) return counted(urgent, 'child missed a meal today', 'children missed a meal today');
  if (reviews.length) return counted(reviews.length, 'child has repeated meal gaps', 'children have repeated meal gaps');
  if (due > checked) return counted(due - checked, 'due growth check is open', 'due growth checks are open');
  if (present > full) return counted(present - full, 'child has no full meal confirmed', 'children have no full meal confirmed');
  return t('No open issues in these counts');
}

function rate(count, total, empty) {
  return total ? t('{0} of {1} ({2})', [count, total, percentFormat.format(count / total)]) : empty;
}

function appendCell(row, content, header = false) {
  const cell = document.createElement(header ? 'th' : 'td');
  if (header) cell.scope = 'row';
  cell.append(content);
  row.append(cell);
  return cell;
}

function centreCell(row, centre) {
  const title = document.createElement('span');
  title.textContent = centre.name;
  const cell = appendCell(row, title, true);
  const reason = document.createElement('small');
  reason.textContent = supportReason(centre);
  cell.append(reason);

  if (!centre.liveDemo) return;
  const links = document.createElement('div');
  links.className = 'centre-links';
  for (const [href, label] of [
    ['dashboard.html', t('Dashboard')],
    ['register.html', t('Register')],
    ['service.html', t('Service board')],
    ['planner.html', t('Kitchen planner')],
  ]) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    link.setAttribute('aria-label', t('{0} for the interactive demo centre', [label]));
    links.append(link);
  }
  cell.append(links);
}

function fitTable() {
  const scrolls = coverageScroll.scrollWidth > coverageScroll.clientWidth;
  coverageScroll.tabIndex = scrolls ? 0 : -1;
  byId('scroll-hint').hidden = !scrolls;
}

function render() {
  const centres = getCentres(datePicker.value);
  const coverage = document.createDocumentFragment();
  const reviews = document.createDocumentFragment();
  const first = centres[0];
  const needsSupport = first.urgent || first.reviews.length || first.due > first.checked || first.present > first.full;
  byId('priority-centre').textContent = needsSupport ? first.name : t('No open issues');
  byId('priority-reason').textContent = needsSupport ? supportReason(first) : t('All centres can continue routine follow-up');

  for (const centre of centres) {
    const { name, present, enrolled, full, gaps, closed, urgent, due, checked } = centre;
    const row = document.createElement('tr');
    centreCell(row, centre);
    appendCell(row, t('{0} of {1}', [present, enrolled]));
    appendCell(row, rate(full, present, t('No children present')));
    appendCell(row, rate(closed, gaps, t('No gaps logged')));
    const alerts = appendCell(row, t('{0} Urgent', [urgent]));
    const reviewCount = document.createElement('span');
    reviewCount.textContent = t('{0} Review', [centre.reviews.length]);
    alerts.append(reviewCount);
    appendCell(row, due ? t('{0} of {1}', [checked, due]) : t('None due'));
    coverage.append(row);

    for (const [code, streak] of centre.reviews) {
      const review = document.createElement('tr');
      appendCell(review, name);
      appendCell(review, code, true);
      appendCell(review, String(streak));
      reviews.append(review);
    }
  }

  byId('centre-rows').replaceChildren(coverage);
  byId('coverage-caption').textContent = t('Centre coverage for {0}', [datePicker.selectedOptions[0].text]);
  const hasReviews = reviews.hasChildNodes();
  byId('review-rows').replaceChildren(reviews);
  byId('review-table').hidden = !hasReviews;
  byId('review-empty').hidden = hasReviews;
  byId('centre-review').hidden = false;
  coverageScroll.scrollLeft = 0;
  fitTable();
}

for (const date of dates) datePicker.add(new Option(dateFormat.format(new Date(date)), date));
datePicker.addEventListener('change', render);
new ResizeObserver(fitTable).observe(coverageScroll);
render();

eraseButton.hidden = !window.CentrebookCloud;
eraseButton.addEventListener('click', async () => {
  if (eraseButton.hasAttribute('aria-disabled')) return;
  const status = byId('erase-status');
  eraseButton.setAttribute('aria-disabled', 'true');
  status.textContent = t('Erasing your demo session…');

  try {
    const { serverErased, browserErased } = await window.CentrebookCloud.erase();
    if (browserErased) {
      status.textContent = serverErased
        ? t('Demo session erased from this browser and the database.')
        : t('Demo saves cleared from this browser. This site has no database endpoint.');
    } else {
      status.textContent = serverErased
        ? t('Database copy erased. Browser storage could not be cleared. Clear this site’s data in your browser settings.')
        : t('Browser storage could not be cleared. Clear this site’s data in your browser settings.');
    }
  } catch {
    status.textContent = t('The database copy could not be confirmed erased. Reconnect and try again.');
  } finally {
    eraseButton.removeAttribute('aria-disabled');
  }
});
