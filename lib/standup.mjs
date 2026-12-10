import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { addDays } from './clock.mjs';
import { engine, failure, jiraSettings, requireEngine } from './engine.mjs';
import { isOn } from './features.mjs';
import * as locale from './locale.mjs';
import { exampleKey, GITHUB_ISSUE, TICKET_KEY as KEY, ticketSourceOf } from './ticketkeys.mjs';
import { configDir, stateDir } from './home.mjs';
import { loadProfile } from './profile.mjs';
import { checkShort, reviewTotals, SHORT_ASK, shortPrompt, shortSystem, standupText } from './standupshort.mjs';
import { askClaude } from './ticketdraft.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REPO = /^[\w.-]+(?:\/[\w.-]+)*$/;
export const DEFAULT_EXCLUDED = [];
const DAYS_KEPT = 60;
const MAX_ADDRESS = 2000;
const MAX_REPOS = 50;
const MAX_IDS = 300;
const NO_TICKET = '?';

let config = {};
let shell = {};
const generating = new Map();
// The sources a day being worked out has not heard from yet.
const waiting = new Map();
const SOURCES_READ = ['gitlab', 'tickets', 'calendar'];
const shortening = new Map();
const failed = new Map();
let saving = Promise.resolve();

export const ACTIONS = {};

export const ROUTES = {
  'GET /api/standup': ({ query }) => read(query.get('day')),
  'POST /api/standup/generate': async ({ body }) => generate((await body()).day),
  'POST /api/standup/retry': async ({ body }) => retry(await body()),
  'POST /api/standup/tick': async ({ body }) => tick(await body()),
  'POST /api/standup/tag': async ({ body }) => tag(await body()),
  'POST /api/standup/short': async ({ body }) => shorten((await body()).day),
  'GET /api/standup/settings': () => settingsView(),
  'POST /api/standup/settings': async ({ body }) => saveSettings(await body()),
};

export function start(cfg, sh) {
  config = cfg ?? {};
  shell = sh ?? {};
}

export function stop() {
  generating.clear();
  waiting.clear();
  shortening.clear();
  failed.clear();
}

export function settled() {
  return Promise.all([...generating.values(), ...[...shortening.values()].map((run) => run.catch(() => {})), saving]);
}

const stateFile = () => join(config.stateDir ?? stateDir(), 'standup.json');
const settingsFile = () => join(configDir(), 'standup.json');

function checkDay(day) {
  if (typeof day !== 'string' || !DAY.test(day) || addDays(day, 0) !== day) throw failure(400, 'a day looks like 2026-11-09');
  if (day > locale.today()) throw failure(400, 'that day has not happened yet');
  return day;
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writePrivate(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path + '.tmp', JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await chmod(path + '.tmp', 0o600);
  await rename(path + '.tmp', path);
}

async function loadDays() {
  const saved = await readJson(stateFile(), null);
  return saved?.v === 1 && saved.days && typeof saved.days === 'object' ? saved.days : {};
}

// One write at a time, and each reads the file afresh, so a second window or a reload never drops a change.
function update(day, change) {
  saving = saving.catch(() => {}).then(async () => {
    const days = await loadDays();
    days[day] = change({ standup: null, ticks: {}, tags: {}, ...days[day] });
    const kept = Object.keys(days).sort().slice(-DAYS_KEPT);
    await writePrivate(stateFile(), { v: 1, days: Object.fromEntries(kept.map((d) => [d, days[d]])) });
  });
  return saving;
}

export async function loadSettings() {
  const saved = await readJson(settingsFile(), {});
  return {
    calendarAddress: typeof saved.calendarAddress === 'string' && saved.calendarAddress ? saved.calendarAddress : null,
    excludedRepos: Array.isArray(saved.excludedRepos) ? saved.excludedRepos.filter((r) => typeof r === 'string') : DEFAULT_EXCLUDED,
  };
}

// The address is a secret, so the page only ever learns whether there is one.
async function settingsView() {
  const { calendarAddress, excludedRepos } = await loadSettings();
  return { calendarSet: Boolean(calendarAddress), excludedRepos };
}

async function saveSettings(patch) {
  const next = await loadSettings();
  const said = [];
  if (patch?.calendarAddress !== undefined) {
    next.calendarAddress = checkAddress(patch.calendarAddress);
    said.push(next.calendarAddress ? 'Saved the calendar address' : 'Removed the calendar address');
  }
  if (patch?.excludedRepos !== undefined) {
    next.excludedRepos = checkRepos(patch.excludedRepos);
    said.push(next.excludedRepos.length ? `Standups leave out ${next.excludedRepos.join(', ')}` : 'Standups leave out no repos');
  }
  if (!said.length) throw failure(400, 'settings takes calendarAddress or excludedRepos');
  await writePrivate(settingsFile(), next);
  return { ok: true, text: said.join('. '), ...(await settingsView()) };
}

function checkAddress(value) {
  if (value === null || value === '') return null;
  const address = typeof value === 'string' ? value.trim() : '';
  let url = null;
  try {
    url = new URL(address);
  } catch {
    url = null;
  }
  if (!url || !['https:', 'webcal:'].includes(url.protocol) || address.length > MAX_ADDRESS) {
    throw failure(400, "that is not a calendar address: paste the Secret address in iCal format from your Google Calendar's settings");
  }
  return address;
}

function checkRepos(value) {
  const list = (Array.isArray(value) ? value : String(value ?? '').split(/[\s,]+/)).map((r) => String(r).trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
  if (list.length > MAX_REPOS || list.some((r) => !REPO.test(r) || r.length > 200)) throw failure(400, 'name each repo by its path, such as acme/tooling');
  return [...new Set(list)];
}

async function mustBeOn() {
  if (!(await isOn('standup'))) throw failure(409, 'Standup is off: turn it on in Settings first');
}

export async function read(asked) {
  requireEngine('buildStandup');
  await mustBeOn();
  const defaultDay = locale.workingDay(locale.today(), -1);
  const day = checkDay(asked || defaultDay);
  const entry = (await loadDays())[day] ?? null;
  if (!entry?.standup && !generating.has(day) && !failed.has(day)) await generate(day);
  return view(day, defaultDay, entry);
}

async function view(day, defaultDay, entry) {
  return {
    day,
    defaultDay,
    latest: locale.today(),
    generating: generating.has(day),
    waiting: generating.has(day) ? [...(waiting.get(day) ?? [])] : [],
    sources: sourceNames(),
    outline: engine?.STANDUP_OUTLINE ?? null,
    error: failed.get(day) ?? null,
    ...(await settingsView()),
    standup: entry?.standup ? overlaid(entry) : null,
    short: entry?.standup ? shortOf(entry) : null,
    shortening: shortening.has(day),
  };
}

// Kept against the text it was made from, so ticking a line leaves it behind rather than showing it wrong.
function shortOf(entry) {
  return entry.short && entry.short.from === standupText(overlaid(entry)) ? entry.short.text : null;
}

async function viewSaved(day) {
  return view(day, locale.workingDay(locale.today(), -1), (await loadDays())[day]);
}

function overlaid({ standup, ticks, tags }) {
  const line = (l) => ({ ...l, ticked: ticks[l.id] ?? l.ticked, tag: (l.unknown && tags[l.id]) || l.tag, unknown: Boolean(l.unknown && !tags[l.id]) });
  return { ...standup, sections: standup.sections.map((s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, lines: g.lines.map(line) })) })) };
}

function sourceNames() {
  return { gitlab: 'GitLab', tickets: ticketSourceOf(engine?.loadSettings?.() ?? {}).name ?? 'tickets', calendar: 'your calendar' };
}

// Each source that answers is told to the page, so it can say what it is still waiting on.
async function generate(asked, only = null) {
  const day = checkDay(asked);
  const engine = requireEngine('buildStandup');
  await mustBeOn();
  if (generating.has(day)) return { ok: true, text: `Still working out ${day}` };
  const { calendarAddress, excludedRepos } = await loadSettings();
  if (!only) failed.delete(day);
  const left = new Set(only ?? SOURCES_READ);
  const onProgress = (source) => {
    left.delete(source);
    shell.notify?.('standup');
  };
  const run = engine.buildStandup({ day, today: locale.workingDay(day, 1), excludedRepos, calendarAddress, ...locale.formatting(), workDays: locale.workDays(), ...(only ? { only } : {}), onProgress })
    .then((standup) => update(day, (entry) => ({ ...entry, standup: only && entry.standup ? withGroups(entry.standup, standup) : standup })))
    .catch((err) => failed.set(day, err.message))
    .finally(() => {
      generating.delete(day);
      waiting.delete(day);
      shell.notify?.('standup');
    });
  generating.set(day, run);
  waiting.set(day, left);
  return { ok: true, text: `Working out the standup for ${day}` };
}

// A source read again replaces its own groups and nothing else, so what you ticked elsewhere stays.
function withGroups(standup, fresh) {
  const now = new Map(fresh.sections.flatMap((s) => s.groups).map((g) => [g.id, g]));
  return { ...standup, sections: standup.sections.map((s) => ({ ...s, groups: s.groups.map((g) => now.get(g.id) ?? g) })) };
}

async function retry({ day, source } = {}) {
  checkDay(day);
  if (!SOURCES_READ.includes(source)) throw failure(400, `source is one of ${SOURCES_READ.join(', ')}`);
  if (!(await loadDays())[day]?.standup) throw failure(409, `there is no standup for ${day} to read again yet`);
  if (generating.has(day)) return { ok: true, text: `Still working out ${day}` };
  await generate(day, [source]);
  return { ok: true, text: `Reading ${sourceNames()[source]} again for ${day}` };
}

async function shorten(asked) {
  const day = checkDay(asked);
  await mustBeOn();
  const entry = (await loadDays())[day];
  if (!entry?.standup) throw failure(409, `there is no standup for ${day} to shorten yet`);
  const full = standupText(overlaid(entry));
  if (!shortOf(entry)) {
    if (!shortening.has(day)) shortening.set(day, shortened(day, entry, full).finally(() => shortening.delete(day)));
    await shortening.get(day);
  }
  const view = await viewSaved(day);
  return { ok: true, text: `Shortened ${plural(lineCount(full), 'line')} to ${plural(lineCount(view.short ?? ''), 'line')}`, ...view };
}

async function shortened(day, entry, full) {
  const profile = await loadProfile();
  const headings = entry.standup.sections.map((s) => s.title);
  const text = checkShort(await askClaude(shortPrompt(full, reviewTotals(overlaid(entry))), shortSystem(profile), SHORT_ASK), headings, profile);
  await update(day, (current) => ({ ...current, short: { from: full, text } }));
}

const lineCount = (text) => text.split('\n').filter((line) => line.startsWith('- ')).length;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function tick({ day, ids, ticked } = {}) {
  checkDay(day);
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS || ids.some((id) => typeof id !== 'string' || id.length > 400)) throw failure(400, 'tick takes the ids of the lines');
  if (typeof ticked !== 'boolean') throw failure(400, 'ticked is true or false');
  await update(day, (entry) => ({ ...entry, ticks: { ...entry.ticks, ...Object.fromEntries(ids.map((id) => [id, ticked])) } }));
  return viewSaved(day);
}

async function tag({ day, id, ticket } = {}) {
  checkDay(day);
  const github = ticketSourceOf(engine?.loadSettings?.() ?? {}).id === 'github';
  const typed = typeof ticket === 'string' ? ticket.trim() : '';
  const key = github ? typed : typed.toUpperCase();
  if (key && !(github ? GITHUB_ISSUE : KEY).test(key)) throw failure(400, `a ticket looks like ${github ? 'acme/web#12' : exampleKey(jiraSettings().defaultProject)}`);
  const entry = (await loadDays())[day];
  const line = entry?.standup?.sections.flatMap((s) => s.groups).flatMap((g) => g.lines).find((l) => l.id === id);
  if (!line) throw failure(404, 'that line is not in the standup any more');
  if (line.tag !== NO_TICKET) throw failure(400, 'only a line with no ticket takes one');
  await update(day, (current) => {
    const tags = { ...current.tags };
    if (key) tags[id] = key;
    else delete tags[id];
    return { ...current, tags };
  });
  return viewSaved(day);
}
