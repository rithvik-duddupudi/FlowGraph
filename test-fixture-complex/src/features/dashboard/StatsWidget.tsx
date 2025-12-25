
import React, { useMemo } from 'react';

export const StatsWidget = ({ data }) => {
    const processed = useMemo(() => {
        return data ? 'Processed' : 'Loading...';
    }, [data]);
    
    return <div>{processed}</div>;
};
