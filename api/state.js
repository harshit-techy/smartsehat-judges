import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import postgres from 'postgres';

const DEMO_DATE = '2026-11-26';
const PROFILES = new Map([['dev', ['Dev', 5]], ['asha', ['Asha', 4]], ['ira', ['Ira', 5]]]);
const ATTENDANCE = ['unmarked', 'present', 'absent'];
const MEAL_OUTCOMES = ['full', 'partial', 'missed'];
const MEAL_REASONS = [null, 'stock', 'late', 'delivery', 'other'];
const PANTRY_IDS = ['rice', 'millet', 'dal', 'vegetables', 'oil'];
const RECIPE_IDS = ['rice-dal', 'millet-dal'];
const MAX_BODY_BYTES = 128 * 1024;
const MAX_MEASUREMENTS = 120;
const MAX_MEALS = 370;
const MAX_VERSION = 2_147_483_647;
const SESSION_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const NO_STATE = { state: null, version: 0 };
const RATE_WINDOW_MS = 60_000;
const MAX_RATE_KEYS = 10_000;
const requestCounts = new Map();
let rateWindow;

let sql;

function isObjectWithKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key));
}

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isReading(value) {
  return Number.isFinite(value) && value > 0;
}

function isMeasurement(entry) {
  return isObjectWithKeys(entry, ['date', 'height', 'weight'])
    && isDate(entry.date) && isReading(entry.height) && isReading(entry.weight);
}

function isMeal(entry) {
  return isObjectWithKeys(entry, ['date', 'outcome', 'reason', 'firstGap'])
    && isDate(entry.date) && MEAL_OUTCOMES.includes(entry.outcome)
    && (entry.reason === undefined || MEAL_REASONS.includes(entry.reason))
    && (entry.firstGap === undefined || (isObjectWithKeys(entry.firstGap, ['outcome', 'reason'])
      && ['partial', 'missed'].includes(entry.firstGap.outcome) && MEAL_REASONS.includes(entry.firstGap.reason)));
}

function isChild(child, date) {
  if (!isObjectWithKeys(child, ['id', 'name', 'age', 'sex', 'dateOfBirth', 'attendance', 'dueDate', 'measurements', 'meals', 'mealFollowUp'])) {
    return false;
  }
  const profile = PROFILES.get(child.id);
  return profile !== undefined && child.name === profile[0] && child.age === profile[1]
    && (child.sex === undefined || ['male', 'female'].includes(child.sex))
    && (child.dateOfBirth === undefined || (isDate(child.dateOfBirth) && child.dateOfBirth <= date))
    && ATTENDANCE.includes(child.attendance) && isDate(child.dueDate)
    && typeof child.mealFollowUp === 'boolean'
    && Array.isArray(child.measurements) && child.measurements.length <= MAX_MEASUREMENTS
    && child.measurements.every((entry) => isMeasurement(entry)
      && (child.dateOfBirth === undefined || child.dateOfBirth <= entry.date))
    && Array.isArray(child.meals) && child.meals.length <= MAX_MEALS && child.meals.every(isMeal);
}

function isPantry(stock) {
  return isObjectWithKeys(stock, PANTRY_IDS)
    && PANTRY_IDS.every((id) => Number.isInteger(stock[id]) && stock[id] >= 0 && stock[id] <= 999999);
}

function isBatch(batch) {
  if (!isObjectWithKeys(batch, ['portions', 'recipes'])) return false;
  const { portions, recipes } = batch;
  return Number.isInteger(portions) && portions >= 1 && portions <= 999
    && Array.isArray(recipes) && recipes.length >= 1 && recipes.length <= RECIPE_IDS.length
    && recipes.every((recipe) => isObjectWithKeys(recipe, ['id', 'portions'])
      && RECIPE_IDS.includes(recipe.id) && Number.isInteger(recipe.portions) && recipe.portions > 0)
    && new Set(recipes.map(({ id }) => id)).size === recipes.length
    && portions === recipes.reduce((total, recipe) => total + recipe.portions, 0);
}

function isSnapshot(value) {
  if (!isObjectWithKeys(value, ['date', 'preparedPortions', 'pantry', 'batches', 'children'])) return false;
  const { date, preparedPortions, pantry, batches, children } = value;
  return date === DEMO_DATE
    && (preparedPortions === null
      || (Number.isInteger(preparedPortions) && preparedPortions >= 0 && preparedPortions <= 999))
    && (pantry === undefined || isPantry(pantry))
    && (batches === undefined || (Array.isArray(batches) && batches.length <= 120 && batches.every(isBatch)))
    && Array.isArray(children) && children.length === PROFILES.size && children.every((child) => isChild(child, date))
    && new Set(children.map(({ id }) => id)).size === PROFILES.size;
}

function isWrite(payload) {
  return isObjectWithKeys(payload, ['state', 'version']) && isSnapshot(payload.state)
    && Number.isInteger(payload.version) && payload.version >= 0 && payload.version <= MAX_VERSION;
}

function reply(res, status, body) {
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
      else {
        chunks.length = 0;
        reject(413);
      }
    });
    req.on('end', () => {
      if (size <= limit) resolve(Buffer.concat(chunks, size));
    });
    req.on('error', () => reject(400));
    req.on('aborted', () => reject(400));
  });
}

function sessionCookie(name, value, maxAge, secure) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

function readSessionId(req, name) {
  const matches = (req.headers.cookie ?? '').split(';')
    .map((entry) => entry.trim().split('='))
    .filter(([key]) => key === name);
  const [match] = matches;
  if (matches.length === 1 && match.length === 2 && SESSION_PATTERN.test(match[1])) return match[1];
  return null;
}

function sessionBinding(id) {
  return createHash('sha256').update(id).digest('base64url');
}

function allowRequest(req, sessionId, res) {
  const now = Date.now();
  const window = Math.floor(now / RATE_WINDOW_MS);
  if (rateWindow !== window) {
    rateWindow = window;
    requestCounts.clear();
  }

  const forwarded = process.env.VERCEL === '1' ? req.headers['x-vercel-forwarded-for'] : '';
  const ip = isIP(forwarded ?? '') ? forwarded : req.socket?.remoteAddress ?? 'unknown';
  const keys = [[`ip:${ip}`, 240]];
  if (sessionId) keys.push([`session:${sessionId}`, 90]);

  for (const [key, max] of keys) {
    const count = requestCounts.get(key) ?? 0;
    if (count >= max || (!count && requestCounts.size >= MAX_RATE_KEYS)) {
      res.setHeader('Retry-After', String(Math.ceil((RATE_WINDOW_MS - now % RATE_WINDOW_MS) / 1000)));
      return false;
    }
    requestCounts.set(key, count + 1);
  }
  return true;
}

async function getState(sessionId) {
  if (!sessionId) return null;
  const [row] = await sql`
    SELECT snapshot AS state, version
    FROM centrebook_demo_states
    WHERE session_id = ${sessionId} AND expires_at > now()
  `;
  return row ?? null;
}

async function createSession() {
  const id = randomBytes(32).toString('base64url');
  await sql`
    INSERT INTO centrebook_demo_states (session_id, snapshot, version, expires_at)
    VALUES (${id}, NULL, 0, now() + ${SESSION_SECONDS} * interval '1 second')
  `;
  return id;
}

async function saveState(sessionId, { state, version }) {
  const [row] = await sql`
    UPDATE centrebook_demo_states
    SET snapshot = ${sql.json(state)}, version = version + 1
    WHERE session_id = ${sessionId} AND expires_at > now()
      AND version = ${version} AND version < ${MAX_VERSION}
    RETURNING version
  `;
  return row;
}

function expiredSession(res) {
  return reply(res, 410, { error: 'Demo session expired or was erased. Reload the database copy to reconnect.' });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const { method } = req;
  if (!['GET', 'PUT', 'DELETE'].includes(method)) {
    res.setHeader('Allow', 'GET, PUT, DELETE');
    return reply(res, 405, { error: 'Method not allowed.' });
  }

  const secure = process.env.NODE_ENV === 'production' || req.socket?.encrypted
    || req.headers['x-forwarded-proto'] === 'https';
  const { origin, host, 'sec-fetch-site': fetchSite } = req.headers;
  const requestOrigin = host && `${secure ? 'https' : 'http'}://${host}`;
  const mutation = method !== 'GET';
  if (!requestOrigin || ((mutation || origin !== undefined) && origin !== requestOrigin)
    || (fetchSite !== undefined && fetchSite !== 'same-origin' && (mutation || fetchSite !== 'none'))
    || (mutation && req.headers['x-centrebook-request'] !== 'demo')) {
    return reply(res, 403, { error: 'Same-origin demo requests only.' });
  }

  const cookieName = secure ? '__Host-centrebook_session' : 'centrebook_session';
  const sessionId = readSessionId(req, cookieName);
  if (!allowRequest(req, sessionId, res)) return reply(res, 429, { error: 'Too many demo requests.' });

  let payload;
  const bodyLimit = method === 'PUT' ? MAX_BODY_BYTES : 0;
  if (Number(req.headers['content-length']) > bodyLimit) {
    return reply(res, 413, { error: 'Request body too large.' });
  }
  if (method === 'PUT') {
    const contentType = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') return reply(res, 415, { error: 'Expected application/json.' });

    try {
      const bytes = await readBody(req, bodyLimit);
      payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch (error) {
      if (error === 413) return reply(res, 413, { error: 'Request body too large.' });
      return reply(res, 400, { error: 'Invalid JSON.' });
    }
    if (!isWrite(payload)) return reply(res, 400, { error: 'Invalid demo snapshot or version.' });
  } else if (req.headers['transfer-encoding'] !== undefined) {
    return reply(res, 413, { error: 'Request body too large.' });
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return reply(res, 503, { error: 'Remote storage unavailable.' });

  try {
    sql ??= postgres(databaseUrl, { max: 2, prepare: false, connect_timeout: 5, idle_timeout: 20, onnotice: () => {} });
    if (method === 'DELETE') {
      if (sessionId) await sql`DELETE FROM centrebook_demo_states WHERE session_id = ${sessionId}`;
      res.setHeader('Set-Cookie', sessionCookie(cookieName, '', 0, secure));
      res.statusCode = 204;
      return res.end();
    }

    if (method === 'PUT') {
      // A stale tab cannot write its previous snapshot under a newly issued cookie.
      if (!sessionId || req.headers['x-centrebook-session'] !== sessionBinding(sessionId)) {
        return expiredSession(res);
      }
      const saved = await saveState(sessionId, payload);
      if (saved) return reply(res, 200, { version: saved.version });
      const current = await getState(sessionId);
      return current ? reply(res, 409, current) : expiredSession(res);
    }

    const current = await getState(sessionId);
    if (current) return reply(res, 200, { ...current, session: sessionBinding(sessionId) });
    const id = await createSession();
    res.setHeader('Set-Cookie', sessionCookie(cookieName, id, SESSION_SECONDS, secure));
    return reply(res, 200, { ...NO_STATE, session: sessionBinding(id) });
  } catch {
    return reply(res, 503, { error: 'Remote storage unavailable.' });
  }
}
