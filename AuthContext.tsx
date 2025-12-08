import React, { createContext, useEffect, useContext, ReactNode } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { auth, db } from './firebaseConfig';
import { ActivityIndicator, View, StyleSheet } from 'react-native';
import { useUserStore } from './store/useUserStore';
import { useSocialStore } from './store/useSocialStore';
import { useNetworkStatus } from './hooks/useNetworkStatus';

export * from './types';

interface AuthContextType {
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  logout: async () => { }
});

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider = ({ children }: AuthProviderProps) => {
  const setUser = useUserStore((s) => s.setUser);
  const setUserProfile = useUserStore((s) => s.setUserProfile);
  const setLoading = useUserStore((s) => s.setLoading);
  const setSocialCounts = useSocialStore((s) => s.setCounts);
  const resetSocial = useSocialStore((s) => s.reset);
  const resetUser = useUserStore((s) => s.logout);

  const loading = useUserStore((s) => s.loading);
  const { isOnline } = useNetworkStatus();

  useEffect(() => {
    let unsubscribeFirestore: (() => void) | null = null;
    let unsubscribeRequests: (() => void) | null = null;
    let unsubscribeChats: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);

      // Temizlik
      if (unsubscribeFirestore) unsubscribeFirestore();
      if (unsubscribeRequests) unsubscribeRequests();
      if (unsubscribeChats) unsubscribeChats();

      if (currentUser) {
        // [KRİTİK DÜZELTME] 
        // 1. isOnline === null ise (Kontrol ediliyor) -> Bekle
        // 2. isOnline === false ise (İnternet yok) -> Dinleyici başlatma, Loading'i kapat (Cache görünsün)

        if (isOnline === null) {
          return; // Henüz karar verme
        }

        if (isOnline === false) {
          console.log("İnternet yok. Dinleyiciler başlatılmadı. Cache kullanılıyor.");
          setLoading(false);
          return;
        }

        // --- İNTERNET VARSA DİNLEYİCİLERİ BAŞLAT ---

        // 1. Profil
        const userDocRef = doc(db, "users", currentUser.uid);
        unsubscribeFirestore = onSnapshot(userDocRef, (docSnap) => {
          if (docSnap.exists()) {
            setUserProfile(docSnap.data() as any);
          } else {
            setUserProfile(null);
          }
          setLoading(false);
        }, (error) => {
          console.log("Profil verisi hatası (Offline?):", error.message);
          setLoading(false);
        });

        // 2. İstekler
        const requestsQuery = query(
          collection(db, "friend_requests"),
          where("toId", "==", currentUser.uid),
          where("status", "==", "pending")
        );

        unsubscribeRequests = onSnapshot(requestsQuery, (snapshot) => {
          setSocialCounts(snapshot.size, useSocialStore.getState().unreadMessagesCount);
        }, (error) => console.log("İstek dinleme hatası:", error.message));

        // 3. Sohbetler
        const chatsQuery = query(
          collection(db, "chats"),
          where("participants", "array-contains", currentUser.uid)
        );

        unsubscribeChats = onSnapshot(chatsQuery, (snapshot) => {
          let totalUnread = 0;
          snapshot.docs.forEach(doc => {
            const data = doc.data();
            if (data.unreadCounts && typeof data.unreadCounts[currentUser.uid] === 'number') {
              totalUnread += data.unreadCounts[currentUser.uid];
            }
          });
          setSocialCounts(useSocialStore.getState().friendRequestsCount, totalUnread);
        }, (error) => console.log("Sohbet dinleme hatası:", error.message));

      } else {
        // Çıkış yapıldı
        resetUser();
        resetSocial();
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeFirestore) unsubscribeFirestore();
      if (unsubscribeRequests) unsubscribeRequests();
      if (unsubscribeChats) unsubscribeChats();
    };
  }, [isOnline]); // isOnline değişince burası tekrar çalışır ve bağlantı kurar

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (e) {
      console.log("Çıkış hatası:", e);
    }
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#388E3C" />
      </View>
    );
  }

  return (
    <AuthContext.Provider value={{ logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  const user = useUserStore(s => s.user);
  const userProfile = useUserStore(s => s.userProfile);
  const loading = useUserStore(s => s.loading);
  const friendRequestsCount = useSocialStore(s => s.friendRequestsCount);
  const unreadMessagesCount = useSocialStore(s => s.unreadMessagesCount);

  return {
    ...context,
    user,
    userProfile,
    loading,
    friendRequestsCount,
    unreadMessagesCount
  };
};

const styles = StyleSheet.create({
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F4F4F1'
  }
});