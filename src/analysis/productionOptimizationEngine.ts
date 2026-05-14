import path from "node:path";
import type { AnalysisCategory, AnalysisFinding, ImpactLevel, ProjectFile, ProjectScan, Severity } from "../types/analysis";
import type {
  ProductionOptimizationReport,
  ProductionOptimizationScores,
  ProductionOptimizationSurface,
  ProductionOptimizationDomain
} from "../types/intelligence";
import { officialOptimizationSources } from "../memory/officialOptimizationKnowledge";
import { findingId } from "../utils/hash";
import { clampScore } from "../utils/scoring";

interface RuleMatch {
  readonly domain: ProductionOptimizationDomain;
  readonly category: AnalysisCategory;
  readonly title: string;
  readonly severity: Severity;
  readonly impact: ImpactLevel;
  readonly line: number;
  readonly evidence: string;
  readonly optimization: string;
  readonly riskScore: number;
}

const heavyRuntimePackages = new Map<string, number>([
  ["three", 155],
  ["antd", 120],
  ["firebase", 95],
  ["@mui/material", 85],
  ["lodash", 70],
  ["gsap", 69],
  ["framer-motion", 58],
  ["motion", 58],
  ["rxjs", 45]
]);

const layoutAnimationProperties = [
  "width",
  "height",
  "top",
  "left",
  "right",
  "bottom",
  "margin",
  "padding",
  "fontSize",
  "lineHeight"
];

const paintHeavyProperties = ["filter", "backdropFilter", "boxShadow", "clipPath", "mixBlendMode"];

export class ProductionOptimizationEngine {
  public analyze(scan: ProjectScan): ProductionOptimizationReport {
    const matches = scan.sourceFiles.flatMap((file) => this.analyzeFile(scan, file));
    const findings = matches.map((match, index) => this.toFinding(scan.rootPath, match, index));
    const surfaces = matches.map((match): ProductionOptimizationSurface => ({
      domain: match.domain,
      relativePath: match.relativePath,
      line: match.line,
      riskScore: match.riskScore,
      evidence: match.evidence,
      optimization: match.optimization
    }));

    return {
      generatedAt: new Date().toISOString(),
      rootPath: scan.rootPath,
      scores: this.buildScores(matches),
      sources: officialOptimizationSources,
      surfaces,
      findings,
      plan: this.buildPlan(matches)
    };
  }

  public buildMarkdown(report: ProductionOptimizationReport): string {
    return [
      "# Thenos Production Optimization Intelligence",
      "",
      `Generated: ${report.generatedAt}`,
      `Root: ${report.rootPath}`,
      "",
      "## Scores",
      "",
      `- Lighthouse Readiness: ${report.scores.lighthouseReadiness}/100`,
      `- Smoothness: ${report.scores.smoothness}/100`,
      `- GPU Safety: ${report.scores.gpuSafety}/100`,
      `- Hydration Discipline: ${report.scores.hydrationDiscipline}/100`,
      `- Bundle Discipline: ${report.scores.bundleDiscipline}/100`,
      `- SEO Readiness: ${report.scores.seoReadiness}/100`,
      `- Accessibility Readiness: ${report.scores.accessibilityReadiness}/100`,
      `- Memory Discipline: ${report.scores.memoryDiscipline}/100`,
      "",
      "## Optimization Plan",
      "",
      report.plan.length === 0 ? "No production optimization risks were detected." : report.plan.map((item, index) => `${index + 1}. ${item}`).join("\n"),
      "",
      "## Priority Surfaces",
      "",
      report.surfaces.length === 0
        ? "No optimization surfaces detected."
        : report.surfaces
            .slice(0, 40)
            .map((surface) =>
              [
                `### [${surface.domain.toUpperCase()}] ${surface.relativePath}:${surface.line}`,
                "",
                `- Risk: ${surface.riskScore}/100`,
                `- Evidence: ${surface.evidence}`,
                `- Optimization: ${surface.optimization}`
              ].join("\n")
            )
            .join("\n\n"),
      "",
      "## Official Knowledge Anchors",
      "",
      report.sources
        .map((source) =>
          [
            `### ${source.title}`,
            "",
            `- URL: ${source.url}`,
            ...source.principles.map((principle) => `- ${principle}`)
          ].join("\n")
        )
        .join("\n\n")
    ].join("\n");
  }

  private analyzeFile(scan: ProjectScan, file: ProjectFile): readonly (RuleMatch & { readonly relativePath: string })[] {
    if (!file.content) {
      return [];
    }

    const matches: (RuleMatch & { readonly relativePath: string })[] = [];
    this.addNextMatches(scan, file, matches);
    this.addGsapMatches(file, matches);
    this.addLenisMatches(file, matches);
    this.addMotionMatches(file, matches);
    this.addThreeMatches(file, matches);
    this.addReactMatches(file, matches);
    this.addReduxMatches(file, matches);
    this.addBundleMatches(file, matches);
    this.addLighthouseMatches(file, matches);
    this.addMemoryMatches(file, matches);
    return matches;
  }

  private addNextMatches(
    scan: ProjectScan,
    file: ProjectFile,
    matches: (RuleMatch & { readonly relativePath: string })[]
  ): void {
    const content = file.content ?? "";
    const isNextProject = Boolean(scan.packageManifest?.dependencies.next || scan.packageManifest?.devDependencies.next);
    if (!isNextProject) {
      return;
    }

    const isRouteBoundary = /(^|\/)(app|src\/app)\/(?:.*\/)?(page|layout)\.(tsx|ts|jsx|js)$/u.test(file.relativePath);
    const isClient = this.hasUseClient(content);
    const importsHeavyPackage = [...heavyRuntimePackages.keys()].find((dependency) => this.importsPackage(content, dependency));

    if (isRouteBoundary && isClient) {
      matches.push(this.match(file, {
        domain: "next",
        category: "hydration",
        title: "Route boundary is hydration-heavy",
        severity: "critical",
        impact: "high",
        line: 1,
        evidence: "A Next.js App Router route boundary starts with a client directive.",
        optimization: "Keep the page/layout server-rendered and move browser APIs, animation, and interactivity into nested client islands.",
        riskScore: 95
      }));
    }

    if (isClient && file.lineCount > 220) {
      matches.push(this.match(file, {
        domain: "next",
        category: "hydration",
        title: "Oversized client component surface",
        severity: file.lineCount > 420 ? "critical" : "warning",
        impact: "high",
        line: 1,
        evidence: `${file.relativePath} is a client file with ${file.lineCount} lines.`,
        optimization: "Split static UI into server components and keep only the interactive stateful surface in the client bundle.",
        riskScore: Math.min(100, 45 + Math.ceil(file.lineCount / 8))
      }));
    }

    if (isRouteBoundary && importsHeavyPackage) {
      const estimatedKb = heavyRuntimePackages.get(importsHeavyPackage) ?? 0;
      matches.push(this.match(file, {
        domain: "next",
        category: "bundle",
        title: "Route boundary imports a heavy runtime dependency",
        severity: estimatedKb >= 90 ? "critical" : "warning",
        impact: "high",
        line: this.firstLine(content, importsHeavyPackage),
        evidence: `${file.relativePath} imports ${importsHeavyPackage} at the route boundary with estimated cost ${estimatedKb} KB.`,
        optimization: "Move the dependency behind next/dynamic, a nested client island, or a server-only module when possible.",
        riskScore: Math.min(100, estimatedKb)
      }));
    }

    if (isClient && /\bfetch\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "next",
        category: "architecture",
        title: "Client component performs data fetching",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "fetch("),
        evidence: "A client component calls fetch directly.",
        optimization: "Fetch in the page/server data layer or lib/api, then pass typed data into sections and UI components.",
        riskScore: 70
      }));
    }
  }

  private addGsapMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";
    if (!this.importsPackage(content, "gsap") && !/\bgsap\./u.test(content) && !/\bScrollTrigger\b/u.test(content)) {
      return;
    }

    const animatedLayoutProperty = layoutAnimationProperties.find((property) => new RegExp(`\\b${property}\\s*:`, "u").test(content));
    const animatedPaintProperty = paintHeavyProperties.find((property) => new RegExp(`\\b${property}\\s*:`, "u").test(content));

    if (animatedLayoutProperty) {
      matches.push(this.match(file, {
        domain: "gsap",
        category: "motion",
        title: "GSAP animation targets layout-triggering properties",
        severity: "critical",
        impact: "high",
        line: this.firstLine(content, `${animatedLayoutProperty}:`),
        evidence: `GSAP-related code references ${animatedLayoutProperty}, which can invalidate layout during animation.`,
        optimization: "Animate transform and opacity instead, reserve layout before the animation, and batch DOM reads before timeline writes.",
        riskScore: 92
      }));
    }

    if (animatedPaintProperty) {
      matches.push(this.match(file, {
        domain: "gsap",
        category: "rendering",
        title: "GSAP animation targets paint-heavy properties",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, `${animatedPaintProperty}:`),
        evidence: `GSAP-related code references ${animatedPaintProperty}, which can expand repaint regions.`,
        optimization: "Replace blur, filter, clip, and large shadow animation with transform/opacity layers or pre-rendered visual states.",
        riskScore: 78
      }));
    }

    if (/\bScrollTrigger\b/u.test(content) && !/\b(ctx\.revert|context\.revert|ScrollTrigger\.kill|ScrollTrigger\.getAll\(\)\.forEach|useGSAP)\b/u.test(content)) {
      matches.push(this.match(file, {
        domain: "gsap",
        category: "memory",
        title: "ScrollTrigger cleanup is not evident",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "ScrollTrigger"),
        evidence: "ScrollTrigger is used without an obvious scoped revert or kill path.",
        optimization: "Scope timelines with GSAP context or useGSAP, and revert/kill triggers on unmount or route transition.",
        riskScore: 76
      }));
    }

    if (/\bmarkers\s*:\s*true/u.test(content)) {
      matches.push(this.match(file, {
        domain: "gsap",
        category: "runtime",
        title: "ScrollTrigger markers enabled",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "markers"),
        evidence: "ScrollTrigger markers are enabled in source.",
        optimization: "Gate markers behind development-only configuration so production paint and DOM noise stay clean.",
        riskScore: 58
      }));
    }

    const timelineCount = this.count(content, /\bgsap\.timeline\s*\(/gu);
    if (timelineCount >= 4) {
      matches.push(this.match(file, {
        domain: "gsap",
        category: "motion",
        title: "Dense GSAP timeline surface",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "gsap.timeline"),
        evidence: `${timelineCount} GSAP timelines appear in one file.`,
        optimization: "Split timelines by route section, lazy-load cinematic motion, and avoid constructing non-visible timelines during initial load.",
        riskScore: Math.min(100, 45 + timelineCount * 8)
      }));
    }
  }

  private addLenisMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";
    if (!/\b(Lenis|lenis)\b/u.test(content)) {
      return;
    }

    if (/\bnew\s+Lenis\s*\(/u.test(content) && !/\blenis\.destroy\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "lenis",
        category: "memory",
        title: "Lenis lifecycle cleanup is missing",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "new Lenis"),
        evidence: "A Lenis instance is created without an obvious destroy call.",
        optimization: "Destroy Lenis on unmount or extension route disposal to release listeners and animation-loop work.",
        riskScore: 74
      }));
    }

    const rafCount = this.count(content, /\brequestAnimationFrame\s*\(/gu);
    if (rafCount > 1 && /\blenis\.raf\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "lenis",
        category: "runtime",
        title: "Potential double RAF smooth-scroll loop",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "requestAnimationFrame"),
        evidence: `${rafCount} requestAnimationFrame calls appear around Lenis usage.`,
        optimization: "Drive Lenis from one RAF loop and synchronize other animation systems to that frame source.",
        riskScore: 80
      }));
    }

    if (/\ballowNestedScroll\s*:\s*true/u.test(content)) {
      matches.push(this.match(file, {
        domain: "lenis",
        category: "motion",
        title: "Lenis nested scroll checks enabled",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "allowNestedScroll"),
        evidence: "Lenis allowNestedScroll is enabled.",
        optimization: "Avoid nested-scroll DOM checks unless the interaction requires them; prefer explicit prevent rules for known regions.",
        riskScore: 62
      }));
    }
  }

  private addMotionMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";
    const importsMotion = this.importsPackage(content, "framer-motion") || this.importsPackage(content, "motion");
    if (!importsMotion) {
      return;
    }

    const motionTagCount = this.count(content, /\bmotion\.[a-zA-Z]+\b/gu) + this.count(content, /\bm\.[a-zA-Z]+\b/gu);
    if (motionTagCount >= 5 && !/\bLazyMotion\b/u.test(content)) {
      matches.push(this.match(file, {
        domain: "motion",
        category: "bundle",
        title: "Motion surface is not lazy-loaded",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "motion."),
        evidence: `${motionTagCount} Motion elements appear without LazyMotion.`,
        optimization: "Use LazyMotion with feature bundles and m components for non-critical route motion.",
        riskScore: Math.min(100, 55 + motionTagCount * 4)
      }));
    }

    const layoutCount = this.count(content, /\slayout(?:=|\s|>)/gu);
    if (layoutCount >= 4 && !/\bLayoutGroup\b/u.test(content)) {
      matches.push(this.match(file, {
        domain: "motion",
        category: "motion",
        title: "Unsynchronized Motion layout surface",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "layout"),
        evidence: `${layoutCount} Motion layout animation props appear without LayoutGroup.`,
        optimization: "Use LayoutGroup for related layout animations and avoid applying layout animation to large route sections.",
        riskScore: Math.min(100, 48 + layoutCount * 5)
      }));
    }

    if (/\slayout\b/u.test(content) && /overflow(-[xy])?\s*[:=]\s*["']?(auto|scroll)/u.test(content) && !/\blayoutScroll\b/u.test(content)) {
      matches.push(this.match(file, {
        domain: "motion",
        category: "motion",
        title: "Scrollable layout animation needs layoutScroll",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "layout"),
        evidence: "Motion layout animation appears near scrollable container code without layoutScroll.",
        optimization: "Use layoutScroll on the scrollable element so measurements account for scroll offset.",
        riskScore: 64
      }));
    }
  }

  private addThreeMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";
    if (!this.importsPackage(content, "three") && !/\bTHREE\./u.test(content)) {
      return;
    }

    if (/\bnew\s+WebGLRenderer\s*\(/u.test(content) && !/\bdispose\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "three",
        category: "memory",
        title: "Three.js renderer resources are not disposed",
        severity: "critical",
        impact: "high",
        line: this.firstLine(content, "WebGLRenderer"),
        evidence: "A WebGLRenderer is created without an obvious dispose path.",
        optimization: "Dispose renderer, geometries, materials, textures, controls, and cancel render loops when the scene unmounts.",
        riskScore: 90
      }));
    }

    if (/\bsetPixelRatio\s*\(\s*window\.devicePixelRatio\s*\)/u.test(content)) {
      matches.push(this.match(file, {
        domain: "three",
        category: "rendering",
        title: "Unbounded Three.js device pixel ratio",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "setPixelRatio"),
        evidence: "Renderer DPR is set directly to window.devicePixelRatio.",
        optimization: "Clamp DPR with Math.min(window.devicePixelRatio, 1.5 or 2) and lower it on mobile or heavy scenes.",
        riskScore: 82
      }));
    }

    const meshCount = this.count(content, /\bnew\s+(THREE\.)?Mesh\s*\(/gu);
    if (meshCount >= 16 && !/\bInstancedMesh\b/u.test(content)) {
      matches.push(this.match(file, {
        domain: "three",
        category: "rendering",
        title: "Three.js draw-call batching opportunity",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "new Mesh"),
        evidence: `${meshCount} Mesh instances are created without InstancedMesh usage.`,
        optimization: "Use InstancedMesh, merged geometry, or generated BufferGeometry batches for repeated objects.",
        riskScore: Math.min(100, 50 + meshCount * 3)
      }));
    }

    if (/\b(TextureLoader|CanvasTexture|VideoTexture)\b/u.test(content) && !/\bdispose\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "three",
        category: "memory",
        title: "Three.js texture cleanup is not evident",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "Texture"),
        evidence: "Texture resources are created without an obvious dispose path.",
        optimization: "Dispose textures and materials on scene teardown to prevent GPU memory growth during navigation.",
        riskScore: 78
      }));
    }
  }

  private addReactMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";
    if (!/\.(tsx|jsx)$/u.test(file.relativePath)) {
      return;
    }

    if (/\buseEffect\s*\([^)]*fetch\s*\(/su.test(content)) {
      matches.push(this.match(file, {
        domain: "react",
        category: "react",
        title: "Effect-driven fetching can delay rendering",
        severity: "warning",
        impact: "high",
        line: this.firstLine(content, "useEffect"),
        evidence: "A React effect appears to fetch data after render.",
        optimization: "Move route data loading to server/data boundaries, or use a typed async cache layer when client fetching is required.",
        riskScore: 70
      }));
    }

    const providerCount = this.count(content, /\b[A-Za-z0-9_]+Provider\b/gu);
    if (this.hasUseClient(content) && providerCount >= 3) {
      matches.push(this.match(file, {
        domain: "react",
        category: "react",
        title: "Client context propagation pressure",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "Provider"),
        evidence: `${providerCount} provider-like boundaries appear in a client component.`,
        optimization: "Keep providers as deep as possible, split high-churn context, and avoid wrapping static route shells in client providers.",
        riskScore: Math.min(100, 50 + providerCount * 6)
      }));
    }

    const inlinePropCount = this.count(content, /\w+=\{\s*(\([^)]*\)\s*=>|\{|\[)/gu);
    if (inlinePropCount >= 10) {
      matches.push(this.match(file, {
        domain: "react",
        category: "react",
        title: "High unstable prop identity surface",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "=>"),
        evidence: `${inlinePropCount} inline object, array, or callback prop patterns appear in JSX.`,
        optimization: "Extract child components, use stable props for expensive children, and memoize only where rerender cost is proven.",
        riskScore: Math.min(100, 42 + inlinePropCount * 4)
      }));
    }
  }

  private addReduxMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";
    if (!/\b(dispatch|getState)\b/u.test(content) || !/\b(fetch|axios|ky)\b/u.test(content)) {
      return;
    }

    if (/\(\s*dispatch\s*,\s*getState\s*\)/u.test(content) || /=>\s*async\s*\(\s*dispatch/u.test(content) || /async\s*\(\s*dispatch/u.test(content)) {
      matches.push(this.match(file, {
        domain: "redux",
        category: "architecture",
        title: "Manual async thunk data-flow surface",
        severity: "info",
        impact: "medium",
        line: this.firstLine(content, "dispatch"),
        evidence: "Async dispatch/getState logic appears near network access.",
        optimization: "Use createAsyncThunk for request lifecycle state or RTK Query when caching and invalidation are part of the feature.",
        riskScore: 42
      }));
    }
  }

  private addBundleMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";
    for (const [dependency, estimatedKb] of heavyRuntimePackages.entries()) {
      if (!this.importsPackage(content, dependency)) {
        continue;
      }

      const isRouteOrClient = this.hasUseClient(content) || /(^|\/)(app|src\/app|pages|src\/pages)\//u.test(file.relativePath);
      if (!isRouteOrClient) {
        continue;
      }

      matches.push(this.match(file, {
        domain: "bundle",
        category: "bundle",
        title: "Heavy dependency is in a likely browser route path",
        severity: estimatedKb >= 90 ? "critical" : "warning",
        impact: "high",
        line: this.firstLine(content, dependency),
        evidence: `${dependency} is imported from ${file.relativePath}; estimated package cost ${estimatedKb} KB.`,
        optimization: "Use modular imports, route splitting, dynamic import, or server-only boundaries before accepting this dependency on first load.",
        riskScore: Math.min(100, estimatedKb)
      }));
    }
  }

  private addLighthouseMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";

    if (/<video\b/iu.test(content) && !/\bposter=/iu.test(content)) {
      matches.push(this.match(file, {
        domain: "lighthouse",
        category: "lighthouse",
        title: "Video lacks a poster frame",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "<video"),
        evidence: "A video element appears without a poster attribute.",
        optimization: "Provide a lightweight poster image and lazy-loading strategy so LCP and perceived stability do not depend on video decode.",
        riskScore: 54
      }));
    }

    if (/<script\b/iu.test(content) && !/\bstrategy=/iu.test(content) && /next\/script/u.test(content)) {
      matches.push(this.match(file, {
        domain: "lighthouse",
        category: "lighthouse",
        title: "Next Script strategy is not explicit",
        severity: "info",
        impact: "medium",
        line: this.firstLine(content, "<Script"),
        evidence: "A Next Script component appears without an explicit loading strategy.",
        optimization: "Choose afterInteractive, lazyOnload, or worker intentionally based on business priority and INP impact.",
        riskScore: 38
      }));
    }

    if (/onClick=\{/u.test(content) && /<(div|span|section|article)\b/iu.test(content) && !/\b(role|tabIndex|onKeyDown)=/u.test(content)) {
      matches.push(this.match(file, {
        domain: "lighthouse",
        category: "seo",
        title: "Clickable non-semantic element can hurt accessibility",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "onClick"),
        evidence: "A click handler appears near non-semantic elements without keyboard semantics.",
        optimization: "Use button/link elements, or add complete role, tabIndex, and keyboard handling where a semantic element is impossible.",
        riskScore: 58
      }));
    }
  }

  private addMemoryMatches(file: ProjectFile, matches: (RuleMatch & { readonly relativePath: string })[]): void {
    const content = file.content ?? "";

    if (/\baddEventListener\s*\(/u.test(content) && !/\bremoveEventListener\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "runtime",
        category: "memory",
        title: "Event listener cleanup is not evident",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "addEventListener"),
        evidence: "addEventListener is used without an obvious removeEventListener.",
        optimization: "Remove listeners on cleanup or use AbortController-backed listener lifetimes.",
        riskScore: 60
      }));
    }

    if (/\bsetInterval\s*\(/u.test(content) && !/\bclearInterval\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "runtime",
        category: "memory",
        title: "Interval cleanup is not evident",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "setInterval"),
        evidence: "setInterval is used without an obvious clearInterval.",
        optimization: "Clear intervals on cleanup and avoid interval work while the route section is not visible.",
        riskScore: 62
      }));
    }

    if (/\brequestAnimationFrame\s*\(/u.test(content) && !/\bcancelAnimationFrame\s*\(/u.test(content)) {
      matches.push(this.match(file, {
        domain: "runtime",
        category: "runtime",
        title: "Animation frame cleanup is not evident",
        severity: "warning",
        impact: "medium",
        line: this.firstLine(content, "requestAnimationFrame"),
        evidence: "requestAnimationFrame is used without an obvious cancelAnimationFrame.",
        optimization: "Cancel RAF loops on cleanup and gate frame work behind visibility or active-route state.",
        riskScore: 64
      }));
    }
  }

  private buildScores(matches: readonly RuleMatch[]): ProductionOptimizationScores {
    return {
      lighthouseReadiness: this.score(matches, ["lighthouse", "next"], ["lighthouse", "seo"]),
      smoothness: this.score(matches, ["gsap", "lenis", "motion", "three", "runtime"], ["motion", "rendering", "runtime"]),
      gpuSafety: this.score(matches, ["gsap", "motion", "three"], ["motion", "rendering"]),
      hydrationDiscipline: this.score(matches, ["next", "react"], ["hydration", "react", "architecture"]),
      bundleDiscipline: this.score(matches, ["bundle", "next", "motion"], ["bundle"]),
      seoReadiness: this.score(matches, ["next", "lighthouse"], ["seo", "lighthouse"]),
      accessibilityReadiness: this.score(matches, ["lighthouse", "react"], ["seo"]),
      memoryDiscipline: this.score(matches, ["three", "lenis", "runtime", "gsap"], ["memory", "runtime"])
    };
  }

  private score(
    matches: readonly RuleMatch[],
    domains: readonly ProductionOptimizationDomain[],
    categories: readonly AnalysisCategory[]
  ): number {
    const penalty = matches.reduce((sum, match) => {
      if (!domains.includes(match.domain) && !categories.includes(match.category)) {
        return sum;
      }

      return sum + this.severityPenalty(match.severity) + Math.ceil(match.riskScore / 14);
    }, 0);

    return clampScore(100 - penalty);
  }

  private severityPenalty(severity: Severity): number {
    switch (severity) {
      case "critical":
        return 18;
      case "warning":
        return 9;
      case "info":
        return 3;
    }
  }

  private buildPlan(matches: readonly RuleMatch[]): readonly string[] {
    const orderedDomains: readonly ProductionOptimizationDomain[] = [
      "next",
      "bundle",
      "react",
      "gsap",
      "lenis",
      "motion",
      "three",
      "lighthouse",
      "runtime",
      "redux"
    ];
    const plan: string[] = [];

    for (const domain of orderedDomains) {
      const domainMatches = matches.filter((match) => match.domain === domain).sort((left, right) => right.riskScore - left.riskScore);
      const topMatch = domainMatches[0];
      if (!topMatch) {
        continue;
      }

      plan.push(`${this.domainLabel(domain)}: ${topMatch.optimization}`);
    }

    return plan.slice(0, 10);
  }

  private toFinding(rootPath: string, match: RuleMatch & { readonly relativePath: string }, index: number): AnalysisFinding {
    return {
      id: findingId(["production-optimization", rootPath, match.relativePath, match.title, String(match.line), String(index)]),
      title: match.title,
      category: match.category,
      severity: match.severity,
      impact: match.impact,
      relativePath: match.relativePath,
      line: match.line,
      evidence: match.evidence,
      recommendation: match.optimization,
      metrics: [
        {
          label: "Production risk",
          before: `${match.riskScore}/100`,
          after: "<30/100"
        }
      ]
    };
  }

  private match(file: ProjectFile, match: RuleMatch): RuleMatch & { readonly relativePath: string } {
    return {
      ...match,
      relativePath: file.relativePath
    };
  }

  private hasUseClient(content: string): boolean {
    const sourcePrefix = content.slice(0, 120).trimStart();
    return sourcePrefix.startsWith("\"use client\"") || sourcePrefix.startsWith("'use client'");
  }

  private importsPackage(content: string, packageName: string): boolean {
    const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    return new RegExp(`from\\s+["']${escaped}(?:/[^"']*)?["']|import\\s*\\(\\s*["']${escaped}(?:/[^"']*)?["']`, "u").test(content);
  }

  private count(content: string, pattern: RegExp): number {
    pattern.lastIndex = 0;
    return [...content.matchAll(pattern)].length;
  }

  private firstLine(content: string, needle: string): number {
    const index = content.indexOf(needle);
    if (index < 0) {
      return 1;
    }

    return content.slice(0, index).split(/\r?\n/u).length;
  }

  private domainLabel(domain: ProductionOptimizationDomain): string {
    switch (domain) {
      case "next":
        return "Next.js";
      case "react":
        return "React";
      case "gsap":
        return "GSAP";
      case "lenis":
        return "Lenis";
      case "motion":
        return "Motion";
      case "three":
        return "Three.js";
      case "redux":
        return "Redux";
      case "lighthouse":
        return "Lighthouse";
      case "bundle":
        return "Bundle";
      case "runtime":
        return "Runtime";
    }
  }
}
