import React, { memo } from 'react';
import { Handle, Position, NodeProps } from 'reactflow';
import './CustomNode.css'; 

// Data passed from parser
interface CustomNodeData {
    label: string;
    props?: string[];
    state?: string[];
    highlighted?: boolean;
    dimmed?: boolean;
    complexity?: number;
    effects?: string[];
    overrideColor?: string;
}

const CustomNode = ({ data, isConnectable }: NodeProps<CustomNodeData>) => {
    
    const handleVariableClick = (type: 'prop' | 'state', name: string, e: React.MouseEvent) => {
        e.stopPropagation();
        const event = new CustomEvent('visualState:varClick', { 
            detail: { nodeId: data.label, type, name } 
        });
        window.dispatchEvent(event);
    };

    // Determine color based on complexity OR Visual State Override (Git Impact, Circular, etc)
    const complexity = data.complexity || 0;
    let borderColor = '#007fd4'; // Default Blue

    if (data.overrideColor) {
        borderColor = data.overrideColor;
    } else {
        if (complexity >= 26) borderColor = '#e74c3c'; // Red - Critical
        else if (complexity >= 16) borderColor = '#e67e22'; // Orange - Complex
        else if (complexity >= 8) borderColor = '#f1c40f'; // Yellow - Moderate
        else borderColor = '#2ecc71'; // Green - Simple
    }

    const style = {
        borderTop: `4px solid ${borderColor}`
    };

    return (
        <div 
            className={`custom-node ${data.highlighted ? 'highlighted' : ''} ${data.dimmed ? 'dimmed' : ''}`}
            style={style}
        >
             <Handle type="target" position={Position.Top} isConnectable={isConnectable} />
            
            <div className="node-header">
                <strong>{data.label}</strong>
                {complexity > 0 && <span className="complexity-badge" style={{ backgroundColor: borderColor }}>{complexity}</span>}
            </div>

            <div className="node-body">
                {data.state && data.state.length > 0 && (
                    <div className="node-section">
                        <div className="section-title">State</div>
                        {data.state.map(s => (
                            <div 
                                key={s} 
                                className="variable-item state-var"
                                onClick={(e) => handleVariableClick('state', s, e)}
                            >
                                {s}
                            </div>
                        ))}
                    </div>
                )}

                {data.props && data.props.length > 0 && (
                    <div className="node-section">
                        <div className="section-title">Props</div>
                        {data.props.map(p => (
                            <div 
                                key={p} 
                                className="variable-item prop-var"
                                onClick={(e) => handleVariableClick('prop', p, e)}
                            >
                                {p}
                            </div>
                        ))}
                    </div>
                )}

                {data.effects && data.effects.length > 0 && (
                    <div className="node-section">
                        <div className="section-title">Effects</div>
                        {data.effects.map(e => (
                            <div 
                                key={e} 
                                className="variable-item effect-var"
                            >
                                {e}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <Handle type="source" position={Position.Bottom} isConnectable={isConnectable} />
        </div>
    );
};

export default memo(CustomNode);
