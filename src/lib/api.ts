/*
 * The game's server: one function here for each function in supabase/migrations/, and nothing else talks to it.
 *
 * Needs two settings, in .env.local and on Vercel (both are public, the database checks who is asking):
 *   NEXT_PUBLIC_SUPABASE_URL
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 *
 * Students never sign in: their first call gives this browser an anonymous account, which is how a refresh finds
 * its way back to the same player. Every function throws an ApiError whose message can be shown as it is.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DemoRoom, LockSpec, RunEvent, RunSpec } from "./heist/protocol";

/* ---------- what comes back ---------- */

export interface HeistEvent {
  id: string;
  /** what students type, like 7KQ4 */
  code: string;
  /** 1 = solo, 6 = teams of up to 6 */
  teamSize: number;
  minutes: number;
  createdAt: string;
  /** null while students are joining */
  startedAt: string | null;
  endsAt: string | null;
  /** by the server's clock, since laptop clocks can be wrong; null until it starts, 0 once it is over */
  secondsLeft: number | null;
}

export interface Me {
  id: string;
  name: string;
  teamId: string;
  /** null in a solo event */
  team: string | null;
  /** the crew member they play (lib/crew/roster.ts); null until they pick one */
  character: string | null;
}

export interface Room {
  /** from 1; also the camera: front door, laser hall, elevator, safe */
  number: number;
  name: string;
  brief: string;
  starter: string;
  points: number;
  /** the student's file, like "task1.py" */
  file: string;
  lock: Omit<LockSpec, "secret">;
  sticky: boolean;
  words: string[] | null;
  /** my team has opened it, and no alarm has shut it since */
  opened: boolean;
  /** the player who did */
  openedBy: string | null;
}

/** The team's AlgoBot, once somebody has sent him out of the office. */
export interface TeamRobot {
  /** 1-4 */
  room: number;
  connected: boolean;
  /** goes up with every change */
  version: number;
  /** who did the last thing with him */
  by: string | null;
  byId: string | null;
}

/** The team's alarm: it shuts their locks, and puts AlgoBot back in the first room. */
export interface TeamAlarm {
  /** how often it went off */
  count: number;
  /** who set it off last */
  by: string | null;
}

/** One line of the scoreboard. Before the start, the list of who is in. */
export interface TeamScore {
  rank: number;
  teamId: string;
  /** in a solo event, the player's name */
  name: string;
  players: { id: string; name: string }[];
  points: number;
  /** the numbers of the rooms they opened, also those an alarm has shut again */
  opened: number[];
}

/** Everything a screen shows about an event. */
export interface EventState {
  event: HeistEvent;
  /** I host it */
  host: boolean;
  /** null for a host who isn't playing */
  me: Me | null;
  rooms: Room[];
  /** null: still in the office */
  robot: TeamRobot | null;
  /** null for a host who isn't playing */
  alarm: TeamAlarm | null;
  board: TeamScore[];
}

export interface Run {
  id: string;
  /** the room's rules with this run's fresh codes, for runner.run() */
  spec: RunSpec;
}

export interface RunResult {
  opened: boolean;
  tries: number;
  /** what this run earned the team; 0 if a teammate opened the room first */
  points: number;
  /** the team's, now */
  alarm: TeamAlarm;
}

export interface Program {
  room: number;
  /** the last program they ran there */
  program: string;
  at: string;
  opened: boolean;
  /** null if that run never finished */
  tries: number | null;
  /** how often they pressed Run in this room */
  runs: number;
}

/** refused: the server said no, and says why. offline: no answer, trying again may work. broken: our fault. */
export type ApiErrorKind = "refused" | "offline" | "broken";

export class ApiError extends Error {
  constructor(readonly kind: ApiErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ApiError";
  }
}

/** What to tell the person when a call fails. */
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : BROKEN);

/* ---------- the teacher's account ---------- */

/** An account is a username and a password. Supabase wants an email address, so it gets a made-up one; nothing is ever sent to it. */
const TEACHERS = "@algoctf.vercel.app";
export const USERNAME = /^[a-z0-9_-]{3,24}$/i;

/** Logs in, or makes the account if the username is new. Needs "Confirm email" turned off in Supabase. */
export async function enterTeacher(username: string, password: string): Promise<void> {
  const db = await client(), who = { email: username.toLowerCase() + TEACHERS, password };
  const { error } = await db.auth.signInWithPassword(who);
  if (!error) return;
  // a new username and a wrong password get the same answer: trying to make the account tells them apart
  if (error.code !== "invalid_credentials" && error.code !== "email_not_confirmed") throw authError(error);
  const made = await db.auth.signUp(who);
  if (made.error) throw authError(made.error);
  if (!made.data.session) throw new ApiError("broken", CONFIRM_EMAIL);
}

/** Forgets this browser's account. A student who does this can only get back in with releasePlayer. */
export async function signOut(): Promise<void> {
  await (await client()).auth.signOut({ scope: "local" });
}

/** The logged-in teacher's username, or null (also for students). */
export async function teacher(): Promise<string | null> {
  const { data } = await (await client()).auth.getSession();
  const user = data.session?.user;
  return user && !user.is_anonymous ? user.email?.split("@")[0] ?? null : null;
}

export interface Setup {
  name: string;
  /** RoomSettings[] (lib/heist/settings.ts), as they were saved */
  rooms: unknown;
}

/** The room settings the teacher saved, by name. */
export const mySetups = () => call<Setup[]>("my_setups");

/** Replaces the one with the same name. */
export const saveSetup = (name: string, rooms: unknown) => call<void>("save_setup", { name, rooms });

export const deleteSetup = (name: string) => call<void>("delete_setup", { name });

/* ---------- hosting ---------- */

export interface NewEvent {
  teamSize: number;
  minutes: number;
  /** buildRooms(setup) without the rooms that are off */
  rooms: DemoRoom[];
}

export function createEvent({ teamSize, minutes, rooms }: NewEvent): Promise<HeistEvent> {
  return call("create_event", {
    team_size: teamSize, minutes,
    rooms: rooms.map(({ cam, name, brief, starter, spec }) => ({ number: cam + 1, name, brief, starter, spec, points: 100 * (cam + 1) })),
  }, { retry: false });                            // trying twice could make two events
}

/** Starts the clock. */
export const startEvent = (eventId: string) => call<HeistEvent>("start_event", { event_id: eventId });

export const endEvent = (eventId: string) => call<HeistEvent>("end_event", { event_id: eventId });

/** Newest first. */
export const hostedEvents = () => call<(HeistEvent & { players: number })[]>("hosted_events");

/** Takes a player out of the event: the host can do it to anyone, a player to themselves (to leave). */
export const removePlayer = (playerId: string) => call<void>("remove_player", { player_id: playerId });

/** For a student who has to change laptops: they join again with the same name and carry on. */
export const releasePlayer = (playerId: string) => call<void>("release_player", { player_id: playerId });

/* ---------- joining ---------- */

/** Null for an unknown or finished event. Codes work in any case, with or without spaces. */
export const findEvent = (code: string) => call<HeistEvent | null>("find_event", { code });

/** Who is already in this team, or null if the team is new. */
export const teamMembers = (code: string, team: string) => call<string[] | null>("team_members", { code, team });

export interface EventTeam {
  name: string;
  /** who is already in the team, in joining order */
  players: string[];
}

/** Every team of a team event, full ones too, in the order they were started. Empty for an unknown or ended event. */
export const eventTeams = (code: string) => call<EventTeam[]>("event_teams", { code });

/** `team` is only for team events. Joining again from the same browser gives back the same player. */
export const joinEvent = (code: string, name: string, team: string | null = null) =>
  call<EventState>("join_event", { code, name, team });

export const setCharacter = (eventId: string, character: string) => call<void>("set_character", { event_id: eventId, character });

/* ---------- playing ---------- */

export const eventState = (eventId: string) => call<EventState>("event_state", { event_id: eventId });

/**
 * Keeps an event up to date: calls `onState` now and after every change, until the returned function is called.
 * `onGone` means this browser is no longer in the event (the host removed them). Watch an event once per page.
 */
export function watchEvent(eventId: string, onState: (s: EventState) => void, onGone?: (e: ApiError) => void): () => void {
  let stopped = false, busy = false, again = false;
  let unsubscribe = () => {};

  async function refresh() {
    if (busy) { again = true; return; }            // one at a time; a change meanwhile means once more
    busy = true;
    do {
      again = false;
      try {
        const state = await eventState(eventId);
        if (!stopped) onState(state);
      } catch (e) {
        if (!stopped && e instanceof ApiError && e.kind === "refused") { stop(); onGone?.(e); }
      }                                            // offline: the next refresh catches up
    } while (again && !stopped);
    busy = false;
  }

  function stop() {
    stopped = true;
    clearInterval(poll);
    unsubscribe();
  }

  // for school networks that block websockets, and for changes missed while offline
  const poll = setInterval(refresh, 20_000);
  void refresh();
  void (async () => {
    const db = await client();
    await signedIn(db);
    await db.realtime.setAuth();
    if (stopped) return;
    const channel = db.channel(`event:${eventId}`, { config: { private: true } })
      .on("broadcast", { event: "changed" }, () => void refresh())
      .subscribe(status => { if (status === "SUBSCRIBED") void refresh(); });
    unsubscribe = () => void db.removeChannel(channel);
  })().catch(() => {});                            // the poll still works

  return stop;
}

/** Press Run: saves the program and makes fresh codes. Hand `spec` to runner.run(), then call finishRun. */
export const startRun = (eventId: string, room: number, program: string) =>
  call<Run>("start_run", { event_id: eventId, room, program });

/** The program ended (however it ended): the server goes over its guesses and decides if the room is open, or if the alarm goes off. */
export const finishRun = (run: Run, events: readonly RunEvent[]) =>
  call<RunResult>("finish_run", { run_id: run.id, guesses: events.flatMap(e => (e.k === "check" ? [e.guess] : [])), alarm: events.some(e => e.k === "alarm") });

/** What my program did with AlgoBot: the room he is in now (1-4), and whether he is connected to its lock. Not if the alarm shut the way there meanwhile. */
export const robotDid = (eventId: string, room: number, connected: boolean) =>
  call<TeamRobot | null>("robot_did", { event_id: eventId, room, connected });

/** Stand in line for AlgoBot (again every few seconds, or the place is lost), or leave it. Nobody `ahead`: it is my turn. */
export const robotTurn = (eventId: string, want: boolean) =>
  call<{ ahead: string[]; robot: TeamRobot | null }>("robot_turn", { event_id: eventId, want });

/** A player's last program in each room: their own (after changing laptops), or anyone's for the host. */
export const playerPrograms = (playerId: string) => call<Program[]>("player_programs", { player_id: playerId });

/* ---------- the team's channel ---------- */

export interface TeamChannel {
  /** To every teammate's browser, if it is there. Lost while offline. */
  send(event: string, payload: object): void;
  readonly up: boolean;
  close(): void;
}

/** Listen to the team: `on` gets what teammates send, and the server's own "robot", "turn" and "alarm" (8___robots_table.sql, 9___turns_table.sql, 3___teams_table.sql). */
export function teamChannel(teamId: string, on: (event: string, payload: Record<string, unknown>) => void, onUp?: (up: boolean) => void): TeamChannel {
  let up = false, closed = false, send: TeamChannel["send"] = () => {}, leave = () => {};
  void (async () => {
    const db = await client();
    await signedIn(db);
    await db.realtime.setAuth();
    if (closed) return;
    const channel = db.channel(`team:${teamId}`, { config: { private: true, broadcast: { self: false } } })
      .on("broadcast", { event: "*" }, m => on(m.event, m.payload ?? {}))
      .subscribe(status => { up = status === "SUBSCRIBED"; if (!closed) onUp?.(up); });
    send = (event, payload) => { if (up) void channel.send({ type: "broadcast", event, payload }); };
    leave = () => void db.removeChannel(channel);
  })().catch(() => {});                            // no channel: the event's poll still brings the robot and the doors
  return { send: (event, payload) => send(event, payload), get up() { return up; }, close() { closed = true; up = false; leave(); } };
}

/* ---------- the connection ---------- */

const OFFLINE = "No connection. Check the wifi and try again.";
const BROKEN = "Something went wrong. Try again.";
const CONFIRM_EMAIL = "Turn off \"Confirm email\" in Supabase (Authentication > Sign In / Providers > Email).";
const TIMEOUT_MS = 10_000;
/** waits before the second and third attempts */
const RETRY_MS = [500, 1500];

let connection: Promise<SupabaseClient> | null = null;

/** supabase-js loads on the first call, so pages don't wait for it. */
function client(): Promise<SupabaseClient> {
  return connection ??= connect().catch(e => { connection = null; throw e; });
}

async function connect(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new ApiError("broken", "The game server isn't set up yet (see lib/api.ts).");
  const { createClient } = await import("@supabase/supabase-js").catch(cause => { throw new ApiError("offline", OFFLINE, { cause }); });
  return createClient(url, key);
}

let signingIn: Promise<void> | null = null;

/** Makes sure this browser has an account: the teacher's, or an anonymous one made on the spot. */
async function signedIn(db: SupabaseClient): Promise<void> {
  const { data, error } = await db.auth.getSession();
  if (data.session) return;
  // couldn't renew it because we're offline: a new account now would lose the player
  if (error && isOffline(error)) throw authError(error);
  signingIn ??= db.auth.signInAnonymously()
    .then(({ error }) => { if (error) throw authError(error); })
    .finally(() => { signingIn = null; });
  await signingIn;
}

async function call<T>(name: string, args: object = {}, { retry = true } = {}): Promise<T> {
  const db = await client();
  await signedIn(db);
  for (let attempt = 0; ; attempt++) {
    const { data, error, status } = await db.rpc(name, args).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (!error) return data as T;
    if (error.code === "P0001") throw new ApiError("refused", error.message);   // a `raise exception` in the SQL
    if (error.code === "PGRST202") throw new ApiError("broken", "Supabase is missing " + name + ": run the newest file of supabase/migrations there.", { cause: error });
    const offline = status === 0 || status >= 502;
    if (!offline) throw new ApiError("broken", BROKEN, { cause: error });
    if (!retry || attempt >= RETRY_MS.length) throw new ApiError("offline", OFFLINE, { cause: error });
    await new Promise(r => setTimeout(r, RETRY_MS[attempt]));
  }
}

const isOffline = (e: { name: string }) => e.name === "AuthRetryableFetchError";

function authError(e: { name: string; code?: string }): ApiError {
  if (isOffline(e)) return new ApiError("offline", OFFLINE, { cause: e });
  switch (e.code) {
    case "user_already_exists": return new ApiError("refused", "Wrong password for that username. If it isn't yours, pick another one.");
    case "weak_password": return new ApiError("refused", "Use a longer password.");
    case "email_not_confirmed":
    case "email_address_not_authorized":
    case "over_email_send_rate_limit": return new ApiError("broken", CONFIRM_EMAIL, { cause: e });
    case "over_request_rate_limit": return new ApiError("refused", "Too many people joined from this network. Wait a bit, or ask your teacher.");
    case "anonymous_provider_disabled": return new ApiError("broken", "Anonymous sign-ins are turned off in Supabase.", { cause: e });
    default: return new ApiError("broken", BROKEN, { cause: e });
  }
}
