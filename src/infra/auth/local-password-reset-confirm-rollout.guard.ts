import {
  CanActivate,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * GitHub Actions may issue a one-time token while public recovery requests
 * remain disabled. Token redemption still needs a manual, separate opt-in.
 */
@Injectable()
export class LocalPasswordResetConfirmRolloutGuard implements CanActivate {
  canActivate(): boolean {
    const fullResetEnabled =
      process.env.SWIMFLOW_LOCAL_PASSWORD_RESET_API_ENABLED === 'true' &&
      process.env.SWIMFLOW_LOCAL_PASSWORD_RESET_ENABLED === 'true';
    if (
      process.env.SWIMFLOW_LOCAL_PASSWORD_RESET_CONFIRM_ENABLED === 'true' ||
      fullResetEnabled
    ) {
      return true;
    }
    throw new ServiceUnavailableException(
      'Local password reset confirmation is not enabled',
    );
  }
}
