import { sheetsReader } from '@/server/analyticsData';
import { serviceAccessToken } from '@/server/serviceToken';
import { readUrgentConfig } from '@/server/urgent/urgentConfig';
import { loadUrgent } from '@/server/urgent/urgentData';
import { handleUrgentRequest } from '@/server/urgent/urgentRoute';
import { verifyGoogleUser } from '@/server/verifyUser';

// Always run per request (never pre-rendered), on Node (Google's auth library needs it).
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET(req: Request): Promise<Response> {
  return handleUrgentRequest(req, {
    config: () => readUrgentConfig(),
    verify: (token, config) => verifyGoogleUser(token, config.googleClientId, config.allowedDomain),
    load: (config, refresh) => loadUrgent(config.sheetId, sheetsReader(() => serviceAccessToken(config.credentials, req.headers.get('x-vercel-oidc-token'))), { refresh }),
  });
}
