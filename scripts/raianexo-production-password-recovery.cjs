#!/usr/bin/env node
'use strict';

// One-time, manually approved recovery for the existing RaiaNexo production admin.
// Never reads the staging database, prints a token, or sets a password directly.
const { inspectProduction } = require('./raianexo-production-first-admin-preflight.cjs');
const { TARGET } = require('./neon-production-target.cjs');

const REPOSITORY = 'HenriqueTechPro/swim-flow-api';
const APP_ORIGIN = 'https://swim-flow-dash.vercel.app';
const CONFIRMATIONS = Object.freeze({
  inspect: 'INSPECT_RAIANEXO_PASSWORD_RECOVERY',
  send: 'SEND_RAIANEXO_PASSWORD_RECOVERY_EMAIL',
});
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function assertRecoveryDispatch(env, args) {
  if (args.length !== 1 || !['--inspect', '--send'].includes(args[0])) {
    throw new Error('Explicit recovery operation required.');
  }
  const operation = args[0] === '--send' ? 'send' : 'inspect';
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      env.GITHUB_REPOSITORY !== REPOSITORY ||
      env.GITHUB_REF !== 'refs/heads/main' ||
      env.RECOVERY_OPERATION !== operation ||
      env.RECOVERY_CONFIRMATION !== CONFIRMATIONS[operation]) {
    throw new Error('Manual main-branch authorization required.');
  }
  if (env.NEON_PROJECT_ID !== TARGET.projectId ||
      env.NEON_BRANCH_ID !== TARGET.branchId) {
    throw new Error('Unexpected Neon target.');
  }
  const email = typeof env.RAIANEXO_ADMIN_EMAIL === 'string'
    ? env.RAIANEXO_ADMIN_EMAIL.trim().toLowerCase()
    : '';
  if (!EMAIL_PATTERN.test(email) || email.length > 320) {
    throw new Error('Configured administrator email is invalid.');
  }
  if (env.SWIMFLOW_BOOTSTRAP_ADMIN_PASSWORD !== undefined) {
    throw new Error('Plaintext/bootstrap password must not be supplied.');
  }
  if (operation === 'send') {
    // Enabled only inside this protected GitHub Actions job, never on the
    // production API service. The public reset request route stays disabled.
    if (env.SWIMFLOW_LOCAL_PASSWORD_RESET_ENABLED !== 'true' ||
        env.SWIMFLOW_AUTH_APP_ORIGIN !== APP_ORIGIN ||
        env.API_CORS_ORIGIN !== APP_ORIGIN ||
        !env.RESEND_API_KEY ||
        !env.RESEND_FROM_EMAIL ||
        (env.RESEND_FROM_EMAIL.trim().toLowerCase() === 'onboarding@resend.dev' &&
          (env.RAIANEXO_RESEND_OWNER_EMAIL || '').trim().toLowerCase() !== email)) {
      throw new Error('Production-only recovery mail configuration required.');
    }
  }
  return { operation, email };
}

async function performRecovery({ env, args, prisma, inspect = inspectProduction, actions, mail }) {
  const { operation, email } = assertRecoveryDispatch(env, args);
  // Reuses the verified production-only host, TLS, branch and immutable
  // migration checks from the existing guarded administrator inspection.
  await inspect(prisma, 'inspect', env);

  // This emergency flow is deliberately limited to the single active,
  // confirmed first administrator. It refuses multi-user deployments.
  const [admins, identities, identity] = await Promise.all([
    prisma.profile.count({ where: { role: 'admin' } }),
    prisma.localAuthIdentity.count(),
    prisma.localAuthIdentity.findUnique({
      where: { email },
      select: {
        userId: true,
        email: true,
        disabledAt: true,
        emailConfirmedAt: true,
        passwordHash: true,
        profile: { select: { id: true, role: true } },
      },
    }),
  ]);
  if (admins !== 1 || identities !== 1 ||
      !identity || identity.email !== email ||
      identity.disabledAt !== null ||
      !identity.emailConfirmedAt ||
      !identity.passwordHash ||
      !identity.profile || identity.profile.id !== identity.userId ||
      identity.profile.role !== 'admin') {
    throw new Error('The existing verified sole administrator did not match.');
  }

  if (operation === 'inspect') return { inspected: true, sent: false };
  if (!mail || !actions) throw new Error('Approved mail/token adapters required.');
  // All prerequisites are checked before issuing an action token.
  mail.assertReady();
  const issued = await actions.issueForIdentity(identity.userId, 'PASSWORD_RESET');
  await mail.sendReset({
    to: identity.email,
    token: issued.token,
    expiresAt: issued.expiresAt,
  });
  return { inspected: true, sent: true };
}

async function main() {
  let prisma;
  try {
    const env = process.env;
    const args = process.argv.slice(2);
    const { operation } = assertRecoveryDispatch(env, args);
    require('ts-node/register/transpile-only');
    require('tsconfig-paths/register');
    const { PrismaClient } = require('@prisma/client');
    prisma = new PrismaClient({
      datasources: { db: { url: env.DIRECT_URL } },
      log: [],
    });
    let mail;
    let actions;
    if (operation === 'send') {
      const { ResendPasswordResetMailSender } =
        require('../src/infra/auth/local-password-reset-mail-sender');
      const { LocalAuthActionTokensService } =
        require('../src/infra/auth/local-auth-action-tokens.service');
      mail = new ResendPasswordResetMailSender();
      // Issuance does not perform password hashing. Hashing/revocation only
      // happens upon separate token redemption in the production API.
      actions = new LocalAuthActionTokensService(prisma, undefined);
    }
    const result = await performRecovery({ env, args, prisma, actions, mail });
    process.stdout.write(result.sent
      ? 'Recovery message accepted by the mail provider; check the confirmed inbox.\n'
      : 'Existing RaiaNexo production admin is eligible for manual recovery.\n');
  } catch {
    // Deliberately never print database URLs, emails, bearer tokens, action
    // tokens, provider response bodies or stack traces in public run logs.
    process.stderr.write('Manual RaiaNexo recovery refused or delivery failed.\n');
    process.exitCode = 1;
  } finally {
    if (prisma) await prisma.$disconnect();
  }
}

if (require.main === module) void main();
module.exports = { APP_ORIGIN, CONFIRMATIONS, assertRecoveryDispatch, performRecovery };
