// Nightly attachment sweep (#934). A record's own delete removes its
// attachments; this removes what other paths leave: rows whose record went in
// a database cascade or an import's replace, files no row names (a backup
// restored without its tar, an upload cut off between file and row) and
// abandoned uploads in .tmp. Idempotent: a second run finds nothing.
import { dayPeriodKey } from './periods.js';
import { deleteOrphanAttachments, sweepAttachmentFiles, ORPHAN_MIN_AGE_MS } from '../attachments/store.js';

export { ORPHAN_MIN_AGE_MS };

export const attachmentOrphansJob = {
    name: 'attachment-orphans',
    periodKey: dayPeriodKey,
    async run({ now = new Date() } = {}) {
        const rowsRemoved = await deleteOrphanAttachments();
        const { filesRemoved, tempRemoved } = await sweepAttachmentFiles(now.getTime());
        return { rowsRemoved, filesRemoved, tempRemoved };
    },
};
