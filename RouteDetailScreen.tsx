import React, { useRef, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Platform, Dimensions } from 'react-native';
import MapView, { Polyline, PROVIDER_GOOGLE, Marker } from 'react-native-maps';
import { COLORS, SPACING, FONT_SIZES, SHADOWS } from './constants/theme';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from './ThemeContext';
import { useTranslation } from 'react-i18next';
import { Timestamp } from 'firebase/firestore';

// Types
interface Coordinate {
    latitude: number;
    longitude: number;
}

const RouteDetailScreen = ({ route }: any) => {
    const { routeData } = route.params;
    const { colors, isDark } = useTheme();
    const { t, i18n } = useTranslation();
    const mapRef = useRef<MapView>(null);

    const coordinates: Coordinate[] = (routeData.coords || []).map((c: any) => ({
        latitude: c.latitude,
        longitude: c.longitude
    }));

    useEffect(() => {
        if (coordinates.length > 0 && mapRef.current) {
            setTimeout(() => {
                mapRef.current?.fitToCoordinates(coordinates, {
                    edgePadding: { top: 50, right: 50, bottom: 50, left: 50 },
                    animated: true,
                });
            }, 500);
        }
    }, [coordinates]);

    const formatDate = (timestamp: Timestamp) => {
        if (!timestamp) return '';
        if (timestamp.toDate) {
            const locale = i18n.language === 'tr' ? 'tr-TR' : 'en-US';
            return timestamp.toDate().toLocaleDateString(locale, {
                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
                hour: '2-digit', minute: '2-digit'
            });
        }
        if (typeof timestamp === 'number') {
            const locale = i18n.language === 'tr' ? 'tr-TR' : 'en-US';
            return new Date(timestamp).toLocaleDateString(locale, {
                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
                hour: '2-digit', minute: '2-digit'
            });
        }
        return '';
    };

    const formatDuration = (seconds: number) => {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;

        if (h > 0) return `${h}sa ${m}dk ${s}sn`;
        return `${m} ${t('common.min')} ${s} ${t('common.sec')}`;
    };

    const calculatePace = (km: number, seconds: number) => {
        if (km <= 0) return "0'00\"";
        const totalMinutes = seconds / 60;
        const pace = totalMinutes / km;
        const paceMin = Math.floor(pace);
        const paceSec = Math.round((pace - paceMin) * 60);
        return `${paceMin}'${paceSec.toString().padStart(2, '0')}"`;
    };

    const mapStyle = isDark ? [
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
    ] : [];

    return (
        <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>

            {/* Harita Bölümü */}
            <View style={styles.mapContainer}>
                <MapView
                    ref={mapRef}
                    style={styles.map}
                    provider={PROVIDER_GOOGLE}
                    customMapStyle={mapStyle}
                    scrollEnabled={true}
                    zoomEnabled={true}
                    pitchEnabled={false}
                    rotateEnabled={false}
                >
                    {coordinates.length > 1 && (
                        <>
                            <Polyline
                                coordinates={coordinates}
                                strokeWidth={4}
                                strokeColor={COLORS.primary}
                            />
                            {/* [DÜZELTME] Başlangıç Noktası (Daha basit View) */}
                            <Marker coordinate={coordinates[0]} title="Başlangıç" anchor={{ x: 0.5, y: 0.5 }}>
                                <View style={[styles.flagMarker, { backgroundColor: '#4CAF50' }]}>
                                    <Text style={styles.flagText}>A</Text>
                                </View>
                            </Marker>

                            {/* [DÜZELTME] Bitiş Noktası */}
                            <Marker coordinate={coordinates[coordinates.length - 1]} title="Bitiş" anchor={{ x: 0.5, y: 0.5 }}>
                                <View style={[styles.flagMarker, { backgroundColor: '#F44336' }]}>
                                    <Text style={styles.flagText}>B</Text>
                                </View>
                            </Marker>
                        </>
                    )}
                </MapView>
            </View>

            {/* İstatistikler */}
            <View style={[styles.detailsContainer, { backgroundColor: colors.surface }]}>

                <View style={styles.headerRow}>
                    <Text style={[styles.dateText, { color: colors.textSecondary }]}>
                        {formatDate(routeData.claimedAt)}
                    </Text>
                    <View style={[styles.scoreBadge, { backgroundColor: isDark ? '#333' : '#FFF8E1' }]}>
                        <Text style={styles.scoreText}>+{routeData.baseScore + (routeData.gaspScore || 0)} Puan</Text>
                    </View>
                </View>

                <View style={styles.statsGrid}>
                    <View style={styles.statBox}>
                        <MaterialCommunityIcons name="map-marker-distance" size={32} color={colors.primary} />
                        <Text style={[styles.statValue, { color: colors.text }]}>{routeData.distanceKm.toFixed(2)}</Text>
                        <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Kilometre</Text>
                    </View>

                    <View style={styles.statBox}>
                        <MaterialCommunityIcons name="timer-outline" size={32} color={colors.secondary} />
                        <Text style={[styles.statValue, { color: colors.text }]}>{formatDuration(routeData.durationSeconds)}</Text>
                        <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Süre</Text>
                    </View>

                    <View style={styles.statBox}>
                        <MaterialCommunityIcons name="speedometer" size={32} color="#FF9800" />
                        <Text style={[styles.statValue, { color: colors.text }]}>
                            {calculatePace(routeData.distanceKm, routeData.durationSeconds)}
                        </Text>
                        <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Ort. Hız (dk/km)</Text>
                    </View>

                    <View style={styles.statBox}>
                        <MaterialCommunityIcons name="fire" size={32} color="#FF5722" />
                        <Text style={[styles.statValue, { color: colors.text }]}>{(routeData.distanceKm * 60).toFixed(0)}</Text>
                        <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Kalori</Text>
                    </View>
                </View>

                {routeData.verified && (
                    <View style={[styles.verifiedBadge, { backgroundColor: '#E8F5E9', borderColor: '#4CAF50' }]}>
                        <MaterialCommunityIcons name="shield-check" size={20} color="#4CAF50" />
                        <Text style={[styles.verifiedText, { color: '#4CAF50' }]}>Bu rota sunucu tarafından doğrulanmıştır.</Text>
                    </View>
                )}

            </View>
        </ScrollView>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    mapContainer: {
        height: 300,
        width: '100%',
        backgroundColor: '#E0E0E0',
        borderBottomLeftRadius: 30,
        borderBottomRightRadius: 30,
        overflow: 'hidden',
        ...SHADOWS.medium
    },
    map: { flex: 1 },
    // [YENİ] Daha belirgin işaretçi stili
    flagMarker: {
        width: 30,
        height: 30,
        borderRadius: 15,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: 'white',
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 3.84,
        elevation: 5,
    },
    flagText: {
        color: 'white',
        fontWeight: 'bold',
        fontSize: 14
    },
    detailsContainer: {
        flex: 1,
        marginTop: -30,
        marginHorizontal: SPACING.m,
        borderRadius: 20,
        padding: SPACING.l,
        marginBottom: SPACING.l,
        ...SHADOWS.medium
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: SPACING.l
    },
    dateText: { fontSize: FONT_SIZES.s, fontWeight: '600' },
    scoreBadge: {
        paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16,
    },
    scoreText: { color: '#FF8F00', fontWeight: 'bold', fontSize: FONT_SIZES.m },
    statsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between'
    },
    statBox: {
        width: '48%',
        backgroundColor: 'rgba(0,0,0,0.03)',
        borderRadius: 16,
        padding: SPACING.m,
        alignItems: 'center',
        marginBottom: SPACING.m
    },
    statValue: { fontSize: 20, fontWeight: 'bold', marginTop: 8, marginBottom: 2 },
    statLabel: { fontSize: 12 },
    verifiedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: SPACING.m,
        borderRadius: 12,
        borderWidth: 1,
        marginTop: SPACING.s
    },
    verifiedText: { marginLeft: 8, fontSize: 13, fontWeight: '600', flex: 1 }
});

export default RouteDetailScreen;