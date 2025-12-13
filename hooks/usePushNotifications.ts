import { useState, useEffect, useRef } from 'react';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform, Alert } from 'react-native';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { User } from 'firebase/auth';

// [DÜZELTME 1] Eksik property'ler (Banner, List) eklendi
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export const usePushNotifications = (user: User | null) => {
  const [expoPushToken, setExpoPushToken] = useState<string | undefined>('');
  const [notification, setNotification] = useState<Notifications.Notification | undefined>(undefined);

  // [DÜZELTME 2] Tipleri Subscription olarak belirledik
  const notificationListener = useRef<Notifications.Subscription | undefined>(undefined);
  const responseListener = useRef<Notifications.Subscription | undefined>(undefined);

  async function registerForPushNotificationsAsync() {
    let token;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7C',
      });
    }

    if (Device.isDevice) {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        Alert.alert('Hata', 'Bildirim izni verilmedi! Ayarlardan izinleri kontrol edin.');
        console.log('Bildirim izni verilmedi!');
        return;
      }

      const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;

      if (!projectId) {
        Alert.alert('Hata', 'Project ID bulunamadı! eas.json veya app.json kontrol edin.');
        console.log('Project ID not found');
        return;
      }

      try {
        token = (await Notifications.getExpoPushTokenAsync({
          projectId,
        })).data;
        console.log("Push Token:", token);
      } catch (e) {
        Alert.alert('Hata', `Token alınamadı: ${e}`);
        console.log("Token alma hatası:", e);
      }
    } else {
      console.log('Emülatörde fiziksel bildirim (Push) çalışmaz. Gerçek cihaz kullanın.');
    }

    return token;
  }

  useEffect(() => {
    if (user) {
      registerForPushNotificationsAsync().then(token => {
        setExpoPushToken(token);
        if (token) {
          const userRef = doc(db, "users", user.uid);
          updateDoc(userRef, { expoPushToken: token }).catch(err => console.log("Token kayıt hatası:", err));
        }
      });
    }

    notificationListener.current = Notifications.addNotificationReceivedListener(notification => {
      setNotification(notification);
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener(response => {
      console.log('Bildirime tıklandı:', response);
    });

    return () => {
      // Alternatif Temizleme Yöntemi (En güncel SDK'lar için)
      notificationListener.current && notificationListener.current.remove();
      responseListener.current && responseListener.current.remove();
    };
  }, [user]);

  return {
    expoPushToken,
    notification,
  };
};
