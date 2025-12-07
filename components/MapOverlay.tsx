import React, { memo, useEffect, useRef } from 'react';
import { Polyline, Polygon, Marker } from 'react-native-maps';
import { Coordinate } from '../utils';
import { ConqueredRoute } from '../hooks/useRouteFetcher';
import { COLORS } from '../constants/theme';
import { Platform, Animated } from 'react-native';

interface MapOverlayProps {
    routeCoordinates: Coordinate[];
    visibleRoutes: ConqueredRoute[];
    userId: string;
    selectedRoute: ConqueredRoute | null;
    handleRoutePress: (route: ConqueredRoute) => void;
    getRouteMidpoint: (coords: Coordinate[]) => Coordinate;
    userActiveColor?: string;
}

// [YENİ] Animasyonlu Polygon oluştur
const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);

// [YENİ] Tekil Bölge Bileşeni (Animasyon için ayrıldı)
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
    // Animasyon değeri (0 -> 1)
    const fadeAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        // Bileşen ekrana geldiğinde animasyonu başlat
        Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 1000, // 1 saniyede belirsin
            useNativeDriver: false // Renk interpolasyonu için false olmalı
        }).start();
    }, []);

    // Hedef Renkler (Görünür hali)
    const targetFillColor = isSelected
        ? 'rgba(255, 255, 0, 0.4)' // Seçili ise Sarı
        : (isOwner ? (userActiveColor + '40') : 'rgba(255, 0, 0, 0.2)'); // Kırmızımsı (Rakip)

    // Başlangıç Renkleri (Tamamen saydam hali)
    const startFillColor = isSelected
        ? 'rgba(255, 255, 0, 0)'
        : (isOwner ? (userActiveColor + '00') : 'rgba(255, 0, 0, 0)');

    // Renk geçişi interpolasyonu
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
                fillColor={animatedFillColor} // Animasyonlu renk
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

// 1. KATMAN: Fethedilmiş Bölgeler (Statik)
const ConqueredRegionsLayer = memo(({
    visibleRoutes,
    userId,
    selectedRoute,
    handleRoutePress,
    getRouteMidpoint,
    userActiveColor
}: Omit<MapOverlayProps, 'routeCoordinates'>) => {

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

// 2. KATMAN: Aktif Rota (Dinamik)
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
    userActiveColor = COLORS.primary
}: MapOverlayProps) => {
    return (
        <>
            <ConqueredRegionsLayer
                visibleRoutes={visibleRoutes}
                userId={userId}
                selectedRoute={selectedRoute}
                handleRoutePress={handleRoutePress}
                getRouteMidpoint={getRouteMidpoint}
                userActiveColor={userActiveColor}
            />

            <ActiveRouteLayer
                routeCoordinates={routeCoordinates}
                userActiveColor={userActiveColor}
            />
        </>
    );
};

export default memo(MapOverlay);