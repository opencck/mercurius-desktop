// The line of the journal of the machine client for one of its events.
// spec: brief/connections.md#причина-потери-связи (main repository) — why the link was lost is one word of a closed list; a
//       word this window does not know, or the text of an error of an older client, is not shown
const REASONS = ['silent', 'ping', 'network', 'closed', 'replaced', 'protocol', 'refused', 'stopped', 'unknown'];

export function machineLine(name: string, f: Record<string, string | number | boolean | null | undefined>, t: (key: string) => string): string {
  const why = name !== 'state' ? (f.reason ?? f.message)
    : typeof f.reason === 'string' && REASONS.includes(f.reason) ? t('machine.reason.' + f.reason) : undefined;
  const parts = [f.phase, f.op ?? f.shell ?? f.action, f.command ?? f.path ?? (f.host === undefined ? undefined : `${String(f.host)}:${String(f.port)}`), f.state, why]
    .filter(x => x !== undefined && x !== null && x !== '');
  return parts.map(String).join(' · ');
}
