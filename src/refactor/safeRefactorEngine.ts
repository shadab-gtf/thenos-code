import path from "node:path";
import ts from "typescript";
import * as vscode from "vscode";
import type { RestorePointStore } from "../history/restorePointStore";
import type { OptimizationMode } from "../types/analysis";

interface TextReplacement {
  readonly range: vscode.Range;
  readonly replacementText: string;
}

interface RefactorPlan {
  readonly title: string;
  readonly beforeMetric: string;
  readonly afterMetric: string;
  readonly replacements: readonly TextReplacement[];
  readonly afterText: string;
}

const lodashImportableNames = new Set([
  "camelCase",
  "capitalize",
  "cloneDeep",
  "debounce",
  "difference",
  "get",
  "groupBy",
  "isEqual",
  "keyBy",
  "merge",
  "omit",
  "pick",
  "sortBy",
  "throttle",
  "uniq",
  "uniqBy"
]);

export class SafeRefactorEngine {
  public constructor(
    private readonly restorePointStore?: RestorePointStore,
    private readonly output?: vscode.OutputChannel
  ) {}

  public createPreviewSnippet(document: vscode.TextDocument, targetLine?: number): string | undefined {
    const plan = this.createPlan(document, targetLine);
    if (!plan) {
      return undefined;
    }

    const replacementText = plan.replacements
      .map((replacement) => replacement.replacementText.trim())
      .filter((replacement) => replacement.length > 0)
      .join("\n\n");

    const snippet = replacementText.length > 0 ? replacementText : plan.afterText;
    const clippedSnippet = snippet.length > 1600 ? `${snippet.slice(0, 1600)}\n// ... preview clipped` : snippet;

    return [`${plan.title}: ${plan.beforeMetric} -> ${plan.afterMetric}`, "", clippedSnippet].join("\n");
  }

  public async applyThenosFixActiveEditor(targetLine?: number): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage("Thenos: Open a TypeScript or JavaScript file before applying a fix.");
      return;
    }

    const line = targetLine ?? editor.selection.active.line + 1;
    this.log(`Fix with Thenos requested: ${editor.document.uri.fsPath}:${line}`);
    const plan = this.createPlan(editor.document, line);
    const directive = this.readNearbyThenosDirective(editor.document, line - 1);
    const directivePlan = plan ?? (directive ? this.createInputPlan(editor.document, directive, "safe") : undefined);
    const activePlan = directivePlan;
    if (!activePlan) {
      this.log(`No automatic fix plan found at line ${line}.`);
      vscode.window.showInformationMessage(
        "Thenos: No exact line fix was found. Try previewing the nearest deterministic file refactor.",
        "Preview File Refactor",
        "Open File Report"
      ).then((choice) => {
        if (choice === "Preview File Refactor") {
          vscode.commands.executeCommand("thenos.safeRefactorComponent");
        }

        if (choice === "Open File Report") {
          vscode.commands.executeCommand("thenos.optimizeFile");
        }
      });
      return;
    }

    await this.restorePointStore?.create(editor.document ? [editor.document] : [], activePlan.title, "safe", [
      `${activePlan.beforeMetric} -> ${activePlan.afterMetric}`
    ]);

    const workspaceEdit = new vscode.WorkspaceEdit();
    for (const replacement of activePlan.replacements) {
      workspaceEdit.replace(editor.document.uri, replacement.range, replacement.replacementText);
    }

    await vscode.workspace.applyEdit(workspaceEdit);
    await editor.document.save();
    await this.showPostApplyActions(`Thenos: Fixed with Thenos. ${activePlan.beforeMetric} -> ${activePlan.afterMetric}.`);
  }

  public async previewAndApplyActiveEditor(targetLine?: number): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage("Thenos: Open a TypeScript or JavaScript file before running a safe refactor.");
      return;
    }

    const activeLine = targetLine ?? editor.selection.active.line + 1;
    this.log(`Preview deterministic refactor requested: ${editor.document.uri.fsPath}:${activeLine}`);
    const plan = this.createPlan(editor.document, activeLine) ?? this.createPlan(editor.document);
    if (!plan) {
      this.log(`No deterministic preview plan found for ${editor.document.uri.fsPath}.`);
      vscode.window.showInformationMessage(
        "Thenos: No deterministic AST-safe refactor is available for this exact file shape yet. Open the full file report for the manual plan.",
        "Open File Report"
      ).then((choice) => {
        if (choice === "Open File Report") {
          vscode.commands.executeCommand("thenos.optimizeFile");
        }
      });
      return;
    }

    const previewDocument = await vscode.workspace.openTextDocument({
      content: plan.afterText,
      language: editor.document.languageId
    });

    await vscode.commands.executeCommand(
      "vscode.diff",
      editor.document.uri,
      previewDocument.uri,
      `Thenos Preview: ${plan.title} (${plan.beforeMetric} -> ${plan.afterMetric})`
    );

    const choice = await vscode.window.showInformationMessage(
      `Thenos preview ready. ${plan.beforeMetric} -> ${plan.afterMetric}. Apply AST-safe refactor?`,
      { modal: true },
      "Apply Refactor",
      "Reject"
    );

    if (choice !== "Apply Refactor") {
      return;
    }

    await this.restorePointStore?.create([editor.document], plan.title, "safe", [`${plan.beforeMetric} -> ${plan.afterMetric}`]);

    const workspaceEdit = new vscode.WorkspaceEdit();
    for (const replacement of plan.replacements) {
      workspaceEdit.replace(editor.document.uri, replacement.range, replacement.replacementText);
    }

    await vscode.workspace.applyEdit(workspaceEdit);
    await editor.document.save();
    await this.showPostApplyActions(`Thenos: Applied ${plan.title}.`);
  }

  public async previewAndApplyInputRefactorActiveEditor(input: string, mode: OptimizationMode): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage("Thenos: Open a source file before applying an input refactor.");
      return;
    }

    const plan = this.createInputPlan(editor.document, input, mode);
    if (!plan) {
      this.log(`No input refactor plan found. input="${input}", file=${editor.document.uri.fsPath}`);
      vscode.window.showInformationMessage(
        "Thenos: No deterministic input refactor matched this file yet. Open the file report for exact findings.",
        "Open File Report"
      ).then((choice) => {
        if (choice === "Open File Report") {
          vscode.commands.executeCommand("thenos.optimizeFile");
        }
      });
      return;
    }

    const previewDocument = await vscode.workspace.openTextDocument({
      content: plan.afterText,
      language: editor.document.languageId
    });

    await vscode.commands.executeCommand(
      "vscode.diff",
      editor.document.uri,
      previewDocument.uri,
      `Thenos Input Preview: ${plan.title} (${plan.beforeMetric} -> ${plan.afterMetric})`
    );

    const choice = await vscode.window.showInformationMessage(
      `Thenos input refactor ready in ${mode} mode. ${plan.beforeMetric} -> ${plan.afterMetric}.`,
      { modal: true },
      "Apply Refactor",
      "Reject"
    );

    if (choice !== "Apply Refactor") {
      return;
    }

    await this.restorePointStore?.create([editor.document], plan.title, mode, [`Input: ${input}`, `${plan.beforeMetric} -> ${plan.afterMetric}`]);

    const workspaceEdit = new vscode.WorkspaceEdit();
    for (const replacement of plan.replacements) {
      workspaceEdit.replace(editor.document.uri, replacement.range, replacement.replacementText);
    }

    await vscode.workspace.applyEdit(workspaceEdit);
    await editor.document.save();
    await this.showPostApplyActions(`Thenos: Applied input refactor. ${plan.beforeMetric} -> ${plan.afterMetric}.`);
  }

  private createInputPlan(document: vscode.TextDocument, input: string, mode: OptimizationMode): RefactorPlan | undefined {
    const normalized = input.toLowerCase();
    const line = vscode.window.activeTextEditor?.document.uri.toString() === document.uri.toString()
      ? vscode.window.activeTextEditor.selection.active.line + 1
      : undefined;

    if (
      normalized.includes("complexity") ||
      normalized.includes("dsa") ||
      normalized.includes("traversal") ||
      normalized.includes("filter") ||
      normalized.includes("rerender") ||
      normalized.includes("render") ||
      normalized.includes("thenos-optimize") ||
      normalized.includes("thenos-improve-complexity") ||
      normalized.includes("thenos-fix-rerenders")
    ) {
      return this.createPlan(document, line) ?? this.createPlan(document);
    }

    if (normalized.includes("bundle") || normalized.includes("import") || normalized.includes("thenos-reduce-bundle")) {
      return this.createPlan(document);
    }

    if (mode !== "safe" && (normalized.includes("architecture") || normalized.includes("split") || normalized.includes("thenos-split-component"))) {
      return this.createPlan(document, line);
    }

    return undefined;
  }

  private async showPostApplyActions(message: string): Promise<void> {
    const choice = await vscode.window.showInformationMessage(message, "Accept", "Rollback", "Open File Report");

    if (choice === "Rollback") {
      await this.restorePointStore?.rollbackLatest();
    }

    if (choice === "Open File Report") {
      vscode.commands.executeCommand("thenos.optimizeFile");
    }
  }

  private readNearbyThenosDirective(document: vscode.TextDocument, activeLine: number): string | undefined {
    const candidateLines = [activeLine, activeLine - 1].filter((line) => line >= 0 && line < document.lineCount);

    for (const line of candidateLines) {
      const text = document.lineAt(line).text.trim();
      const match = /^\/\/\s*(thenos-[a-z-]+)(?:\s+(.*))?$/iu.exec(text);
      const directive = match?.[1];
      if (directive) {
        const detail = match[2] ?? "";
        return `${directive} ${detail}`.trim();
      }
    }

    return undefined;
  }

  public createPlan(document: vscode.TextDocument, targetLine?: number): RefactorPlan | undefined {
    const sourceText = document.getText();
    const sourceFile = ts.createSourceFile(document.fileName, sourceText, ts.ScriptTarget.Latest, true, this.toScriptKind(document.fileName));
    const nestedTraversalPlan = this.createNestedTraversalPlan(document, sourceFile, sourceText, targetLine);
    if (nestedTraversalPlan) {
      return nestedTraversalPlan;
    }

    const complexityPlan = this.createComplexityExtractionPlan(document, sourceFile, sourceText, targetLine);
    if (complexityPlan) {
      return complexityPlan;
    }

    const localStatementPlan = this.createLocalStatementExtractionPlan(document, sourceFile, sourceText, targetLine);
    if (localStatementPlan) {
      return localStatementPlan;
    }

    const conditionPlan = this.createConditionExtractionPlan(document, sourceFile, sourceText, targetLine);
    if (conditionPlan) {
      return conditionPlan;
    }

    if (typeof targetLine === "number") {
      return undefined;
    }

    const replacements: TextReplacement[] = [];
    let transformedImportCount = 0;

    const visit = (node: ts.Node): void => {
      if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) || node.moduleSpecifier.text !== "lodash") {
        ts.forEachChild(node, visit);
        return;
      }

      const importClause = node.importClause;
      const namedBindings = importClause?.namedBindings;
      if (!namedBindings || !ts.isNamedImports(namedBindings) || importClause?.name || importClause?.isTypeOnly) {
        ts.forEachChild(node, visit);
        return;
      }

      const importLines: string[] = [];
      for (const element of namedBindings.elements) {
        const importedName = element.propertyName?.text ?? element.name.text;
        const localName = element.name.text;

        if (!lodashImportableNames.has(importedName)) {
          return;
        }

        importLines.push(`import ${localName} from "lodash/${importedName}";`);
      }

      if (importLines.length === 0) {
        return;
      }

      replacements.push({
        range: new vscode.Range(document.positionAt(node.getStart(sourceFile)), document.positionAt(node.getEnd())),
        replacementText: importLines.join("\n")
      });
      transformedImportCount += importLines.length;
    };

    visit(sourceFile);

    if (replacements.length === 0) {
      return this.createDuplicateImportPlan(document, sourceFile, sourceText);
    }

    return {
      title: "Optimize lodash imports",
      beforeMetric: "Full lodash import",
      afterMetric: `${transformedImportCount} method-level imports`,
      replacements,
      afterText: this.applyReplacements(sourceText, document, replacements)
    };
  }

  private createDuplicateImportPlan(
    document: vscode.TextDocument,
    sourceFile: ts.SourceFile,
    sourceText: string
  ): RefactorPlan | undefined {
    const importsByModule = new Map<string, ts.ImportDeclaration[]>();

    const visit = (node: ts.Node): void => {
      if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) {
        ts.forEachChild(node, visit);
        return;
      }

      const importClause = node.importClause;
      const namedBindings = importClause?.namedBindings;
      if (!namedBindings || !ts.isNamedImports(namedBindings) || importClause.name || importClause.isTypeOnly) {
        ts.forEachChild(node, visit);
        return;
      }

      const entries = importsByModule.get(node.moduleSpecifier.text) ?? [];
      entries.push(node);
      importsByModule.set(node.moduleSpecifier.text, entries);
    };

    visit(sourceFile);

    for (const [moduleSpecifier, declarations] of importsByModule.entries()) {
      if (declarations.length < 2) {
        continue;
      }

      const mergedImports = this.mergeNamedImports(declarations);
      if (mergedImports.length === 0) {
        continue;
      }

      const firstDeclaration = declarations[0];
      if (!firstDeclaration) {
        continue;
      }

      const replacements: TextReplacement[] = [
        {
          range: new vscode.Range(document.positionAt(firstDeclaration.getStart(sourceFile)), document.positionAt(firstDeclaration.getEnd())),
          replacementText: `import { ${mergedImports.join(", ")} } from "${moduleSpecifier}";`
        }
      ];

      for (const declaration of declarations.slice(1)) {
        replacements.push({
          range: this.fullLineRange(document, sourceFile, declaration),
          replacementText: ""
        });
      }

      return {
        title: "Merge duplicate imports",
        beforeMetric: `${declarations.length} import statements`,
        afterMetric: "1 import statement",
        replacements,
        afterText: this.applyReplacements(sourceText, document, replacements)
      };
    }

    return undefined;
  }

  private createNestedTraversalPlan(
    document: vscode.TextDocument,
    sourceFile: ts.SourceFile,
    sourceText: string,
    targetLine?: number
  ): RefactorPlan | undefined {
    let plan: RefactorPlan | undefined;

    const visit = (node: ts.Node): void => {
      if (plan) {
        return;
      }

      if (!ts.isCallExpression(node) || !this.isNamedMethodCall(node, "filter")) {
        ts.forEachChild(node, visit);
        return;
      }

      const statement = this.findEnclosingStatement(node);
      if (!statement || (typeof targetLine === "number" && !this.lineIntersectsNode(sourceFile, statement, targetLine))) {
        ts.forEachChild(node, visit);
        return;
      }

      const match = this.readFilterLookupMatch(node, sourceFile);
      if (!match) {
        ts.forEachChild(node, visit);
        return;
      }

      const lookupName = this.uniqueIdentifier(sourceText, "thenosLookup");
      const indentation = this.indentationForLine(document, statement, sourceFile);
      const lookupDeclaration = `${indentation}const ${lookupName} = new Set(${match.referenceCollection}.map((${match.referenceParam}) => ${match.referenceKeyExpression}));\n`;
      const optimizedFilter = `${match.sourceCollection}.filter((${match.sourceParam}) => ${lookupName}.has(${match.sourceKeyExpression}))`;

      const replacements: TextReplacement[] = [
        {
          range: new vscode.Range(document.positionAt(statement.getStart(sourceFile)), document.positionAt(statement.getStart(sourceFile))),
          replacementText: lookupDeclaration
        },
        {
          range: new vscode.Range(document.positionAt(node.getStart(sourceFile)), document.positionAt(node.getEnd())),
          replacementText: optimizedFilter
        }
      ];

      plan = {
        title: "Replace nested traversal with Set lookup",
        beforeMetric: "O(n^2)",
        afterMetric: "O(n)",
        replacements,
        afterText: this.applyReplacements(sourceText, document, replacements)
      };
    };

    visit(sourceFile);
    return plan;
  }

  private createComplexityExtractionPlan(
    document: vscode.TextDocument,
    sourceFile: ts.SourceFile,
    sourceText: string,
    targetLine?: number
  ): RefactorPlan | undefined {
    const target =
      typeof targetLine === "number"
        ? this.findFunctionLikeAtLine(sourceFile, targetLine)
        : this.findFirstExtractableFunction(sourceFile);
    if (!target?.body || !ts.isBlock(target.body)) {
      return undefined;
    }

    const candidateBranches = target.body.statements
      .filter((statement): statement is ts.IfStatement => ts.isIfStatement(statement))
      .filter((statement) => this.canExtractBranch(statement));

    if (candidateBranches.length < 1) {
      return undefined;
    }

    const branches = candidateBranches.slice(0, 4);
    const parameterName = this.firstFunctionParameterName(target) ?? "value";
    const helperPrefix = this.uniqueIdentifier(sourceText, "thenosHandleBranch");
    const functionIndentation = this.indentationForLine(document, target, sourceFile);
    const helperIndentation = functionIndentation;
    const replacements: TextReplacement[] = [];
    const helperBlocks: string[] = [];

    branches.forEach((branch, index) => {
      const helperName = `${helperPrefix}${index + 1}`;
      const branchText = branch.getText(sourceFile);
      const branchStart = document.positionAt(branch.getStart(sourceFile));
      const branchEnd = document.positionAt(branch.getEnd());
      const parameterType = this.firstFunctionParameterType(target, sourceFile);
      const typedParameter = parameterType ? `${parameterName}: ${parameterType}` : parameterName;
      const helperText = [
        `${helperIndentation}const ${helperName} = (${typedParameter}): void => {`,
        this.indentExistingBlock(branchText, `${helperIndentation}  `),
        `${helperIndentation}};`
      ].join("\n");

      helperBlocks.push(helperText);
      replacements.push({
        range: new vscode.Range(branchStart, branchEnd),
        replacementText: `${helperName}(${parameterName});`
      });
    });

    const insertPosition = document.positionAt(target.body.getStart(sourceFile) + 1);
    replacements.push({
      range: new vscode.Range(insertPosition, insertPosition),
      replacementText: `\n${helperBlocks.join("\n\n")}\n`
    });

    return {
      title: "Extract decision branches",
      beforeMetric: "High cyclomatic complexity",
      afterMetric: `${branches.length} local helpers`,
      replacements,
      afterText: this.applyReplacements(sourceText, document, replacements)
    };
  }

  private createLocalStatementExtractionPlan(
    document: vscode.TextDocument,
    sourceFile: ts.SourceFile,
    sourceText: string,
    targetLine?: number
  ): RefactorPlan | undefined {
    if (typeof targetLine !== "number") {
      return undefined;
    }

    const functionNode = this.findFunctionLikeAtLine(sourceFile, targetLine);
    if (!functionNode?.body || !ts.isBlock(functionNode.body)) {
      return undefined;
    }

    const statement = this.findExtractableIfStatementAtLine(sourceFile, functionNode, targetLine);
    if (!statement || !this.canExtractBranch(statement)) {
      return undefined;
    }

    const parameterName = this.firstFunctionParameterName(functionNode) ?? "value";
    const parameterType = this.firstFunctionParameterType(functionNode, sourceFile);
    const typedParameter = parameterType ? `${parameterName}: ${parameterType}` : parameterName;
    const helperName = this.uniqueIdentifier(sourceText, "thenosExtractedStep");
    const functionIndentation = this.indentationForLine(document, functionNode, sourceFile);
    const statementText = statement.getText(sourceFile);
    const helperText = [
      `${functionIndentation}const ${helperName} = (${typedParameter}): void => {`,
      this.indentExistingBlock(statementText, `${functionIndentation}  `),
      `${functionIndentation}};`
    ].join("\n");
    const insertPosition = document.positionAt(functionNode.body.getStart(sourceFile) + 1);
    const replacements: TextReplacement[] = [
      {
        range: new vscode.Range(insertPosition, insertPosition),
        replacementText: `\n${helperText}\n`
      },
      {
        range: new vscode.Range(document.positionAt(statement.getStart(sourceFile)), document.positionAt(statement.getEnd())),
        replacementText: `${helperName}(${parameterName});`
      }
    ];

    return {
      title: "Extract local decision step",
      beforeMetric: "Inline branch",
      afterMetric: "Named helper",
      replacements,
      afterText: this.applyReplacements(sourceText, document, replacements)
    };
  }

  private createConditionExtractionPlan(
    document: vscode.TextDocument,
    sourceFile: ts.SourceFile,
    sourceText: string,
    targetLine?: number
  ): RefactorPlan | undefined {
    const ifStatement = this.findIfStatementForRefactor(sourceFile, targetLine);
    if (!ifStatement) {
      return undefined;
    }

    const condition = ifStatement.expression.getText(sourceFile);
    if (condition.length < 12 || ts.isIdentifier(ifStatement.expression)) {
      return undefined;
    }

    const conditionName = this.uniqueIdentifier(sourceText, this.booleanNameForCondition(condition));
    const indentation = this.indentationForLine(document, ifStatement, sourceFile);
    const declaration = `${indentation}const ${conditionName} = ${condition};\n`;
    const replacements: TextReplacement[] = [
      {
        range: new vscode.Range(document.positionAt(ifStatement.getStart(sourceFile)), document.positionAt(ifStatement.getStart(sourceFile))),
        replacementText: declaration
      },
      {
        range: new vscode.Range(document.positionAt(ifStatement.expression.getStart(sourceFile)), document.positionAt(ifStatement.expression.getEnd())),
        replacementText: conditionName
      }
    ];

    return {
      title: "Extract decision condition",
      beforeMetric: "Inline condition",
      afterMetric: "Named boolean",
      replacements,
      afterText: this.applyReplacements(sourceText, document, replacements)
    };
  }

  private findIfStatementForRefactor(sourceFile: ts.SourceFile, targetLine?: number): ts.IfStatement | undefined {
    if (typeof targetLine !== "number") {
      return this.findFirstIfStatement(sourceFile);
    }

    let bestMatch: ts.IfStatement | undefined;

    const visitDirect = (node: ts.Node): void => {
      if (ts.isIfStatement(node) && this.lineIntersectsNode(sourceFile, node, targetLine)) {
        if (!bestMatch || node.getWidth(sourceFile) < bestMatch.getWidth(sourceFile)) {
          bestMatch = node;
        }
      }

      ts.forEachChild(node, visitDirect);
    };

    visitDirect(sourceFile);
    if (bestMatch) {
      return bestMatch;
    }

    const functionNode = this.findFunctionLikeAtLine(sourceFile, targetLine);
    return functionNode ? this.findFirstIfStatement(functionNode) : undefined;
  }

  private findFirstIfStatement(root: ts.Node): ts.IfStatement | undefined {
    let match: ts.IfStatement | undefined;

    const visit = (node: ts.Node): void => {
      if (match) {
        return;
      }

      if (ts.isIfStatement(node)) {
        match = node;
        return;
      }

      ts.forEachChild(node, visit);
    };

    visit(root);
    return match;
  }

  private booleanNameForCondition(condition: string): string {
    if (condition.includes("!==") || condition.includes("!=")) {
      return "thenosShouldSkip";
    }

    if (condition.includes("&&")) {
      return "thenosCanProceed";
    }

    if (condition.includes("||")) {
      return "thenosHasRisk";
    }

    return "thenosCondition";
  }

  private findExtractableIfStatementAtLine(
    sourceFile: ts.SourceFile,
    root: ts.Node,
    targetLine: number
  ): ts.IfStatement | undefined {
    let bestMatch: ts.IfStatement | undefined;

    const visit = (node: ts.Node): void => {
      if (ts.isIfStatement(node) && this.lineIntersectsNode(sourceFile, node, targetLine)) {
        if (!bestMatch || node.getWidth(sourceFile) < bestMatch.getWidth(sourceFile)) {
          bestMatch = node;
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(root);
    return bestMatch;
  }

  private findFunctionLikeAtLine(
    sourceFile: ts.SourceFile,
    targetLine: number
  ): ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration | undefined {
    let bestMatch: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration | undefined;

    const visit = (node: ts.Node): void => {
      if (this.isFunctionLikeWithBody(node) && this.lineIntersectsNode(sourceFile, node, targetLine)) {
        if (!bestMatch || node.getWidth(sourceFile) < bestMatch.getWidth(sourceFile)) {
          bestMatch = node;
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return bestMatch;
  }

  private findFirstExtractableFunction(
    sourceFile: ts.SourceFile
  ): ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration | undefined {
    let match: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration | undefined;

    const visit = (node: ts.Node): void => {
      if (match) {
        return;
      }

      if (this.isFunctionLikeWithBody(node) && node.body && ts.isBlock(node.body)) {
        const extractableBranches = node.body.statements
          .filter((statement): statement is ts.IfStatement => ts.isIfStatement(statement))
          .filter((statement) => this.canExtractBranch(statement));

        if (extractableBranches.length > 0) {
          match = node;
          return;
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return match;
  }

  private isFunctionLikeWithBody(
    node: ts.Node
  ): node is ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration {
    return (
      (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node)) &&
      Boolean(node.body)
    );
  }

  private canExtractBranch(statement: ts.IfStatement): boolean {
    if (statement.elseStatement) {
      return false;
    }

    return !this.containsUnsafeControlFlow(statement.thenStatement);
  }

  private containsUnsafeControlFlow(node: ts.Node): boolean {
    let unsafe = false;

    const visit = (child: ts.Node): void => {
      if (unsafe) {
        return;
      }

      if (
        ts.isReturnStatement(child) ||
        ts.isBreakStatement(child) ||
        ts.isContinueStatement(child) ||
        ts.isThrowStatement(child) ||
        ts.isYieldExpression(child)
      ) {
        unsafe = true;
        return;
      }

      ts.forEachChild(child, visit);
    };

    visit(node);
    return unsafe;
  }

  private firstFunctionParameterName(
    node: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration
  ): string | undefined {
    const parameter = node.parameters[0];
    return parameter && ts.isIdentifier(parameter.name) ? parameter.name.text : undefined;
  }

  private firstFunctionParameterType(
    node: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration,
    sourceFile: ts.SourceFile
  ): string | undefined {
    const parameter = node.parameters[0];
    return parameter?.type?.getText(sourceFile);
  }

  private indentExistingBlock(text: string, indentation: string): string {
    return text
      .split(/\r?\n/u)
      .map((line) => `${indentation}${line}`)
      .join("\n");
  }

  private readFilterLookupMatch(
    outerCall: ts.CallExpression,
    sourceFile: ts.SourceFile
  ):
    | {
        readonly sourceCollection: string;
        readonly sourceParam: string;
        readonly sourceKeyExpression: string;
        readonly referenceCollection: string;
        readonly referenceParam: string;
        readonly referenceKeyExpression: string;
      }
    | undefined {
    if (!ts.isPropertyAccessExpression(outerCall.expression)) {
      return undefined;
    }

    const sourceCollection = outerCall.expression.expression.getText(sourceFile);
    const callback = outerCall.arguments[0];
    if (!callback || (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))) {
      return undefined;
    }

    const sourceParam = this.firstIdentifierParameter(callback);
    if (!sourceParam) {
      return undefined;
    }

    const innerCall = this.findInnerLookupCall(callback.body);
    if (!innerCall || !ts.isPropertyAccessExpression(innerCall.expression)) {
      return undefined;
    }

    const referenceCollection = innerCall.expression.expression.getText(sourceFile);
    const referenceCallback = innerCall.arguments[0];
    if (!referenceCallback || (!ts.isArrowFunction(referenceCallback) && !ts.isFunctionExpression(referenceCallback))) {
      return undefined;
    }

    const referenceParam = this.firstIdentifierParameter(referenceCallback);
    if (!referenceParam) {
      return undefined;
    }

    const equality = this.findEqualityExpression(referenceCallback.body);
    if (!equality) {
      return undefined;
    }

    const keyMatch = this.readMatchingKeyExpressions(equality, sourceParam, referenceParam, sourceFile);
    if (!keyMatch) {
      return undefined;
    }

    return {
      sourceCollection,
      sourceParam,
      sourceKeyExpression: keyMatch.sourceKeyExpression,
      referenceCollection,
      referenceParam,
      referenceKeyExpression: keyMatch.referenceKeyExpression
    };
  }

  private findInnerLookupCall(node: ts.Node): ts.CallExpression | undefined {
    let found: ts.CallExpression | undefined;

    const visit = (child: ts.Node): void => {
      if (found) {
        return;
      }

      if (ts.isCallExpression(child) && (this.isNamedMethodCall(child, "some") || this.isNamedMethodCall(child, "find"))) {
        found = child;
        return;
      }

      ts.forEachChild(child, visit);
    };

    visit(node);
    return found;
  }

  private findEqualityExpression(node: ts.Node): ts.BinaryExpression | undefined {
    let found: ts.BinaryExpression | undefined;

    const visit = (child: ts.Node): void => {
      if (found) {
        return;
      }

      if (
        ts.isBinaryExpression(child) &&
        (child.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          child.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken)
      ) {
        found = child;
        return;
      }

      ts.forEachChild(child, visit);
    };

    visit(node);
    return found;
  }

  private readMatchingKeyExpressions(
    equality: ts.BinaryExpression,
    sourceParam: string,
    referenceParam: string,
    sourceFile: ts.SourceFile
  ): { readonly sourceKeyExpression: string; readonly referenceKeyExpression: string } | undefined {
    const left = this.readPropertyAccess(equality.left);
    const right = this.readPropertyAccess(equality.right);

    if (!left || !right) {
      return undefined;
    }

    if (left.rootName === sourceParam && right.rootName === referenceParam && left.propertyName === right.propertyName) {
      return {
        sourceKeyExpression: equality.left.getText(sourceFile),
        referenceKeyExpression: equality.right.getText(sourceFile)
      };
    }

    if (left.rootName === referenceParam && right.rootName === sourceParam && left.propertyName === right.propertyName) {
      return {
        sourceKeyExpression: equality.right.getText(sourceFile),
        referenceKeyExpression: equality.left.getText(sourceFile)
      };
    }

    return undefined;
  }

  private readPropertyAccess(node: ts.Expression): { readonly rootName: string; readonly propertyName: string } | undefined {
    if (!ts.isPropertyAccessExpression(node)) {
      return undefined;
    }

    const root = node.expression;
    if (!ts.isIdentifier(root)) {
      return undefined;
    }

    return {
      rootName: root.text,
      propertyName: node.name.text
    };
  }

  private firstIdentifierParameter(node: ts.ArrowFunction | ts.FunctionExpression): string | undefined {
    const parameter = node.parameters[0];
    return parameter && ts.isIdentifier(parameter.name) ? parameter.name.text : undefined;
  }

  private isNamedMethodCall(node: ts.CallExpression, methodName: string): boolean {
    return ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === methodName;
  }

  private findEnclosingStatement(node: ts.Node): ts.Statement | undefined {
    let current: ts.Node | undefined = node;

    while (current) {
      if (ts.isStatement(current)) {
        return current;
      }

      current = current.parent;
    }

    return undefined;
  }

  private lineIntersectsNode(sourceFile: ts.SourceFile, node: ts.Node, line: number): boolean {
    const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
    return line >= startLine && line <= endLine;
  }

  private indentationForLine(document: vscode.TextDocument, node: ts.Node, sourceFile: ts.SourceFile): string {
    const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
    return document.lineAt(line).text.match(/^\s*/u)?.[0] ?? "";
  }

  private uniqueIdentifier(sourceText: string, baseName: string): string {
    let candidate = baseName;
    let index = 2;

    while (new RegExp(`\\b${candidate}\\b`, "u").test(sourceText)) {
      candidate = `${baseName}${index}`;
      index += 1;
    }

    return candidate;
  }

  private mergeNamedImports(declarations: readonly ts.ImportDeclaration[]): readonly string[] {
    const names = new Map<string, string>();

    for (const declaration of declarations) {
      const namedBindings = declaration.importClause?.namedBindings;
      if (!namedBindings || !ts.isNamedImports(namedBindings)) {
        continue;
      }

      for (const element of namedBindings.elements) {
        const importName = element.propertyName?.text ?? element.name.text;
        const localName = element.name.text;
        const renderedName = importName === localName ? localName : `${importName} as ${localName}`;
        names.set(renderedName, renderedName);
      }
    }

    return [...names.values()].sort((left, right) => left.localeCompare(right));
  }

  private fullLineRange(document: vscode.TextDocument, sourceFile: ts.SourceFile, node: ts.Node): vscode.Range {
    const start = document.positionAt(node.getStart(sourceFile));
    const end = document.positionAt(node.getEnd());
    const nextLine = end.line + 1;

    if (nextLine < document.lineCount) {
      return new vscode.Range(start.line, 0, nextLine, 0);
    }

    return new vscode.Range(start.line, 0, end.line, document.lineAt(end.line).text.length);
  }

  private applyReplacements(sourceText: string, document: vscode.TextDocument, replacements: readonly TextReplacement[]): string {
    const sorted = [...replacements].sort((left, right) => document.offsetAt(right.range.start) - document.offsetAt(left.range.start));
    let output = sourceText;

    for (const replacement of sorted) {
      const start = document.offsetAt(replacement.range.start);
      const end = document.offsetAt(replacement.range.end);
      output = `${output.slice(0, start)}${replacement.replacementText}${output.slice(end)}`;
    }

    return output;
  }

  private toScriptKind(fileName: string): ts.ScriptKind {
    const extension = path.extname(fileName);

    switch (extension) {
      case ".tsx":
        return ts.ScriptKind.TSX;
      case ".jsx":
        return ts.ScriptKind.JSX;
      case ".js":
      case ".mjs":
      case ".cjs":
        return ts.ScriptKind.JS;
      default:
        return ts.ScriptKind.TS;
    }
  }

  private log(message: string): void {
    this.output?.appendLine(`[${new Date().toISOString()}] ${message}`);
  }
}
