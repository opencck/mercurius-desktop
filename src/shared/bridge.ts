// What the renderer may ask of the main process. The key never crosses this bridge; the page gets the texts of
// JSON-RPC of the links the main process dialled, and runs the protocol client over them. Paths on the disk never
// come from the page: the main process asks the person through its own dialogs.
// spec: brief/client-app.md#носители-и-возможности (main repository)

export type AccountView = { server: string; signedIn: boolean; remembered: boolean };

export type SignInResult = { ok: true; remembered: boolean; server: string } | { ok: false; error: 'address' | 'insecure' | 'empty' | 'code' | 'unsafe' };

export type LinkPolicy = { ping: number; pong: number };

/** What happens on a link, with its number. */
export type LinkEvent =
  | { id: number; kind: 'open'; status?: string }
  | { id: number; kind: 'message'; text: string }
  | { id: number; kind: 'ready'; policy: LinkPolicy }
  | { id: number; kind: 'closed'; refused: number | null };

/** The bytes of a picture or a sound of a chat, fetched by the main process with a ticket; null — not one to show. */
export type ImageBytes = { type: string; bytes: Uint8Array } | null;

/** An agent of this computer as the page sees it: never its key. */
export type AgentView = { id: string; title: string; server: string };
export type AgentsView = { items: AgentView[]; current: string | null };

/** Settings of this computer the page shows and changes. */
export type DesktopPrefs = { closeToTray: boolean; autostart: boolean; shortcut: boolean; notifications: boolean; updates: boolean };
/** What this system offers of them; the version of the app and a newer one, if the releases have it. */
export type DesktopPrefsView = DesktopPrefs & {
  available: { tray: boolean; autostart: boolean; shortcut: boolean; notifications: boolean; encrypted: boolean; updates: boolean };
  version: string;
  newer: string | null;
  /** the app installs the newer version itself (otherwise the person opens the page of the release) */
  install: boolean;
  /** the download of the agreed version: its percent, or failed; null — none */
  installing: number | 'failed' | null;
};

/** A notification of the system: the window is not in front. */
export type SystemNotice = { title: string; body: string; chat: string };

export type SaveResult = { saved: true; id: number; name: string } | { saved: false; cancelled: boolean };

/** An answer of an entrance of the sign-in through the bot; status 0 — not asked (refused path or address, no network). */
export type LoginAnswer = { status: number; body: string };

/** The local policy of the built-in machine client, as its `policy.json` says it. */
export type MachinePolicy = { shells: string[]; cwd: string[]; files: string[]; network: string[]; projects: Record<string, string> };
/** An event of the machine client (`--events`): its name, time and plain fields. */
export type MachineEvent = { event: string; at: string; fields: Record<string, string | number | boolean | null> };
/** The built-in machine client as the window shows it. */
export type MachineView = {
  /** the binary of this system is bundled */
  available: boolean;
  /** this computer joined (the client has its key) */
  joined: boolean;
  /** the access is on: the client runs while the app runs */
  enabled: boolean;
  state: 'off' | 'connecting' | 'online' | 'pending' | 'offline' | 'refused';
  paused: boolean;
  /** the agent may see the screen and use the mouse and keyboard */
  screen: boolean;
  /** the agent is using the screen now */
  screenActive: boolean;
  /** the agent runs a command or works with files here now */
  working: boolean;
  /** the agent may record the microphone */
  audio: boolean;
  /** the agent is recording the microphone now */
  audioActive: boolean;
  /** the agent may use the skills in .mercurius/skills of the working folder and of the folders of projects */
  skills: boolean;
  /** the agent may run the MCP entries of .mcp.json of the working folder and of the folders of projects */
  mcp: boolean;
  /** people the agent allows may see the screen, hear the microphone and hear what this computer plays live */
  watch: boolean;
  listen: boolean;
  system: boolean;
  /** who sees the screen and who hears the sound live now */
  watching: { screen: string[]; sound: string[] };
  dir: string | null;
  /** `id` — the number the agent knows this computer by; null — it named none */
  device: { id: number | null; name: string; fingerprint: string } | null;
  policy: MachinePolicy;
  journal: MachineEvent[];
};
/** A change of the access the person asks for in the window; folders are chosen in a dialog of the main process. */
export type MachineChange =
  | { op: 'addFolder' }
  | { op: 'removeFolder'; path: string }
  | { op: 'shells'; shells: string[] }
  | { op: 'addNetwork'; entry: string }
  | { op: 'removeNetwork'; entry: string }
  | { op: 'screen'; on: boolean }
  | { op: 'audio'; on: boolean }
  | { op: 'skills'; on: boolean }
  | { op: 'mcp'; on: boolean }
  | { op: 'watch' | 'listen' | 'system'; on: boolean }
  | { op: 'workDir' }
  | { op: 'projectFolder'; project: string; name: string }
  | { op: 'unbindProject'; project: string };

export interface Bridge {
  account(): Promise<AccountView>;
  /** signs in with the `mdc1.` line of the server */
  signIn(line: string): Promise<SignInResult>;
  /** forgets the agent shown now on this computer: its key and what was kept of its chats */
  signOut(): Promise<void>;
  /** dials the agent of the account; 0 — there is no account */
  openLink(): Promise<number>;
  send(id: number, text: string): void;
  closeLink(id: number): void;
  onLink(fn: (event: LinkEvent) => void): () => void;
  /** a ticket path of the agent (`/api/app/files/<token>`) */
  /** `text` — bytes of any type, small: the page shows them as text only */
  image(path: string, want?: 'media' | 'text'): Promise<ImageBytes>;
  /** sends the bytes of an upload to its ticket path; true — the agent took them */
  upload(path: string, bytes: Uint8Array): Promise<boolean>;
  /** sends a file of the disk of any size, read as it goes; null — the file is not on the disk */
  uploadFile(path: string, file: File, sent: (bytes: number) => void): { done: Promise<boolean>; stop: () => void } | null;

  // several agents (В9)
  agents(): Promise<AgentsView>;
  /** shows another agent: its link replaces the one now */
  selectAgent(id: string): Promise<boolean>;
  /** the sign-in screen for one more agent; the others stay */
  addAgent(): Promise<void>;
  forgetAgent(id: string): Promise<void>;
  /** the person chose another agent outside the page (the menu of the tray): the page ends its session and selects it */
  onSelectAgent(fn: (id: string) => void): () => void;

  // the sign-in through the bot
  /** a new device key for the agent at this address, kept in the main process; its public half */
  newKey(server: string): Promise<{ publicPem: string } | { error: 'address' | 'insecure' | 'empty' | 'unsafe' }>;
  loginFetch(server: string, path: string, body: string | null): Promise<LoginAnswer>;
  /** the code the bot gave: the device with the key of newKey enters */
  enrollBot(server: string, code: string, serverKey: string): Promise<SignInResult>;

  // the system (В12)
  prefs(): Promise<DesktopPrefsView>;
  /** opens the page of the newer release in the browser of the system (the person installs it) */
  openRelease(): void;
  /** asks the person and installs the newer version where the app can; elsewhere opens its page */
  installRelease(): void;
  /** the settings or the state of an update changed */
  onPrefs(fn: (view: DesktopPrefsView) => void): () => void;
  setPref(key: keyof DesktopPrefs, value: boolean): Promise<DesktopPrefsView>;
  notify(notice: SystemNotice): void;
  /** how many messages are unread, for the icon of the app */
  unread(count: number): void;
  /** the person clicked a notification: the chat to open */
  onOpenChat(fn: (chat: string) => void): () => void;
  saveFile(path: string, name: string): Promise<SaveResult>;
  showSaved(id: number): void;

  // the local dictation: the companion of this computer (spec: brief/client-app.md#локальная-диктовка)
  localDictationModels(): Promise<{ id: string; title: string; traits: string[] }[]>;
  /** starts a dictation of the model; false — the companion did not come up */
  localDictationOpen(model: string): Promise<boolean>;
  /** 16 kHz 16-bit mono in base64, up to two seconds; the text so far, null — no dictation */
  localDictationSend(pcm: string): Promise<string | null>;
  /** the whole text, null — none */
  localDictationClose(): Promise<string | null>;
  localDictationCancel(): void;
  /** the companion fell for good or came back: the models are read again */
  onLocalDictationModels(fn: () => void): () => void;

  // the access of the agent to this computer (the built-in machine client)
  machine(): Promise<MachineView>;
  onMachine(fn: (view: MachineView) => void): () => void;
  /** the system and the processor in the words of the machine client (`windows`, `amd64`) */
  machinePlatform(): Promise<{ os: string; arch: string }>;
  /** joins with a code of the agent after the person confirmed it in a dialog of the main process; false — not joined */
  machineJoin(server: string, serverKey: string, code: string): Promise<boolean>;
  machineEnable(on: boolean): Promise<void>;
  machinePause(on: boolean): void;
  machineScreenOff(): void;
  machineAudioOff(): void;
  machineForget(): Promise<void>;
  /** a change of the policy; null — refused or cancelled in the dialog */
  machineChange(change: MachineChange): Promise<MachineView | null>;

  // the menu of the right button (the page draws it; these only right after the person pressed the button)
  /** copy, cut, paste or select all in the focused field or the selection */
  edit(command: 'copy' | 'cut' | 'paste' | 'selectAll'): void;
  /** puts a suggestion of the spelling in place of the misspelled word under the pointer */
  replaceMisspelling(word: string): void;
  /** copies the picture under the pointer */
  copyImage(): void;
  /** the misspelled word of the field under the pointer: comes just after the menu opens */
  onSpelling(fn: (s: { word: string; suggestions: string[] }) => void): () => void;

  // work without the network, encrypted by the system
  offlineRead(): Promise<[string, unknown][]>;
  offlineWrite(key: string, value: unknown): Promise<void>;
  offlineRemove(key: string): Promise<void>;
  offlineClear(): Promise<void>;

  // spec: brief/client-app.md#окна-приложения (main repository) — the windows of the app
  /** Opens a window of the app (or brings it forward): at a point of the desktop, else at its place. */
  windowOpen(id: string, at: { x: number; y: number } | null, place: unknown): Promise<void>;
  windowFocus(id: string): void;
  /** Opens a window that shows one thing of a chat; false — there are too many, or the id is not one. */
  viewerOpen(id: string): Promise<boolean>;
  /** This window goes: its last tab left. */
  windowClose(): void;
  /** Where the pointer is and whether it is over a window of the app. */
  windowPointer(): Promise<{ at: { x: number; y: number }; over: boolean } | null>;
  /** Where this window stands: its screen and its place there in shares. */
  windowPlace(): Promise<unknown>;
  windowSetPlace(place: unknown): void;
  onWindowMoved(fn: () => void): () => void;
  /** Closes another window of the app, kept (the first window switched the project). */
  windowCloseOther(id: string): void;
  /** The person closed another window of the app (told to the first window). */
  onWindowClosed(fn: (id: string) => void): () => void;
}
