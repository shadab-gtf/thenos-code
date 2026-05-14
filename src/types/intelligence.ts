import type { AnalysisFinding, OptimizationMode, RouteReference } from "./analysis";

export type ThenosAgentRole =
  | "orchestrator"
  | "react"
  | "rendering"
  | "motion"
  | "bundle"
  | "lighthouse"
  | "visual"
  | "architecture";

export interface OllamaChatMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface OllamaChatRequest {
  readonly model: string;
  readonly messages: readonly OllamaChatMessage[];
  readonly temperature: number;
  readonly stream: false;
}

export interface OllamaClientConfig {
  readonly endpoint: string;
  readonly model: string;
  readonly temperature: number;
  readonly timeoutMs: number;
}

export interface OllamaChatResult {
  readonly content: string;
  readonly model: string;
  readonly createdAt: string;
}

export interface ContextGraphNode {
  readonly id: string;
  readonly relativePath: string;
  readonly kind: "file" | "component" | "route" | "style" | "hook" | "utility" | "animation";
  readonly label: string;
  readonly riskScore: number;
}

export interface ContextGraphEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: "imports" | "exports" | "renders" | "styles" | "routes" | "animates" | "uses-hook" | "parent-of";
  readonly weight: number;
}

export interface FileContextIntelligence {
  readonly relativePath: string;
  readonly imports: readonly string[];
  readonly exports: readonly string[];
  readonly parentComponents: readonly string[];
  readonly childComponents: readonly string[];
  readonly hooks: readonly string[];
  readonly styles: readonly string[];
  readonly routes: readonly RouteReference[];
  readonly animations: readonly string[];
  readonly sharedUtilities: readonly string[];
  readonly architectureCouplingScore: number;
}

export interface ContextGraphReport {
  readonly generatedAt: string;
  readonly rootPath: string;
  readonly nodes: readonly ContextGraphNode[];
  readonly edges: readonly ContextGraphEdge[];
  readonly files: readonly FileContextIntelligence[];
  readonly findings: readonly AnalysisFinding[];
}

export interface RuntimeScanOptions {
  readonly baseUrl: string;
  readonly routes: readonly string[];
  readonly screenshotDirectory: string;
  readonly mobile: boolean;
  readonly cpuThrottleRate: number;
  readonly networkProfile: "none" | "fast-3g" | "slow-3g";
  readonly timeoutMs: number;
}

export interface RuntimeRouteResult {
  readonly route: string;
  readonly url: string;
  readonly statusCode?: number;
  readonly durationMs: number;
  readonly domContentLoadedMs: number;
  readonly loadEventMs: number;
  readonly screenshotPath?: string;
  readonly consoleErrors: readonly string[];
  readonly failedRequests: readonly string[];
}

export interface RuntimeScanReport {
  readonly generatedAt: string;
  readonly baseUrl: string;
  readonly routes: readonly RuntimeRouteResult[];
  readonly findings: readonly AnalysisFinding[];
}

export interface RenderingAnalysisReport {
  readonly generatedAt: string;
  readonly findings: readonly AnalysisFinding[];
  readonly timeline: readonly RenderingTimelineEvent[];
  readonly fpsEstimate: number;
  readonly paintPressureScore: number;
  readonly compositingPressureScore: number;
}

export interface RenderingTimelineEvent {
  readonly label: string;
  readonly route?: string;
  readonly severity: "info" | "warning" | "critical";
  readonly evidence: string;
}

export interface ReactRerenderReport {
  readonly generatedAt: string;
  readonly findings: readonly AnalysisFinding[];
  readonly componentRisks: readonly ComponentRenderRisk[];
}

export interface ComponentRenderRisk {
  readonly componentName: string;
  readonly relativePath: string;
  readonly line: number;
  readonly riskScore: number;
  readonly reasons: readonly string[];
}

export interface MotionAnalysisReport {
  readonly generatedAt: string;
  readonly findings: readonly AnalysisFinding[];
  readonly motionSurfaces: readonly MotionSurface[];
}

export interface MotionSurface {
  readonly relativePath: string;
  readonly line: number;
  readonly engine: "gsap" | "lenis" | "css" | "unknown";
  readonly riskScore: number;
  readonly evidence: string;
}

export interface BundleImpactReport {
  readonly generatedAt: string;
  readonly findings: readonly AnalysisFinding[];
  readonly heavyDependencies: readonly DependencyImpact[];
  readonly duplicateFamilies: readonly string[];
  readonly routeChunkRisks: readonly string[];
}

export interface DependencyImpact {
  readonly name: string;
  readonly importerCount: number;
  readonly estimatedKb: number;
  readonly recommendation: string;
}

export interface VisualComparisonReport {
  readonly generatedAt: string;
  readonly baselinePath: string;
  readonly currentPath: string;
  readonly width: number;
  readonly height: number;
  readonly diffPixels: number;
  readonly diffRatio: number;
  readonly passed: boolean;
  readonly diffPath?: string;
  readonly findings: readonly AnalysisFinding[];
}

export interface SelfTestCommand {
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
}

export interface SelfTestResult {
  readonly label: string;
  readonly commandLine: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly output: string;
}

export interface SelfTestReport {
  readonly generatedAt: string;
  readonly results: readonly SelfTestResult[];
  readonly findings: readonly AnalysisFinding[];
}

export interface OrchestratedEngineeringPlan {
  readonly generatedAt: string;
  readonly mode: OptimizationMode;
  readonly model: string;
  readonly agents: readonly ThenosAgentRole[];
  readonly deterministicContext: string;
  readonly aiPlan: string;
  readonly fallbackUsed: boolean;
}

export type ProductionOptimizationDomain =
  | "next"
  | "react"
  | "gsap"
  | "lenis"
  | "motion"
  | "three"
  | "redux"
  | "lighthouse"
  | "bundle"
  | "runtime";

export interface OfficialOptimizationSource {
  readonly domain: ProductionOptimizationDomain;
  readonly title: string;
  readonly url: string;
  readonly principles: readonly string[];
}

export interface ProductionOptimizationScores {
  readonly lighthouseReadiness: number;
  readonly smoothness: number;
  readonly gpuSafety: number;
  readonly hydrationDiscipline: number;
  readonly bundleDiscipline: number;
  readonly seoReadiness: number;
  readonly accessibilityReadiness: number;
  readonly memoryDiscipline: number;
}

export interface ProductionOptimizationSurface {
  readonly domain: ProductionOptimizationDomain;
  readonly relativePath: string;
  readonly line: number;
  readonly riskScore: number;
  readonly evidence: string;
  readonly optimization: string;
}

export interface ProductionOptimizationReport {
  readonly generatedAt: string;
  readonly rootPath: string;
  readonly scores: ProductionOptimizationScores;
  readonly sources: readonly OfficialOptimizationSource[];
  readonly surfaces: readonly ProductionOptimizationSurface[];
  readonly findings: readonly AnalysisFinding[];
  readonly plan: readonly string[];
}
