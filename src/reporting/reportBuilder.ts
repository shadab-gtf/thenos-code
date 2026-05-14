import type { AnalysisCategory, AnalysisFinding, EngineeringReport, FileHealth, FileOptimizationReport } from "../types/analysis";

const categoryLabels: Record<AnalysisCategory, string> = {
  architecture: "Architecture",
  agents: "Agents",
  bundle: "Bundle",
  complexity: "Complexity",
  hydration: "Hydration",
  lighthouse: "Lighthouse",
  maintainability: "Maintainability",
  memory: "Memory",
  motion: "Motion",
  react: "React",
  rendering: "Rendering",
  runtime: "Runtime",
  seo: "SEO",
  style: "Style",
  testing: "Testing",
  visual: "Visual"
};

export class ReportBuilder {
  public buildCompleteProjectMarkdown(report: EngineeringReport): string {
    const severityCounts = {
      critical: report.findings.filter((finding) => finding.severity === "critical").length,
      warning: report.findings.filter((finding) => finding.severity === "warning").length,
      info: report.findings.filter((finding) => finding.severity === "info").length
    };

    return [
      "# Thenos Code Complete Project Report",
      "",
      `Generated: ${report.generatedAt}`,
      `Root: ${report.rootPath}`,
      "",
      "## Executive Summary",
      "",
      `- Performance: ${report.grades.performance} (${report.scores.performance}/100)`,
      `- Architecture: ${report.grades.architecture} (${report.scores.architecture}/100)`,
      `- Bundle Efficiency: ${report.grades.bundleEfficiency} (${report.scores.bundleEfficiency}/100)`,
      `- Maintainability: ${report.grades.maintainability} (${report.scores.maintainability}/100)`,
      `- SEO: ${report.grades.seo} (${report.scores.seo}/100)`,
      `- Scalability: ${report.grades.scalability} (${report.scores.scalability}/100)`,
      `- Findings: ${report.findings.length} total (${severityCounts.critical} critical, ${severityCounts.warning} warning, ${severityCounts.info} info)`,
      `- Queued Optimizations: ${report.optimizationQueue.length}`,
      "",
      "## Before / After Potential",
      "",
      `- Bundle: ${report.bundle.estimatedCurrentKb} KB -> ${report.bundle.estimatedOptimizedKb} KB (${report.bundle.estimatedSavingsPercent}% savings)`,
      `- Lighthouse: ${report.lighthouse.currentEstimate} -> ${report.lighthouse.potentialEstimate}`,
      `- Potential Improvement: ${report.summary.potentialImprovementPercent}%`,
      "",
      "## Engine Metrics",
      "",
      `- Source files: ${report.architecture.sourceFileCount}`,
      `- Routes: ${report.architecture.routeCount}`,
      `- Components: ${report.architecture.componentCount}`,
      `- Import edges: ${report.architecture.importEdgeCount}`,
      `- Circular dependencies: ${report.architecture.circularDependencyCount}`,
      `- Oversized files: ${report.architecture.oversizedFileCount}`,
      `- Heavy imports: ${report.bundle.heavyImportCount}`,
      `- Dynamic import opportunities: ${report.bundle.dynamicImportOpportunities}`,
      `- Hydration risks: ${report.lighthouse.hydrationRiskCount}`,
      `- Image optimization risks: ${report.lighthouse.imageOptimizationCount}`,
      `- Accessibility risks: ${report.lighthouse.accessibilityRiskCount}`,
      "",
      "## Top Engineering Risks",
      "",
      report.files.filter((file) => file.findingCount > 0).length === 0
        ? "No risky files detected."
        : report.files
            .filter((file) => file.findingCount > 0)
            .slice(0, 20)
            .map((file) =>
              [
                `### ${file.relativePath}`,
                "",
                `- Overall: ${file.overallScore}/100`,
                `- Performance: ${file.grades.performance}`,
                `- Scalability: ${file.grades.scalability}`,
                `- Maintainability: ${file.grades.maintainability}`,
                `- Complexity: ${file.grades.complexity}`,
                `- Bundle Impact: ${file.grades.bundleImpact} (${file.bundleImpactKb} KB)`,
                `- Risk Score: ${file.riskScore}`,
                `- Issues: ${file.findingCount} (${file.criticalCount} critical, ${file.warningCount} warning, ${file.infoCount} info)`,
                `- Top Risks: ${file.topRisks.length ? file.topRisks.join(", ") : "No named risk"}`
              ].join("\n")
            )
            .join("\n\n"),
      "",
      "## Optimization Queue",
      "",
      report.optimizationQueue.length === 0
        ? "No optimization tasks were generated."
        : report.optimizationQueue
            .slice(0, 50)
            .map((item) => {
              const location = item.relativePath ? `${item.relativePath}${item.line ? `:${item.line}` : ""}` : "Project";
              const metrics = item.metrics?.length
                ? `\n- Metrics: ${item.metrics.map((metric) => `${metric.label}: ${metric.before} -> ${metric.after}`).join(", ")}`
                : "";
              return [
                `### ${item.executionOrder}. [${item.priority.toUpperCase()}] ${item.title}`,
                "",
                `- Location: ${location}`,
                `- Category: ${categoryLabels[item.category]}`,
                `- Engineering Risk: ${item.engineeringRisk}/100`,
                `- Performance Impact: ${item.performanceImpact}/100`,
                `- Bundle Impact: ${item.bundleImpact}/100`,
                `- Scalability Risk: ${item.scalabilityRisk}/100`,
                `- Confidence: ${item.confidence}/100`,
                `- Recommendation: ${item.recommendation}${metrics}`
              ].join("\n");
            })
            .join("\n\n"),
      "",
      "## All Findings",
      "",
      report.findings.length === 0 ? "No issues detected." : report.findings.map((finding) => this.formatFinding(finding)).join("\n\n")
    ].join("\n");
  }

  public buildProjectMarkdown(report: EngineeringReport, categoryFilter?: AnalysisCategory): string {
    const findings = categoryFilter ? report.findings.filter((finding) => finding.category === categoryFilter) : report.findings;
    const heading = categoryFilter ? `${categoryLabels[categoryFilter]} Report` : "Engineering Report";

    return [
      `# Thenos Code ${heading}`,
      "",
      `Generated: ${report.generatedAt}`,
      `Root: ${report.rootPath}`,
      "",
      "## Scores",
      "",
      `- Performance: ${report.grades.performance} (${report.scores.performance}/100)`,
      `- Architecture: ${report.grades.architecture} (${report.scores.architecture}/100)`,
      `- Bundle Efficiency: ${report.grades.bundleEfficiency} (${report.scores.bundleEfficiency}/100)`,
      `- Maintainability: ${report.grades.maintainability} (${report.scores.maintainability}/100)`,
      `- SEO: ${report.grades.seo} (${report.scores.seo}/100)`,
      `- Scalability: ${report.grades.scalability} (${report.scores.scalability}/100)`,
      "",
      "## Metrics",
      "",
      `- Bundle: ${report.bundle.estimatedCurrentKb} KB -> ${report.bundle.estimatedOptimizedKb} KB (${report.bundle.estimatedSavingsPercent}% potential savings)`,
      `- Lighthouse estimate: ${report.lighthouse.currentEstimate} -> ${report.lighthouse.potentialEstimate}`,
      `- Source files: ${report.architecture.sourceFileCount}`,
      `- Routes: ${report.architecture.routeCount}`,
      `- Components: ${report.architecture.componentCount}`,
      `- Import edges: ${report.architecture.importEdgeCount}`,
      "",
      "## Detected",
      "",
      `- ${report.summary.detectedHeavyDependencies} heavy dependencies`,
      `- ${report.summary.detectedComplexityIssues} complexity issues`,
      `- ${report.summary.detectedRerenderRisks} rerender risks`,
      `- ${report.summary.detectedHydrationRisks} hydration-heavy areas`,
      `- ${report.summary.detectedMemoryRisks} memory risks`,
      `- ${report.summary.detectedStyleRisks} style risks`,
      `- ${report.summary.potentialImprovementPercent}% potential improvement`,
      `- ${report.optimizationQueue.length} queued optimizations`,
      "",
      "## Optimization Queue",
      "",
      report.optimizationQueue.length === 0
        ? "No optimization tasks were generated."
        : report.optimizationQueue
            .slice(0, 12)
            .map((item) => {
              const location = item.relativePath ? `${item.relativePath}${item.line ? `:${item.line}` : ""}` : "Project";
              return `- ${item.executionOrder}. [${item.priority.toUpperCase()}] ${item.title} (${location})`;
            })
            .join("\n"),
      "",
      "## Findings",
      "",
      findings.length === 0 ? "No issues detected for this scope." : findings.map((finding) => this.formatFinding(finding)).join("\n\n")
    ].join("\n");
  }

  public buildFileMarkdown(report: FileOptimizationReport): string {
    return [
      `# Thenos Code File Report`,
      "",
      `File: ${report.file.relativePath}`,
      "",
      "## Structure",
      "",
      `- Engineering Score: ${report.health.overallScore}/100`,
      `- Performance: ${report.health.grades.performance}`,
      `- Scalability: ${report.health.grades.scalability}`,
      `- Maintainability: ${report.health.grades.maintainability}`,
      `- Complexity: ${report.health.grades.complexity}`,
      `- Bundle Impact: ${report.health.grades.bundleImpact}`,
      `- Imports: ${report.imports.length}`,
      `- React components: ${report.components.length}`,
      `- Lines: ${report.file.lineCount}`,
      `- Refactor Priority: ${report.health.refactorPriority}`,
      "",
      "## Findings",
      "",
      report.findings.length === 0 ? "No issues detected in this file." : report.findings.map((finding) => this.formatFinding(finding)).join("\n\n")
    ].join("\n");
  }

  public buildAutonomousPlanMarkdown(report: EngineeringReport): string {
    const criticalFiles = report.files.filter((file) => file.refactorPriority === "high").slice(0, 10);

    return [
      "# Thenos Autonomous Optimization Plan",
      "",
      `Generated: ${report.generatedAt}`,
      `Root: ${report.rootPath}`,
      "",
      "## Critical Engineering Risks",
      "",
      criticalFiles.length === 0
        ? "No critical file-level risks detected."
        : criticalFiles
            .map((file) =>
              [
                `### ${file.relativePath}`,
                "",
                `- Engineering Score: ${file.overallScore}/100`,
                `- Risk Score: ${file.riskScore}`,
                `- Bundle Impact: ${file.bundleImpactKb} KB`,
                `- Issues: ${file.findingCount}`,
                `- Top Risks: ${file.topRisks.length ? file.topRisks.join(", ") : "No named risk"}`
              ].join("\n")
            )
            .join("\n\n"),
      "",
      "## Execution Queue",
      "",
      report.optimizationQueue.length === 0
        ? "No optimization tasks were generated."
        : report.optimizationQueue
            .slice(0, 40)
            .map((item) => {
              const location = item.relativePath ? `${item.relativePath}${item.line ? `:${item.line}` : ""}` : "Project";
              const metrics = item.metrics?.length
                ? `\n- Metrics: ${item.metrics.map((metric) => `${metric.label}: ${metric.before} -> ${metric.after}`).join(", ")}`
                : "";

              return [
                `### ${item.executionOrder}. [${item.priority.toUpperCase()}] ${item.title}`,
                "",
                `- Location: ${location}`,
                `- Category: ${categoryLabels[item.category]}`,
                `- Engineering Risk: ${item.engineeringRisk}/100`,
                `- Performance Impact: ${item.performanceImpact}/100`,
                `- Bundle Impact: ${item.bundleImpact}/100`,
                `- Scalability Risk: ${item.scalabilityRisk}/100`,
                `- Confidence: ${item.confidence}/100`,
                `- Recommendation: ${item.recommendation}${metrics}`
              ].join("\n");
            })
            .join("\n\n"),
      "",
      "## Execution Policy",
      "",
      "- Safe Mode applies only deterministic low-risk transformations.",
      "- Engineering, Aggressive, and Compiler modes still require preview before broad restructuring.",
      "- Every applied optimization creates an Engineering Restore Point before editing.",
      "- Use `Thenos: Rollback Last Optimization` to restore the latest changed files."
    ].join("\n");
  }

  public buildFileIntelligenceMarkdown(report: EngineeringReport, relativePath: string): string {
    const fileHealth = report.files.find((file) => file.relativePath === relativePath);
    const findings = report.findings.filter((finding) => finding.relativePath === relativePath);

    if (!fileHealth) {
      return `# Thenos Code File Intelligence\n\nNo file intelligence was found for ${relativePath}.`;
    }

    return [
      "# Thenos Code File Intelligence",
      "",
      `File: ${fileHealth.relativePath}`,
      "",
      "## File Health",
      "",
      `- Overall: ${fileHealth.overallScore}/100`,
      `- Performance: ${fileHealth.grades.performance}`,
      `- Scalability: ${fileHealth.grades.scalability}`,
      `- Maintainability: ${fileHealth.grades.maintainability}`,
      `- Complexity: ${fileHealth.grades.complexity}`,
      `- Bundle Impact: ${fileHealth.grades.bundleImpact}`,
      `- Size: ${fileHealth.sizeLabel}`,
      `- Lines: ${fileHealth.lineCount}`,
      `- Issues: ${fileHealth.findingCount}`,
      `- Critical: ${fileHealth.criticalCount}`,
      `- Warnings: ${fileHealth.warningCount}`,
      `- Memory Risks: ${fileHealth.memoryIssueCount}`,
      `- Render Risks: ${fileHealth.renderIssueCount}`,
      `- Bundle Risks: ${fileHealth.bundleIssueCount}`,
      `- Relationship Edges: ${fileHealth.relationshipCount}`,
      `- Estimated Bundle Impact: ${fileHealth.bundleImpactKb} KB`,
      `- Refactor Priority: ${fileHealth.refactorPriority}`,
      `- Refactor Recommended: ${fileHealth.refactorRecommended ? "Yes" : "No"}`,
      "",
      "## Top Engineering Risks",
      "",
      fileHealth.topRisks.length === 0 ? "No priority risks detected." : fileHealth.topRisks.map((risk) => `- ${risk}`).join("\n"),
      "",
      "## Refactor Reasons",
      "",
      fileHealth.refactorReasons.length === 0 ? "No refactor pressure detected." : fileHealth.refactorReasons.map((reason) => `- ${reason}`).join("\n"),
      "",
      "## DSA-Level Optimization Plan",
      "",
      this.buildDsaPlan(fileHealth, findings),
      "",
      "## Findings",
      "",
      findings.length === 0 ? "No issues detected in this file." : findings.map((finding) => this.formatFinding(finding)).join("\n\n")
    ].join("\n");
  }

  private formatFinding(finding: AnalysisFinding): string {
    const location = finding.relativePath ? ` (${finding.relativePath}${finding.line ? `:${finding.line}` : ""})` : "";
    const metrics = finding.metrics?.length
      ? `\n  Metrics: ${finding.metrics.map((metric) => `${metric.label}: ${metric.before} -> ${metric.after}`).join(", ")}`
      : "";

    return [
      `### [${finding.severity.toUpperCase()}] ${finding.title}${location}`,
      "",
      `- Category: ${categoryLabels[finding.category]}`,
      `- Impact: ${finding.impact}`,
      `- Evidence: ${finding.evidence}`,
      `- Recommendation: ${finding.recommendation}${metrics}`
    ].join("\n");
  }

  private buildDsaPlan(fileHealth: FileHealth, findings: readonly AnalysisFinding[]): string {
    const complexityFindings = findings.filter((finding) => finding.category === "complexity");

    if (complexityFindings.length === 0) {
      return [
        "No DSA-specific issue was detected in this file.",
        "",
        fileHealth.refactorRecommended
          ? "Refactor pressure is coming from bundle, rendering, architecture, or maintainability signals."
          : "Keep the existing structure. Thenos will stay quiet unless a measurable issue appears."
      ].join("\n");
    }

    return complexityFindings
      .map((finding) => {
        const metricText = finding.metrics?.map((metric) => `${metric.label}: ${metric.before} -> ${metric.after}`).join(", ");
        return [
          `### ${finding.title}${finding.line ? ` at line ${finding.line}` : ""}`,
          "",
          `Why: ${finding.evidence}`,
          "",
          `Target: ${metricText ?? "reduce avoidable traversal and memory pressure"}`,
          "",
          "Refactor shape:",
          "",
          "```ts",
          "// Preserve the existing output contract.",
          "// Move lookup construction before the hot loop, then replace repeated scans.",
          "const lookup = new Map<Key, Value>();",
          "",
          "for (const item of source) {",
          "  lookup.set(getKey(item), buildValue(item));",
          "}",
          "",
          "const optimized = input.map((item) => {",
          "  const match = lookup.get(getKey(item));",
          "  return mergeWithExistingLogic(item, match);",
          "});",
          "```",
          "",
          "Apply only after mapping `Key`, `Value`, `getKey`, and `mergeWithExistingLogic` to the file's existing domain names. This keeps behavior aligned with current logic instead of replacing it with unrelated generated code."
        ].join("\n");
      })
      .join("\n\n");
  }
}
