import React, { useEffect, useState, useCallback, useMemo } from 'react';
import ReactFlow, { 
    Node, 
    Edge, 
    Background, 
    Controls,
    MiniMap,
    useNodesState,
    useEdgesState,
    ReactFlowProvider
} from 'reactflow';
import 'reactflow/dist/style.css';
import CustomNode from './CustomNode';

// VS Code API
const vscode = (window as any).acquireVsCodeApi ? (window as any).acquireVsCodeApi() : null;

const nodeTypes = {
  custom: CustomNode,
};

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [rfInstance, setRfInstance] = useState<any>(null); // ReactFlow Instance
  
  // Highlight state: currently selected variable source
  const [highlightCtx, setHighlightCtx] = useState<{ nodeId: string, type: 'prop'|'state', name: string } | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<string[]>([]);
  const [currentMatchIndex, setCurrentMatchIndex] = useState(-1);

  // Filtering state
  const [directories, setDirectories] = useState<string[]>([]);
  const [filterState, setFilterState] = useState<Record<string, boolean>>({});
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
        const message = event.data;
        switch (message.command) {
            case 'graphData': {
                const newNodes: Node[] = message.data.nodes;
                setNodes(newNodes);
                setEdges(message.data.edges);

                // Extract directories
                const dirs = new Set<string>();
                newNodes.forEach(n => {
                    if (n.data.filePath) {
                        const match = n.data.filePath.match(/src\/(.*)\/[^/]+$/);
                        if (match) {
                            dirs.add(match[1]); 
                        } else {
                            dirs.add('root');
                        }
                    }
                });
                const sortedDirs = Array.from(dirs).sort();
                setDirectories(sortedDirs);
                // Default select all
                const initialFilter: Record<string, boolean> = {};
                sortedDirs.forEach(d => initialFilter[d] = true);
                setFilterState(initialFilter);
                break;
            }
            case 'updateGraph': {
                const { nodes: newNodes, edges: newEdges } = message.data;
                // Skipping layout for now as getLayoutedElements is missing
                setNodes(newNodes);
                setEdges(newEdges);
                break;
            }
            case 'activeEditorChanged': {
                const { filePath } = message.data;
                const matchingNode = nodes.find(n => n.data.filePath === filePath);
                if (matchingNode && rfInstance) {
                    rfInstance.setCenter(matchingNode.position.x, matchingNode.position.y, { zoom: 1.2, duration: 800 });
                    // Hacky highlight
                    setHighlightCtx({ nodeId: matchingNode.id, type: 'prop', name: 'SYNC' });
                    setTimeout(() => setHighlightCtx(null), 2000);
                }
                break;
            }
            case 'gitData': {
                setGitStatus(message.data);
                break;
            }
        }
    };

    const handleVarClick = (e: any) => {
        const { nodeId, type, name } = e.detail;
        console.log('Clicked:', nodeId, type, name);
        // Toggle if same clicked
        setHighlightCtx(prev => (prev && prev.nodeId === nodeId && prev.name === name) ? null : { nodeId, type, name });
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('visualState:varClick', handleVarClick);

    if (vscode) {
        vscode.postMessage({ command: 'requestGraphData' });
    }

    return () => {
        window.removeEventListener('message', handleMessage);
        window.removeEventListener('visualState:varClick', handleVarClick);
    };
  }, [setNodes, setEdges]);
  
  // Update matches when query changes
  useEffect(() => {
    if (!searchQuery.trim()) {
        setSearchMatches([]);
        setCurrentMatchIndex(-1);
        return;
    }
    const matches = nodes
        .filter(n => n.data.label.toLowerCase().includes(searchQuery.toLowerCase()))
        .map(n => n.id);
    
    setSearchMatches(matches);
    setCurrentMatchIndex(matches.length > 0 ? 0 : -1);

    // Initial jump to first match
    if (matches.length > 0 && rfInstance) {
        const node = nodes.find(n => n.id === matches[0]);
        if (node) {
            rfInstance.fitView({ nodes: [{id: node.id}], duration: 800, padding: 2 });
        }
    }

  }, [searchQuery, nodes, rfInstance]);

  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && searchMatches.length > 0) {
          const nextIndex = (currentMatchIndex + 1) % searchMatches.length;
          setCurrentMatchIndex(nextIndex);
          const nodeId = searchMatches[nextIndex];
          
          if (rfInstance) {
              rfInstance.fitView({ nodes: [{id: nodeId}], duration: 800, padding: 2 });
          }
      }
  };

  const toggleFilter = (dir: string) => {
      setFilterState(prev => ({ ...prev, [dir]: !prev[dir] }));
  };

  const toggleAllFilters = (enable: boolean) => {
      const newState: Record<string, boolean> = {};
      directories.forEach(d => newState[d] = enable);
      setFilterState(newState);
  };

  // Heatmap state
  const [isHeatmapEnabled, setIsHeatmapEnabled] = useState(false);
  const [drillEdges, setDrillEdges] = useState<Set<string>>(new Set());

  // Git state
  const [isGitModeEnabled, setIsGitModeEnabled] = useState(false);
  const [gitStatus, setGitStatus] = useState<Record<string, string>>({}); // filePath -> status 'M', 'A', '??'
  const [impactedNodes, setImpactedNodes] = useState<Set<string>>(new Set());

  // Zombie state
  const [isZombieModeEnabled, setIsZombieModeEnabled] = useState(false);
  const [zombieNodes, setZombieNodes] = useState<Set<string>>(new Set());

  // Circular state
  const [isCircularModeEnabled, setIsCircularModeEnabled] = useState(false);
  const [circularNodes, setCircularNodes] = useState<Set<string>>(new Set());
  const [circularEdges, setCircularEdges] = useState<Set<string>>(new Set());

  // Perf state
  const [isPerfModeEnabled, setIsPerfModeEnabled] = useState(false);
  const [perfEdges, setPerfEdges] = useState<Set<string>>(new Set());

  // Compute Perf Risks
  useEffect(() => {
    if (!isPerfModeEnabled) {
        setPerfEdges(new Set());
        return;
    }

    const risks = new Set<string>();
    edges.forEach(e => {
        if (e.data && e.data.propsPassed) {
             Object.values(e.data.propsPassed).forEach((propData: any) => {
                 // Check if propData is an object with isPerfRisk (new structure) or just string
                 if (typeof propData === 'object' && propData.isPerfRisk) {
                     risks.add(e.id);
                 }
             });
        }
    });

    setPerfEdges(risks);
  }, [edges, isPerfModeEnabled]);

  // Focus state
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);

  // Request Git Data
  useEffect(() => {
      if (isGitModeEnabled && vscode) {
        vscode.postMessage({ command: 'requestGitData' });
      }
  }, [isGitModeEnabled]);

  // Compute Git Impact
  useEffect(() => {
      if (!isGitModeEnabled || Object.keys(gitStatus).length === 0) {
          setImpactedNodes(new Set());
          return;
      }
      
      const modifiedNodeIds = new Set<string>();
      
      // 1. Identify modified nodes based on file path
      nodes.forEach(n => {
          if (n.data.filePath && gitStatus[n.data.filePath]) {
              modifiedNodeIds.add(n.id);
          }
      });

      // 2. Propagation: Find all nodes that depend on modified nodes
      // - If A renders B (A->B), and B changes, A is impacted. (Reverse Edge)
      // - If A provides to B (A->B context), and A changes, B is impacted. (Forward Edge)
      
      const impacted = new Set<string>();
      const queue = Array.from(modifiedNodeIds);
      
      while(queue.length > 0) {
          const curr = queue.shift()!;
          
          edges.forEach(e => {
              const isContext = (e.data as any)?.isContext;
              
              let impactedNeighbor = null;
              
              if (isContext) {
                  // Forward propagation for Context (Provider -> Consumer)
                  if (e.source === curr) impactedNeighbor = e.target;
              } else {
                  // Reverse propagation for Render (Child -> Parent)
                  if (e.target === curr) impactedNeighbor = e.source;
              }

              if (impactedNeighbor && !impacted.has(impactedNeighbor) && !modifiedNodeIds.has(impactedNeighbor)) {
                  impacted.add(impactedNeighbor);
                  queue.push(impactedNeighbor);
              }
          });
      }
      setImpactedNodes(impacted);

  }, [nodes, edges, gitStatus, isGitModeEnabled]);

  // Compute Zombie Nodes
  useEffect(() => {
    if (!isZombieModeEnabled) {
        setZombieNodes(new Set());
        return;
    }

    const incomingCounts = new Map<string, number>();
    nodes.forEach(n => incomingCounts.set(n.id, 0));
    edges.forEach(e => {
        if (incomingCounts.has(e.target)) {
            incomingCounts.set(e.target, incomingCounts.get(e.target)! + 1);
        }
    });

    const zombies = new Set<string>();
    nodes.forEach(n => {
        // App is usually the root, so it has 0 incoming but isn't a zombie.
        // Also exclude context providers if they are at the top level? 
        // For now, heuristic: If id is 'App' or 'Main' or incoming > 0, safe.
        // Better: Check if it's exported? 
        if (n.id !== 'App' && incomingCounts.get(n.id) === 0) {
            zombies.add(n.id);
        }
    });
    setZombieNodes(zombies);

  }, [nodes, edges, isZombieModeEnabled]);

  // Compute Circular Dependencies
  useEffect(() => {
    if (!isCircularModeEnabled) {
        setCircularNodes(new Set());
        setCircularEdges(new Set());
        return;
    }

    const detectedCycles = new Set<string>(); // nodes
    const detectedCycleEdges = new Set<string>(); // edges

    const visited = new Set<string>();
    const recursionStack = new Set<string>();
    const edgeStack: string[] = []; // To track edges in current path
    const nodeStack: string[] = [];

    // DFS
    function detectCycle(nodeId: string) {
        visited.add(nodeId);
        recursionStack.add(nodeId);
        nodeStack.push(nodeId);

        // Find outgoing edges
        const outgoing = edges.filter(e => e.source === nodeId);
        
        outgoing.forEach(edge => {
            const neighbor = edge.target;
            if (!visited.has(neighbor)) {
                edgeStack.push(edge.id);
                detectCycle(neighbor);
                edgeStack.pop();
            } else if (recursionStack.has(neighbor)) {
                // Cycle Found!
                // Add all nodes in current stack from neighbor to current
                const cycleStartIndex = nodeStack.indexOf(neighbor);
                if (cycleStartIndex !== -1) {
                    for (let i = cycleStartIndex; i < nodeStack.length; i++) {
                        detectedCycles.add(nodeStack[i]);
                    }
                    // Add current edge
                    detectedCycleEdges.add(edge.id); 
                    // Add edges in path? This is tricky with simple edgeStack.
                    // Simplified: Just mark nodes involved. 
                    // Edges: Filter edges where both Source and Target are in detectedCycles?
                }
            }
        });

        recursionStack.delete(nodeId);
        nodeStack.pop();
    }

    nodes.forEach(node => {
        if (!visited.has(node.id)) {
            detectCycle(node.id);
        }
    });

    // Refined Edge marking: any edge connecting two cycle nodes is part of the cycle (roughly)
    // or strictly edges on the back-edge path.
    // For MVP: Mark edges where Source AND Target are in `detectedCycles`.
    edges.forEach(e => {
        if (detectedCycles.has(e.source) && detectedCycles.has(e.target)) {
            detectedCycleEdges.add(e.id);
        }
    });

    setCircularNodes(detectedCycles);
    setCircularEdges(detectedCycleEdges);

  }, [nodes, edges, isCircularModeEnabled]);


  // Compute Prop Drills when nodes/edges change
  useEffect(() => {
      if (!isHeatmapEnabled) {
          setDrillEdges(new Set());
          return;
      }

      // 1. Build Adjacency Map: NodeId -> { propName: [EdgeId, TargetNodeId] }
      // We need to trace: A -(prop:user)-> B -(prop:user)-> C
      const outgoingMap = new Map<string, Map<string, Array<{edgeId: string, target: string}>>>();

      edges.forEach(e => {
          if (!e.data || !e.data.propsPassed) return;
          if ((e.data as any).isContext) return; // Skip context edges

          if (!outgoingMap.has(e.source)) outgoingMap.set(e.source, new Map());
          const nodeOut = outgoingMap.get(e.source)!;

          Object.keys(e.data.propsPassed).forEach(propName => {
               if (!nodeOut.has(propName)) nodeOut.set(propName, []);
               nodeOut.get(propName)!.push({ edgeId: e.id, target: e.target });
          });
      });

      const detectedDrillEdges = new Set<string>();

      // 2. DFS for each node and prop
      // Path: list of edgeIds
      function trace(nodeId: string, propName: string, currentPath: string[]) {
          const out = outgoingMap.get(nodeId);
          if (!out || !out.has(propName)) {
              // End of chain
              if (currentPath.length >= 2) { // 2 hops means A->B->C (depth 2 edges involved)
                  currentPath.forEach(id => detectedDrillEdges.add(id));
              }
              return;
          }

          const steps = out.get(propName)!;
          // Simple cycle detection: check if edgeId or target already in path? 
          // React trees form DAGs mostly, but recursive components exist.
          // We limit depth to avoid infinite loops.
          if (currentPath.length > 10) return;

          steps.forEach(step => {
              trace(step.target, propName, [...currentPath, step.edgeId]);
          });
      }

      // Start trace from every node that *originates* a prop (or receives it from non-prop source e.g. state)
      // Actually, simplest is to just start from Root and trace everything.
      // But we don't know root easily.
      // Heuristic: Just run trace on EVERY node/prop combination in the map.
      // Optimization: Memoization? For N=50 nodes, brute force is fine.
      
      outgoingMap.forEach((propMap, sourceNode) => {
          propMap.forEach((destinations, propName) => {
             // We start a trace here ONLY if this node didn't receive this prop from elsewhere?
             // No, simpler: Just trace everything. If it's a sub-path of another trace, that's fine, result is same set.
             destinations.forEach(step => {
                 trace(step.target, propName, [step.edgeId]);
             });
          });
      });

      setDrillEdges(detectedDrillEdges);

  }, [nodes, edges, isHeatmapEnabled]);

  // Compute visual state (dimming/highlighting) based on highlightCtx AND Filtering AND Heatmap AND Git AND Zombie AND Circular
  const { visibleNodes, visibleEdges } = useMemo(() => {
    
    // 1. apply directory filter (Visibility)
    const filteredNodes = nodes.filter(n => {
        let dir = 'root';
        if (n.data.filePath) {
            const match = n.data.filePath.match(/src\/(.*)\/[^/]+$/);
            if (match) dir = match[1];
        }
        return filterState[dir] !== false; 
    });
    
    const filteredNodeIds = new Set(filteredNodes.map(n => n.id));
    const filteredEdges = edges.filter(e => filteredNodeIds.has(e.source) && filteredNodeIds.has(e.target));


    // 2. apply Highlight/Search/Heatmap/Git/Zombie/Circular (Visual State)
    let relevantNodeIds = new Set<string>();
    let relevantEdgeIds = new Set<string>();
    let isFiltering = false;

    if (focusNodeId) {
        isFiltering = true;
        relevantNodeIds.add(focusNodeId);
        filteredEdges.forEach(e => {
            if (e.source === focusNodeId) {
                relevantNodeIds.add(e.target);
                relevantEdgeIds.add(e.id);
            }
            if (e.target === focusNodeId) {
                relevantNodeIds.add(e.source);
                relevantEdgeIds.add(e.id);
            }
        });
    }
    else if (isPerfModeEnabled) {
        isFiltering = true;
        perfEdges.forEach(id => {
            if (filteredEdges.find(e => e.id === id)) relevantEdgeIds.add(id);
        });
        filteredEdges.forEach(e => {
            if (perfEdges.has(e.id)) {
                relevantNodeIds.add(e.source);
                relevantNodeIds.add(e.target);
            }
        });
    }
    else if (isCircularModeEnabled) {
        isFiltering = true;
        circularNodes.forEach(id => {
            if (filteredNodeIds.has(id)) relevantNodeIds.add(id);
        });
        circularEdges.forEach(id => {
             // ensure edge exists in filtered
             if (filteredEdges.find(e => e.id === id)) relevantEdgeIds.add(id);
        });
    }
    else if (isZombieModeEnabled) {
        isFiltering = true;
        zombieNodes.forEach(id => {
             if (filteredNodeIds.has(id)) relevantNodeIds.add(id);
        });
    }
    else if (isGitModeEnabled) {
        // No strict filtering (dimming), but we color nodes
        // Maybe dim nodes that are NOT impacted/modified?
        // Let's dim "safe" nodes to make impact pop.
        isFiltering = true;
        filteredNodes.forEach(n => {
            if (n.data.filePath && gitStatus[n.data.filePath]) relevantNodeIds.add(n.id);
        });
        impactedNodes.forEach(id => relevantNodeIds.add(id));
    }
    else if (isHeatmapEnabled) {
        isFiltering = true;
        // Relevant edges are drill edges
        drillEdges.forEach(id => {
            if (filteredEdges.find(e => e.id === id)) relevantEdgeIds.add(id);
        });
        // Relevant nodes are attached to drill edges
        filteredEdges.forEach(e => {
            if (drillEdges.has(e.id)) {
                relevantNodeIds.add(e.source);
                relevantNodeIds.add(e.target);
            }
        });
    }
    else if (highlightCtx) {
        isFiltering = true;
        relevantNodeIds.add(highlightCtx.nodeId);
        // ... (existing trace logic - copied for brevity, assumed unchanged in functionality but merged here)
        // Since we are replacing a block, I must include the text for highlightCtx block or it is lost?
        // Yes, I must provide the FULL logic or the tool will cut it out.
        // RE-INSERTING HIGHLIGHT LOGIC:
        if (highlightCtx.type === 'state') {
             const queue = [highlightCtx.nodeId];
             const trackedVars = new Map<string, string>(); trackedVars.set(highlightCtx.nodeId, highlightCtx.name);
             while(queue.length > 0) {
                 const curr = queue.shift()!; const currVar = trackedVars.get(curr)!;
                 filteredEdges.filter(e => e.source === curr).forEach(edge => {
                     if (edge.data && edge.data.propsPassed) {
                         Object.entries(edge.data.propsPassed).forEach(([propName, propVal]) => {
                             if (propVal === currVar) {
                                 relevantEdgeIds.add(edge.id); relevantNodeIds.add(edge.target);
                                 if (!trackedVars.has(edge.target)) { trackedVars.set(edge.target, propName); queue.push(edge.target); }
                             }
                         });
                     }
                 });
             }
        } else if (highlightCtx.type === 'prop') {
             const queue = [highlightCtx.nodeId];
             const trackedVars = new Map<string, string>(); trackedVars.set(highlightCtx.nodeId, highlightCtx.name);
             while(queue.length > 0) {
                const curr = queue.shift()!; const currProp = trackedVars.get(curr)!;
                filteredEdges.filter(e => e.target === curr).forEach(edge => {
                    if (edge.data && edge.data.propsPassed && edge.data.propsPassed[currProp]) {
                        relevantEdgeIds.add(edge.id); relevantNodeIds.add(edge.source);
                        const sourceVal = edge.data.propsPassed[currProp];
                        if (!trackedVars.has(edge.source)) { trackedVars.set(edge.source, sourceVal); queue.push(edge.source); }
                    }
                });
             }
        }
    } 
    else if (searchQuery.trim().length > 0) {
        isFiltering = true;
        searchMatches.filter(id => filteredNodeIds.has(id)).forEach(id => relevantNodeIds.add(id));
    }

    // Node Visuals
    const finalNodes = filteredNodes.map(n => {
        let style = undefined;
        let className = undefined;
        
        if (isCircularModeEnabled) {
            if (circularNodes.has(n.id)) {
                style = { border: '3px solid #ff00ff', boxShadow: '0 0 20px #ff00ff', animation: 'pulse 1s infinite' }; // Neon Pink
                className = 'circular-node';
            } else {
                style = { opacity: 0.1 };
            }
        }
        else if (isZombieModeEnabled) {
            if (zombieNodes.has(n.id)) {
                 style = { border: '2px dashed #95a5a6', background: '#34495e', opacity: 1, boxShadow: '0 0 10px #95a5a6' }; // Zombie Style
            } else {
                style = { opacity: 0.1 }; // Fade living code
            }
        }
        else if (isGitModeEnabled) {
             const status = n.data.filePath ? gitStatus[n.data.filePath] : null;
             if (status) {
                 if (status.includes('M')) style = { border: '2px solid #f1c40f', borderColor: '#f1c40f', boxShadow: '0 0 10px #f1c40f' }; // Modified (Yellow)
                 else if (status.includes('A') || status.includes('?')) style = { border: '2px solid #2ecc71', borderColor: '#2ecc71', boxShadow: '0 0 10px #2ecc71' }; // New (Green)
                 else if (status.includes('D')) style = { border: '2px solid #e74c3c', borderColor: '#e74c3c' }; // Deleted
             } else if (impactedNodes.has(n.id)) {
                 style = { border: '2px solid #9b59b6', borderColor: '#9b59b6', boxShadow: '0 0 15px #9b59b6', animation: 'pulse 2s infinite' }; // Impacted (Purple)
                 className = 'impacted-node';
             }
        }

        return {
            ...n,
            style: style ? { ...n.style, ...style } : n.style,
            className: className,
            data: {
                ...n.data,
                highlighted: relevantNodeIds.has(n.id) || (searchMatches.includes(n.id)),
                dimmed: isFiltering && !relevantNodeIds.has(n.id) && !isZombieModeEnabled && !isCircularModeEnabled,
                overrideColor: style ? (style as any).borderColor : undefined // Pass color to CustomNode
            }
        };
    });

        return {
        visibleNodes: finalNodes,
        visibleEdges: filteredEdges.filter(e => !focusNodeId || relevantEdgeIds.has(e.id)).map(e => {
            const isContext = (e.data as any)?.isContext;
            const relevant = relevantEdgeIds.has(e.id);
            let strokeColor = '#007fd4'; // Default Blue
            let strokeWidth = 1;
            let strokeDash = isContext ? '5,5' : '0';

            if (isContext) {
                 strokeColor = '#9b59b6'; // Purple (Context)
                 strokeWidth = 2;
            }
            
            if (isPerfModeEnabled && relevant) {
               strokeColor = '#e67e22'; // Orange
               strokeWidth = 3;
               strokeDash = '5,5';
            } else if (isCircularModeEnabled && relevant) {
                strokeColor = '#ff00ff'; // Neon Pink
                strokeWidth = 4;
            } else if (isHeatmapEnabled && relevant) {
                strokeColor = '#ff4d4d'; // Neon Red
                strokeWidth = 3;
            } else if (relevant || !isFiltering) {
                // Relevant logic specific overrides if needed, otherwise distinct from dimmed
                if (!isContext) strokeWidth = 2; 
            }
            
            if (isFiltering && !relevant) {
                strokeColor = '#b1b1b7'; // Grey for filtered out
                strokeWidth = 1;
            }

            let opacity = 1;
            if (focusNodeId) opacity = 1; 
            else if (isCircularModeEnabled) opacity = relevant ? 1 : 0.1;
            else if (isPerfModeEnabled) opacity = relevant ? 1 : 0.1;
            else if (isZombieModeEnabled) opacity = 0.1; 
            else if (relevant || (isFiltering && isContext && !isHeatmapEnabled)) opacity = 1;
            else if (isFiltering) opacity = 0.1;

            return {
            ...e,
            animated: relevant || isContext,
            style: { 
                stroke: strokeColor,
                strokeWidth: strokeWidth,
                strokeDasharray: strokeDash,
                opacity: opacity
            }
        }})
    };

  }, [nodes, edges, highlightCtx, searchQuery, searchMatches, filterState, isHeatmapEnabled, drillEdges, isGitModeEnabled, gitStatus, impactedNodes, isZombieModeEnabled, zombieNodes, isCircularModeEnabled, circularNodes, circularEdges, isPerfModeEnabled, perfEdges, focusNodeId]);

  // Tooltip state
  const [tooltip, setTooltip] = useState<{ content: React.ReactNode, x: number, y: number } | null>(null);

  const onNodeMouseEnter = useCallback((event: React.MouseEvent, node: Node) => {
      // Don't show tooltip if we are interacting (e.g. might block clicks), but focusing is click based.
      // We will add a clickable action in tooltip?
      // Actually standard tooltips hover dissapear when you move, so you can't click buttons inside them easily unless they persist.
      // Better: Double Click = Focus as requested? user said "Double-click a node to enter Focus Mode".
      // Let's implement Double Click = Focus.
      // But we used Double Click for "Open File".
      // Let's bind Shift + Double Click = Focus, or just swap them.
      // Or: "Double click to Focus, Shift+Double click to Open".
      
      setTooltip({
          content: (
              <div>
                  <strong>{node.data.label}</strong>
                  <br/>
                  <small>{node.data.filePath?.split('/').pop()}</small>
                  <br/>
                  Complexity: {node.data.complexity}
                  {node.data.complexity >= 5 && <span style={{color: '#e67e22'}}> ⚠️</span>}
              </div>
          ),
          x: event.clientX + 10,
          y: event.clientY + 10
      });
  }, []);

  const onNodeMouseLeave = useCallback(() => {
      setTooltip(null);
  }, []);

  const onEdgeMouseEnter = useCallback((event: React.MouseEvent, edge: Edge) => {
      let content = null;
      if (edge.data?.propsPassed) {
          content = (
              <div>
                  <strong>Props Passed:</strong>
                  <ul>
                      {Object.keys(edge.data.propsPassed).map(p => <li key={p}>{p}</li>)}
                  </ul>
              </div>
          );
      } else if ((edge.data as any)?.isContext) {
           content = <div><strong>Context Connection</strong></div>;
      } else {
          content = <div>Render Connection</div>;
      }

      setTooltip({
          content: content,
          x: event.clientX + 10,
          y: event.clientY + 10
      });
  }, []);

  const onEdgeMouseLeave = useCallback(() => {
       setTooltip(null);
  }, []);


  const onNodeDoubleClick = useCallback((event: React.MouseEvent, node: Node) => {
      if (event.shiftKey) {
          // Open File
          if (vscode && node.data.filePath) {
            vscode.postMessage({ 
                command: 'openFile', 
                data: { filePath: node.data.filePath, line: node.data.line } 
            });
         }
      } else {
         // Focus Mode
         setFocusNodeId(prev => prev === node.id ? null : node.id);
      }
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: '#1e1e1e', position: 'relative' }}>
      
      {/* Messages */}
      {focusNodeId && (
          <div style={{position: 'absolute', top: 60, left: '50%', transform: 'translateX(-50%)', zIndex: 10, background: '#e74c3c', padding: '5px 10px', borderRadius: '5px', color: 'white', cursor: 'pointer'}} onClick={() => setFocusNodeId(null)}>
              🎯 Focus Mode Active (Click to Exit)
          </div>
      )}

      {/* Search Bar */}
      <div className="search-container">
          <button 
                className={`heatmap-toggle ${isGitModeEnabled ? 'active-git' : ''}`}
                onClick={() => setIsGitModeEnabled(!isGitModeEnabled)}
                title="Toggle Git Impact"
                style={{ borderColor: isGitModeEnabled ? '#f1c40f' : '#f1c40f', color: isGitModeEnabled ? '#fff' : '#f1c40f' }}
            >
                Git Impact
            </button>
            <button 
                className={`heatmap-toggle ${isZombieModeEnabled ? 'active-zombie' : ''}`}
                onClick={() => setIsZombieModeEnabled(!isZombieModeEnabled)}
                title="Toggle Zombie Code Hunter"
                style={{ borderColor: isZombieModeEnabled ? '#95a5a6' : '#95a5a6', color: isZombieModeEnabled ? '#fff' : '#95a5a6' }}
            >
                Zombies
            </button>
            <button 
                className={`heatmap-toggle ${isCircularModeEnabled ? 'active-circular' : ''}`}
                onClick={() => setIsCircularModeEnabled(!isCircularModeEnabled)}
                title="Toggle Circular Dependency Detective"
                style={{ borderColor: isCircularModeEnabled ? '#ff00ff' : '#ff00ff', color: isCircularModeEnabled ? '#fff' : '#ff00ff' }}
            >
                Circular
            </button>
            <button 
                className={`heatmap-toggle ${isPerfModeEnabled ? 'active-perf' : ''}`}
                onClick={() => setIsPerfModeEnabled(!isPerfModeEnabled)}
                title="Toggle Performance Linter"
                style={{ borderColor: isPerfModeEnabled ? '#e67e22' : '#e67e22', color: isPerfModeEnabled ? '#fff' : '#e67e22' }}
            >
                Perf
            </button>
          <button 
                className={`heatmap-toggle ${isHeatmapEnabled ? 'active' : ''}`}
                onClick={() => setIsHeatmapEnabled(!isHeatmapEnabled)}
                title="Toggle Prop Drill Heatmap"
            >
                Heatmap
            </button>
          <input 
            type="text" 
            placeholder="Search components..." 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            className="search-input"
          />
          {searchMatches.length > 0 && (
              <span className="search-count">{currentMatchIndex + 1} / {searchMatches.length}</span>
          )}
      </div>

       {/* Filter Panel */}
       <div className={`filter-panel ${isFilterPanelOpen ? 'open' : ''}`}>
           <div className="filter-header" onClick={() => setIsFilterPanelOpen(!isFilterPanelOpen)}>
               <span>📁 Directories</span>
               <span>{isFilterPanelOpen ? '▼' : '▶'}</span>
           </div>
           {isFilterPanelOpen && (
               <div className="filter-content">
                   <div className="filter-actions">
                       <button onClick={() => toggleAllFilters(true)}>All</button>
                       <button onClick={() => toggleAllFilters(false)}>None</button>
                   </div>
                   {directories.map(dir => (
                       <label key={dir} className="filter-item">
                           <input 
                                type="checkbox" 
                                checked={filterState[dir] !== false} 
                                onChange={() => toggleFilter(dir)}
                            />
                           <span>{dir}</span>
                       </label>
                   ))}
               </div>
           )}
       </div>

      <ReactFlow
        nodes={visibleNodes}
        edges={visibleEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDoubleClick={onNodeDoubleClick}
        onPaneClick={() => setHighlightCtx(null)}
        onInit={setRfInstance}
        nodeTypes={nodeTypes}
        onNodeMouseEnter={onNodeMouseEnter}
        onNodeMouseLeave={onNodeMouseLeave}
        onEdgeMouseEnter={onEdgeMouseEnter}
        onEdgeMouseLeave={onEdgeMouseLeave}
        fitView
      >
        <Background />
        <Controls />
        <MiniMap />
      </ReactFlow>

      {/* Tooltip */}
      {tooltip && (
          <div style={{
              position: 'fixed',
              top: tooltip.y,
              left: tooltip.x,
              background: 'rgba(0, 0, 0, 0.8)',
              color: 'white',
              padding: '5px 10px',
              borderRadius: '5px',
              pointerEvents: 'none',
              zIndex: 1000,
              fontSize: '12px',
              maxWidth: '200px'
          }}>
              {tooltip.content}
          </div>
      )}

    </div>
  );
}
