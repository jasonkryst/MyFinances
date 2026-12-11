// GET /api/backups/status (#582 part B): the bundled backup service's state,
// for Settings > Backup & Restore. Behind the /api session middleware; no
// parameters (the directory comes from configuration only). Filesystem
// problems are states ('missing'), never a 500.
import express from 'express';
import { backupStatusFromEnv } from '../backupStatus.js';

const router = express.Router();

router.get('/status', async (req, res, next) => {
    try {
        res.json(await backupStatusFromEnv());
    } catch (err) {
        next(err);
    }
});

export default router;
