import React, { memo, useEffect, useRef, useMemo } from 'react';
import { Polyline, Polygon, Marker } from 'react-native-maps';
import { Coordinate, calculateDistance } from '../utils';
import { ConqueredRoute } from '../hooks/useRouteFetcher';
import { COLORS, SHADOWS, FONT_SIZES } from '../constants/theme';
import { Platform, Animated, View, Text, StyleSheet } from 'react-native';

interface MapOverlayProps {
    routeCoordinates: Coordinate[];
    visibleRoutes: ConqueredRoute[];
    userId: string;
    selectedRoute: ConqueredRoute | null;
    handleRoutePress: (route: ConqueredRoute) => void;
    getRouteMidpoint: (coords: Coordinate[]) => Coordinate;
    userActiveColor?: string;
    shouldCluster: boolean; // [YENİ] Kümeleme aktif mi?
}

// Animasyonlu Polygon
const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);

// Tekil Bölge Bileşeni
const RegionPolygon = memo(({
    route,
    isOwner,
    isSelected,
    userActiveColor,
    handlePress,
    midPoint
}: {
    route: ConqueredRoute,
    isOwner: boolean,
    isSelected: boolean,
    userActiveColor: string,
    handlePress: (route: ConqueredRoute) => void,
    midPoint: Coordinate
}) => {
    const fadeAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 1000,
            useNativeDriver: false
        }).start();
    }, []);

    const targetFillColor = isSelected
        ? 'rgba(255, 255, 0, 0.4)'
        : (isOwner ? (userActiveColor + '40') : 'rgba(255, 0, 0, 0.2)');

    const startFillColor = isSelected
        ? 'rgba(255, 255, 0, 0)'
        : (isOwner ? (userActiveColor + '00') : 'rgba(255, 0, 0, 0)');

    const animatedFillColor = fadeAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [startFillColor, targetFillColor]
    });

    const strokeColor = isOwner
        ? userActiveColor
        : 'rgba(255, 0, 0, 0.5)';

    return (
        <>
            <AnimatedPolygon
                coordinates={route.coords}
                strokeWidth={isSelected ? 3 : 1}
                strokeColor={strokeColor}
                fillColor={animatedFillColor}
                tappable={true}
                onPress={() => handlePress(route)}
                zIndex={isSelected ? 2 : 1}
            />
            {isSelected && (
                <Marker
                    coordinate={midPoint}
                    title={isOwner ? "Senin Bölgen" : (route.ownerName || 'Bilinmeyen Fatih')}
                    description={`Puan: ${route.gaspScore}`}
                />
            )}
        </>
    );
}, (prev, next) => {
    return (
        prev.isOwner === next.isOwner &&
        prev.isSelected === next.isSelected &&
        prev.userActiveColor === next.userActiveColor &&
        prev.route.id === next.route.id
    );
});

// [YENİ] Kümeleme (Cluster) Katmanı
const ClustersLayer = memo(({
    visibleRoutes,
    getRouteMidpoint
}: {
    visibleRoutes: ConqueredRoute[],
    getRouteMidpoint: (coords: Coordinate[]) => Coordinate
}) => {

    // Basit Kümeleme Algoritması
    const clusters = useMemo(() => {
        const result: Array<{ id: string, coord: Coordinate, count: number }> = [];
        const THRESHOLD_KM = 0.5; // 500 metre içindekileri birleştir

        visibleRoutes.forEach(route => {
            const mid = getRouteMidpoint(route.coords);
            let added = false;

            // Mevcut kümelere yakın mı?
            for (let cluster of result) {
                const dist = calculateDistance(mid.latitude, mid.longitude, cluster.coord.latitude, cluster.coord.longitude);
                if (dist < THRESHOLD_KM) {
                    cluster.count += 1;
                    // Ağırlık merkezi güncellemesi (basitçe ilk noktada kalsın veya ortalaması alınabilir)
                    added = true;
                    break;
                }
            }

            if (!added) {
                result.push({ id: route.id, coord: mid, count: 1 });
            }
        });

        return result;
    }, [visibleRoutes]);

    return (
        <>
            {clusters.map(cluster => (
                <Marker
                    key={`cluster-${cluster.id}`}
                    coordinate={cluster.coord}
                    anchor={{ x: 0.5, y: 0.5 }}
                >
                    <View style={styles.clusterContainer}>
                        <Text style={styles.clusterText}>{cluster.count}</Text>
                    </View>
                </Marker>
            ))}
        </>
    );
});

// 1. KATMAN: Fethedilmiş Bölgeler (Poligonlar)
const ConqueredRegionsLayer = memo(({
    visibleRoutes,
    userId,
    selectedRoute,
    handleRoutePress,
    getRouteMidpoint,
    userActiveColor
}: Omit<MapOverlayProps, 'routeCoordinates' | 'shouldCluster'>) => {

    return (
        <>
            {visibleRoutes.map((route) => {
                const isOwner = route.ownerId === userId;
                const isSelected = selectedRoute?.id === route.id;

                return (
                    <RegionPolygon
                        key={route.id}
                        route={route}
                        isOwner={isOwner}
                        isSelected={isSelected}
                        userActiveColor={userActiveColor || COLORS.primary}
                        handlePress={handleRoutePress}
                        midPoint={getRouteMidpoint(route.coords)}
                    />
                );
            })}
        </>
    );
}, (prevProps, nextProps) => {
    return (
        prevProps.visibleRoutes === nextProps.visibleRoutes &&
        prevProps.selectedRoute === nextProps.selectedRoute &&
        prevProps.userActiveColor === nextProps.userActiveColor &&
        prevProps.userId === nextProps.userId
    );
});

// 2. KATMAN: Aktif Rota (Çizgi)
const ActiveRouteLayer = memo(({
    routeCoordinates,
    userActiveColor
}: {
    routeCoordinates: Coordinate[],
    userActiveColor: string
}) => {
    if (routeCoordinates.length === 0) return null;

    return (
        <Polyline
            coordinates={routeCoordinates}
            strokeWidth={8}
            strokeColor={userActiveColor}
            zIndex={100}
            lineCap="round"
            lineDashPattern={Platform.OS === 'android' ? [5, 20] : [0, 15]}
        />
    );
});

// Ana Bileşen
const MapOverlay = ({
    routeCoordinates,
    visibleRoutes,
    userId,
    selectedRoute,
    handleRoutePress,
    getRouteMidpoint,
    userActiveColor = COLORS.primary,
    shouldCluster // [YENİ]
}: MapOverlayProps) => {
    return (
        <>
            {/* Eğer kümeleme aktifse ClusterLayer, değilse Poligonlar görünür */}
            {shouldCluster ? (
                <ClustersLayer
                    visibleRoutes={visibleRoutes}
                    getRouteMidpoint={getRouteMidpoint}
                />
            ) : (
                <ConqueredRegionsLayer
                    visibleRoutes={visibleRoutes}
                    userId={userId}
                    selectedRoute={selectedRoute}
                    handleRoutePress={handleRoutePress}
                    getRouteMidpoint={getRouteMidpoint}
                    userActiveColor={userActiveColor}
                />
            )}

            <ActiveRouteLayer
                routeCoordinates={routeCoordinates}
                userActiveColor={userActiveColor}
            />
        </>
    );
};

const styles = StyleSheet.create({
    clusterContainer: {
        backgroundColor: COLORS.primary,
        borderRadius: 20,
        width: 40,
        height: 40,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: 'white',
        ...SHADOWS.medium
    },
    clusterText: {
        color: 'white',
        fontWeight: 'bold',
        fontSize: FONT_SIZES.m
    }
});

export default memo(MapOverlay);