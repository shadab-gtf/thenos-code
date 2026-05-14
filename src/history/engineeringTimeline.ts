import * as vscode from "vscode";
import type { EngineeringReport } from "../types/analysis";

interface EngineeringTimelineSnapshot {
  readonly generatedAt: string;
  readonly overallScore: number;
  readonly bundleKb: number;
  readonly findingCount: number;
  readonly complexityIssues: number;
  readonly rerenderRisks: number;
}

export interface EngineeringTimelineSummary {
  readonly scanCount: number;
  readonly firstScanAt?: string;
  readonly latestScanAt?: string;
  readonly scoreDelta: number;
  readonly bundleDeltaKb: number;
  readonly findingDelta: number;
  readonly complexityDelta: number;
  readonly rerenderDelta: number;
}

const timelineStorageKey = "thenos.engineeringTimeline";
const maxSnapshots = 60;

export class EngineeringTimelineStore {
  public constructor(private readonly globalState: vscode.Memento) {}

  public getSummary(): EngineeringTimelineSummary {
    return this.summarize(this.readSnapshots());
  }

  public async record(report: EngineeringReport): Promise<EngineeringTimelineSummary> {
    const snapshots = [...this.readSnapshots(), this.toSnapshot(report)].slice(-maxSnapshots);
    await this.globalState.update(timelineStorageKey, snapshots);
    return this.summarize(snapshots);
  }

  private readSnapshots(): readonly EngineeringTimelineSnapshot[] {
    return this.globalState.get<readonly EngineeringTimelineSnapshot[]>(timelineStorageKey, []);
  }

  private toSnapshot(report: EngineeringReport): EngineeringTimelineSnapshot {
    return {
      generatedAt: report.generatedAt,
      overallScore: Math.round(
        (report.scores.performance +
          report.scores.architecture +
          report.scores.bundleEfficiency +
          report.scores.maintainability +
          report.scores.seo +
          report.scores.scalability) /
          6
      ),
      bundleKb: report.bundle.estimatedCurrentKb,
      findingCount: report.findings.length,
      complexityIssues: report.summary.detectedComplexityIssues,
      rerenderRisks: report.summary.detectedRerenderRisks
    };
  }

  private summarize(snapshots: readonly EngineeringTimelineSnapshot[]): EngineeringTimelineSummary {
    const first = snapshots[0];
    const latest = snapshots[snapshots.length - 1];

    if (!first || !latest) {
      return {
        scanCount: 0,
        scoreDelta: 0,
        bundleDeltaKb: 0,
        findingDelta: 0,
        complexityDelta: 0,
        rerenderDelta: 0
      };
    }

    return {
      scanCount: snapshots.length,
      firstScanAt: first.generatedAt,
      latestScanAt: latest.generatedAt,
      scoreDelta: latest.overallScore - first.overallScore,
      bundleDeltaKb: first.bundleKb - latest.bundleKb,
      findingDelta: first.findingCount - latest.findingCount,
      complexityDelta: first.complexityIssues - latest.complexityIssues,
      rerenderDelta: first.rerenderRisks - latest.rerenderRisks
    };
  }
}
