jest.mock('@src/logger');
jest.mock('node-fetch', () => ({ __esModule: true, default: jest.fn() }));

import fetch from 'node-fetch';
import { getAvailableMapLayers } from './map';

const fetchMock = fetch as unknown as jest.Mock;

const appSetup = {
  configuration: {
    mapfull: { conf: { layers: [{ id: 1, name: 'Layer 1' }], plugins: [] } },
  },
};

describe('getAvailableMapLayers', () => {
  const originalDomains = process.env.ALLOWED_IFRAME_DOMAINS;

  beforeEach(() => {
    process.env.ALLOWED_IFRAME_DOMAINS =
      'https://kartat.tampere.fi maps.example.com https://*.wild.example.com http://localhost:9000';
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ json: async () => appSetup });
  });

  afterAll(() => {
    if (originalDomains === undefined) {
      delete process.env.ALLOWED_IFRAME_DOMAINS;
    } else {
      process.env.ALLOWED_IFRAME_DOMAINS = originalDomains;
    }
  });

  it.each([
    [
      'https://kartat.tampere.fi/?lang=fi&uuid=123',
      'https://kartat.tampere.fi/action?action_route=GetAppSetup&lang=fi&uuid=123',
    ],
    [
      'https://kartat.tampere.fi/published/fi/123',
      'https://kartat.tampere.fi/published/fi/123/action?action_route=GetAppSetup&',
    ],
    [
      'https://user:pass@kartat.tampere.fi/x#',
      'https://kartat.tampere.fi/x/action?action_route=GetAppSetup&',
    ],
    [
      'https://maps.example.com/?uuid=1',
      'https://maps.example.com/action?action_route=GetAppSetup&uuid=1',
    ],
    [
      'https://a.wild.example.com/?uuid=1',
      'https://a.wild.example.com/action?action_route=GetAppSetup&uuid=1',
    ],
    [
      'http://localhost:9000/?uuid=1',
      'http://localhost:9000/action?action_route=GetAppSetup&uuid=1',
    ],
  ])('fetches layers from allowed server: %s', async (url, expected) => {
    await expect(getAvailableMapLayers(url)).resolves.toEqual([
      { id: 1, name: 'Layer 1' },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(expected, { redirect: 'error' });
  });

  it.each([
    'http://127.0.0.1:1/#',
    'http://169.254.169.254/latest/meta-data/#',
    'http://kartat.tampere.fi/',
    'https://kartat.tampere.fi:8443/',
    'https://kartat.tampere.fi.evil.com/',
    'https://kartat.tampere.fi@evil.com/',
    'https://evil.com\\@kartat.tampere.fi/',
    'https://evilwild.example.com/',
    'http://localhost:3000/',
    'file:///etc/passwd',
    'not a url',
  ])('makes no request to disallowed server: %s', async (url) => {
    await expect(getAvailableMapLayers(url)).rejects.toMatchObject({
      status: 400,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['', "''", '*', 'https:', 'https://*'])(
    'allows nothing with ALLOWED_IFRAME_DOMAINS: %p',
    async (domains) => {
      process.env.ALLOWED_IFRAME_DOMAINS = domains;
      await expect(
        getAvailableMapLayers('https://kartat.tampere.fi/'),
      ).rejects.toMatchObject({ status: 400 });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('does not reveal the original error', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1:443'));
    await expect(
      getAvailableMapLayers('https://kartat.tampere.fi/'),
    ).rejects.toMatchObject({
      status: 500,
      message: 'Unable to fetch map layers',
    });
  });

  it('responds with not found when the map does not exist', async () => {
    fetchMock.mockResolvedValue({ json: async () => ({}) });
    await expect(
      getAvailableMapLayers('https://kartat.tampere.fi/'),
    ).rejects.toMatchObject({ status: 404 });
  });
});
