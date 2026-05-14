import type { AnalysisFinding, ProjectFile, ProjectScan } from "../types/analysis";
import type { MotionAnalysisReport, MotionSurface } from "../types/intelligence";
import { findingId } from "../utils/hash";

const gsapPattern = /\b(gsap|useGSAP|ScrollTrigger)\b/gu;
const lenisPattern = /\b(Lenis|lenis)\b/gu;
const repaintMotionPattern = /\b(filter|backdrop-filter|blur\(|box-shadow|height|width|top|left|right|bottom)\b/giu;
const gpuSafePattern = /\b(transform|translate3d|scale|opacity)\b/giu;

export class MotionAnalysis {
  public analyze(scan: ProjectScan): MotionAnalysisReport {
    const motionSurfaces = scan.sourceFiles.flatMap((file) => this.analyzeFile(file));
    const findings = motionSurfaces
      .filter((surface) => surface.riskScore >= 40)
      .map((surface): AnalysisFinding => ({
        id: findingId(["motion-risk", surface.relativePath, String(surface.line), surface.engine]),
        title: "Motion rendering risk",
        category: "motion",
        severity: surface.riskScore >= 75 ? "critical" : "warning",
        impact: "high",
        relativePath: surface.relativePath,
        line: surface.line,
        evidence: surface.evidence,
        recommendation: "Prefer transform and opacity timelines, isolate ScrollTrigger work, and avoid animating layout or paint-heavy properties."
      }));

    return {
      generatedAt: new Date().toISOString(),
      findings,
      motionSurfaces
    };
  }

  private analyzeFile(file: ProjectFile): readonly MotionSurface[] {
    const content = file.content ?? "";
    if (!content.match(gsapPattern) && !content.match(lenisPattern) && !content.includes("transition")) {
      return [];
    }

    const repaintMotionCount = this.countMatches(content, repaintMotionPattern);
    const gpuSafeCount = this.countMatches(content, gpuSafePattern);
    const hasGsap = this.countMatches(content, gsapPattern) > 0;
    const hasLenis = this.countMatches(content, lenisPattern) > 0;
    const engine: MotionSurface["engine"] = hasGsap ? "gsap" : hasLenis ? "lenis" : "css";
    const baseRisk = hasGsap ? 22 : hasLenis ? 18 : 10;
    const riskScore = Math.min(100, baseRisk + repaintMotionCount * 12 + Math.max(0, 4 - gpuSafeCount) * 4);

    return [
      {
        relativePath: file.relativePath,
        line: this.firstMotionLine(file),
        engine,
        riskScore,
        evidence: `${file.relativePath} uses ${engine} motion with ${repaintMotionCount} repaint/layout-sensitive property reference(s) and ${gpuSafeCount} GPU-safe property reference(s).`
      }
    ];
  }

  private firstMotionLine(file: ProjectFile): number {
    const lines = (file.content ?? "").split(/\r?\n/u);
    const index = lines.findIndex((line) => line.match(gsapPattern) || line.match(lenisPattern) || line.includes("transition"));
    return index >= 0 ? index + 1 : 1;
  }

  private countMatches(content: string, pattern: RegExp): number {
    pattern.lastIndex = 0;
    return [...content.matchAll(pattern)].length;
  }
}
