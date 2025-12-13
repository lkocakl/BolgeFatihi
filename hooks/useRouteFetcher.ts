import { useState, useRef, useEffect } from 'react';
import { Region } from 'react-native-maps';
import {
    collection, query, where, limit, Timestamp, FieldValue, onSnapshot
} from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { geohashQueryBounds } from 'geofire-common';
import { Coordinate } from '../utils';

export interface ConqueredRoute {
    id: string;
    ownerId: string;
    ownerName?: string;
    coords: Coordinate[];
    distanceKm: number;
    gaspScore: number;
    claimedAt: Timestamp | FieldValue | undefined;
    durationSeconds?: number;
    geohash?: string;
    shieldUntil?: Timestamp;
}

const MAX_LATITUDE_DELTA_FOR_FETCH = 0.2;
const ROUTES_LIMIT_PER_QUERY = 50; // Anlık dinlemede limit biraz daha esnek olabilir

export const useRouteFetcher = () => {
    const [conqueredRoutes, setConqueredRoutes] = useState<ConqueredRoute[]>([]);
    const [isFetchingRoutes, setIsFetchingRoutes] = useState(false);

    // Aktif dinleyicileri (unsubscribe fonksiyonlarını) tutmak için
    const activeListeners = useRef<(() => void)[]>([]);
    const loadedGeohashes = useRef<Set<string>>(new Set());

    // Bölge değiştiğinde çalışır
    const loadRoutesForRegion = async (region: Region) => {
        // Zoom çok uzaksa dinleme yapma (Performans)
        if (region.latitudeDelta > MAX_LATITUDE_DELTA_FOR_FETCH) {
            return;
        }

        const center: Coordinate = {
            latitude: region.latitude,
            longitude: region.longitude
        };
        const radiusInM = (region.latitudeDelta * 111320) / 2;

        const bounds = geohashQueryBounds([center.latitude, center.longitude], radiusInM);
        const newGeohashesToListen: string[] = [];

        // Henüz dinlemediğimiz bölgeleri bul
        for (const b of bounds) {
            const geohash = b.join();
            if (!loadedGeohashes.current.has(geohash)) {
                newGeohashesToListen.push(geohash);
                loadedGeohashes.current.add(geohash);
            }
        }

        if (newGeohashesToListen.length === 0) return;

        setIsFetchingRoutes(true);

        try {
            newGeohashesToListen.forEach(hashRange => {
                const q = query(
                    collection(db, "routes"),
                    where("geohash", ">=", hashRange[0]),
                    where("geohash", "<=", hashRange[1]),
                    limit(ROUTES_LIMIT_PER_QUERY)
                );

                // [YENİ] onSnapshot ile ANLIK dinleme başlatıyoruz
                const unsubscribe = onSnapshot(q, (snapshot) => {
                    const changes = snapshot.docChanges();

                    // Sadece değişiklik varsa state güncelle (Performans)
                    if (changes.length === 0) return;

                    setConqueredRoutes(prevRoutes => {
                        const nextRoutes = [...prevRoutes];

                        changes.forEach(change => {
                            const doc = change.doc;
                            const data = doc.data();
                            const routeData: ConqueredRoute = {
                                id: doc.id,
                                ownerId: data.ownerId || data.userId,
                                ownerName: data.ownerName,
                                coords: (data.coords || []).map((gp: any) => ({
                                    latitude: gp.latitude,
                                    longitude: gp.longitude
                                })),
                                distanceKm: data.distanceKm || 0,
                                gaspScore: data.gaspScore || 0,
                                claimedAt: data.claimedAt,
                                durationSeconds: data.durationSeconds,
                                geohash: data.geohash,
                                shieldUntil: data.shieldUntil
                            };

                            if (change.type === "added") {
                                // Eğer listede yoksa ekle
                                if (!nextRoutes.find(r => r.id === routeData.id)) {
                                    nextRoutes.push(routeData);
                                }
                            }
                            if (change.type === "modified") {
                                // Listede varsa güncelle
                                const index = nextRoutes.findIndex(r => r.id === routeData.id);
                                if (index !== -1) {
                                    nextRoutes[index] = routeData;
                                }
                            }
                            if (change.type === "removed") {
                                // Listeden sil
                                const index = nextRoutes.findIndex(r => r.id === routeData.id);
                                if (index !== -1) {
                                    nextRoutes.splice(index, 1);
                                }
                            }
                        });

                        return nextRoutes;
                    });
                });

                // Dinleyiciyi kaydet (Daha sonra kapatabilmek için)
                activeListeners.current.push(unsubscribe);
            });

        } catch (error) {
            console.error("Rota dinleme hatası: ", error);
        } finally {
            setIsFetchingRoutes(false);
        }
    };

    // Component unmount olduğunda tüm dinleyicileri kapat
    useEffect(() => {
        return () => {
            activeListeners.current.forEach(unsub => unsub());
            activeListeners.current = [];
        };
    }, []);

    return {
        conqueredRoutes,
        setConqueredRoutes,
        isFetchingRoutes,
        loadRoutesForRegion
    };
};
