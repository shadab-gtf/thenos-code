import type { AnalysisFinding, FileHealth, IssuePriority, OptimizationQueueItem } from "../types/analysis";

export class PriorityEngine {
  public buildQueue(findings: readonly AnalysisFinding[], files: readonly FileHealth[]): readonly OptimizationQueueItem[] {
    const fileRiskByPath = new Map(files.map((file) => [file.relativePath, file.riskScore]));

    return findings
      .map((finding) => {
        const engineeringRisk = this.engineeringRisk(finding, fileRiskByPath.get(finding.relativePath ?? "") ?? 0);
        const performanceImpact = this.performanceImpact(finding);
        const bundleImpact = this.bundleImpact(finding);
        const scalabilityRisk = this.scalabilityRisk(finding);
        const confidence = this.confidence(finding);
        const priority = this.priority(engineeringRisk, performanceImpact, bundleImpact, scalabilityRisk, confidence);

        return {
          id: finding.id,
          executionOrder: 0,
          title: finding.title,
          priority,
          severity: finding.severity,
          category: finding.category,
          engineeringRisk,
          performanceImpact,
          bundleImpact,
          scalabilityRisk,
          confidence,
          ...(finding.relativePath ? { relativePath: finding.relativePath } : {}),
          ...(finding.absolutePath ? { absolutePath: finding.absolutePath } : {}),
          ...(finding.line ? { line: finding.line } : {}),
          recommendation: finding.recommendation,
          ...(finding.metrics ? { metrics: finding.metrics } : {})
        };
      })
      .sort((left, right) => {
        const riskDelta = this.priorityRank(right.priority) - this.priorityRank(left.priority);
        if (riskDelta !== 0) {
          return riskDelta;
        }

        const totalLeft = left.engineeringRisk + left.performanceImpact + left.bundleImpact + left.scalabilityRisk + left.confidence;
        const totalRight = right.engineeringRisk + right.performanceImpact + right.bundleImpact + right.scalabilityRisk + right.confidence;
        return totalRight - totalLeft;
      })
      .map((item, index) => ({
        ...item,
        executionOrder: index + 1
      }));
  }

  private engineeringRisk(finding: AnalysisFinding, fileRisk: number): number {
    const severityBase = {
      critical: 85,
      warning: 58,
      info: 28
    }[finding.severity];

    return Math.min(100, severityBase + Math.min(15, Math.ceil(fileRisk / 8)));
  }

  private performanceImpact(finding: AnalysisFinding): number {
    if (
      finding.category === "complexity" ||
      finding.category === "react" ||
      finding.category === "lighthouse" ||
      finding.category === "hydration" ||
      finding.category === "motion" ||
      finding.category === "rendering" ||
      finding.category === "runtime" ||
      finding.category === "visual"
    ) {
      return finding.impact === "high" ? 92 : finding.impact === "medium" ? 68 : 36;
    }

    if (finding.category === "memory") {
      return finding.impact === "high" ? 86 : 62;
    }

    return 20;
  }

  private bundleImpact(finding: AnalysisFinding): number {
    const metricKb = finding.metrics
      ?.map((metric) => metric.before.match(/(\d+)\s*KB/u)?.[1])
      .find((match): match is string => typeof match === "string");

    if (metricKb) {
      return Math.min(100, Number.parseInt(metricKb, 10));
    }

    return finding.category === "bundle" ? 68 : 12;
  }

  private scalabilityRisk(finding: AnalysisFinding): number {
    if (
      finding.category === "architecture" ||
      finding.category === "agents" ||
      finding.category === "maintainability" ||
      finding.category === "style" ||
      finding.category === "testing"
    ) {
      return finding.impact === "high" ? 90 : finding.impact === "medium" ? 66 : 34;
    }

    return finding.severity === "critical" ? 54 : 22;
  }

  private confidence(finding: AnalysisFinding): number {
    if (finding.line && finding.metrics?.length) {
      return 94;
    }

    if (finding.line) {
      return 88;
    }

    return 76;
  }

  private priority(
    engineeringRisk: number,
    performanceImpact: number,
    bundleImpact: number,
    scalabilityRisk: number,
    confidence: number
  ): IssuePriority {
    const weighted = engineeringRisk * 0.35 + performanceImpact * 0.25 + bundleImpact * 0.18 + scalabilityRisk * 0.15 + confidence * 0.07;

    if (weighted >= 78) {
      return "critical";
    }

    if (weighted >= 62) {
      return "high";
    }

    if (weighted >= 42) {
      return "medium";
    }

    return "low";
  }

  private priorityRank(priority: IssuePriority): number {
    switch (priority) {
      case "critical":
        return 4;
      case "high":
        return 3;
      case "medium":
        return 2;
      case "low":
        return 1;
    }
  }
}
