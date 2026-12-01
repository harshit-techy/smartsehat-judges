(function () {
  'use strict';

  const STORAGE_KEY = 'centrebook-demo-v1';
  const ERASE_KEY = 'centrebook-demo-erased-v1';
  const DEMO_DATE = '2026-11-26';
  const GROWTH_INTERVAL_DAYS = 28;
  const STORAGE_UNAVAILABLE = {
    status: 'unavailable',
    message: 'Browser storage is unavailable. Changes can be kept on this page until it closes.',
  };
  const attendanceStatuses = ['unmarked', 'present', 'absent'];
  const gapOutcomes = ['partial', 'missed'];
  const mealOutcomes = ['full', ...gapOutcomes];
  const mealReasons = ['stock', 'late', 'delivery', 'other'];
  const pantryIds = ['rice', 'millet', 'dal', 'vegetables', 'oil'];
  const recipeIds = ['rice-dal', 'millet-dal'];
  const maxBatches = 120;

  function createDemoState() {
    return {
      date: DEMO_DATE,
      preparedPortions: null,
      pantry: globalThis.CentrebookKitchen ? { ...globalThis.CentrebookKitchen.sampleStock } : undefined,
      batches: [],
      children: [
        {
          id: 'dev',
          name: 'Dev',
          age: 5,
          sex: 'male',
          dateOfBirth: '2021-10-26',
          attendance: 'unmarked',
          dueDate: '2026-11-23',
          measurements: [
            { date: '2026-07-30', height: 105.1, weight: 16.5 },
            { date: '2026-08-27', height: 105.9, weight: 16.8 },
            { date: '2026-09-24', height: 106.7, weight: 17 },
            { date: '2026-10-26', height: 107.5, weight: 17.2 },
          ],
          meals: [
            { date: '2026-11-13', outcome: 'full', reason: null },
            { date: '2026-11-18', outcome: 'full', reason: null },
            { date: '2026-11-20', outcome: 'partial', reason: 'stock' },
          ],
          mealFollowUp: true,
        },
        {
          id: 'asha',
          name: 'Asha',
          age: 4,
          sex: 'female',
          dateOfBirth: '2022-09-15',
          attendance: 'unmarked',
          dueDate: DEMO_DATE,
          measurements: [
            { date: '2026-08-06', height: 98.8, weight: 14.6 },
            { date: '2026-09-03', height: 99.5, weight: 14.9 },
            { date: '2026-10-01', height: 100.2, weight: 14.9 },
            { date: '2026-10-29', height: 101.1, weight: 15.3 },
          ],
          meals: [
            { date: '2026-11-13', outcome: 'missed', reason: 'delivery' },
            { date: '2026-11-18', outcome: 'full', reason: null },
            { date: '2026-11-20', outcome: 'full', reason: null },
          ],
          mealFollowUp: false,
        },
        {
          id: 'ira',
          name: 'Ira',
          age: 5,
          sex: 'female',
          dateOfBirth: '2021-08-10',
          attendance: 'unmarked',
          dueDate: '2026-11-30',
          measurements: [
            { date: '2026-08-10', height: 104, weight: 16.8 },
            { date: '2026-09-07', height: 104.6, weight: 17.1 },
            { date: '2026-10-05', height: 105.4, weight: 17.3 },
            { date: '2026-11-02', height: 106.3, weight: 17.7 },
          ],
          meals: [
            { date: '2026-11-13', outcome: 'full', reason: null },
            { date: '2026-11-18', outcome: 'partial', reason: 'late' },
            { date: '2026-11-20', outcome: 'full', reason: null },
          ],
          mealFollowUp: false,
        },
      ],
    };
  }

  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function nextGrowthDate(sessionDate) {
    const date = new Date(sessionDate);
    date.setUTCDate(date.getUTCDate() + GROWTH_INTERVAL_DAYS);
    return date.toISOString().slice(0, 10);
  }

  function isPositiveNumber(value) {
    return Number.isFinite(value) && value > 0;
  }

  function isPreparedPortionCount(value) {
    return value === null || (Number.isInteger(value) && value >= 0 && value <= 999);
  }

  function isPantry(stock) {
    return stock && typeof stock === 'object' && !Array.isArray(stock)
      && Object.keys(stock).length === pantryIds.length
      && pantryIds.every((id) => Number.isInteger(stock[id]) && stock[id] >= 0 && stock[id] <= 999999);
  }

  function isBatch(batch) {
    const parts = batch?.recipes;
    return Array.isArray(parts) && parts.length >= 1 && parts.length <= recipeIds.length
      && parts.every((part) => part && recipeIds.includes(part.id) && Number.isInteger(part.portions) && part.portions > 0)
      && new Set(parts.map(({ id }) => id)).size === parts.length
      && isPreparedPortionCount(batch.portions)
      && batch.portions === parts.reduce((total, part) => total + part.portions, 0);
  }

  function isBatchHistory(batches) {
    return Array.isArray(batches) && batches.length <= maxBatches && batches.every(isBatch);
  }

  function mergeDemoHistory(seed, history) {
    return [...new Map([...seed, ...history].map((entry) => [entry.date, entry])).values()];
  }

  function restoreDemoState(saved, demo) {
    const children = saved.pantry === undefined ? saved.children.map((child) => {
      const seed = demo.children.find(({ id }) => id === child.id);
      return {
        ...child,
        measurements: mergeDemoHistory(seed.measurements, child.measurements),
        meals: mergeDemoHistory(seed.meals, child.meals),
      };
    }) : saved.children;
    return {
      date: saved.date,
      preparedPortions: saved.preparedPortions ?? null,
      pantry: saved.pantry ?? demo.pantry,
      batches: saved.batches ?? [],
      children,
    };
  }

  function parseReading(value) {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return NaN;

    const reading = value.trim();
    if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(reading)) return NaN;
    return Number(reading);
  }

  function isMealReason(reason) {
    return reason === null || mealReasons.includes(reason);
  }

  function isFirstGap(gap) {
    if (!gap || typeof gap !== 'object' || Array.isArray(gap)) return false;
    const keys = Object.keys(gap);
    return keys.length === 2 && keys.includes('outcome') && keys.includes('reason')
      && gapOutcomes.includes(gap.outcome) && isMealReason(gap.reason);
  }

  function isSavedMeal(meal) {
    return meal && isDate(meal.date) && mealOutcomes.includes(meal.outcome)
      && (meal.reason === undefined || isMealReason(meal.reason))
      && (meal.firstGap === undefined || isFirstGap(meal.firstGap));
  }

  function getFirstGap(meal) {
    if (meal?.firstGap) return { ...meal.firstGap };
    if (gapOutcomes.includes(meal?.outcome)) {
      return { outcome: meal.outcome, reason: meal.reason ?? null };
    }
    return null;
  }

  function isSavedChild(child, date) {
    return child
      && typeof child.name === 'string' && child.name.trim() !== ''
      && Number.isInteger(child.age) && child.age > 0
      && (child.sex === undefined || ['male', 'female'].includes(child.sex))
      && (child.dateOfBirth === undefined || (isDate(child.dateOfBirth) && child.dateOfBirth <= date))
      && attendanceStatuses.includes(child.attendance)
      && isDate(child.dueDate)
      && typeof child.mealFollowUp === 'boolean'
      && Array.isArray(child.measurements)
      && child.measurements.every((entry) => entry && isDate(entry.date)
        && isPositiveNumber(entry.height) && isPositiveNumber(entry.weight)
        && (child.dateOfBirth === undefined || child.dateOfBirth <= entry.date))
      && Array.isArray(child.meals)
      && child.meals.every(isSavedMeal);
  }

  function isSavedState(saved, demo) {
    return saved && saved.date === demo.date
      && (saved.preparedPortions === undefined || isPreparedPortionCount(saved.preparedPortions))
      && (saved.pantry === undefined || isPantry(saved.pantry))
      && (saved.batches === undefined || isBatchHistory(saved.batches))
      && Array.isArray(saved.children) && saved.children.length === demo.children.length
      && demo.children.every(({ id }) => saved.children.some((child) => child?.id === id))
      && saved.children.every((child) => isSavedChild(child, saved.date));
  }

  function createStore(storage) {
    let state = createDemoState();
    let storageStatus = { status: 'ready', message: '' };
    let eraseMarker;

    try {
      if (storage === undefined) storage = window.localStorage;
      eraseMarker = storage.getItem(ERASE_KEY);
      const raw = storage.getItem(STORAGE_KEY);
      if (typeof storage.setItem !== 'function') throw new TypeError('Storage is read-only');

      if (raw != null) {
        try {
          const saved = JSON.parse(raw);
          if (!isSavedState(saved, state)) throw new TypeError('Invalid demo data');
          state = restoreDemoState(saved, state);
        } catch {
          storageStatus = {
            status: 'malformed',
            message: 'Saved demo data could not be read. A fresh demo was loaded.',
          };
        }
      }
    } catch {
      storageStatus = STORAGE_UNAVAILABLE;
    }

    function save() {
      try {
        // A worker tab can still receive input before its storage event arrives.
        if (storage.getItem(ERASE_KEY) !== eraseMarker) return { ok: true, persisted: false };
        storage.setItem(STORAGE_KEY, JSON.stringify(state));
        storageStatus = { status: 'ready', message: '' };
        return { ok: true, persisted: true };
      } catch {
        storageStatus = STORAGE_UNAVAILABLE;
        return { ok: true, persisted: false };
      }
    }

    function findChild(childId) {
      return state.children.find(({ id }) => id === childId);
    }

    function getTodayMeal(child) {
      return child.meals.findLast(({ date }) => date === state.date);
    }

    function getMealAlert(childId) {
      const child = findChild(childId);
      if (!child) return { level: 'clear', streak: 0, todayOutcome: null, reason: null };

      const mealsByDate = new Map(child.meals.map((meal) => [meal.date, meal]));
      const today = mealsByDate.get(state.date);
      const latestFirst = [...mealsByDate.keys()].sort().reverse();
      const latest = mealsByDate.get(latestFirst[0]);
      let streak = 0;
      for (const date of latestFirst) {
        if (mealsByDate.get(date).outcome === 'full') break;
        streak += 1;
      }

      let level = 'clear';
      if (today?.outcome === 'missed') level = 'urgent';
      else if (streak >= 2) level = 'review';
      else if (streak === 1 || (!latest && child.mealFollowUp)) level = 'followup';

      const reason = level === 'urgent' ? today.reason : latest?.reason;
      return {
        level,
        streak,
        todayOutcome: today?.outcome ?? null,
        reason: level !== 'clear' && mealReasons.includes(reason) ? reason : null,
      };
    }

    function getServiceStatus() {
      const prepared = state.preparedPortions;
      const counts = { full: 0, partial: 0, missed: 0, unlogged: 0 };
      const children = [];
      let recoveredCount = 0;
      let fullOutsideRollCall = 0;

      for (const child of state.children) {
        const today = getTodayMeal(child);
        const outcome = today?.outcome ?? null;
        if (child.attendance !== 'present') {
          if (outcome === 'full') fullOutsideRollCall += 1;
          continue;
        }
        const reason = today?.reason ?? null;
        const firstGap = getFirstGap(today);
        const recovered = outcome === 'full' && firstGap !== null;
        counts[outcome ?? 'unlogged'] += 1;
        if (recovered) recoveredCount += 1;
        const { id, name, age } = child;
        children.push({ id, name, age, outcome, reason, firstGap, recovered });
      }

      return {
        presentCount: children.length,
        prepared,
        fullCount: counts.full,
        partialCount: counts.partial,
        missedCount: counts.missed,
        unloggedCount: counts.unlogged,
        recoveredCount,
        remainingPortions: Math.max(0, (prepared ?? 0) - counts.full - fullOutsideRollCall),
        children,
      };
    }

    function getMealPlan() {
      const { presentCount, prepared, fullCount, partialCount, missedCount, unloggedCount, remainingPortions } = getServiceStatus();
      const unmarkedCount = state.children.filter(({ attendance }) => attendance === 'unmarked').length;
      const preparedForPresent = fullCount + remainingPortions;
      return {
        presentCount,
        unmarkedCount,
        prepared,
        preparedForPresent,
        shortfall: prepared === null ? null : Math.max(0, presentCount - preparedForPresent),
        extra: prepared === null ? null : Math.max(0, preparedForPresent - presentCount),
        fullCount,
        partialCount,
        missedCount,
        unloggedCount,
      };
    }

    function getActions(childId) {
      const child = findChild(childId);
      if (!child) return { growth: false, meal: false, growthPending: false };

      const present = child.attendance === 'present';
      const growthPending = child.dueDate <= state.date
        && !child.measurements.some(({ date }) => date === state.date);
      return {
        growth: present && growthPending,
        meal: present && getMealAlert(childId).level !== 'clear',
        growthPending,
      };
    }

    function setAttendance(childId, status) {
      const child = findChild(childId);
      if (!child) return { ok: false, error: 'Child not found.' };
      if (!attendanceStatuses.includes(status)) {
        return { ok: false, error: 'Choose a valid attendance status.' };
      }

      child.attendance = status;
      return save();
    }

    function markAllPresent() {
      for (const child of state.children) child.attendance = 'present';
      return save();
    }

    function setPreparedPortions(count) {
      if (!isPreparedPortionCount(count)) {
        return { ok: false, error: 'Enter a whole number from 0 to 999 or clear the count.' };
      }

      state.preparedPortions = count;
      return save();
    }

    function setPantry(stock) {
      if (!isPantry(stock)) return { ok: false, error: 'Enter whole gram counts from 0 to 999,999 for every ingredient.' };
      state.pantry = { ...stock };
      return save();
    }

    function commitBatch(menu) {
      if (!globalThis.CentrebookKitchen) return { ok: false, error: 'Reload the page to load the kitchen planner.' };
      const { presentCount, prepared, preparedForPresent } = getMealPlan();
      const needed = Math.max(0, presentCount - preparedForPresent);
      if (!needed) return { ok: false, error: 'There are no remaining portions to prepare for this roll call.' };
      if (state.batches.length >= maxBatches) return { ok: false, error: 'This demo has reached its saved batch limit.' };
      const plan = globalThis.CentrebookKitchen.calculate({ stock: state.pantry, demand: needed, menu });
      if (!plan.ok) return plan;
      if (!plan.planned) return { ok: false, error: 'The pantry cannot cover a complete portion for this menu.' };

      state.pantry = plan.remaining;
      state.preparedPortions = (prepared ?? 0) + plan.planned;
      state.batches.push({ portions: plan.planned, recipes: plan.batches.map(({ id, portions }) => ({ id, portions })) });
      return { ...save(), planned: plan.planned };
    }

    function recordMeasurement(childId, height, weight) {
      const child = findChild(childId);
      if (!child) return { ok: false, error: 'Child not found.' };
      if (child.attendance !== 'present') {
        return { ok: false, error: 'Mark the child present before recording a growth check.' };
      }
      if (!getActions(childId).growthPending) {
        return { ok: false, error: 'No growth check is due for this session.' };
      }

      const heightCm = parseReading(height);
      const weightKg = parseReading(weight);
      const measurement = { date: state.date, height: heightCm, weight: weightKg };
      const growth = globalThis.CentrebookGrowth;
      if (!growth) return { ok: false, error: 'Reload the page to load growth screening.' };
      const screen = growth.screenReading(child, measurement);
      if (screen.error) return { ok: false, error: screen.message };

      child.measurements.push(measurement);
      child.dueDate = nextGrowthDate(state.date);
      return save();
    }

    function recordMeal(childId, outcome, reason = null) {
      const child = findChild(childId);
      if (!child) return { ok: false, error: 'Child not found.' };
      if (child.attendance !== 'present') {
        return { ok: false, error: 'Mark the child present before recording a meal.' };
      }
      if (!mealOutcomes.includes(outcome)) {
        return { ok: false, error: 'Choose a valid meal outcome.' };
      }
      if (!isMealReason(reason)) {
        return { ok: false, error: 'Choose a valid meal reason.' };
      }

      writeTodayMeal(child, getTodayMeal(child), outcome, reason);
      return save();
    }

    function writeTodayMeal(child, today, outcome, reason) {
      const meal = { date: state.date, outcome, reason: outcome === 'full' ? null : reason };
      const firstGap = getFirstGap(today) ?? getFirstGap(meal);
      if (firstGap) meal.firstGap = firstGap;
      if (today) Object.assign(today, meal);
      else child.meals.push(meal);
      child.mealFollowUp = outcome !== 'full';
      return outcome === 'full' && firstGap !== null;
    }

    function confirmFullServings(ids) {
      if (!Array.isArray(ids) || ids.length === 0) {
        return { ok: false, error: 'Select at least one child to confirm a full serving.' };
      }

      const selected = new Map();
      for (let index = 0; index < ids.length; index += 1) {
        const id = ids[index];
        if (typeof id !== 'string') return { ok: false, error: 'Choose valid child selections.' };
        const child = findChild(id);
        if (!child || child.attendance !== 'present') {
          return { ok: false, error: 'Confirm servings only for children currently marked present.' };
        }
        if (selected.has(child)) return { ok: false, error: 'Select each child only once.' };

        const today = getTodayMeal(child);
        if (today?.outcome === 'full') {
          return { ok: false, error: 'A selected child already has a full serving recorded.' };
        }
        selected.set(child, today);
      }

      if (selected.size > getServiceStatus().remainingPortions) {
        return { ok: false, error: 'There are not enough recorded prepared portions for this selection.' };
      }

      let recovered = 0;
      for (const [child, today] of selected) {
        if (writeTodayMeal(child, today, 'full', null)) recovered += 1;
      }
      return { ...save(), confirmed: selected.size, recovered };
    }

    return {
      getState() {
        return JSON.parse(JSON.stringify({ ...state, storageStatus }));
      },
      restore(snapshot) {
        const demo = createDemoState();
        if (!isSavedState(snapshot, demo)) return false;
        state = JSON.parse(JSON.stringify(restoreDemoState(snapshot, demo)));
        save();
        return true;
      },
      getActions,
      getMealAlert,
      getMealPlan,
      getServiceStatus,
      setAttendance,
      markAllPresent,
      setPreparedPortions,
      setPantry,
      commitBatch,
      recordMeasurement,
      recordMeal,
      confirmFullServings,
      reset() {
        state = createDemoState();
        return save();
      },
    };
  }

  globalThis.CentrebookData = { createStore };
})();
