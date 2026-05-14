import ts from "typescript";
import type { AnalysisFinding, ProjectFile, ProjectScan } from "../types/analysis";
import type { ComponentRenderRisk, ReactRerenderReport } from "../types/intelligence";
import { findingId } from "../utils/hash";

const stateHooks = new Set(["useState", "useReducer"]);
const unstableHookNames = new Set(["useEffect", "useLayoutEffect", "useMemo", "useCallback"]);

export class RerenderAnalysis {
  public analyze(scan: ProjectScan): ReactRerenderReport {
    const componentRisks = scan.sourceFiles.flatMap((file) => this.analyzeFile(file));
    const findings = componentRisks
      .filter((risk) => risk.riskScore >= 45)
      .map((risk): AnalysisFinding => ({
        id: findingId(["react-rerender-risk", risk.relativePath, risk.componentName, String(risk.line)]),
        title: "Rerender pressure detected",
        category: "react",
        severity: risk.riskScore >= 75 ? "critical" : "warning",
        impact: "high",
        relativePath: risk.relativePath,
        line: risk.line,
        evidence: `${risk.componentName} has rerender risk ${risk.riskScore}/100: ${risk.reasons.join(", ")}.`,
        recommendation: "Stabilize props, split render boundaries, move static work to server components, and keep client state scoped to interactive islands."
      }));

    return {
      generatedAt: new Date().toISOString(),
      findings,
      componentRisks
    };
  }

  private analyzeFile(file: ProjectFile): readonly ComponentRenderRisk[] {
    if (!file.content || !/\.(tsx|jsx)$/u.test(file.relativePath)) {
      return [];
    }

    const sourceFile = ts.createSourceFile(file.absolutePath, file.content, ts.ScriptTarget.Latest, true, this.toScriptKind(file.extension));
    const hasUseClient = file.content.trimStart().startsWith("\"use client\"") || file.content.trimStart().startsWith("'use client'");
    const risks: ComponentRenderRisk[] = [];

    const visit = (node: ts.Node): void => {
      if (!this.isFunctionLike(node)) {
        ts.forEachChild(node, visit);
        return;
      }

      const componentName = this.functionName(node);
      if (!componentName || !/^[A-Z]/u.test(componentName) || !this.containsJsx(node)) {
        ts.forEachChild(node, visit);
        return;
      }

      const metrics = this.measureComponent(node);
      const reasons: string[] = [];
      let riskScore = 0;

      if (hasUseClient) {
        riskScore += 12;
        reasons.push("client boundary");
      }

      if (metrics.stateHookCount >= 4) {
        riskScore += metrics.stateHookCount * 7;
        reasons.push(`${metrics.stateHookCount} state hooks`);
      }

      if (metrics.inlineIdentityCount >= 4) {
        riskScore += metrics.inlineIdentityCount * 6;
        reasons.push(`${metrics.inlineIdentityCount} inline prop identities`);
      }

      if (metrics.jsxNodeCount >= 70) {
        riskScore += Math.min(30, Math.ceil(metrics.jsxNodeCount / 4));
        reasons.push(`${metrics.jsxNodeCount} JSX nodes`);
      }

      if (metrics.contextReadCount >= 2) {
        riskScore += metrics.contextReadCount * 8;
        reasons.push(`${metrics.contextReadCount} context reads`);
      }

      if (metrics.effectCount >= 4) {
        riskScore += metrics.effectCount * 4;
        reasons.push(`${metrics.effectCount} effects/memo hooks`);
      }

      risks.push({
        componentName,
        relativePath: file.relativePath,
        line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
        riskScore: Math.min(100, riskScore),
        reasons
      });

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return risks.sort((left, right) => right.riskScore - left.riskScore);
  }

  private measureComponent(node: ts.Node): {
    readonly stateHookCount: number;
    readonly inlineIdentityCount: number;
    readonly jsxNodeCount: number;
    readonly contextReadCount: number;
    readonly effectCount: number;
  } {
    let stateHookCount = 0;
    let inlineIdentityCount = 0;
    let jsxNodeCount = 0;
    let contextReadCount = 0;
    let effectCount = 0;

    const visit = (child: ts.Node): void => {
      if (child !== node && this.isFunctionLike(child)) {
        return;
      }

      if (ts.isCallExpression(child)) {
        const callName = this.callName(child);
        if (callName && stateHooks.has(callName)) {
          stateHookCount += 1;
        }

        if (callName === "useContext") {
          contextReadCount += 1;
        }

        if (callName && unstableHookNames.has(callName)) {
          effectCount += 1;
        }
      }

      if (ts.isJsxAttribute(child) && child.initializer && ts.isJsxExpression(child.initializer)) {
        const expression = child.initializer.expression;
        if (expression && this.isInlineIdentity(expression)) {
          inlineIdentityCount += 1;
        }
      }

      if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
        jsxNodeCount += 1;
      }

      ts.forEachChild(child, visit);
    };

    visit(node);
    return {
      stateHookCount,
      inlineIdentityCount,
      jsxNodeCount,
      contextReadCount,
      effectCount
    };
  }

  private containsJsx(node: ts.Node): boolean {
    let hasJsx = false;

    const visit = (child: ts.Node): void => {
      if (hasJsx) {
        return;
      }

      if (child !== node && this.isFunctionLike(child)) {
        return;
      }

      if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
        hasJsx = true;
        return;
      }

      ts.forEachChild(child, visit);
    };

    visit(node);
    return hasJsx;
  }

  private isInlineIdentity(node: ts.Expression): boolean {
    return ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node);
  }

  private callName(node: ts.CallExpression): string | undefined {
    if (ts.isIdentifier(node.expression)) {
      return node.expression.text;
    }

    if (ts.isPropertyAccessExpression(node.expression)) {
      return node.expression.name.text;
    }

    return undefined;
  }

  private functionName(
    node: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration
  ): string | undefined {
    if ("name" in node && node.name && ts.isIdentifier(node.name)) {
      return node.name.text;
    }

    if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
      return node.parent.name.text;
    }

    return undefined;
  }

  private isFunctionLike(
    node: ts.Node
  ): node is ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration {
    return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node);
  }

  private toScriptKind(extension: string): ts.ScriptKind {
    switch (extension) {
      case ".tsx":
        return ts.ScriptKind.TSX;
      case ".jsx":
        return ts.ScriptKind.JSX;
      case ".js":
        return ts.ScriptKind.JS;
      default:
        return ts.ScriptKind.TS;
    }
  }
}
