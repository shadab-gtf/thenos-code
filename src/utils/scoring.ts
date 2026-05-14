import type { AnalysisCategory, AnalysisFinding, GradeCard, ScoreCard, Severity } from "../types/analysis";

const categoryToScoreKey: Record<AnalysisCategory, keyof ScoreCard> = {
  architecture: "architecture",
  agents: "architecture",
  bundle: "bundleEfficiency",
  complexity: "performance",
  hydration: "performance",
  lighthouse: "performance",
  maintainability: "maintainability",
  memory: "performance",
  motion: "performance",
  react: "performance",
  rendering: "performance",
  runtime: "performance",
  seo: "seo",
  style: "maintainability",
  testing: "maintainability",
  visual: "performance"
};

const severityWeight: Record<Severity, number> = {
  info: 3,
  warning: 7,
  critical: 14
};

export function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function gradeFromScore(score: number): string {
  if (score >= 97) {
    return "A+";
  }

  if (score >= 93) {
    return "A";
  }

  if (score >= 90) {
    return "A-";
  }

  if (score >= 87) {
    return "B+";
  }

  if (score >= 83) {
    return "B";
  }

  if (score >= 80) {
    return "B-";
  }

  if (score >= 75) {
    return "C+";
  }

  if (score >= 70) {
    return "C";
  }

  if (score >= 65) {
    return "C-";
  }

  if (score >= 60) {
    return "D";
  }

  return "F";
}

export function buildScores(findings: readonly AnalysisFinding[]): ScoreCard {
  const penalties: Record<keyof ScoreCard, number> = {
    architecture: 0,
    bundleEfficiency: 0,
    maintainability: 0,
    performance: 0,
    scalability: 0,
    seo: 0
  };

  for (const finding of findings) {
    const scoreKey = categoryToScoreKey[finding.category];
    penalties[scoreKey] += severityWeight[finding.severity];

    if (finding.category === "architecture" || finding.category === "agents" || finding.category === "maintainability") {
      penalties.scalability += Math.ceil(severityWeight[finding.severity] / 2);
    }
  }

  return {
    architecture: clampScore(100 - penalties.architecture),
    bundleEfficiency: clampScore(100 - penalties.bundleEfficiency),
    maintainability: clampScore(100 - penalties.maintainability),
    performance: clampScore(100 - penalties.performance),
    scalability: clampScore(100 - penalties.scalability),
    seo: clampScore(100 - penalties.seo)
  };
}

export function buildGrades(scores: ScoreCard): GradeCard {
  return {
    architecture: gradeFromScore(scores.architecture),
    bundleEfficiency: gradeFromScore(scores.bundleEfficiency),
    maintainability: gradeFromScore(scores.maintainability),
    performance: gradeFromScore(scores.performance),
    scalability: gradeFromScore(scores.scalability),
    seo: gradeFromScore(scores.seo)
  };
}
