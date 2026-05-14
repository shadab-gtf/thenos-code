import { promises as fs } from "node:fs";
import path from "node:path";
import { chromium, devices, type Browser, type BrowserContext, type Page } from "playwright";
import type { AnalysisFinding } from "../types/analysis";
import type { RuntimeRouteResult, RuntimeScanOptions, RuntimeScanReport } from "../types/intelligence";
import { findingId } from "../utils/hash";

interface BrowserTiming {
  readonly navigationStart: number;
  readonly domContentLoadedEventEnd: number;
  readonly loadEventEnd: number;
}

export class RouteScanner {
  public async scan(options: RuntimeScanOptions): Promise<RuntimeScanReport> {
    await fs.mkdir(options.screenshotDirectory, { recursive: true });

    const browser = await chromium.launch({
      headless: true
    });

    try {
      const context = await this.createContext(browser, options);
      const routes: RuntimeRouteResult[] = [];

      for (const route of options.routes) {
        routes.push(await this.scanRoute(context, options, route));
      }

      await context.close();

      return {
        generatedAt: new Date().toISOString(),
        baseUrl: options.baseUrl,
        routes,
        findings: this.buildFindings(options.baseUrl, routes)
      };
    } finally {
      await browser.close();
    }
  }

  private async createContext(browser: Browser, options: RuntimeScanOptions): Promise<BrowserContext> {
    const context = options.mobile
      ? await browser.newContext({
          ...devices["Pixel 7"],
          ignoreHTTPSErrors: true
        })
      : await browser.newContext({
          viewport: { width: 1440, height: 960 },
          ignoreHTTPSErrors: true
        });

    if (options.networkProfile !== "none") {
      const page = await context.newPage();
      const client = await context.newCDPSession(page);
      await client.send("Network.enable");
      await client.send("Network.emulateNetworkConditions", this.networkConditions(options.networkProfile));
      await page.close();
    }

    return context;
  }

  private async scanRoute(
    context: BrowserContext,
    options: RuntimeScanOptions,
    route: string
  ): Promise<RuntimeRouteResult> {
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    const start = Date.now();
    const url = new URL(route, options.baseUrl).toString();

    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });

    page.on("requestfailed", (request) => {
      const failure = request.failure();
      failedRequests.push(`${request.url()}${failure ? `: ${failure.errorText}` : ""}`);
    });

    if (options.cpuThrottleRate > 1) {
      const client = await context.newCDPSession(page);
      await client.send("Emulation.setCPUThrottlingRate", { rate: options.cpuThrottleRate });
    }

    try {
      const response = await page.goto(url, {
        waitUntil: "load",
        timeout: options.timeoutMs
      });
      const durationMs = Date.now() - start;
      const timing = await this.readTiming(page);
      const screenshotPath = path.join(options.screenshotDirectory, this.screenshotName(route, options.mobile));
      await page.screenshot({
        path: screenshotPath,
        fullPage: true
      });

      return {
        route,
        url,
        ...(response ? { statusCode: response.status() } : {}),
        durationMs,
        domContentLoadedMs: this.relativeTiming(timing.navigationStart, timing.domContentLoadedEventEnd),
        loadEventMs: this.relativeTiming(timing.navigationStart, timing.loadEventEnd),
        screenshotPath,
        consoleErrors,
        failedRequests
      };
    } finally {
      await page.close();
    }
  }

  private networkConditions(profile: RuntimeScanOptions["networkProfile"]): {
    readonly offline: boolean;
    readonly latency: number;
    readonly downloadThroughput: number;
    readonly uploadThroughput: number;
  } {
    if (profile === "slow-3g") {
      return {
        offline: false,
        latency: 400,
        downloadThroughput: (500 * 1024) / 8,
        uploadThroughput: (500 * 1024) / 8
      };
    }

    return {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8
    };
  }

  private async readTiming(page: Page): Promise<BrowserTiming> {
    const raw = await page.evaluate<string>(
      "JSON.stringify({ navigationStart: performance.timing.navigationStart, domContentLoadedEventEnd: performance.timing.domContentLoadedEventEnd, loadEventEnd: performance.timing.loadEventEnd })"
    );
    const parsed: unknown = JSON.parse(raw);

    if (typeof parsed === "object" && parsed !== null) {
      const timingRecord = parsed as Record<string, unknown>;
      const navigationStart = timingRecord.navigationStart;
      const domContentLoadedEventEnd = timingRecord.domContentLoadedEventEnd;
      const loadEventEnd = timingRecord.loadEventEnd;

      if (
        typeof navigationStart === "number" &&
        typeof domContentLoadedEventEnd === "number" &&
        typeof loadEventEnd === "number"
      ) {
        return {
          navigationStart,
          domContentLoadedEventEnd,
          loadEventEnd
        };
      }
    }

    return {
      navigationStart: 0,
      domContentLoadedEventEnd: 0,
      loadEventEnd: 0
    };
  }

  private relativeTiming(start: number, end: number): number {
    if (start <= 0 || end <= 0 || end < start) {
      return 0;
    }

    return Math.round(end - start);
  }

  private screenshotName(route: string, mobile: boolean): string {
    const normalized = route.replace(/[^a-z0-9]+/giu, "-").replace(/^-|-$/gu, "") || "root";
    return `${normalized}-${mobile ? "mobile" : "desktop"}.png`;
  }

  private buildFindings(baseUrl: string, routes: readonly RuntimeRouteResult[]): readonly AnalysisFinding[] {
    const findings: AnalysisFinding[] = [];

    for (const route of routes) {
      if (route.statusCode && route.statusCode >= 400) {
        findings.push({
          id: findingId(["runtime-status", baseUrl, route.route, String(route.statusCode)]),
          title: "Route returned failing status",
          category: "runtime",
          severity: route.statusCode >= 500 ? "critical" : "warning",
          impact: "high",
          evidence: `${route.url} returned HTTP ${route.statusCode}.`,
          recommendation: "Fix the route response before applying visual or performance optimizations."
        });
      }

      if (route.consoleErrors.length > 0) {
        findings.push({
          id: findingId(["runtime-console", baseUrl, route.route, String(route.consoleErrors.length)]),
          title: "Console errors detected",
          category: "runtime",
          severity: "warning",
          impact: "high",
          evidence: `${route.route} emitted ${route.consoleErrors.length} console error(s).`,
          recommendation: "Resolve runtime console errors before accepting patches that depend on route behavior."
        });
      }

      if (route.failedRequests.length > 0) {
        findings.push({
          id: findingId(["runtime-requests", baseUrl, route.route, String(route.failedRequests.length)]),
          title: "Failed network requests detected",
          category: "runtime",
          severity: "warning",
          impact: "high",
          evidence: `${route.route} had ${route.failedRequests.length} failed request(s).`,
          recommendation: "Fix failing requests or mark them as expected before comparing performance and visual results."
        });
      }

      if (route.loadEventMs > 4_000) {
        findings.push({
          id: findingId(["runtime-load", baseUrl, route.route, String(route.loadEventMs)]),
          title: "Slow route load event",
          category: "runtime",
          severity: route.loadEventMs > 7_000 ? "critical" : "warning",
          impact: "high",
          evidence: `${route.route} load event completed in ${route.loadEventMs}ms.`,
          recommendation: "Profile blocking scripts, heavy route chunks, image priority, and server response before refactoring UI code.",
          metrics: [
            {
              label: "Load event",
              before: `${route.loadEventMs}ms`,
              after: "<2500ms"
            }
          ]
        });
      }
    }

    return findings;
  }
}
