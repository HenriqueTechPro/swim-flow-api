import { createHmac, timingSafeEqual } from 'node:crypto';

// Wire protocol v1: deliberately limited to the read-only staging handshake.
// Do not reuse this protocol for any operation that changes state.
export const INSTANCE = 'swim-flow-staging';
export const PATH = '/api/control-integration/v1/handshake';
export const NONCE_HEADER = 'x-control-nonce';
export const TIME_HEADER = 'x-control-timestamp';
export const SIGNATURE_HEADER = 'x-control-signature';
export const PROOF_HEADER = 'x-control-proof';

export function parseKey(raw: string | undefined): Buffer | null {
  if (!raw || !/^[A-Za-z0-9+/]{43}=$/.test(raw)) return null;
  const key = Buffer.from(raw, 'base64');
  return key.length === 32 && key.toString('base64') === raw ? key : null;
}

export function validChallenge(
  nonce: unknown,
  timestamp: unknown,
  now: number,
): boolean {
  return (
    typeof nonce === 'string' &&
    /^[a-f0-9]{64}$/.test(nonce) &&
    typeof timestamp === 'string' &&
    /^[0-9]{13}$/.test(timestamp) &&
    Math.abs(now - Number(timestamp)) <= 30_000
  );
}

export function sign(
  key: Buffer,
  direction: 'request' | 'response',
  nonce: string,
  timestamp: string,
): string {
  const message = [
    'raianexo-control-v1',
    direction,
    INSTANCE,
    'GET',
    PATH,
    nonce,
    timestamp,
  ].join('\n');
  return createHmac('sha256', key).update(message).digest('hex');
}

export function matches(expected: string, received: unknown): boolean {
  return (
    typeof received === 'string' &&
    /^[a-f0-9]{64}$/.test(received) &&
    timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'))
  );
}
