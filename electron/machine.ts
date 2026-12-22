// The built-in machine client: the same `mercurius-connect` binary as by hand (no second implementation of the
// protocol), run by the main process as a visible child with its own key folder. The person connects this computer
// with one button, sees what the agent does here, pauses it or switches it off; the policy of the machine is changed
// only by the person, in the window, after a dialog of the main process.
// spec: brief/client-app.md#доступ-агента-к-устройству-из-клиента (main repository)
// spec: brief/connections.md#рабочий-каталог-машины (main repository)
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { replaceFile } from './disk.js';
import { join } from 'node:path';
import type { MachineChange, MachineEvent, MachinePolicy, MachineView } from '../src/shared/bridge.js';

/** the journal of this run the window shows */
export const MAX_JOURNAL = 300;
const MAX_LINE = 64 * 1024;
/** pauses before starting again after the child ended by itself */
const BACKOFF = [1000, 2000, 5000, 15000, 30000, 60000];
/** how long a soft stop may take before the child is ended */
const STOP_WAIT = 5000;
/** the strip of the screen stays this long after the last action of the agent: the client never says it is done */
const SCREEN_QUIET = 10000;
/** how long the mark of a command or a file stays after the last one ended: a short one is seen too */
const WORK_QUIET = 3000;

export type Spawner = (file: string, args: string[], env: Record<string, string>) => ChildProcessWithoutNullStreams;

/** What people the agent allows may see and hear of this computer live, apart from the agent itself. */
export type Live = { watch: boolean; listen: boolean; system: boolean };
/** What the strip over the screen tells: it hides by itself a few seconds later. */
export type StripNotice = { by: 'agent'; screen: boolean; sound: boolean } | { by: 'person'; name: string; screen: boolean; sound: boolean };

/** What the main process keeps of the machine besides the policy (the folder of the client has the key). */
export type MachineSettings = { enabled: boolean; screen: boolean; audio: boolean; skills: boolean; mcp: boolean; dir: string | null } & Live;
// spec: brief/connections.md#экран-и-ввод (main repository) — the screen and the microphone are shared by default
//       (decision of the owner of the project); the dialog of joining names both, and the person switches them off
// spec: brief/skills-mcp.md#согласие-и-проверка (main repository) — the skills of the folders too: the switch is the
//       consent, on unless the person turns it off
// spec: brief/connections.md#живой-экран-и-звук (main repository) — the live screen and sound for people are switches of
//       their own, on by default as well
export const DEFAULT_MACHINE: MachineSettings = { enabled: false, screen: true, audio: true, skills: true, mcp: true, dir: null, watch: true, listen: true, system: true };

const SHELLS = ['bash', 'cmd', 'powershell'] as const;
const PROJECT = /^[0-9]{1,18}$/;
const DIRECTION = /^[A-Za-z0-9.:*[\]/_-]{1,260}:([0-9]{1,5}|\*)$/;

/** The policy as the client reads it, checked: only known fields, strings of sane length. */
export function policyOf(v: unknown): MachinePolicy {
  const o = typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {};
  const list = (x: unknown, ok: (s: string) => boolean): string[] =>
    (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && s.length <= 1024 && ok(s)).slice(0, 100) : []);
  const projects: Record<string, string> = {};
  if (typeof o.projects === 'object' && o.projects !== null && !Array.isArray(o.projects)) {
    for (const [k, p] of Object.entries(o.projects as Record<string, unknown>).slice(0, 100)) {
      if (PROJECT.test(k) && typeof p === 'string' && p.length <= 1024) {
        projects[k] = p;
      }
    }
  }
  return {
    shells: list(o.shells, s => (SHELLS as readonly string[]).includes(s)),
    cwd: list(o.cwd, () => true),
    files: list(o.files, () => true),
    network: list(o.network, s => DIRECTION.test(s)),
    projects,
  };
}

/** Writes only the fields of the client; an empty list is left out (empty means "as by default" to the client). */
export function policyFile(p: MachinePolicy): string {
  const out: Record<string, unknown> = {};
  for (const k of ['shells', 'cwd', 'files', 'network'] as const) {
    if (p[k].length > 0) {
      out[k] = p[k];
    }
  }
  if (Object.keys(p.projects).length > 0) {
    out.projects = p.projects;
  }
  return JSON.stringify(out, null, 2);
}

const OPEN: Live = { watch: true, listen: true, system: true };

/** Whether the change gives the agent more than before: then the person confirms it in a dialog first. */
export function widens(before: MachinePolicy, after: MachinePolicy, screenBefore: boolean, screenAfter: boolean, audioBefore = false, audioAfter = false, skillsBefore = true, skillsAfter = true, mcpBefore = true, mcpAfter = true, liveBefore: Live = OPEN, liveAfter: Live = OPEN): boolean {
  const added = (a: string[], b: string[]): boolean => b.some(x => !a.includes(x));
  // an empty list of shells or folders means "all" to the client: becoming empty widens
  const emptied = (a: string[], b: string[]): boolean => a.length > 0 && b.length === 0;
  return added(before.network, after.network)
    || added(before.files, after.files) || emptied(before.files, after.files)
    || added(before.shells, after.shells) || emptied(before.shells, after.shells)
    || added(before.cwd, after.cwd) || emptied(before.cwd, after.cwd)
    || Object.entries(after.projects).some(([k, p]) => before.projects[k] !== p)
    || (!screenBefore && screenAfter)
    // spec: brief/connections.md#звук-с-машины (main repository) — the microphone hears the people near the computer
    || (!audioBefore && audioAfter)
    || (!skillsBefore && skillsAfter)
    // spec: brief/skills-mcp.md#согласие-и-что-видит-сервер (main repository) — the MCP entries run programs here
    || (!mcpBefore && mcpAfter)
    || (!liveBefore.watch && liveAfter.watch) || (!liveBefore.listen && liveAfter.listen) || (!liveBefore.system && liveAfter.system);
}

/** One event line of the client; null — not an event of its form. */
export function eventOf(line: string): MachineEvent | null {
  if (line.length > MAX_LINE) {
    return null;
  }
  try {
    const v: unknown = JSON.parse(line);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      return null;
    }
    const o = v as Record<string, unknown>;
    if (typeof o.event !== 'string' || !/^[a-z]{1,20}$/.test(o.event)) {
      return null;
    }
    // only plain values are kept: what the window shows is text
    const fields: Record<string, string | number | boolean | null> = {};
    for (const [k, x] of Object.entries(o)) {
      if (/^[a-z]{1,20}$/i.test(k) && (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean' || x === null)) {
        fields[k] = typeof x === 'string' ? x.slice(0, 2000) : x;
      }
    }
    return { event: o.event, at: typeof o.at === 'string' ? o.at.slice(0, 40) : new Date().toISOString(), fields };
  } catch {
    return null;
  }
}

export interface MachineHost {
  /** the binary of this system; null — not bundled */
  binary: string | null;
  /** the folder of the key, the policy and the journal of the built-in client */
  home: string;
  /** the folder of work until the person chooses another */
  defaultDir: string;
  spawn: Spawner;
  /** the state changed: the window and the tray follow */
  changed(view: MachineView): void;
  /** something of this computer starts going out, or a person stopped looking (nothing is on) */
  strip(notice: StripNotice): void;
  /** the live screen and sound came with an update of the app: the person of a joined computer hears of them once */
  liveIsNew(): void;
  later(ms: number, fn: () => void): () => void;
}

/** The built-in machine client of this computer. */
export class Machine {
  private child: ChildProcessWithoutNullStreams | null = null;
  private settings: MachineSettings = { ...DEFAULT_MACHINE };
  private policy: MachinePolicy = policyOf({});
  private state: MachineView['state'] = 'off';
  private paused = false;
  private screenActive = false;
  /** the last action on the screen: only its quiet while takes the strip away */
  private screenTurn = 0;
  private audioActive = false;
  private working = false;
  /** the commands going on, by their number */
  private commands = new Set<unknown>();
  /** the last command or file: only its quiet while takes the mark away */
  private workTurn = 0;
  /** the live views now, by the number the client gave them */
  private views = new Map<number, { kind: 'screen' | 'sound'; viewer: string }>();
  private device: MachineView['device'] = null;
  private journal: MachineEvent[] = [];
  private failures = 0;
  private cancelRestart: (() => void) | null = null;
  /** the person or the agent ended the link: it is not started again by itself */
  private ended = true;

  constructor(private readonly host: MachineHost) {}

  private settingsFile(): string {
    return join(this.host.home, 'desktop.json');
  }

  private policyPath(): string {
    return join(this.host.home, 'policy.json');
  }

  /** Whether this computer joined before (the client keeps its key in its folder). */
  joined(): boolean {
    return existsSync(join(this.host.home, 'device.key'));
  }

  async load(): Promise<void> {
    try {
      const v = JSON.parse(await readFile(this.settingsFile(), 'utf8')) as Record<string, unknown>;
      this.settings = {
        enabled: v.enabled === true,
        // a choice the person made stays; a setting never made takes the default
        screen: typeof v.screen === 'boolean' ? v.screen : DEFAULT_MACHINE.screen,
        audio: typeof v.audio === 'boolean' ? v.audio : DEFAULT_MACHINE.audio,
        skills: typeof v.skills === 'boolean' ? v.skills : DEFAULT_MACHINE.skills,
        mcp: typeof v.mcp === 'boolean' ? v.mcp : DEFAULT_MACHINE.mcp,
        dir: typeof v.dir === 'string' && v.dir.length <= 1024 ? v.dir : null,
        watch: typeof v.watch === 'boolean' ? v.watch : DEFAULT_MACHINE.watch,
        listen: typeof v.listen === 'boolean' ? v.listen : DEFAULT_MACHINE.listen,
        system: typeof v.system === 'boolean' ? v.system : DEFAULT_MACHINE.system,
      };
      if (typeof v.watch !== 'boolean' && this.joined()) {
        await this.saveSettings().catch(() => undefined);
        this.host.liveIsNew();
      }
    } catch {
      this.settings = { ...DEFAULT_MACHINE };
    }
    try {
      this.policy = policyOf(JSON.parse(await readFile(this.policyPath(), 'utf8')));
    } catch {
      this.policy = policyOf({});
    }
  }

  view(): MachineView {
    return {
      available: this.host.binary !== null,
      joined: this.joined(),
      enabled: this.settings.enabled,
      state: this.state,
      paused: this.paused,
      screen: this.settings.screen,
      screenActive: this.screenActive,
      working: this.working,
      audio: this.settings.audio,
      audioActive: this.audioActive,
      skills: this.settings.skills,
      mcp: this.settings.mcp,
      ...this.live(),
      watching: { screen: this.viewers('screen'), sound: this.viewers('sound') },
      dir: this.settings.dir ?? this.host.defaultDir,
      device: this.device,
      policy: this.policy,
      journal: this.journal.slice(-100),
    };
  }

  /** What people may see and hear live here. */
  live(): Live {
    return { watch: this.settings.watch, listen: this.settings.listen, system: this.settings.system };
  }

  private viewers(kind: 'screen' | 'sound'): string[] {
    return [...new Set([...this.views.values()].filter(v => v.kind === kind).map(v => v.viewer))];
  }

  private emit(): void {
    this.host.changed(this.view());
  }

  /** writes of the files of the client one after another: they share a temporary name */
  private disk: Promise<unknown> = Promise.resolve();
  private onDisk(fn: () => Promise<void>): Promise<void> {
    const run = this.disk.then(fn, fn);
    this.disk = run.catch(() => undefined);
    return run;
  }

  private saveSettings(): Promise<void> {
    return this.onDisk(async () => {
      await mkdir(this.host.home, { recursive: true, mode: 0o700 });
      await writeFile(this.settingsFile() + '.tmp', JSON.stringify(this.settings), { mode: 0o600 });
      await replaceFile(this.settingsFile() + '.tmp', this.settingsFile());
    });
  }

  /** The arguments of the client: its own folder, events for this program, the folder of work, the screen, the microphone. */
  private args(command: 'join' | 'run', extra: string[]): string[] {
    return [
      '--home', this.host.home, '--events', command,
      '--dir', this.settings.dir ?? this.host.defaultDir,
      ...(this.settings.screen ? ['--screen'] : []),
      ...(this.settings.audio ? ['--audio'] : []),
      ...(this.settings.watch ? ['--watch'] : []),
      ...(this.settings.listen ? ['--listen'] : []),
      ...(this.settings.system ? ['--audio-system'] : []),
      ...(this.settings.skills ? [] : ['--no-skills']),
      ...(this.settings.mcp ? [] : ['--no-mcp']),
      ...extra,
    ];
  }

  private start(command: 'join' | 'run', extra: string[] = [], env: Record<string, string> = {}): void {
    if (this.host.binary === null || this.child !== null) {
      return;
    }
    this.cancelRestart?.();
    this.cancelRestart = null;
    this.ended = false;
    this.state = 'connecting';
    const child = this.host.spawn(this.host.binary, this.args(command, extra), env);
    this.child = child;
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let at: number;
      while ((at = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        const e = eventOf(line);
        if (e !== null) {
          this.take(e);
        }
      }
      if (buffer.length > MAX_LINE) {
        buffer = '';
      }
    });
    // the text for a human: kept in the journal as notes, not parsed
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', () => undefined);
    child.on('exit', (code) => {
      if (this.child !== child) {
        return;
      }
      this.child = null;
      this.screenActive = false;
      this.audioActive = false;
      this.working = false;
      this.commands.clear();
      this.views.clear();
      this.paused = false;
      if (this.ended || this.state === 'refused') {
        this.state = this.state === 'refused' ? 'refused' : 'off';
        this.emit();
        return;
      }
      // it ended by itself: started again after a pause that grows
      this.state = 'offline';
      this.note('error', { message: `the machine client stopped (${String(code)}); starting again` });
      const wait = BACKOFF[Math.min(this.failures, BACKOFF.length - 1)]!;
      this.failures += 1;
      this.cancelRestart = this.host.later(wait, () => {
        this.cancelRestart = null;
        if (this.settings.enabled && this.joined()) {
          this.start('run');
        }
      });
      this.emit();
    });
    this.emit();
  }

  private note(event: string, fields: MachineEvent['fields']): void {
    this.take({ event, at: new Date().toISOString(), fields });
  }

  /** An event of the client: the state, the journal, the screen in use. */
  private take(e: MachineEvent): void {
    this.journal.push(e);
    if (this.journal.length > MAX_JOURNAL) {
      this.journal.splice(0, this.journal.length - MAX_JOURNAL);
    }
    const f = e.fields;
    if (e.event === 'state' && typeof f.state === 'string') {
      const s = f.state;
      if (s === 'online' || s === 'pending' || s === 'offline' || s === 'connecting' || s === 'refused') {
        this.state = s;
      } else if (s === 'stopped') {
        this.state = 'off';
      }
      if (s === 'online') {
        this.failures = 0;
      }
      if (s === 'refused') {
        // revoked or refused by the agent: not started again by itself
        this.ended = true;
        this.settings = { ...this.settings, enabled: false };
        void this.saveSettings().catch(() => undefined);
      }
    } else if (e.event === 'ready') {
      this.device = { id: Number(/^[a-z]?([1-9]\d{0,9})$/.exec(String(f.device))?.[1] ?? 0) || null, name: typeof f.name === 'string' ? f.name : '', fingerprint: typeof f.fingerprint === 'string' ? f.fingerprint : '' };
      this.state = f.status === 'pending' ? 'pending' : 'online';
    } else if (e.event === 'paused') {
      this.paused = f.paused === true;
    } else if (e.event === 'screen') {
      const was = this.screenActive;
      this.screenActive = f.phase !== 'stop';
      if (this.screenActive && !was) {
        this.host.strip({ by: 'agent', screen: true, sound: false });
      }
      const turn = ++this.screenTurn;
      if (this.screenActive) {
        this.host.later(SCREEN_QUIET, () => {
          if (turn === this.screenTurn && this.screenActive) {
            this.screenActive = false;
            this.emit();
          }
        });
      }
    } else if (e.event === 'audio') {
      this.audioActive = f.phase === 'start';
      if (this.audioActive) {
        this.host.strip({ by: 'agent', screen: false, sound: true });
      }
    } else if (e.event === 'watch') {
      this.takeView(f);
    } else if (e.event === 'exec' || e.event === 'file') {
      this.takeWork(e.event, f);
    }
    this.emit();
  }

  /** A command began or ended, a file was read or written: the mark in the tray while it goes on and a moment after. */
  private takeWork(event: string, f: MachineEvent['fields']): void {
    if (event === 'exec') {
      if (f.phase === 'start') {
        this.commands.add(f.id);
      } else {
        this.commands.delete(f.id);
      }
    }
    this.working = true;
    const turn = ++this.workTurn;
    if (this.commands.size === 0) {
      this.host.later(WORK_QUIET, () => {
        if (turn === this.workTurn && this.working) {
          this.working = false;
          this.emit();
        }
      });
    }
  }

  /** A live view began or ended: who it is, and what they see and hear now. */
  private takeView(f: MachineEvent['fields']): void {
    if (f.phase === 'off') {
      this.views.clear();
      return;
    }
    if (typeof f.id !== 'number') {
      return;
    }
    const known = this.views.get(f.id);
    if (f.phase === 'end') {
      this.views.delete(f.id);
    } else if (f.phase === 'start' && known === undefined) {
      this.views.set(f.id, { kind: f.kind === 'audio' ? 'sound' : 'screen', viewer: typeof f.viewer === 'string' ? f.viewer.slice(0, 64) : '?' });
    } else {
      return;
    }
    const name = known?.viewer ?? this.views.get(f.id)?.viewer ?? '?';
    this.host.strip({ by: 'person', name, screen: this.viewers('screen').includes(name), sound: this.viewers('sound').includes(name) });
  }

  private write(command: 'quit' | 'pause' | 'resume' | 'reload' | 'screen-off' | 'audio-off' | 'watch-off'): void {
    this.child?.stdin.write(command + '\n');
  }

  /** Joins with a code the agent gave for this computer; the person confirmed it in the dialog of the main process. */
  async join(server: string, serverKey: string, code: string): Promise<void> {
    await this.stop(false);
    // a new key for a new join: the client makes it in its folder
    await rm(join(this.host.home, 'device.key'), { force: true });
    this.settings = { ...this.settings, enabled: true };
    await this.saveSettings();
    this.failures = 0;
    this.start('join', ['--yes', '--server', server, '--server-key', serverKey], { MERCURIUS_CONNECT_CODE: code });
  }

  /** Starts the client when it was on before (at the start of the app). */
  resume(): void {
    if (this.settings.enabled && this.joined()) {
      this.start('run');
    }
  }

  async setEnabled(on: boolean): Promise<void> {
    this.settings = { ...this.settings, enabled: on };
    await this.saveSettings();
    if (on) {
      this.resume();
    } else {
      await this.stop(false);
    }
  }

  pause(on: boolean): void {
    this.write(on ? 'pause' : 'resume');
  }

  screenOff(): void {
    this.write('screen-off');
  }

  audioOff(): void {
    this.write('audio-off');
  }

  /** Ends every live view and shows nothing more until the person turns the switches on again. */
  async watchOff(): Promise<void> {
    this.write('watch-off');
    this.settings = { ...this.settings, watch: false, listen: false, system: false };
    this.emit();
    await this.saveSettings();
  }

  /** Stops the child: softly (quit), then by force; `keepEnabled` — it starts again at the next start of the app. */
  async stop(keepEnabled = true): Promise<void> {
    this.ended = true;
    this.cancelRestart?.();
    this.cancelRestart = null;
    if (!keepEnabled && this.settings.enabled) {
      this.settings = { ...this.settings, enabled: false };
      await this.saveSettings().catch(() => undefined);
    }
    const child = this.child;
    if (child === null) {
      this.state = 'off';
      this.emit();
      return;
    }
    await new Promise<void>((resolve) => {
      const done = (): void => resolve();
      child.once('exit', done);
      this.write('quit');
      this.host.later(STOP_WAIT, () => {
        if (this.child === child) {
          child.kill();
        }
        resolve();
      });
    });
  }

  /** Forgets this computer: the client stops and its key and policy go (the agent keeps it until it is revoked there). */
  async forget(): Promise<void> {
    await this.stop(false);
    await this.onDisk(() => rm(this.host.home, { recursive: true, force: true }));
    this.settings = { ...DEFAULT_MACHINE };
    this.policy = policyOf({});
    this.device = null;
    this.state = 'off';
    this.emit();
  }

  currentPolicy(): MachinePolicy {
    return this.policy;
  }

  screenOn(): boolean {
    return this.settings.screen;
  }

  audioOn(): boolean {
    return this.settings.audio;
  }

  skillsOn(): boolean {
    return this.settings.skills;
  }

  mcpOn(): boolean {
    return this.settings.mcp;
  }

  /**
   * Writes a policy the person chose (the caller asked for confirmation when it widens) and makes the client read it:
   * `reload` for the policy, a restart for the screen, the microphone and the folder of work (they are flags of the
   * client).
   */
  async apply(policy: MachinePolicy, screen: boolean, dir: string | null, audio = this.settings.audio, skills = this.settings.skills, mcp = this.settings.mcp, live: Live = this.live()): Promise<void> {
    const restart = screen !== this.settings.screen || audio !== this.settings.audio || skills !== this.settings.skills || mcp !== this.settings.mcp || dir !== this.settings.dir
      || live.watch !== this.settings.watch || live.listen !== this.settings.listen || live.system !== this.settings.system;
    this.policy = policy;
    this.settings = { ...this.settings, screen, audio, skills, mcp, dir, watch: live.watch, listen: live.listen, system: live.system };
    await this.onDisk(async () => {
      await mkdir(this.host.home, { recursive: true, mode: 0o700 });
      await writeFile(this.policyPath() + '.tmp', policyFile(policy), { mode: 0o600 });
      await replaceFile(this.policyPath() + '.tmp', this.policyPath());
    });
    await this.saveSettings();
    if (this.child !== null) {
      if (restart) {
        await this.stop(true);
        this.resume();
      } else {
        this.write('reload');
      }
    }
    this.emit();
  }
}

export type Access = { policy: MachinePolicy; screen: boolean; audio: boolean; skills: boolean; mcp: boolean; dir: string | null } & Live;

/**
 * The access after a change the person asked for; `folder` — the folder chosen in the dialog (for the changes that
 * choose one). null — nothing to change (a bad value, no folder chosen). `what` names the change for the dialog.
 */
export function changed(now: Access, change: MachineChange, folder: string | null): (Access & { what: string }) | null {
  const p = now.policy;
  const with_ = (policy: Partial<MachinePolicy>, what: string): Access & { what: string } => ({ ...now, policy: { ...p, ...policy }, what });
  switch (change.op) {
    case 'addFolder':
      return folder === null || p.files.includes(folder) ? null : with_({ files: [...p.files, folder] }, `files: + ${folder}`);
    case 'removeFolder':
      return p.files.includes(change.path) ? with_({ files: p.files.filter(f => f !== change.path) }, `files: − ${change.path}`) : null;
    case 'shells': {
      const shells = [...new Set(change.shells)].filter(s => (SHELLS as readonly string[]).includes(s));
      return with_({ shells }, `shells: ${shells.length === 0 ? '*' : shells.join(', ')}`);
    }
    case 'addNetwork': {
      const entry = change.entry.trim();
      return DIRECTION.test(entry) && !p.network.includes(entry) ? with_({ network: [...p.network, entry] }, `network: + ${entry}`) : null;
    }
    case 'removeNetwork':
      return p.network.includes(change.entry) ? with_({ network: p.network.filter(n => n !== change.entry) }, `network: − ${change.entry}`) : null;
    case 'screen':
      return { ...now, screen: change.on, what: `screen: ${change.on ? 'on' : 'off'}` };
    case 'audio':
      return { ...now, audio: change.on, what: `microphone: ${change.on ? 'on' : 'off'}` };
    case 'skills':
      return { ...now, skills: change.on, what: `skills of the folders: ${change.on ? 'on' : 'off'}` };
    case 'mcp':
      return { ...now, mcp: change.on, what: `MCP of the folders: ${change.on ? 'on' : 'off'}` };
    case 'watch':
      return { ...now, watch: change.on, what: `screen live for people: ${change.on ? 'on' : 'off'}` };
    case 'listen':
      return { ...now, listen: change.on, what: `microphone live for people: ${change.on ? 'on' : 'off'}` };
    case 'system':
      return { ...now, system: change.on, what: `sound of the system live for people: ${change.on ? 'on' : 'off'}` };
    case 'workDir':
      return folder === null ? null : { ...now, dir: folder, what: `folder of work: ${folder}` };
    case 'projectFolder':
      return folder === null || !PROJECT.test(change.project) ? null
        : with_({ projects: { ...p.projects, [change.project]: folder } }, `project #${change.project} (${change.name.slice(0, 80)}): ${folder}`);
    case 'unbindProject': {
      if (!(change.project in p.projects)) {
        return null;
      }
      const projects = { ...p.projects };
      delete projects[change.project];
      return with_({ projects }, `project ${change.project}: −`);
    }
  }
}
