import {
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  matches,
  NONCE_HEADER,
  parseKey,
  PROOF_HEADER,
  SIGNATURE_HEADER,
  sign,
  TIME_HEADER,
  validChallenge,
} from './handshake-protocol';

export function stagingKey(environment: NodeJS.ProcessEnv): Buffer | null {
  if (
    environment.SWIMFLOW_CONTROL_HANDSHAKE_ENABLED !== 'true' ||
    environment.RENDER_EXTERNAL_HOSTNAME !==
      'swim-flow-api-staging.onrender.com'
  ) {
    return null;
  }
  return parseKey(environment.SWIMFLOW_CONTROL_HANDSHAKE_KEY);
}

@ApiExcludeController()
@Controller('api/control-integration/v1')
export class ControlHandshakeController {
  @Get('handshake')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  handshake(
    @Headers(NONCE_HEADER) nonce: string,
    @Headers(TIME_HEADER) timestamp: string,
    @Headers(SIGNATURE_HEADER) signature: string,
    @Res({ passthrough: true }) response: Response,
  ): void {
    const key = stagingKey(process.env);
    if (!key) throw new NotFoundException();
    if (
      !validChallenge(nonce, timestamp, Date.now()) ||
      !matches(sign(key, 'request', nonce, timestamp), signature)
    ) {
      throw new UnauthorizedException();
    }
    response.setHeader(PROOF_HEADER, sign(key, 'response', nonce, timestamp));
  }
}
