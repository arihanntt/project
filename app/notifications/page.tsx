'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import MaturityBadge from '@/components/MaturityBadge';
import { useVault } from '@/lib/vault/vault-context';
import { createSupabaseBrowserClient, hasSupabaseConfig } from '@/lib/supabase/client';

interface NotificationRow {
  id: string;
  kind: string;
  read_at: string | null;
  created_at: string;
}

export default function NotificationsPage() {
  const { user, authChecked } = useVault();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [busy, setBusy] = useState(false);

  const fetchNotifications = useCallback(async (): Promise<NotificationRow[]> => {
    if (!user || !hasSupabaseConfig()) return [];
    const supabase = createSupabaseBrowserClient();
    const { data } = await supabase
      .from('notifications')
      .select('id, kind, read_at, created_at')
      .order('created_at', { ascending: false });
    return (data as NotificationRow[] | null) ?? [];
  }, [user]);

  const load = useCallback(async () => {
    setRows(await fetchNotifications());
  }, [fetchNotifications]);

  useEffect(() => {
    let active = true;
    fetchNotifications().then((data) => {
      if (active) setRows(data);
    });
    return () => {
      active = false;
    };
  }, [fetchNotifications]);

  const markRead = async (id: string) => {
    if (!user || !hasSupabaseConfig()) return;
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id);
    await load();
    setBusy(false);
  };

  const remove = async (id: string) => {
    if (!user || !hasSupabaseConfig()) return;
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    await supabase.from('notifications').delete().eq('id', id);
    await load();
    setBusy(false);
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <span className="label-caps">Alerts</span>
            <MaturityBadge level="BETA" />
          </div>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '-0.04em', lineHeight: 1.0 }}>
            Notifications
          </h1>
        </div>
      </div>

      <div style={{ maxWidth: '760px', margin: '0 auto', padding: '32px var(--page-px)' }}>
        {!authChecked ? (
          <div className="card" style={{ padding: '24px' }}>Loading…</div>
        ) : !user ? (
          <div className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>
              Sign in to view server-recorded security and share notifications.
            </p>
            <Link href="/auth/login?next=/notifications" className="btn btn-dark btn-sm" style={{ alignSelf: 'flex-start' }}>
              Sign in
            </Link>
          </div>
        ) : (
          <div className="card">
            <div className="card-header">
              <span style={{ fontWeight: 700, fontSize: '15px' }}>{rows.length} notifications</span>
            </div>
            {rows.length === 0 ? (
              <div style={{ padding: '24px', fontSize: '13px', color: 'var(--text-muted)' }}>No notifications yet.</div>
            ) : (
              <div>
                {rows.map((r) => (
                  <div key={r.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                    <div>
                      <div style={{ fontWeight: r.read_at ? 500 : 700, fontSize: '14px' }}>{r.kind}</div>
                      <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                        {new Date(r.created_at).toLocaleString()} {r.read_at ? '· Read' : '· Unread'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {!r.read_at && (
                        <button onClick={() => markRead(r.id)} disabled={busy} className="btn btn-outline btn-sm">
                          Mark read
                        </button>
                      )}
                      <button onClick={() => remove(r.id)} disabled={busy} className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}>
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
