import * as vscode from "vscode";
import type { OptimizationMode } from "../types/analysis";

interface RestoreFileSnapshot {
  readonly uriString: string;
  readonly fsPath: string;
  readonly languageId: string;
  readonly content: string;
}

export interface EngineeringRestorePoint {
  readonly id: string;
  readonly createdAt: string;
  readonly title: string;
  readonly mode: OptimizationMode;
  readonly files: readonly RestoreFileSnapshot[];
  readonly metadata: readonly string[];
}

const restorePointStorageKey = "thenos.restorePoints";
const maxRestorePoints = 20;

export class RestorePointStore {
  public constructor(private readonly globalState: vscode.Memento) {}

  public list(): readonly EngineeringRestorePoint[] {
    return this.globalState.get<readonly EngineeringRestorePoint[]>(restorePointStorageKey, []);
  }

  public latest(): EngineeringRestorePoint | undefined {
    const restorePoints = this.list();
    return restorePoints[restorePoints.length - 1];
  }

  public async create(
    documents: readonly vscode.TextDocument[],
    title: string,
    mode: OptimizationMode,
    metadata: readonly string[]
  ): Promise<EngineeringRestorePoint> {
    const restorePoint: EngineeringRestorePoint = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      createdAt: new Date().toISOString(),
      title,
      mode,
      files: documents.map((document) => ({
        uriString: document.uri.toString(),
        fsPath: document.uri.fsPath,
        languageId: document.languageId,
        content: document.getText()
      })),
      metadata
    };

    const restorePoints = [...this.list(), restorePoint].slice(-maxRestorePoints);
    await this.globalState.update(restorePointStorageKey, restorePoints);
    return restorePoint;
  }

  public async rollbackLatest(): Promise<boolean> {
    const restorePoint = this.latest();
    if (!restorePoint) {
      vscode.window.showInformationMessage("Thenos: No restore point is available.");
      return false;
    }

    const applied = await this.rollback(restorePoint.id);
    if (applied) {
      vscode.window.showInformationMessage(`Thenos: Rolled back ${restorePoint.title}.`);
    }

    return applied;
  }

  public async rollback(restorePointId: string): Promise<boolean> {
    const restorePoints = this.list();
    const restorePoint = restorePoints.find((entry) => entry.id === restorePointId);
    if (!restorePoint) {
      vscode.window.showInformationMessage("Thenos: Restore point was not found.");
      return false;
    }

    const workspaceEdit = new vscode.WorkspaceEdit();

    for (const file of restorePoint.files) {
      const uri = vscode.Uri.parse(file.uriString);
      const document = await vscode.workspace.openTextDocument(uri);
      const fullRange = new vscode.Range(
        new vscode.Position(0, 0),
        document.lineAt(Math.max(0, document.lineCount - 1)).range.end
      );
      workspaceEdit.replace(uri, fullRange, file.content);
    }

    const applied = await vscode.workspace.applyEdit(workspaceEdit);
    if (!applied) {
      return false;
    }

    await this.globalState.update(
      restorePointStorageKey,
      restorePoints.filter((entry) => entry.id !== restorePointId)
    );

    return true;
  }
}
