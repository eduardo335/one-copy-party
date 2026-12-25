import { describe, expect, it } from 'vitest';
import { parseSteamGamesXml, parseSteamIdentifier } from '@/lib/steam/owned-client';
import { parseSteamStorePayload } from '@/lib/steam/store-client';

describe('parseSteamStorePayload', () => {
  it('converts KRW final price from hundredths of a won and detects Remote Play Together (44)', () => {
    const snap = parseSteamStorePayload(728880, {
      '728880': {
        success: true,
        data: {
          steam_appid: 728880,
          name: 'Overcooked! 2',
          is_free: false,
          price_overview: { currency: 'KRW', initial: 2600000, final: 650000, discount_percent: 75 },
          categories: [{ id: 38 }, { id: 39 }, { id: 44 }, { id: 28 }],
        },
      },
    });
    expect(snap).not.toBeNull();
    expect(snap?.priceKrw).toBe(6500);
    expect(snap?.initialPriceKrw).toBe(26000);
    expect(snap?.discountPercent).toBe(75);
    expect(snap?.steamHasRemotePlay).toBe(true);
    expect(snap?.steamHasOnlineCoop).toBe(true);
    expect(snap?.steamHasSharedSplitCoop).toBe(true);
    expect(snap?.steamControllerSupport).toBe('FULL');
  });

  it('handles free-to-play titles with 0 KRW', () => {
    const snap = parseSteamStorePayload(1172470, {
      '1172470': {
        success: true,
        data: { steam_appid: 1172470, name: 'Apex Legends', is_free: true, categories: [{ id: 38 }] },
      },
    });
    expect(snap?.isFree).toBe(true);
    expect(snap?.priceKrw).toBe(0);
    expect(snap?.steamHasRemotePlay).toBe(false);
  });
});

describe('parseSteamIdentifier and parseSteamGamesXml', () => {
  it('parses SteamID64, profile URL, vanity URL, and bare vanity ID', () => {
    expect(parseSteamIdentifier('76561197960287930')).toEqual({
      kind: 'steamid64',
      value: '76561197960287930',
    });
    expect(parseSteamIdentifier('https://steamcommunity.com/profiles/76561197960287930/')).toEqual({
      kind: 'steamid64',
      value: '76561197960287930',
    });
    expect(parseSteamIdentifier('https://steamcommunity.com/id/gabelogannewell?l=korean')).toEqual({
      kind: 'vanity',
      value: 'gabelogannewell',
    });
    expect(parseSteamIdentifier('cool_gamer-12')).toEqual({
      kind: 'vanity',
      value: 'cool_gamer-12',
    });
    expect(parseSteamIdentifier('not valid! @#$')).toBeNull();
  });

  it('distinguishes OK XML, private profile XML, empty gamesList, and missing profile', () => {
    expect(
      parseSteamGamesXml('<gamesList><games><game><appID>728880</appID></game></games></gamesList>')
    ).toEqual({ state: 'OK', appIds: [728880] });

    expect(
      parseSteamGamesXml('<gamesList><privacyState>private</privacyState></gamesList>')
    ).toEqual({ state: 'PRIVATE' });

    expect(parseSteamGamesXml('<gamesList><games></games></gamesList>')).toEqual({
      state: 'PRIVATE',
    });

    expect(
      parseSteamGamesXml('<response><error>The specified profile could not be found.</error></response>')
    ).toEqual({ state: 'NOT_FOUND' });
  });
});
