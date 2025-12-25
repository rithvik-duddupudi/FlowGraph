import * as vscode from 'vscode';
import { VisualStatePanel } from './panels/VisualStatePanel';
import { parseReactProject } from './parser/reactParser';
import * as path from 'path';
const cp = require('child_process');

// Helper to get HTML content (re-implementing or using the one from VisualStatePanel if exposed, 
// but since I replaced the file content, I need to provide it or call the static method potentially)
// Actually, VisualStatePanel likely has `_getWebviewContent` but it's private.
// However, the original code used `VisualStatePanel.render`.
// I should revert to using `VisualStatePanel.render` in the command handler if possible, 
// BUT I added message handling logic inline.
// The cleanest way is to just define `getWebviewContent` helper here similar to how it's likely done in panels.

function getWebviewContent(webview: vscode.Webview, extensionUri: vscode.Uri) {
  const stylesUri = getUri(webview, extensionUri, ["dist", "webview.css"]);
  const scriptUri = getUri(webview, extensionUri, ["dist", "webview.js"]);

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <link rel="stylesheet" type="text/css" href="${stylesUri}">
      <title>FlowGraph</title>
    </head>
    <body>
      <div id="root"></div>
      <script type="module" src="${scriptUri}"></script>
    </body>
    </html>
  `;
}

// Helpers
function getUri(webview: vscode.Webview, extensionUri: vscode.Uri, pathList: string[]) {
  return webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...pathList));
}

async function getGitStatus(rootPath: string): Promise<Record<string, string>> {
	return new Promise((resolve) => {
        // First find the git root
        cp.exec('git rev-parse --show-toplevel', { cwd: rootPath }, (err: any, stdout: string) => {
            if (err) {
                 console.log('Not a git repo:', err);
                 resolve({});
                 return;
            }
            const gitRoot = stdout.trim();
            
            cp.exec('git status -s', { cwd: gitRoot }, (err: any, stdout: string) => {
                if (err) {
                    console.log('Git status failed:', err);
                    resolve({});
                    return;
                }
                const statusMap: Record<string, string> = {};
                const lines = stdout.split('\n');
                lines.forEach(line => {
                    const trimmed = line.trim();
                    if (!trimmed) return;
                    const status = trimmed.substring(0, 2).trim();
                    const file = trimmed.substring(2).trim();
                    // Resolve relative to GIT ROOT, not workspace root
                    statusMap[path.resolve(gitRoot, file)] = status;
                });
                resolve(statusMap);
            });
        });
	});
}

export function activate(context: vscode.ExtensionContext) {
	/**
	 * Track the current panel. Only allow a single panel.
	 */
	let currentPanel: vscode.WebviewPanel | undefined = undefined;

	console.log('Congratulations, your extension "flow-graph" is now active!');

	// Register Command
	let disposable = vscode.commands.registerCommand('flowGraph.start', () => {
		const column = vscode.window.activeTextEditor
			? vscode.window.activeTextEditor.viewColumn
			: undefined;

		// If we already have a panel, show it.
		if (currentPanel) {
			currentPanel.reveal(column);
			return;
		}

		// Otherwise, create a new panel.
		currentPanel = vscode.window.createWebviewPanel(
			'flowGraph',
			'FlowGraph',
			column || vscode.ViewColumn.One,
			{
				enableScripts: true,
				localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')]
			}
		);

		currentPanel.webview.html = getWebviewContent(currentPanel.webview, context.extensionUri);



		// Handle disposal
		currentPanel.onDidDispose(
			() => {
				currentPanel = undefined;
			},
			null,
			context.subscriptions
		);

        // Handle messages from the webview
        currentPanel.webview.onDidReceiveMessage(
            async message => {
                switch (message.command) {
                    case 'requestGraphData':
                        if (vscode.workspace.workspaceFolders) {
                            const rootPath = vscode.workspace.workspaceFolders[0].uri.fsPath;
                            const graphData = await parseReactProject(rootPath);
                            currentPanel?.webview.postMessage({ command: 'graphData', data: graphData });
                        }
                        return;
					case 'requestGitData':
						if (vscode.workspace.workspaceFolders) {
                            const rootPath = vscode.workspace.workspaceFolders[0].uri.fsPath;
                            const gitStatus = await getGitStatus(rootPath);
                            currentPanel?.webview.postMessage({ command: 'gitData', data: gitStatus });
                        }
						return;
                    case 'openFile':
                        const openPath = vscode.Uri.file(message.data.filePath);
                        vscode.window.showTextDocument(openPath, {
                            selection: new vscode.Range(message.data.line - 1, 0, message.data.line - 1, 0)
                        });
                        return;
                }
            },
            undefined,
            context.subscriptions
        );
	});



	context.subscriptions.push(disposable);

    // Listen for file changes to sync graph
    // Moved outside registerCommand to prevent duplicate listeners
    vscode.window.onDidChangeActiveTextEditor(editor => {
        if (editor && currentPanel && currentPanel.visible) {
            currentPanel.webview.postMessage({ 
                command: 'activeEditorChanged', 
                data: { filePath: editor.document.fileName } 
            });
        }
    }, null, context.subscriptions);
}

export function deactivate() {
  // Cleanup if needed
}
