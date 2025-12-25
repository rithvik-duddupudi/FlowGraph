
import React from 'react';

export const Card = ({ children, title }) => (
    <div className="card">
        <h3>{title}</h3>
        {children}
    </div>
);
