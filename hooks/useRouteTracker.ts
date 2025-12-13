import { useState, useEffect, useRef } from 'react';
import * as Location from 'expo-location';
import { Coordinate } from '../utils';
import {
    startBackgroundTracking,
    stopBackgroundTracking,
    getBackgroundRouteCoords,
    clearBackgroundRouteCoords,
    getTrackingStartTime,
} from '../backgroundLocationTask';

const MAX_VALID_SPEED_MS = 7.5; // ~27 km/h (Dünya rekoru ~44 km/h ama ortalama koşucu için bu limit güvenli)
const MIN_VALID_SPEED_MS = 0.5;
const MAX_SUSPICIOUS_COUNT = 3; // Kaç kez hız sınırı aşılırsa iptal edilsin?

export const useRouteTracker = () => {
    const [isTracking, setIsTracking] = useState<boolean>(false);
    const [routeCoordinates, setRouteCoordinates] = useState<Coordinate[]>([]);
    const [runDuration, setRunDuration] = useState<number>(0);
    const [currentLocation, setCurrentLocation] = useState<Coordinate | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isBackgroundTracking, setIsBackgroundTracking] = useState<boolean>(false);

    const locationSubscription = useRef<Location.LocationSubscription | null>(null);
    const intervalRef = useRef<NodeJS.Timeout | null>(null);
    const backgroundTrackingActive = useRef<boolean>(false);
    const suspiciousCount = useRef<number>(0); // [YENİ] Şüpheli aktivite sayacı

    useEffect(() => {
        let isMounted = true;

        const initializeLocation = async () => {
            let { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                if (isMounted) setErrorMsg('Haritayı kullanmak için konum izni vermelisiniz.');
                return;
            }

            try {
                let location = await Location.getLastKnownPositionAsync({});
                if (!location) {
                    location = await Location.getCurrentPositionAsync({
                        accuracy: Location.Accuracy.Balanced,
                    });
                }
                if (isMounted && location) {
                    setCurrentLocation({
                        latitude: location.coords.latitude,
                        longitude: location.coords.longitude
                    });
                }
            } catch (error) {
                console.error("Konum alınırken hata:", error);
                if (isMounted) setErrorMsg("Konum bilgisi alınamadı.");
            }

            try {
                const bgCoords = await getBackgroundRouteCoords();
                const bgStartTime = await getTrackingStartTime();

                if (bgCoords.length > 0 && bgStartTime) {
                    const coords = bgCoords.map(c => ({
                        latitude: c.latitude,
                        longitude: c.longitude
                    }));

                    if (isMounted) {
                        setRouteCoordinates(coords);
                        setRunDuration(Date.now() - bgStartTime);
                        setIsTracking(true);
                        backgroundTrackingActive.current = true;
                        setIsBackgroundTracking(true);
                    }
                }
            } catch (error) {
                console.error("Background koordinatları yüklenirken hata:", error);
            }
        };

        initializeLocation();

        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        if (isTracking) {
            const startTime = Date.now() - runDuration;
            intervalRef.current = setInterval(() => {
                setRunDuration(Date.now() - startTime);
            }, 1000);
        } else {
            if (intervalRef.current) {
                clearInterval(intervalRef.current);
                intervalRef.current = null;
            }
        }
        return () => {
            if (intervalRef.current) {
                clearInterval(intervalRef.current);
            }
        };
    }, [isTracking]);

    const startTracking = async () => {
        let { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
            setErrorMsg('Koşuya başlamak için konum izni vermelisiniz.');
            return false;
        }

        await clearBackgroundRouteCoords();
        setRouteCoordinates([]);
        setRunDuration(0);
        suspiciousCount.current = 0; // [YENİ] Sayacı sıfırla
        setErrorMsg(null); // Hata mesajını temizle
        setIsTracking(true);

        try {
            locationSubscription.current = await Location.watchPositionAsync(
                {
                    accuracy: Location.Accuracy.BestForNavigation,
                    timeInterval: 2000,
                    distanceInterval: 5,
                },
                (location) => {
                    let currentSpeed = location.coords.speed;
                    if (currentSpeed === null || currentSpeed < 0) currentSpeed = 0;

                    // [YENİ] Hız Limiti Kontrolü (Anti-Cheat)
                    if (currentSpeed > MAX_VALID_SPEED_MS) {
                        suspiciousCount.current += 1;
                        console.warn(`Hız uyarısı! (${currentSpeed.toFixed(1)} m/s) - Uyarı: ${suspiciousCount.current}/${MAX_SUSPICIOUS_COUNT}`);

                        if (suspiciousCount.current >= MAX_SUSPICIOUS_COUNT) {
                            stopTracking();
                            setErrorMsg("Hile Tespiti: İnsan hız sınırlarının üzerinde hareket algılandı. Koşu iptal edildi.");
                            return;
                        }
                        // Bu noktayı kaydetme, return et
                        return;
                    } else {
                        // Hız normalse sayacı yavaşça düşür (yanlış alarmları önlemek için)
                        if (suspiciousCount.current > 0) suspiciousCount.current -= 1;
                    }

                    if (currentSpeed < MIN_VALID_SPEED_MS && location.coords.accuracy && location.coords.accuracy > 20 && routeCoordinates.length > 0) {
                        setCurrentLocation({
                            latitude: location.coords.latitude,
                            longitude: location.coords.longitude
                        });
                        return;
                    }

                    const newCoord = {
                        latitude: location.coords.latitude,
                        longitude: location.coords.longitude
                    };

                    setRouteCoordinates(prevCoords => [...prevCoords, newCoord]);
                    setCurrentLocation(newCoord);
                }
            );
        } catch (error) {
            console.error("Foreground tracking error:", error);
            setErrorMsg("Konum takibi başlatılamadı.");
            return false;
        }

        try {
            const bgTrackingStarted = await startBackgroundTracking();
            if (bgTrackingStarted) {
                backgroundTrackingActive.current = true;
                setIsBackgroundTracking(true);
            }
        } catch (bgError) {
            console.warn("Background tracking error (ignored):", bgError);
        }

        return true;
    };

    const stopTracking = async () => {
        if (locationSubscription.current) {
            locationSubscription.current.remove();
            locationSubscription.current = null;
        }

        let finalCoords = [...routeCoordinates];
        const wasBackgroundTracking = backgroundTrackingActive.current;

        if (wasBackgroundTracking) {
            const bgCoords = await getBackgroundRouteCoords();
            const bgCoordsFormatted = bgCoords.map(c => ({
                latitude: c.latitude,
                longitude: c.longitude
            }));

            if (bgCoordsFormatted.length > routeCoordinates.length) {
                finalCoords = bgCoordsFormatted;
            }

            await stopBackgroundTracking();
            backgroundTrackingActive.current = false;
            setIsBackgroundTracking(false);
        }

        setIsTracking(false);

        return { coords: finalCoords, duration: runDuration };
    };

    const resetTracking = async () => {
        setRouteCoordinates([]);
        setRunDuration(0);
        suspiciousCount.current = 0; // [YENİ]
        await clearBackgroundRouteCoords();
    };

    return {
        isTracking,
        routeCoordinates,
        runDuration,
        currentLocation,
        errorMsg,
        isBackgroundTracking,
        startTracking,
        stopTracking,
        resetTracking,
        setRouteCoordinates,
        setRunDuration
    };
};
