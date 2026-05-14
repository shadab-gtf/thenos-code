import path from "node:path";
import type {
  AnalysisFinding,
  ArchitectureMetrics,
  AstFileAnalysis,
  ImportReference,
  ProjectFile,
  ProjectScan,
  RouteReference
} from "../types/analysis";
import { findingId } from "../utils/hash";
import { normalizePath } from "../utils/path";

export class ArchitectureIntelligenceEngine {
  public analyze(scan: ProjectScan, astAnalyses: readonly AstFileAnalysis[]): {
    readonly metrics: ArchitectureMetrics;
    readonly routes: readonly RouteReference[];
    readonly findings: readonly AnalysisFinding[];
  } {
    const findings: AnalysisFinding[] = [];
    const imports = astAnalyses.flatMap((analysis) => analysis.imports);
    const components = astAnalyses.flatMap((analysis) => analysis.components);
    const routes = this.detectRoutes(scan.sourceFiles);
    const circularDependencies = this.detectCircularDependencies(scan.sourceFiles, imports);

    for (const cycle of circularDependencies.slice(0, 8)) {
      const firstPath = cycle[0];
      if (!firstPath) {
        continue;
      }

      findings.push({
        id: findingId(["architecture-cycle", cycle.join(">")]),
        title: "Circular dependency detected",
        category: "architecture",
        severity: "critical",
        impact: "high",
        relativePath: firstPath,
        evidence: cycle.join(" -> "),
        recommendation: "Break the cycle by extracting shared contracts, moving pure utilities downward, or introducing a stable module boundary."
      });
    }

    for (const file of scan.sourceFiles) {
      this.addFileBoundaryFindings(file, findings);
      this.addNextPageFindings(file, scan.sourceFiles, findings);
      this.addComponentDataFlowFindings(file, findings);
    }

    this.addCouplingFindings(imports, findings);

    return {
      metrics: {
        sourceFileCount: scan.sourceFiles.length,
        routeCount: routes.length,
        componentCount: components.length,
        importEdgeCount: imports.length,
        circularDependencyCount: circularDependencies.length,
        oversizedFileCount: scan.sourceFiles.filter((file) => file.lineCount > 450).length
      },
      routes,
      findings
    };
  }

  private detectRoutes(sourceFiles: readonly ProjectFile[]): readonly RouteReference[] {
    return sourceFiles.flatMap((file): RouteReference[] => {
      const relativePath = file.relativePath;

      if (/(^|\/)(app|src\/app)\/(?:.*\/)?page\.(tsx|ts|jsx|js)$/u.test(relativePath)) {
        return [
          {
            routePath: this.routeFromAppPage(relativePath),
            sourcePath: relativePath,
            framework: "next-app"
          }
        ];
      }

      if (/(^|\/)(pages|src\/pages)\/.*\.(tsx|ts|jsx|js)$/u.test(relativePath) && !relativePath.includes("/api/")) {
        return [
          {
            routePath: this.routeFromPagesFile(relativePath),
            sourcePath: relativePath,
            framework: "next-pages"
          }
        ];
      }

      return [];
    });
  }

  private routeFromAppPage(relativePath: string): string {
    const normalized = normalizePath(relativePath);
    const appIndex = normalized.includes("src/app/") ? normalized.indexOf("src/app/") + "src/app".length : normalized.indexOf("app/") + "app".length;
    const routeSegment = normalized.slice(appIndex).replace(/\/page\.(tsx|ts|jsx|js)$/u, "");
    return routeSegment === "" ? "/" : routeSegment;
  }

  private routeFromPagesFile(relativePath: string): string {
    const normalized = normalizePath(relativePath);
    const pagesMarker = normalized.includes("src/pages/") ? "src/pages/" : "pages/";
    const routeSegment = normalized.slice(normalized.indexOf(pagesMarker) + pagesMarker.length).replace(/\.(tsx|ts|jsx|js)$/u, "");

    if (routeSegment === "index") {
      return "/";
    }

    return `/${routeSegment.replace(/\/index$/u, "")}`;
  }

  private addFileBoundaryFindings(file: ProjectFile, findings: AnalysisFinding[]): void {
    if (file.lineCount > 700) {
      findings.push({
        id: findingId(["architecture-giant-file", file.relativePath]),
        title: "Giant source file",
        category: "architecture",
        severity: "critical",
        impact: "high",
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        evidence: `${file.relativePath} spans ${file.lineCount} lines.`,
        recommendation: "Split this file by responsibility: data, layout sections, UI primitives, and pure utilities."
      });
    } else if (file.lineCount > 450) {
      findings.push({
        id: findingId(["architecture-large-file", file.relativePath]),
        title: "Oversized source file",
        category: "maintainability",
        severity: "warning",
        impact: "medium",
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        evidence: `${file.relativePath} spans ${file.lineCount} lines.`,
        recommendation: "Extract stable submodules before unrelated responsibilities become coupled."
      });
    }
  }

  private addNextPageFindings(file: ProjectFile, sourceFiles: readonly ProjectFile[], findings: AnalysisFinding[]): void {
    const isAppPage = /(^|\/)(app|src\/app)\/(?:.*\/)?page\.(tsx|ts|jsx|js)$/u.test(file.relativePath);
    if (!isAppPage) {
      return;
    }

    const content = file.content ?? "";
    if (content.trimStart().startsWith("\"use client\"") || content.trimStart().startsWith("'use client'")) {
      findings.push({
        id: findingId(["architecture-client-page", file.relativePath]),
        title: "Next.js page uses a client boundary",
        category: "architecture",
        severity: "critical",
        impact: "high",
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        line: 1,
        evidence: "App Router pages should stay server-first and pass data into sections/components.",
        recommendation: "Move browser-only logic into child client components and keep the page as the data layer."
      });
    }

    const directory = path.posix.dirname(file.relativePath);
    const hasLoading = sourceFiles.some((candidate) => candidate.relativePath === `${directory}/loading.tsx`);
    const hasError = sourceFiles.some((candidate) => candidate.relativePath === `${directory}/error.tsx`);

    if (!hasLoading) {
      findings.push({
        id: findingId(["architecture-missing-loading", file.relativePath]),
        title: "Route-level loading boundary missing",
        category: "architecture",
        severity: "warning",
        impact: "medium",
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        evidence: `${directory}/loading.tsx was not found.`,
        recommendation: "Add a skeleton-based loading boundary that matches the route layout."
      });
    }

    if (!hasError) {
      findings.push({
        id: findingId(["architecture-missing-error", file.relativePath]),
        title: "Route-level error boundary missing",
        category: "architecture",
        severity: "warning",
        impact: "medium",
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        evidence: `${directory}/error.tsx was not found.`,
        recommendation: "Add a route-level error boundary for recoverable rendering and data failures."
      });
    }
  }

  private addComponentDataFlowFindings(file: ProjectFile, findings: AnalysisFinding[]): void {
    const isComponentFile = /(^|\/)components\//u.test(file.relativePath);
    if (!isComponentFile || !file.content) {
      return;
    }

    const hasDirectFetch = file.content.includes("fetch(") || file.content.includes("axios.") || file.content.includes("useQuery(");
    if (hasDirectFetch) {
      findings.push({
        id: findingId(["architecture-component-fetch", file.relativePath]),
        title: "Component performs data access",
        category: "architecture",
        severity: "warning",
        impact: "high",
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        evidence: "Data access appears inside a component boundary.",
        recommendation: "Centralize API access in lib/api, fetch in pages/server loaders, and pass typed props into sections and UI."
      });
    }
  }

  private addCouplingFindings(imports: readonly ImportReference[], findings: AnalysisFinding[]): void {
    const importsBySource = new Map<string, ImportReference[]>();

    for (const importReference of imports) {
      const entries = importsBySource.get(importReference.sourcePath) ?? [];
      entries.push(importReference);
      importsBySource.set(importReference.sourcePath, entries);
    }

    for (const [sourcePath, entries] of importsBySource.entries()) {
      if (entries.length >= 24) {
        findings.push({
          id: findingId(["architecture-high-coupling", sourcePath]),
          title: "High import coupling",
          category: "architecture",
          severity: "warning",
          impact: "medium",
          relativePath: sourcePath,
          evidence: `${sourcePath} imports ${entries.length} modules.`,
          recommendation: "Split responsibilities or introduce cohesive module facades where boundaries are stable."
        });
      }
    }
  }

  private detectCircularDependencies(sourceFiles: readonly ProjectFile[], imports: readonly ImportReference[]): readonly (readonly string[])[] {
    const availableFiles = new Set(sourceFiles.map((file) => file.relativePath));
    const adjacency = new Map<string, string[]>();

    for (const file of sourceFiles) {
      adjacency.set(file.relativePath, []);
    }

    for (const importReference of imports) {
      const resolved = this.resolveLocalImport(importReference, availableFiles);
      if (!resolved) {
        continue;
      }

      const next = adjacency.get(importReference.sourcePath) ?? [];
      next.push(resolved);
      adjacency.set(importReference.sourcePath, next);
    }

    const cycles: string[][] = [];
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const dfs = (node: string, stack: string[]): void => {
      if (cycles.length >= 20) {
        return;
      }

      if (visiting.has(node)) {
        const cycleStart = stack.indexOf(node);
        if (cycleStart >= 0) {
          cycles.push([...stack.slice(cycleStart), node]);
        }
        return;
      }

      if (visited.has(node)) {
        return;
      }

      visiting.add(node);
      for (const next of adjacency.get(node) ?? []) {
        dfs(next, [...stack, next]);
      }
      visiting.delete(node);
      visited.add(node);
    };

    for (const file of availableFiles) {
      dfs(file, [file]);
    }

    return cycles;
  }

  private resolveLocalImport(importReference: ImportReference, availableFiles: ReadonlySet<string>): string | undefined {
    if (!importReference.moduleSpecifier.startsWith(".")) {
      return undefined;
    }

    const sourceDirectory = path.posix.dirname(importReference.sourcePath);
    const base = normalizePath(path.posix.normalize(path.posix.join(sourceDirectory, importReference.moduleSpecifier)));
    const candidates = [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.js`,
      `${base}.jsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
      `${base}/index.js`,
      `${base}/index.jsx`
    ];

    return candidates.find((candidate) => availableFiles.has(candidate));
  }
}
