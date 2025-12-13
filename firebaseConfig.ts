import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';

const firebaseConfig = {
  apiKey: "AIzaSyBv5eDtYJ0mdJNAVD-MPwohkO1j5FL1MiE",
  authDomain: "bolgefatihiapp.firebaseapp.com",
  projectId: "bolgefatihiapp",
  storageBucket: "bolgefatihiapp.firebasestorage.app",
  messagingSenderId: "60838907029",
  appId: "1:60838907029:web:ec947256191abfaafddf9c",
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const auth = getAuth(app);