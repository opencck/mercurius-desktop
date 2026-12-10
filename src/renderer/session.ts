// One signed-in agent of this carrier: the AppClient of the shared library over the carrier's dial, its events fed
// into the state reducers, and the few actions the views call. Vue sees one shallow ref of the whole state: the
// reducers return new objects only where something changed.
// spec: brief/client-app.md#протокол-клиентского-приложения (main repository)
// spec: brief/client-app.md#досылка-и-квитанции — sends keep their clientId; a retry reuses it
import { computed, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { AppClient, RpcError, type Clock, type Dial, type Liveness, type Outgoing, type State } from '@opencck/mercurius-ui/protocol';
import {
  agentAdded, chatsLoaded, connectionChanged, emptyState, eventReceived, helloReceived, newAgent, noticeReceived, pageReceived,
  own, personalChat, projectsLoaded, sendAcknowledged, sendDropped, sendFailed, sendRetried, sendStarted, type AgentState,
  type ClientState,
} from '@opencck/mercurius-ui/state';

/** the one agent of this carrier (several agents are the desktop's later) */
export const AGENT = 'main';
/** the name the answers of the agent go under */
export const AGENT_NAME = 'Mercurius';

export interface SessionOptions {
  dial: Dial;
  /** the address of the agent as the person knows it */
  server: string;
  /** the connection changed; 'refused' with detail '401' — the device was revoked */
  onState?: (state: State, detail?: string) => void;
  clock?: Clock;
  newId?: () => string;
}

export interface Session {
  readonly state: ShallowRef<ClientState>;
  readonly agent: ComputedRef<AgentState>;
  /** the last error worth telling the person (a refused call), '' — none */
  readonly error: Ref<string>;
  start(url: string): void;
  /** the ping and pong of the link, from the handshake: the client checks the agent still answers */
  usePolicy(policy: Liveness): void;
  stop(): void;
  /** Shows a chat: its events are followed and its last page loaded (again on a snapshot). */
  open(chat: string): Promise<void>;
  older(chat: string): Promise<void>;
  /** false — nothing to send, or the text is over the agent's limit */
  send(chat: string, text: string): boolean;
  retry(clientId: string): void;
  drop(clientId: string): void;
  stopRun(chat: string): Promise<void>;
  press(messageId: string, data: string): Promise<void>;
  refreshChats(): Promise<void>;
  refreshProjects(): Promise<void>;
  /** the path of a one-time ticket for a file of a chat (`/api/app/files/<token>`) */
  fileUrl(chat: string, file: string): Promise<string>;
}

const messageOf = (e: unknown): string => (e instanceof RpcError || e instanceof Error ? e.message : String(e)).slice(0, 300);

export function createSession(options: SessionOptions): Session {
  const state = shallowRef<ClientState>(agentAdded(emptyState(), newAgent(AGENT, options.server)));
  const agent = computed(() => own(state.value.agents, AGENT)!);
  const error = ref('');
  /** chats whose conversation is on screen: loaded after each hello that needs it */
  const shown = new Set<string>();
  const apply = (change: (s: ClientState) => ClientState): void => {
    state.value = change(state.value);
  };
  const fail = (e: unknown): void => {
    error.value = messageOf(e);
  };

  const client = new AppClient({
    dial: options.dial,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
    ...(options.newId === undefined ? {} : { newId: options.newId }),
    listener: {
      state: (next, detail) => {
        apply(s => connectionChanged(s, AGENT, next, detail));
        options.onState?.(next, detail);
      },
      ready: (hello) => {
        apply(s => helloReceived(s, AGENT, hello));
        void refreshChats();
        // a chat shown before the first hello (or while offline) has no page yet
        for (const chat of shown) {
          if (own(agent.value.conversations, chat)?.older === undefined) {
            void load(chat);
          }
        }
      },
      event: (event) => {
        apply(s => eventReceived(s, AGENT, event, AGENT_NAME));
      },
      notice: (notice) => {
        apply(s => noticeReceived(s, AGENT, notice));
        if (notice.type === 'chats.changed') {
          void refreshChats();
        }
      },
      snapshot: (chat) => {
        void load(chat);
      },
      sent: (outgoing, receipt) => apply(s => sendAcknowledged(s, AGENT, outgoing.clientId, receipt)),
      refused: (outgoing, e) => apply(s => sendFailed(s, AGENT, outgoing.clientId, e.message)),
    },
  });

  async function load(chat: string): Promise<void> {
    try {
      const page = await client.history(chat);
      apply(s => pageReceived(s, AGENT, chat, page, false));
    } catch (e) {
      if (!(e instanceof RpcError && e.unanswered)) {
        fail(e);
      }
    }
  }

  async function refreshChats(): Promise<void> {
    try {
      const chats = await client.chats();
      apply(s => chatsLoaded(s, AGENT, chats));
    } catch (e) {
      fail(e);
    }
  }

  /** Sends one outgoing; the receipt and a refusal come through the listener, a broken link keeps it waiting. */
  function submit(outgoing: Outgoing): void {
    client.submit(outgoing).catch(() => undefined);
  }

  return {
    state,
    agent,
    error,
    start: (url) => client.start(url),
    usePolicy: (policy) => client.usePolicy(policy),
    stop: () => {
      shown.clear();
      client.stop();
    },
    async open(chat) {
      shown.add(chat);
      client.follow(chat);
      if (client.state === 'online' && client.hello !== null) {
        await load(chat);
      }
    },
    async older(chat) {
      const before = own(agent.value.conversations, chat)?.older;
      if (typeof before !== 'number') {
        return;
      }
      try {
        const page = await client.history(chat, before);
        apply(s => pageReceived(s, AGENT, chat, page, true));
      } catch (e) {
        fail(e);
      }
    },
    send(chat, text) {
      const body = text.trim();
      // the server counts characters (code points)
      const limit = agent.value.limits?.text;
      if (body === '' || (limit !== undefined && [...body].length > limit)) {
        return false;
      }
      const outgoing = client.prepare({ chat, text: body });
      apply(s => sendStarted(s, AGENT, outgoing));
      submit(outgoing);
      return true;
    },
    retry(clientId) {
      const p = own(agent.value.pending, clientId);
      if (p === undefined || p.status !== 'failed') {
        return;
      }
      apply(s => sendRetried(s, AGENT, clientId));
      // the same clientId: the server answers a repeat with the same receipt, never a second message
      const outgoing: Outgoing = { chat: p.chat, text: p.text, clientId: p.clientId, ...(p.files === undefined ? {} : { files: p.files }), ...(p.replyTo === undefined ? {} : { replyTo: p.replyTo }) };
      submit(outgoing);
    },
    drop(clientId) {
      client.forget(clientId);
      apply(s => sendDropped(s, AGENT, clientId));
    },
    async stopRun(chat) {
      await client.stopRun(chat).catch(fail);
    },
    async press(messageId, data) {
      await client.press(messageId, data).catch(fail);
    },
    refreshChats,
    async refreshProjects() {
      try {
        const projects = await client.projects();
        apply(s => projectsLoaded(s, AGENT, projects));
      } catch (e) {
        fail(e);
      }
    },
    async fileUrl(chat, file) {
      return (await client.fileUrl(chat, file)).url;
    },
  };
}

export { personalChat };
