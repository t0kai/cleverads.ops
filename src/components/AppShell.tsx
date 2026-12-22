'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/features/auth/AuthProvider';
import { TOOLS } from '@/content/tools';
import { Button } from './Button';
import { CampaignCalculator } from './CampaignCalculator';
import { Icon } from './Icon';
import { LogoLockup, LogoMark } from './Logo';
import s from './AppShell.module.css';

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
}

/** Signed-in frame: sidebar, content, footer. Sends signed-out visitors to the sign-in page. */
export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut, demo } = useAuth();
  const router = useRouter();
  const path = usePathname() ?? '/';
  const [calcOpen, setCalcOpen] = useState(false);
  // Menu groups the user opened or closed by hand; otherwise a group is open while you are on one of its pages.
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!user) router.replace('/');
  }, [user, router]);
  if (!user) return null;

  const isActive = (href: string, matches?: readonly string[]) =>
    path === href || path === href.replace(/\/$/, '') || (matches ?? []).some((m) => path.startsWith(m));

  const isExact = (href: string) => path === href || path === href.replace(/\/$/, '');

  const item = (t: (typeof TOOLS)[number]) => {
    if (t.children?.length) {
      const inGroup = t.children.some((c) => isExact(c.href));
      const open = groupOpen[t.id] ?? inGroup;
      return (
        <div key={t.id}>
          <button
            type="button"
            className={`${s.navItem} ${s.navButton} ${inGroup ? s.navGroupOn : ''}`}
            aria-expanded={open}
            aria-controls={`nav-${t.id}`}
            onClick={() => setGroupOpen((g) => ({ ...g, [t.id]: !open }))}
          >
            <Icon name={t.icon} />
            {t.label}
            <svg className={`${s.chev} ${open ? s.chevOpen : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {open ? (
            <div className={s.sub} id={`nav-${t.id}`}>
              {t.children.map((c) => {
                const on = isExact(c.href);
                return (
                  <Link key={c.id} href={c.href} className={`${s.subItem} ${on ? s.subActive : ''}`} aria-current={on ? 'page' : undefined}>
                    {c.label}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>
      );
    }
    const active = isActive(t.href, t.matches);
    return (
      <Link key={t.id} href={t.href} className={`${s.navItem} ${active ? s.navActive : ''}`} aria-current={active ? 'page' : undefined}>
        <Icon name={t.icon} />
        {t.label}
      </Link>
    );
  };

  return (
    <div className={s.shell}>
      <aside className={s.sidebar}>
        <Link href="/home/" className={s.home} aria-label="CleverAds Operations home" title="Home">
          <LogoLockup />
        </Link>
        <nav className={s.nav} aria-label="Main">
          {TOOLS.filter((t) => t.group === 'main').map(item)}
          <div className={s.divider} />
          <div className={s.navLabel}>Tools</div>
          <button type="button" className={`${s.navItem} ${s.navButton} ${calcOpen ? s.navActive : ''}`} onClick={() => setCalcOpen(true)} aria-haspopup="dialog">
            <Icon name="calc" />
            Campaign Calculator
          </button>
          <div className={s.divider} />
          {TOOLS.filter((t) => t.group === 'help').map(item)}
        </nav>
        <div className={s.profile}>
          {demo ? <div className={s.demo}>Preview mode: Google is not connected</div> : null}
          <div className={s.person}>
            <div className={s.avatar}>
              {user.picture ? <img src={user.picture} alt="" width={36} height={36} referrerPolicy="no-referrer" /> : initials(user.name)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{user.name}</div>
              <div className={s.email}>{user.email}</div>
            </div>
          </div>
          <Button size="small" full onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </aside>
      <CampaignCalculator open={calcOpen} onClose={() => setCalcOpen(false)} />
      <main className={s.main}>
        <div className={s.content}>{children}</div>
        <footer className={s.footer}>
          <div className={s.footerRow}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <LogoMark size={22} />
              <span>CleverAds Operations · © {new Date().getFullYear()}</span>
            </div>
            <div>
              Designed &amp; built by <strong style={{ fontWeight: 600, color: 'var(--brand-strong)' }}>Taifur Rahman</strong>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
