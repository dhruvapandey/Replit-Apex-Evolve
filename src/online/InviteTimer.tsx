import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { hasReservedSeat, readInviteDeadline } from './client';
import { ONLINE_INVITE_TTL_SECONDS } from './protocol';

export function InviteTimer({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const remaining = expiresAt - current;
      if (remaining > 0) timer = window.setTimeout(tick, Math.ceil(remaining % 1000 || 1000));
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [expiresAt]);

  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const clock = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  return (
    <div className={`invite-timer${seconds <= 30 ? ' urgent' : ''}`} role="timer" aria-label="Invite time remaining">
      <Timer size={18} aria-hidden="true" />
      <span>{seconds ? 'INVITE EXPIRES IN' : 'INVITE EXPIRED'}</span>
      <strong>{clock}</strong>
      <div className="invite-progress" aria-hidden="true">
        <div style={{ transform: `scaleX(${seconds / ONLINE_INVITE_TTL_SECONDS})` }} />
      </div>
    </div>
  );
}

export function GuestInviteTimer({ server, code }: { server: string; code: string }) {
  const [deadline, setDeadline] = useState<number | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    readInviteDeadline(server, code, signal).then(value => {
      if (!signal.aborted && value !== undefined) setDeadline(value > Date.now() ? value : null);
    }).catch(() => {
      // The preview is optional. A network error must not prevent a join or reconnect.
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [server, code]);
  if (deadline === undefined) return null;
  if (deadline === null) return hasReservedSeat(server, code)
    ? <p className="online-form-note">Already joined? Press Join to reconnect.</p>
    : <p className="online-error" role="status">Invite expired or unavailable. Check the code or ask for a new link.</p>;
  return <InviteTimer expiresAt={deadline} />;
}
