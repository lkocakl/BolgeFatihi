import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as Constants from 'expo-constants';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { navigate } from '../navigationRef';
import { useToast } from '../ToastContext'; // [YENİ]

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true, // Uygulama açıkken banner gösterilsin mi?
    shouldShowList: true,
  }),
});

export const usePushNotifications = (user: any) => {
  const [expoPushToken, setExpoPushToken] = useState<string | undefined>('');
  const [notification, setNotification] = useState<Notifications.Notification | boolean>(false);
  const notificationListener = useRef<Notifications.Subscription | null>(null);
  const responseListener = useRef<Notifications.Subscription | null>(null);

  const { showToast } = useToast(); // [YENİ]

  async function registerForPushNotificationsAsync() {
    let token;
    const isExpoGo = Constants.default.appOwnership === 'expo';

    if (Platform.OS === 'android' && isExpoGo) {
      console.log('Expo Go Android push bildirimlerini desteklemiyor. Development build kullanın.');
      return;
    }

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
        console.log('Bildirim izni alınamadı!');
        return;
      }

      try {
        const projectId = Constants.default.expoConfig?.extra?.eas?.projectId ?? Constants.default.easConfig?.projectId;
        token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
        console.log("Expo Push Token:", token);
      } catch (e) {
        console.error("Token alma hatası:", e);
      }
    } else {
      console.log('Fiziksel cihaz gereklidir (Emülatörde push notification çalışmaz)');
    }

    return token;
  }

  useEffect(() => {
    registerForPushNotificationsAsync().then(token => {
      setExpoPushToken(token);
      if (user && token) {
        const userRef = doc(db, "users", user.uid);
        updateDoc(userRef, { expoPushToken: token }).catch(err => console.log("Token Firestore'a kaydedilemedi:", err));
      }
    });

    // [YENİ] Bildirim alındığında Toast göster
    notificationListener.current = Notifications.addNotificationReceivedListener(notification => {
      setNotification(notification);
      const title = notification.request.content.title;
      const body = notification.request.content.body;

      if (title || body) {
        // Eğer birisi bölgeyi gasp ettiyse veya önemli bir bildirimse, uygulama içinde de Toast olarak göster
        showToast(`${title}: ${body}`, 'info');
      }
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data;

      if (data?.type === 'chat' && data?.chatId) {
        navigate('ChatScreen', {
          chatId: data.chatId,
          friendId: data.friendId,
          friendName: data.friendName,
          profileImage: data.profileImage
        });
      }

      if (data?.type === 'gasp') {
        navigate('Harita');
      }

      if (data?.type === 'request') {
        navigate('Sosyal');
      }
    });

    return () => {
      if (notificationListener.current) notificationListener.current.remove();
      if (responseListener.current) responseListener.current.remove();
    };
  }, [user]);

  return { expoPushToken, notification };
};