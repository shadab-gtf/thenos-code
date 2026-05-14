import type { AnalysisFinding, ProjectScan } from "../types/analysis";
import type { BundleImpactReport, DependencyImpact } from "../types/intelligence";
import { findingId } from "../utils/hash";

const estimatedWeights = new Map<string, number>([
  ["three", 155],
  ["antd", 120],
  ["firebase", 95],
  ["@mui/material", 85],
  ["lodash", 70],
  ["gsap", 69],
  ["moment", 67],
  ["framer-motion", 58],
  ["rxjs", 45]
]);

const duplicateFamilies: readonly (readonly string[])[] = [
  ["moment", "dayjs", "date-fns", "luxon"],
  ["lodash", "underscore", "ramda"],
  ["axios", "ky", "got", "superagent"],
  ["zustand", "redux", "@reduxjs/toolkit", "jotai", "recoil"]
];

export class BundleAnalyzer {
  public analyze(scan: ProjectScan): BundleImpactReport {
    const dependencyCounts = this.countRuntimeImports(scan);
    const heavyDependencies = this.buildHeavyDependencyImpacts(dependencyCounts);
    const duplicateDependencyFamilies = this.detectDuplicateFamilies(scan);
    const routeChunkRisks = this.detectRouteChunkRisks(scan);
    const findings = this.buildFindings(scan.rootPath, heavyDependencies, duplicateDependencyFamilies, routeChunkRisks);

    return {
      generatedAt: new Date().toISOString(),
      findings,
      heavyDependencies,
      duplicateFamilies: duplicateDependencyFamilies,
      routeChunkRisks
    };
  }

  private countRuntimeImports(scan: ProjectScan): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    const importPattern = /import\s+(?:[\s\S]*?)\s+from\s+["']([^"']+)["']/gu;

    for (const file of scan.sourceFiles) {
      const content = file.content ?? "";
      for (const match of content.matchAll(importPattern)) {
        const moduleSpecifier = match[1];
        if (!moduleSpecifier || moduleSpecifier.startsWith(".")) {
          continue;
        }

        const packageName = this.packageName(moduleSpecifier);
        counts.set(packageName, (counts.get(packageName) ?? 0) + 1);
      }
    }

    return counts;
  }

  private buildHeavyDependencyImpacts(counts: ReadonlyMap<string, number>): readonly DependencyImpact[] {
    const impacts: DependencyImpact[] = [];

    for (const [name, importerCount] of counts.entries()) {
      const estimatedKb = estimatedWeights.get(name);
      if (!estimatedKb) {
        continue;
      }

      impacts.push({
        name,
        importerCount,
        estimatedKb,
        recommendation: estimatedKb >= 70
          ? "Move behind a route or interaction boundary, or replace broad imports with modular imports."
          : "Verify tree-shaking and avoid importing this dependency above the fold."
      });
    }

    return impacts.sort((left, right) => right.estimatedKb * right.importerCount - left.estimatedKb * left.importerCount);
  }

  private detectDuplicateFamilies(scan: ProjectScan): readonly string[] {
    const manifest = scan.packageManifest;
    if (!manifest) {
      return [];
    }

    const allDependencies = new Set([...Object.keys(manifest.dependencies), ...Object.keys(manifest.devDependencies)]);
    return duplicateFamilies
      .map((family) => family.filter((dependency) => allDependencies.has(dependency)))
      .filter((present) => present.length > 1)
      .map((present) => present.join(", "));
  }

  private detectRouteChunkRisks(scan: ProjectScan): readonly string[] {
    const risks: string[] = [];
    const heavyNames = [...estimatedWeights.keys()];

    for (const file of scan.sourceFiles) {
      const isRoute = /(^|\/)(app|src\/app|pages|src\/pages)\//u.test(file.relativePath);
      if (!isRoute || !file.content) {
        continue;
      }

      for (const dependency of heavyNames) {
        if (file.content.includes(`"${dependency}"`) || file.content.includes(`'${dependency}'`)) {
          risks.push(`${file.relativePath} imports ${dependency}`);
        }
      }
    }

    return risks;
  }

  private buildFindings(
    rootPath: string,
    heavyDependencies: readonly DependencyImpact[],
    duplicateDependencyFamilies: readonly string[],
    routeChunkRisks: readonly string[]
  ): readonly AnalysisFinding[] {
    const findings: AnalysisFinding[] = [];

    for (const dependency of heavyDependencies.slice(0, 8)) {
      findings.push({
        id: findingId(["bundle-impact", rootPath, dependency.name]),
        title: "Dependency has high route impact",
        category: "bundle",
        severity: dependency.estimatedKb >= 90 ? "critical" : "warning",
        impact: "high",
        evidence: `${dependency.name} appears in ${dependency.importerCount} importer(s) with estimated weight ${dependency.estimatedKb} KB.`,
        recommendation: dependency.recommendation,
        metrics: [
          {
            label: "Estimated dependency cost",
            before: `${dependency.estimatedKb} KB`,
            after: "deferred or modular"
          }
        ]
      });
    }

    for (const family of duplicateDependencyFamilies) {
      findings.push({
        id: findingId(["bundle-duplicate-family-v2", rootPath, family]),
        title: "Duplicate dependency family",
        category: "bundle",
        severity: "warning",
        impact: "medium",
        evidence: `Multiple dependencies solve the same concern: ${family}.`,
        recommendation: "Standardize on one package family and remove the rest after verifying call sites."
      });
    }

    for (const risk of routeChunkRisks.slice(0, 8)) {
      findings.push({
        id: findingId(["bundle-route-risk", rootPath, risk]),
        title: "Route imports heavy dependency",
        category: "bundle",
        severity: "warning",
        impact: "high",
        evidence: risk,
        recommendation: "Move the dependency into a nested lazy client island or server-only path when possible."
      });
    }

    return findings;
  }

  private packageName(moduleSpecifier: string): string {
    const parts = moduleSpecifier.split("/");

    if (moduleSpecifier.startsWith("@")) {
      const scope = parts[0] ?? "";
      const name = parts[1] ?? "";
      return `${scope}/${name}`;
    }

    return parts[0] ?? moduleSpecifier;
  }
}
