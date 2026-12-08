import { GeoJSONWithCRS } from '@interfaces/geojson';
import {
  MapQuestionSelectionType,
  SurveyGeoBudgetingQuestion,
  SurveyMapQuestion,
} from '@interfaces/survey';
import { Feature, LineString, Point, Polygon } from 'geojson';
import parseCSSColor from 'parse-css-color';
import logger from '@src/logger';
import puppeteer, {
  Browser,
  BrowserContext,
  Page,
  TimeoutError,
} from 'puppeteer';
import { getAvailableMapLayers } from './map';

/**
 * Oskari needs to be declared, because it is available as a global variable inside
 * Puppeteer's evaluation context.
 */
declare const Oskari: any;

const networkIdleTimeout = process.env.PUPPETEER_NETWORK_IDLE_TIMEOUT
  ? Number(process.env.PUPPETEER_NETWORK_IDLE_TIMEOUT)
  : 10000;

/** Max time for loading the map page - Oskari can be slow to load on low-end servers */
const navigationTimeout = process.env.PUPPETEER_NAVIGATION_TIMEOUT
  ? Number(process.env.PUPPETEER_NAVIGATION_TIMEOUT)
  : 120000;

export interface ScreenshotJobData {
  mapUrl: string;
  answers?: {
    sectionId: number;
    index: number;
    feature: GeoJSONWithCRS<Feature<Point | LineString | Polygon>>;
    visibleLayerIds: number[];
    question: SurveyMapQuestion | SurveyGeoBudgetingQuestion;
    /** Resolved marker icon SVG for point answers, null for the default marker */
    markerIcon: string | null;
  }[];
}

export interface ScreenshotJobReturnData {
  sectionId: number;
  index: number;
  image: Buffer;
  layerNames: string[];
}

// Default feature style
const defaultFeatureStyle = {
  stroke: {
    color: 'rgba(0,0,0)',
    width: 10,
  },
  fill: {
    color: 'rgba(0,0,0,0.3)',
  },
};

/** Size of custom marker icons in report screenshots */
const MARKER_ICON_SIZE = 128;
/** Maximum zoom level of report screenshots */
const SCREENSHOT_ZOOM_LEVEL = 11;

function getFeatureStyle(
  selectionType: MapQuestionSelectionType,
  question: SurveyMapQuestion | SurveyGeoBudgetingQuestion,
) {
  // Use default style for points
  if (selectionType === 'point') {
    return defaultFeatureStyle;
  }
  // Get feature style from question
  const style =
    question.type === 'map' ? question.featureStyles?.[selectionType] : null;
  // If no style is defined, use default
  if (!style) {
    return defaultFeatureStyle;
  }
  // Parse & calculate fill color with a fixed opacity from the stroke color
  const parsedStrokeColor = parseCSSColor(style.strokeColor);
  const fillColor = parsedStrokeColor
    ? `rgba(${parsedStrokeColor.values.join(',')}, 0.3)`
    : defaultFeatureStyle.fill.color;
  return {
    stroke: {
      color: style.strokeColor || defaultFeatureStyle.stroke.color,
      width: 10,
      lineDash:
        style.strokeStyle === 'dashed'
          ? [30, 10]
          : style.strokeStyle === 'dotted'
            ? [0, 14]
            : null,
      lineCap: style.strokeStyle === 'dashed' ? 'butt' : 'round',
    },
    fill: {
      color: fillColor,
    },
  };
}

async function generateScreenshots({
  page,
  data,
}: {
  page: Page;
  data: ScreenshotJobData;
}) {
  const { mapUrl, answers } = data;
  const returnData: ScreenshotJobReturnData[] = [];

  const availableMapLayers = await getAvailableMapLayers(mapUrl);

  // Setting a real user agent _might_ make requests flow faster
  await page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.100 Safari/537.36',
  );

  await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 1 });
  const start = Date.now();
  try {
    await page.goto(mapUrl, {
      waitUntil: 'networkidle0',
      timeout: navigationTimeout,
    });
  } catch (error) {
    // The network might never become fully idle (e.g. map tiles keep loading) - continue if Oskari is ready
    if (!(error instanceof TimeoutError)) {
      throw error;
    }
    logger.warn(`Map page network did not become idle: ${error.message}`);
  }
  // Wait until Oskari is ready to handle the requests used below
  await page.waitForFunction(
    () =>
      typeof Oskari !== 'undefined' &&
      Oskari.getSandbox?.()?.hasHandler?.('MapModulePlugin.AddMarkerRequest'),
    { timeout: navigationTimeout, polling: 500 },
  );
  logger.debug(`Map page loaded in ${Date.now() - start} ms`);

  // Open the index map if enabled
  await page.evaluate(() => {
    // @ts-ignore
    document.querySelector('.indexmapToggle button')?.click();
    document.querySelector('.indexmapToggle')?.remove();
  });

  for (const answer of answers) {
    // Prepare the window for the next screenshot
    await page.evaluate(
      ({
        visibleLayerIds,
        feature,
        featureStyle,
        markerIcon,
        markerIconSize,
        screenshotZoomLevel,
      }) => {
        const sandbox = Oskari.getSandbox();

        sandbox
          .getMap()
          .getLayers()
          .map((layer) => layer.getId())
          .forEach((layerId) => {
            sandbox.postRequestByName(
              'MapModulePlugin.MapLayerVisibilityRequest',
              [layerId, visibleLayerIds.includes(layerId)],
            );
          });
        // Clear any previous features or markers
        sandbox.postRequestByName(
          'MapModulePlugin.RemoveFeaturesFromMapRequest',
          [],
        );
        sandbox.postRequestByName('MapModulePlugin.RemoveMarkersRequest', []);

        if (feature.geometry.type === 'Point') {
          // In case of adding a point, create a marker and zoom to it
          sandbox.postRequestByName('MapModulePlugin.AddMarkerRequest', [
            {
              x: feature.geometry.coordinates[0],
              y: feature.geometry.coordinates[1],
              shape: markerIcon ?? 0,
              offsetX: 0,
              offsetY: 0,
              size: markerIcon ? markerIconSize : 12,
            },
          ]);
          sandbox.postRequestByName('MapMoveRequest', [
            feature.geometry.coordinates[0],
            feature.geometry.coordinates[1],
            screenshotZoomLevel,
          ]);
        } else {
          // Otherwise, add the feature to the map and zoom to it
          sandbox.postRequestByName('MapModulePlugin.AddFeaturesToMapRequest', [
            { type: 'FeatureCollection', features: [feature] },
            {
              clearPrevious: true,
              featureStyle,
            },
          ]);
          sandbox.postRequestByName('MapModulePlugin.ZoomToFeaturesRequest', [
            { maxZoomLevel: screenshotZoomLevel },
          ]);
        }
      },
      {
        visibleLayerIds: answer.visibleLayerIds,
        feature: answer.feature as any,
        featureStyle: getFeatureStyle(
          answer.feature.geometry.type === 'Point'
            ? 'point'
            : answer.feature.geometry.type === 'LineString'
              ? 'line'
              : 'area',
          answer.question,
        ),
        markerIcon: answer.markerIcon,
        markerIconSize: MARKER_ICON_SIZE,
        screenshotZoomLevel: SCREENSHOT_ZOOM_LEVEL,
      },
    );
    try {
      await page.waitForNetworkIdle({ timeout: networkIdleTimeout });
    } catch (_error) {
      // Ignore timeout errors
    }

    // Make sure the tiles get rendered after network becomes idle
    await new Promise((resolve) => setTimeout(resolve, 3000));
    // Puppeteer >= 22 returns a Uint8Array - convert it to a Buffer so that base64 encoding works
    const image = Buffer.from(
      await page.screenshot({
        type: 'png',
        captureBeyondViewport: false,
      }),
    );

    returnData.push({
      sectionId: answer.sectionId,
      index: answer.index,
      image,
      layerNames: answer.visibleLayerIds
        .map(
          (layerId) =>
            availableMapLayers.find((layer) => layer.id === layerId)?.name,
        )
        .filter(Boolean),
    });
  }

  return returnData;
}

/** How many screenshot jobs can be run at the same time */
const maxConcurrency = process.env.PUPPETEER_CLUSTER_MAX_CONCURRENCY
  ? Number(process.env.PUPPETEER_CLUSTER_MAX_CONCURRENCY)
  : 2;
/** Max time for launching the browser */
const browserLaunchTimeout = 60000;
/** Max time for opening a new browser context & page */
const pageOpenTimeout = 30000;
/** Max time for closing the browser before its process is killed */
const browserCloseTimeout = 5000;
/** Max time for a single screenshot job */
const jobTimeout = 600000;

const browserLaunchOptions = {
  defaultViewport: null,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-setuid-sandbox',
    '--disable-accelerated-2d-canvas',
    '--no-first-run',
    '--no-zygote',
    '--proxy-server=direct://',
    '--proxy-bypass-list=*',
  ],
};

let browser: Browser | null = null;
let browserLaunch: Promise<Browser> | null = null;

let activeJobs = 0;
const jobQueue: (() => void)[] = [];

/**
 * Rejects if the promise doesn't settle within given time
 */
async function withTimeout<T>(
  promise: Promise<T>,
  timeout: number,
  description: string,
) {
  let timer: NodeJS.Timeout;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(new Error(`${description} timed out after ${timeout} ms`)),
          timeout,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Closes the current browser. If it doesn't close in time, its process is killed
 * so that hung Chromium processes don't pile up.
 */
async function closeBrowser() {
  const currentBrowser = browser;
  browser = null;
  if (!currentBrowser) {
    return;
  }
  try {
    await withTimeout(
      currentBrowser.close(),
      browserCloseTimeout,
      'Closing browser',
    );
  } catch (error) {
    logger.warn(`Unable to close browser, killing the process: ${error}`);
    currentBrowser.process()?.kill('SIGKILL');
  }
}

/**
 * Returns the shared browser, (re)launching it if needed.
 */
async function getBrowser() {
  if (browser?.connected) {
    return browser;
  }
  if (!browserLaunch) {
    browserLaunch = (async () => {
      await closeBrowser();
      const start = Date.now();
      const newBrowser = await withTimeout(
        puppeteer.launch(browserLaunchOptions),
        browserLaunchTimeout,
        'Launching browser',
      );
      newBrowser.on('disconnected', () => {
        if (browser === newBrowser) {
          logger.warn('Screenshot browser disconnected');
          browser = null;
        }
      });
      logger.debug(`Launched screenshot browser in ${Date.now() - start} ms`);
      browser = newBrowser;
      return newBrowser;
    })().finally(() => {
      browserLaunch = null;
    });
  }
  return browserLaunch;
}

/**
 * Opens a new page in an isolated browser context. Restarts the browser and tries once more on failure.
 */
async function openPage() {
  for (let attempt = 1; ; attempt++) {
    let context: BrowserContext | null = null;
    try {
      const currentBrowser = await getBrowser();
      context = await withTimeout(
        currentBrowser.createBrowserContext(),
        pageOpenTimeout,
        'Creating browser context',
      );
      const page = await withTimeout(
        context.newPage(),
        pageOpenTimeout,
        'Opening page',
      );
      return { context, page };
    } catch (error) {
      context?.close().catch(() => {});
      if (attempt >= 2) {
        throw error;
      }
      logger.warn(`Unable to open browser page, restarting browser: ${error}`);
      await closeBrowser();
    }
  }
}

/**
 * Waits until the job can be run within the concurrency limit
 */
async function acquireJobSlot() {
  if (activeJobs < maxConcurrency) {
    activeJobs += 1;
    return;
  }
  // The slot is handed over directly from the finishing job
  await new Promise<void>((resolve) => jobQueue.push(resolve));
}

function releaseJobSlot() {
  const next = jobQueue.shift();
  if (next) {
    next();
  } else {
    activeJobs -= 1;
  }
}

/**
 * Launches the browser used for taking screenshots of the map answer entries.
 * Failure is not fatal, as the browser is relaunched when needed.
 */
export async function initializeScreenshotBrowser() {
  try {
    await getBrowser();
  } catch (error) {
    logger.error(`Unable to launch screenshot browser: ${error}`);
  }
}

/**
 * Get screenshots for given details.
 * @param jobData Job data
 * @returns Screenshot images
 */
export async function getScreenshots(jobData: ScreenshotJobData) {
  // Don't bother starting Puppeteer if there are no map answers
  if (!jobData.answers.length) {
    return [];
  }
  await acquireJobSlot();
  try {
    const { context, page } = await openPage();
    try {
      return await withTimeout(
        generateScreenshots({ page, data: jobData }),
        jobTimeout,
        'Taking screenshots',
      );
    } catch (error) {
      // A hung or crashed browser is restarted for the next job
      if (!browser?.connected || String(error).includes('timed out')) {
        await closeBrowser();
      }
      throw error;
    } finally {
      await withTimeout(
        context.close(),
        browserCloseTimeout,
        'Closing browser context',
      ).catch(() => {});
    }
  } finally {
    releaseJobSlot();
  }
}
