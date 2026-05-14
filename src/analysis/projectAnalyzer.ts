import { AstIntelligenceEngine } from "./astIntelligenceEngine";
import { ArchitectureIntelligenceEngine } from "./architectureIntelligenceEngine";
import { BundleIntelligenceEngine } from "./bundleIntelligenceEngine";
import { LighthouseSeoEngine } from "./lighthouseSeoEngine";
import { PriorityEngine } from "./priorityEngine";
import { ProductionOptimizationEngine } from "./productionOptimizationEngine";
import { BundleAnalyzer } from "../bundle/bundleAnalyzer";
import { MotionAnalysis } from "../motion/motionAnalysis";
import { RerenderAnalysis } from "../react/rerenderAnalysis";
import { RenderAnalysis } from "../rendering/renderAnalysis";
import type {
  AnalysisFinding,
  AnalysisProgress,
  ArchitectureMetrics,
  AstFileAnalysis,
  BundleMetrics,
  EngineeringReport,
  FileHealth,
  FileOptimizationReport,
  LighthouseMetrics,
  ProjectFile,
  ProjectGraph,
  ProjectScan,
  ReportSummary
} from "../types/analysis";
import { buildGrades, buildScores, clampScore, gradeFromScore } from "../utils/scoring";

export class ProjectAnalyzer {
  private readonly astEngine = new AstIntelligenceEngine();
  private readonly bundleEngine = new BundleIntelligenceEngine();
  private readonly architectureEngine = new ArchitectureIntelligenceEngine();
  private readonly lighthouseEngine = new LighthouseSeoEngine();
  private readonly priorityEngine = new PriorityEngine();
  private readonly renderAnalysis = new RenderAnalysis();
  private readonly rerenderAnalysis = new RerenderAnalysis();
  private readonly motionAnalysis = new MotionAnalysis();
  private readonly bundleAnalyzer = new BundleAnalyzer();
  private readonly productionOptimizationEngine = new ProductionOptimizationEngine();

  public analyzeScan(scan: ProjectScan, onProgress?: (progress: AnalysisProgress) => void): EngineeringReport {
    const astAnalyses: AstFileAnalysis[] = [];

    for (const [index, file] of scan.sourceFiles.entries()) {
      onProgress?.({
        phase: "ast",
        currentFile: file.relativePath,
        analyzedFiles: index + 1,
        totalFiles: scan.sourceFiles.length
      });
      astAnalyses.push(this.astEngine.analyzeFile(file));
    }

    const astFindings = astAnalyses.flatMap((analysis) => analysis.findings);
    onProgress?.({
      phase: "bundle",
      analyzedFiles: scan.sourceFiles.length,
      totalFiles: scan.sourceFiles.length
    });
    const bundle = this.bundleEngine.analyze(scan, astAnalyses);
    onProgress?.({
      phase: "architecture",
      analyzedFiles: scan.sourceFiles.length,
      totalFiles: scan.sourceFiles.length
    });
    const architecture = this.architectureEngine.analyze(scan, astAnalyses);
    onProgress?.({
      phase: "lighthouse",
      analyzedFiles: scan.sourceFiles.length,
      totalFiles: scan.sourceFiles.length
    });
    const lighthouse = this.lighthouseEngine.analyze(scan, astAnalyses);
    const rendering = this.renderAnalysis.analyze(scan);
    const rerender = this.rerenderAnalysis.analyze(scan);
    const motion = this.motionAnalysis.analyze(scan);
    const bundleImpact = this.bundleAnalyzer.analyze(scan);
    const productionOptimization = this.productionOptimizationEngine.analyze(scan);
    const findings = this.sortFindings([
      ...astFindings,
      ...bundle.findings,
      ...architecture.findings,
      ...lighthouse.findings,
      ...rendering.findings,
      ...rerender.findings,
      ...motion.findings,
      ...bundleImpact.findings,
      ...productionOptimization.findings
    ]);
    const scores = buildScores(findings);
    const grades = buildGrades(scores);
    const graph = this.buildGraph(astAnalyses, architecture.routes);
    const summary = this.buildSummary(findings, bundle.metrics, lighthouse.metrics);
    const files = this.buildFileHealth(scan.sourceFiles, findings, graph.imports);
    const optimizationQueue = this.priorityEngine.buildQueue(findings, files);
    onProgress?.({
      phase: "report",
      analyzedFiles: scan.sourceFiles.length,
      totalFiles: scan.sourceFiles.length
    });

    return {
      generatedAt: new Date().toISOString(),
      rootPath: scan.rootPath,
      scores,
      grades,
      bundle: bundle.metrics,
      architecture: architecture.metrics,
      lighthouse: lighthouse.metrics,
      graph,
      files,
      findings,
      optimizationQueue,
      summary
    };
  }

  public analyzeFile(file: ProjectFile): FileOptimizationReport {
    const analysis = this.astEngine.analyzeFile(file);
    const bundleAnalysis = this.bundleEngine.analyzeFile(analysis);
    const findings = this.sortFindings([...analysis.findings, ...bundleAnalysis.findings]);
    const health = this.buildFileHealth([file], findings, analysis.imports)[0] ?? this.createEmptyFileHealth(file);

    return {
      file,
      health,
      findings,
      imports: analysis.imports,
      components: analysis.components
    };
  }

  private buildGraph(astAnalyses: readonly AstFileAnalysis[], routes: ProjectGraph["routes"]): ProjectGraph {
    return {
      imports: astAnalyses.flatMap((analysis) => analysis.imports),
      components: astAnalyses.flatMap((analysis) => analysis.components),
      routes
    };
  }

  private buildSummary(
    findings: readonly AnalysisFinding[],
    bundle: BundleMetrics,
    lighthouse: LighthouseMetrics
  ): ReportSummary {
    const detectedComplexityIssues = findings.filter((finding) => finding.category === "complexity").length;
    const detectedRerenderRisks = findings.filter((finding) => finding.category === "react").length;
    const detectedHydrationRisks = lighthouse.hydrationRiskCount;
    const detectedMemoryRisks = findings.filter((finding) => finding.category === "memory").length;
    const detectedStyleRisks = findings.filter((finding) => finding.category === "style").length;
    const potentialImprovementPercent = Math.min(
      95,
      Math.round(
        (bundle.estimatedSavingsPercent +
          (lighthouse.potentialEstimate - lighthouse.currentEstimate) +
          detectedComplexityIssues * 3 +
          detectedMemoryRisks * 2) /
          2
      )
    );

    return {
      detectedHeavyDependencies: bundle.heavyImportCount,
      detectedComplexityIssues,
      detectedRerenderRisks,
      detectedHydrationRisks,
      detectedMemoryRisks,
      detectedStyleRisks,
      potentialImprovementPercent
    };
  }

  private buildFileHealth(
    sourceFiles: readonly ProjectFile[],
    findings: readonly AnalysisFinding[],
    imports: ProjectGraph["imports"]
  ): readonly FileHealth[] {
    const relationshipCounts = this.buildRelationshipCounts(imports);

    return sourceFiles
      .map((file) => {
        const fileFindings = findings.filter((finding) => finding.relativePath === file.relativePath);
        const criticalCount = fileFindings.filter((finding) => finding.severity === "critical").length;
        const warningCount = fileFindings.filter((finding) => finding.severity === "warning").length;
        const infoCount = fileFindings.filter((finding) => finding.severity === "info").length;
        const complexityIssueCount = fileFindings.filter((finding) => finding.category === "complexity").length;
        const memoryIssueCount = fileFindings.filter((finding) => finding.category === "memory").length;
        const renderIssueCount = fileFindings.filter((finding) =>
          finding.category === "react" ||
          finding.category === "rendering" ||
          finding.category === "motion" ||
          finding.category === "hydration"
        ).length;
        const bundleIssueCount = fileFindings.filter((finding) => finding.category === "bundle").length;
        const bundleImpactKb = this.estimateBundleImpactKb(fileFindings);
        const relationshipCount = relationshipCounts.get(file.relativePath) ?? 0;
        const fileScores = this.buildFileScores(file, fileFindings, bundleImpactKb, relationshipCount);
        const refactorReasons = this.buildRefactorReasons(file, fileFindings);
        const refactorRecommended = refactorReasons.length > 0;
        const refactorPriority = this.refactorPriority(criticalCount, warningCount, complexityIssueCount, file.lineCount);
        const riskScore = this.buildRiskScore(file, fileFindings, bundleImpactKb, relationshipCount);

        return {
          relativePath: file.relativePath,
          absolutePath: file.absolutePath,
          sizeBytes: file.sizeBytes,
          sizeLabel: this.formatBytes(file.sizeBytes),
          lineCount: file.lineCount,
          overallScore: fileScores.overallScore,
          grades: fileScores.grades,
          riskScore,
          bundleImpactKb,
          relationshipCount,
          findingCount: fileFindings.length,
          criticalCount,
          warningCount,
          infoCount,
          complexityIssueCount,
          memoryIssueCount,
          renderIssueCount,
          bundleIssueCount,
          refactorRecommended,
          refactorPriority,
          refactorReasons,
          topRisks: this.buildTopRisks(fileFindings, refactorReasons)
        };
      })
      .sort((left, right) => {
        const riskDelta = right.riskScore - left.riskScore;
        if (riskDelta !== 0) {
          return riskDelta;
        }

        const sizeDelta = right.sizeBytes - left.sizeBytes;
        if (sizeDelta !== 0) {
          return sizeDelta;
        }

        return left.relativePath.localeCompare(right.relativePath);
      });
  }

  private buildRefactorReasons(file: ProjectFile, findings: readonly AnalysisFinding[]): readonly string[] {
    const reasons: string[] = [];

    if (findings.some((finding) => finding.category === "complexity")) {
      reasons.push("DSA optimization candidate");
    }

    if (findings.some((finding) => finding.category === "react")) {
      reasons.push("rendering boundary or memoization candidate");
    }

    if (findings.some((finding) => finding.category === "rendering" || finding.category === "motion" || finding.category === "hydration")) {
      reasons.push("runtime rendering and motion optimization candidate");
    }

    if (findings.some((finding) => finding.category === "bundle")) {
      reasons.push("bundle split/import optimization candidate");
    }

    if (findings.some((finding) => finding.category === "memory")) {
      reasons.push("memory pressure reduction candidate");
    }

    if (findings.some((finding) => finding.category === "style")) {
      reasons.push("readability and code style cleanup candidate");
    }

    if (file.lineCount > 450) {
      reasons.push("oversized module extraction candidate");
    }

    if (findings.some((finding) => finding.severity === "critical")) {
      reasons.push("critical production risk");
    }

    return reasons;
  }

  private refactorPriority(
    criticalCount: number,
    warningCount: number,
    complexityIssueCount: number,
    lineCount: number
  ): FileHealth["refactorPriority"] {
    if (criticalCount > 0 || complexityIssueCount >= 2 || lineCount > 700) {
      return "high";
    }

    if (warningCount >= 2 || complexityIssueCount === 1 || lineCount > 450) {
      return "medium";
    }

    if (warningCount === 1) {
      return "low";
    }

    return "none";
  }

  private buildRelationshipCounts(imports: ProjectGraph["imports"]): Map<string, number> {
    const counts = new Map<string, number>();

    for (const importReference of imports) {
      counts.set(importReference.sourcePath, (counts.get(importReference.sourcePath) ?? 0) + 1);
    }

    return counts;
  }

  private buildFileScores(
    file: ProjectFile,
    findings: readonly AnalysisFinding[],
    bundleImpactKb: number,
    relationshipCount: number
  ): {
    readonly overallScore: number;
    readonly grades: FileHealth["grades"];
  } {
    const severityPenalty = (categories: readonly AnalysisFinding["category"][]): number =>
      findings
        .filter((finding) => categories.includes(finding.category))
        .reduce((sum, finding) => sum + this.severityPenalty(finding), 0);
    const linePenalty = file.lineCount > 700 ? 18 : file.lineCount > 450 ? 10 : file.lineCount > 280 ? 5 : 0;
    const performanceScore = clampScore(
      100 - severityPenalty(["complexity", "react", "lighthouse", "memory"]) - Math.ceil(bundleImpactKb / 8)
    );
    const scalabilityScore = clampScore(
      100 - severityPenalty(["architecture", "maintainability", "style"]) - linePenalty - Math.ceil(relationshipCount / 6)
    );
    const maintainabilityScore = clampScore(100 - severityPenalty(["maintainability", "style"]) - linePenalty);
    const complexityScore = clampScore(100 - severityPenalty(["complexity"]) * 2 - linePenalty);
    const bundleImpactScore = clampScore(100 - severityPenalty(["bundle"]) * 2 - Math.ceil(bundleImpactKb / 2));
    const overallScore = clampScore(
      (performanceScore + scalabilityScore + maintainabilityScore + complexityScore + bundleImpactScore) / 5
    );

    return {
      overallScore,
      grades: {
        performance: gradeFromScore(performanceScore),
        scalability: gradeFromScore(scalabilityScore),
        maintainability: gradeFromScore(maintainabilityScore),
        complexity: gradeFromScore(complexityScore),
        bundleImpact: gradeFromScore(bundleImpactScore)
      }
    };
  }

  private buildRiskScore(
    file: ProjectFile,
    findings: readonly AnalysisFinding[],
    bundleImpactKb: number,
    relationshipCount: number
  ): number {
    const severityScore = findings.reduce((sum, finding) => sum + this.severityPenalty(finding), 0);
    const linePressure = Math.ceil(file.lineCount / 80);
    const bundlePressure = Math.ceil(bundleImpactKb / 8);
    return severityScore + linePressure + bundlePressure + relationshipCount;
  }

  private severityPenalty(finding: AnalysisFinding): number {
    switch (finding.severity) {
      case "critical":
        return 30;
      case "warning":
        return 12;
      case "info":
        return 4;
    }
  }

  private estimateBundleImpactKb(findings: readonly AnalysisFinding[]): number {
    return findings.reduce((sum, finding) => {
      if (finding.category !== "bundle") {
        return sum;
      }

      const metric = finding.metrics?.find((entry) => entry.label.toLowerCase().includes("bundle") || entry.before.includes("KB"));
      const match = metric?.before.match(/(\d+)\s*KB/u);
      return sum + (match ? Number.parseInt(match[1] ?? "0", 10) : 0);
    }, 0);
  }

  private buildTopRisks(findings: readonly AnalysisFinding[], refactorReasons: readonly string[]): readonly string[] {
    const risks: string[] = [];

    for (const finding of findings) {
      if (!risks.includes(finding.title)) {
        risks.push(finding.title);
      }

      if (risks.length >= 5) {
        return risks;
      }
    }

    for (const reason of refactorReasons) {
      if (!risks.includes(reason)) {
        risks.push(reason);
      }

      if (risks.length >= 5) {
        return risks;
      }
    }

    return risks;
  }

  private createEmptyFileHealth(file: ProjectFile): FileHealth {
    return {
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      sizeBytes: file.sizeBytes,
      sizeLabel: this.formatBytes(file.sizeBytes),
      lineCount: file.lineCount,
      overallScore: 100,
      grades: {
        performance: "A+",
        scalability: "A+",
        maintainability: "A+",
        complexity: "A+",
        bundleImpact: "A+"
      },
      riskScore: 0,
      bundleImpactKb: 0,
      relationshipCount: 0,
      findingCount: 0,
      criticalCount: 0,
      warningCount: 0,
      infoCount: 0,
      complexityIssueCount: 0,
      memoryIssueCount: 0,
      renderIssueCount: 0,
      bundleIssueCount: 0,
      refactorRecommended: false,
      refactorPriority: "none",
      refactorReasons: [],
      topRisks: []
    };
  }

  private formatBytes(sizeBytes: number): string {
    if (sizeBytes < 1024) {
      return `${sizeBytes} B`;
    }

    const sizeKb = sizeBytes / 1024;
    if (sizeKb < 1024) {
      return `${sizeKb.toFixed(sizeKb >= 10 ? 0 : 1)} KB`;
    }

    const sizeMb = sizeKb / 1024;
    return `${sizeMb.toFixed(sizeMb >= 10 ? 1 : 2)} MB`;
  }

  private sortFindings(findings: readonly AnalysisFinding[]): readonly AnalysisFinding[] {
    const severityOrder: Record<AnalysisFinding["severity"], number> = {
      critical: 0,
      warning: 1,
      info: 2
    };

    return [...findings].sort((left, right) => {
      const severityDelta = severityOrder[left.severity] - severityOrder[right.severity];
      if (severityDelta !== 0) {
        return severityDelta;
      }

      return left.title.localeCompare(right.title);
    });
  }
}
