import { promises as fs } from "node:fs";
import { PNG } from "pngjs";
import type { AnalysisFinding } from "../types/analysis";
import type { VisualComparisonReport } from "../types/intelligence";
import { findingId } from "../utils/hash";

export interface VisualRegressionOptions {
  readonly baselinePath: string;
  readonly currentPath: string;
  readonly diffPath?: string;
  readonly threshold: number;
  readonly maxDiffRatio: number;
}

export class VisualRegression {
  public async compare(options: VisualRegressionOptions): Promise<VisualComparisonReport> {
    const { default: pixelmatch } = await import("pixelmatch");
    const baseline = PNG.sync.read(await fs.readFile(options.baselinePath));
    const current = PNG.sync.read(await fs.readFile(options.currentPath));

    if (baseline.width !== current.width || baseline.height !== current.height) {
      return this.dimensionMismatch(options, baseline.width, baseline.height, current.width, current.height);
    }

    const diff = new PNG({
      width: baseline.width,
      height: baseline.height
    });
    const diffPixels = pixelmatch(
      baseline.data,
      current.data,
      diff.data,
      baseline.width,
      baseline.height,
      {
        threshold: options.threshold
      }
    );
    const totalPixels = baseline.width * baseline.height;
    const diffRatio = totalPixels === 0 ? 0 : diffPixels / totalPixels;

    if (options.diffPath) {
      await fs.writeFile(options.diffPath, PNG.sync.write(diff));
    }

    const passed = diffRatio <= options.maxDiffRatio;
    const findings = passed
      ? []
      : [
          {
            id: findingId(["visual-regression", options.baselinePath, options.currentPath, String(diffPixels)]),
            title: "Visual regression threshold exceeded",
            category: "visual",
            severity: diffRatio > options.maxDiffRatio * 2 ? "critical" : "warning",
            impact: "high",
            evidence: `${diffPixels} pixels changed (${(diffRatio * 100).toFixed(2)}%).`,
            recommendation: "Review the diff image and validate clipping, overflow, z-index, spacing, and responsive stability before accepting the patch.",
            metrics: [
              {
                label: "Pixel diff",
                before: `${(diffRatio * 100).toFixed(2)}%`,
                after: `<${(options.maxDiffRatio * 100).toFixed(2)}%`
              }
            ]
          } satisfies AnalysisFinding
        ];

    return {
      generatedAt: new Date().toISOString(),
      baselinePath: options.baselinePath,
      currentPath: options.currentPath,
      width: baseline.width,
      height: baseline.height,
      diffPixels,
      diffRatio,
      passed,
      ...(options.diffPath ? { diffPath: options.diffPath } : {}),
      findings
    };
  }

  private dimensionMismatch(
    options: VisualRegressionOptions,
    baselineWidth: number,
    baselineHeight: number,
    currentWidth: number,
    currentHeight: number
  ): VisualComparisonReport {
    return {
      generatedAt: new Date().toISOString(),
      baselinePath: options.baselinePath,
      currentPath: options.currentPath,
      width: currentWidth,
      height: currentHeight,
      diffPixels: 0,
      diffRatio: 1,
      passed: false,
      findings: [
        {
          id: findingId(["visual-dimension-mismatch", options.baselinePath, options.currentPath]),
          title: "Screenshot dimensions changed",
          category: "visual",
          severity: "critical",
          impact: "high",
          evidence: `Baseline ${baselineWidth}x${baselineHeight}, current ${currentWidth}x${currentHeight}.`,
          recommendation: "Compare the same viewport and device profile before interpreting pixel differences."
        }
      ]
    };
  }
}
