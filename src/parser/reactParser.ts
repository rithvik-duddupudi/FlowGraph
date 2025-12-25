import * as fs from 'fs';
import * as path from 'path';
import glob from 'glob';
import { promisify } from 'util';
import * as parser from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';

const globPromise = promisify(glob);

export interface ComponentInfo {
    name: string;
    path: any; // Babel NodePath
    props: Set<string>;
    state: Set<string>;
    effects: Set<string>;
    contextUsage: Map<string, string>; // ContextName -> UsageType (Consumer, useContext)
    line: number;
}

interface PropData {
    value: string;
    isPerfRisk?: boolean;
}

export interface GraphNode {
  id: string;
  data: { 
      label: string;
      props: string[];
      state: string[];
      provides?: string[];
      consumes?: string[];
      effects?: string[];
      complexity: number;
      filePath: string;
      line: number;
  };
  position: { x: number; y: number };
  type?: string; 
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type?: string;
  data?: {
      propsPassed: Record<string, any>; // propName -> sourceVarOrValues
  };
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// Simple simplified parser
export async function parseReactProject(rootPath: string): Promise<GraphData> {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const componentMap = new Map<string, string>(); // ComponentName -> FilePath
  const contextDefinitions = new Map<string, string>(); // ContextName -> FilePath (where createContext is called)
  const providerMap = new Map<string, string>(); // ComponentName -> ContextName (if it renders a provider)

  
  // 1. Find all React files
  // Using simple recursive pattern and filtering manually to avoid brace expansion issues
  const pattern = path.join(rootPath, 'src/**/*');
  const allFiles = await globPromise(pattern, { ignore: '**/node_modules/**' });
  const files = allFiles.filter(f => /\.(tsx|jsx|js|ts)$/.test(f));
  
  // console.log(`Parser found ${files.length} files:`, files.map(f => path.basename(f)));
  
  let x = 0;
  let y = 0;

  // Pass 1: Identify Components, State, and Props (Incoming)
  for (const file of files) {
    // console.log('Parsing:', file);
    const content = fs.readFileSync(file, 'utf-8');
    try {
      const ast = parser.parse(content, {
        sourceType: 'module',
        plugins: ['jsx', 'typescript', 'classProperties', 'decorators-legacy']
      });

      traverse(ast, {
          // Identify Context Definitions: export const MyContext = createContext(...);
          VariableDeclarator(path) {
              if (path.node.id.type === 'Identifier') {
                  const varName = path.node.id.name;
                  if (path.node.init && path.node.init.type === 'CallExpression') {
                      if (path.node.init.callee.type === 'Identifier' && path.node.init.callee.name === 'createContext') {
                          contextDefinitions.set(varName, file);
                      }
                  }
              }
          }
      });

      traverse(ast, {
        // Function Components
        FunctionDeclaration(path) {
          if (path.node.id && /^[A-Z]/.test(path.node.id.name)) {
             processComponent(path, file, nodes, componentMap, x, y);
             x += 250; if (x > 1000) { x = 0; y += 150; }
          }
        },
        VariableDeclarator(path) {
            if (path.node.id.type === 'Identifier' && /^[A-Z]/.test(path.node.id.name)) {
                if (path.node.init && (path.node.init.type === 'ArrowFunctionExpression' || path.node.init.type === 'FunctionExpression')) {
                    // Need to wrap the init in a way that processComponent can handle, or just extract logic
                    // Let's refactor processComponent to take the Function node, not the declaration path
                    const name = path.node.id.name;
                    processComponentNode(name, path, file, nodes, componentMap, x, y);
                    x += 250; if (x > 1000) { x = 0; y += 150; }
                }
            }
        },
        // Class components - skipping detailed state/prop analysis for now to keep MVP focused on Hooks
        ClassDeclaration(path) {
           if (path.node.id && /^[A-Z]/.test(path.node.id.name)) {
                const name = path.node.id.name;
                if (!componentMap.has(name)) {
                    componentMap.set(name, file);
                    nodes.push({
                        id: name,
                        data: { 
                            label: name, 
                            props: [], 
                            state: [], 
                            effects: [],
                            complexity: 0,
                            filePath: file,
                            line: path.node.loc ? path.node.loc.start.line : 0
                        },
                        position: { x, y },
                        type: 'custom' // Use custom node
                    });
                     x += 250; if (x > 1000) { x = 0; y += 150; }
                }
           }
        }
      });
      
    } catch(e) {
      console.warn(`Failed to parse file ${file}:`, e);
    }
  }

  // Second pass: Find usage (edges)
  // This is tricky without resolving imports. 
  // Naive approach: If a JSX tag matches a known component name, assume it's that component.
  
  // Pass 2: Identify Edges and Data Passing
  for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      try {
        const ast = parser.parse(content, {
          sourceType: 'module',
          plugins: ['jsx', 'typescript', 'classProperties', 'decorators-legacy']
        });
        
        let currentComponent: string | null = null;

        traverse(ast, {
            FunctionDeclaration(path) {
                if (path.node.id && /^[A-Z]/.test(path.node.id.name)) {
                    currentComponent = path.node.id.name;
                }
            },
            VariableDeclarator(path) {
                if (path.node.id.type === 'Identifier' && /^[A-Z]/.test(path.node.id.name)) {
                    if (path.node.init && (path.node.init.type === 'ArrowFunctionExpression' || path.node.init.type === 'FunctionExpression')) {
                         currentComponent = path.node.id.name;
                    }
                }
            },
             ClassDeclaration(path) {
                 if (path.node.id && /^[A-Z]/.test(path.node.id.name)) {
                      currentComponent = path.node.id.name;
                 }
             },

            JSXOpeningElement(path) {
                if (path.node.name.type === 'JSXIdentifier') {
                    const childName = path.node.name.name;
                    
                    if (currentComponent && componentMap.has(childName) && childName !== currentComponent) {
                         const propsPassed: Record<string, PropData> = {};

                         path.node.attributes.forEach(attr => {
                             if (attr.type === 'JSXAttribute' && attr.name.type === 'JSXIdentifier') {
                                 const propName = attr.name.name;
                                 let propValue: string = 'true'; // default for boolean props
                                 let isPerfRisk: boolean = false;

                                 if (attr.value) {
                                     if (attr.value.type === 'StringLiteral') {
                                         propValue = attr.value.value;
                                     } else if (attr.value.type === 'JSXExpressionContainer') {
                                         // Check for performance risks (Inline Objects/Arrays/Functions)
                                         const exprType = attr.value.expression.type;
                                         if (['ObjectExpression', 'ArrayExpression', 'ArrowFunctionExpression', 'FunctionExpression'].includes(exprType)) {
                                             isPerfRisk = true;
                                         }

                                         // Simple extraction
                                         if (attr.value.expression.type === 'Identifier') {
                                             propValue = attr.value.expression.name;
                                         } else if (attr.value.expression.type === 'MemberExpression') {
                                            // e.g. props.something or state.something - handling simple cases
                                             propValue = 'expression'; 
                                         } else {
                                             propValue = 'EXPRESSION'; // Generic for other complex expressions
                                         }
                                     }
                                 }
                                 propsPassed[propName] = { value: propValue, isPerfRisk };
                             }
                         });

                         const edgeId = `${currentComponent}-${childName}`;
                         // If edge exists, merge data? For MVP, just overwrite or ignore if exists.
                         // ReactFlow allows multiple edges if IDs differ. Here we want one edge per pair.
                         // But we want to capture ALL props passed.
                         
                         const existingEdge = edges.find(e => e.id === edgeId);
                         if (existingEdge) {
                             existingEdge.data = {
                                 propsPassed: { ...existingEdge.data?.propsPassed, ...propsPassed }
                             };
                         } else {
                             edges.push({
                                 id: edgeId,
                                 source: currentComponent,
                                 target: childName,
                                 type: 'smoothstep',
                                 data: { propsPassed }
                             });
                         }
                    }
                }
            }
        });

      } catch (e) {
         // ignore
      }
  }

  // Pass 3: Context Edges (Virtual)
  // For Real Project: We need to know which Provider wraps which Consumer in the TREE.
  // MVP Shortcut: If Component A provides 'Ctx' and Component B consumes 'Ctx', draw an edge.
  // This is technically wrong if there are multiple providers of same type, but works for simple apps.
  nodes.forEach(providerNode => {
      if (providerNode.data.provides && providerNode.data.provides.length > 0) {
          providerNode.data.provides.forEach(ctxName => {
              nodes.forEach(consumerNode => {
                  const consumesContext = consumerNode.data.consumes && consumerNode.data.consumes.includes(ctxName);
                  const consumesViaHook = consumerNode.data.effects && consumerNode.data.effects.some(effect => {
                      // Heuristic: useAuth -> AuthContext
                      const hookCore = effect.replace(/^use/, '');
                      return ctxName === `${hookCore}Context` || ctxName === hookCore;
                  });

                  if (consumesContext || consumesViaHook) {
                        // Found a match
                        edges.push({
                            id: `${providerNode.id}-${consumerNode.id}-context`,
                            source: providerNode.id,
                            target: consumerNode.id,
                            type: 'default', // standard edge, handled by styling or type
                            data: { propsPassed: { context: ctxName } } // Hack to reuse existing structure or use new type
                        });
                        // Mark edge as special type if needed by Webview logic
                        const edgeIndex = edges.length - 1;
                        edges[edgeIndex].type = 'default'; 
                        edges[edgeIndex].data = { ...edges[edgeIndex].data, isContext: true, contextName: ctxName } as any;
                  }
              });
          });
      }
  });

  return { nodes, edges };
}

// Helper to replace the extracted function to fix the traverse issue
function processComponent(path: any, file: string, nodes: GraphNode[], componentMap: Map<string, string>, x: number, y: number) {
     const name = path.node.id ? path.node.id.name : 'Unknown';
     if (!componentMap.has(name)) {
        componentMap.set(name, file);

        const stateVariables: string[] = [];
        const propsVariables: string[] = [];

        // 1. Props
        const fnNode = path.node;
        if (fnNode.params && fnNode.params.length > 0) {
            const firstParam = fnNode.params[0];
            if (firstParam.type === 'Identifier') {
                propsVariables.push('props');
            } else if (firstParam.type === 'ObjectPattern') {
                 firstParam.properties.forEach((prop: any) => {
                    if (prop.type === 'ObjectProperty' && prop.key.type === 'Identifier') {
                        propsVariables.push(prop.key.name);
                    }
                });
            }
        }

        // 2. State (useState)
        path.traverse({
            CallExpression(innerPath: any) {
                const callee = innerPath.node.callee;
                const isUseState = (callee.type === 'Identifier' && callee.name === 'useState') ||
                                   (callee.type === 'MemberExpression' && callee.object.name === 'React' && callee.property.name === 'useState');

                if (isUseState) {
                    // const [count, setCount] = useState(0);
                    if (innerPath.parent.type === 'VariableDeclarator' && innerPath.parent.id.type === 'ArrayPattern') {
                        const firstEl = innerPath.parent.id.elements[0];
                        if (firstEl && firstEl.type === 'Identifier') {
                            stateVariables.push(firstEl.name);
                        }
                    }
                }
            }
        });

        // 3. Context & Effects
        const provides: string[] = [];
        const consumes: string[] = [];
        const effects: string[] = [];

        path.traverse({
            CallExpression(innerPath: any) {
                 const callee = innerPath.node.callee;
                 let name = '';

                 if (callee.type === 'Identifier') {
                    name = callee.name;
                 } else if (callee.type === 'MemberExpression' && callee.object.name === 'React') {
                    name = callee.property.name;
                 }

                 if (name) {
                    // Side Effects & Hooks
                    if (name.startsWith('use') && name !== 'useState' && name !== 'useContext') {
                        effects.push(name);
                    }
                    // Context
                    if (name === 'useContext') {
                        if (innerPath.node.arguments.length > 0 && innerPath.node.arguments[0].type === 'Identifier') {
                            consumes.push(innerPath.node.arguments[0].name);
                        }
                    }
                 }
            },
            JSXOpeningElement(innerPath: any) {
                // <MyContext.Provider ...>
                 if (innerPath.node.name.type === 'JSXMemberExpression') {
                     if (innerPath.node.name.property.name === 'Provider' && innerPath.node.name.object.type === 'JSXIdentifier') {
                         provides.push(innerPath.node.name.object.name);
                     }
                 }
            }
        });

// 4. Logic Density (Ternaries & Early Returns)
        let logicDensity = 0;
        let returns = 0;
        path.traverse({
            ReturnStatement() { returns++; },
            ConditionalExpression() { logicDensity++; }
        });
        if (returns > 1) logicDensity += (returns - 1);


        // Calculate Components
        const P = propsVariables.length;
        
        let logicH = stateVariables.length; // starts with useState count
        let logicC = consumes.length; // starts with useContext count
        
        effects.forEach(hookName => {
            if (['useSelector', 'useQuery', 'useMutation', 'useSubscription'].some(n => hookName.includes(n))) {
                logicC++;
            } else {
                logicH++; 
            }
        });

        // Formula: CCS = P + (2 * H) + (3 * C) + L
        const complexity = P + (2 * logicH) + (3 * logicC) + logicDensity;

        nodes.push({
            id: name,
            data: { 
                label: name, 
                props: propsVariables, 
                state: stateVariables,
                provides,
                consumes,
                effects,
                complexity,
                filePath: file,
                line: path.node.loc ? path.node.loc.start.line : 0
            },
            position: { x, y },
            type: 'custom'
        });
     }
}

// We need to handle arrow functions too which are VariableDeclarators. 
// They have a `path` too.
function processComponentNode(name: string, path: any, file: string, nodes: GraphNode[], componentMap: Map<string, string>, x: number, y: number) {
     if (!componentMap.has(name)) {
        componentMap.set(name, file);

        const stateVariables: string[] = [];
        const propsVariables: string[] = [];
        
        const fnNode = path.node.init; // The ArrowFunction or FunctionExpression

        // 1. Props
        if (fnNode.params && fnNode.params.length > 0) {
            const firstParam = fnNode.params[0];
            if (firstParam.type === 'Identifier') {
                propsVariables.push('props');
            } else if (firstParam.type === 'ObjectPattern') {
                 firstParam.properties.forEach((prop: any) => {
                    if (prop.type === 'ObjectProperty' && prop.key.type === 'Identifier') {
                        propsVariables.push(prop.key.name);
                    }
                });
            }
        }

        // 2. State
        // Inner traversal from the VariableDeclarator path
        path.traverse({
            CallExpression(innerPath: any) {
                const callee = innerPath.node.callee;
                const isUseState = (callee.type === 'Identifier' && callee.name === 'useState') ||
                                   (callee.type === 'MemberExpression' && callee.object.name === 'React' && callee.property.name === 'useState');

                if (isUseState) {
                    if (innerPath.parent.type === 'VariableDeclarator' && innerPath.parent.id.type === 'ArrayPattern') {
                         const firstEl = innerPath.parent.id.elements[0];
                         if (firstEl && firstEl.type === 'Identifier') {
                             stateVariables.push(firstEl.name);
                         }
                    }
                }
            }
        });

        // 3. Context & Effects
        const provides: string[] = [];
        const consumes: string[] = [];
        const effects: string[] = [];

        path.traverse({
            CallExpression(innerPath: any) {
                 const callee = innerPath.node.callee;
                 let name = '';

                 if (callee.type === 'Identifier') {
                    name = callee.name;
                 } else if (callee.type === 'MemberExpression' && callee.object.name === 'React') {
                    name = callee.property.name;
                 }

                 if (name) {
                    // Side Effects & Hooks
                    if (name.startsWith('use') && name !== 'useState' && name !== 'useContext') {
                        effects.push(name);
                    }

                    if (name === 'useContext') {
                        if (innerPath.node.arguments.length > 0 && innerPath.node.arguments[0].type === 'Identifier') {
                            consumes.push(innerPath.node.arguments[0].name);
                        }
                    }
                 }
            },
            JSXOpeningElement(innerPath: any) {
                 if (innerPath.node.name.type === 'JSXMemberExpression') {
                     if (innerPath.node.name.property.name === 'Provider' && innerPath.node.name.object.type === 'JSXIdentifier') {
                         provides.push(innerPath.node.name.object.name);
                     }
                 }
            }
        });

// 4. Logic Density (Ternaries & Early Returns)
        let logicDensity = 0;
        path.traverse({
            ConditionalExpression() {
                logicDensity++;
            },
            ReturnStatement(innerPath: any) {
                // Heuristic: If return is inside an IfStatement, it's an early return.
                // Or simply count all returns - 1? 
                // Let's count returns that are NOT the last statement of the block? 
                // Simpler: Count all ReturnStatements. If > 1, add (count - 1) to logic density.
            }
        });

        // Better Logic Density: Count IfStatements + ConditionalExpressions?
        // User said: "conditional return statements (early returns) or complex ternaries"
        
        let returns = 0;
        path.traverse({
            ReturnStatement() { returns++; },
            ConditionalExpression() { logicDensity++; }
        });
        if (returns > 1) logicDensity += (returns - 1);


        // Calculate Components
        const P = propsVariables.length;
        const H = stateVariables.length + effects.length; // State + Other Hooks (excluding connections)
        
        // Refine H vs C:
        // C = Connections (useContext, Redux useSelector, Apollo useQuery)
        // H = Hooks (useState, useMemo, useCallback, custom hooks that aren't connections)
        
        // We need to split 'effects' (which currently captured all use*) into H and C.
        // And traverse specifically for useMemo/useCallback which were ignored before?
        
        // Rerun traversal for better categorization?
        // Let's rely on 'effects' array but split it.
        
        let logicH = stateVariables.length; // starts with useState count
        let logicC = consumes.length; // starts with useContext count
        
        effects.forEach(hookName => {
            if (['useSelector', 'useQuery', 'useMutation', 'useSubscription'].some(n => hookName.includes(n))) {
                logicC++;
            } else {
                logicH++; // useMemo, useCallback, useEffect, custom hooks
            }
        });

        // Formula: CCS = P + (2 * H) + (3 * C) + L
        const complexity = P + (2 * logicH) + (3 * logicC) + logicDensity;

        nodes.push({
            id: name,
            data: { 
                label: name, 
                props: propsVariables, 
                state: stateVariables,
                provides,
                consumes,
                effects,
                complexity,
                filePath: file,
                line: path.node.loc ? path.node.loc.start.line : 0
            },
            position: { x, y },
            type: 'custom'
        });
     }
}
