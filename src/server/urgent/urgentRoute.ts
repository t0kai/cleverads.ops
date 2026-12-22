import { SheetFormatError } from '@/engine/analytics/parseSheet';
import { UrgentSheetError } from '@/engine/urgent/parseUrgent';
import type { UrgentPayload } from '@/engine/urgent/types';
import { SheetAccessError } from '../analyticsData';
import { serviceAccountEmail, type ConfigResult, type ServerConfig } from '../config';
import { allowRequest } from '../rateLimit';
import { NotAllowedError, type VerifiedUser } from '../verifyUser';

/**
 * GET /api/urgent/data
 * Every answer is JSON, never cached by a browser or CDN, and errors never include a stack trace,
 * the sheet ID or any token.
 */
export interface UrgentDeps {
  readonly config: () => ConfigResult;
  readonly verify: (token: string, config: ServerConfig) => Promise<VerifiedUser>;
  readonly load: (config: ServerConfig, refresh: boolean) => Promise<UrgentPayload>;
}

const HEADERS = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Authorization', 'Content-Type': 'application/json; charset=utf-8' };

function fail(status: number, error: string, message: string, action: string): Response {
  return new Response(JSON.stringify({ error, message, action }), { status, headers: HEADERS });
}

export async function handleUrgentRequest(req: Request, deps: UrgentDeps): Promise<Response> {
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim();
  if (!token) return fail(401, 'signed_out', 'You are signed out.', 'Sign in with your CleverAds Google account.');

  const cfg = deps.config();
  if (!cfg.ok) {
    console.error('urgent: not configured:', cfg.reason);
    return fail(503, 'not_configured', 'Urgent campaigns is not connected to its sheet yet.', 'Ask the developer to finish the setup (service account settings).');
  }
  const config = cfg.config;

  let user: VerifiedUser;
  try {
    user = await deps.verify(token, config);
  } catch (e) {
    if (e instanceof NotAllowedError) {
      return fail(e.status, e.status === 401 ? 'signed_out' : 'not_allowed', e.message, e.status === 401 ? 'Sign in again.' : `Sign in with your @${config.allowedDomain} account.`);
    }
    console.error('urgent: sign-in check failed:', (e as Error).message);
    return fail(503, 'unavailable', 'Google did not answer the sign-in check.', 'Try again in a minute.');
  }

  if (!allowRequest(user.email)) return fail(429, 'too_many', 'Too many refreshes in a short time.', 'Wait a minute, then try again.');

  const refresh = new URL(req.url).searchParams.get('refresh') === '1';
  try {
    return new Response(JSON.stringify(await deps.load(config, refresh)), { status: 200, headers: HEADERS });
  } catch (e) {
    if (e instanceof SheetAccessError) {
      return fail(502, 'no_access', 'The app cannot open the "Campaigns End Date - dashboard data" sheet.', `Share the sheet (Viewer) with ${serviceAccountEmail(config.credentials)}.`);
    }
    if (e instanceof UrgentSheetError || e instanceof SheetFormatError) {
      return fail(422, 'bad_sheet', e.message, 'Check the tab names and headings in the sheet, then press Refresh.');
    }
    console.error('urgent: load failed:', (e as Error).message);
    return fail(502, 'unavailable', 'Google Sheets did not answer.', 'Try again in a minute.');
  }
}
