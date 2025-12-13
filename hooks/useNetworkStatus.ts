import { useState, useEffect } from 'react';
import NetInfo from '@react-native-community/netinfo';

export const useNetworkStatus = () => {
    // Başlangıç değeri null (Bilinmiyor)
    const [isOnline, setIsOnline] = useState<boolean | null>(null);

    useEffect(() => {
        // İlk durumu al
        NetInfo.fetch().then(state => {
            const online = !!state.isConnected && !!state.isInternetReachable;
            setIsOnline(online);
        });

        // Değişiklikleri dinle
        const unsubscribe = NetInfo.addEventListener(state => {
            const online = !!state.isConnected && !!state.isInternetReachable;
            setIsOnline(online);
        });

        return () => unsubscribe();
    }, []);

    return { isOnline };
};
