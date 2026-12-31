import { MapLayer } from '@interfaces/survey';
import logger from '@src/logger';
import { sortedBaseLayersFirst } from '@src/mapUtils';
import fetch, { Response } from 'node-fetch';
import { BadRequestError, InternalServerError, NotFoundError } from '../error';
import { parseAllowedMapUrl } from './mapUrl';

const oskariLayerSelectionPluginId =
  'Oskari.mapframework.bundle.mapmodule.plugin.LayerSelectionPlugin' as const;
interface OskariLayerSelectionPlugin {
  id: typeof oskariLayerSelectionPluginId;
  config: {
    defaultBaseLayer: number;
    baseLayers: number[];
  };
}

type OskariPlugin = Record<string, any> & OskariLayerSelectionPlugin;

interface OskariAppSetup {
  configuration: {
    mapfull: {
      conf: {
        layers: MapLayer[];
        plugins: OskariPlugin[];
      };
    };
  };
}

export async function getAvailableMapLayers(
  mapUrl: string,
): Promise<MapLayer[]> {
  if (!mapUrl) {
    return [];
  }
  const url = parseAllowedMapUrl(mapUrl);
  if (!url) {
    throw new BadRequestError('Map URL is not allowed');
  }
  // Build the request URL without possible trailing slash, credentials and hash
  const actionUrl = new URL(
    `${url.origin}${url.pathname.replace(/\/$/, '')}/action`,
  );
  actionUrl.search = `action_route=GetAppSetup&${url.search.slice(1)}`;
  try {
    // Don't follow redirects, as they could lead outside the allowed servers
    const response: Response = await fetch(actionUrl.href, {
      redirect: 'error',
    });
    const responseJson = (await response.json()) as OskariAppSetup;

    const baseLayers =
      responseJson.configuration?.mapfull?.conf?.plugins?.find(
        (plugin) => plugin.id === oskariLayerSelectionPluginId,
      )?.config.baseLayers ?? [];
    const layers = sortedBaseLayersFirst(
      baseLayers,
      responseJson.configuration?.mapfull?.conf?.layers?.map(
        ({ id, name }) => ({
          id,
          name:
            typeof name === 'string'
              ? name
              : // For user-created datasets, the name might be a localized object instead of a string.
                // In this case, just pick the first one available
                Object.keys(name).length > 0
                ? name[Object.keys(name)[0]]
                : '<untitled layer>',
        }),
      ),
    );

    // For non-existent UUIDs the full layer path won't exist in the response object
    if (!layers) {
      throw new NotFoundError('Map not found');
    }
    return layers;
  } catch (error) {
    if (error instanceof NotFoundError || error.code === 'ENOTFOUND') {
      throw new NotFoundError('Map not found');
    }
    // The original error might reveal details about the network or the response - only log it
    logger.error(`Error fetching map layers: ${error}`);
    throw new InternalServerError('Unable to fetch map layers');
  }
}
