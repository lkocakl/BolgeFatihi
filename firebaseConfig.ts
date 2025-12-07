import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth'; // initializeAuth ve getReactNativePersistence kaldırıldı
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

// 3. Firestore'u al
export const db = getFirestore(app);

// 4. Storage'ı al
export const storage = getStorage(app);

// 5. Auth modülünü başlat
// React Native'de getAuth() artık otomatik olarak persistence'ı (AsyncStorage) algılar.
export const auth = getAuth(app);