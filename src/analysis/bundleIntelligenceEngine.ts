import type { AnalysisFinding, AstFileAnalysis, BundleMetrics, ImportReference, ProjectScan } from "../types/analysis";
import { findingId } from "../utils/hash";

interface PackageWeight {
  readonly name: string;
  readonly estimatedKb: number;
  readonly optimizedKb: number;
  readonly reason: string;
  readonly replacement: string;
}

const heavyPackages: readonly PackageWeight[] = [
  {
    name: "lodash",
    estimatedKb: 70,
    optimizedKb: 12,
    reason: "Full lodash imports often defeat tree shaking in application bundles.",
    replacement: "Use method-level imports or a smaller targeted utility."
  },
  {
    name: "moment",
    estimatedKb: 67,
    optimizedKb: 12,
    reason: "Moment ships large locale and parsing code for many common UI needs.",
    replacement: "Use Intl APIs, dayjs, or date-fns with targeted imports."
  },
  {
    name: "rxjs",
    estimatedKb: 45,
    optimizedKb: 20,
    reason: "Reactive primitives are powerful but expensive when used for small UI state flows.",
    replacement: "Keep rxjs behind feature boundaries or replace trivial streams with platform primitives."
  },
  {
    name: "framer-motion",
    estimatedKb: 58,
    optimizedKb: 24,
    reason: "Animation runtimes can dominate route chunks when imported eagerly.",
    replacement: "Dynamically import heavy motion surfaces or prefer CSS transitions for simple states."
  },
  {
    name: "three",
    estimatedKb: 155,
    optimizedKb: 70,
    reason: "3D engines should stay out of initial application routes.",
    replacement: "Lazy-load 3D experiences and isolate them from critical rendering paths."
  },
  {
    name: "gsap",
    estimatedKb: 69,
    optimizedKb: 28,
    reason: "Animation engines should be scoped to interactive islands.",
    replacement: "Dynamically import GSAP only where timeline animation is required."
  },
  {
    name: "@mui/material",
    estimatedKb: 85,
    optimizedKb: 45,
    reason: "Large component systems can bloat route chunks when imported broadly.",
    replacement: "Prefer route-level code splitting and direct component imports."
  },
  {
    name: "antd",
    estimatedKb: 120,
    optimizedKb: 55,
    reason: "Enterprise UI kits require deliberate tree-shaking and style import discipline.",
    replacement: "Use modular imports and verify route-level chunk output."
  },
  {
    name: "firebase",
    estimatedKb: 95,
    optimizedKb: 35,
    reason: "Firebase namespace imports can pull large SDK surfaces into client bundles.",
    replacement: "Use modular Firebase SDK imports and server-side boundaries where possible."
  }
];

const duplicateDependencyGroups: readonly (readonly string[])[] = [
  ["moment", "dayjs", "date-fns", "luxon"],
  ["lodash", "underscore", "ramda"],
  ["axios", "ky", "got", "superagent"],
  ["zustand", "redux", "@reduxjs/toolkit", "jotai", "recoil"]
];

export class BundleIntelligenceEngine {
  public analyzeFile(astAnalysis: AstFileAnalysis): {
    readonly metrics: Pick<BundleMetrics, "estimatedCurrentKb" | "estimatedOptimizedKb" | "estimatedSavingsPercent" | "heavyImportCount" | "dynamicImportOpportunities">;
    readonly findings: readonly AnalysisFinding[];
  } {
    const findings: AnalysisFinding[] = [];
    const runtimeImports = astAnalysis.imports.filter((entry) => !entry.isTypeOnly);
    const heavyImportFindings = this.detectHeavyImports(runtimeImports, findings);
    this.detectDuplicateImports(runtimeImports, findings);
    this.detectNamespaceImports(runtimeImports, findings);
    const dynamicImportOpportunities = this.detectDynamicImportOpportunities(runtimeImports, findings);
    const currentKb = Math.round(heavyImportFindings.reduce((sum, weight) => sum + weight.estimatedKb, 0));
    const optimizedKb = Math.round(heavyImportFindings.reduce((sum, weight) => sum + weight.optimizedKb, 0));
    const estimatedSavingsPercent = currentKb > 0 ? Math.round(((currentKb - optimizedKb) / currentKb) * 100) : 0;

    return {
      metrics: {
        estimatedCurrentKb: currentKb,
        estimatedOptimizedKb: optimizedKb,
        estimatedSavingsPercent,
        heavyImportCount: heavyImportFindings.length,
        dynamicImportOpportunities
      },
      findings
    };
  }

  public analyze(scan: ProjectScan, astAnalyses: readonly AstFileAnalysis[]): {
    readonly metrics: BundleMetrics;
    readonly findings: readonly AnalysisFinding[];
  } {
    const findings: AnalysisFinding[] = [];
    const runtimeImports = astAnalyses.flatMap((analysis) => analysis.imports).filter((entry) => !entry.isTypeOnly);
    const heavyImportFindings = this.detectHeavyImports(runtimeImports, findings);
    for (const analysis of astAnalyses) {
      const fileRuntimeImports = analysis.imports.filter((entry) => !entry.isTypeOnly);
      this.detectDuplicateImports(fileRuntimeImports, findings);
      this.detectNamespaceImports(fileRuntimeImports, findings);
    }
    const duplicateFindings = this.detectDuplicateDependencyFamilies(scan, findings);
    const dynamicImportOpportunities = this.detectDynamicImportOpportunities(runtimeImports, findings);
    const currentKb = Math.round(heavyImportFindings.reduce((sum, weight) => sum + weight.estimatedKb, 0));
    const optimizedKb = Math.round(heavyImportFindings.reduce((sum, weight) => sum + weight.optimizedKb, 0));
    const estimatedSavingsPercent = currentKb > 0 ? Math.round(((currentKb - optimizedKb) / currentKb) * 100) : 0;

    return {
      metrics: {
        estimatedCurrentKb: currentKb,
        estimatedOptimizedKb: optimizedKb,
        estimatedSavingsPercent,
        heavyImportCount: heavyImportFindings.length,
        dynamicImportOpportunities
      },
      findings: [...findings, ...duplicateFindings]
    };
  }

  private detectHeavyImports(runtimeImports: readonly ImportReference[], findings: AnalysisFinding[]): PackageWeight[] {
    const detectedWeights: PackageWeight[] = [];
    const seenPackages = new Set<string>();

    for (const importReference of runtimeImports) {
      const packageName = this.getPackageName(importReference.moduleSpecifier);
      const weight = heavyPackages.find((entry) => entry.name === packageName);

      if (!weight) {
        continue;
      }

      const importsWholePackage = importReference.moduleSpecifier === packageName;
      const namespaceImport = typeof importReference.namespaceImport === "string";

      if (importsWholePackage || namespaceImport) {
        findings.push({
          id: findingId(["bundle-heavy-import", importReference.sourcePath, importReference.moduleSpecifier, String(importReference.line)]),
          title: "Heavy dependency imported eagerly",
          category: "bundle",
          severity: weight.estimatedKb >= 90 ? "critical" : "warning",
          impact: "high",
          relativePath: importReference.sourcePath,
          line: importReference.line,
          evidence: `${importReference.moduleSpecifier} is estimated around ${weight.estimatedKb} KB before optimization. ${weight.reason}`,
          recommendation: weight.replacement,
          metrics: [
            {
              label: "Bundle",
              before: `${weight.estimatedKb} KB`,
              after: `${weight.optimizedKb} KB`
            }
          ]
        });

        if (!seenPackages.has(packageName)) {
          detectedWeights.push(weight);
          seenPackages.add(packageName);
        }
      }
    }

    return detectedWeights;
  }

  private detectDuplicateImports(runtimeImports: readonly ImportReference[], findings: AnalysisFinding[]): void {
    const importsByModule = new Map<string, ImportReference[]>();

    for (const importReference of runtimeImports) {
      const entries = importsByModule.get(importReference.moduleSpecifier) ?? [];
      entries.push(importReference);
      importsByModule.set(importReference.moduleSpecifier, entries);
    }

    for (const [moduleSpecifier, entries] of importsByModule.entries()) {
      if (entries.length < 2) {
        continue;
      }

      const firstEntry = entries[0];
      if (!firstEntry) {
        continue;
      }

      findings.push({
        id: findingId(["bundle-duplicate-import", firstEntry.sourcePath, moduleSpecifier]),
        title: "Duplicate imports from one module",
        category: "bundle",
        severity: "info",
        impact: "medium",
        relativePath: firstEntry.sourcePath,
        line: firstEntry.line,
        evidence: `${firstEntry.sourcePath} imports ${moduleSpecifier} in ${entries.length} separate statements.`,
        recommendation: "Merge import declarations to keep the module boundary readable and easier for bundlers to optimize."
      });
    }
  }

  private detectNamespaceImports(runtimeImports: readonly ImportReference[], findings: AnalysisFinding[]): void {
    const allowedNamespaceImports = new Set(["react"]);

    for (const importReference of runtimeImports) {
      if (!importReference.namespaceImport || importReference.moduleSpecifier.startsWith(".")) {
        continue;
      }

      const packageName = this.getPackageName(importReference.moduleSpecifier);
      if (allowedNamespaceImports.has(packageName)) {
        continue;
      }

      findings.push({
        id: findingId(["bundle-namespace-import", importReference.sourcePath, importReference.moduleSpecifier, String(importReference.line)]),
        title: "Namespace import can block tree shaking",
        category: "bundle",
        severity: "warning",
        impact: "medium",
        relativePath: importReference.sourcePath,
        line: importReference.line,
        evidence: `${importReference.moduleSpecifier} is imported through namespace binding ${importReference.namespaceImport}.`,
        recommendation: "Use named or method-level imports so unused exports can be eliminated from route chunks."
      });
    }
  }

  private detectDuplicateDependencyFamilies(scan: ProjectScan, findings: AnalysisFinding[]): readonly AnalysisFinding[] {
    const manifest = scan.packageManifest;
    if (!manifest) {
      return [];
    }

    const allDependencies = new Set([...Object.keys(manifest.dependencies), ...Object.keys(manifest.devDependencies)]);

    for (const group of duplicateDependencyGroups) {
      const present = group.filter((dependency) => allDependencies.has(dependency));

      if (present.length > 1) {
        findings.push({
          id: findingId(["bundle-duplicate-family", present.join(","), scan.rootPath]),
          title: "Duplicate dependency family",
          category: "bundle",
          severity: "warning",
          impact: "medium",
          evidence: `Multiple packages solve the same runtime concern: ${present.join(", ")}.`,
          recommendation: "Standardize on one package family to reduce bundle size, API drift, and maintenance overhead."
        });
      }
    }

    return [];
  }

  private detectDynamicImportOpportunities(runtimeImports: readonly ImportReference[], findings: AnalysisFinding[]): number {
    let opportunities = 0;

    for (const importReference of runtimeImports) {
      const packageName = this.getPackageName(importReference.moduleSpecifier);
      const weight = heavyPackages.find((entry) => entry.name === packageName);

      if (!weight || weight.estimatedKb < 55) {
        continue;
      }

      const isUiFile = /\.(tsx|jsx)$/u.test(importReference.sourcePath);
      if (!isUiFile) {
        continue;
      }

      opportunities += 1;
      findings.push({
        id: findingId(["bundle-dynamic-import", importReference.sourcePath, importReference.moduleSpecifier, String(importReference.line)]),
        title: "Dynamic import opportunity",
        category: "bundle",
        severity: "info",
        impact: "medium",
        relativePath: importReference.sourcePath,
        line: importReference.line,
        evidence: `${importReference.moduleSpecifier} is imported in a UI file and may not be needed for initial paint.`,
        recommendation: "Move this dependency behind route-level or interaction-level lazy loading when it is not above-the-fold critical.",
        metrics: [
          {
            label: "Initial route cost",
            before: `${weight.estimatedKb} KB eager`,
            after: `${weight.optimizedKb} KB deferred`
          }
        ]
      });
    }

    return opportunities;
  }

  private getPackageName(moduleSpecifier: string): string {
    if (moduleSpecifier.startsWith(".") || moduleSpecifier.startsWith("/")) {
      return moduleSpecifier;
    }

    const parts = moduleSpecifier.split("/");
    if (moduleSpecifier.startsWith("@")) {
      const scope = parts[0] ?? "";
      const name = parts[1] ?? "";
      return `${scope}/${name}`;
    }

    return parts[0] ?? moduleSpecifier;
  }
}
