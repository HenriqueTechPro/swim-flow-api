import {
  matches,
  parseKey,
  sign,
  validChallenge,
} from './handshake-protocol';
import {
  ControlHandshakeController,
  stagingKey,
} from './control-handshake.controller';
import type { Response } from 'express';

const key = Buffer.alloc(32, 42);
const nonce = 'a'.repeat(64);
const timestamp = '1797120000000';

describe('Control staging handshake', () => {
  it('binds proof to direction, nonce and timestamp', () => {
    const proof = sign(key, 'request', nonce, timestamp);
    expect(matches(proof, proof)).toBe(true);
    expect(matches(proof, sign(key, 'response', nonce, timestamp))).toBe(false);
    expect(matches(proof, sign(key, 'request', 'b'.repeat(64), timestamp))).toBe(
      false,
    );
    expect(matches(proof, sign(key, 'request', nonce, '1797120000001'))).toBe(
      false,
    );
    expect(matches(proof, 'invalid')).toBe(false);
    expect(matches(proof, [proof])).toBe(false);
  });

  it('rejects stale, future and malformed challenges', () => {
    const now = Number(timestamp);
    expect(validChallenge(nonce, timestamp, now)).toBe(true);
    expect(validChallenge(nonce, timestamp, now + 30_001)).toBe(false);
    expect(validChallenge(nonce, timestamp, now - 30_001)).toBe(false);
    expect(validChallenge('short', timestamp, now)).toBe(false);
    expect(validChallenge(nonce, 'bad', now)).toBe(false);
  });

  it('is off by default and cannot enable on production hostname', () => {
    const enabled = {
      SWIMFLOW_CONTROL_HANDSHAKE_ENABLED: 'true',
      SWIMFLOW_CONTROL_HANDSHAKE_KEY: key.toString('base64'),
      RENDER_EXTERNAL_HOSTNAME: 'swim-flow-api-staging.onrender.com',
    };
    expect(stagingKey({})).toBeNull();
    expect(
      stagingKey({ ...enabled, RENDER_EXTERNAL_HOSTNAME: 'production' }),
    ).toBeNull();
    expect(
      stagingKey({ ...enabled, SWIMFLOW_CONTROL_HANDSHAKE_KEY: 'bad' }),
    ).toBeNull();
    expect(stagingKey(enabled)).toEqual(key);
    expect(parseKey('bad')).toBeNull();
  });

  it('only signs an authenticated fresh request', () => {
    const old = process.env;
    process.env = {
      ...old,
      SWIMFLOW_CONTROL_HANDSHAKE_ENABLED: 'true',
      SWIMFLOW_CONTROL_HANDSHAKE_KEY: key.toString('base64'),
      RENDER_EXTERNAL_HOSTNAME: 'swim-flow-api-staging.onrender.com',
    };
    try {
      const time = String(Date.now());
      const setHeader = jest.fn();
      const response = { setHeader } as unknown as Response;
      const controller = new ControlHandshakeController();
      expect(() =>
        controller.handshake(nonce, time, '0'.repeat(64), response),
      ).toThrow();
      expect(setHeader).not.toHaveBeenCalled();
      controller.handshake(
        nonce,
        time,
        sign(key, 'request', nonce, time),
        response,
      );
      expect(setHeader).toHaveBeenCalledWith(
        'x-control-proof',
        sign(key, 'response', nonce, time),
      );
    } finally {
      process.env = old;
    }
  });
});
