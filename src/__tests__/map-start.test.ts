import { mapStart } from '@/lib/map-start';

describe('mapStart', () => {
  it('centers on and zooms into a saved pin', () => {
    expect(mapStart(40.1772, 44.5035)).toMatchObject({
      latitude: 40.1772,
      longitude: 44.5035,
      zoom: 14,
      latitudeDelta: 0.05,
      longitudeDelta: 0.05,
    });
  });

  it('uses the confirmed region instead of the Sahara fallback', () => {
    expect(
      mapStart(null, null, { latitude: 40.1772, longitude: 44.5035 }),
    ).toMatchObject({
      latitude: 40.1772,
      longitude: 44.5035,
      zoom: 11,
      latitudeDelta: 0.3,
      longitudeDelta: 0.3,
    });
  });

  it('falls back to a wide world view when there is no pin or region', () => {
    expect(mapStart(null, null, null)).toMatchObject({
      latitude: 20,
      longitude: 0,
      zoom: 1.5,
      latitudeDelta: 90,
      longitudeDelta: 90,
    });
  });
});
