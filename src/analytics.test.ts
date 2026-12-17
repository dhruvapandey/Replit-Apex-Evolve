import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPlaySession,
  getAnalyticsConsent,
  setAnalyticsConsent,
  validGoogleMeasurementId,
} from './analytics';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

describe('game analytics', () => {
  it('accepts only GA4 measurement identifiers', () => {
    expect(validGoogleMeasurementId('G-ABC123XYZ')).toBe(true);
    expect(validGoogleMeasurementId('UA-1234')).toBe(false);
    expect(validGoogleMeasurementId('G-bad')).toBe(false);
  });

  it('counts repeat play sessions without creating a personal identifier', () => {
    const storage = memoryStorage();
    expect(createPlaySession(storage)).toEqual({ sessionNumber: 1, returningPlayer: false });
    expect(createPlaySession(storage)).toEqual({ sessionNumber: 2, returningPlayer: true });
  });

  it('persists an explicit analytics choice', () => {
    const storage = memoryStorage();
    expect(getAnalyticsConsent(storage)).toBe('unknown');
    setAnalyticsConsent('denied', storage);
    expect(getAnalyticsConsent(storage)).toBe('denied');
  });

  it('keeps analytics off when a mobile invite opens with blocked storage', () => {
    const denied = () => { throw new Error('Storage blocked'); };
    expect(getAnalyticsConsent({ getItem: denied })).toBe('denied');
    expect(() => setAnalyticsConsent('granted', { setItem: denied })).not.toThrow();
  });
});

describe('Google tag delivery', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function browser() {
    vi.resetModules();
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123456');
    vi.stubEnv('VITE_DISTRIBUTION', 'web');
    const appendChild = vi.fn();
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { location: new URL('https://example.org/?room=PRIVATE&utm_source=invite') });
    vi.stubGlobal('document', {
      referrer: 'https://example.org/?room=PRIVATE',
      createElement: () => ({}),
      head: { appendChild },
    });
    return { analytics: await import('./analytics'), storage, appendChild };
  }

  it('does not load Google or count sessions before opt-in or after declining', async () => {
    const { analytics, storage, appendChild } = await browser();
    expect(analytics.initializeAnalytics()).toBe(false);
    analytics.setAnalyticsConsent('denied');
    expect(analytics.initializeAnalytics()).toBe(false);
    analytics.trackGameStarted({ mode: 'duel', arena: 'delhi', wave: 1 });
    expect(analytics.trackEvent('online_match_start')).toBe(false);
    expect(appendChild).not.toHaveBeenCalled();
    expect(window.dataLayer).toBeUndefined();
    expect(createPlaySession(storage).sessionNumber).toBe(1);
  });

  it('queues real gtag commands exactly once on opt-in and excludes invite codes', async () => {
    const { analytics, appendChild } = await browser();
    analytics.setAnalyticsConsent('granted');
    expect(analytics.initializeAnalytics()).toBe(false);
    expect(appendChild).toHaveBeenCalledExactlyOnceWith({
      async: true, src: 'https://www.googletagmanager.com/gtag/js?id=G-TEST123456',
    });
    analytics.trackEvent('online_match_start', { game_mode: 'delhi_ai', round: 1 });
    const commands = window.dataLayer!.map(command => {
      expect(Object.prototype.toString.call(command)).toBe('[object Arguments]');
      return Array.from(command as IArguments);
    });
    expect(commands).toEqual([
      ['js', expect.any(Date)],
      ['config', 'G-TEST123456', expect.objectContaining({
        send_page_view: true, allow_google_signals: false, allow_ad_personalization_signals: false,
        page_location: 'https://example.org/?utm_source=invite',
        page_referrer: 'https://example.org/',
      })],
      ['event', 'online_match_start', { game_mode: 'delhi_ai', round: 1 }],
    ]);
  });

  it('initializes for a returning player who previously opted in', async () => {
    const { analytics, storage, appendChild } = await browser();
    storage.setItem('apex-evolve:analytics-consent:v1', 'granted');
    expect(analytics.initializeAnalytics()).toBe(true);
    expect(appendChild).toHaveBeenCalledTimes(1);
  });

  it('keeps play working if storage fills up after opting in', async () => {
    const { analytics, storage } = await browser();
    analytics.setAnalyticsConsent('granted');
    storage.setItem = () => { throw new Error('Storage full'); };
    analytics.trackGameStarted({ mode: 'duel', arena: 'delhi', wave: 1 });
    const start = Array.from(window.dataLayer![2] as IArguments);
    expect(start).toEqual(['event', 'game_session_start', { game_mode: 'duel', arena_id: 'delhi' }]);
  });
});
