import { useState, useRef } from 'react';
import { Region } from 'react-native-maps';
import {
    collection, query, getDocs, where, limit, Timestamp, FieldValue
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

// [YENİ] Zoom seviyesi kontrolü (Çok uzaksa veri çekme)
const MAX_LATITUDE_DELTA_FOR_FETCH = 0.2; // Yaklaşık şehir görünümü
const ROUTES_LIMIT_PER_QUERY = 25; // Her bir geohash kutusu için maksimum rota

export const useRouteFetcher = () => {
    const [conqueredRoutes, setConqueredRoutes] = useState<ConqueredRoute[]>([]);
    const [isFetchingRoutes, setIsFetchingRoutes] = useState(false);
    const loadedGeohashes = useRef<Set<string>>(new Set());

    const loadRoutesForRegion = async (region: Region) => {
        if (isFetchingRoutes) return;

        // [YENİ] Eğer harita çok uzaksa (Zoom out), veri çekme (Performans ve Maliyet tasarrufu)
        if (region.latitudeDelta > MAX_LATITUDE_DELTA_FOR_FETCH) {
            // İsterseniz burada console.log("Zoom seviyesi çok yüksek, veri çekilmedi") diyebilirsiniz.
            return;
        }

        setIsFetchingRoutes(true);

        const center: Coordinate = {
            latitude: region.latitude,
            longitude: region.longitude
        };
        const radiusInM = (region.latitudeDelta * 111320) / 2;

        const bounds = geohashQueryBounds([center.latitude, center.longitude], radiusInM);
        const newGeohashesToLoad: string[] = [];

        for (const b of bounds) {
            const geohash = b.join();
            if (!loadedGeohashes.current.has(geohash)) {
                newGeohashesToLoad.push(geohash);
                loadedGeohashes.current.add(geohash);
            }
        }

        if (newGeohashesToLoad.length === 0) {
            setIsFetchingRoutes(false);
            return;
        }

        try {
            const queries = newGeohashesToLoad.map(hashRange => {
                return query(
                    collection(db, "routes"),
                    where("geohash", ">=", hashRange[0]),
                    where("geohash", "<=", hashRange[1]),
                    limit(ROUTES_LIMIT_PER_QUERY) // [YENİ] Limit eklendi
                );
            });

            const snapshots = await Promise.all(queries.map(q => getDocs(q)));
            const uniqueRoutesMap = new Map<string, ConqueredRoute>();

            snapshots.forEach(snapshot => {
                snapshot.forEach(doc => {
                    // Mevcut state'de zaten varsa tekrar işleme
                    // (conqueredRoutes state'ine bakmak yerine buradaki map'i kullanıyoruz, 
                    // fakat tam doğruluk için state kontrolü de yapılabilir ama performans için şimdilik yeterli)
                    if (!uniqueRoutesMap.has(doc.id)) {
                        const data = doc.data();
                        const routeCoords: Coordinate[] = (data.coords || []).map((gp: any) => ({
                            latitude: gp.latitude,
                            longitude: gp.longitude
                        }));

                        uniqueRoutesMap.set(doc.id, {
                            id: doc.id,
                            ownerId: data.ownerId || data.userId,
                            ownerName: data.ownerName,
                            coords: routeCoords,
                            distanceKm: data.distanceKm || 0,
                            gaspScore: data.gaspScore || 0,
                            claimedAt: data.claimedAt,
                            durationSeconds: data.durationSeconds,
                            geohash: data.geohash,
                            shieldUntil: data.shieldUntil
                        });
                    }
                });
            });

            const newRoutes = Array.from(uniqueRoutesMap.values());

            if (newRoutes.length > 0) {
                setConqueredRoutes(prevRoutes => {
                    const existingIds = new Set(prevRoutes.map(r => r.id));
                    const filteredNewRoutes = newRoutes.filter(r => !existingIds.has(r.id));
                    return [...prevRoutes, ...filteredNewRoutes];
                });
            }
        } catch (error) {
            console.error("Rotalar çekilirken hata: ", error);
            // Hata durumunda, tekrar denenebilmesi için seti temizle
            newGeohashesToLoad.forEach(hash => loadedGeohashes.current.delete(hash));
        } finally {
            setIsFetchingRoutes(false);
        }
    };

    return {
        conqueredRoutes,
        setConqueredRoutes,
        isFetchingRoutes,
        loadRoutesForRegion
    };
};