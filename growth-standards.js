/*
 * Centrebook screening math for the WHO Child Growth Standards (2006)
 * and WHO growth reference (2007). The separately licensed LMS coefficients
 * are in growth-lms.js. Sources and scope are in docs/GROWTH_STANDARDS.md.
 */
(function () {
  'use strict';

  const DAY_MS = 86_400_000;
  const DAYS_PER_MONTH = 30.4375;
  const MAX_AGE_MONTHS = 229;
  const WHO = {
    'weight-for-age': { keys: ['weight2006', 'weight2007'], limits: [-6, 5], words: 'weight for age' },
    'height-for-age': { keys: ['height2006', 'height2007'], limits: [-6, 6], words: 'height for age' },
    'weight-for-length': { keys: ['weightForLength'], limits: [-5, 5], words: 'weight for length' },
    'weight-for-height': { keys: ['weightForHeight'], limits: [-5, 5], words: 'weight for height' },
    'bmi-for-age': { keys: ['bmi2006', 'bmi2007'], limits: [-5, 5], words: 'BMI for age' },
  };
  const decoded = new WeakMap();
  const referral = 'Refer for assessment per programme protocol.';

  function ageAt(dateOfBirth, date) {
    const birth = isoTime(dateOfBirth);
    const measured = isoTime(date);
    const months = (measured - birth) / DAY_MS / DAYS_PER_MONTH;
    return Number.isFinite(months) && months >= 0 ? months : null;
  }

  function isoTime(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
    const time = Date.parse(date);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : NaN;
  }

  function usesLength(ageMonths) {
    return ageMonths !== null && Math.round(ageMonths * DAYS_PER_MONTH) < 731;
  }

  function lookup(indicator, sex, ageMonths, lengthOrHeight) {
    if (!Object.hasOwn(WHO, indicator) || !['male', 'female'].includes(sex)
      || !Number.isFinite(ageMonths) || ageMonths < 0 || ageMonths >= MAX_AGE_MONTHS) return null;

    const { keys } = WHO[indicator];
    const young = ageMonths <= 60;
    let key = keys[young ? 0 : 1];
    let index = young ? Math.round(ageMonths * DAYS_PER_MONTH) : ageMonths;
    if (keys.length === 1) {
      if (!young || !Number.isFinite(lengthOrHeight)
        || (indicator === 'weight-for-length') !== usesLength(ageMonths)) return null;
      key = keys[0];
      index = lengthOrHeight * 10;
    }

    const table = globalThis.CentrebookGrowthLms?.[key];
    if (!table || index < table.start || index > table.end
      || (key === 'weight2007' && ageMonths >= 121)) return null;

    const columns = table[sex];
    if (!decoded.has(columns)) {
      decoded.set(columns, columns.map((column) => {
        let value = 0;
        return column.map((delta) => {
          value += delta;
          return value / 100_000;
        });
      }));
    }

    const offset = index - table.start;
    const lower = Math.floor(offset);
    const upper = Math.ceil(offset);
    const fraction = offset - lower;
    return decoded.get(columns).map((column) => column.length === 1 ? column[0]
      : column[lower] + fraction * (column[upper] - column[lower]));
  }

  function referenceValue([l, m, s], z) {
    return m * (l === 0 ? Math.exp(s * z) : Math.pow(1 + l * s * z, 1 / l));
  }

  // For weight-for-length/height, value is weight in kg and the fifth
  // argument is recumbent length or standing height in cm, respectively.
  function zScore(indicator, sex, ageMonths, value, lengthOrHeight) {
    if (!Number.isFinite(value) || value <= 0) return null;
    const lms = lookup(indicator, sex, ageMonths, lengthOrHeight);
    if (!lms) return null;

    const [l, m, s] = lms;
    const z = l === 0 ? Math.log(value / m) / s : Math.expm1(l * Math.log(value / m)) / (l * s);
    // Inverting a reference cut-off can add a few units of floating-point noise.
    if (Math.abs(z - Math.round(z)) < 1e-13) return Math.round(z);
    if (indicator === 'height-for-age' || Math.abs(z) <= 3) return z;

    const sign = Math.sign(z);
    const at3 = referenceValue(lms, sign * 3);
    const at2 = referenceValue(lms, sign * 2);
    return sign * 3 + (value - at3) / Math.abs(at3 - at2);
  }

  function referenceValues(indicator, sex, ageMonths) {
    const lms = lookup(indicator, sex, ageMonths);
    return lms ? [-3, -2, 0].map((z) => referenceValue(lms, z)) : null;
  }

  function classify(zScores) {
    let status = { indicator: null, z: null, band: 'unavailable', label: 'Screening unavailable', severity: 0 };
    for (const [indicator, z] of Object.entries(zScores)) {
      if (!Object.hasOwn(WHO, indicator) || !Number.isFinite(z)) continue;
      const severity = z < -3 ? 2 : z < -2 ? 1 : 0;
      if (status.indicator !== null && severity <= status.severity) continue;
      const band = ['normal', 'moderate', 'severe'][severity];
      const label = severity ? `${severity === 2 ? 'Very low' : 'Low'} ${WHO[indicator].words}` : 'No low growth flags';
      status = { indicator, z, band, label, severity };
    }
    return status;
  }

  function screenReading(child, { date, height, weight }) {
    const ageMonths = ageAt(child.dateOfBirth, date);
    const zScores = {};
    const unavailable = (band, label, message, error = false) => (
      { band, label, message, error, ageMonths, zScores, flags: [] }
    );
    if (!Number.isFinite(height) || height < 25 || height > 250
      || !Number.isFinite(weight) || weight < 0.3 || weight > 350) {
      return unavailable('invalid', 'Recheck measurements',
        'Enter a length or height from 25 to 250 cm and a weight from 0.3 to 350 kg.', true);
    }
    if (!['male', 'female'].includes(child.sex) || ageMonths === null) {
      return unavailable('details', 'Needs details', 'Needs details. Screening requires sex and date of birth.');
    }
    if (ageMonths >= MAX_AGE_MONTHS || !globalThis.CentrebookGrowthLms) {
      return unavailable('unavailable', 'Screening unavailable', 'The growth reference is unavailable for this reading.');
    }

    const length = usesLength(ageMonths);
    const sizeIndicator = length ? 'weight-for-length' : 'weight-for-height';
    zScores['height-for-age'] = zScore('height-for-age', child.sex, ageMonths, height);
    zScores['weight-for-age'] = zScore('weight-for-age', child.sex, ageMonths, weight);
    if (ageMonths <= 60) {
      zScores[sizeIndicator] = zScore(sizeIndicator, child.sex, ageMonths, weight, height);
    } else {
      zScores['bmi-for-age'] = zScore('bmi-for-age', child.sex, ageMonths, weight / (height / 100) ** 2);
    }

    for (const [indicator, z] of Object.entries(zScores)) {
      const [min, max] = WHO[indicator].limits;
      if (z !== null && (z < min || z > max)) {
        return unavailable('invalid', 'Recheck measurements',
          'These readings are outside the WHO plausibility limits. Check the units, readings and birth date.', true);
      }
    }

    const flags = Object.entries(zScores)
      .map(([indicator, z]) => classify({ [indicator]: z }))
      .filter(({ severity }) => severity > 0)
      .map((flag) => length && flag.indicator === 'height-for-age'
        ? { ...flag, label: flag.label.replace('height', 'length') } : flag);
    const status = classify(zScores);
    const label = flags.length ? flags.map((flag) => flag.label).join('. ') : status.label;
    const limited = ageMonths <= 60 && zScores[sizeIndicator] === null;
    const note = limited ? ` The weight-for-${length ? 'length' : 'height'} reference does not cover this measurement.` : '';
    return {
      ...status, label, ageMonths, zScores, flags, error: false,
      message: flags.length ? `${label}. ${referral}${note}` : `No low flags in the measures screened.${note}`,
    };
  }

  function displayScreen(screen, t) {
    const flags = screen.flags.map((flag) => {
      const words = flag.indicator === 'height-for-age' && usesLength(screen.ageMonths)
        ? 'length for age' : WHO[flag.indicator].words;
      return t(flag.severity === 2 ? 'Very low {0}' : 'Low {0}', [t(words)]);
    });
    const label = flags.length ? flags.join('. ') : t(screen.label);
    if (screen.band === 'invalid' || screen.band === 'unavailable' || screen.band === 'details') {
      return { ...screen, label, message: t(screen.message) };
    }

    const message = flags.length ? t('{0}. Refer for assessment per programme protocol.', [label])
      : t('No low flags in the measures screened.');
    const length = usesLength(screen.ageMonths);
    const limited = screen.ageMonths <= 60 && screen.zScores[length ? 'weight-for-length' : 'weight-for-height'] === null;
    const note = limited ? ' ' + t(length ? 'The weight-for-length reference does not cover this measurement.'
      : 'The weight-for-height reference does not cover this measurement.') : '';
    return { ...screen, label, message: message + note };
  }

  function latestReading(child) {
    return child.measurements.reduce((latest, reading) => (
      !latest || reading.date >= latest.date ? reading : latest
    ), null);
  }

  globalThis.CentrebookGrowth = { ageAt, usesLength, zScore, classify, referenceValues, screenReading, displayScreen, latestReading };
})();
