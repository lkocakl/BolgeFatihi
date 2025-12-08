import { useState, useEffect } from 'react';
import NetInfo from '@react-native-community/netinfo';

export const useNetworkStatus = () => {
    // Başlangıç değeri null (Henüz kontrol edilmedi)
    const [isOnline, setIsOnline] = useState<boolean | null>(null);

    useEffect(() => {
        // İlk anlık durumu çek
        NetInfo.fetch().then(state => {
            setIsOnline(!!state.isConnected && !!state.isInternetReachable);
        });

        // Değişiklikleri dinle
        const unsubscribe = NetInfo.addEventListener(state => {
            setIsOnline(!!state.isConnected && !!state.isInternetReachable);
        });

        return () => unsubscribe();
    }, []);

    return { isOnline };
};