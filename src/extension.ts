import path from "node:path";
import * as vscode from "vscode";
import { ProjectAnalyzer } from "./analysis/projectAnalyzer";
import { ProjectScanner } from "./core/projectScanner";
import { ThenosDashboardProvider } from "./dashboard/dashboardProvider";
import { LineSuggestionController } from "./editor/lineSuggestionController";
import { EngineeringTimelineStore } from "./history/engineeringTimeline";
import { RestorePointStore } from "./history/restorePointStore";
import { SafeRefactorEngine } from "./refactor/safeRefactorEngine";
import { ReportBuilder } from "./reporting/reportBuilder";
import type { AnalysisCategory, EngineeringReport, OptimizationMode, ProjectFile, ProjectScan } from "./types/analysis";
import { toRelativePath } from "./utils/path";

type ProgressReporter = vscode.Progress<{
  message?: string;
  increment?: number;
}>;

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("Thenos Code");
  const scanner = new ProjectScanner();
  const analyzer = new ProjectAnalyzer();
  const reportBuilder = new ReportBuilder();
  const restorePointStore = new RestorePointStore(context.globalState);
  const refactorEngine = new SafeRefactorEngine(restorePointStore, output);
  const dashboardProvider = new ThenosDashboardProvider(context.extensionUri);
  const timelineStore = new EngineeringTimelineStore(context.globalState);
  const lineSuggestionController = new LineSuggestionController(analyzer, createProjectFileFromDocument, refactorEngine, context.extensionUri);
  let optimizationMode: OptimizationMode = context.globalState.get<OptimizationMode>("thenos.optimizationMode", "safe");
  let lastScan: ProjectScan | undefined;
  let lastReport: EngineeringReport | undefined;

  context.subscriptions.push(output);
  output.appendLine(`[${new Date().toISOString()}] Thenos Code activating from ${context.extensionUri.toString()}`);
  dashboardProvider.setTimeline(timelineStore.getSummary());
  lineSuggestionController.register(context);
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(ThenosDashboardProvider.viewType, dashboardProvider));
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      lastScan = undefined;
      lastReport = undefined;
      dashboardProvider.refresh();
    })
  );

  const analyzeWorkspace = async (): Promise<EngineeringReport | undefined> => {
    const rootPath = getWorkspaceRootPath();
    if (!rootPath) {
      vscode.window.showInformationMessage("Thenos: Open a workspace folder before scanning.");
      return undefined;
    }

    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "Thenos Code deep scan",
        cancellable: false
      },
      async (progress) => {
        const reportProgress = createProgressReporter(progress);
        reportProgress(2, "Enumerating project files");

        lastScan = await scanner.scan(rootPath, (scanProgress) => {
          if (scanProgress.phase === "enumerating") {
            reportProgress(2, "Enumerating project files");
            return;
          }

          const totalFiles = Math.max(scanProgress.totalFiles, 1);
          const target = 5 + (scanProgress.scannedFiles / totalFiles) * 40;
          reportProgress(
            target,
            `Reading ${scanProgress.scannedFiles}/${scanProgress.totalFiles}: ${scanProgress.currentFile ?? "project file"}`
          );
        });

        output.appendLine(`Deep scan files: ${lastScan.files.length}`);
        reportProgress(46, `Project graph built: ${lastScan.sourceFiles.length} source files`);

        lastReport = analyzer.analyzeScan(lastScan, (analysisProgress) => {
          if (analysisProgress.phase === "ast") {
            const totalFiles = Math.max(analysisProgress.totalFiles, 1);
            const target = 46 + (analysisProgress.analyzedFiles / totalFiles) * 36;
            reportProgress(
              target,
              `AST ${analysisProgress.analyzedFiles}/${analysisProgress.totalFiles}: ${analysisProgress.currentFile ?? "source file"}`
            );
            return;
          }

          const phaseTarget: Record<typeof analysisProgress.phase, number> = {
            bundle: 86,
            architecture: 90,
            lighthouse: 94,
            report: 98
          };
          reportProgress(phaseTarget[analysisProgress.phase], `Running ${analysisProgress.phase} engine`);
        });

        dashboardProvider.setReport(lastReport);
        dashboardProvider.setTimeline(await timelineStore.record(lastReport));
        writeSummary(output, lastReport);
        reportProgress(100, `Complete: ${lastReport.files.length} files, ${lastReport.findings.length} findings`);
        return lastReport;
      }
    );
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.scanProject", async () => {
      const report = await analyzeWorkspace();
      if (report) {
        vscode.window.showInformationMessage(
          `Thenos: Scan complete. Performance ${report.grades.performance}, Architecture ${report.grades.architecture}, Bundle ${report.grades.bundleEfficiency}.`
        );
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.autonomousScan", async () => {
      const report = await analyzeWorkspace();
      if (!report) {
        return;
      }

      await openMarkdown(reportBuilder.buildAutonomousPlanMarkdown(report), "thenos-autonomous-optimization-plan.md");
      vscode.window.showInformationMessage(
        `Thenos: Autonomous scan built ${report.optimizationQueue.length} queued optimizations in ${optimizationMode} mode.`
      );
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.generateEngineeringReport", async () => {
      const report = lastReport ?? (await analyzeWorkspace());
      if (!report) {
        return;
      }

      await openMarkdown(reportBuilder.buildCompleteProjectMarkdown(report), "thenos-complete-project-report.md");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.reduceBundleSize", async () => {
      const report = lastReport ?? (await analyzeWorkspace());
      if (!report) {
        return;
      }

      await openMarkdown(reportBuilder.buildProjectMarkdown(report, "bundle"), "thenos-bundle-report.md");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.analyzeArchitecture", async () => {
      const report = lastReport ?? (await analyzeWorkspace());
      if (!report) {
        return;
      }

      await openFilteredReport(reportBuilder, report, "architecture", "thenos-architecture-report.md");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.detectComplexityIssues", async () => {
      const report = lastReport ?? (await analyzeWorkspace());
      if (!report) {
        return;
      }

      await openFilteredReport(reportBuilder, report, "complexity", "thenos-complexity-report.md");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.optimizeRendering", async () => {
      const report = lastReport ?? (await analyzeWorkspace());
      if (!report) {
        return;
      }

      await openFilteredReport(reportBuilder, report, "react", "thenos-react-performance-report.md");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.optimizeFile", async () => {
      const activeFile = getActiveProjectFile();
      if (!activeFile) {
        return;
      }

      const fileReport = analyzer.analyzeFile(activeFile);
      await openMarkdown(reportBuilder.buildFileMarkdown(fileReport), `thenos-${path.basename(activeFile.relativePath)}-report.md`);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.safeRefactorComponent", async (targetLine?: number) => {
      await runThenosCommand(output, "thenos.safeRefactorComponent", () => refactorEngine.previewAndApplyActiveEditor(targetLine));
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.fixWithThenos", async (targetLine?: number) => {
      await runThenosCommand(output, "thenos.fixWithThenos", () => refactorEngine.applyThenosFixActiveEditor(targetLine));
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.openActionMenu", async (targetLine?: number) => {
      const editor = vscode.window.activeTextEditor;
      const line = targetLine ?? (editor ? editor.selection.active.line + 1 : undefined);
      const choice = await vscode.window.showQuickPick(
        [
          {
            label: "$(zap) Fix with Thenos",
            description: "Apply the safest deterministic fix",
            action: "fix" as const
          },
          {
            label: "$(diff) Preview Refactor",
            description: "Open a before/after diff first",
            action: "preview" as const
          },
          {
            label: "$(edit) Input Refactor",
            description: "Describe a deterministic refactor",
            action: "input" as const
          },
          {
            label: "$(file-text) File Report",
            description: "Open file-level Thenos report",
            action: "report" as const
          },
          {
            label: "$(history) Rollback Last Optimization",
            description: "Restore the last Thenos restore point",
            action: "rollback" as const
          }
        ],
        {
          title: "Thenos"
        }
      );

      if (!choice) {
        return;
      }

      if (choice.action === "fix") {
        await runThenosCommand(output, "thenos.fixWithThenos", () => refactorEngine.applyThenosFixActiveEditor(line));
      }

      if (choice.action === "preview") {
        await runThenosCommand(output, "thenos.safeRefactorComponent", () => refactorEngine.previewAndApplyActiveEditor(line));
      }

      if (choice.action === "input") {
        await vscode.commands.executeCommand("thenos.applyInputRefactor");
      }

      if (choice.action === "report") {
        await vscode.commands.executeCommand("thenos.optimizeFile");
      }

      if (choice.action === "rollback") {
        await restorePointStore.rollbackLatest();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.applyInputRefactor", async () => {
      const input = await vscode.window.showInputBox({
        title: "Thenos Input Refactor",
        prompt: "Describe a deterministic refactor, for example: optimize traversal, reduce bundle imports, improve complexity.",
        placeHolder: "optimize this file for DSA and reduce rerenders"
      });

      if (!input) {
        return;
      }

      await runThenosCommand(output, "thenos.applyInputRefactor", () =>
        refactorEngine.previewAndApplyInputRefactorActiveEditor(input, optimizationMode)
      );
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.setOptimizationMode", async () => {
      const selected = await vscode.window.showQuickPick(
        [
          { label: "Safe Mode", mode: "safe" as const, description: "Low-risk deterministic optimizations only" },
          { label: "Engineering Mode", mode: "engineering" as const, description: "Moderate structure improvements with preview" },
          { label: "Aggressive Mode", mode: "aggressive" as const, description: "Deeper restructuring when deterministic plans exist" },
          { label: "Compiler Mode", mode: "compiler" as const, description: "Maximum local optimization within safe AST limits" }
        ],
        {
          title: "Thenos Optimization Mode"
        }
      );

      if (!selected) {
        return;
      }

      optimizationMode = selected.mode;
      await context.globalState.update("thenos.optimizationMode", optimizationMode);
      vscode.window.showInformationMessage(`Thenos: Optimization mode set to ${selected.label}.`);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.rollbackLastOptimization", async () => {
      await restorePointStore.rollbackLatest();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.showLineSuggestion", (findingId?: string, uriString?: string) => {
      lineSuggestionController.showCurrentSuggestion(findingId, uriString);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("thenos.openFileIntelligence", async (relativePath?: string) => {
      const report = lastReport ?? (await analyzeWorkspace());
      if (!report || !relativePath) {
        return;
      }

      await openFileIntelligence(reportBuilder, report, relativePath);
    })
  );
}

export function deactivate(): void {
  // VS Code disposes extension subscriptions.
}

function getWorkspaceRootPath(): string | undefined {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  return workspaceFolder?.uri.fsPath;
}

async function openFilteredReport(
  reportBuilder: ReportBuilder,
  report: EngineeringReport,
  category: AnalysisCategory,
  fileName: string
): Promise<void> {
  await openMarkdown(reportBuilder.buildProjectMarkdown(report, category), fileName);
}

async function openMarkdown(content: string, fileName: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument({
    content,
    language: "markdown"
  });

  await vscode.window.showTextDocument(document, { preview: false });

  try {
    await vscode.commands.executeCommand("markdown.showPreview", document.uri);
  } catch {
    vscode.window.showInformationMessage(`Thenos: Opened ${fileName}. Markdown preview is unavailable in this VS Code host.`);
  }

  void fileName;
}

async function openFileIntelligence(
  reportBuilder: ReportBuilder,
  report: EngineeringReport,
  relativePath: string
): Promise<void> {
  const fileHealth = report.files.find((file) => file.relativePath === relativePath);
  if (!fileHealth) {
    vscode.window.showInformationMessage(`Thenos: No file intelligence found for ${relativePath}. Run a project scan again.`);
    return;
  }

  const firstFinding = report.findings.find((finding) => finding.relativePath === relativePath);
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(fileHealth.absolutePath));
  const editor = await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.One });

  if (firstFinding?.line) {
    const lineIndex = Math.max(0, Math.min(document.lineCount - 1, firstFinding.line - 1));
    const range = new vscode.Range(lineIndex, 0, lineIndex, document.lineAt(lineIndex).text.length);
    editor.selection = new vscode.Selection(range.start, range.end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
  }

  await openMarkdown(reportBuilder.buildFileIntelligenceMarkdown(report, relativePath), `thenos-${path.basename(relativePath)}-intelligence.md`);
}

function getActiveProjectFile(): ProjectFile | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showInformationMessage("Thenos: Open a source file before optimizing a file.");
    return undefined;
  }

  const projectFile = createProjectFileFromDocument(editor.document);
  if (!projectFile) {
    const message = getWorkspaceRootPath()
      ? "Thenos: The active editor is not a supported JavaScript or TypeScript source file."
      : "Thenos: Open a workspace folder before optimizing a file.";
    vscode.window.showInformationMessage(message);
    return undefined;
  }

  return projectFile;
}

function createProjectFileFromDocument(document: vscode.TextDocument): ProjectFile | undefined {
  const rootPath = getWorkspaceRootPath();
  if (!rootPath) {
    return undefined;
  }

  const activePath = document.uri.fsPath;
  const extension = path.extname(activePath);
  if (![".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].includes(extension)) {
    return undefined;
  }

  const content = document.getText();
  return {
    absolutePath: activePath,
    relativePath: toRelativePath(rootPath, activePath),
    extension,
    kind: "source",
    language: languageFromExtension(extension),
    sizeBytes: Buffer.byteLength(content, "utf8"),
    lineCount: document.lineCount,
    content
  };
}

function languageFromExtension(extension: string): ProjectFile["language"] {
  switch (extension) {
    case ".tsx":
      return "typescriptreact";
    case ".ts":
      return "typescript";
    case ".jsx":
      return "javascriptreact";
    case ".js":
    case ".mjs":
    case ".cjs":
      return "javascript";
    default:
      return "unknown";
  }
}

function writeSummary(output: vscode.OutputChannel, report: EngineeringReport): void {
  output.clear();
  output.appendLine("Thenos Code Engineering Scan");
  output.appendLine(`Root: ${report.rootPath}`);
  output.appendLine(`Generated: ${report.generatedAt}`);
  output.appendLine("");
  output.appendLine(`Performance: ${report.grades.performance} (${report.scores.performance}/100)`);
  output.appendLine(`Architecture: ${report.grades.architecture} (${report.scores.architecture}/100)`);
  output.appendLine(`Bundle Efficiency: ${report.grades.bundleEfficiency} (${report.scores.bundleEfficiency}/100)`);
  output.appendLine(`Maintainability: ${report.grades.maintainability} (${report.scores.maintainability}/100)`);
  output.appendLine(`SEO: ${report.grades.seo} (${report.scores.seo}/100)`);
  output.appendLine(`Scalability: ${report.grades.scalability} (${report.scores.scalability}/100)`);
  output.appendLine("");
  output.appendLine(`Bundle: ${report.bundle.estimatedCurrentKb} KB -> ${report.bundle.estimatedOptimizedKb} KB`);
  output.appendLine(`Lighthouse: ${report.lighthouse.currentEstimate} -> ${report.lighthouse.potentialEstimate}`);
  output.appendLine(`Findings: ${report.findings.length}`);
  output.appendLine("");
  output.appendLine("File Intelligence:");
  for (const file of report.files.slice(0, 20)) {
    output.appendLine(
      `${file.relativePath} | score=${file.overallScore}/100 | ${file.sizeLabel} | ${file.findingCount} issues | risk=${file.riskScore} | refactor=${file.refactorPriority}`
    );
  }
}

async function runThenosCommand(output: vscode.OutputChannel, commandName: string, handler: () => Promise<void>): Promise<void> {
  output.appendLine(`[${new Date().toISOString()}] Command start: ${commandName}`);

  try {
    await handler();
    output.appendLine(`[${new Date().toISOString()}] Command complete: ${commandName}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output.appendLine(`[${new Date().toISOString()}] Command failed: ${commandName}: ${message}`);
    vscode.window.showErrorMessage(`Thenos: ${commandName} failed. ${message}`, "Show Output").then((choice) => {
      if (choice === "Show Output") {
        output.show();
      }
    });
  }
}

function createProgressReporter(progress: ProgressReporter): (targetPercent: number, message: string) => void {
  let lastPercent = 0;

  return (targetPercent, message) => {
    const normalizedTarget = Math.max(lastPercent, Math.min(100, Math.round(targetPercent)));
    progress.report({
      increment: normalizedTarget - lastPercent,
      message
    });
    lastPercent = normalizedTarget;
  };
}
