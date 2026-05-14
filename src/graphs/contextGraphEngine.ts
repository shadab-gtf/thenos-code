import path from "node:path";
import ts from "typescript";
import type { AnalysisFinding, ImportReference, ProjectFile, ProjectScan, RouteReference } from "../types/analysis";
import type { ContextGraphEdge, ContextGraphNode, ContextGraphReport, FileContextIntelligence } from "../types/intelligence";
import { findingId } from "../utils/hash";
import { normalizePath } from "../utils/path";

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx"];
const hookPattern = /\buse[A-Z][A-Za-z0-9_]*\b/gu;
const animationPattern = /\b(gsap|ScrollTrigger|useGSAP|lenis|Lenis|requestAnimationFrame)\b/gu;

export class ContextGraphEngine {
  public build(scan: ProjectScan, targetRelativePath?: string): ContextGraphReport {
    const availableFiles = new Set(scan.sourceFiles.map((file) => file.relativePath));
    const fileIntelligence = scan.sourceFiles.map((file) => this.analyzeFile(scan, file, availableFiles));
    const filteredFiles = targetRelativePath
      ? this.filterRelatedFiles(fileIntelligence, targetRelativePath)
      : fileIntelligence;
    const nodes = this.buildNodes(filteredFiles);
    const edges = this.buildEdges(filteredFiles);
    const findings = this.buildFindings(filteredFiles, scan.rootPath);

    return {
      generatedAt: new Date().toISOString(),
      rootPath: scan.rootPath,
      nodes,
      edges,
      files: filteredFiles,
      findings
    };
  }

  private analyzeFile(
    scan: ProjectScan,
    file: ProjectFile,
    availableFiles: ReadonlySet<string>
  ): FileContextIntelligence {
    const content = file.content ?? "";
    const sourceFile = ts.createSourceFile(file.absolutePath, content, ts.ScriptTarget.Latest, true, this.toScriptKind(file.extension));
    const imports: string[] = [];
    const exports: string[] = [];
    const hooks = new Set<string>();
    const styles = new Set<string>();
    const animations = new Set<string>();
    const sharedUtilities = new Set<string>();
    const routes = this.detectRoutes(file);
    const childComponents = new Set<string>();

    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const moduleSpecifier = node.moduleSpecifier.text;
        imports.push(moduleSpecifier);
        const resolved = this.resolveLocalImport(file.relativePath, moduleSpecifier, availableFiles);
        if (resolved && this.isComponentPath(resolved)) {
          childComponents.add(resolved);
        }

        if (/\.(css|scss|sass|less|module\.css)$/u.test(moduleSpecifier)) {
          styles.add(moduleSpecifier);
        }

        if (this.isSharedUtilityImport(moduleSpecifier)) {
          sharedUtilities.add(moduleSpecifier);
        }
      }

      if (this.isExportedDeclaration(node)) {
        const exportName = this.readExportName(node);
        if (exportName) {
          exports.push(exportName);
        }
      }

      if (ts.isCallExpression(node)) {
        const callName = this.readCallName(node);
        if (callName?.match(/^use[A-Z]/u)) {
          hooks.add(callName);
        }

        if (callName && ["gsap", "to", "from", "fromTo", "timeline", "useGSAP"].includes(callName)) {
          animations.add(callName);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    for (const match of content.matchAll(hookPattern)) {
      hooks.add(match[0]);
    }

    for (const match of content.matchAll(animationPattern)) {
      animations.add(match[0]);
    }

    const parentComponents = this.findParents(scan.sourceFiles, file.relativePath, availableFiles);
    const architectureCouplingScore = this.scoreCoupling(imports, parentComponents, childComponents, hooks, styles, animations);

    return {
      relativePath: file.relativePath,
      imports,
      exports,
      parentComponents,
      childComponents: [...childComponents].sort(),
      hooks: [...hooks].sort(),
      styles: [...styles].sort(),
      routes,
      animations: [...animations].sort(),
      sharedUtilities: [...sharedUtilities].sort(),
      architectureCouplingScore
    };
  }

  private filterRelatedFiles(
    files: readonly FileContextIntelligence[],
    targetRelativePath: string
  ): readonly FileContextIntelligence[] {
    const related = new Set<string>([targetRelativePath]);
    const target = files.find((file) => file.relativePath === targetRelativePath);
    if (target) {
      for (const child of target.childComponents) {
        related.add(child);
      }

      for (const parent of target.parentComponents) {
        related.add(parent);
      }
    }

    return files.filter((file) => related.has(file.relativePath));
  }

  private buildNodes(files: readonly FileContextIntelligence[]): readonly ContextGraphNode[] {
    const nodes: ContextGraphNode[] = [];

    for (const file of files) {
      nodes.push({
        id: file.relativePath,
        relativePath: file.relativePath,
        kind: this.nodeKind(file),
        label: path.posix.basename(file.relativePath),
        riskScore: file.architectureCouplingScore
      });

      for (const route of file.routes) {
        nodes.push({
          id: `${file.relativePath}#route:${route.routePath}`,
          relativePath: file.relativePath,
          kind: "route",
          label: route.routePath,
          riskScore: file.architectureCouplingScore
        });
      }
    }

    return nodes;
  }

  private buildEdges(files: readonly FileContextIntelligence[]): readonly ContextGraphEdge[] {
    const edges: ContextGraphEdge[] = [];
    const available = new Set(files.map((file) => file.relativePath));

    for (const file of files) {
      for (const child of file.childComponents) {
        if (available.has(child)) {
          edges.push({
            from: file.relativePath,
            to: child,
            kind: "imports",
            weight: 2
          });
        }
      }

      for (const parent of file.parentComponents) {
        if (available.has(parent)) {
          edges.push({
            from: parent,
            to: file.relativePath,
            kind: "parent-of",
            weight: 2
          });
        }
      }

      for (const route of file.routes) {
        edges.push({
          from: file.relativePath,
          to: `${file.relativePath}#route:${route.routePath}`,
          kind: "routes",
          weight: 3
        });
      }
    }

    return edges;
  }

  private buildFindings(files: readonly FileContextIntelligence[], rootPath: string): readonly AnalysisFinding[] {
    return files
      .filter((file) => file.architectureCouplingScore >= 70)
      .map((file) => ({
        id: findingId(["context-coupling", rootPath, file.relativePath]),
        title: "High contextual coupling",
        category: "architecture",
        severity: file.architectureCouplingScore >= 90 ? "critical" : "warning",
        impact: "high",
        relativePath: file.relativePath,
        evidence: `${file.relativePath} has coupling score ${file.architectureCouplingScore} from imports, parents, children, hooks, styles, and animation surfaces.`,
        recommendation: "Split data, layout, UI, hooks, styles, and motion responsibilities before applying broad refactors."
      }));
  }

  private findParents(
    sourceFiles: readonly ProjectFile[],
    relativePath: string,
    availableFiles: ReadonlySet<string>
  ): readonly string[] {
    const parents: string[] = [];

    for (const candidate of sourceFiles) {
      if (candidate.relativePath === relativePath || !candidate.content) {
        continue;
      }

      const importReferences = this.readImports(candidate);
      const importsTarget = importReferences.some((entry) => {
        const resolved = this.resolveLocalImport(entry.sourcePath, entry.moduleSpecifier, availableFiles);
        return resolved === relativePath;
      });

      if (importsTarget) {
        parents.push(candidate.relativePath);
      }
    }

    return parents.sort();
  }

  private readImports(file: ProjectFile): readonly ImportReference[] {
    const sourceFile = ts.createSourceFile(file.absolutePath, file.content ?? "", ts.ScriptTarget.Latest, true, this.toScriptKind(file.extension));
    const imports: ImportReference[] = [];

    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        imports.push({
          sourcePath: file.relativePath,
          moduleSpecifier: node.moduleSpecifier.text,
          importedNames: [],
          isTypeOnly: node.importClause?.isTypeOnly === true,
          line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
        });
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return imports;
  }

  private detectRoutes(file: ProjectFile): readonly RouteReference[] {
    if (/(^|\/)(app|src\/app)\/(?:.*\/)?page\.(tsx|ts|jsx|js)$/u.test(file.relativePath)) {
      const normalized = normalizePath(file.relativePath);
      const appMarker = normalized.includes("src/app/") ? "src/app/" : "app/";
      const routeSegment = normalized.slice(normalized.indexOf(appMarker) + appMarker.length).replace(/\/page\.(tsx|ts|jsx|js)$/u, "");
      return [
        {
          routePath: routeSegment === "" ? "/" : `/${routeSegment}`,
          sourcePath: file.relativePath,
          framework: "next-app"
        }
      ];
    }

    if (/(^|\/)(pages|src\/pages)\/.*\.(tsx|ts|jsx|js)$/u.test(file.relativePath) && !file.relativePath.includes("/api/")) {
      const normalized = normalizePath(file.relativePath);
      const pagesMarker = normalized.includes("src/pages/") ? "src/pages/" : "pages/";
      const routeSegment = normalized.slice(normalized.indexOf(pagesMarker) + pagesMarker.length).replace(/\.(tsx|ts|jsx|js)$/u, "");
      return [
        {
          routePath: routeSegment === "index" ? "/" : `/${routeSegment.replace(/\/index$/u, "")}`,
          sourcePath: file.relativePath,
          framework: "next-pages"
        }
      ];
    }

    return [];
  }

  private scoreCoupling(
    imports: readonly string[],
    parents: readonly string[],
    children: ReadonlySet<string>,
    hooks: ReadonlySet<string>,
    styles: ReadonlySet<string>,
    animations: ReadonlySet<string>
  ): number {
    return Math.min(
      100,
      imports.length * 3 + parents.length * 5 + children.size * 5 + hooks.size * 4 + styles.size * 4 + animations.size * 12
    );
  }

  private nodeKind(file: FileContextIntelligence): ContextGraphNode["kind"] {
    if (file.routes.length > 0) {
      return "route";
    }

    if (file.animations.length > 0) {
      return "animation";
    }

    if (file.hooks.length > 0 || /(^|\/)hooks\//u.test(file.relativePath)) {
      return "hook";
    }

    if (/(\.css|\.scss|\.sass|\.less)$/u.test(file.relativePath)) {
      return "style";
    }

    if (this.isComponentPath(file.relativePath)) {
      return "component";
    }

    if (/(^|\/)(utils|lib|shared)\//u.test(file.relativePath)) {
      return "utility";
    }

    return "file";
  }

  private resolveLocalImport(
    sourcePath: string,
    moduleSpecifier: string,
    availableFiles: ReadonlySet<string>
  ): string | undefined {
    if (!moduleSpecifier.startsWith(".")) {
      return undefined;
    }

    const sourceDirectory = path.posix.dirname(sourcePath);
    const base = normalizePath(path.posix.normalize(path.posix.join(sourceDirectory, moduleSpecifier)));
    const candidates = [
      base,
      ...sourceExtensions.map((extension) => `${base}${extension}`),
      ...sourceExtensions.map((extension) => `${base}/index${extension}`)
    ];

    return candidates.find((candidate) => availableFiles.has(candidate));
  }

  private readExportName(node: ts.Node): string | undefined {
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
      return node.name?.text;
    }

    if (ts.isVariableStatement(node)) {
      const declaration = node.declarationList.declarations[0];
      return declaration && ts.isIdentifier(declaration.name) ? declaration.name.text : undefined;
    }

    return undefined;
  }

  private isExportedDeclaration(node: ts.Node): boolean {
    if (!("modifiers" in node)) {
      return false;
    }

    const modifiers = node.modifiers;
    return Array.isArray(modifiers) && modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  }

  private readCallName(node: ts.CallExpression): string | undefined {
    if (ts.isIdentifier(node.expression)) {
      return node.expression.text;
    }

    if (ts.isPropertyAccessExpression(node.expression)) {
      return node.expression.name.text;
    }

    return undefined;
  }

  private isComponentPath(relativePath: string): boolean {
    return /\.(tsx|jsx)$/u.test(relativePath) && (/(^|\/)components\//u.test(relativePath) || /^[A-Z]/u.test(path.posix.basename(relativePath)));
  }

  private isSharedUtilityImport(moduleSpecifier: string): boolean {
    return moduleSpecifier.includes("/utils") || moduleSpecifier.includes("/lib") || moduleSpecifier.includes("/shared");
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
