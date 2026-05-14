import * as vscode from "vscode";
import { ProjectAnalyzer } from "../analysis/projectAnalyzer";
import { SafeRefactorEngine } from "../refactor/safeRefactorEngine";
import type { AnalysisFinding, FileOptimizationReport, ProjectFile, Severity } from "../types/analysis";

type ProjectFileFactory = (document: vscode.TextDocument) => ProjectFile | undefined;

interface CachedAnalysis {
  readonly uri: string;
  readonly version: number;
  readonly report: FileOptimizationReport;
}

const supportedLanguageIds = new Set(["typescript", "typescriptreact", "javascript", "javascriptreact"]);
const quickFixTitles = new Set([
  "Image is missing alt text",
  "Duplicate imports from one module",
  "Heavy dependency imported eagerly",
  "Dynamic import opportunity",
  "Namespace import can block tree shaking",
  "O(n^2) collection traversal detected",
  "Quadratic loop nesting detected",
  "High cyclomatic complexity",
  "Elevated cyclomatic complexity",
  "Giant React component",
  "Expensive JSX render tree"
]);

export class LineSuggestionController
  implements vscode.Disposable, vscode.CodeLensProvider, vscode.HoverProvider, vscode.InlineCompletionItemProvider
{
  private readonly diagnostics = vscode.languages.createDiagnosticCollection("Thenos Code");
  private readonly statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 88);
  private readonly codeLensEmitter = new vscode.EventEmitter<void>();
  public readonly onDidChangeCodeLenses = this.codeLensEmitter.event;
  private readonly issueDecorationTypes: Record<Severity, vscode.TextEditorDecorationType>;
  private readonly activeLineDecoration = vscode.window.createTextEditorDecorationType({
    after: {
      margin: "0 0 0 1rem",
      color: new vscode.ThemeColor("editorCodeLens.foreground"),
      fontStyle: "italic"
    }
  });
  private readonly disposables: vscode.Disposable[] = [];
  private readonly cachedAnalyses = new Map<string, CachedAnalysis>();
  private readonly pendingTimers = new Map<string, NodeJS.Timeout>();
  private currentFinding: AnalysisFinding | undefined;

  public constructor(
    private readonly analyzer: ProjectAnalyzer,
    private readonly createProjectFile: ProjectFileFactory,
    private readonly refactorEngine: SafeRefactorEngine,
    extensionUri: vscode.Uri
  ) {
    const gutterIconPath = vscode.Uri.joinPath(extensionUri, "resources", "thenos.svg");
    this.issueDecorationTypes = {
      critical: vscode.window.createTextEditorDecorationType({
        isWholeLine: true,
        gutterIconPath,
        gutterIconSize: "contain",
        overviewRulerColor: new vscode.ThemeColor("errorForeground"),
        overviewRulerLane: vscode.OverviewRulerLane.Right,
        dark: { backgroundColor: "rgba(248, 113, 113, 0.08)" },
        light: { backgroundColor: "rgba(185, 28, 28, 0.08)" }
      }),
      warning: vscode.window.createTextEditorDecorationType({
        isWholeLine: true,
        gutterIconPath,
        gutterIconSize: "contain",
        overviewRulerColor: new vscode.ThemeColor("editorWarning.foreground"),
        overviewRulerLane: vscode.OverviewRulerLane.Right,
        dark: { backgroundColor: "rgba(245, 158, 11, 0.08)" },
        light: { backgroundColor: "rgba(180, 83, 9, 0.08)" }
      }),
      info: vscode.window.createTextEditorDecorationType({
        isWholeLine: true,
        gutterIconPath,
        gutterIconSize: "contain",
        overviewRulerColor: new vscode.ThemeColor("editorInfo.foreground"),
        overviewRulerLane: vscode.OverviewRulerLane.Right,
        dark: { backgroundColor: "rgba(34, 211, 238, 0.07)" },
        light: { backgroundColor: "rgba(14, 116, 144, 0.07)" }
      })
    };
    this.statusItem.command = "thenos.showLineSuggestion";
    this.statusItem.tooltip = "Show Thenos suggestion for the active line";
  }

  public register(context: vscode.ExtensionContext): void {
    this.disposables.push(
      this.diagnostics,
      this.statusItem,
      this.activeLineDecoration,
      this.codeLensEmitter,
      this.issueDecorationTypes.critical,
      this.issueDecorationTypes.warning,
      this.issueDecorationTypes.info
    );
    this.disposables.push(vscode.workspace.onDidOpenTextDocument((document) => this.scheduleDocumentRefresh(document, 0)));
    this.disposables.push(vscode.workspace.onDidChangeTextDocument((event) => this.scheduleDocumentRefresh(event.document, 100)));
    this.disposables.push(vscode.window.onDidChangeActiveTextEditor((editor) => this.refreshActiveEditor(editor)));
    this.disposables.push(vscode.window.onDidChangeTextEditorSelection((event) => this.refreshActiveEditor(event.textEditor)));
    this.disposables.push(
      vscode.window.onDidChangeVisibleTextEditors((editors) => {
        for (const editor of editors) {
          this.refreshEditorDecorations(editor);
        }
      })
    );
    this.disposables.push(
      vscode.workspace.onDidCloseTextDocument((document) => {
        const uri = document.uri.toString();
        this.cachedAnalyses.delete(uri);
        this.diagnostics.delete(document.uri);
        const timer = this.pendingTimers.get(uri);
        if (timer) {
          clearTimeout(timer);
          this.pendingTimers.delete(uri);
        }
      })
    );
    this.disposables.push(
      vscode.languages.registerCodeActionsProvider(
        Array.from(supportedLanguageIds).map((language) => ({ language, scheme: "file" })),
        {
          provideCodeActions: (document, _range, context) => this.provideCodeActions(document, context)
        },
        {
          providedCodeActionKinds: [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.RefactorRewrite]
        }
      )
    );
    this.disposables.push(
      vscode.languages.registerCodeLensProvider(
        Array.from(supportedLanguageIds).map((language) => ({ language, scheme: "file" })),
        this
      )
    );
    this.disposables.push(
      vscode.languages.registerHoverProvider(
        Array.from(supportedLanguageIds).map((language) => ({ language, scheme: "file" })),
        this
      )
    );
    this.disposables.push(
      vscode.languages.registerInlineCompletionItemProvider(
        Array.from(supportedLanguageIds).map((language) => ({ language, scheme: "file" })),
        this
      )
    );

    context.subscriptions.push(...this.disposables);

    for (const document of vscode.workspace.textDocuments) {
      this.scheduleDocumentRefresh(document, 0);
    }
    this.refreshActiveEditor(vscode.window.activeTextEditor);
  }

  public showCurrentSuggestion(findingId?: string, uriString?: string): void {
    const finding = this.resolveFinding(findingId, uriString) ?? this.currentFinding;
    if (!finding) {
      vscode.window.showInformationMessage("Thenos: No engineering suggestion on the active line.");
      return;
    }

    const detail = this.formatFindingDetail(finding);
    const actions = this.actionLabelsForFinding(finding);

    vscode.window.showInformationMessage(`Thenos: ${finding.title}. ${detail}`, ...actions).then((choice) => {
      if (choice === "Fix with Thenos") {
        vscode.commands.executeCommand("thenos.fixWithThenos", finding.line);
      }

      if (choice === "Open File Report" || choice === "Open Render Plan" || choice === "Open Complexity Plan") {
        vscode.commands.executeCommand("thenos.optimizeFile");
      }

      if (choice === "Preview Refactor" || choice === "Preview Import Optimization") {
        vscode.commands.executeCommand("thenos.safeRefactorComponent", finding.line);
      }
    });
  }

  public provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!supportedLanguageIds.has(document.languageId)) {
      return [];
    }

    const report = this.getFileAnalysis(document);
    if (!report) {
      return [];
    }

    const topRange = new vscode.Range(0, 0, 0, 0);
    const lenses: vscode.CodeLens[] = [
      new vscode.CodeLens(topRange, {
        command: "thenos.optimizeFile",
        title: `Thenos: ${report.health.overallScore}/100 | Performance ${report.health.grades.performance} | Scalability ${report.health.grades.scalability} | Maintainability ${report.health.grades.maintainability}`
      })
    ];

    for (const finding of report.findings.filter((entry) => typeof entry.line === "number").slice(0, 10)) {
      const line = Math.max(0, Math.min(document.lineCount - 1, (finding.line ?? 1) - 1));
      lenses.push(
        new vscode.CodeLens(new vscode.Range(line, 0, line, 0), {
          command: "thenos.openActionMenu",
          title: `Thenos: ${this.shortActionLabel(finding)}`,
          arguments: [finding.line]
        })
      );
    }

    return lenses;
  }

  public provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const report = this.getFileAnalysis(document);
    if (!report) {
      return undefined;
    }

    const finding = this.findFindingForLine(report.findings, position.line + 1);
    if (!finding) {
      return undefined;
    }

    const markdown = new vscode.MarkdownString();
    markdown.isTrusted = true;
    markdown.appendMarkdown(`**Thenos: ${finding.title}**\n\n`);
    markdown.appendMarkdown(`${this.escapeMarkdown(finding.evidence)}\n\n`);
    markdown.appendMarkdown(`**Recommendation:** ${this.escapeMarkdown(finding.recommendation)}\n\n`);

    if (finding.metrics?.length) {
      markdown.appendMarkdown("**Estimated improvement**\n\n");
      for (const metric of finding.metrics) {
        markdown.appendMarkdown(`- ${this.escapeMarkdown(metric.label)}: ${this.escapeMarkdown(metric.before)} -> ${this.escapeMarkdown(metric.after)}\n`);
      }
      markdown.appendMarkdown("\n");
    }

    const actualPreview = this.buildActualPreview(document, finding);
    if (actualPreview) {
      markdown.appendMarkdown(`**Thenos will update this code**\n\n\`\`\`ts\n${actualPreview}\n\`\`\`\n\n`);
    } else if (this.isRefactorFinding(finding)) {
      markdown.appendMarkdown(
        "**Thenos automatic update**\n\nNo AST-safe rewrite was found for this exact code shape. Open the full report for the manual refactor plan.\n\n"
      );
    }

    const fixCommand = this.commandUri("thenos.fixWithThenos", [finding.line ?? position.line + 1]);
    const previewCommand = this.commandUri("thenos.safeRefactorComponent", [finding.line ?? position.line + 1]);
    markdown.appendMarkdown(
      `[Fix with Thenos](${fixCommand}) | [Open file report](command:thenos.optimizeFile) | [Preview deterministic refactor](${previewCommand})`
    );
    const line = Math.max(0, Math.min(document.lineCount - 1, position.line));
    return new vscode.Hover(markdown, document.lineAt(line).range);
  }

  public provideInlineCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.InlineCompletionItem[] {
    if (!supportedLanguageIds.has(document.languageId)) {
      return [];
    }

    const prompt = this.readInlinePrompt(document, position);
    if (!prompt) {
      return [];
    }

    const indentation = this.currentIndentation(document, position);
    const implementation = this.buildInlineImplementation(prompt, indentation, document.languageId);
    if (!implementation) {
      return [];
    }

    return [new vscode.InlineCompletionItem(implementation, new vscode.Range(position, position))];
  }

  public dispose(): void {
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();

    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  private scheduleDocumentRefresh(document: vscode.TextDocument, delayMs: number): void {
    if (!supportedLanguageIds.has(document.languageId) || document.uri.scheme !== "file") {
      return;
    }

    const uri = document.uri.toString();
    const previousTimer = this.pendingTimers.get(uri);
    if (previousTimer) {
      clearTimeout(previousTimer);
    }

    const timer = setTimeout(() => {
      this.pendingTimers.delete(uri);
      this.refreshDocument(document);
    }, delayMs);
    this.pendingTimers.set(uri, timer);
  }

  private refreshDocument(document: vscode.TextDocument): void {
    const report = this.getFileAnalysis(document, true);
    if (!report) {
      this.diagnostics.delete(document.uri);
      return;
    }

    this.publishDiagnostics(document, report.findings);
    this.codeLensEmitter.fire();

    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document.uri.toString() === document.uri.toString()) {
        this.refreshEditorDecorations(editor);
      }
    }

    const activeEditor = vscode.window.activeTextEditor;
    if (activeEditor?.document.uri.toString() === document.uri.toString()) {
      this.refreshActiveEditor(activeEditor);
    }
  }

  private refreshActiveEditor(editor: vscode.TextEditor | undefined): void {
    if (!editor || !supportedLanguageIds.has(editor.document.languageId)) {
      this.clearActiveLine(editor);
      this.statusItem.hide();
      this.currentFinding = undefined;
      return;
    }

    this.refreshEditorDecorations(editor);
    const report = this.getFileAnalysis(editor.document);
    if (!report) {
      this.clearActiveLine(editor);
      this.statusItem.hide();
      this.currentFinding = undefined;
      return;
    }

    const activeLine = editor.selection.active.line + 1;
    const finding = this.findFindingForLine(report.findings, activeLine);
    this.currentFinding = finding;

    if (!finding) {
      this.clearActiveLine(editor);
      this.statusItem.text = `$(pulse) Thenos ${report.health.overallScore}/100`;
      this.statusItem.tooltip = this.buildHealthTooltip(report);
      this.statusItem.show();
      return;
    }

    this.renderActiveLineSuggestion(editor, finding);
    this.statusItem.text = `$(lightbulb) Thenos: ${finding.title}`;
    this.statusItem.tooltip = this.formatFindingDetail(finding);
    this.statusItem.show();
  }

  private refreshEditorDecorations(editor: vscode.TextEditor): void {
    const report = this.getFileAnalysis(editor.document);
    if (!report) {
      this.clearIssueDecorations(editor);
      return;
    }

    this.publishIssueDecorations(editor, report.findings);
  }

  private getFileAnalysis(document: vscode.TextDocument, force = false): FileOptimizationReport | undefined {
    const uri = document.uri.toString();
    const cachedAnalysis = this.cachedAnalyses.get(uri);
    if (!force && cachedAnalysis?.version === document.version) {
      return cachedAnalysis.report;
    }

    const projectFile = this.createProjectFile(document);
    if (!projectFile) {
      this.cachedAnalyses.delete(uri);
      this.diagnostics.delete(document.uri);
      return undefined;
    }

    const report = this.analyzer.analyzeFile(projectFile);
    this.cachedAnalyses.set(uri, {
      uri,
      version: document.version,
      report
    });

    return report;
  }

  private publishDiagnostics(document: vscode.TextDocument, findings: readonly AnalysisFinding[]): void {
    const diagnostics = findings
      .filter((finding) => typeof finding.line === "number")
      .map((finding) => this.toDiagnostic(document, finding));

    this.diagnostics.set(document.uri, diagnostics);
  }

  private toDiagnostic(document: vscode.TextDocument, finding: AnalysisFinding): vscode.Diagnostic {
    const zeroBasedLine = Math.max(0, Math.min(document.lineCount - 1, (finding.line ?? 1) - 1));
    const line = document.lineAt(zeroBasedLine);
    const range = new vscode.Range(zeroBasedLine, 0, zeroBasedLine, Math.max(1, line.text.length));
    const diagnostic = new vscode.Diagnostic(range, `${finding.evidence}\n${finding.recommendation}`, this.toDiagnosticSeverity(finding.severity));
    diagnostic.source = "Thenos Code";
    diagnostic.code = finding.id;
    return diagnostic;
  }

  private toDiagnosticSeverity(severity: Severity): vscode.DiagnosticSeverity {
    switch (severity) {
      case "critical":
        return vscode.DiagnosticSeverity.Error;
      case "warning":
        return vscode.DiagnosticSeverity.Warning;
      case "info":
        return vscode.DiagnosticSeverity.Information;
    }
  }

  private publishIssueDecorations(editor: vscode.TextEditor, findings: readonly AnalysisFinding[]): void {
    const decorations: Record<Severity, vscode.DecorationOptions[]> = {
      critical: [],
      warning: [],
      info: []
    };

    for (const finding of findings) {
      if (typeof finding.line !== "number") {
        continue;
      }

      const lineIndex = Math.max(0, Math.min(editor.document.lineCount - 1, finding.line - 1));
      const line = editor.document.lineAt(lineIndex);
      decorations[finding.severity].push({
        range: line.range,
        hoverMessage: this.buildFindingMarkdown(finding, editor.document)
      });
    }

    editor.setDecorations(this.issueDecorationTypes.critical, decorations.critical);
    editor.setDecorations(this.issueDecorationTypes.warning, decorations.warning);
    editor.setDecorations(this.issueDecorationTypes.info, decorations.info);
  }

  private clearIssueDecorations(editor: vscode.TextEditor): void {
    editor.setDecorations(this.issueDecorationTypes.critical, []);
    editor.setDecorations(this.issueDecorationTypes.warning, []);
    editor.setDecorations(this.issueDecorationTypes.info, []);
  }

  private findFindingForLine(findings: readonly AnalysisFinding[], activeLine: number): AnalysisFinding | undefined {
    const sameLine = findings.filter((finding) => finding.line === activeLine);
    if (sameLine.length === 0) {
      return undefined;
    }

    return sameLine.sort((left, right) => this.findingRank(left) - this.findingRank(right))[0];
  }

  private findingRank(finding: AnalysisFinding): number {
    switch (finding.severity) {
      case "critical":
        return 0;
      case "warning":
        return 1;
      case "info":
        return 2;
    }
  }

  private renderActiveLineSuggestion(editor: vscode.TextEditor, finding: AnalysisFinding): void {
    const lineIndex = Math.max(0, (finding.line ?? 1) - 1);
    if (lineIndex >= editor.document.lineCount) {
      this.clearActiveLine(editor);
      return;
    }

    const line = editor.document.lineAt(lineIndex);
    const range = new vscode.Range(lineIndex, line.text.length, lineIndex, line.text.length);
    editor.setDecorations(this.activeLineDecoration, [
      {
        range,
        renderOptions: {
          after: {
            contentText: ` Thenos: ${finding.title}`,
            color: this.findingColor(finding)
          }
        },
        hoverMessage: this.buildFindingMarkdown(finding, editor.document)
      }
    ]);
  }

  private clearActiveLine(editor: vscode.TextEditor | undefined): void {
    if (editor) {
      editor.setDecorations(this.activeLineDecoration, []);
    }
  }

  private findingColor(finding: AnalysisFinding): vscode.ThemeColor {
    switch (finding.severity) {
      case "critical":
        return new vscode.ThemeColor("errorForeground");
      case "warning":
        return new vscode.ThemeColor("editorWarning.foreground");
      case "info":
        return new vscode.ThemeColor("editorInfo.foreground");
    }
  }

  private provideCodeActions(document: vscode.TextDocument, context: vscode.CodeActionContext): vscode.CodeAction[] {
    const thenosDiagnostics = context.diagnostics.filter((diagnostic) => diagnostic.source === "Thenos Code");
    if (thenosDiagnostics.length === 0) {
      return [];
    }

    const report = this.getFileAnalysis(document);
    const findings = report?.findings ?? [];
    const actions: vscode.CodeAction[] = [];

    for (const diagnostic of thenosDiagnostics) {
      const finding = this.findFindingByDiagnostic(findings, diagnostic);
      if (!finding) {
        continue;
      }

      actions.push(...this.createFindingActions(document, diagnostic, finding));
    }

    const deduped = new Map<string, vscode.CodeAction>();
    for (const action of actions) {
      deduped.set(action.title, action);
    }

    return [...deduped.values()];
  }

  private createFindingActions(
    document: vscode.TextDocument,
    diagnostic: vscode.Diagnostic,
    finding: AnalysisFinding
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    const fixWithThenos = new vscode.CodeAction("Fix with Thenos (Ctrl+Alt+T)", vscode.CodeActionKind.QuickFix);
    fixWithThenos.command = {
      command: "thenos.fixWithThenos",
      title: "Fix with Thenos",
      arguments: [finding.line ?? diagnostic.range.start.line + 1]
    };
    fixWithThenos.diagnostics = [diagnostic];
    fixWithThenos.isPreferred = this.isPreferredFixFinding(finding);
    actions.push(fixWithThenos);

    const showSuggestion = new vscode.CodeAction(`Thenos: ${this.shortActionLabel(finding)}`, vscode.CodeActionKind.QuickFix);
    showSuggestion.command = {
      command: "thenos.showLineSuggestion",
      title: "Thenos: Show engineering suggestion",
      arguments: [finding.id, document.uri.toString()]
    };
    showSuggestion.diagnostics = [diagnostic];
    actions.push(showSuggestion);

    const openFileReport = new vscode.CodeAction("Thenos: Open file intelligence", vscode.CodeActionKind.QuickFix);
    openFileReport.command = {
      command: "thenos.optimizeFile",
      title: "Thenos: Open file intelligence"
    };
    openFileReport.diagnostics = [diagnostic];
    actions.push(openFileReport);

    if (finding.category === "bundle" || this.isRefactorFinding(finding) || quickFixTitles.has(finding.title)) {
      const previewRefactor = new vscode.CodeAction("Thenos: Preview deterministic refactor", vscode.CodeActionKind.RefactorRewrite);
      previewRefactor.command = {
        command: "thenos.safeRefactorComponent",
        title: "Thenos: Preview deterministic refactor",
        arguments: [finding.line ?? diagnostic.range.start.line + 1]
      };
      previewRefactor.diagnostics = [diagnostic];
      actions.push(previewRefactor);
    }

    if (finding.title === "Image is missing alt text") {
      const altFix = this.createAltTextFix(document, diagnostic.range, diagnostic);
      if (altFix) {
        actions.push(altFix);
      }
    }

    return actions;
  }

  private createAltTextFix(
    document: vscode.TextDocument,
    range: vscode.Range,
    diagnostic: vscode.Diagnostic
  ): vscode.CodeAction | undefined {
    const line = document.lineAt(range.start.line);
    const tagMatch = /<(img|Image)\b/u.exec(line.text);
    if (!tagMatch) {
      return undefined;
    }

    const insertOffset = tagMatch.index + tagMatch[0].length;
    const insertPosition = new vscode.Position(line.lineNumber, insertOffset);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, insertPosition, ' alt=""');

    const action = new vscode.CodeAction('Thenos: Add decorative alt=""', vscode.CodeActionKind.QuickFix);
    action.edit = edit;
    action.diagnostics = [diagnostic];
    return action;
  }

  private findFindingByDiagnostic(findings: readonly AnalysisFinding[], diagnostic: vscode.Diagnostic): AnalysisFinding | undefined {
    const diagnosticCode = typeof diagnostic.code === "string" ? diagnostic.code : undefined;
    if (!diagnosticCode) {
      return undefined;
    }

    return findings.find((finding) => finding.id === diagnosticCode);
  }

  private resolveFinding(findingId: string | undefined, uriString: string | undefined): AnalysisFinding | undefined {
    if (!findingId || !uriString) {
      return undefined;
    }

    return this.cachedAnalyses.get(uriString)?.report.findings.find((finding) => finding.id === findingId);
  }

  private buildFindingMarkdown(finding: AnalysisFinding, document?: vscode.TextDocument): vscode.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.isTrusted = true;
    markdown.appendMarkdown(`**Thenos: ${finding.title}**\n\n`);
    markdown.appendMarkdown(`${this.escapeMarkdown(finding.evidence)}\n\n`);
    markdown.appendMarkdown(`**Recommendation:** ${this.escapeMarkdown(finding.recommendation)}`);

    if (finding.metrics?.length) {
      markdown.appendMarkdown("\n\n**Metrics**\n\n");
      for (const metric of finding.metrics) {
        markdown.appendMarkdown(`- ${this.escapeMarkdown(metric.label)}: ${this.escapeMarkdown(metric.before)} -> ${this.escapeMarkdown(metric.after)}\n`);
      }
    }

    const actualPreview = document ? this.buildActualPreview(document, finding) : undefined;
    if (actualPreview) {
      markdown.appendMarkdown(`\n\n**Thenos will update this code**\n\n\`\`\`ts\n${actualPreview}\n\`\`\``);
    }

    return markdown;
  }

  private buildHealthTooltip(report: FileOptimizationReport): vscode.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**Thenos File Health: ${report.health.overallScore}/100**\n\n`);
    markdown.appendMarkdown(`- Performance: ${report.health.grades.performance}\n`);
    markdown.appendMarkdown(`- Scalability: ${report.health.grades.scalability}\n`);
    markdown.appendMarkdown(`- Maintainability: ${report.health.grades.maintainability}\n`);
    markdown.appendMarkdown(`- Complexity: ${report.health.grades.complexity}\n`);
    markdown.appendMarkdown(`- Bundle Impact: ${report.health.grades.bundleImpact}\n`);
    return markdown;
  }

  private formatFindingDetail(finding: AnalysisFinding): string {
    const metrics = finding.metrics?.map((metric) => `${metric.label}: ${metric.before} -> ${metric.after}`).join(", ");
    return metrics ? `${finding.recommendation} Metrics: ${metrics}` : finding.recommendation;
  }

  private actionLabelsForFinding(finding: AnalysisFinding): readonly string[] {
    if (finding.category === "bundle") {
      return ["Fix with Thenos", "Preview Import Optimization", "Open File Report"];
    }

    if (finding.category === "react") {
      return ["Fix with Thenos", "Open Render Plan", "Preview Refactor"];
    }

    if (finding.category === "complexity" || finding.category === "memory") {
      return ["Fix with Thenos", "Open Complexity Plan", "Preview Refactor"];
    }

    return ["Fix with Thenos", "Open File Report", "Preview Refactor"];
  }

  private isPreferredFixFinding(finding: AnalysisFinding): boolean {
    return (
      finding.title === "O(n^2) collection traversal detected" ||
      finding.title === "Quadratic loop nesting detected" ||
      finding.title === "Duplicate imports from one module" ||
      finding.title === "Heavy dependency imported eagerly"
    );
  }

  private shortActionLabel(finding: AnalysisFinding): string {
    if (finding.metrics?.length) {
      const firstMetric = finding.metrics[0];
      if (firstMetric) {
        return `${finding.title} (${firstMetric.before} -> ${firstMetric.after})`;
      }
    }

    if (finding.category === "bundle") {
      return "Optimize import";
    }

    if (finding.category === "react") {
      return "Reduce render cost";
    }

    if (finding.category === "complexity") {
      return "Improve algorithm";
    }

    if (finding.category === "memory") {
      return "Reduce memory pressure";
    }

    return finding.title;
  }

  private buildActualPreview(document: vscode.TextDocument, finding: AnalysisFinding): string | undefined {
    const preview = this.refactorEngine.createPreviewSnippet(document, finding.line);
    return preview ? this.escapeCodeBlock(preview) : undefined;
  }

  private isRefactorFinding(finding: AnalysisFinding): boolean {
    return finding.category === "complexity" || finding.category === "maintainability" || finding.category === "bundle" || finding.category === "react";
  }

  private commandUri(command: string, args: readonly unknown[]): string {
    return `command:${command}?${encodeURIComponent(JSON.stringify(args))}`;
  }

  private escapeCodeBlock(value: string): string {
    return value.replace(/```/gu, "'''");
  }

  private readInlinePrompt(document: vscode.TextDocument, position: vscode.Position): string | undefined {
    const currentLine = document.lineAt(position.line).text.slice(0, position.character);
    const currentPrompt = this.extractPrompt(currentLine);
    if (currentPrompt) {
      return currentPrompt;
    }

    if (position.line === 0 || currentLine.trim().length > 0) {
      return undefined;
    }

    return this.extractPrompt(document.lineAt(position.line - 1).text);
  }

  private extractPrompt(text: string): string | undefined {
    const match = /^\s*\/\/\s*(optimize|refactor|improve|reduce|extract|convert|split)\b(?<prompt>.*)$/iu.exec(text);
    const prompt = match?.groups?.prompt?.trim();
    const command = match?.[1];
    if (!prompt || !command) {
      return undefined;
    }

    return `${command} ${prompt}`.trim();
  }

  private currentIndentation(document: vscode.TextDocument, position: vscode.Position): string {
    const text = document.lineAt(position.line).text;
    return text.match(/^\s*/u)?.[0] ?? "";
  }

  private buildInlineImplementation(prompt: string, indentation: string, languageId: string): string | undefined {
    const normalizedPrompt = prompt.toLowerCase();
    const useTypes = languageId === "typescript" || languageId === "typescriptreact";

    if (normalizedPrompt.includes("filter") || normalizedPrompt.includes("hashmap") || normalizedPrompt.includes("hash map")) {
      return this.indentBlock(
        useTypes
          ? [
              "function filterByLookup<T, K>(",
              "  source: readonly T[],",
              "  reference: readonly T[],",
              "  getKey: (item: T) => K",
              "): T[] {",
              "  const referenceKeys = new Set(reference.map(getKey));",
              "  return source.filter((item) => referenceKeys.has(getKey(item)));",
              "}"
            ]
          : [
              "function filterByLookup(source, reference, getKey) {",
              "  const referenceKeys = new Set(reference.map(getKey));",
              "  return source.filter((item) => referenceKeys.has(getKey(item)));",
              "}"
            ],
        indentation
      );
    }

    if (normalizedPrompt.includes("rerender") || normalizedPrompt.includes("render")) {
      return this.indentBlock(
        useTypes
          ? [
              "const stableItems = useMemo(() => buildItems(sourceItems), [sourceItems]);",
              "",
              "const handleSelect = useCallback(",
              "  (id: string) => {",
              "    onSelect(id);",
              "  },",
              "  [onSelect]",
              ");"
            ]
          : [
              "const stableItems = useMemo(() => buildItems(sourceItems), [sourceItems]);",
              "",
              "const handleSelect = useCallback(",
              "  (id) => {",
              "    onSelect(id);",
              "  },",
              "  [onSelect]",
              ");"
            ],
        indentation
      );
    }

    if (normalizedPrompt.includes("dynamic import") || normalizedPrompt.includes("lazy")) {
      return this.indentBlock(
        [
          'const HeavySurface = dynamic(() => import("./HeavySurface"), {',
          "  loading: () => null,",
          "  ssr: false",
          "});"
        ],
        indentation
      );
    }

    if (normalizedPrompt.includes("hook")) {
      return this.indentBlock(
        useTypes
          ? [
              "function useStableSelection<T extends { id: string }>(items: readonly T[]) {",
              "  const [selectedId, setSelectedId] = useState<string | null>(null);",
              "  const selectedItem = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId]);",
              "",
              "  return { selectedId, selectedItem, setSelectedId } as const;",
              "}"
            ]
          : [
              "function useStableSelection(items) {",
              "  const [selectedId, setSelectedId] = useState(null);",
              "  const selectedItem = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId]);",
              "",
              "  return { selectedId, selectedItem, setSelectedId };",
              "}"
            ],
        indentation
      );
    }

    if (normalizedPrompt.includes("split") || normalizedPrompt.includes("component")) {
      return this.indentBlock(
        useTypes
          ? [
              "interface ExtractedSectionProps {",
              "  readonly title: string;",
              "  readonly children: React.ReactNode;",
              "}",
              "",
              "function ExtractedSection({ title, children }: ExtractedSectionProps) {",
              "  return (",
              "    <section aria-labelledby={`${title}-heading`}>",
              "      <h2 id={`${title}-heading`}>{title}</h2>",
              "      {children}",
              "    </section>",
              "  );",
              "}"
            ]
          : [
              "function ExtractedSection({ title, children }) {",
              "  return (",
              "    <section aria-labelledby={`${title}-heading`}>",
              "      <h2 id={`${title}-heading`}>{title}</h2>",
              "      {children}",
              "    </section>",
              "  );",
              "}"
            ],
        indentation
      );
    }

    if (normalizedPrompt.includes("ugly") || normalizedPrompt.includes("quality") || normalizedPrompt.includes("cleanup")) {
      return this.indentBlock(
        useTypes
          ? [
              "function groupByKey<T, K>(items: readonly T[], getKey: (item: T) => K): Map<K, T[]> {",
              "  const grouped = new Map<K, T[]>();",
              "",
              "  for (const item of items) {",
              "    const key = getKey(item);",
              "    const bucket = grouped.get(key);",
              "",
              "    if (bucket) {",
              "      bucket.push(item);",
              "      continue;",
              "    }",
              "",
              "    grouped.set(key, [item]);",
              "  }",
              "",
              "  return grouped;",
              "}"
            ]
          : [
              "function groupByKey(items, getKey) {",
              "  const grouped = new Map();",
              "",
              "  for (const item of items) {",
              "    const key = getKey(item);",
              "    const bucket = grouped.get(key);",
              "",
              "    if (bucket) {",
              "      bucket.push(item);",
              "      continue;",
              "    }",
              "",
              "    grouped.set(key, [item]);",
              "  }",
              "",
              "  return grouped;",
              "}"
            ],
        indentation
      );
    }

    return undefined;
  }

  private indentBlock(lines: readonly string[], indentation: string): string {
    return lines.map((line) => (line.length === 0 ? "" : `${indentation}${line}`)).join("\n");
  }

  private escapeMarkdown(value: string): string {
    return value.replace(/([\\`*_{}[\]()#+\-.!|>])/gu, "\\$1");
  }
}
