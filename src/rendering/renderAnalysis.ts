import type { AnalysisFinding, ProjectScan } from "../types/analysis";
import type { RenderingAnalysisReport, RenderingTimelineEvent, RuntimeScanReport } from "../types/intelligence";
import { findingId } from "../utils/hash";

const layoutReadPattern = /\b(getBoundingClientRect|offsetWidth|offsetHeight|clientWidth|clientHeight|scrollTop|scrollLeft)\b/gu;
const layoutWritePattern = /\b(style\.(width|height|top|left|right|bottom|margin|padding)|classList\.(add|remove|toggle)|setAttribute)\b/gu;
const paintHeavyPattern = /\b(boxShadow|filter|backdropFilter|blur\(|mixBlendMode|clipPath)\b/gu;
const compositeHeavyPattern = /\b(willChange|translate3d|transform|opacity)\b/gu;

export class RenderAnalysis {
  public analyze(scan: ProjectScan, runtimeReport?: RuntimeScanReport): RenderingAnalysisReport {
    const findings: AnalysisFinding[] = [];
    const timeline: RenderingTimelineEvent[] = [];
    let paintPressureScore = 0;
    let compositingPressureScore = 0;

    for (const file of scan.sourceFiles) {
      const content = file.content ?? "";
      const layoutReads = this.countMatches(content, layoutReadPattern);
      const layoutWrites = this.countMatches(content, layoutWritePattern);
      const paintHeavyOperations = this.countMatches(content, paintHeavyPattern);
      const compositeHints = this.countMatches(content, compositeHeavyPattern);

      paintPressureScore += paintHeavyOperations * 8 + Math.min(20, layoutReads + layoutWrites);
      compositingPressureScore += Math.max(0, compositeHints - 6) * 4;

      if (layoutReads > 0 && layoutWrites > 0) {
        findings.push({
          id: findingId(["render-layout-thrash", file.relativePath, String(layoutReads), String(layoutWrites)]),
          title: "Layout read/write mix detected",
          category: "rendering",
          severity: layoutReads + layoutWrites >= 8 ? "critical" : "warning",
          impact: "high",
          relativePath: file.relativePath,
          absolutePath: file.absolutePath,
          evidence: `${file.relativePath} mixes ${layoutReads} layout read(s) with ${layoutWrites} layout write(s).`,
          recommendation: "Batch DOM reads before writes, isolate measurement in requestAnimationFrame, and prefer transform/opacity for visual updates."
        });
      }

      if (paintHeavyOperations >= 4) {
        findings.push({
          id: findingId(["render-paint-pressure", file.relativePath, String(paintHeavyOperations)]),
          title: "Paint-heavy styling surface",
          category: "rendering",
          severity: paintHeavyOperations >= 8 ? "critical" : "warning",
          impact: "medium",
          relativePath: file.relativePath,
          absolutePath: file.absolutePath,
          evidence: `${file.relativePath} contains ${paintHeavyOperations} paint-heavy style operation(s).`,
          recommendation: "Reduce runtime blur, filters, shadows, and clipping on animated or frequently updated elements."
        });
      }
    }

    if (runtimeReport) {
      for (const route of runtimeReport.routes) {
        timeline.push({
          label: "Route load",
          route: route.route,
          severity: route.loadEventMs > 4_000 ? "warning" : "info",
          evidence: `${route.route} load=${route.loadEventMs}ms, domContentLoaded=${route.domContentLoadedMs}ms`
        });
      }
    }

    const normalizedPaint = Math.min(100, paintPressureScore);
    const normalizedComposite = Math.min(100, compositingPressureScore);
    const fpsEstimate = Math.max(24, 60 - Math.ceil((normalizedPaint + normalizedComposite) / 8));

    return {
      generatedAt: new Date().toISOString(),
      findings,
      timeline,
      fpsEstimate,
      paintPressureScore: normalizedPaint,
      compositingPressureScore: normalizedComposite
    };
  }

  private countMatches(content: string, pattern: RegExp): number {
    pattern.lastIndex = 0;
    return [...content.matchAll(pattern)].length;
  }
}
