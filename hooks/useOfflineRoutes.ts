import { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, writeBatch, serverTimestamp, GeoPoint } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { useNetworkStatus } from './useNetworkStatus';

const OFFLINE_ROUTES_KEY = 'offline_routes';
const BATCH_SIZE = 20;

export interface OfflineRoute {
    id: string;
    userId: string;
    coords: { latitude: number; longitude: number }[];
    distanceKm: number;
    durationSeconds: number;
    timestamp: number;
    gaspScore: number;
    baseScore: number;
    geohash: string;
    gaspedRoutes: string[];
    retryCount?: number;
}

export const useOfflineRoutes = () => {
    const [offlineRoutes, setOfflineRoutes] = useState<OfflineRoute[]>([]);
    const [isSyncing, setIsSyncing] = useState(false);
    const { isOnline } = useNetworkStatus();

    useEffect(() => {
        loadOfflineRoutes();
    }, []);

    useEffect(() => {
        if (isOnline && offlineRoutes.length > 0) {
            syncRoutes();
        }
    }, [isOnline, offlineRoutes.length]);

    const loadOfflineRoutes = async () => {
        try {
            const jsonValue = await AsyncStorage.getItem(OFFLINE_ROUTES_KEY);
            if (jsonValue != null) {
                setOfflineRoutes(JSON.parse(jsonValue));
            }
        } catch (e) {
            console.error("Offline rotalar yüklenemedi", e);
        }
    };

    const saveRouteOffline = async (route: Omit<OfflineRoute, 'id'>): Promise<boolean> => {
        try {
            const newRoute = { ...route, id: Date.now().toString(), retryCount: 0 };
            const updatedRoutes = [...offlineRoutes, newRoute];
            setOfflineRoutes(updatedRoutes);
            await AsyncStorage.setItem(OFFLINE_ROUTES_KEY, JSON.stringify(updatedRoutes));
            return true;
        } catch (e) {
            console.error("Rota offline kaydedilemedi", e);
            return false;
        }
    };

    const syncRoutes = async (): Promise<number> => {
        if (offlineRoutes.length === 0 || isSyncing || !isOnline) return 0;

        setIsSyncing(true);
        let syncedCount = 0;
        let remainingRoutes = [...offlineRoutes];

        try {
            while (remainingRoutes.length > 0) {
                const batch = writeBatch(db);
                const currentBatch = remainingRoutes.slice(0, BATCH_SIZE);
                const successfulIds: string[] = [];

                currentBatch.forEach((route) => {
                    // [DÜZELTME]: 'routes' yerine 'pending_routes' koleksiyonuna gönderiyoruz
                    const newRouteRef = doc(collection(db, "pending_routes"));

                    const geoPoints = route.coords.map(c => new GeoPoint(c.latitude, c.longitude));

                    batch.set(newRouteRef, {
                        userId: route.userId,
                        ownerId: route.userId,
                        ownerName: "Fatih (Offline)",
                        coords: geoPoints,
                        originalCoords: geoPoints,
                        submittedAt: serverTimestamp(),
                        clientCalculatedDistance: route.distanceKm,
                        durationSeconds: route.durationSeconds,
                        geohash: route.geohash,
                        status: 'pending',
                        isOfflineSync: true
                    });

                    successfulIds.push(route.id);
                });

                await batch.commit();
                syncedCount += successfulIds.length;

                remainingRoutes = remainingRoutes.filter(r => !successfulIds.includes(r.id));

                setOfflineRoutes(remainingRoutes);
                await AsyncStorage.setItem(OFFLINE_ROUTES_KEY, JSON.stringify(remainingRoutes));
            }

        } catch (error) {
            console.error("Senkronizasyon sırasında hata:", error);
            setOfflineRoutes(remainingRoutes);
            await AsyncStorage.setItem(OFFLINE_ROUTES_KEY, JSON.stringify(remainingRoutes));
        } finally {
            setIsSyncing(false);
        }

        return syncedCount;
    };

    return {
        offlineRoutes,
        saveRouteOffline,
        syncRoutes,
        isSyncing,
        isOnline
    };
};
