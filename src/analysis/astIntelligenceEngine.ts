import path from "node:path";
import ts from "typescript";
import type {
  AnalysisFinding,
  AstFileAnalysis,
  ComponentReference,
  ImportReference,
  ImpactLevel,
  MetricDelta,
  ProjectFile,
  Severity
} from "../types/analysis";
import { findingId } from "../utils/hash";

interface FunctionMetrics {
  readonly name: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly cyclomaticComplexity: number;
  readonly maxLoopDepth: number;
  readonly arrayTraversalCount: number;
  readonly nestedArrayTraversalCount: number;
  readonly allocationInLoopCount: number;
  readonly largeLiteralCount: number;
  readonly maxBlockDepth: number;
  readonly recursive: boolean;
}

interface ReactFunctionMetrics {
  readonly componentName: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly hookCount: number;
  readonly stateHookCount: number;
  readonly jsxNodeCount: number;
  readonly inlineRenderPropCount: number;
  readonly effectWithEmptyDependenciesCount: number;
}

const traversalMethods = new Set(["map", "filter", "reduce", "forEach", "find", "some", "every", "sort", "flatMap"]);
const hookNames = new Set(["useEffect", "useLayoutEffect", "useMemo", "useCallback", "useState", "useReducer", "useRef"]);
const clickableTags = new Set(["div", "span", "section", "article"]);

export class AstIntelligenceEngine {
  public analyzeFile(file: ProjectFile): AstFileAnalysis {
    const content = file.content ?? "";
    const sourceFile = ts.createSourceFile(
      file.absolutePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      this.toScriptKind(file.extension)
    );

    const findings: AnalysisFinding[] = [];
    const imports: ImportReference[] = [];
    const components: ComponentReference[] = [];
    const sourcePrefix = content.slice(0, 80).trimStart();
    const hasUseClientDirective = sourcePrefix.startsWith("\"use client\"") || sourcePrefix.startsWith("'use client'");
    let metadataExportCount = 0;
    let headingOneCount = 0;
    let imageCount = 0;
    let nextImageCount = 0;

    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) {
        imports.push(this.readImport(node, file, sourceFile));
      }

      if (this.isMetadataExport(node)) {
        metadataExportCount += 1;
      }

      if (this.isAnalyzableFunction(node)) {
        const functionMetrics = this.measureFunction(node, sourceFile);
        this.addComplexityFindings(file, functionMetrics, findings);

        const reactMetrics = this.measureReactFunction(node, sourceFile);
        if (reactMetrics) {
          components.push({
            name: reactMetrics.componentName,
            sourcePath: file.relativePath,
            line: reactMetrics.startLine,
            hookCount: reactMetrics.hookCount,
            stateHookCount: reactMetrics.stateHookCount,
            clientComponent: hasUseClientDirective
          });

          this.addReactFindings(file, reactMetrics, functionMetrics, hasUseClientDirective, findings);
        }
      }

      if (ts.isJsxElement(node)) {
        const tagName = this.getJsxTagName(node.openingElement.tagName);
        if (tagName === "h1") {
          headingOneCount += 1;
        }

        if (tagName === "img" || tagName === "Image") {
          imageCount += 1;
          if (tagName === "Image") {
            nextImageCount += 1;
          }

          this.addImageFindings(file, sourceFile, node.openingElement, tagName, findings);
        }

        this.addInteractiveA11yFinding(file, sourceFile, node.openingElement, tagName, findings);
      }

      if (ts.isJsxSelfClosingElement(node)) {
        const tagName = this.getJsxTagName(node.tagName);
        if (tagName === "img" || tagName === "Image") {
          imageCount += 1;
          if (tagName === "Image") {
            nextImageCount += 1;
          }

          this.addImageFindings(file, sourceFile, node, tagName, findings);
        }

        this.addInteractiveA11yFinding(file, sourceFile, node, tagName, findings);
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    if (headingOneCount > 1) {
      findings.push(this.createFinding(file, "seo", "warning", "medium", 1, {
        title: "Multiple h1 headings detected",
        evidence: `${headingOneCount} h1 elements appear in this file.`,
        recommendation: "Keep one primary h1 per page or major document context to preserve semantic hierarchy."
      }));
    }

    return {
      file,
      imports,
      components,
      findings,
      hasUseClientDirective,
      metadataExportCount,
      headingOneCount,
      imageCount,
      nextImageCount
    };
  }

  private toScriptKind(extension: string): ts.ScriptKind {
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

  private readImport(node: ts.ImportDeclaration, file: ProjectFile, sourceFile: ts.SourceFile): ImportReference {
    const importedNames: string[] = [];
    let defaultImport: string | undefined;
    let namespaceImport: string | undefined;

    if (node.importClause?.name) {
      defaultImport = node.importClause.name.text;
    }

    const namedBindings = node.importClause?.namedBindings;
    if (namedBindings && ts.isNamedImports(namedBindings)) {
      for (const element of namedBindings.elements) {
        importedNames.push(element.name.text);
      }
    }

    if (namedBindings && ts.isNamespaceImport(namedBindings)) {
      namespaceImport = namedBindings.name.text;
    }

    const moduleSpecifier = ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : "";
    const line = this.lineOf(sourceFile, node);
    const base = {
      sourcePath: file.relativePath,
      moduleSpecifier,
      importedNames,
      isTypeOnly: node.importClause?.isTypeOnly === true,
      line
    };

    return {
      ...base,
      ...(defaultImport ? { defaultImport } : {}),
      ...(namespaceImport ? { namespaceImport } : {})
    };
  }

  private isAnalyzableFunction(
    node: ts.Node
  ): node is ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration {
    return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node);
  }

  private measureFunction(
    node: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration,
    sourceFile: ts.SourceFile
  ): FunctionMetrics {
    const name = this.getFunctionName(node);
    const startLine = this.lineOf(sourceFile, node);
    const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
    let cyclomaticComplexity = 1;
    let currentLoopDepth = 0;
    let maxLoopDepth = 0;
    let arrayTraversalCount = 0;
    let nestedArrayTraversalCount = 0;
    let allocationInLoopCount = 0;
    let largeLiteralCount = 0;
    let currentBlockDepth = 0;
    let maxBlockDepth = 0;
    let recursive = false;

    const walk = (child: ts.Node): void => {
      if (child !== node && this.isAnalyzableFunction(child)) {
        return;
      }

      if (ts.isBlock(child)) {
        currentBlockDepth += 1;
        maxBlockDepth = Math.max(maxBlockDepth, currentBlockDepth);
        ts.forEachChild(child, walk);
        currentBlockDepth -= 1;
        return;
      }

      if (this.isDecisionNode(child)) {
        cyclomaticComplexity += 1;
      }

      if (this.isLoopNode(child)) {
        currentLoopDepth += 1;
        maxLoopDepth = Math.max(maxLoopDepth, currentLoopDepth);
        ts.forEachChild(child, walk);
        currentLoopDepth -= 1;
        return;
      }

      if (ts.isCallExpression(child)) {
        if (this.isArrayTraversalCall(child)) {
          arrayTraversalCount += 1;

          if (this.hasNestedArrayTraversalInCallback(child)) {
            nestedArrayTraversalCount += 1;
          }
        }

        if (name !== "anonymous" && ts.isIdentifier(child.expression) && child.expression.text === name) {
          recursive = true;
        }
      }

      if (currentLoopDepth > 0 && this.isAllocationNode(child)) {
        allocationInLoopCount += 1;
      }

      if (this.isLargeLiteral(child)) {
        largeLiteralCount += 1;
      }

      ts.forEachChild(child, walk);
    };

    walk(node);

    return {
      name,
      startLine,
      endLine,
      cyclomaticComplexity,
      maxLoopDepth,
      arrayTraversalCount,
      nestedArrayTraversalCount,
      allocationInLoopCount,
      largeLiteralCount,
      maxBlockDepth,
      recursive
    };
  }

  private measureReactFunction(
    node: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration,
    sourceFile: ts.SourceFile
  ): ReactFunctionMetrics | undefined {
    const componentName = this.getFunctionName(node);
    if (!this.looksLikeReactComponent(componentName, node)) {
      return undefined;
    }

    let hookCount = 0;
    let stateHookCount = 0;
    let jsxNodeCount = 0;
    let inlineRenderPropCount = 0;
    let effectWithEmptyDependenciesCount = 0;

    const walk = (child: ts.Node): void => {
      if (child !== node && this.isAnalyzableFunction(child)) {
        return;
      }

      if (ts.isCallExpression(child)) {
        const callName = this.getCallName(child);

        if (callName && (hookNames.has(callName) || callName.startsWith("use"))) {
          hookCount += 1;
        }

        if (callName === "useState" || callName === "useReducer") {
          stateHookCount += 1;
        }

        if ((callName === "useEffect" || callName === "useLayoutEffect") && this.hasEmptyDependencyArray(child)) {
          effectWithEmptyDependenciesCount += 1;
        }
      }

      if (ts.isJsxAttribute(child) && child.initializer && ts.isJsxExpression(child.initializer)) {
        const expression = child.initializer.expression;
        if (expression && this.isInlineRenderIdentity(expression)) {
          inlineRenderPropCount += 1;
        }
      }

      if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
        jsxNodeCount += 1;
      }

      ts.forEachChild(child, walk);
    };

    walk(node);

    return {
      componentName,
      startLine: this.lineOf(sourceFile, node),
      endLine: sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1,
      hookCount,
      stateHookCount,
      jsxNodeCount,
      inlineRenderPropCount,
      effectWithEmptyDependenciesCount
    };
  }

  private addComplexityFindings(file: ProjectFile, metrics: FunctionMetrics, findings: AnalysisFinding[]): void {
    if (metrics.maxLoopDepth >= 3) {
      findings.push(this.createFinding(file, "complexity", "critical", "high", metrics.startLine, {
        title: "Cubic loop nesting detected",
        evidence: `${metrics.name} reaches ${metrics.maxLoopDepth} nested loop levels.`,
        recommendation: "Replace repeated traversal with indexed lookup structures, precomputed maps, or streaming aggregation.",
        metrics: [
          {
            label: "Complexity",
            before: "O(n^3)",
            after: "O(n log n) or O(n)"
          }
        ]
      }));
    } else if (metrics.maxLoopDepth >= 2) {
      findings.push(this.createFinding(file, "complexity", "warning", "high", metrics.startLine, {
        title: "Quadratic loop nesting detected",
        evidence: `${metrics.name} contains nested loops.`,
        recommendation: "Use a HashMap, Set, indexed join, or single-pass traversal to avoid O(n^2) behavior.",
        metrics: [
          {
            label: "Complexity",
            before: "O(n^2)",
            after: "O(n)"
          }
        ]
      }));
    }

    if (metrics.arrayTraversalCount >= 5) {
      findings.push(this.createFinding(file, "complexity", "warning", "medium", metrics.startLine, {
        title: "Repeated array traversals detected",
        evidence: `${metrics.name} performs ${metrics.arrayTraversalCount} array traversal operations.`,
        recommendation: "Fuse compatible map/filter/reduce passes or precompute reusable lookup structures.",
        metrics: [
          {
            label: "Traversal passes",
            before: String(metrics.arrayTraversalCount),
            after: "1-2"
          }
        ]
      }));
    }

    if (metrics.nestedArrayTraversalCount > 0) {
      findings.push(this.createFinding(file, "complexity", "warning", "high", metrics.startLine, {
        title: "O(n^2) collection traversal detected",
        evidence: `${metrics.name} runs array traversal inside another traversal callback.`,
        recommendation: "Build a Set or Map before the hot path, then perform a single lookup per item.",
        metrics: [
          {
            label: "Complexity",
            before: "O(n^2)",
            after: "O(n)"
          }
        ]
      }));
    }

    if (metrics.allocationInLoopCount >= 5) {
      findings.push(this.createFinding(file, "memory", "warning", "medium", metrics.startLine, {
        title: "Allocation-heavy loop",
        evidence: `${metrics.name} allocates ${metrics.allocationInLoopCount} arrays, objects, spreads, or class instances inside loop scopes.`,
        recommendation: "Move stable allocations outside the loop, reuse buffers, or stream results through a single accumulator.",
        metrics: [
          {
            label: "Allocations",
            before: `${metrics.allocationInLoopCount} inside loops`,
            after: "hoisted or streamed"
          }
        ]
      }));
    }

    if (metrics.largeLiteralCount > 0) {
      findings.push(this.createFinding(file, "memory", "info", "medium", metrics.startLine, {
        title: "Large in-memory literal",
        evidence: `${metrics.name} contains a large array or object literal.`,
        recommendation: "Move large static data to a lazy-loaded module, data file, or server boundary when it is not critical to initial execution."
      }));
    }

    if (metrics.cyclomaticComplexity >= 18) {
      findings.push(this.createFinding(file, "maintainability", "critical", "high", metrics.startLine, {
        title: "High cyclomatic complexity",
        evidence: `${metrics.name} has estimated cyclomatic complexity ${metrics.cyclomaticComplexity}.`,
        recommendation: "Split decision-heavy logic into smaller pure functions with explicit input/output contracts."
      }));
    } else if (metrics.cyclomaticComplexity >= 11) {
      findings.push(this.createFinding(file, "maintainability", "warning", "medium", metrics.startLine, {
        title: "Elevated cyclomatic complexity",
        evidence: `${metrics.name} has estimated cyclomatic complexity ${metrics.cyclomaticComplexity}.`,
        recommendation: "Extract branches into named functions or lookup tables before the function becomes difficult to review."
      }));
    }

    if (metrics.maxBlockDepth >= 7) {
      findings.push(this.createFinding(file, "style", "warning", "medium", metrics.startLine, {
        title: "Deeply nested control flow",
        evidence: `${metrics.name} reaches ${metrics.maxBlockDepth} nested block levels.`,
        recommendation: "Use guard clauses, named helpers, or lookup tables to flatten the control path before adding more behavior."
      }));
    }

    if (metrics.recursive && metrics.endLine - metrics.startLine > 80) {
      findings.push(this.createFinding(file, "complexity", "warning", "medium", metrics.startLine, {
        title: "Large recursive function",
        evidence: `${metrics.name} is recursive and spans ${metrics.endLine - metrics.startLine + 1} lines.`,
        recommendation: "Validate recursion depth and consider iterative traversal or memoization for production-scale inputs."
      }));
    }
  }

  private addReactFindings(
    file: ProjectFile,
    reactMetrics: ReactFunctionMetrics,
    functionMetrics: FunctionMetrics,
    hasUseClientDirective: boolean,
    findings: AnalysisFinding[]
  ): void {
    const componentLineCount = reactMetrics.endLine - reactMetrics.startLine + 1;

    if (componentLineCount >= 260) {
      findings.push(this.createFinding(file, "architecture", "warning", "high", reactMetrics.startLine, {
        title: "Giant React component",
        evidence: `${reactMetrics.componentName} spans ${componentLineCount} lines and owns ${reactMetrics.jsxNodeCount} JSX nodes.`,
        recommendation: "Split layout sections, extract stateful hooks, and move stable UI into memoized presentational components.",
        metrics: [
          {
            label: "Component size",
            before: `${componentLineCount} lines`,
            after: "<160 lines"
          }
        ]
      }));
    }

    if (reactMetrics.jsxNodeCount >= 90) {
      findings.push(this.createFinding(file, "react", "warning", "medium", reactMetrics.startLine, {
        title: "Expensive JSX render tree",
        evidence: `${reactMetrics.componentName} renders ${reactMetrics.jsxNodeCount} JSX nodes in one component boundary.`,
        recommendation: "Split low-priority regions, virtualize repeated lists, and memoize stable subtrees behind typed props.",
        metrics: [
          {
            label: "Render tree",
            before: `${reactMetrics.jsxNodeCount} JSX nodes`,
            after: "split boundaries"
          }
        ]
      }));
    }

    if (hasUseClientDirective && file.lineCount > 280) {
      findings.push(this.createFinding(file, "react", "warning", "high", reactMetrics.startLine, {
        title: "Hydration-heavy client component",
        evidence: `${reactMetrics.componentName} is in a large client file with ${file.lineCount} lines.`,
        recommendation: "Split static layout into server components and keep only interactive islands behind client boundaries.",
        metrics: [
          {
            label: "Hydration scope",
            before: "Large client file",
            after: "Small client island"
          }
        ]
      }));
    }

    if (reactMetrics.stateHookCount >= 6) {
      findings.push(this.createFinding(file, "react", "warning", "medium", reactMetrics.startLine, {
        title: "State explosion risk",
        evidence: `${reactMetrics.componentName} uses ${reactMetrics.stateHookCount} state/reducer hooks.`,
        recommendation: "Consolidate related state into a reducer or move derived state out of React state."
      }));
    }

    if (reactMetrics.inlineRenderPropCount >= 4) {
      findings.push(this.createFinding(file, "react", "warning", "medium", reactMetrics.startLine, {
        title: "Unstable JSX prop identities",
        evidence: `${reactMetrics.componentName} passes ${reactMetrics.inlineRenderPropCount} inline object, array, or function props.`,
        recommendation: "Stabilize expensive props with memoized values or extract child components where identity churn matters."
      }));
    }

    if (reactMetrics.effectWithEmptyDependenciesCount > 0 && functionMetrics.cyclomaticComplexity >= 8) {
      findings.push(this.createFinding(file, "react", "warning", "medium", reactMetrics.startLine, {
        title: "Effect dependency audit needed",
        evidence: `${reactMetrics.componentName} has an empty dependency effect inside non-trivial render logic.`,
        recommendation: "Verify captured values and stale closure risk. Prefer explicit dependencies or server-side data flow."
      }));
    }

    if (functionMetrics.arrayTraversalCount >= 4 && hasUseClientDirective) {
      findings.push(this.createFinding(file, "react", "warning", "medium", reactMetrics.startLine, {
        title: "Expensive render traversal",
        evidence: `${reactMetrics.componentName} performs ${functionMetrics.arrayTraversalCount} traversal calls in component scope.`,
        recommendation: "Move stable work to the server, memoize derived collections, or fuse traversal passes."
      }));
    }
  }

  private addImageFindings(
    file: ProjectFile,
    sourceFile: ts.SourceFile,
    node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
    tagName: string,
    findings: AnalysisFinding[]
  ): void {
    const line = this.lineOf(sourceFile, node);
    const hasAlt = this.hasJsxAttribute(node, "alt");
    const hasWidth = this.hasJsxAttribute(node, "width");
    const hasHeight = this.hasJsxAttribute(node, "height");
    const hasFill = this.hasJsxAttribute(node, "fill");

    if (!hasAlt) {
      findings.push(this.createFinding(file, "seo", "warning", "medium", line, {
        title: "Image is missing alt text",
        evidence: `${tagName} element has no alt attribute.`,
        recommendation: "Add descriptive alt text, or alt=\"\" for intentionally decorative images."
      }));
    }

    if (tagName === "img") {
      findings.push(this.createFinding(file, "lighthouse", "warning", "medium", line, {
        title: "Raw img element in React UI",
        evidence: "Raw img does not provide Next.js image optimization or automatic responsive sizing.",
        recommendation: "Use next/image in Next.js routes, or an explicit responsive image strategy in non-Next apps."
      }));
    }

    if ((tagName === "img" || tagName === "Image") && !hasFill && (!hasWidth || !hasHeight)) {
      findings.push(this.createFinding(file, "lighthouse", "warning", "high", line, {
        title: "Image dimensions can cause CLS",
        evidence: `${tagName} element is missing width/height or fill sizing.`,
        recommendation: "Define stable dimensions so layout does not shift while images load.",
        metrics: [
          {
            label: "CLS risk",
            before: "Unstable image box",
            after: "Reserved image box"
          }
        ]
      }));
    }
  }

  private addInteractiveA11yFinding(
    file: ProjectFile,
    sourceFile: ts.SourceFile,
    node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
    tagName: string,
    findings: AnalysisFinding[]
  ): void {
    if (!clickableTags.has(tagName)) {
      return;
    }

    const hasClick = this.hasJsxAttribute(node, "onClick");
    const hasRole = this.hasJsxAttribute(node, "role");
    const hasTabIndex = this.hasJsxAttribute(node, "tabIndex");

    if (hasClick && (!hasRole || !hasTabIndex)) {
      findings.push(this.createFinding(file, "seo", "warning", "medium", this.lineOf(sourceFile, node), {
        title: "Non-semantic interactive element",
        evidence: `${tagName} handles clicks without complete keyboard semantics.`,
        recommendation: "Use a button/link element, or add role, tabIndex, and keyboard handling when a semantic element is impossible."
      }));
    }
  }

  private createFinding(
    file: ProjectFile,
    category: AnalysisFinding["category"],
    severity: Severity,
    impact: ImpactLevel,
    line: number,
    details: {
      readonly title: string;
      readonly evidence: string;
      readonly recommendation: string;
      readonly metrics?: readonly MetricDelta[];
    }
  ): AnalysisFinding {
    return {
      id: findingId([category, severity, file.relativePath, String(line), details.title]),
      title: details.title,
      category,
      severity,
      impact,
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      line,
      evidence: details.evidence,
      recommendation: details.recommendation,
      ...(details.metrics ? { metrics: details.metrics } : {})
    };
  }

  private isDecisionNode(node: ts.Node): boolean {
    if (
      ts.isIfStatement(node) ||
      ts.isConditionalExpression(node) ||
      ts.isCaseClause(node) ||
      ts.isCatchClause(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node)
    ) {
      return true;
    }

    return (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    );
  }

  private isLoopNode(node: ts.Node): boolean {
    return ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node);
  }

  private isArrayTraversalCall(node: ts.CallExpression): boolean {
    if (!ts.isPropertyAccessExpression(node.expression)) {
      return false;
    }

    return traversalMethods.has(node.expression.name.text);
  }

  private hasNestedArrayTraversalInCallback(node: ts.CallExpression): boolean {
    return node.arguments.some((argument) => {
      if (!ts.isArrowFunction(argument) && !ts.isFunctionExpression(argument)) {
        return false;
      }

      return this.containsArrayTraversal(argument.body);
    });
  }

  private containsArrayTraversal(node: ts.Node): boolean {
    let detected = false;

    const walk = (child: ts.Node): void => {
      if (detected) {
        return;
      }

      if (child !== node && this.isAnalyzableFunction(child)) {
        return;
      }

      if (ts.isCallExpression(child) && this.isArrayTraversalCall(child)) {
        detected = true;
        return;
      }

      ts.forEachChild(child, walk);
    };

    walk(node);
    return detected;
  }

  private isAllocationNode(node: ts.Node): boolean {
    return (
      ts.isArrayLiteralExpression(node) ||
      ts.isObjectLiteralExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isSpreadElement(node)
    );
  }

  private isLargeLiteral(node: ts.Node): boolean {
    if (ts.isArrayLiteralExpression(node)) {
      return node.elements.length >= 80;
    }

    if (ts.isObjectLiteralExpression(node)) {
      return node.properties.length >= 60;
    }

    return false;
  }

  private getFunctionName(node: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration): string {
    if ("name" in node && node.name && ts.isIdentifier(node.name)) {
      return node.name.text;
    }

    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const parent = node.parent;
      if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
        return parent.name.text;
      }

      if (ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)) {
        return parent.name.text;
      }
    }

    return "anonymous";
  }

  private looksLikeReactComponent(name: string, node: ts.Node): boolean {
    if (!/^[A-Z]/u.test(name)) {
      return false;
    }

    let hasJsx = false;
    const walk = (child: ts.Node): void => {
      if (hasJsx) {
        return;
      }

      if (child !== node && this.isAnalyzableFunction(child)) {
        return;
      }

      if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
        hasJsx = true;
        return;
      }

      ts.forEachChild(child, walk);
    };

    walk(node);
    return hasJsx;
  }

  private getCallName(node: ts.CallExpression): string | undefined {
    if (ts.isIdentifier(node.expression)) {
      return node.expression.text;
    }

    if (ts.isPropertyAccessExpression(node.expression)) {
      return node.expression.name.text;
    }

    return undefined;
  }

  private hasEmptyDependencyArray(node: ts.CallExpression): boolean {
    const secondArgument = node.arguments[1];
    return Boolean(secondArgument && ts.isArrayLiteralExpression(secondArgument) && secondArgument.elements.length === 0);
  }

  private isInlineRenderIdentity(node: ts.Expression): boolean {
    return ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node);
  }

  private getJsxTagName(tagName: ts.JsxTagNameExpression): string {
    if (ts.isIdentifier(tagName)) {
      return tagName.text;
    }

    if (ts.isPropertyAccessExpression(tagName)) {
      return tagName.name.text;
    }

    return tagName.getText();
  }

  private hasJsxAttribute(node: ts.JsxOpeningElement | ts.JsxSelfClosingElement, attributeName: string): boolean {
    return node.attributes.properties.some((property) => ts.isJsxAttribute(property) && property.name.getText() === attributeName);
  }

  private isMetadataExport(node: ts.Node): boolean {
    if (ts.isFunctionDeclaration(node)) {
      const isExported = node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
      return isExported && node.name?.text === "generateMetadata";
    }

    if (!ts.isVariableStatement(node)) {
      return false;
    }

    const isExported = node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
    if (!isExported) {
      return false;
    }

    return node.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === "metadata");
  }

  private lineOf(sourceFile: ts.SourceFile, node: ts.Node): number {
    return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  }
}
