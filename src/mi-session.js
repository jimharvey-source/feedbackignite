// =====================================================================
// Management Ignition · shared suite session
//
// One signed-in account across app.management-ignition.com and the five
// tool subdomains. The session lives in a cookie scoped to the parent
// domain, so every tool reads it without being handed anything.
//
// Drop this file into src/lib/ in all six repositories. It is front end
// code, bundled by Vite, so there is no CommonJS variant to worry about.
// The ES module split only applies to the api/ serverless files.
// =====================================================================

import { createClient } from '@supabase/supabase-js';

const PARENT_DOMAIN = 'management-ignition.com';
const COOKIE_DOMAIN = '.management-ignition.com';

// Browsers cap a cookie at about 4096 bytes including the name and the
// attributes. Chunk the encoded value well below that.
const CHUNK_SIZE = 3000;
const MAX_CHUNKS = 20;
const CHUNK_MARKER = 'mi-chunks:';

// ---------------------------------------------------------------------
// Where can we write a parent domain cookie
// ---------------------------------------------------------------------

function onSuiteDomain() {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === PARENT_DOMAIN || h.endsWith('.' + PARENT_DOMAIN);
}

// ---------------------------------------------------------------------
// Raw cookie access. Values are written already encoded, so nothing here
// encodes twice.
// ---------------------------------------------------------------------

function writeRaw(name, encodedValue, days = 30) {
  const expires = new Date(Date.now() + days * 86400000).toUTCString();
  const domain = onSuiteDomain() ? `; domain=${COOKIE_DOMAIN}` : '';
  const secure = window.location.protocol === 'https:' ? '; secure' : '';
  document.cookie =
    `${name}=${encodedValue}; expires=${expires}; path=/${domain}${secure}; samesite=lax`;
}

function readRaw(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp('(?:^|;\\s*)' + escaped + '=([^;]*)'));
  return match ? match[1] : null;
}

function eraseRaw(name) {
  const domain = onSuiteDomain() ? `; domain=${COOKIE_DOMAIN}` : '';
  document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
  // Also clear any host-only copy left behind by an earlier version.
  document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

function eraseChunks(key) {
  for (let i = 0; i < MAX_CHUNKS; i++) {
    if (readRaw(`${key}.${i}`) === null) break;
    eraseRaw(`${key}.${i}`);
  }
}

// ---------------------------------------------------------------------
// The storage adapter Supabase will use
// ---------------------------------------------------------------------

export const cookieStorage = {
  getItem(key) {
    const head = readRaw(key);
    if (head === null) return null;

    if (!head.startsWith(CHUNK_MARKER)) {
      try { return decodeURIComponent(head); } catch { return null; }
    }

    const count = parseInt(head.slice(CHUNK_MARKER.length), 10);
    if (!Number.isFinite(count) || count < 1 || count > MAX_CHUNKS) return null;

    let joined = '';
    for (let i = 0; i < count; i++) {
      const part = readRaw(`${key}.${i}`);
      // A missing chunk means a half written session. Treat it as absent
      // rather than handing Supabase a truncated token.
      if (part === null) return null;
      joined += part;
    }
    try { return decodeURIComponent(joined); } catch { return null; }
  },

  setItem(key, value) {
    const encoded = encodeURIComponent(value);
    eraseChunks(key);

    if (encoded.length <= CHUNK_SIZE) {
      writeRaw(key, encoded);
      return;
    }

    const count = Math.ceil(encoded.length / CHUNK_SIZE);
    if (count > MAX_CHUNKS) {
      console.error('Session too large for cookie storage.');
      return;
    }
    for (let i = 0; i < count; i++) {
      writeRaw(`${key}.${i}`, encoded.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
    }
    writeRaw(key, CHUNK_MARKER + count);
  },

  removeItem(key) {
    eraseChunks(key);
    eraseRaw(key);
  },
};

// On localhost and on *.vercel.app a parent domain cookie cannot be set,
// so fall back to local storage. Development keeps working, and the
// shared session only applies where it can.
function pickStorage() {
  if (typeof window === 'undefined') return undefined;
  return onSuiteDomain() ? cookieStorage : window.localStorage;
}

// ---------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------

/**
 * @param {object} opts
 * @param {string} opts.url        Supabase project URL
 * @param {string} opts.anonKey    Supabase anon key
 * @param {string} [opts.schema]   Default Postgres schema. The app layer
 *                                 passes 'app'. The five tools leave this
 *                                 alone so their own public tables keep
 *                                 working, and reach the app schema with
 *                                 client.schema('app') when they need it.
 */
export function createSuiteClient({ url, anonKey, schema }) {
  return createClient(url, anonKey, {
    db: schema ? { schema } : undefined,
    auth: {
      storage: pickStorage(),
      storageKey: 'mi-auth',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
}

// ---------------------------------------------------------------------
// Helpers the tools use
// ---------------------------------------------------------------------

/** The person the app sent us to, if any. */
export function personIdFromUrl() {
  if (typeof window === 'undefined') return null;
  const id = new URLSearchParams(window.location.search).get('mi_person');
  return /^[0-9a-f-]{36}$/i.test(id || '') ? id : null;
}

/** Does this account have the full suite? Reads one function. */
export async function hasSuiteAccess(client) {
  const { data, error } = await client.schema('app').rpc('my_access');
  if (error) return false;
  return Boolean(data);
}

/**
 * Pull the SHARPENED value out of a sharpening-check reply.
 *
 * The original pattern captured to the end of the response. When the model
 * answered with paragraphs rather than a phrase, the whole answer became the
 * goal, task or topic, and then appeared as the document title. A three page
 * headline is what that looks like from the outside.
 *
 * Stop at a blank line or at the next ALL CAPS marker, and refuse anything
 * longer than the field can sensibly hold. A rewrite that long has not
 * sharpened anything, so keep what the manager wrote.
 */
export function parseSharpened(text, fallback = '', maxLength = 700) {
  const match = String(text || '')
    .match(/SHARPENED:\s*([\s\S]+?)(?=\n\s*\n|\n[A-Z][A-Z _]{2,}:|$)/i);
  const value = (match && match[1] ? match[1] : '').trim();
  if (!value || value.length > maxLength) return fallback;
  return value;
}

/** A session handed across from another tool, for the cross-tool chain. */
export function sourceSessionIdFromUrl() {
  if (typeof window === 'undefined') return null;
  const id = new URLSearchParams(window.location.search).get('mi_from');
  return /^[0-9a-f-]{36}$/i.test(id || '') ? id : null;
}

/** Load one saved session, so a tool can start from what another one produced. */
export async function loadSession(client, sessionId) {
  const { session } = await loadSourceSession(client, sessionId);
  return session;
}

// ---------------------------------------------------------------------
// The chain: one tool hands what it decided to the next
//
// Only ids travel on the link, each checked as a UUID, under our own mi_
// names. Never ?code=, which is Supabase's own sign-in parameter.
// ---------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TOOL_URLS = {
  goal: 'https://goal.management-ignition.com',
  delegate: 'https://delegate.management-ignition.com',
  feedback: 'https://feedback.management-ignition.com',
  coach: 'https://coach.management-ignition.com',
  meeting: 'https://meeting.management-ignition.com',
};

/** The thread the last tool handed over, if any. */
export function threadIdFromUrl() {
  if (typeof window === 'undefined') return null;
  const id = new URLSearchParams(window.location.search).get('mi_thread');
  return UUID_RE.test(id || '') ? id : null;
}

/**
 * The address of the next tool, carrying the person, the session it came
 * from and the thread. Throws on an unknown tool or a malformed id, so a
 * broken hand-over fails where it is made, not two screens later.
 */
export function chainUrl(tool, { personId, fromSessionId, threadId } = {}) {
  const base = TOOL_URLS[tool];
  if (!base) throw new Error(`chainUrl: unknown tool "${tool}".`);
  const u = new URL(base);
  const put = (name, value) => {
    if (!value) return;
    if (!UUID_RE.test(value)) throw new Error(`chainUrl: ${name} is not a valid id.`);
    u.searchParams.set(name, value);
  };
  put('mi_person', personId);
  put('mi_from', fromSessionId);
  put('mi_thread', threadId);
  return u.toString();
}

/**
 * Open the next tool in this tab. Called only once the source session is
 * saved and its id is in hand: pass that id, never a value read from state.
 * Same tab, because a new window opened after an await is blocked as a pop-up.
 */
export function openNextTool(tool, ids) {
  window.location.assign(chainUrl(tool, ids));
}

/**
 * Forget the hand-over once the manager starts something new on the same page,
 * so a fresh piece of work is not filed under the last one.
 */
export function clearChainFromUrl() {
  if (typeof window === 'undefined') return;
  const u = new URL(window.location.href);
  ['mi_from', 'mi_thread'].forEach((k) => u.searchParams.delete(k));
  window.history.replaceState(null, '', u.toString());
}

/**
 * Load the session a hand-over came from. Answers { session, error }, so the
 * caller can tell "nothing to load" from "the load failed". A missing session
 * is an error here: the link promised one.
 */
export async function loadSourceSession(client, sessionId) {
  if (!sessionId) return { session: null, error: null };
  const { data, error } = await client
    .schema('app')
    .from('sessions')
    .select('id, tool, title, person_id, thread_id, inputs, outputs, occurred_at')
    .eq('id', sessionId)
    .maybeSingle();
  if (error) {
    console.error('loadSourceSession failed:', error.message);
    return { session: null, error };
  }
  if (!data) {
    console.error('loadSourceSession: no session with that id for this account.', sessionId);
    return { session: null, error: new Error('The session this came from could not be found.') };
  }
  return { session: data, error: null };
}

/**
 * Skill and confidence on the one shared scale: Low, Medium, High.
 * Feedback's old 1 to 5 sessions read as 1 or 2 Low, 3 Medium, 4 or 5 High.
 * Anything else reads as not recorded.
 */
export function toLevel(value) {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n <= 2 ? 'Low' : n === 3 ? 'Medium' : 'High';
  const w = String(value).trim().toLowerCase();
  if (w === 'low' || w === 'medium' || w === 'high') return w[0].toUpperCase() + w.slice(1);
  return '';
}

const SESSION_NOUN = { goal: 'goal', delegate: 'delegation', feedback: 'feedback', coach: 'coaching', meeting: 'meeting' };

/** "From Sarah's goal, 3 November": the line at the top of a tool opened by a hand-over. */
export function fromLine(session, firstName) {
  const noun = SESSION_NOUN[session?.tool] || 'work';
  const when = session?.occurred_at
    ? new Date(session.occurred_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
    : '';
  const whose = firstName ? `${firstName}'s` : 'the';
  return `From ${whose} ${noun}${when ? `, ${when}` : ''}`;
}

/**
 * What one session hands to the next. Every value is the manager's own text,
 * exactly as saved. Nothing here is written by a model.
 */
export function carriedFrom(session) {
  if (!session) return null;
  const i = session.inputs || {};
  const o = session.outputs || {};
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  let subject = '';
  let items = [];
  let level = null;
  if (session.tool === 'goal') {
    subject = text(i.goalTitle);
    items = [
      ['The goal', i.goalTitle],
      ['What it involves', i.goalDescription],
      ['Success looks like', i.successCriteria],
      ['By', i.deadline],
      ['Stretch', i.stretchLevel],
      ['Challenge zone', o.challengeZone && o.challengeZone.zone],
    ];
  } else if (session.tool === 'delegate') {
    subject = text(i.taskTitle);
    level = Number(o.delegationLevel) || null;
    items = [
      ['The task', i.taskTitle],
      ['What was agreed', i.outcomes],
      ['Level agreed', level ? `Level ${level}` : ''],
      ['Check in by', i.deadline],
    ];
  } else if (session.tool === 'feedback') {
    subject = text(i.subject);
    items = [
      ['About', i.subject],
      ['Your feedback notes', i.inputText],
    ];
  } else if (session.tool === 'coach') {
    subject = text(i.coachingTopic);
    items = [
      ['Coaching topic', i.coachingTopic],
      ['Context', i.context],
    ];
  }
  return {
    tool: session.tool,
    noun: SESSION_NOUN[session.tool] || 'work',
    subject,
    level,
    skill: toLevel(i.skillLevel ?? i.skill),
    confidence: toLevel(i.confidenceLevel ?? i.confidence),
    items: items.map(([k, v]) => [k, text(v)]).filter(([, v]) => v),
  };
}

/** The signed-in manager's own name, from their account, so no tool has to ask for it. */
export async function loadManagerName(client, userId) {
  if (!userId) return '';
  const { data, error } = await client
    .schema('app')
    .from('accounts')
    .select('full_name')
    .eq('id', userId)
    .maybeSingle();
  if (error) console.error("The manager's name could not be read:", error.message);
  return (data?.full_name || '').trim();
}

/** Read a person's context so a tool can pre-fill its personal fields. */
export async function loadPerson(client, personId) {
  if (!personId) return null;
  const { data } = await client
    .schema('app')
    .from('people')
    .select('id, first_name, last_name, role_title, motivation, strengths, development_focus, confidence_note')
    .eq('id', personId)
    .maybeSingle();
  return data || null;
}

/**
 * A thread's name: the subject of the session that started it, as the manager
 * wrote it, cut to about eight words. Never written by the model.
 */
export function threadTitleFrom(text, maxWords = 8) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return '';
  const cut = words.slice(0, maxWords).join(' ').replace(/[.,;:!?]+$/, '');
  return words.length > maxWords ? `${cut}…` : cut;
}

/**
 * Save a finished tool run to a person's record, inside its thread.
 *
 * A session handed over from another joins that session's thread. One
 * started from scratch opens a new thread named from its own subject.
 * If the source session cannot be read, nothing is saved: a new thread
 * would quietly split one piece of work in two.
 *
 * @param {object} client
 * @param {object} args
 * @param {'goal'|'delegate'|'feedback'|'coach'|'meeting'} args.tool
 * @param {string}  args.personId
 * @param {string} [args.title]
 * @param {string} [args.threadSubject]    what a new thread is named from; defaults to title
 * @param {string} [args.threadId]         defaults to mi_thread on the link
 * @param {object} [args.inputs]           the form, as it stood
 * @param {object} [args.outputs]          both outputs, plus guide/cadence
 * @param {string} [args.sourceSessionId]  where this came from, for the chain
 */
export async function saveToolSession(client, args) {
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { data: null, error: new Error('Not signed in.') };

  // The session this came from: named by the tool, or carried on the link.
  const sourceSessionId = args.sourceSessionId || sourceSessionIdFromUrl();
  let threadId = null;
  if (sourceSessionId) {
    const { session, error } = await loadSourceSession(client, sourceSessionId);
    if (error) return { data: null, error };
    threadId = session.thread_id || null;
  }
  if (!threadId) threadId = args.threadId || threadIdFromUrl() || null;

  let openedThreadId = null;
  if (!threadId) {
    const title = threadTitleFrom(args.threadSubject || args.title) || 'Untitled piece of work';
    const { data: thread, error: threadError } = await client.schema('app').from('threads').insert({
      account_id: user.id,
      person_id: args.personId || null,
      title,
    }).select('id').maybeSingle();
    if (threadError || !thread) {
      console.error('saveToolSession: the thread was not opened:', threadError?.message);
      return { data: null, error: threadError || new Error('The thread was not opened.') };
    }
    threadId = thread.id;
    openedThreadId = thread.id;
  }

  const result = await client.schema('app').from('sessions').insert({
    account_id: user.id,
    person_id: args.personId || null,
    thread_id: threadId,
    tool: args.tool,
    title: args.title || null,
    inputs: args.inputs || {},
    outputs: args.outputs || {},
    source_session_id: sourceSessionId || null,
  }).select().maybeSingle();

  if (result.error || !result.data) {
    console.error('saveToolSession: the session was not saved:', result.error?.message);
    // Leave no empty thread behind.
    if (openedThreadId) {
      const { error: undoError } = await client.schema('app').from('threads').delete().eq('id', openedThreadId);
      if (undoError) console.error('saveToolSession: an empty thread was left behind:', openedThreadId, undoError.message);
    }
    return { data: null, error: result.error || new Error('The session was not returned.') };
  }
  return result;
}

/** Record something the manager and the person agreed to do. */
export async function saveAction(client, { personId, sessionId, description, dueOn, owner }) {
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { data: null, error: new Error('Not signed in.') };

  return client.schema('app').from('actions').insert({
    account_id: user.id,
    person_id: personId || null,
    session_id: sessionId || null,
    description,
    due_on: dueOn || null,
    owner: owner || 'person',
  }).select().maybeSingle();
}

// ---------------------------------------------------------------------
// The person, when the manager started in a tool rather than from the app
// ---------------------------------------------------------------------

/** Split "Sarah Pearce" into first and last name. Empty when there is no name. */
export function splitName(fullName) {
  const words = String(fullName || '').trim().replace(/\s+/g, ' ').slice(0, 80).split(' ').filter(Boolean);
  if (!words.length) return null;
  return { first_name: words[0], last_name: words.slice(1).join(' ') || null };
}

/**
 * Find someone already on the manager's team with this name.
 * Returns { person } when exactly one active person matches, { person: null } when none
 * or several do (several means we cannot tell which, so we never guess), and
 * { error } when the read itself failed.
 */
export async function findPersonByName(client, fullName) {
  const name = splitName(fullName);
  if (!name) return { person: null };
  const { data, error } = await client
    .schema('app')
    .from('people')
    .select('id, first_name, last_name, role_title, motivation, strengths, development_focus, confidence_note, status')
    .eq('status', 'active')
    .ilike('first_name', name.first_name.replace(/[%_\\]/g, (c) => '\\' + c));
  if (error) return { person: null, error };
  const want = (name.last_name || '').toLowerCase();
  const hits = (data || []).filter((p) => (p.last_name || '').toLowerCase() === want);
  return { person: hits.length === 1 ? hits[0] : null, several: hits.length > 1 };
}

/** Add someone to the manager's team with just their name. The rest is filled in on their record. */
export async function createPerson(client, fullName) {
  const name = splitName(fullName);
  if (!name) return { person: null, error: new Error('There is no name to add.') };
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { person: null, error: new Error('Not signed in.') };
  const { data, error } = await client
    .schema('app')
    .from('people')
    .insert({ account_id: user.id, ...name })
    .select('id, first_name, last_name, role_title, motivation, strengths, development_focus, confidence_note, status')
    .maybeSingle();
  if (error || !data) return { person: null, error: error || new Error('The new person was not returned.') };
  return { person: data };
}

/** The person's record in the app, for the "now on your team" line. */
export function personRecordUrl(personId) {
  return `https://app.management-ignition.com/people/${personId}`;
}
