import * as vscode from "vscode";
import type { EngineeringTimelineSummary } from "../history/engineeringTimeline";
import type { AnalysisFinding, EngineeringReport } from "../types/analysis";

interface DashboardMessage {
  readonly command: "scanProject" | "generateReport" | "openFileIntelligence";
  readonly relativePath?: string;
}

export class ThenosDashboardProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "thenos.dashboard";

  private view: vscode.WebviewView | undefined;
  private report: EngineeringReport | undefined;
  private timeline: EngineeringTimelineSummary | undefined;

  public constructor(private readonly extensionUri: vscode.Uri) {}

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri]
    };

    webviewView.webview.onDidReceiveMessage((message: unknown) => {
      if (!this.isDashboardMessage(message)) {
        return;
      }

      if (message.command === "scanProject") {
        vscode.commands.executeCommand("thenos.scanProject");
      }

      if (message.command === "generateReport") {
        vscode.commands.executeCommand("thenos.generateEngineeringReport");
      }

      if (message.command === "openFileIntelligence" && typeof message.relativePath === "string") {
        vscode.commands.executeCommand("thenos.openFileIntelligence", message.relativePath);
      }
    });

    this.render();
  }

  public setReport(report: EngineeringReport): void {
    this.report = report;
    this.render();
  }

  public setTimeline(timeline: EngineeringTimelineSummary): void {
    this.timeline = timeline;
    this.render();
  }

  public refresh(): void {
    this.render();
  }

  private render(): void {
    if (!this.view) {
      return;
    }

    this.view.webview.html = this.buildHtml(this.view.webview, this.report, this.timeline);
  }

  private buildHtml(
    webview: vscode.Webview,
    report: EngineeringReport | undefined,
    timeline: EngineeringTimelineSummary | undefined
  ): string {
    const nonce = this.createNonce();
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const activeReport = report && workspaceRoot === report.rootPath ? report : undefined;
    const findings = activeReport?.findings.slice(0, 8) ?? [];
    const scanDisabled = workspaceRoot ? "" : "disabled";
    const scanLabel = workspaceRoot ? "Scan" : "No Folder";

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Thenos Code</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #05070d;
      --panel: #0b1020;
      --panel-strong: #111827;
      --line: rgba(148, 163, 184, 0.18);
      --text: #e5eefb;
      --muted: #8fa3bf;
      --cyan: #22d3ee;
      --violet: #8b5cf6;
      --green: #34d399;
      --amber: #f59e0b;
      --red: #fb7185;
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100vh;
      background:
        radial-gradient(circle at 20% 0%, rgba(34, 211, 238, 0.16), transparent 32%),
        linear-gradient(180deg, #05070d 0%, #080b14 100%);
      color: var(--text);
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }

    main {
      padding: 16px;
    }

    .brand {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
    }

    .mark {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      border: 1px solid rgba(34, 211, 238, 0.45);
      background: linear-gradient(135deg, rgba(34, 211, 238, 0.18), rgba(139, 92, 246, 0.14));
      border-radius: 8px;
      font-weight: 800;
      letter-spacing: 0;
    }

    h1 {
      margin: 0;
      font-size: 16px;
      line-height: 1.1;
    }

    .subtitle {
      margin: 3px 0 0;
      color: var(--muted);
      font-size: 11px;
    }

    button {
      appearance: none;
      border: 1px solid rgba(34, 211, 238, 0.42);
      background: rgba(34, 211, 238, 0.1);
      color: var(--text);
      border-radius: 6px;
      padding: 8px 10px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }

    button:hover {
      background: rgba(34, 211, 238, 0.18);
    }

    button:disabled {
      cursor: not-allowed;
      opacity: 0.48;
    }

    .stack {
      display: grid;
      gap: 12px;
    }

    .panel {
      border: 1px solid var(--line);
      background: rgba(11, 16, 32, 0.86);
      border-radius: 8px;
      padding: 12px;
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.26);
    }

    .metric-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }

    .wide-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }

    .metric {
      border: 1px solid var(--line);
      background: rgba(17, 24, 39, 0.74);
      border-radius: 7px;
      padding: 10px;
      min-height: 74px;
    }

    .metric-label {
      color: var(--muted);
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }

    .metric-value {
      margin-top: 8px;
      font-size: 20px;
      font-weight: 760;
    }

    .bar {
      height: 7px;
      overflow: hidden;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.14);
      margin-top: 8px;
    }

    .bar > span {
      display: block;
      height: 100%;
      width: var(--value);
      background: linear-gradient(90deg, var(--cyan), var(--violet));
    }

    .section-title {
      margin: 0 0 10px;
      font-size: 12px;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.09em;
    }

    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 10px;
    }

    .section-head .section-title {
      margin: 0;
    }

    .pill {
      border: 1px solid var(--line);
      border-radius: 999px;
      padding: 3px 7px;
      color: var(--muted);
      font-size: 10px;
      white-space: nowrap;
    }

    .command-center {
      display: grid;
      grid-template-columns: 1.2fr 0.8fr;
      gap: 10px;
      align-items: stretch;
    }

    .health-core {
      border: 1px solid rgba(34, 211, 238, 0.22);
      background: linear-gradient(135deg, rgba(34, 211, 238, 0.14), rgba(139, 92, 246, 0.12));
      border-radius: 8px;
      padding: 12px;
    }

    .health-value {
      font-size: 34px;
      line-height: 1;
      font-weight: 820;
    }

    .health-copy {
      margin: 8px 0 0;
      color: var(--muted);
      font-size: 11px;
      line-height: 1.5;
    }

    .risk-stack {
      display: grid;
      gap: 8px;
    }

    .risk-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border: 1px solid var(--line);
      background: rgba(17, 24, 39, 0.64);
      border-radius: 7px;
      padding: 8px 10px;
      font-size: 11px;
    }

    .risk-row strong {
      font-size: 14px;
    }

    .delta-list {
      display: grid;
      gap: 8px;
    }

    .delta {
      border: 1px solid var(--line);
      background: rgba(17, 24, 39, 0.74);
      border-radius: 7px;
      padding: 10px;
    }

    .delta-main {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }

    .delta-value {
      font-size: 18px;
      font-weight: 780;
    }

    .delta-note {
      margin-top: 6px;
      color: var(--muted);
      font-size: 11px;
      line-height: 1.45;
    }

    .engine-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }

    .engine {
      border: 1px solid var(--line);
      background: rgba(17, 24, 39, 0.7);
      border-radius: 7px;
      padding: 10px;
      min-height: 82px;
    }

    .engine-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .engine-name {
      color: var(--muted);
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }

    .engine-state {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: var(--green);
      box-shadow: 0 0 14px rgba(52, 211, 153, 0.55);
    }

    .engine-number {
      margin-top: 9px;
      font-size: 20px;
      font-weight: 760;
    }

    .engine-detail {
      margin-top: 5px;
      color: var(--muted);
      font-size: 11px;
      line-height: 1.4;
    }

    .finding {
      border-top: 1px solid var(--line);
      padding: 10px 0;
    }

    .finding:first-of-type {
      border-top: 0;
      padding-top: 0;
    }

    .finding-title {
      margin: 0 0 5px;
      font-size: 12px;
      font-weight: 700;
    }

    .finding-meta {
      color: var(--muted);
      font-size: 11px;
      line-height: 1.45;
    }

    .queue-item {
      border: 1px solid var(--line);
      background: rgba(17, 24, 39, 0.64);
      border-radius: 7px;
      padding: 10px;
      margin-bottom: 8px;
    }

    .file-table {
      display: grid;
      gap: 8px;
    }

    .file-row {
      width: 100%;
      border: 1px solid var(--line);
      background: rgba(17, 24, 39, 0.7);
      border-radius: 7px;
      padding: 10px;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }

    .file-row:hover {
      border-color: rgba(34, 211, 238, 0.5);
      background: rgba(34, 211, 238, 0.08);
    }

    .file-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }

    .file-path {
      min-width: 0;
      color: var(--text);
      font-size: 12px;
      font-weight: 720;
      line-height: 1.35;
      overflow-wrap: anywhere;
    }

    .bug-badge {
      min-width: 24px;
      border-radius: 999px;
      padding: 2px 7px;
      color: #05070d;
      background: var(--amber);
      font-size: 10px;
      font-weight: 800;
      text-align: center;
      white-space: nowrap;
    }

    .bug-badge.clean {
      color: #052e1a;
      background: var(--green);
    }

    .file-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }

    .file-chip {
      border: 1px solid var(--line);
      border-radius: 999px;
      padding: 3px 7px;
      color: var(--muted);
      font-size: 10px;
      line-height: 1;
    }

    .refactor-high { color: var(--red); }
    .refactor-medium { color: var(--amber); }
    .refactor-low { color: var(--cyan); }
    .refactor-none { color: var(--green); }

    .queue-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }

    .queue-title {
      margin: 0;
      font-size: 12px;
      font-weight: 740;
    }

    .queue-path {
      color: var(--muted);
      font-size: 11px;
      overflow-wrap: anywhere;
    }

    .queue-rec {
      margin-top: 6px;
      color: #b9c8dd;
      font-size: 11px;
      line-height: 1.45;
    }

    .severity-chip {
      border-radius: 999px;
      padding: 2px 6px;
      font-size: 9px;
      text-transform: uppercase;
      border: 1px solid currentColor;
      white-space: nowrap;
    }

    .severity-critical { color: var(--red); }
    .severity-warning { color: var(--amber); }
    .severity-info { color: var(--cyan); }

    .empty {
      color: var(--muted);
      font-size: 12px;
      line-height: 1.55;
    }

    .workspace {
      margin: 8px 0 0;
      color: var(--muted);
      font-size: 11px;
      overflow-wrap: anywhere;
    }

    @media (max-width: 480px) {
      .command-center,
      .wide-grid,
      .metric-grid,
      .engine-grid {
        grid-template-columns: 1fr;
      }
    }
  </style>
</head>
<body>
  <main>
    <header class="brand">
      <div style="display:flex;align-items:center;gap:10px;">
        <div class="mark">T</div>
        <div>
          <h1>Thenos Code</h1>
          <p class="subtitle">Compiler-grade intelligence</p>
        </div>
      </div>
      <button id="scan" title="Scan project" ${scanDisabled}>${scanLabel}</button>
    </header>

    ${workspaceRoot ? (activeReport ? this.renderReport(activeReport, findings, timeline) : this.renderEmptyState(workspaceRoot)) : this.renderNoWorkspaceState()}
  </main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const scanButton = document.getElementById("scan");
    if (scanButton) {
      scanButton.addEventListener("click", () => {
        vscode.postMessage({ command: "scanProject" });
      });
    }
    const reportButton = document.getElementById("report");
    if (reportButton) {
      reportButton.addEventListener("click", () => {
        vscode.postMessage({ command: "generateReport" });
      });
    }
    document.querySelectorAll("[data-file]").forEach((button) => {
      button.addEventListener("click", () => {
        const relativePath = button.getAttribute("data-file");
        if (relativePath) {
          vscode.postMessage({ command: "openFileIntelligence", relativePath });
        }
      });
    });
  </script>
</body>
</html>`;
  }

  private renderNoWorkspaceState(): string {
    return `<section class="panel">
      <p class="section-title">No Workspace Open</p>
      <p class="empty">Thenos Code needs an opened project folder before it can scan. Open a JavaScript, TypeScript, React, Next.js, or Vite workspace, then run a local scan.</p>
    </section>`;
  }

  private renderEmptyState(workspaceRoot: string): string {
    return `<section class="panel">
      <p class="section-title">Ready To Scan</p>
      <p class="empty">Run a local scan to build the dependency graph, AST intelligence report, bundle profile, architecture risks, DSA complexity findings, and Lighthouse-oriented recommendations.</p>
      <p class="workspace">${this.escape(workspaceRoot)}</p>
    </section>`;
  }

  private renderReport(
    report: EngineeringReport,
    findings: readonly AnalysisFinding[],
    timeline: EngineeringTimelineSummary | undefined
  ): string {
    const criticalCount = report.findings.filter((finding) => finding.severity === "critical").length;
    const warningCount = report.findings.filter((finding) => finding.severity === "warning").length;
    const infoCount = report.findings.filter((finding) => finding.severity === "info").length;
    const averageScore = Math.round(
      (report.scores.performance +
        report.scores.architecture +
        report.scores.bundleEfficiency +
        report.scores.maintainability +
        report.scores.seo +
        report.scores.scalability) /
        6
    );

    return `<div class="stack">
      <section class="panel">
        <div class="section-head">
          <p class="section-title">Command Center</p>
          <span class="pill">Local analysis</span>
        </div>
        <div class="command-center">
          <div class="health-core">
            <div class="metric-label">Engineering Health</div>
            <div class="health-value">${averageScore}</div>
            <div class="bar" aria-label="overall engineering score ${averageScore}"><span style="--value:${averageScore}%"></span></div>
            <p class="health-copy">AST, bundle, DSA, React rendering, Lighthouse, SEO, and architecture engines are evaluated locally against the active workspace.</p>
          </div>
          <div class="risk-stack">
            ${this.riskRow("Critical", criticalCount, "critical")}
            ${this.riskRow("Warnings", warningCount, "warning")}
            ${this.riskRow("Info", infoCount, "info")}
          </div>
        </div>
      </section>

      <section class="panel">
        <p class="section-title">Engineering Health</p>
        <div class="metric-grid">
          ${this.metric("Performance", report.grades.performance, report.scores.performance)}
          ${this.metric("Architecture", report.grades.architecture, report.scores.architecture)}
          ${this.metric("Bundle", report.grades.bundleEfficiency, report.scores.bundleEfficiency)}
          ${this.metric("Maintainability", report.grades.maintainability, report.scores.maintainability)}
          ${this.metric("SEO", report.grades.seo, report.scores.seo)}
          ${this.metric("Scalability", report.grades.scalability, report.scores.scalability)}
        </div>
      </section>

      <section class="panel">
        <p class="section-title">Before / After Intelligence</p>
        <div class="delta-list">
          ${this.delta("Bundle", `${report.bundle.estimatedCurrentKb} KB`, `${report.bundle.estimatedOptimizedKb} KB`, `${report.bundle.estimatedSavingsPercent}% estimated savings from import and split opportunities`)}
          ${this.delta("Lighthouse", String(report.lighthouse.currentEstimate), String(report.lighthouse.potentialEstimate), "Potential score after image, hydration, metadata, and render-cost fixes")}
          ${this.delta("Complexity", String(report.summary.detectedComplexityIssues), "0 target", "DSA findings prioritize O(n^2), O(n^3), repeated traversal, and recursion risks")}
          ${this.delta("Memory", String(report.summary.detectedMemoryRisks), "0 target", "Allocation and large-literal risks are prioritized for streaming, caching, or hoisting")}
        </div>
      </section>

      <section class="panel">
        <p class="section-title">Engine Matrix</p>
        <div class="engine-grid">
          ${this.engine("Project Scanner", report.architecture.sourceFileCount, "source files indexed")}
          ${this.engine("AST Intelligence", report.graph.imports.length, "import and syntax edges")}
          ${this.engine("Route Graph", report.architecture.routeCount, "routes detected")}
          ${this.engine("Component Graph", report.architecture.componentCount, "React components detected")}
          ${this.engine("Bundle Engine", report.bundle.heavyImportCount, "heavy dependencies")}
          ${this.engine("DSA Engine", report.summary.detectedComplexityIssues, "complexity risks")}
          ${this.engine("React Engine", report.summary.detectedRerenderRisks, "rendering risks")}
          ${this.engine("Memory Engine", report.summary.detectedMemoryRisks, "allocation risks")}
          ${this.engine("Architecture", report.architecture.circularDependencyCount, "circular dependencies")}
        </div>
      </section>

      <section class="panel">
        <div class="section-head">
          <p class="section-title">Top Engineering Risks</p>
          <span class="pill">priority queue</span>
        </div>
        <div class="file-table">
          ${report.files.filter((file) => file.findingCount > 0).slice(0, 6).map((file) => this.fileRow(file)).join("") || `<p class="empty">No priority files detected in the latest scan.</p>`}
        </div>
      </section>

      <section class="panel">
        <p class="section-title">Relationship Graph</p>
        <div class="wide-grid">
          ${this.plainMetric("Import Edges", String(report.graph.imports.length))}
          ${this.plainMetric("Components", String(report.graph.components.length))}
          ${this.plainMetric("Routes", String(report.graph.routes.length))}
        </div>
      </section>

      <section class="panel">
        <p class="section-title">Engineering Timeline</p>
        <div class="delta-list">
          ${this.delta("Latest Scan", `${report.findings.length} findings`, `${report.summary.potentialImprovementPercent}% improvement`, "Projected after applying deterministic import, DSA, render, memory, and architecture fixes")}
          ${this.delta("Bundle Track", `${report.bundle.estimatedCurrentKb} KB`, `${report.bundle.estimatedOptimizedKb} KB`, "Local scan snapshot for optimization history and future comparison")}
          ${this.delta("Stored History", `${timeline?.scanCount ?? 0} scans`, `${this.signedNumber(timeline?.scoreDelta ?? 0)} score`, "Score movement across local Thenos scans in this VS Code profile")}
          ${this.delta("Risk Trend", `${this.signedNumber(timeline?.findingDelta ?? 0)} findings`, `${this.signedNumber(timeline?.complexityDelta ?? 0)} complexity`, "Positive values mean the latest scan reduced the risk count versus the first stored snapshot")}
        </div>
      </section>

      <section class="panel">
        <div class="section-head">
          <p class="section-title">File Intelligence</p>
          <span class="pill">${report.files.length} files</span>
        </div>
        <div class="file-table">
          ${report.files.slice(0, 14).map((file) => this.fileRow(file)).join("")}
        </div>
      </section>

      <section class="panel">
        <p class="section-title">Optimization Queue</p>
        ${
          report.optimizationQueue.length === 0
            ? `<p class="empty">No risks detected in the latest scan.</p>`
            : report.optimizationQueue.slice(0, 8).map((item) => this.optimizationQueueItem(item)).join("")
        }
        <button id="report" title="Open engineering report">Open Report</button>
      </section>
    </div>`;
  }

  private riskRow(label: string, value: number, severity: AnalysisFinding["severity"]): string {
    return `<div class="risk-row">
      <span class="severity-${severity}">${this.escape(label)}</span>
      <strong>${value}</strong>
    </div>`;
  }

  private metric(label: string, grade: string, score: number): string {
    return `<div class="metric">
      <div class="metric-label">${this.escape(label)}</div>
      <div class="metric-value">${this.escape(grade)}</div>
      <div class="bar" aria-label="${this.escape(label)} score ${score}"><span style="--value:${score}%"></span></div>
    </div>`;
  }

  private plainMetric(label: string, value: string): string {
    return `<div class="metric">
      <div class="metric-label">${this.escape(label)}</div>
      <div class="metric-value">${this.escape(value)}</div>
    </div>`;
  }

  private signedNumber(value: number): string {
    return value > 0 ? `+${value}` : String(value);
  }

  private delta(label: string, before: string, after: string, note: string): string {
    return `<div class="delta">
      <div class="delta-main">
        <div>
          <div class="metric-label">${this.escape(label)}</div>
          <div class="delta-value">${this.escape(before)} -> ${this.escape(after)}</div>
        </div>
      </div>
      <div class="delta-note">${this.escape(note)}</div>
    </div>`;
  }

  private engine(name: string, value: number, detail: string): string {
    return `<article class="engine">
      <div class="engine-top">
        <div class="engine-name">${this.escape(name)}</div>
        <span class="engine-state"></span>
      </div>
      <div class="engine-number">${value}</div>
      <div class="engine-detail">${this.escape(detail)}</div>
    </article>`;
  }

  private queueItem(finding: AnalysisFinding): string {
    const location = finding.relativePath ? `${finding.relativePath}${finding.line ? `:${finding.line}` : ""}` : "Project";
    const metrics = finding.metrics?.length
      ? `<div class="queue-rec">${finding.metrics.map((metric) => `${this.escape(metric.label)}: ${this.escape(metric.before)} -> ${this.escape(metric.after)}`).join(" | ")}</div>`
      : "";

    return `<article class="queue-item">
      <div class="queue-top">
        <p class="queue-title severity-${finding.severity}">${this.escape(finding.title)}</p>
        <span class="severity-chip severity-${finding.severity}">${this.escape(finding.severity)}</span>
      </div>
      <div class="queue-path">${this.escape(location)}</div>
      <div class="queue-rec">${this.escape(finding.recommendation)}</div>
      ${metrics}
    </article>`;
  }

  private optimizationQueueItem(item: EngineeringReport["optimizationQueue"][number]): string {
    const location = item.relativePath ? `${item.relativePath}${item.line ? `:${item.line}` : ""}` : "Project";
    const metrics = item.metrics?.length
      ? `<div class="queue-rec">${item.metrics.map((metric) => `${this.escape(metric.label)}: ${this.escape(metric.before)} -> ${this.escape(metric.after)}`).join(" | ")}</div>`
      : "";

    return `<article class="queue-item">
      <div class="queue-top">
        <p class="queue-title severity-${item.severity}">${item.executionOrder}. ${this.escape(item.title)}</p>
        <span class="severity-chip severity-${item.severity}">${this.escape(item.priority)}</span>
      </div>
      <div class="queue-path">${this.escape(location)}</div>
      <div class="queue-rec">Risk ${item.engineeringRisk}/100 | Perf ${item.performanceImpact}/100 | Bundle ${item.bundleImpact}/100 | Confidence ${item.confidence}/100</div>
      <div class="queue-rec">${this.escape(item.recommendation)}</div>
      ${metrics}
    </article>`;
  }

  private fileRow(file: EngineeringReport["files"][number]): string {
    const refactorText = file.refactorRecommended ? `Refactor: ${file.refactorPriority}` : "Refactor: no";
    const badgeClass = file.findingCount === 0 ? "bug-badge clean" : "bug-badge";

    return `<button class="file-row" data-file="${this.escape(file.relativePath)}" title="Open file intelligence">
      <div class="file-head">
        <div class="file-path">${this.escape(file.relativePath)} <sup>${file.overallScore}/100</sup></div>
        <span class="${badgeClass}">${file.findingCount}</span>
      </div>
      <div class="file-meta">
        <span class="file-chip">Perf ${this.escape(file.grades.performance)}</span>
        <span class="file-chip">Scale ${this.escape(file.grades.scalability)}</span>
        <span class="file-chip">Complexity ${this.escape(file.grades.complexity)}</span>
        <span class="file-chip">Bundle ${this.escape(file.grades.bundleImpact)}</span>
        <span class="file-chip">${this.escape(file.sizeLabel)}</span>
        <span class="file-chip">${file.lineCount} lines</span>
        <span class="file-chip">risk ${file.riskScore}</span>
        <span class="file-chip">${file.relationshipCount} edges</span>
        <span class="file-chip">${file.criticalCount} critical</span>
        <span class="file-chip">${file.warningCount} warnings</span>
        <span class="file-chip refactor-${file.refactorPriority}">${this.escape(refactorText)}</span>
      </div>
    </button>`;
  }

  private escape(value: string): string {
    return value
      .replace(/&/gu, "&amp;")
      .replace(/</gu, "&lt;")
      .replace(/>/gu, "&gt;")
      .replace(/"/gu, "&quot;")
      .replace(/'/gu, "&#39;");
  }

  private createNonce(): string {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let output = "";

    for (let index = 0; index < 32; index += 1) {
      output += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }

    return output;
  }

  private isDashboardMessage(value: unknown): value is DashboardMessage {
    return (
      typeof value === "object" &&
      value !== null &&
      "command" in value &&
      (value.command === "scanProject" || value.command === "generateReport" || value.command === "openFileIntelligence")
    );
  }
}
