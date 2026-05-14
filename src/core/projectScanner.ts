import { promises as fs } from "node:fs";
import path from "node:path";
import type { PackageManifest, ProjectFile, ProjectFileKind, ProjectScan, ScanProgress, SourceLanguage } from "../types/analysis";
import { readStringRecord, isRecord } from "../utils/object";
import { normalizePath, toRelativePath } from "../utils/path";

const ignoredDirectories = new Set([
  ".git",
  ".hg",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".vscode-test",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out"
]);

const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const assetExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif", ".svg", ".gif", ".ico", ".mp4", ".webm"]);
const maxReadableSourceBytes = 700_000;

type ScanProgressHandler = (progress: ScanProgress) => void;

export class ProjectScanner {
  public async scan(rootPath: string, onProgress?: ScanProgressHandler): Promise<ProjectScan> {
    const filePaths: string[] = [];
    onProgress?.({
      phase: "enumerating",
      scannedFiles: 0,
      totalFiles: 0
    });

    await this.collectFilePaths(rootPath, filePaths);

    const files: ProjectFile[] = [];

    for (const [index, absolutePath] of filePaths.entries()) {
      const file = await this.readProjectFile(rootPath, absolutePath);
      files.push(file);

      onProgress?.({
        phase: "reading",
        currentFile: file.relativePath,
        scannedFiles: index + 1,
        totalFiles: filePaths.length
      });
    }

    const sourceFiles = files.filter((file) => file.kind === "source" && typeof file.content === "string");
    const manifestFile = files.find((file) => file.relativePath === "package.json" && typeof file.content === "string");
    const packageManifest = manifestFile ? this.parsePackageManifest(manifestFile) : undefined;

    const result = {
      rootPath,
      files,
      sourceFiles
    };

    return packageManifest ? { ...result, packageManifest } : result;
  }

  private async collectFilePaths(directoryPath: string, filePaths: string[]): Promise<void> {
    const entries = await fs.readdir(directoryPath, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name)) {
          await this.collectFilePaths(path.join(directoryPath, entry.name), filePaths);
        }

        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      filePaths.push(path.join(directoryPath, entry.name));
    }
  }

  private async readProjectFile(rootPath: string, absolutePath: string): Promise<ProjectFile> {
    const stat = await fs.stat(absolutePath);
    const fileName = path.basename(absolutePath);
    const extension = path.extname(fileName);
    const relativePath = toRelativePath(rootPath, absolutePath);
    const kind = this.detectKind(fileName, extension);
    const language = this.detectLanguage(fileName, extension);
    const shouldRead = this.shouldReadFile(fileName, extension, stat.size);
    const content = shouldRead ? await fs.readFile(absolutePath, "utf8") : undefined;
    const lineCount = content ? content.split(/\r?\n/u).length : 0;

    const projectFile = {
      absolutePath,
      relativePath: normalizePath(relativePath),
      extension,
      kind,
      language,
      sizeBytes: stat.size,
      lineCount
    };

    return content !== undefined ? { ...projectFile, content } : projectFile;
  }

  private detectKind(fileName: string, extension: string): ProjectFileKind {
    if (fileName === "package.json") {
      return "manifest";
    }

    if (sourceExtensions.has(extension)) {
      return "source";
    }

    if (extension === ".json" || fileName.includes("config")) {
      return "config";
    }

    if (assetExtensions.has(extension)) {
      return "asset";
    }

    return "unknown";
  }

  private detectLanguage(fileName: string, extension: string): SourceLanguage | "unknown" {
    if (extension === ".tsx") {
      return "typescriptreact";
    }

    if (extension === ".ts") {
      return "typescript";
    }

    if (extension === ".jsx") {
      return "javascriptreact";
    }

    if (extension === ".js" || extension === ".mjs" || extension === ".cjs") {
      return "javascript";
    }

    if (extension === ".json") {
      return "json";
    }

    if (fileName.includes("config")) {
      return "config";
    }

    return "unknown";
  }

  private shouldReadFile(fileName: string, extension: string, sizeBytes: number): boolean {
    if (sizeBytes > maxReadableSourceBytes) {
      return false;
    }

    return sourceExtensions.has(extension) || extension === ".json" || fileName.includes("config");
  }

  private parsePackageManifest(file: ProjectFile): PackageManifest | undefined {
    if (!file.content) {
      return undefined;
    }

    try {
      const parsed: unknown = JSON.parse(file.content);

      if (!isRecord(parsed)) {
        return undefined;
      }

      return {
        absolutePath: file.absolutePath,
        dependencies: readStringRecord(parsed.dependencies),
        devDependencies: readStringRecord(parsed.devDependencies),
        scripts: readStringRecord(parsed.scripts)
      };
    } catch {
      return undefined;
    }
  }
}
