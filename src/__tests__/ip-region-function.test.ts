import { regionFromCf } from '../../functions/geo/ip-region';

describe('Cloudflare edge region payload', () => {
  it('maps and rounds edge geo properties', () => {
    expect(
      regionFromCf({
        country: 'de',
        city: 'Berlin',
        region: 'Berlin',
        latitude: '52.520008',
        longitude: '13.404954',
      }),
    ).toEqual({
      success: true,
      countryCode: 'DE',
      city: 'Berlin',
      region: 'Berlin',
      latitude: 52.52,
      longitude: 13.4,
    });
  });

  it('reports unavailable without a usable country', () => {
    expect(regionFromCf(undefined)).toEqual({ success: false, reason: 'unavailable' });
    expect(regionFromCf({ country: null })).toEqual({ success: false, reason: 'unavailable' });
    expect(regionFromCf({ country: 'XX' })).toEqual({ success: false, reason: 'unavailable' });
    expect(regionFromCf({ country: 'DEU' })).toEqual({ success: false, reason: 'unavailable' });
  });

  it('drops malformed coordinates and trims padded fields', () => {
    expect(
      regionFromCf({
        country: ' am ',
        city: '  Yerevan ',
        latitude: '200',
        longitude: 'not-a-number',
      }),
    ).toEqual({
      success: true,
      countryCode: 'AM',
      city: 'Yerevan',
      region: '',
      latitude: null,
      longitude: null,
    });
  });
});
