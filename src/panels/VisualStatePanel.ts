import * as vscode from 'vscode';
import { getUri } from '../utilities/getUri';
import { getNonce } from '../utilities/getNonce';
import { parseReactProject } from '../parser/reactParser';

export class VisualStatePanel {
  public static currentPanel: VisualStatePanel | undefined;
  private readonly _panel: vscode.WebviewPanel;
  private _disposables: vscode.Disposable[] = [];

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri) {
    this._panel = panel;

    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

    this._panel.webview.html = this._getWebviewContent(this._panel.webview, extensionUri);

    this._setWebviewMessageListener(this._panel.webview);

    // Watch for file changes
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.{tsx,jsx,js,ts}');
    this._disposables.push(watcher);
    
    let debounceTimer: NodeJS.Timeout;
    const updateGraph = () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            this._sendGraphData(this._panel.webview);
        }, 1000); // 1-second debounce
    };

    watcher.onDidChange(updateGraph);
    watcher.onDidCreate(updateGraph);
    watcher.onDidDelete(updateGraph);
  }

  public static render(extensionUri: vscode.Uri) {
    if (VisualStatePanel.currentPanel) {
      VisualStatePanel.currentPanel._panel.reveal(vscode.ViewColumn.One);
    } else {
      const panel = vscode.window.createWebviewPanel(
        'visual-state',
        'Visual State',
        vscode.ViewColumn.One,
        {
          enableScripts: true,
          localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist')],
        }
      );

      VisualStatePanel.currentPanel = new VisualStatePanel(panel, extensionUri);
    }
  }

  public dispose() {
    VisualStatePanel.currentPanel = undefined;
    this._panel.dispose();
    while (this._disposables.length) {
      const disposable = this._disposables.pop();
      if (disposable) {
        disposable.dispose();
      }
    }
  }

  private _getWebviewContent(webview: vscode.Webview, extensionUri: vscode.Uri) {
    const scriptUri = getUri(webview, extensionUri, ['dist', 'webview.js']);
    const nonce = getNonce();

    return /*html*/ `
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="UTF-8">
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Visual State</title>
        </head>
        <body>
          <div id="root"></div>
          <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
        </body>
      </html>
    `;
  }

  private _setWebviewMessageListener(webview: vscode.Webview) {
    webview.onDidReceiveMessage(
      (message: any) => {
        const command = message.command;
        const text = message.text;

        switch (command) {
          case 'requestGraphData':
            this._sendGraphData(webview);
            return;
          case 'openFile':
            this._openFile(message.data);
            return;
        }
      },
      undefined,
      this._disposables
    );
  }

  private async _openFile(data: { filePath: string; line: number }) {
      if (!data.filePath) return;
      try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(data.filePath));
          const editor = await vscode.window.showTextDocument(doc);
          
          if (data.line) {
              const range = new vscode.Range(data.line - 1, 0, data.line - 1, 0);
              editor.selection = new vscode.Selection(range.start, range.end);
              editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
          }
      } catch (e) {
          vscode.window.showErrorMessage(`Failed to open file: ${data.filePath}`);
      }
  }

  private async _sendGraphData(webview: vscode.Webview) {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) {
        webview.postMessage({ command: 'graphData', data: { nodes: [], edges: [] } });
        return;
    }
    
    // We assume single root for now or just pick the first one
    const rootPath = workspaceFolders[0].uri.fsPath;
    
    try {
        const data = await parseReactProject(rootPath);
        webview.postMessage({ command: 'graphData', data: data });
    } catch (error) {
        console.error('Error parsing react project:', error);
        vscode.window.showErrorMessage('Error parsing React project for Visual State');
    }
  }
}
