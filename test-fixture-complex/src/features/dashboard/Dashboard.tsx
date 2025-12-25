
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
