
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
