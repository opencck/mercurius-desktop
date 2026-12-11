// Replacing a file of the app by the one written next to it.
import { rename } from 'node:fs/promises';

/**
 * Rename that survives Windows holding a file just written (an antivirus or the indexer): EPERM, EBUSY and EACCES are
 * tried again a few times.
 */
export async function replaceFile(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await rename(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 5 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) {
        throw e;
      }
      await new Promise(r => setTimeout(r, 20 * (i + 1)));
    }
  }
}
