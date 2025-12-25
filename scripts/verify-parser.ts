import { parseReactProject } from '../src/parser/reactParser';
import * as path from 'path';

async function main() {
    const rootPath = path.resolve(__dirname, '../test-fixture');
    console.log('Scanning:', rootPath);
    try {
        const data = await parseReactProject(rootPath);
        console.log('Nodes:', data.nodes.length);
        console.log('Edges:', data.edges.length);
        // Log first node's location data for verification
        if (data.nodes.length > 0) {
            console.log('First Node Location:', 
                JSON.stringify({
                    id: data.nodes[0].id,
                    filePath: data.nodes[0].data.filePath,
                    line: data.nodes[0].data.line,
                    provides: data.nodes[0].data.provides,
                    consumes: data.nodes[0].data.consumes,
                    effects: data.nodes[0].data.effects,
                    complexity: data.nodes[0].data.complexity
                }, null, 2)
            );
        }
        // Filter and log context edges
        const contextEdges = data.edges.filter(e => (e.data as any)?.isContext);
        console.log('Context Edges:', JSON.stringify(contextEdges, null, 2));
        
        console.log(JSON.stringify(data, null, 2));
    } catch (e) {
        console.error(e);
    }
}

main();
