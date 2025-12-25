
import React from 'react';
import { useTheme } from '../../context/ThemeContext';

export const Button = ({ onClick, label }) => {
    const { theme } = useTheme();
    return <button onClick={onClick} style={{ background: theme === 'dark' ? '#333' : '#eee' }}>{label}</button>;
};
