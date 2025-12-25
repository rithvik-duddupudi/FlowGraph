import * as fs from 'fs';
import * as path from 'path';

const root = path.join(process.cwd(), 'test-fixture');

const dirs = [
    'src/components/ui',
    'src/components/layout',
    'src/features/auth',
    'src/features/dashboard',
    'src/features/settings',
    'src/hooks',
    'src/context',
    'src/utils',
];

// Helper to create dir
function createDir(dir: string) {
    const p = path.join(root, dir);
    if (!fs.existsSync(p)) {
        fs.mkdirSync(p, { recursive: true });
    }
}

// Helper to write file
function writeFile(filePath: string, content: string) {
    fs.writeFileSync(path.join(root, filePath), content);
}

// Setup
if (fs.existsSync(root)) {
    fs.rmSync(root, { recursive: true, force: true });
}
dirs.forEach(createDir);

// 1. Contexts
writeFile('src/context/AuthContext.tsx', `
import React, { createContext, useContext, useState } from 'react';

const AuthContext = createContext({ user: null, login: () => {}, logout: () => {} });

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const login = () => setUser({ name: 'User' });
    const logout = () => setUser(null);
    return <AuthContext.Provider value={{ user, login, logout }}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
`);

writeFile('src/context/ThemeContext.tsx', `
import React, { createContext, useContext, useState } from 'react';

const ThemeContext = createContext({ theme: 'light', toggle: () => {} });

export const ThemeProvider = ({ children }) => {
    const [theme, setTheme] = useState('light');
    const toggle = () => setTheme(t => t === 'light' ? 'dark' : 'light');
    return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
`);

// 2. Hooks
writeFile('src/hooks/useFetch.ts', `
import { useState, useEffect } from 'react';

export const useFetch = (url) => {
    const [data, setData] = useState(null);
    useEffect(() => {
        // mock fetch
        setData({ result: 'ok' });
    }, [url]);
    return data;
};
`);

// 3. UI Components
writeFile('src/components/ui/Button.tsx', `
import React from 'react';
import { useTheme } from '../../context/ThemeContext';

export const Button = ({ onClick, label }) => {
    const { theme } = useTheme();
    return <button onClick={onClick} style={{ background: theme === 'dark' ? '#333' : '#eee' }}>{label}</button>;
};
`);

writeFile('src/components/ui/Card.tsx', `
import React from 'react';

export const Card = ({ children, title }) => (
    <div className="card">
        <h3>{title}</h3>
        {children}
    </div>
);
`);

// 4. Feature: Auth
writeFile('src/features/auth/LoginForm.tsx', `
import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/ui/Button';

export const LoginForm = () => {
    const { login } = useAuth();
    const [email, setEmail] = useState('');
    
    return (
        <div>
            <input value={email} onChange={e => setEmail(e.target.value)} />
            <Button onClick={login} label="Login" />
        </div>
    );
};
`);

// 5. Feature: Dashboard
writeFile('src/features/dashboard/Dashboard.tsx', `
import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFetch } from '../../hooks/useFetch';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatsWidget } from './StatsWidget';

export const Dashboard = () => {
    const { user, logout } = useAuth();
    const data = useFetch('/api/stats');
    
    if (!user) return <div>Please login</div>;
    
    return (
        <div>
            <h1>Welcome, {user.name}</h1>
            <StatsWidget data={data} />
            <Card title="Controls">
                 <Button onClick={logout} label="Logout" />
            </Card>
        </div>
    );
};
`);

writeFile('src/features/dashboard/StatsWidget.tsx', `
import React, { useMemo } from 'react';

export const StatsWidget = ({ data }) => {
    const processed = useMemo(() => {
        return data ? 'Processed' : 'Loading...';
    }, [data]);
    
    return <div>{processed}</div>;
};
`);

// 6. Root App
writeFile('src/App.tsx', `
import React from 'react';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { Dashboard } from './features/dashboard/Dashboard';
import { LoginForm } from './features/auth/LoginForm';

export const App = () => {
    return (
        <AuthProvider>
            <ThemeProvider>
                <div className="app-shell">
                    <LoginForm />
                    <Dashboard />
                </div>
            </ThemeProvider>
        </AuthProvider>
    );
};
`);

console.log('Generated complex test fixture at', root);
