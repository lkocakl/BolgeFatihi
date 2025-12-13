import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    StyleSheet, View, Text, ActivityIndicator, TouchableOpacity,
    Modal, ScrollView as GenericScrollView, Platform, Animated, SafeAreaView, Alert
} from 'react-native';
import MapView, { Region, PROVIDER_GOOGLE } from 'react-native-maps';
import * as turf from '@turf/turf';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import {
    collection, doc, serverTimestamp, GeoPoint,
    getDoc, addDoc, onSnapshot, writeBatch, increment, Timestamp
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { useNavigation } from '@react-navigation/native';
import { Quest } from './types';
import { useUserStore } from './store/useUserStore';
import { geohashForLocation } from 'geofire-common';

import LocationPermissionModal from './components/LocationPermissionModal';
import * as Location from 'expo-location';
import {
    calculateRouteDistance, Coordinate, shareImage, calculateDistance, checkDeviceSecurity
} from './utils';
import { useRouteTracker } from './hooks/useRouteTracker';
import { useRouteFetcher, ConqueredRoute } from './hooks/useRouteFetcher';
import { useOfflineRoutes } from './hooks/useOfflineRoutes';
import MapOverlay from './components/MapOverlay';
import TrackingControls from './components/TrackingControls';
import { useAlert } from './AlertContext';
import { useToast } from './ToastContext'; // [YENİ]
import { COLORS, SHADOWS, FONT_SIZES, SPACING } from './constants/theme';
import { useTheme } from './ThemeContext';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';

// --- YARDIMCI FONKSİYONLAR ---
const BUFFER_METERS = 15;
const PATH_WIDTH_KM = 0.02;
const MIN_DISTANCE_KM = 0.1;
const CLUSTER_ZOOM_THRESHOLD = 0.04;

const createBufferedRoutePolygon = (coords: Coordinate[]): Coordinate[] => {
    if (!coords || coords.length < 2) return coords;
    try {
        const lineCoords = coords.map(c => [c.longitude, c.latitude]);
        const line = turf.lineString(lineCoords);
        const buffered = turf.buffer(line, PATH_WIDTH_KM, { units: 'kilometers' });
        if (!buffered || !buffered.geometry) return coords;
        const geometry = buffered.geometry;
        let polygonRing: any[] = [];
        if (geometry.type === 'Polygon') {
            polygonRing = geometry.coordinates[0];
        } else if (geometry.type === 'MultiPolygon') {
            polygonRing = geometry.coordinates[0][0];
        }
        if (!polygonRing || polygonRing.length === 0) return coords;
        return polygonRing.map((p: any) => ({ latitude: p[1], longitude: p[0] }));
    } catch (error) {
        console.error("Buffer oluşturma hatası:", error);
        return coords;
    }
};

const coordsToLineString = (coords: Coordinate[]): any | null => {
    if (!coords || coords.length < 2) return null;
    const coordinates = coords.map(c => [c.longitude, c.latitude]);
    return turf.lineString(coordinates);
};

const checkTurfIntersection = (newRouteCoords: Coordinate[], targetRouteCoords: Coordinate[]): boolean => {
    const newRouteLine = coordsToLineString(newRouteCoords);
    if (!newRouteLine) return false;
    try {
        const newRouteBuffer = turf.buffer(newRouteLine, BUFFER_METERS, { units: 'meters' });
        if (!newRouteBuffer) return false;
        const isClosedPolygon =
            targetRouteCoords.length > 3 &&
            Math.abs(targetRouteCoords[0].latitude - targetRouteCoords[targetRouteCoords.length - 1].latitude) < 0.00001 &&
            Math.abs(targetRouteCoords[0].longitude - targetRouteCoords[targetRouteCoords.length - 1].longitude) < 0.00001;
        let targetGeometry;
        if (isClosedPolygon) {
            const polygonCoords = targetRouteCoords.map(c => [c.longitude, c.latitude]);
            targetGeometry = turf.polygon([polygonCoords]);
        } else {
            const targetLine = coordsToLineString(targetRouteCoords);
            if (!targetLine) return false;
            const targetBuffer = turf.buffer(targetLine, BUFFER_METERS, { units: 'meters' });
            if (!targetBuffer) return false;
            targetGeometry = targetBuffer;
        }
        return turf.booleanIntersects(newRouteBuffer, targetGeometry);
    } catch (error) {
        console.error("Turf.js kesişim hatası:", error);
        return false;
    }
};

const applyPrivacyZone = (coords: Coordinate[], privacyZone?: { latitude: number, longitude: number, radius: number, isEnabled: boolean }) => {
    if (!privacyZone || !privacyZone.isEnabled || coords.length < 2) return coords;
    let startIndex = 0;
    let endIndex = coords.length - 1;
    for (let i = 0; i < coords.length; i++) {
        const dist = calculateDistance(coords[i].latitude, coords[i].longitude, privacyZone.latitude, privacyZone.longitude);
        if (dist * 1000 > privacyZone.radius) {
            startIndex = i;
            break;
        }
    }
    for (let i = coords.length - 1; i >= 0; i--) {
        const dist = calculateDistance(coords[i].latitude, coords[i].longitude, privacyZone.latitude, privacyZone.longitude);
        if (dist * 1000 > privacyZone.radius) {
            endIndex = i;
            break;
        }
    }
    if (startIndex > endIndex) return [];
    return coords.slice(startIndex, endIndex + 1);
};

const formatDuration = (ms: number): string => {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    const pad = (num: number) => num.toString().padStart(2, '0');
    return `${pad(minutes)}:${pad(seconds)}`;
};

const isRouteInViewport = (coords: Coordinate[], region: Region): boolean => {
    const latDelta = region.latitudeDelta;
    const lngDelta = region.longitudeDelta;
    const minLat = region.latitude - latDelta / 2;
    const maxLat = region.latitude + latDelta / 2;
    const minLng = region.longitude - lngDelta / 2;
    const maxLng = region.longitude + lngDelta / 2;

    if (coords.length > 0) {
        const first = coords[0];
        if (first.latitude >= minLat && first.latitude <= maxLat && first.longitude >= minLng && first.longitude <= maxLng) {
            return true;
        }
    }
    return coords.some(coord =>
        coord.latitude >= minLat &&
        coord.latitude <= maxLat &&
        coord.longitude >= minLng &&
        coord.longitude <= maxLng
    );
};

const getRouteMidpoint = (coords: Coordinate[]): Coordinate => {
    if (!coords || coords.length === 0) return { latitude: 0, longitude: 0 };
    const midIndex = Math.floor(coords.length / 2);
    return coords[midIndex];
}

const areRouteListsEqual = (list1: ConqueredRoute[], list2: ConqueredRoute[]) => {
    if (list1.length !== list2.length) return false;
    for (let i = 0; i < list1.length; i++) {
        if (list1[i].id !== list2[i].id) return false;
    }
    return true;
};

// --- OFFLINE INDICATOR BİLEŞENİ ---
const OfflineIndicator = ({ isOnline, isSyncing, pendingCount }: { isOnline: boolean, isSyncing: boolean, pendingCount: number }) => {
    const translateY = useRef(new Animated.Value(-100)).current;

    useEffect(() => {
        if (!isOnline || isSyncing || pendingCount > 0) {
            Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start();
        } else {
            Animated.timing(translateY, { toValue: -100, duration: 300, useNativeDriver: true }).start();
        }
    }, [isOnline, isSyncing, pendingCount]);

    let backgroundColor = '#FF5252';
    let iconName = 'wifi-off';
    let text = 'Çevrimdışı Mod';

    if (isOnline) {
        if (isSyncing) {
            backgroundColor = '#2196F3';
            iconName = 'cloud-sync';
            text = 'Veriler senkronize ediliyor...';
        } else if (pendingCount > 0) {
            backgroundColor = '#FF9800';
            iconName = 'cloud-upload';
            text = `${pendingCount} rota yüklenmeyi bekliyor`;
        }
    }

    return (
        <Animated.View style={[styles.offlineBanner, { backgroundColor, transform: [{ translateY }] }]}>
            <SafeAreaView style={styles.bannerContent}>
                {isSyncing ? <ActivityIndicator size="small" color="white" style={{ marginRight: 8 }} /> : <MaterialCommunityIcons name={iconName as any} size={20} color="white" style={{ marginRight: 8 }} />}
                <Text style={styles.bannerText}>{text}</Text>
            </SafeAreaView>
        </Animated.View>
    );
};

const DARK_MAP_STYLE = [
    { "elementType": "geometry", "stylers": [{ "color": "#242f3e" }] },
    { "elementType": "labels.text.fill", "stylers": [{ "color": "#746855" }] },
    { "elementType": "labels.text.stroke", "stylers": [{ "color": "#242f3e" }] },
    { "featureType": "administrative.locality", "elementType": "labels.text.fill", "stylers": [{ "color": "#d59563" }] },
    { "featureType": "poi", "elementType": "labels.text.fill", "stylers": [{ "color": "#d59563" }] },
    { "featureType": "poi.park", "elementType": "geometry", "stylers": [{ "color": "#263c3f" }] },
    { "featureType": "poi.park", "elementType": "labels.text.fill", "stylers": [{ "color": "#6b9a76" }] },
    { "featureType": "road", "elementType": "geometry", "stylers": [{ "color": "#38414e" }] },
    { "featureType": "road", "elementType": "geometry.stroke", "stylers": [{ "color": "#212a37" }] },
    { "featureType": "road", "elementType": "labels.text.fill", "stylers": [{ "color": "#9ca5b3" }] },
    { "featureType": "road.highway", "elementType": "geometry", "stylers": [{ "color": "#746855" }] },
    { "featureType": "road.highway", "elementType": "geometry.stroke", "stylers": [{ "color": "#1f2835" }] },
    { "featureType": "road.highway", "elementType": "labels.text.fill", "stylers": [{ "color": "#f3d19c" }] },
    { "featureType": "water", "elementType": "geometry", "stylers": [{ "color": "#17263c" }] },
    { "featureType": "water", "elementType": "labels.text.fill", "stylers": [{ "color": "#515c6d" }] },
    { "featureType": "water", "elementType": "labels.text.stroke", "stylers": [{ "color": "#17263c" }] }
];


const MapScreen = () => {
    const user = useUserStore(state => state.user);
    const userProfile = useUserStore(state => state.userProfile);
    const navigation = useNavigation();
    const userId = user?.uid || "";
    const { showAlert } = useAlert();
    const { showToast } = useToast(); // [YENİ]
    const { colors, isDark } = useTheme();
    const { t } = useTranslation();

    const [showPermissionModal, setShowPermissionModal] = useState(false);
    const [activeColor, setActiveColor] = useState('#1E88E5');

    const {
        isTracking, routeCoordinates, runDuration, currentLocation, errorMsg, isBackgroundTracking,
        startTracking, stopTracking, resetTracking
    } = useRouteTracker();

    const {
        conqueredRoutes, setConqueredRoutes, isFetchingRoutes, loadRoutesForRegion
    } = useRouteFetcher();

    const { saveRouteOffline, syncRoutes, isOnline, isSyncing, offlineRoutes } = useOfflineRoutes();

    const [visibleRoutes, setVisibleRoutes] = useState<ConqueredRoute[]>([]);
    const [isSaving, setIsSaving] = useState<boolean>(false);
    const [selectedRoute, setSelectedRoute] = useState<ConqueredRoute | null>(null);
    const [questsVisible, setQuestsVisible] = useState(false);
    const [dailyQuests, setDailyQuests] = useState<Quest[]>([]);
    const [showGaspModal, setShowGaspModal] = useState(false);
    const [gaspData, setGaspData] = useState({ count: 0, totalScore: 0 });

    // Kümeleme durumu
    const [shouldCluster, setShouldCluster] = useState(false);

    // [YENİ] Gasp Bildirimi Kontrolü (Ref ile takip et ki sonsuz döngü olmasın)
    const prevRoutesRef = useRef<ConqueredRoute[]>([]);

    const fadeAnim = useRef(new Animated.Value(0)).current;
    const scaleAnim = useRef(new Animated.Value(0.5)).current;

    const currentRegionRef = useRef<Region | null>(null);
    const mapRef = useRef<MapView>(null);

    const handleRoutePressCallback = useCallback((route: ConqueredRoute) => {
        setSelectedRoute(route);
    }, []);

    // [YENİ] Gasp Algılama Mantığı
    useEffect(() => {
        if (conqueredRoutes.length > 0 && prevRoutesRef.current.length > 0) {
            // Önceki listede benim olan ama yeni listede benim olmayan (gasp edilmiş) rotaları bul
            const lostRoutes = prevRoutesRef.current.filter(prevRoute => {
                // Önceden benimdi
                const wasMine = prevRoute.ownerId === userId;

                // Şimdi kimin?
                const currentVersion = conqueredRoutes.find(r => r.id === prevRoute.id);
                const isMineNow = currentVersion?.ownerId === userId;

                // Benimdi ama artık benim değilse -> Gasp Edildi!
                return wasMine && !isMineNow && currentVersion;
            });

            if (lostRoutes.length > 0) {
                const thiefName = conqueredRoutes.find(r => r.id === lostRoutes[0].id)?.ownerName || "Biri";
                showToast(`⚠️ DİKKAT: ${thiefName} bölgeni gasp etti!`, 'warning');
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            }
        }
        // Mevcut rotaları kaydet
        prevRoutesRef.current = conqueredRoutes;
    }, [conqueredRoutes, userId]);

    useEffect(() => {
        if (errorMsg) {
            showAlert(t('common.error') as string, errorMsg, 'error');
            resetTracking();
        }
    }, [errorMsg]);

    useEffect(() => {
        if (showGaspModal) {
            Animated.parallel([
                Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
                Animated.spring(scaleAnim, { toValue: 1, friction: 5, useNativeDriver: true })
            ]).start();
        } else {
            fadeAnim.setValue(0);
            scaleAnim.setValue(0.5);
        }
    }, [showGaspModal]);

    useEffect(() => {
        const doSync = async () => {
            if (isOnline) {
                const count = await syncRoutes();
                if (count > 0) showAlert(t('common.success') as string, `${count} çevrimdışı rota başarıyla sunucuya gönderildi!`, 'success');
            }
        };
        doSync();
    }, [isOnline]);

    useEffect(() => {
        if (!userId) return;
        const userDocRef = doc(db, "users", userId);
        const unsubscribe = onSnapshot(userDocRef, (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();
                if (data.inventory?.activeColor) setActiveColor(data.inventory.activeColor);
            }
        }, (error) => {
            console.log("Aktif renk dinlenemedi (Offline):", error.message);
        });
        return () => unsubscribe();
    }, [userId]);

    useEffect(() => {
        if (!user || !userProfile) return;
        setDailyQuests(userProfile.dailyQuests || []);
    }, [user, userProfile]);

    const onRegionChangeComplete = useCallback((region: Region) => {
        currentRegionRef.current = region;
        setShouldCluster(region.latitudeDelta > CLUSTER_ZOOM_THRESHOLD);
        loadRoutesForRegion(region);

        if (conqueredRoutes.length > 50) {
            const newVisibleRoutes = conqueredRoutes.filter(route => isRouteInViewport(route.coords, region));
            setVisibleRoutes(prev => {
                if (areRouteListsEqual(prev, newVisibleRoutes)) return prev;
                return newVisibleRoutes;
            });
        } else {
            setVisibleRoutes(prev => {
                if (prev.length === conqueredRoutes.length && areRouteListsEqual(prev, conqueredRoutes)) return prev;
                return conqueredRoutes;
            });
        }
    }, [conqueredRoutes, loadRoutesForRegion]);

    useEffect(() => {
        if (currentRegionRef.current) {
            if (conqueredRoutes.length > 50) {
                const newVisible = conqueredRoutes.filter(route => isRouteInViewport(route.coords, currentRegionRef.current!));
                setVisibleRoutes(newVisible);
            } else {
                setVisibleRoutes(conqueredRoutes);
            }
        } else {
            setVisibleRoutes(conqueredRoutes);
        }
    }, [conqueredRoutes]);

    const startRun = async () => {
        const security = await checkDeviceSecurity();
        if (!security.safe) {
            showAlert(t('common.error') as string, security.reason || "Güvenlik ihlali tespit edildi.", 'error');
            return;
        }

        if (Platform.OS === 'android') {

        }

        try {
            setShowPermissionModal(false);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            await startTracking();
        } catch (error) {
            showAlert(t('common.error') as string, t('map.gpsError') as string, 'error');
        }
    };

    const handleShare = async () => {
        if (mapRef.current) {
            try {
                const uri = await mapRef.current.takeSnapshot({ format: 'png', quality: 0.8, result: 'file' });
                await shareImage(uri);
            } catch (e) {
                showAlert(t('common.error') as string, "Harita görüntüsü alınamadı.", 'error');
            }
        }
    };

    const applyShield = async () => {
        if (!selectedRoute || !user) return;
        const shieldCount = userProfile?.inventory?.shields || 0;
        if (shieldCount <= 0) {
            showAlert(t('common.warning') as string, t('shop.insufficientFunds') as string, 'warning');
            return;
        }
        const now = Date.now();
        const currentShield = selectedRoute.shieldUntil instanceof Timestamp ? selectedRoute.shieldUntil.toMillis() : 0;
        if (currentShield > now) {
            showAlert(t('common.warning') as string, t('map.shieldActive') as string, 'warning');
            return;
        }
        showAlert(t('map.shieldActive') as string, t('map.shieldMsg') as string, "warning", [
            { text: t('common.cancel') as string, style: "cancel" },
            {
                text: t('shop.use') as string,
                onPress: async () => {
                    try {
                        const batch = writeBatch(db);
                        const routeRef = doc(db, "routes", selectedRoute.id);
                        const userRef = doc(db, "users", user.uid);
                        const shieldUntilDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
                        const shieldTimestamp = Timestamp.fromDate(shieldUntilDate);
                        batch.update(routeRef, { shieldUntil: shieldTimestamp });
                        batch.update(userRef, { "inventory.shields": increment(-1) });
                        await batch.commit();
                        setConqueredRoutes(prev => prev.map(r => r.id === selectedRoute.id ? { ...r, shieldUntil: shieldTimestamp } : r));
                        setSelectedRoute(null);
                        showAlert(t('common.success') as string, t('map.shieldMsg') as string, 'success');
                    } catch (err) {
                        showAlert(t('common.error') as string, "İşlem başarısız oldu.", 'error');
                    }
                }
            }
        ]);
    };

    const handleToggleTracking = async () => {
        if (isTracking) {
            setIsSaving(true);
            try {
                const { coords: finalCoords, duration } = await stopTracking();
                if (!finalCoords || finalCoords.length < 2) {
                    showAlert(t('common.error') as string, t('map.gpsError') as string, 'error');
                    await resetTracking();
                    setIsSaving(false);
                    return;
                }
                const distanceKm = calculateRouteDistance(finalCoords);
                if (distanceKm < MIN_DISTANCE_KM) {
                    showAlert(t('map.tooShort') as string, t('map.tooShortMsg', { min: MIN_DISTANCE_KM * 1000 }) as string, 'warning');
                    await resetTracking();
                    setIsSaving(false);
                    return;
                }

                const privacyFilteredCoords = applyPrivacyZone(finalCoords, userProfile?.privacyZone);
                if (privacyFilteredCoords.length < 2) {
                    showAlert(t('common.info') as string, "Rota tamamen gizli alanda kaldı.", 'info');
                    await resetTracking();
                    setIsSaving(false);
                    return;
                }
                let simplifiedCoords = privacyFilteredCoords;
                try {
                    const lineString = turf.lineString(privacyFilteredCoords.map(c => [c.longitude, c.latitude]));
                    const simplified = turf.simplify(lineString, { tolerance: 0.0001, highQuality: false });
                    simplifiedCoords = simplified.geometry.coordinates.map((c: any) => ({ latitude: c[1], longitude: c[0] }));
                } catch (e) { }
                const bufferedCoords = createBufferedRoutePolygon(simplifiedCoords);
                const bufferedGeoPoints = bufferedCoords.map(c => new GeoPoint(c.latitude, c.longitude));

                let routeGeohash = "unknown";
                try {
                    routeGeohash = geohashForLocation([finalCoords[0].latitude, finalCoords[0].longitude]);
                } catch (e) { }

                const durationInSeconds = Math.floor(duration / 1000);

                const pendingRouteData = {
                    userId,
                    ownerId: userId,
                    ownerName: userProfile?.username || "İsimsiz Fatih",
                    coords: bufferedGeoPoints,
                    originalCoords: privacyFilteredCoords.map(c => new GeoPoint(c.latitude, c.longitude)),
                    submittedAt: serverTimestamp(),
                    clientCalculatedDistance: parseFloat(distanceKm.toFixed(2)),
                    durationSeconds: durationInSeconds,
                    geohash: routeGeohash,
                    status: 'pending',
                    deviceInfo: Platform.OS
                };

                if (!isOnline) {
                    const saved = await saveRouteOffline({
                        userId,
                        coords: bufferedCoords,
                        distanceKm: parseFloat(distanceKm.toFixed(2)),
                        durationSeconds: durationInSeconds,
                        timestamp: Date.now(),
                        gaspScore: 0,
                        baseScore: 0,
                        geohash: routeGeohash,
                        gaspedRoutes: []
                    });
                    if (saved) showAlert(t('common.info') as string, "İnternet yok. Rota kuyruğa alındı.", 'info');
                    else showAlert(t('common.error') as string, "Kaydedilemedi.", 'error');
                } else {
                    await addDoc(collection(db, "pending_routes"), pendingRouteData);

                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    showAlert(
                        "İnceleniyor ⏳",
                        "Rotanız sunucuya gönderildi. Güvenlik kontrolünden sonra puanlarınız eklenecek ve haritada görünecektir.",
                        'success',
                        [
                            { text: t('common.ok') as string, style: 'default' },
                            {
                                text: t('map.shareBtn') as string,
                                onPress: () => setTimeout(() => handleShare(), 500)
                            }
                        ]
                    );
                }

                await resetTracking();
            } catch (e) {
                showAlert(t('common.error') as string, "Hata oluştu.", 'error');
                console.error(e);
            } finally { setIsSaving(false); }
        } else {
            if (!userId) { showAlert(t('auth.guestLogin') as string, t('auth.guestMessage') as string, "info", [{ text: t('common.cancel') as string, style: 'cancel' }, { text: t('auth.loginLink') as string, onPress: () => (navigation as any).navigate('AuthModal'), style: 'default' }]); return; }
            try {
                const fg = await Location.requestForegroundPermissionsAsync();
                if (fg.status !== 'granted') { showAlert(t('map.locationPermTitle') as string, t('map.locationPermMsg') as string, 'error'); return; }
                const bg = await Location.getBackgroundPermissionsAsync();
                if (bg.status !== 'granted') setShowPermissionModal(true); else await startRun();
            } catch (error) { await startRun(); }
        }
    };

    if (errorMsg) return <View style={styles.centerContainer}><Text style={styles.errorText}>{errorMsg}</Text></View>;
    if (!currentLocation) return <View style={styles.centerContainer}><ActivityIndicator size="large" color={colors.primary} /><Text style={[styles.text, { color: colors.text }]}>{t('common.loading') as string}</Text></View>;

    return (
        <View style={styles.container}>
            <OfflineIndicator isOnline={isOnline ?? false} isSyncing={isSyncing} pendingCount={offlineRoutes.length} />

            <MapView ref={mapRef} style={styles.map} initialRegion={{ latitude: currentLocation.latitude, longitude: currentLocation.longitude, latitudeDelta: 0.015, longitudeDelta: 0.015 }} showsUserLocation={true} followsUserLocation={isTracking} loadingEnabled={true} onRegionChangeComplete={onRegionChangeComplete} onPress={() => setSelectedRoute(null)} toolbarEnabled={false} customMapStyle={isDark ? DARK_MAP_STYLE : []} provider={PROVIDER_GOOGLE}>
                <MapOverlay
                    routeCoordinates={routeCoordinates}
                    visibleRoutes={visibleRoutes}
                    userId={userId}
                    selectedRoute={selectedRoute}
                    handleRoutePress={handleRoutePressCallback}
                    getRouteMidpoint={getRouteMidpoint}
                    userActiveColor={activeColor}
                    shouldCluster={shouldCluster}
                />
            </MapView>
            {isFetchingRoutes && <View style={[styles.loadingOverlay, { backgroundColor: isDark ? 'rgba(30,30,30,0.8)' : 'rgba(255,255,255,0.8)' }]}><ActivityIndicator size="small" color={colors.primary} /><Text style={[styles.loadingText, { color: colors.text }]}>{t('common.loading') as string}</Text></View>}
            {isBackgroundTracking && <View style={styles.backgroundTrackingIndicator}><Text style={styles.backgroundTrackingText}>{t('map.bgTracking') as string}</Text></View>}

            <TouchableOpacity style={[styles.questButton, { backgroundColor: colors.primary }]} onPress={() => setQuestsVisible(true)}><MaterialCommunityIcons name="clipboard-list-outline" size={28} color="white" />{dailyQuests.filter(q => !q.isClaimed && q.progress >= q.target).length > 0 && <View style={styles.badge} />}</TouchableOpacity>
            <Modal animationType="slide" transparent={true} visible={questsVisible} onRequestClose={() => setQuestsVisible(false)}><View style={styles.modalOverlay}><View style={[styles.modalContent, { backgroundColor: colors.surface }]}><View style={styles.modalHeader}><Text style={[styles.modalTitle, { color: colors.primary }]}>{t('map.dailyQuests') as string}</Text><TouchableOpacity onPress={() => setQuestsVisible(false)}><MaterialCommunityIcons name="close" size={24} color={colors.text} /></TouchableOpacity></View><GenericScrollView style={{ marginTop: 10 }}>{dailyQuests.map((quest) => { const isCompleted = quest.progress >= quest.target; const percent = Math.min(100, (quest.progress / quest.target) * 100); return (<View key={quest.id} style={[styles.questItem, { backgroundColor: isDark ? '#333' : '#F5F5F5', borderColor: isDark ? '#444' : '#EEE' }, isCompleted && { backgroundColor: isDark ? '#1B5E20' : '#E8F5E9', borderColor: colors.success }]}><View style={{ flex: 1 }}><Text style={[styles.questDesc, { color: colors.text }]}>{quest.descriptionKey ? (t(quest.descriptionKey, quest.descriptionParams) as string) : ((quest as any).description || "Görev")}</Text><View style={styles.progressBarBg}><View style={[styles.progressBarFill, { width: `${percent}%`, backgroundColor: isCompleted ? colors.success : colors.secondary }]} /></View><Text style={[styles.questProgressText, { color: colors.textSecondary }]}>{quest.progress.toFixed(1)} / {quest.target} • {quest.reward} {t('profile.points') as string}</Text></View>{quest.isClaimed ? <MaterialCommunityIcons name="check-circle" size={32} color={colors.success} /> : isCompleted ? <MaterialCommunityIcons name="gift-outline" size={32} color={colors.warning} /> : <MaterialCommunityIcons name="clock-outline" size={32} color={colors.textSecondary} />}</View>); })}</GenericScrollView></View></View></Modal>

            <Modal transparent visible={showGaspModal} animationType="none" onRequestClose={() => setShowGaspModal(false)}><View style={styles.gaspModalOverlay}><Animated.View style={[styles.gaspModalContent, { opacity: fadeAnim, transform: [{ scale: scaleAnim }], backgroundColor: isDark ? '#333' : 'white' }]}><LinearGradient colors={['#FFD700', '#FFA500']} style={styles.gaspIconContainer}><MaterialCommunityIcons name="sword-cross" size={50} color="white" /></LinearGradient><Text style={[styles.gaspTitle, { color: colors.text }]}>⚔️ FETİH BAŞARILI! ⚔️</Text><Text style={[styles.gaspSubtitle, { color: colors.textSecondary }]}>{gaspData.count} rakip bölge ele geçirildi!</Text><View style={styles.scoreContainer}><Text style={styles.scoreValue}>+{gaspData.totalScore}</Text><Text style={[styles.scoreLabel, { color: colors.textSecondary }]}>Toplam Puan</Text></View><TouchableOpacity style={[styles.gaspButton, { backgroundColor: colors.primary }]} onPress={() => { setShowGaspModal(false); handleShare(); }}><Text style={styles.gaspButtonText}>HARİKA!</Text></TouchableOpacity></Animated.View></View></Modal>

            <TrackingControls isTracking={isTracking} isSaving={isSaving} runDuration={runDuration} distanceKm={calculateRouteDistance(routeCoordinates)} onToggleTracking={handleToggleTracking} formatDuration={formatDuration} />
            {selectedRoute && selectedRoute.ownerId === userId && !isTracking && (<View style={styles.shieldButtonContainer}><TouchableOpacity style={[styles.shieldButton, { backgroundColor: colors.primary }]} onPress={applyShield}><MaterialCommunityIcons name="shield-check" size={20} color="white" /><Text style={styles.shieldButtonText}>{t('shop.items.shield') as string} ({userProfile?.inventory?.shields || 0})</Text></TouchableOpacity><TouchableOpacity style={[styles.shieldButton, { backgroundColor: colors.secondary, marginTop: 10 }]} onPress={handleShare}><MaterialCommunityIcons name="share-variant" size={20} color="white" /><Text style={styles.shieldButtonText}>{t('map.shareBtn') as string}</Text></TouchableOpacity></View>)}
            <LocationPermissionModal visible={showPermissionModal} onAccept={startRun} onDecline={() => setShowPermissionModal(false)} />
        </View>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    centerContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
    map: { flex: 1 },
    text: { marginTop: 20, fontSize: 16 },
    errorText: { fontSize: 16, color: '#D32F2F', textAlign: 'center' },
    loadingOverlay: { position: 'absolute', top: 60, right: 20, borderRadius: 20, padding: 5, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', zIndex: 100, elevation: 3 },
    loadingText: { marginLeft: 5, fontSize: 12, fontWeight: 'bold' },
    backgroundTrackingIndicator: { position: 'absolute', top: 120, left: 20, backgroundColor: 'rgba(255, 255, 255, 0.9)', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: '#388E3C', zIndex: 90, elevation: 3 },
    backgroundTrackingText: { fontSize: 12, color: '#388E3C', fontWeight: 'bold' },
    shieldButtonContainer: { position: 'absolute', bottom: 180, alignSelf: 'center', zIndex: 20, alignItems: 'center' },
    shieldButton: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 25, ...SHADOWS.medium },
    shieldButtonText: { color: 'white', fontWeight: 'bold', marginLeft: 8, fontSize: 14 },
    questButton: { position: 'absolute', top: 60, left: 20, padding: 10, borderRadius: 25, ...SHADOWS.medium, zIndex: 20 },
    badge: { position: 'absolute', top: 0, right: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: 'red', borderWidth: 2, borderColor: 'white' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
    modalContent: { borderRadius: 20, padding: 20, maxHeight: '60%', ...SHADOWS.medium },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
    modalTitle: { fontSize: 20, fontWeight: 'bold' },
    questItem: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 12, marginBottom: 10, borderWidth: 1 },
    questDesc: { fontSize: 14, fontWeight: '600', marginBottom: 6 },
    progressBarBg: { height: 6, borderRadius: 3, marginBottom: 4, overflow: 'hidden', backgroundColor: '#E0E0E0' },
    progressBarFill: { height: '100%', borderRadius: 3 },
    questProgressText: { fontSize: 11 },
    gaspModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center' },
    gaspModalContent: { width: '80%', padding: 20, borderRadius: 24, alignItems: 'center', elevation: 10 },
    gaspIconContainer: { width: 80, height: 80, borderRadius: 40, justifyContent: 'center', alignItems: 'center', marginBottom: 16, elevation: 5 },
    gaspTitle: { fontSize: 22, fontWeight: '900', marginBottom: 8, textAlign: 'center' },
    gaspSubtitle: { fontSize: 16, marginBottom: 20, textAlign: 'center' },
    scoreContainer: { alignItems: 'center', marginBottom: 24, backgroundColor: '#FFF8E1', padding: 10, borderRadius: 12, width: '100%' },
    scoreValue: { fontSize: 32, fontWeight: 'bold', color: '#FF8F00' },
    scoreLabel: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
    gaspButton: { paddingVertical: 12, paddingHorizontal: 32, borderRadius: 30, elevation: 2 },
    gaspButtonText: { color: 'white', fontWeight: 'bold', fontSize: 16 },
    offlineIndicator: { position: 'absolute', top: 60, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, flexDirection: 'row', alignItems: 'center', zIndex: 90, elevation: 5, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 3.84 },
    offlineText: { color: 'white', fontWeight: 'bold', fontSize: 12, marginLeft: 5 },

    // YENİ STİLLER
    offlineBanner: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 200,
        elevation: 10,
        paddingTop: Platform.OS === 'ios' ? 40 : 10,
        paddingBottom: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    bannerContent: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    bannerText: {
        color: 'white',
        fontWeight: 'bold',
        fontSize: 14,
    }
});

export default MapScreen;