(function () {
  'use strict';

  const preference = 'centrebook-language-v1';
  const languages = { en: 'en-IN', or: 'or-IN', hi: 'hi-IN' };
  const url = new URL(window.location.href);
  const valid = (value) => Object.hasOwn(languages, value);
  let language = url.searchParams.get('lang');
  if (!valid(language)) {
    try {
      language = localStorage.getItem(preference);
    } catch {
      // The URL also carries the choice when browser storage is disabled.
    }
  }
  if (!valid(language)) language = 'en';

  let numbers;
  let plural;
  let messages = {};

  function t(key, values = {}) {
    if (language !== 'en' && key && !Object.hasOwn(messages, key)
      && ['localhost', '127.0.0.1'].includes(location.hostname)) {
      console.warn('Missing SmartSehat translation', language, key);
    }
    return (messages[key] ?? key).replace(/\{(\d+)\}/g, (match, index) => {
      const value = values[index];
      return typeof value === 'number' ? numbers.format(value) : value ?? match;
    });
  }

  function count(amount, singular, multiple = `${singular}s`) {
    const form = plural.select(amount) === 'one' ? singular : multiple;
    return t('{0} ' + form, [amount]);
  }

  function forms(amount, singular, multiple) {
    return t(plural.select(amount) === 'one' ? singular : multiple, [amount]);
  }

  function apply() {
    numbers = new Intl.NumberFormat(languages[language], { maximumFractionDigits: 3 });
    plural = new Intl.PluralRules(languages[language]);
    document.documentElement.lang = language;
    document.querySelectorAll('[data-i18n]').forEach((element) => {
      element.textContent = t(element.textContent.trim());
    });
    for (const attribute of ['aria-label', 'title', 'placeholder']) {
      document.querySelectorAll(`[data-i18n-${attribute}]`).forEach((element) => {
        element.setAttribute(attribute, t(element.getAttribute(attribute)));
      });
    }
    document.querySelectorAll('template').forEach((template) => {
      template.content.querySelectorAll('[data-i18n]').forEach((element) => {
        element.textContent = t(element.textContent.trim());
      });
    });

    const picker = document.getElementById('language-picker');
    picker.value = language;
    picker.parentElement.hidden = false;
    picker.addEventListener('change', () => {
      if (!valid(picker.value)) return;
      try {
        localStorage.setItem(preference, picker.value);
      } catch {
        // The URL parameter remains available for navigation.
      }
      url.searchParams.set('lang', picker.value);
      location.assign(url.href);
    });

    document.querySelectorAll('a[href]').forEach((link) => {
      const target = new URL(link.href, location.href);
      if (language !== 'en' && target.origin === url.origin && /\.html$/.test(target.pathname)) {
        target.searchParams.set('lang', language);
        link.href = target.pathname + target.search + target.hash;
      }
    });
  }

  const loading = [...document.querySelectorAll('.workspace-loading')];
  for (const indicator of loading) {
    indicator.hidden = false;
    indicator.parentElement.setAttribute('aria-busy', 'true');
  }

  function finishLoading() {
    for (const indicator of loading) {
      indicator.hidden = true;
      indicator.parentElement.removeAttribute('aria-busy');
    }
  }

  const ready = (language === 'en'
    ? Promise.resolve()
    : fetch(`i18n/${language}.json`).then((response) => {
      if (!response.ok) throw new Error('Language file unavailable');
      return response.json();
    }).then((catalogue) => { messages = catalogue; }).catch(() => {
      language = 'en';
      const notice = document.getElementById('language-unavailable');
      notice.hidden = false;
    })
  ).then(apply);

  window.CentrebookI18n = { t, count, forms, finishLoading, get locale() { return languages[language]; }, ready };
})();
