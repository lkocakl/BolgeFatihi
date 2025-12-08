import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore';
import { getAuth, initializeAuth } from 'firebase/auth'; // getReactNativePersistence kaldırıldı
import { getStorage } from 'firebase/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';

// 1. FIREBASE AYARLARI
const firebaseConfig = {
  apiKey: "AIzaSyBv5eDtYJ0mdJNAVD-MPwohkO1j5FL1MiE",
  authDomain: "bolgefatihiapp.firebaseapp.com",
  projectId: "bolgefatihiapp",
  storageBucket: "bolgefatihiapp.firebasestorage.app",
  messagingSenderId: "60838907029",
  appId: "1:60838907029:web:ec947256191abfaafddf9c",
};

// 2. Firebase uygulamasını başlat
export const app = initializeApp(firebaseConfig);

// 3. Auth Başlatma (Hatasız Yöntem)
// React Native persistence'ı manuel vermeye gerek yok, otomatik algılanır.
// Ancak garanti olsun diye ReactNativeAsyncStorage ile initializeAuth kullanabiliriz.
// Eğer o da hata verirse, sadece getAuth(app) yeterlidir.

let authInstance;
try {
  // Modern yöntem: Persistence otomatik
  authInstance = getAuth(app);
} catch (e: any) {
  console.error("Auth başlatma hatası:", e);
  authInstance = getAuth(app);
}
export const auth = authInstance;

// 4. Firestore Başlatma (Offline Cache Aktif)
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});

// 5. Storage
export const storage = getStorage(app);