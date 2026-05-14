import { spawn } from "node:child_process";
import type { AnalysisFinding, PackageManifest } from "../types/analysis";
import type { SelfTestCommand, SelfTestReport, SelfTestResult } from "../types/intelligence";
import { findingId } from "../utils/hash";

interface ScriptCandidate {
  readonly label: string;
  readonly scriptName: string;
  readonly command: string;
  readonly args: readonly string[];
}

const scriptCandidates: readonly ScriptCandidate[] = [
  { label: "typecheck", scriptName: "typecheck", command: "npm", args: ["run", "typecheck"] },
  { label: "compile", scriptName: "compile", command: "npm", args: ["run", "compile"] },
  { label: "lint", scriptName: "lint", command: "npm", args: ["run", "lint"] },
  { label: "test", scriptName: "test", command: "npm", args: ["test"] },
  { label: "e2e", scriptName: "test:e2e", command: "npm", args: ["run", "test:e2e"] }
];

export class SelfTestingEngine {
  public detectCommands(manifest?: PackageManifest): readonly SelfTestCommand[] {
    if (!manifest) {
      return [];
    }

    const commands: SelfTestCommand[] = [];

    for (const candidate of scriptCandidates) {
      if (!(candidate.scriptName in manifest.scripts)) {
        continue;
      }

      commands.push({
        label: candidate.label,
        command: candidate.command,
        args: candidate.args
      });
    }

    return commands;
  }

  public async run(rootPath: string, commands: readonly SelfTestCommand[]): Promise<SelfTestReport> {
    const results: SelfTestResult[] = [];

    for (const command of commands) {
      results.push(await this.runCommand(rootPath, command));
    }

    return {
      generatedAt: new Date().toISOString(),
      results,
      findings: this.buildFindings(rootPath, results)
    };
  }

  private runCommand(rootPath: string, command: SelfTestCommand): Promise<SelfTestResult> {
    const startedAt = Date.now();

    return new Promise((resolve) => {
      const child = spawn(command.command, command.args, {
        cwd: rootPath,
        shell: process.platform === "win32"
      });
      const output: string[] = [];

      child.stdout.on("data", (chunk: Buffer) => {
        output.push(chunk.toString("utf8"));
      });

      child.stderr.on("data", (chunk: Buffer) => {
        output.push(chunk.toString("utf8"));
      });

      child.on("error", (error) => {
        resolve({
          label: command.label,
          commandLine: [command.command, ...command.args].join(" "),
          exitCode: 1,
          durationMs: Date.now() - startedAt,
          output: error.message
        });
      });

      child.on("close", (exitCode) => {
        resolve({
          label: command.label,
          commandLine: [command.command, ...command.args].join(" "),
          exitCode: exitCode ?? 1,
          durationMs: Date.now() - startedAt,
          output: output.join("").slice(-12_000)
        });
      });
    });
  }

  private buildFindings(rootPath: string, results: readonly SelfTestResult[]): readonly AnalysisFinding[] {
    return results
      .filter((result) => result.exitCode !== 0)
      .map((result) => ({
        id: findingId(["self-test", rootPath, result.label, String(result.exitCode)]),
        title: "Self-test command failed",
        category: "testing",
        severity: result.label === "compile" || result.label === "typecheck" ? "critical" : "warning",
        impact: "high",
        evidence: `${result.commandLine} exited with ${result.exitCode}.`,
        recommendation: "Fix this command before accepting autonomous patches as production-ready."
      }));
  }
}
