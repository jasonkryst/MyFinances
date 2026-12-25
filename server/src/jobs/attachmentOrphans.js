// Nightly attachment sweep (#934). A record's own delete detaches its
// attachments; this removes them a day later (DETACHED_KEEP_MS), and cleans up
// what other paths leave: rows whose record went in
// a database cascade, abandoned uploads in .tmp, and files no row names (a
// backup restored without its tar, an upload cut off between file and row),
// which are moved to .orphaned and removed 30 days later, never at once.
// Idempotent: a second run finds nothing.
import { dayPeriodKey } from './periods.js';
import { deleteOrphanAttachments, purgeDetachedAttachments, sweepAttachmentFiles, ORPHAN_MIN_AGE_MS } from '../attachments/store.js';

export { ORPHAN_MIN_AGE_MS };

export const attachmentOrphansJob = {
    name: 'attachment-orphans',
    periodKey: dayPeriodKey,
    async run({ now = new Date() } = {}) {
        const rowsRemoved = await deleteOrphanAttachments();
        const detachedRemoved = await purgeDetachedAttachments(now.getTime());
        const { filesSetAside, filesPurged, tempRemoved } = await sweepAttachmentFiles(now.getTime());
        return { rowsRemoved, detachedRemoved, filesSetAside, filesPurged, tempRemoved };
    },
};
