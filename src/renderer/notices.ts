// What the system notifies about while the window is away (the main process shows it only then): a new message of
// someone else, a card with buttons, and the end of a turn of the agent. Only live messages count — a page of the
// history loaded after a reconnect is not news.
// spec: brief/client-app.md#носители-и-возможности (main repository) — notifications (В12)
import { watch, type Ref } from 'vue';
import { own, type AgentState } from '@opencck/mercurius-ui/state';
import type { SystemNotice } from '../shared/bridge.js';

export type NoticeWords = { card: string; finished: string; file: string; agent: string };

/** Follows the state of the agent; the result stops following. */
export function watchNotices(agent: Ref<AgentState | null>, notify: (n: SystemNotice) => void, words: () => NoticeWords): () => void {
  /** the last message seen of each chat, and whether the agent was at work there */
  const last = new Map<string, string>();
  const busy = new Map<string, boolean>();
  /** a message of this turn was already told: its end is not told again */
  const told = new Set<string>();

  return watch(() => agent.value?.conversations, (conversations) => {
    const a = agent.value;
    if (a === null || conversations === undefined) {
      return;
    }
    const w = words();
    for (const [chat, c] of Object.entries(conversations)) {
      const title = own(a.chats, chat)?.title || w.agent;
      const m = c.messages.at(-1);
      const before = last.get(chat);
      if (m !== undefined) {
        last.set(chat, m.id);
        const mine = m.author === 'person' && m.member === a.member?.id;
        if (before !== m.id && m.at === null && !mine) {
          const text = m.buttons.length > 0 ? w.card : m.text !== '' ? m.text : w.file;
          notify({ title: m.author === 'bot' ? title : `${m.name} · ${title}`, body: text.slice(0, 200), chat });
          told.add(chat);
        }
      }
      const working = c.status === 'working';
      if (busy.get(chat) === true && !working && !told.has(chat)) {
        notify({ title, body: w.finished, chat });
      }
      if (working && busy.get(chat) !== true) {
        told.delete(chat);
      }
      busy.set(chat, working);
    }
  });
}
