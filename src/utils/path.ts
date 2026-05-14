import path from "node:path";

export function normalizePath(input: string): string {
  return input.split(path.sep).join("/");
}

export function toRelativePath(rootPath: string, absolutePath: string): string {
  return normalizePath(path.relative(rootPath, absolutePath));
}

export function isInsideDirectory(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}
