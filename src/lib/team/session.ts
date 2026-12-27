import {
  ApiError, finishRun, robotDid, robotTurn, startRun, teamChannel, watchEvent,
  type EventState, type Me, type Run, type RunResult, type TeamRobot,
} from "@/lib/api";
import type { RunEvent } from "@/lib/heist/protocol";

/*
 * One player's side of an event while they are on /play. The server decides: which locks are open, where AlgoBot
 * is, whose turn it is with him, the clock and the points. Changes arrive over the team's channel at once, and with
 * the event's own poll (lib/api.ts, watchEvent) when the network blocks that.
 */
export interface Session {
  readonly eventId: string;
  readonly me: Me;
  readonly state: EventState;
  /** when the clock runs out, on performance.now()'s clock; null before the start */
  readonly endsAt: number | null;
  subscribe(cb: () => void): () => void;
  /** a teammate did something with AlgoBot */
  onRobot(cb: (r: TeamRobot) => void): () => void;
  /** a message from a teammate's browser; "up": the channel is there (again) */
  onMessage(cb: (event: string, payload: Record<string, unknown>) => void): () => void;
  send(event: string, payload: object): void;
  /** Seconds one player leaves between two messages about where they walk, so that the whole event stays within the server's limit. */
  readonly every: number;
  /** My program moved AlgoBot (1-4), connected or disconnected him. Sent until it arrives. */
  robot(room: number, connected: boolean): void;
  /**
   * Wait until this program may use AlgoBot's body, and keep him until done(). `free`: it doesn't need him for itself
   * (now), so there is nothing to wait for. `onWait` gets the names ahead whenever they change.
   */
  turn(o: { free: () => boolean; live: () => boolean; onWait: (ahead: string[]) => void }): Promise<void>;
  done(): void;
  start(room: number, program: string): Promise<Run>;
  /** Tell how a run went. Tried again until the server has it. */
  finish(run: Run, events: readonly RunEvent[]): Promise<RunResult>;
  close(): void;
}

/**
 * Supabase's free plan carries 100 messages a second for everybody together, and a message counts again for each
 * teammate who gets it. This many are for walking, even if every player of the event walks at once.
 */
const WALKING = 75;
/** how often a browser says it is still in line; the server drops it after 15 s */
const WAIT_MS = 2500, HOLD_MS = 5000, RETRY_MS = 3000;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const refused = (e: unknown) => e instanceof ApiError && e.kind === "refused";

/** Resolves with the first news from the server, however long the Wi-Fi takes. `onGone`: this browser is not in the event (any more). */
export function openSession(eventId: string, onGone: (e: ApiError) => void): { ready: Promise<Session>; close(): void } {
  let state: EventState | null = null, me: Me | null = null, endsAt: number | null = null, closed = false;
  let seen = 0;                                    // the newest thing we know about AlgoBot
  const changed = new Set<() => void>(), robots = new Set<(r: TeamRobot) => void>();
  const heard = new Set<(event: string, payload: Record<string, unknown>) => void>(), wakers = new Set<() => void>();
  let arrive!: (s: Session) => void;
  const ready = new Promise<Session>(resolve => { arrive = resolve; });
  const wake = () => { for (const w of [...wakers]) w(); };
  /** a while, or until something happened to AlgoBot or the line */
  const nap = (ms: number) => new Promise<void>(resolve => {
    const up = () => { clearTimeout(t); wakers.delete(up); resolve(); }, t = setTimeout(up, ms);
    wakers.add(up);
  });

  function hear(r: TeamRobot | null | undefined) {
    if (!r || r.version <= seen) return;
    seen = r.version;
    if (r.byId !== me?.id) for (const cb of robots) cb(r);
    wake();
  }

  const stop = watchEvent(eventId, s => {
    if (!s.me) return onGone(new ApiError("refused", "You are not in this event."));
    const first = !state;
    state = s;
    me = s.me;
    endsAt = s.event.secondsLeft === null ? null : performance.now() + s.event.secondsLeft * 1000;
    if (first) {
      seen = s.robot?.version ?? 0;                // the page starts from it, there is nothing to replay
      channel = teamChannel(s.me.teamId, (event, payload) => {
        if (event === "robot") hear(payload as unknown as TeamRobot);
        else if (event === "turn") wake();
        else for (const cb of heard) cb(event, payload);
      }, up => { if (up) for (const cb of heard) cb("up", {}); });
      arrive(session);
    } else hear(s.robot);
    for (const cb of changed) cb();
  }, e => { if (!closed) onGone(e); });
  let channel: ReturnType<typeof teamChannel> | null = null;

  /* ---------- what my program did with AlgoBot: only the latest matters ---------- */
  let news: { room: number; connected: boolean } | null = null, telling = false;
  async function tell() {
    if (telling) return;
    telling = true;
    while (news && !closed) {
      const n = news;
      news = null;
      try {
        const r = await robotDid(eventId, n.room, n.connected);
        seen = Math.max(seen, r.version);
      } catch (e) {
        if (refused(e)) break;
        news ??= n;
        await sleep(RETRY_MS);
      }
    }
    telling = false;
  }

  /* ---------- the line ---------- */
  let beat: ReturnType<typeof setInterval> | undefined, inLine = false;
  function done() {
    clearInterval(beat);
    if (!inLine) return;
    inLine = false;
    void told().then(() => { if (!inLine) return robotTurn(eventId, false); }).catch(() => {});
  }
  /** the next one must find him where I left him */
  async function told() { while (telling && !closed) await sleep(50); }

  const session: Session = {
    eventId,
    get me() { return me!; },
    get state() { return state!; },
    get endsAt() { return endsAt; },
    subscribe(cb) { changed.add(cb); return () => { changed.delete(cb); }; },
    onRobot(cb) { robots.add(cb); return () => { robots.delete(cb); }; },
    onMessage(cb) { heard.add(cb); return () => { heard.delete(cb); }; },
    send(event, payload) { channel?.send(event, payload); },
    get every() { return Math.min(5, Math.max(0.4, state!.board.reduce((n, t) => n + t.players.length ** 2, 0) / WALKING)); },
    robot(room, connected) { news = { room, connected }; void tell(); wake(); },
    async turn({ free, live, onWait }) {
      const alone = () => (state!.board.find(t => t.teamId === me!.teamId)?.players.length ?? 1) < 2;
      if (free() || alone()) return;
      let shown = "";
      for (;;) {
        inLine = true;
        const r = await robotTurn(eventId, true);
        if (!live()) return done();
        hear(r.robot);
        if (!r.ahead.length) break;
        if (free()) return done();
        if (shown !== r.ahead.join()) { shown = r.ahead.join(); onWait(r.ahead); }
        await nap(WAIT_MS);
        if (!live() || free()) return done();
      }
      clearInterval(beat);
      beat = setInterval(() => void robotTurn(eventId, true).catch(() => {}), HOLD_MS);
    },
    done,
    start: (room, program) => startRun(eventId, room, program),
    async finish(run, events) {
      for (;;) {
        try { return await finishRun(run, events); } catch (e) {
          if (refused(e) || closed) throw e;
          await sleep(RETRY_MS);
        }
      }
    },
    close() {
      closed = true;
      done();
      stop();
      channel?.close();
      wake();
    },
  };
  return { ready, close: session.close };
}
