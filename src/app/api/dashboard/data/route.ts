import { sheetsReader } from '@/server/analyticsData';
import { readDashboardConfig } from '@/server/dashboard/dashboardConfig';
import { loadDashboard } from '@/server/dashboard/dashboardData';
import { handleDashboardRequest } from '@/server/dashboard/dashboardRoute';
import { serviceAccessToken } from '@/server/serviceToken';
import { verifyGoogleUser } from '@/server/verifyUser';

// Always run per request (never pre-rendered), on Node (Google's auth library needs it).
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET(req: Request): Promise<Response> {
  return handleDashboardRequest(req, {
    config: () => readDashboardConfig(),
    verify: (token, config) => verifyGoogleUser(token, config.googleClientId, config.allowedDomain),
    load: (config, refresh) => loadDashboard(config, sheetsReader(() => serviceAccessToken(config.credentials, req.headers.get('x-vercel-oidc-token'))), { refresh }),
  });
}
