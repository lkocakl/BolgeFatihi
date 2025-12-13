import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { calculateRouteDistance } from './utils';

// Task adı - Bu sabit olmalı
export const BACKGROUND_LOCATION_TASK = 'background-location-task';

const ROUTE_COORDS_KEY = '@background_route_coords';
const TRACKING_START_TIME_KEY = '@tracking_start_time';

const formatDuration = (ms: number): string => {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => n.toString().padStart(2, '0');

  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
};

TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    return;
  }

  if (data) {
    const { locations } = data as any;

    try {
      const startTimeStr = await AsyncStorage.getItem(TRACKING_START_TIME_KEY);
      const startTime = startTimeStr ? parseInt(startTimeStr, 10) : Date.now();
      const durationMs = Date.now() - startTime;

      const existingCoordsJson = await AsyncStorage.getItem(ROUTE_COORDS_KEY);
      let allCoords = existingCoordsJson ? JSON.parse(existingCoordsJson) : [];

      const newPoints = (locations as Location.LocationObject[]).map(loc => ({
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
      }));

      allCoords = [...allCoords, ...newPoints];

      // Son 10.000 nokta sınırı
      const coordsToSave = allCoords.slice(-10000);
      await AsyncStorage.setItem(ROUTE_COORDS_KEY, JSON.stringify(coordsToSave));

      const distanceKm = calculateRouteDistance(allCoords);
      const distanceStr = distanceKm.toFixed(2);
      const durationStr = formatDuration(durationMs);

      try {
        await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 5000,
          distanceInterval: 5,
          foregroundService: {
            notificationTitle: 'Koşu Devam Ediyor 🏃',
            notificationBody: `${distanceStr} km • ${durationStr} • GPS Aktif`,
            notificationColor: '#388E3C',
          },
          pausesUpdatesAutomatically: false,
          showsBackgroundLocationIndicator: true,
        });
      } catch (notifyError) {
        // Bildirim güncelleme hatası önemsiz
      }

    } catch (err) {
      // Sessizce geç
    }
  }
});

export const startBackgroundTracking = async (): Promise<boolean> => {
  try {
    const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
    if (foregroundStatus !== 'granted') return false;

    const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
    if (backgroundStatus !== 'granted') return false;

    await AsyncStorage.setItem(TRACKING_START_TIME_KEY, Date.now().toString());

    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 5000,
      distanceInterval: 5,
      foregroundService: {
        notificationTitle: 'Bölge Fatihi',
        notificationBody: 'Arka plan takibi başlatıldı. Lütfen uygulamayı kapatmayın.',
        notificationColor: '#388E3C',
      },
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
    });

    return true;
  } catch (error) {
    return false;
  }
};

export const stopBackgroundTracking = async (): Promise<void> => {
  try {
    const isTaskDefined = await TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK);
    if (isTaskDefined) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch (error) {
    console.log("Arka plan görevi zaten durmuş veya bulunamadı (Önemsiz Hata).");
  }
};

export const getBackgroundRouteCoords = async (): Promise<Array<{ latitude: number; longitude: number; timestamp: number }>> => {
  try {
    const coordsJson = await AsyncStorage.getItem(ROUTE_COORDS_KEY);
    if (coordsJson) {
      return JSON.parse(coordsJson);
    }
    return [];
  } catch (error) {
    return [];
  }
};

export const clearBackgroundRouteCoords = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(ROUTE_COORDS_KEY);
    await AsyncStorage.removeItem(TRACKING_START_TIME_KEY);
  } catch (error) {
    // Silme hatası önemsiz
  }
};

export const getTrackingStartTime = async (): Promise<number | null> => {
  try {
    const startTimeStr = await AsyncStorage.getItem(TRACKING_START_TIME_KEY);
    return startTimeStr ? parseInt(startTimeStr, 10) : null;
  } catch (error) {
    return null;
  }
};