import type { EngineeringReport, OptimizationMode } from "../types/analysis";
import type { OllamaChatMessage, OrchestratedEngineeringPlan, ThenosAgentRole } from "../types/intelligence";
import type { OllamaClient } from "../services/ollamaClient";

const activeAgents: readonly ThenosAgentRole[] = [
  "orchestrator",
  "architecture",
  "react",
  "rendering",
  "motion",
  "bundle",
  "lighthouse",
  "visual"
];

export class EngineeringOrchestrator {
  public constructor(private readonly ollamaClient: OllamaClient) {}

  public async buildPlan(report: EngineeringReport, mode: OptimizationMode): Promise<OrchestratedEngineeringPlan> {
    const deterministicContext = this.buildDeterministicContext(report);
    const messages: readonly OllamaChatMessage[] = [
      {
        role: "system",
        content: [
          "You are Thenos Code, a local-first frontend engineering orchestrator inside VS Code.",
          "Use only the deterministic scan context provided by the extension.",
          "Do not claim to inspect runtime, rendering, screenshots, or code that is not in the supplied context.",
          "Return a concise production engineering plan with ordered actions, validation gates, rollback policy, and risks.",
          "Do not produce file mutations. Do not invent benchmark numbers."
        ].join("\n")
      },
      {
        role: "user",
        content: [
          `Optimization mode: ${mode}`,
          "",
          deterministicContext,
          "",
          "Create a deterministic multi-agent optimization plan for this workspace."
        ].join("\n")
      }
    ];

    try {
      const result = await this.ollamaClient.complete(messages);
      return {
        generatedAt: result.createdAt,
        mode,
        model: result.model,
        agents: activeAgents,
        deterministicContext,
        aiPlan: result.content,
        fallbackUsed: false
      };
    } catch (error) {
      return {
        generatedAt: new Date().toISOString(),
        mode,
        model: this.ollamaClient.model,
        agents: activeAgents,
        deterministicContext,
        aiPlan: this.buildFallbackPlan(report, error),
        fallbackUsed: true
      };
    }
  }

  public buildMarkdown(plan: OrchestratedEngineeringPlan): string {
    return [
      "# Thenos Local AI Engineering Plan",
      "",
      `Generated: ${plan.generatedAt}`,
      `Model: ${plan.model}`,
      `Mode: ${plan.mode}`,
      `Fallback Used: ${plan.fallbackUsed ? "yes" : "no"}`,
      `Agents: ${plan.agents.join(", ")}`,
      "",
      "## Plan",
      "",
      plan.aiPlan,
      "",
      "## Deterministic Context",
      "",
      "```text",
      plan.deterministicContext,
      "```"
    ].join("\n");
  }

  private buildDeterministicContext(report: EngineeringReport): string {
    const topFindings = report.optimizationQueue.slice(0, 12).map((item) => {
      const location = item.relativePath ? `${item.relativePath}${item.line ? `:${item.line}` : ""}` : "Project";
      return [
        `${item.executionOrder}. ${item.title}`,
        `   priority=${item.priority} severity=${item.severity} category=${item.category}`,
        `   location=${location}`,
        `   risk=${item.engineeringRisk}/100 perf=${item.performanceImpact}/100 bundle=${item.bundleImpact}/100 confidence=${item.confidence}/100`,
        `   recommendation=${item.recommendation}`
      ].join("\n");
    });
    const topFiles = report.files.slice(0, 8).map((file) =>
      [
        `${file.relativePath}`,
        `score=${file.overallScore}/100 risk=${file.riskScore} findings=${file.findingCount} lines=${file.lineCount}`,
        `topRisks=${file.topRisks.join(", ") || "none"}`
      ].join(" | ")
    );

    return [
      "Workspace scan summary:",
      `root=${report.rootPath}`,
      `generatedAt=${report.generatedAt}`,
      `scores=performance:${report.scores.performance}, architecture:${report.scores.architecture}, bundle:${report.scores.bundleEfficiency}, maintainability:${report.scores.maintainability}, seo:${report.scores.seo}, scalability:${report.scores.scalability}`,
      `metrics=routes:${report.architecture.routeCount}, components:${report.architecture.componentCount}, importEdges:${report.architecture.importEdgeCount}, cycles:${report.architecture.circularDependencyCount}`,
      `bundle=${report.bundle.estimatedCurrentKb}KB -> ${report.bundle.estimatedOptimizedKb}KB, dynamicImportOpportunities:${report.bundle.dynamicImportOpportunities}`,
      `lighthouseEstimate=${report.lighthouse.currentEstimate} -> ${report.lighthouse.potentialEstimate}, hydrationRisks:${report.lighthouse.hydrationRiskCount}`,
      `findings=${report.findings.length}, optimizationQueue=${report.optimizationQueue.length}`,
      "",
      "Top files:",
      topFiles.length ? topFiles.join("\n") : "none",
      "",
      "Top optimization queue:",
      topFindings.length ? topFindings.join("\n") : "none"
    ].join("\n");
  }

  private buildFallbackPlan(report: EngineeringReport, error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    const queue = report.optimizationQueue.slice(0, 8);

    return [
      `Local Ollama plan generation was unavailable: ${message}`,
      "",
      "Deterministic fallback plan:",
      "",
      "1. Create a restore point before each accepted patch.",
      "2. Address critical architecture, hydration, and route-boundary issues before cosmetic refactors.",
      "3. Apply bundle fixes with direct import or dynamic import changes only where the scan identifies an eager heavy dependency.",
      "4. Apply React/rendering fixes by shrinking client boundaries, stabilizing props, and splitting expensive JSX trees.",
      "5. Validate with TypeScript, lint, route smoke checks, visual screenshots, and rollback verification.",
      "",
      "Priority queue:",
      queue.length === 0
        ? "- No deterministic optimization queue items were available."
        : queue.map((item) => `- ${item.executionOrder}. [${item.priority}] ${item.title}: ${item.recommendation}`).join("\n")
    ].join("\n");
  }
}
