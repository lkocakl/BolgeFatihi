import React, { createContext, useEffect, useContext, ReactNode } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { auth, db } from './firebaseConfig';
import { ActivityIndicator, View, StyleSheet } from 'react-native';
import { useUserStore } from './store/useUserStore';
import { useSocialStore } from './store/useSocialStore';
// Tipleri dışa aktararak diğer dosyaların (MapScreen vb.) bozulmamasını sağlıyoruz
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
  // Store Setter'ları
  const setUser = useUserStore((s) => s.setUser);
  const setUserProfile = useUserStore((s) => s.setUserProfile);
  const setLoading = useUserStore((s) => s.setLoading);
  const setSocialCounts = useSocialStore((s) => s.setCounts);
  const resetSocial = useSocialStore((s) => s.reset);
  const resetUser = useUserStore((s) => s.logout);

  // Loading durumu (UI için)
  const loading = useUserStore((s) => s.loading);

  useEffect(() => {
    let unsubscribeFirestore: (() => void) | null = null;
    let unsubscribeRequests: (() => void) | null = null;
    let unsubscribeChats: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);

      // Önceki dinleyicileri temizle
      if (unsubscribeFirestore) unsubscribeFirestore();
      if (unsubscribeRequests) unsubscribeRequests();
      if (unsubscribeChats) unsubscribeChats();

      if (currentUser) {
        // 1. Kullanıcı Profili Dinleyicisi
        const userDocRef = doc(db, "users", currentUser.uid);
        unsubscribeFirestore = onSnapshot(userDocRef, (docSnap) => {
          if (docSnap.exists()) {
            setUserProfile(docSnap.data() as any);
          } else {
            setUserProfile(null);
          }
          setLoading(false);
        });

        // 2. Arkadaş İstekleri Dinleyicisi
        const requestsQuery = query(
          collection(db, "friend_requests"),
          where("toId", "==", currentUser.uid),
          where("status", "==", "pending")
        );

        unsubscribeRequests = onSnapshot(requestsQuery, (snapshot) => {
          // İstek sayısını güncelle, mesaj sayısını mevcut store'dan al
          setSocialCounts(snapshot.size, useSocialStore.getState().unreadMessagesCount);
        });

        // 3. Sohbet Mesajları Dinleyicisi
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
          // Mesaj sayısını güncelle, istek sayısını mevcut store'dan al
          setSocialCounts(useSocialStore.getState().friendRequestsCount, totalUnread);
        }, (error) => {
          console.log("Chat dinleme hatası:", error.message);
        });

      } else {
        // Çıkış yapıldı, her şeyi sıfırla
        resetUser(); // User store sıfırla
        resetSocial(); // Social store sıfırla
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeFirestore) unsubscribeFirestore();
      if (unsubscribeRequests) unsubscribeRequests();
      if (unsubscribeChats) unsubscribeChats();
    };
  }, []);

  const logout = async () => {
    await signOut(auth);
    // State temizliği onAuthStateChanged içinde otomatik yapılacak
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#388E3C" />
      </View>
    );
  }

  // Geriye dönük uyumluluk için context üzerinden sadece logout'u veriyoruz.
  // Diğer veriler artık direkt useUserStore() ile çekilmeli.
  return (
    <AuthContext.Provider value={{ logout }}>
      {children}
    </AuthContext.Provider>
  );
};

// Hook: Sadece logout fonksiyonunu ve geriye dönük uyumluluğu sağlar.
// Yeni bileşenlerde direkt useUserStore kullanılması önerilir.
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