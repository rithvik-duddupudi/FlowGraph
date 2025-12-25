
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
