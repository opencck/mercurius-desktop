// The projects a folder of this computer was taken from in the panel «Machines» of the agent. The setting on this
// computer is the person's own and stays; the panel of this computer says what the agent does with it.
// spec: brief/connections.md#список-машин-и-отзыв (main repository)
type Row = { id: number; blocked: boolean; can: readonly string[] };
type Read = (context: string) => Promise<{ items: readonly Row[] } | { error: string }>;

/** By project — whether this member may give the folder back; a project that could not be read is left out. */
export async function takenFrom(machines: Read, computer: number, projects: readonly string[]): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  await Promise.all(projects.map(async (p) => {
    const got = await machines('project:' + p);
    const row = 'error' in got ? undefined : got.items.find(m => m.id === computer);
    if (row?.blocked === true) {
      out[p] = row.can.includes('rebind');
    }
  }));
  return out;
}
