import type { AnalysisFinding, AstFileAnalysis, LighthouseMetrics, ProjectScan } from "../types/analysis";
import { findingId } from "../utils/hash";

export class LighthouseSeoEngine {
  public analyze(scan: ProjectScan, astAnalyses: readonly AstFileAnalysis[]): {
    readonly metrics: LighthouseMetrics;
    readonly findings: readonly AnalysisFinding[];
  } {
    const findings: AnalysisFinding[] = [];
    const isNextProject = Boolean(scan.packageManifest?.dependencies.next || scan.packageManifest?.devDependencies.next);
    const hydrationRiskCount = astAnalyses.filter((analysis) => analysis.hasUseClientDirective && analysis.file.lineCount > 220).length;
    const imageOptimizationCount = astAnalyses.reduce((sum, analysis) => sum + Math.max(0, analysis.imageCount - analysis.nextImageCount), 0);
    const accessibilityRiskCount = astAnalyses.flatMap((analysis) => analysis.findings).filter((finding) => finding.title.includes("Non-semantic")).length;

    if (isNextProject) {
      this.addNextMetadataFindings(astAnalyses, findings);
    }

    for (const analysis of astAnalyses) {
      if (analysis.hasUseClientDirective && /(^|\/)(layout|page)\.(tsx|jsx)$/u.test(analysis.file.relativePath)) {
        findings.push({
          id: findingId(["lighthouse-client-route-boundary", analysis.file.relativePath]),
          title: "Hydration cost on route boundary",
          category: "lighthouse",
          severity: "critical",
          impact: "high",
          relativePath: analysis.file.relativePath,
          absolutePath: analysis.file.absolutePath,
          line: 1,
          evidence: "A route boundary starts with a client directive.",
          recommendation: "Keep route shells server-rendered and move browser APIs or animations into nested client islands.",
          metrics: [
            {
              label: "Lighthouse",
              before: "Hydration-heavy route",
              after: "Server-first route"
            }
          ]
        });
      }
    }

    const currentEstimate = Math.max(45, 96 - hydrationRiskCount * 6 - imageOptimizationCount * 4 - accessibilityRiskCount * 3);
    const potentialEstimate = Math.min(98, currentEstimate + hydrationRiskCount * 5 + imageOptimizationCount * 3 + accessibilityRiskCount * 2);

    return {
      metrics: {
        currentEstimate,
        potentialEstimate,
        hydrationRiskCount,
        imageOptimizationCount,
        accessibilityRiskCount
      },
      findings
    };
  }

  private addNextMetadataFindings(astAnalyses: readonly AstFileAnalysis[], findings: AnalysisFinding[]): void {
    const routeAnalyses = astAnalyses.filter((analysis) =>
      /(^|\/)(app|src\/app)\/(?:.*\/)?(page|layout)\.(tsx|ts)$/u.test(analysis.file.relativePath)
    );

    for (const analysis of routeAnalyses.slice(0, 12)) {
      if (analysis.metadataExportCount > 0) {
        continue;
      }

      const isNestedPage = analysis.file.relativePath.endsWith("/page.tsx") || analysis.file.relativePath.endsWith("/page.ts");
      if (!isNestedPage) {
        continue;
      }

      findings.push({
        id: findingId(["seo-metadata", analysis.file.relativePath]),
        title: "Route metadata is not explicit",
        category: "seo",
        severity: "info",
        impact: "medium",
        relativePath: analysis.file.relativePath,
        absolutePath: analysis.file.absolutePath,
        evidence: "No metadata export was detected in this route module.",
        recommendation: "Use the Next.js metadata API for title, description, canonical URLs, and share previews."
      });
    }
  }
}
