'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const target = 'second@example.com';
test('macOS selector verifies both directions, rolls back failures and leaves unfamiliar markers alone',
  { skip: process.platform === 'win32' }, async t => {
    const { selectExistingSession } = require('../../src/electron/providers/antigravity/sessionSelector');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-selector-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const marker = path.join(directory, 'antigravity-unified-session');
    const first = 'first@example.com';
    const deps = {
      directory,
      emailFor: async slot => slot === 'antigravity' ? first : target,
      current: async () => fs.existsSync(marker) ? target : first
    };
    assert.equal(await selectExistingSession('other@example.com', deps), null);
    assert.equal((await selectExistingSession(target, deps)).ok, true);
    assert.equal(fs.statSync(marker).mode & 0o777, 0o600);
    assert.equal((await selectExistingSession(first, { ...deps, current: async () => target })).ok, false);
    assert.equal(fs.existsSync(marker), true);
    assert.equal((await selectExistingSession(first, deps)).ok, true);
    assert.equal(fs.existsSync(marker), false);
    assert.equal((await selectExistingSession(target, { ...deps, current: async () => first })).ok, false);
    assert.equal(fs.existsSync(marker), false);
    fs.writeFileSync(marker, 'unknown');
    assert.equal((await selectExistingSession(target, deps)).ok, false);
    assert.equal(fs.readFileSync(marker, 'utf8'), 'unknown');
  });

test('only a local enabled link can select a desktop session, CLI stays separate', async () => {
  const { createCliAccounts } = require('../../src/electron/providers/antigravity/cliAccounts');
  let source = 'auto';
  const calls = [];
  const service = {
    switchDesktop: async email => { calls.push(email); return { ok: true, accounts: [] }; },
    switchTo: async id => { calls.push(id); return { ok: true, accounts: [] }; }
  };
  const lane = createCliAccounts({
    getService: () => service, getQuotaSource: () => source,
    getLinkedAccounts: () => [
      { id: 'local', accountEmail: target, enabled: true },
      { id: 'off', accountEmail: target, enabled: false },
      { id: 'remote', accountEmail: target, source: 'remote', enabled: true }
    ],
    queueLimitInvalidation: async () => {}
  });
  for (const id of ['off', 'remote', 'missing']) assert.equal((await lane.switchTo('desktop:' + id)).ok, false);
  assert.equal((await lane.switchTo('desktop:local')).ok, process.platform === 'darwin');
  source = 'cli';
  assert.equal((await lane.switchTo('desktop:local')).ok, false);
  assert.equal((await lane.switchTo('saved')).ok, true);
  assert.deepEqual(calls, process.platform === 'darwin' ? [target, 'saved'] : ['saved']);
});

test('linked desktop login remains marked without saved CLI profiles', { skip: process.platform !== 'darwin' }, async () => {
  const { createCliAccounts } = require('../../src/electron/providers/antigravity/cliAccounts');
  const lane = createCliAccounts({
    getService: () => ({
      state: async savedOnly => ({ ok: true, accounts: [], activeAccountKey: savedOnly ? null : 'local' })
    }),
    getQuotaSource: () => 'auto',
    getLinkedAccounts: () => [{ id: 'local', enabled: true, accountEmail: target }],
    queueLimitInvalidation: async () => {}
  });
  await lane.state(true);
  assert.equal(lane.current().activeAccountKey, 'local');
});
