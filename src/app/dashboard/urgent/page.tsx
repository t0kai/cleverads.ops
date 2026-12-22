'use client';

import { AppShell } from '@/components/AppShell';
import { UrgentView } from '@/features/urgent/UrgentView';

export default function UrgentCampaignsPage() {
  return (
    <AppShell>
      <UrgentView />
    </AppShell>
  );
}
