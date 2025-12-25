
import { useState, useEffect } from 'react';

export const useFetch = (url) => {
    const [data, setData] = useState(null);
    useEffect(() => {
        // mock fetch
        setData({ result: 'ok' });
    }, [url]);
    return data;
};
