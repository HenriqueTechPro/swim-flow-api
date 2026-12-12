'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TARGET } = require('./neon-production-target.cjs');
const {
  APP_ORIGIN,
  CONFIRMATIONS,
  assertRecoveryDispatch,
  performRecovery,
} = require('./raianexo-production-password-recovery.cjs');

function env(operation = 'inspect') {
  return {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REPOSITORY: 'HenriqueTechPro/swim-flow-api',
    GITHUB_REF: 'refs/heads/main',
    NEON_PROJECT_ID: TARGET.projectId,
    NEON_BRANCH_ID: TARGET.branchId,
    RECOVERY_OPERATION: operation,
    RECOVERY_CONFIRMATION: CONFIRMATIONS[operation],
    RAIANEXO_ADMIN_EMAIL: 'Admin@Example.Invalid',
    SWIMFLOW_LOCAL_PASSWORD_RESET_ENABLED: 'true',
    SWIMFLOW_AUTH_APP_ORIGIN: APP_ORIGIN,
    API_CORS_ORIGIN: APP_ORIGIN,
    RESEND_API_KEY: 'test-secret-not-real',
    RESEND_FROM_EMAIL: 'recovery@example.invalid',
  };
}

function fake() {
  const calls = { inspected: 0, issued: 0, delivered: 0, inspectedMode: null };
  const identity = {
    userId: '11111111-1111-4111-8111-111111111111',
    email: 'admin@example.invalid',
    disabledAt: null,
    emailConfirmedAt: new Date(),
    passwordHash: 'a-private-bcrypt-hash',
    profile: {
      id: '11111111-1111-4111-8111-111111111111',
      role: 'admin',
    },
  };
  const db = {
    profile: { count: async () => 1 },
    localAuthIdentity: {
      count: async () => 1,
      findUnique: async () => identity,
    },
  };
  const inspect = async (_prisma, mode) => {
    calls.inspected += 1;
    calls.inspectedMode = mode;
  };
  const actions = {
    issueForIdentity: async (id, purpose) => {
      assert.equal(id, identity.userId);
      assert.equal(purpose, 'PASSWORD_RESET');
      calls.issued += 1;
      return {
        token: 'x'.repeat(43),
        expiresAt: new Date(Date.now() + 1800000),
      };
    },
  };
  const mail = {
    assertReady: () => true,
    sendReset: async (message) => {
      assert.deepEqual(Object.keys(message).sort(), ['expiresAt', 'to', 'token']);
      assert.equal(message.to, identity.email);
      calls.delivered += 1;
    },
  };
  return { db, identity, inspect, actions, mail, calls };
}

test('dispatch is manual-only and tied to the exact production repository/branch/project', () => {
  const good = env('send');
  assert.equal(assertRecoveryDispatch(good, ['--send']).email, 'admin@example.invalid');
  for (const patch of [
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REPOSITORY: 'someone/swim-flow-api' },
    { GITHUB_REF: 'refs/heads/staging' },
    { NEON_PROJECT_ID: 'raspy-breeze-33258358' },
    { NEON_BRANCH_ID: 'br-gentle-wildflower-b7qrnd74' },
    { RECOVERY_OPERATION: 'inspect' },
    { RECOVERY_CONFIRMATION: 'INSPECT_RAIANEXO_PASSWORD_RECOVERY' },
    { RAIANEXO_ADMIN_EMAIL: '' },
    { SWIMFLOW_BOOTSTRAP_ADMIN_PASSWORD: 'do-not-use' },
  ]) {
    assert.throws(() => assertRecoveryDispatch({ ...good, ...patch }, ['--send']));
  }
  for (const args of [[], ['--resend'], ['--send', '--inspect']]) {
    assert.throws(() => assertRecoveryDispatch(good, args));
  }
});

test('send requires approved HTTPS production origin and Resend provider', () => {
  const base = env('send');
  for (const patch of [
    { SWIMFLOW_LOCAL_PASSWORD_RESET_ENABLED: 'false' },
    { SWIMFLOW_AUTH_APP_ORIGIN: 'https://swim-flow-dash-staging.vercel.app' },
    { API_CORS_ORIGIN: 'https://swim-flow-dash-staging.vercel.app' },
    { RESEND_API_KEY: '' },
    { RESEND_FROM_EMAIL: '' },
    { RESEND_FROM_EMAIL: 'onboarding@resend.dev' },
    { RESEND_FROM_EMAIL: 'onboarding@resend.dev', RAIANEXO_RESEND_OWNER_EMAIL: 'another@example.invalid' },
  ]) {
    assert.throws(() => assertRecoveryDispatch({ ...base, ...patch }, ['--send']));
  }
  assert.equal(assertRecoveryDispatch(base, ['--send']).operation, 'send');
});

test('Resend onboarding sender requires exact account-owner and admin email', async () => {
  const sample = {
    ...env('send'),
    RESEND_FROM_EMAIL: 'onboarding@resend.dev',
    RAIANEXO_RESEND_OWNER_EMAIL: 'Admin@Example.Invalid',
  };
  assert.equal(assertRecoveryDispatch(sample, ['--send']).email, 'admin@example.invalid');
  const f = fake();
  const result = await performRecovery({
    env: sample, args: ['--send'], prisma: f.db, inspect: f.inspect,
    actions: f.actions, mail: f.mail,
  });
  assert.deepEqual(result, { inspected: true, sent: true });
  assert.equal(f.calls.issued, 1);
  assert.equal(f.calls.delivered, 1);
});

test('test sender cannot deliver to different Neon identity even with owner configured', async () => {
  const sample = {
    ...env('send'),
    RESEND_FROM_EMAIL: 'onboarding@resend.dev',
    RAIANEXO_RESEND_OWNER_EMAIL: 'admin@example.invalid',
  };
  const f = fake();
  f.db.localAuthIdentity.findUnique = async () => ({
    ...f.identity, email: 'other@example.invalid',
  });
  await assert.rejects(() => performRecovery({
    env: sample, args: ['--send'], prisma: f.db, inspect: f.inspect,
    actions: f.actions, mail: f.mail,
  }));
  assert.equal(f.calls.issued, 0);
  assert.equal(f.calls.delivered, 0);
});

test('inspect only checks identity and NEVER generates a token or sends mail', async () => {
  const f = fake();
  const result = await performRecovery({
    env: env('inspect'),
    args: ['--inspect'],
    prisma: f.db,
    inspect: f.inspect,
    actions: f.actions,
    mail: f.mail,
  });
  assert.deepEqual(result, { inspected: true, sent: false });
  assert.deepEqual(f.calls, { inspected: 1, inspectedMode: 'inspect', issued: 0, delivered: 0 });
});

test('send is restricted to the unique activated administrator on production', async () => {
  const f = fake();
  const result = await performRecovery({
    env: env('send'),
    args: ['--send'],
    prisma: f.db,
    inspect: f.inspect,
    actions: f.actions,
    mail: f.mail,
  });
  assert.deepEqual(result, { inspected: true, sent: true });
  assert.deepEqual(f.calls, { inspected: 1, inspectedMode: 'inspect', issued: 1, delivered: 1 });
});

test('wrong, disabled, unconfirmed, reader or multiple identities cannot receive links', async () => {
  const patches = [
    { identity: null },
    { identity: { disabledAt: new Date() } },
    { identity: { emailConfirmedAt: null } },
    { identity: { passwordHash: null } },
    { identity: { email: 'other@example.invalid' } },
    { identity: { profile: { id: '11111111-1111-4111-8111-111111111111', role: 'reader' } } },
    { identity: { profile: null } },
    { identities: 2 },
    { admins: 2 },
  ];
  for (const patch of patches) {
    const f = fake();
    f.db.localAuthIdentity.findUnique = async () =>
      patch.identity === null ? null : { ...f.identity, ...(patch.identity || {}) };
    if (patch.identities) f.db.localAuthIdentity.count = async () => patch.identities;
    if (patch.admins) f.db.profile.count = async () => patch.admins;
    await assert.rejects(() => performRecovery({
      env: env('send'),
      args: ['--send'],
      prisma: f.db,
      inspect: f.inspect,
      actions: f.actions,
      mail: f.mail,
    }));
    assert.equal(f.calls.issued, 0);
    assert.equal(f.calls.delivered, 0);
  }
});

test('unavailable mail fails closed before issuing a token', async () => {
  const f = fake();
  f.mail.assertReady = () => { throw new Error('provider unavailable'); };
  await assert.rejects(() => performRecovery({
    env: env('send'), args: ['--send'], prisma: f.db,
    inspect: f.inspect, actions: f.actions, mail: f.mail,
  }));
  assert.equal(f.calls.issued, 0);
  assert.equal(f.calls.delivered, 0);
});

test('production inspection failure blocks all issuance', async () => {
  const f = fake();
  f.inspect = async () => { throw new Error('production database mismatch'); };
  await assert.rejects(() => performRecovery({
    env: env('send'), args: ['--send'], prisma: f.db,
    inspect: f.inspect, actions: f.actions, mail: f.mail,
  }));
  assert.equal(f.calls.issued, 0);
  assert.equal(f.calls.delivered, 0);
});
