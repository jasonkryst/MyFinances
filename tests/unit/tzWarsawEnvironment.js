// Jest environment for tests that must run east of UTC. Inside a test file
// `process.env` is a copy, so setting TZ there never reaches the real process;
// this runs in the outer realm, sets the real TZ before the test file creates
// any Date, and restores it afterwards (workers are shared between files).
const NodeEnvironment = require('jest-environment-node').TestEnvironment;

class TzWarsawEnvironment extends NodeEnvironment {
    constructor(config, context) {
        super(config, context);
        this._previousTz = process.env.TZ;
        process.env.TZ = 'Europe/Warsaw';
    }

    async teardown() {
        if (this._previousTz === undefined) delete process.env.TZ;
        else process.env.TZ = this._previousTz;
        await super.teardown();
    }
}

module.exports = TzWarsawEnvironment;
