export type SourceLanguage =
  | "typescript"
  | "typescriptreact"
  | "javascript"
  | "javascriptreact"
  | "json"
  | "config";

export type ProjectFileKind = "source" | "manifest" | "config" | "asset" | "unknown";

export type Severity = "info" | "warning" | "critical";

export type AnalysisCategory =
  | "architecture"
  | "agents"
  | "bundle"
  | "complexity"
  | "hydration"
  | "lighthouse"
  | "maintainability"
  | "memory"
  | "motion"
  | "react"
  | "rendering"
  | "runtime"
  | "seo"
  | "style"
  | "testing"
  | "visual";

export type ImpactLevel = "low" | "medium" | "high";

export type IssuePriority = "critical" | "high" | "medium" | "low";

export type OptimizationMode = "safe" | "engineering" | "aggressive" | "compiler";

export interface ProjectFile {
  readonly absolutePath: string;
  readonly relativePath: string;
  readonly extension: string;
  readonly kind: ProjectFileKind;
  readonly language: SourceLanguage | "unknown";
  readonly sizeBytes: number;
  readonly lineCount: number;
  readonly content?: string;
}

export interface PackageManifest {
  readonly absolutePath: string;
  readonly dependencies: Record<string, string>;
  readonly devDependencies: Record<string, string>;
  readonly scripts: Record<string, string>;
}

export interface ProjectScan {
  readonly rootPath: string;
  readonly files: readonly ProjectFile[];
  readonly sourceFiles: readonly ProjectFile[];
  readonly packageManifest?: PackageManifest;
}

export interface ScanProgress {
  readonly phase: "enumerating" | "reading";
  readonly currentFile?: string;
  readonly scannedFiles: number;
  readonly totalFiles: number;
}

export interface ImportReference {
  readonly sourcePath: string;
  readonly moduleSpecifier: string;
  readonly importedNames: readonly string[];
  readonly defaultImport?: string;
  readonly namespaceImport?: string;
  readonly isTypeOnly: boolean;
  readonly line: number;
}

export interface ComponentReference {
  readonly name: string;
  readonly sourcePath: string;
  readonly line: number;
  readonly hookCount: number;
  readonly stateHookCount: number;
  readonly clientComponent: boolean;
}

export interface RouteReference {
  readonly routePath: string;
  readonly sourcePath: string;
  readonly framework: "next-app" | "next-pages" | "unknown";
}

export interface MetricDelta {
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

export interface AnalysisFinding {
  readonly id: string;
  readonly title: string;
  readonly category: AnalysisCategory;
  readonly severity: Severity;
  readonly impact: ImpactLevel;
  readonly relativePath?: string;
  readonly absolutePath?: string;
  readonly line?: number;
  readonly evidence: string;
  readonly recommendation: string;
  readonly metrics?: readonly MetricDelta[];
}

export interface AstFileAnalysis {
  readonly file: ProjectFile;
  readonly imports: readonly ImportReference[];
  readonly components: readonly ComponentReference[];
  readonly findings: readonly AnalysisFinding[];
  readonly hasUseClientDirective: boolean;
  readonly metadataExportCount: number;
  readonly headingOneCount: number;
  readonly imageCount: number;
  readonly nextImageCount: number;
}

export interface BundleMetrics {
  readonly estimatedCurrentKb: number;
  readonly estimatedOptimizedKb: number;
  readonly estimatedSavingsPercent: number;
  readonly heavyImportCount: number;
  readonly dynamicImportOpportunities: number;
}

export interface ArchitectureMetrics {
  readonly sourceFileCount: number;
  readonly routeCount: number;
  readonly componentCount: number;
  readonly importEdgeCount: number;
  readonly circularDependencyCount: number;
  readonly oversizedFileCount: number;
}

export interface LighthouseMetrics {
  readonly currentEstimate: number;
  readonly potentialEstimate: number;
  readonly hydrationRiskCount: number;
  readonly imageOptimizationCount: number;
  readonly accessibilityRiskCount: number;
}

export interface ScoreCard {
  readonly performance: number;
  readonly architecture: number;
  readonly bundleEfficiency: number;
  readonly maintainability: number;
  readonly seo: number;
  readonly scalability: number;
}

export interface GradeCard {
  readonly performance: string;
  readonly architecture: string;
  readonly bundleEfficiency: string;
  readonly maintainability: string;
  readonly seo: string;
  readonly scalability: string;
}

export interface ProjectGraph {
  readonly imports: readonly ImportReference[];
  readonly components: readonly ComponentReference[];
  readonly routes: readonly RouteReference[];
}

export interface OptimizationQueueItem {
  readonly id: string;
  readonly executionOrder: number;
  readonly title: string;
  readonly priority: IssuePriority;
  readonly severity: Severity;
  readonly category: AnalysisCategory;
  readonly engineeringRisk: number;
  readonly performanceImpact: number;
  readonly bundleImpact: number;
  readonly scalabilityRisk: number;
  readonly confidence: number;
  readonly relativePath?: string;
  readonly absolutePath?: string;
  readonly line?: number;
  readonly recommendation: string;
  readonly metrics?: readonly MetricDelta[];
}

export interface EngineeringReport {
  readonly generatedAt: string;
  readonly rootPath: string;
  readonly scores: ScoreCard;
  readonly grades: GradeCard;
  readonly bundle: BundleMetrics;
  readonly architecture: ArchitectureMetrics;
  readonly lighthouse: LighthouseMetrics;
  readonly graph: ProjectGraph;
  readonly files: readonly FileHealth[];
  readonly findings: readonly AnalysisFinding[];
  readonly optimizationQueue: readonly OptimizationQueueItem[];
  readonly summary: ReportSummary;
}

export interface AnalysisProgress {
  readonly phase: "ast" | "bundle" | "architecture" | "lighthouse" | "report";
  readonly currentFile?: string;
  readonly analyzedFiles: number;
  readonly totalFiles: number;
}

export interface FileHealthGrades {
  readonly performance: string;
  readonly scalability: string;
  readonly maintainability: string;
  readonly complexity: string;
  readonly bundleImpact: string;
}

export interface FileHealth {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly sizeBytes: number;
  readonly sizeLabel: string;
  readonly lineCount: number;
  readonly overallScore: number;
  readonly grades: FileHealthGrades;
  readonly riskScore: number;
  readonly bundleImpactKb: number;
  readonly relationshipCount: number;
  readonly findingCount: number;
  readonly criticalCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
  readonly complexityIssueCount: number;
  readonly memoryIssueCount: number;
  readonly renderIssueCount: number;
  readonly bundleIssueCount: number;
  readonly refactorRecommended: boolean;
  readonly refactorPriority: "none" | "low" | "medium" | "high";
  readonly refactorReasons: readonly string[];
  readonly topRisks: readonly string[];
}

export interface ReportSummary {
  readonly detectedHeavyDependencies: number;
  readonly detectedComplexityIssues: number;
  readonly detectedRerenderRisks: number;
  readonly detectedHydrationRisks: number;
  readonly detectedMemoryRisks: number;
  readonly detectedStyleRisks: number;
  readonly potentialImprovementPercent: number;
}

export interface FileOptimizationReport {
  readonly file: ProjectFile;
  readonly health: FileHealth;
  readonly findings: readonly AnalysisFinding[];
  readonly imports: readonly ImportReference[];
  readonly components: readonly ComponentReference[];
}
