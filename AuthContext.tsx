import React, { createContext, useEffect, useContext, ReactNode, useRef } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { auth, db } from './firebaseConfig';
import { ActivityIndicator, View, StyleSheet, Text } from 'react-native';
import { useUserStore } from './store/useUserStore';
import { useSocialStore } from './store/useSocialStore';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { useToast } from './ToastContext'; // [YENİ]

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

  // [YENİ] Toast kullanmak için
  const { showToast } = useToast();
  // Önceki okunmamış mesaj sayısını tutmak için
  const prevUnreadCountRef = useRef<number>(0);

  const unsubscribes = useRef<(() => void)[]>([]);

  const clearSubscriptions = () => {
    unsubscribes.current.forEach(unsub => unsub());
    unsubscribes.current = [];
  };

  useEffect(() => {
    if (isOnline === null) return;

    if (isOnline === false) {
      console.log("⚠️ İnternet Yok: Dinleyiciler durduruldu.");
      clearSubscriptions();
      setLoading(false);
      return;
    }

    console.log("✅ İnternet Var: Bağlantı kuruluyor...");

    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      clearSubscriptions();

      if (currentUser) {
        try {
          // A. Profil Dinleyicisi
          const userDocRef = doc(db, "users", currentUser.uid);
          const unsubProfile = onSnapshot(userDocRef,
            (docSnap) => {
              if (docSnap.exists()) {
                setUserProfile(docSnap.data() as any);
              } else {
                setUserProfile(null);
              }
              setLoading(false);
            },
            (error) => {
              console.log("Profil verisi hatası:", error.message);
              setLoading(false);
            }
          );
          unsubscribes.current.push(unsubProfile);

          // B. İstekler Dinleyicisi
          const requestsQuery = query(
            collection(db, "friend_requests"),
            where("toId", "==", currentUser.uid),
            where("status", "==", "pending")
          );
          const unsubRequests = onSnapshot(requestsQuery,
            (snapshot) => {
              setSocialCounts(snapshot.size, useSocialStore.getState().unreadMessagesCount);
            },
            (error) => console.log("İstek hatası:", error.message)
          );
          unsubscribes.current.push(unsubRequests);

          // C. Sohbet Dinleyicisi [GÜNCELLENDİ]
          const chatsQuery = query(
            collection(db, "chats"),
            where("participants", "array-contains", currentUser.uid)
          );
          const unsubChats = onSnapshot(chatsQuery,
            (snapshot) => {
              let totalUnread = 0;
              snapshot.docs.forEach(doc => {
                const data = doc.data();
                if (data.unreadCounts && typeof data.unreadCounts[currentUser.uid] === 'number') {
                  totalUnread += data.unreadCounts[currentUser.uid];
                }
              });

              // [YENİ] Bildirim Mantığı: Eğer sayı arttıysa bildirim göster
              if (totalUnread > prevUnreadCountRef.current) {
                showToast("Yeni bir mesajın var! 💬", "info");
              }
              prevUnreadCountRef.current = totalUnread;

              setSocialCounts(useSocialStore.getState().friendRequestsCount, totalUnread);
            },
            (error) => console.log("Sohbet hatası:", error.message)
          );
          unsubscribes.current.push(unsubChats);

        } catch (err) {
          console.log("Dinleyici başlatma hatası:", err);
          setLoading(false);
        }

      } else {
        resetUser();
        resetSocial();
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      clearSubscriptions();
    };

  }, [isOnline]);

  const logout = async () => {
    try {
      clearSubscriptions();
      await signOut(auth);
    } catch (e) {
      console.log("Çıkış hatası:", e);
    }
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#388E3C" />
        {isOnline === null && <Text style={{ marginTop: 10, color: '#666' }}>Bağlantı kontrol ediliyor...</Text>}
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